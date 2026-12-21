// Server OpenAI persistente per Mistral 5 Flash su Lightning Infer, solo loopback.
//
//   flash-server.exe <model.infernix> [--max-context 262144] [--host 127.0.0.1] [--port 8891]
//       [--placement F:/infernix-tmp/flash.routes] [--reserve-gib G0,G1] [--pin-gib N] [--mtp]
//       [--reasoning-effort none|minimal|low|medium|high|xhigh|max]
//
// GET /health, GET /v1/models, POST /v1/chat/completions (JSON o SSE).
//
// Il thread principale possiede CUDA e il modello: carica, poi esegue una richiesta per volta in
// ordine di arrivo. I thread HTTP validano, tokenizzano, accodano e scrivono la risposta, quindi
// /health risponde anche durante il caricamento e la generazione, e un client che si scollega
// ferma il proprio lavoro. La configurazione e' quella di tests/models/mistral5/run.cpp con
// --host-experts --split 36 --half-caches --warm 2 --prefill-tokens 1024 --span-tokens 8192
// --decode-mode 27 e helper di prefill scelto misurando i collegamenti.
//
// httplib per primo: include winsock2.h, che deve precedere windows.h.
#include <cpp-httplib/httplib.h>

#include "core/device.h"
#include "core/device_guard.h"
#include "models/mistral5/frontend/chat.h"
#include "models/mistral5/program.h"
#ifdef PLANCIA_NANO
#include "models/mistral5/draft_window.h"
#endif
#include "models/mistral5/mtp.h"
#include "models/mistral5/prompt_lookup.h"

#include <nlohmann/json.hpp>

#include <algorithm>
#include <atomic>
#include <charconv>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <cstdlib>
#include <deque>
#include <fstream>
#include <iostream>
#include <iterator>
#include <memory>
#include <mutex>
#include <optional>
#include <random>
#include <span>
#include <stdexcept>
#include <string>
#include <string_view>
#include <thread>
#include <unordered_map>
#include <utility>
#include <vector>

namespace m5 = infernix::models::mistral5;
namespace fe = infernix::models::mistral5::frontend;

namespace {

// Ordinato: gli schemi degli strumenti entrano nel prompt con le chiavi nell'ordine del client.
using Json  = nlohmann::ordered_json;
using Clock = std::chrono::steady_clock;

#ifdef PLANCIA_NANO
constexpr const char* kModelId = "li-nano";
constexpr std::uint32_t kSplit = 26;
#else
constexpr const char* kModelId            = "mistral-5-flash";
constexpr std::uint32_t kSplit            = 36;
#endif
constexpr std::uint32_t kPrefillTokens    = 1024;
constexpr std::uint32_t kSpanTokens       = 8192;
constexpr std::uint32_t kWarmSwaps        = 2;
constexpr std::uint32_t kMaxContext       = 262144;
#ifdef PLANCIA_NANO
constexpr std::int64_t kDefaultMaxTokens = kMaxContext;
#else
constexpr std::int64_t kDefaultMaxTokens  = 65536;
#endif
constexpr std::size_t kMaxQueued          = 16;
constexpr std::size_t kMaxBodyBytes       = std::size_t{64} << 20;
// Un prefill non si interrompe a meta': lo si divide in fette di piu' span, cosi' i due segmenti
// lavorano ancora in parallelo e una richiesta annullata libera il motore alla fetta successiva.
constexpr std::size_t kPrefillSlice       = std::size_t{4} * kSpanTokens;

// Modalita' di decode 27 = 1 (CPU sovrapposta) + 2 (router) + 8 (scambi sovrapposti) + 16 (gruppi).
m5::DecodeOptions decode_mode_27() {
    m5::DecodeOptions out;
    out.overlap_cpu   = true;
    out.fast_router   = true;
    out.overlap_warm  = true;
    out.group_experts = true;
    return out;
}

double seconds_since(Clock::time_point start) {
    return std::chrono::duration<double>(Clock::now() - start).count();
}

// Il testo generato puo' finire con un carattere UTF-8 troncato: si sostituisce, non si lancia.
std::string dump(const Json& json) {
    return json.dump(-1, ' ', false, Json::error_handler_t::replace);
}

// --------------------------------------------------------------------------- riga di comando

struct Cli {
    std::string model;
    std::string host      = "127.0.0.1";
    std::string placement;
    std::uint32_t context = kMaxContext;
    int port              = 8891;
    // Memoria lasciata libera dopo cache e scratch: la seconda scheda pilota anche il desktop.
    double reserve_gib[2] = {1.0, 2.0};
    double pin_gib        = 0;
#ifdef PLANCIA_NANO
    int nano_terms = 0;
    std::string draft_vocab;
#endif
    bool mtp              = false;
    bool fixed_placement  = false;
    infernix::ReasoningEffort effort = infernix::ReasoningEffort::High;
};

std::optional<infernix::ReasoningEffort> effort_from(std::string_view name) {
    using infernix::ReasoningEffort;
    if (name == "none") { return ReasoningEffort::None; }
    if (name == "minimal") { return ReasoningEffort::Minimal; }
    if (name == "low") { return ReasoningEffort::Low; }
    if (name == "medium") { return ReasoningEffort::Medium; }
    if (name == "high") { return ReasoningEffort::High; }
    if (name == "xhigh") { return ReasoningEffort::XHigh; }
    if (name == "max") { return ReasoningEffort::Max; }
    return std::nullopt;
}

template <typename T>
T number(const std::string& text, const std::string& flag, T low, T high) {
    T value{};
    const auto [end, error] = std::from_chars(text.data(), text.data() + text.size(), value);
    if (error != std::errc{} || end != text.data() + text.size() || !(value >= low && value <= high)) {
        throw std::invalid_argument(flag + ": invalid value \"" + text + "\"");
    }
    return value;
}

Cli parse_cli(int argc, char** argv) {
    Cli cli;
    for (int index = 1; index < argc; ++index) {
        const std::string flag = argv[index];
        const auto value = [&] {
            if (index + 1 >= argc) { throw std::invalid_argument(flag + " requires a value"); }
            return std::string(argv[++index]);
        };
        if (flag == "--max-context") { cli.context = number<std::uint32_t>(value(), flag, 2048, kMaxContext); }
        else if (flag == "--host") { cli.host = value(); }
        else if (flag == "--port") { cli.port = number<int>(value(), flag, 1, 65535); }
        else if (flag == "--placement") { cli.placement = value(); }
        else if (flag == "--fixed-placement") { cli.fixed_placement = true; }
#ifdef PLANCIA_NANO
        else if (flag == "--nano-fp4") {
            cli.nano_terms = number<int>(value(), flag, 2, 8);
            if (cli.nano_terms != 2 && cli.nano_terms != 8) { throw std::invalid_argument("expected 2 or 8 terms"); }
        }
        else if (flag == "--draft-vocab") { cli.draft_vocab = value(); }
#endif
        else if (flag == "--mtp") { cli.mtp = true; }
        else if (flag == "--pin-gib") { cli.pin_gib = number<double>(value(), flag, 0.0, 96.0); }
        else if (flag == "--reserve-gib") {
            const std::string text = value();
            const auto comma       = text.find(',');
            if (comma == std::string::npos) { throw std::invalid_argument("--reserve-gib requires G0,G1"); }
            cli.reserve_gib[0] = number<double>(text.substr(0, comma), flag, 0.5, 16.0);
            cli.reserve_gib[1] = number<double>(text.substr(comma + 1), flag, 0.5, 16.0);
        } else if (flag == "--reasoning-effort") {
            const auto effort = effort_from(value());
            if (!effort) { throw std::invalid_argument("--reasoning-effort: unknown level"); }
            cli.effort = *effort;
        } else if (flag.rfind("--", 0) == 0 || !cli.model.empty()) {
            throw std::invalid_argument("unknown argument " + flag);
        } else { cli.model = flag; }
    }
    if (cli.model.empty()) { throw std::invalid_argument("usage: flash-server.exe <model.infernix> [options]"); }
    if (cli.host == "localhost") { cli.host = "127.0.0.1"; }
    if (cli.host != "127.0.0.1") {
        throw std::invalid_argument("--host only accepts loopback (127.0.0.1 or localhost)");
    }
    return cli;
}

// File dei conteggi: "M5RC", blocchi, esperti, poi blocchi * esperti conteggi u32 little-endian.
// Restituisce gli esperti instradati, dal piu' usato, come (blocco << 32) | esperto.
std::vector<std::uint64_t> read_placement(const std::string& path, std::uint32_t blocks, std::uint32_t experts) {
    std::ifstream in(path, std::ios::binary);
    if (!in) { throw std::runtime_error("could not open placement file " + path); }
    std::uint32_t header[3] = {};
    in.read(reinterpret_cast<char*>(header), sizeof(header));
    if (!in || header[0] != 0x4352354DU || header[1] != blocks || header[2] != experts) {
        throw std::runtime_error(path + " does not match this model");
    }
    std::vector<std::uint32_t> counts(std::size_t{blocks} * experts);
    in.read(reinterpret_cast<char*>(counts.data()), static_cast<std::streamsize>(counts.size() * 4));
    if (!in) { throw std::runtime_error(path + " is truncated"); }
    std::vector<std::uint64_t> keys;
    for (std::size_t at = 0; at < counts.size(); ++at) {
        if (counts[at]) { keys.push_back((static_cast<std::uint64_t>(at / experts) << 32) | (at % experts)); }
    }
    const auto count_of = [&](std::uint64_t key) { return counts[(key >> 32) * experts + (key & 0xFFFFFFFFU)]; };
    std::stable_sort(keys.begin(), keys.end(),
                     [&](std::uint64_t l, std::uint64_t r) { return count_of(l) > count_of(r); });
    return keys;
}

// --------------------------------------------------------------------------- lavori

struct Sampling {
    double temperature       = 1.0; // 0: greedy
    double top_p             = 1.0;
    std::size_t top_k        = 0; // 0: nessun limite
    double presence_penalty  = 0;
    double frequency_penalty = 0;
    std::uint64_t seed       = 0;
};

struct Outcome {
    std::string finish_reason;
    std::vector<infernix::GeneratedToolCall> tool_calls;
    std::size_t prompt_tokens = 0, cached_tokens = 0, completion_tokens = 0, reasoning_tokens = 0;
    std::size_t prefill_tokens = 0;
    unsigned mtp_verified = 0, mtp_accepted = 0;
#ifdef PLANCIA_NANO
    std::uint64_t resident = 0, host = 0, promotions = 0;
    double warm_seconds = 0;
#endif
    double prefill_seconds = 0, decode_seconds = 0;
};

struct Event {
    enum class Kind { Reasoning, Content, Done, Failed } kind = Kind::Content;
    std::string text; // frammento, o messaggio d'errore
    Outcome outcome;  // solo Done
};

struct Job {
    std::uint64_t number = 0;
    std::vector<int> prompt;
    bool starts_in_reasoning = false;
    bool parallel_tool_calls = true;
    bool allow_mtp = true;
#ifdef PLANCIA_NANO
    bool allow_warm = true;
#endif
    std::size_t max_tokens   = 0;
    std::vector<std::string> stops;
    Sampling sampling;
    std::atomic<bool> cancelled{false};

    void push(Event event) {
        {
            const std::lock_guard lock(mutex_);
            events_.push_back(std::move(event));
        }
        ready_.notify_one();
    }
    // Gli eventi arrivati, in ordine; vuoto se entro `limit` non ne arriva nessuno.
    std::vector<Event> take(std::chrono::milliseconds limit) {
        std::unique_lock lock(mutex_);
        ready_.wait_for(lock, limit, [&] { return !events_.empty(); });
        std::vector<Event> out(std::make_move_iterator(events_.begin()), std::make_move_iterator(events_.end()));
        events_.clear();
        return out;
    }

private:
    std::mutex mutex_;
    std::condition_variable ready_;
    std::deque<Event> events_;
};

class Queue {
public:
    // Falso se in attesa ci sono gia' kMaxQueued richieste vive.
    bool push(std::shared_ptr<Job> job) {
        {
            const std::lock_guard lock(mutex_);
            std::erase_if(jobs_, [](const auto& waiting) { return waiting->cancelled.load(); });
            if (jobs_.size() >= kMaxQueued) { return false; }
            jobs_.push_back(std::move(job));
        }
        ready_.notify_one();
        return true;
    }
    std::shared_ptr<Job> pop() {
        std::unique_lock lock(mutex_);
        busy_ = false;
        ready_.wait(lock, [&] { return !jobs_.empty(); });
        auto job = std::move(jobs_.front());
        jobs_.pop_front();
        busy_ = true;
        return job;
    }
    std::pair<bool, std::size_t> load() {
        const std::lock_guard lock(mutex_);
        const auto waiting = std::count_if(jobs_.begin(), jobs_.end(), [](const auto& job) { return !job->cancelled.load(); });
        return {busy_, static_cast<std::size_t>(waiting)};
    }

private:
    std::mutex mutex_;
    std::condition_variable ready_;
    std::deque<std::shared_ptr<Job>> jobs_;
    bool busy_ = false;
};

// --------------------------------------------------------------------------- generazione

// Byte di `text` che finiscono su un carattere UTF-8 intero: la coda ancora aperta (al massimo
// tre byte) aspetta il token seguente.
std::size_t complete_utf8(std::string_view text) {
    for (std::size_t back = 1; back <= std::min<std::size_t>(3, text.size()); ++back) {
        const auto c = static_cast<unsigned char>(text[text.size() - back]);
        if ((c & 0xC0U) == 0x80U) { continue; }
        const std::size_t need = c >= 0xF0 ? 4 : c >= 0xE0 ? 3 : c >= 0xC0 ? 2 : 1;
        return need > back ? text.size() - back : text.size();
    }
    return text.size();
}

// Divide i token mentre arrivano con le regole di frontend::parse_generated: ragionamento,
// contenuto, sezione degli strumenti. Quest'ultima non si trasmette: la decide parse_generated
// alla fine, e se e' malformata torna contenuto.
class LiveText {
public:
    LiveText(const fe::Tekken& tekken, Job& job)
        : tekken_(tekken), job_(job), think_(tekken.special_id("[THINK]")),
          think_end_(tekken.special_id("[/THINK]")), calls_(tekken.special_id("[TOOL_CALLS]")),
          reasoning_(job.starts_in_reasoning) {
        for (const auto& stop : job.stops) { longest_stop_ = std::max(longest_stop_, stop.size()); }
    }

    [[nodiscard]] bool opens_call(int id) const { return !reasoning_ && id == calls_; }
    [[nodiscard]] bool in_calls() const { return in_calls_; }
    [[nodiscard]] std::size_t reasoning_tokens() const { return reasoning_tokens_; }

    // Vero se il contenuto ha raggiunto una sequenza di stop, che viene tolta.
    bool push(int id) {
        const bool first = std::exchange(first_, false);
        if (first && id == think_) {
            reasoning_ = true;
            return false;
        }
        if (reasoning_) {
            ++reasoning_tokens_;
            if (id == think_end_) {
                reasoning_ = false;
                send(Event::Kind::Reasoning, thought_, thought_sent_, thought_.size());
            } else {
                thought_ += tekken_.token_bytes(id);
                send(Event::Kind::Reasoning, thought_, thought_sent_, complete_utf8(thought_));
            }
            return false;
        }
        if (in_calls_ || id == calls_) {
            in_calls_ = true;
            return false;
        }
        const std::size_t before = content_.size();
        content_ += tekken_.token_bytes(id);
        std::size_t safe = complete_utf8(content_);
        if (longest_stop_) {
            const std::size_t from = before > longest_stop_ - 1 ? before - (longest_stop_ - 1) : 0;
            std::size_t hit        = std::string::npos;
            for (const auto& stop : job_.stops) { hit = std::min(hit, content_.find(stop, from)); }
            if (hit != std::string::npos) {
                content_.resize(hit);
                send(Event::Kind::Content, content_, content_sent_, hit);
                return true;
            }
            // L'inizio di un possibile stop in coda non si trasmette ancora.
            for (const auto& stop : job_.stops) {
                for (std::size_t size = std::min(stop.size() - 1, content_.size()); size > 0; --size) {
                    if (std::string_view(content_).substr(content_.size() - size) == std::string_view(stop).substr(0, size)) {
                        safe = std::min(safe, content_.size() - size);
                        break;
                    }
                }
            }
        }
        send(Event::Kind::Content, content_, content_sent_, safe);
        return false;
    }

    // Trasmette quello che parse_generated assegna ai due canali e non e' ancora partito.
    void finish(const fe::GeneratedMessage& parsed) {
        send(Event::Kind::Reasoning, parsed.reasoning_content, thought_sent_, parsed.reasoning_content.size());
        send(Event::Kind::Content, parsed.content, content_sent_, parsed.content.size());
    }

private:
    void send(Event::Kind kind, const std::string& text, std::size_t& sent, std::size_t end) {
        if (end <= sent) { return; }
        Event event;
        event.kind = kind;
        event.text = text.substr(sent, end - sent);
        sent       = end;
        job_.push(std::move(event));
    }

    const fe::Tekken& tekken_;
    Job& job_;
    int think_, think_end_, calls_;
    bool first_ = true, reasoning_, in_calls_ = false;
    std::size_t longest_stop_ = 0, reasoning_tokens_ = 0, thought_sent_ = 0, content_sent_ = 0;
    std::string thought_, content_;
};

class Sampler {
public:
    explicit Sampler(const Sampling& options) : options_(options), random_(options.seed) {}

    int pick(std::vector<float>& logits) {
        for (const auto& [id, count] : counts_) {
            logits[static_cast<std::size_t>(id)] -=
                static_cast<float>(options_.presence_penalty + options_.frequency_penalty * count);
        }
        const auto best = std::max_element(logits.begin(), logits.end());
        if (best == logits.end() || !std::isfinite(*best)) { throw std::runtime_error("non-finite logits"); }
        int chosen = static_cast<int>(best - logits.begin());
        if (options_.temperature > 0) { chosen = draw(logits, *best); }
        if (options_.presence_penalty != 0 || options_.frequency_penalty != 0) { ++counts_[chosen]; }
        return chosen;
    }

private:
    int draw(const std::vector<float>& logits, double top) {
        // Sotto e^-30 rispetto al primo, anche l'intero vocabolario pesa meno di 1e-7.
        const double cutoff = top - 30.0 * options_.temperature;
        pool_.clear();
        for (std::size_t id = 0; id < logits.size(); ++id) {
            if (logits[id] >= cutoff) { pool_.emplace_back(logits[id], static_cast<int>(id)); }
        }
        const auto higher = [](const auto& l, const auto& r) { return l.first != r.first ? l.first > r.first : l.second < r.second; };
        if (options_.top_k && options_.top_k < pool_.size()) {
            std::nth_element(pool_.begin(), pool_.begin() + static_cast<std::ptrdiff_t>(options_.top_k), pool_.end(), higher);
            pool_.resize(options_.top_k);
        }
        if (options_.top_p < 1.0) { std::sort(pool_.begin(), pool_.end(), higher); }
        weights_.clear();
        double total = 0;
        for (const auto& entry : pool_) {
            weights_.push_back(std::exp((entry.first - top) / options_.temperature));
            total += weights_.back();
        }
        if (options_.top_p < 1.0) {
            double kept      = 0;
            std::size_t size = 0;
            while (size < weights_.size() && (size == 0 || kept < options_.top_p * total)) { kept += weights_[size++]; }
            weights_.resize(size);
            total = kept;
        }
        double at = std::uniform_real_distribution<double>(0.0, total)(random_);
        for (std::size_t index = 0; index < weights_.size(); ++index) {
            at -= weights_[index];
            if (at < 0) { return pool_[index].second; }
        }
        return pool_[weights_.size() - 1].second;
    }

    Sampling options_;
    std::mt19937_64 random_;
    std::unordered_map<int, int> counts_;
    std::vector<std::pair<float, int>> pool_;
    std::vector<double> weights_;
};

// Il modello e il contesto che contiene. Usato solo dal thread principale.
class Generator {
public:
    Generator(m5::Program& program, const fe::Tekken& tekken, int eos, m5::MtpHead* head, bool fixed)
        : program_(program), tekken_(tekken), eos_(eos), head_(head), fixed_(fixed) {}

    void reset() {
        committed_.clear();
        program_.reset();
    }

    void run(Job& job) {
        const std::span<const int> prompt(job.prompt);
        // Lo stato ricorrente non torna indietro: si continua solo se il nuovo prompt prolunga
        // esattamente i token gia' elaborati (turno successivo con la storia rimandata per intero).
        const bool extends = !committed_.empty() && committed_.size() < prompt.size() &&
                             std::equal(committed_.begin(), committed_.end(), prompt.begin());
        if (!extends) { reset(); }
        Outcome out;
        out.prompt_tokens  = prompt.size();
        out.cached_tokens  = committed_.size();
        out.prefill_tokens = prompt.size() - 1 - committed_.size();

        auto start = Clock::now();
        while (committed_.size() + 1 < prompt.size()) {
            if (job.cancelled) { return log_cancelled(job, "prefill"); }
            const auto part = prompt.subspan(committed_.size(), std::min(kPrefillSlice, prompt.size() - 1 - committed_.size()));
            program_.prefill(part);
            committed_.insert(committed_.end(), part.begin(), part.end());
        }
        out.prefill_seconds = seconds_since(start);

        LiveText live(tekken_, job);
        Sampler sampler(job.sampling);
        std::vector<int> generated;
        bool stopped = false;
        int token    = prompt.back();
        // A paired target verifies raw argmax only. Sampling and penalties always take serial steps.
        const bool greedy = head_ && job.allow_mtp && job.sampling.temperature == 0 &&
                            job.sampling.presence_penalty == 0 && job.sampling.frequency_penalty == 0;
        m5::PromptLookup history;
        std::vector<float> hidden, first;
        auto decode = decode_mode_27();
        if (head_) {
            decode.overlap_warm = false;
            decode.candidate_q8 = true;
            decode.graph_mixer = true;
        }
        if (greedy) {
            head_->reset();
            for (const int id : prompt) { history.append(id); }
        }
        unsigned verified = 0, accepted = 0;
        const auto emit = [&](int token) {
            if (token == eos_ || (!job.parallel_tool_calls && live.in_calls() && live.opens_call(token))) {
                out.finish_reason = "stop";
                return;
            }
            generated.push_back(token);
            if (greedy) { history.append(token); }
            stopped = live.push(token);
            if (stopped) { out.finish_reason = "stop"; }
            else if (generated.size() >= job.max_tokens) { out.finish_reason = "length"; }
        };
        start = Clock::now();
#ifdef PLANCIA_NANO
        const auto initial = program_.counters();
        auto last = start;
        std::size_t previous = 0;
        const auto warm = [&](bool more) {
            if (!head_ || fixed_ || !job.allow_warm) { return; }
            const auto before = Clock::now();
            const auto moved = program_.warm_turn(48);
            const auto now = Clock::now();
            const double cost = std::chrono::duration<double>(now - before).count();
            out.promotions += moved;
            out.warm_seconds += cost;
            if (more && generated.size() % 512 == 0) {
                std::cerr << "request " << job.number << " through token " << generated.size()
                          << " interval tok/s " << (generated.size() - previous) / std::chrono::duration<double>(now - last).count()
                          << " promoted " << out.promotions << " cumulative swap ms " << out.warm_seconds * 1000 << '\n';
                previous = generated.size();
                last = now;
            }
        };
#endif
        while (out.finish_reason.empty()) {
            if (job.cancelled) { return log_cancelled(job, "decode"); }
            const auto n = generated.size();
#ifdef PLANCIA_NANO
            if (n && n % 128 == 0) { warm(true); }
#else
            if (head_ && !fixed_ && n && n % 128 == 0) { program_.warm_turn(48); }
#endif
            const bool use_head = greedy && n < 8192;
#ifdef PLANCIA_NANO
            // End each window at or before the next warm-up boundary.
            if (use_head && n && n + 1 < job.max_tokens && n % 128 != 127) {
                struct Window {
                    std::vector<int> ids;
                    int offered = 0, accepted = 0, pairs = 0;
                    double predict_ms = 0, verify_ms = 0, advance_ms = 0;
                } window{{token}};
                const auto before = program_.position();
                const auto limit = 1 + std::min(job.max_tokens - n, 128 - n % 128);
                token = m5::verify_drafts(program_, *head_, window, limit, eos_, hidden, first, logits_, decode);
                if (program_.position() != before + window.ids.size()) {
                    throw std::runtime_error("MTP: inconsistent position after window");
                }
                verified += window.offered;
                accepted += window.accepted;
                committed_.insert(committed_.end(), window.ids.begin(), window.ids.end());
                for (std::size_t i = 1; i < window.ids.size() && out.finish_reason.empty(); ++i) {
                    emit(window.ids[i]);
                }
                if (out.finish_reason.empty()) { emit(token); }
                continue;
            }
#endif
            int draft = -1;
            if (use_head && n && n + 1 < job.max_tokens) {
                const auto match = history.lookup();
                if (n % 128 == 127 || match.length >= 4) {
                    head_->advance(hidden, token);
                    if (n % 128 != 127) { draft = match.continuation.front(); }
                } else {
                    float margin = 0;
                    const int proposal = head_->predict(hidden, token, nullptr, &margin);
                    if (margin >= 1.0F) { draft = proposal; }
                }
            }
            if (draft >= 0 && draft != eos_) {
                const auto before = program_.position();
                const bool hit = program_.verify_pair(token, draft, hidden, logits_, first, decode);
                if (program_.position() != before + 1U + static_cast<unsigned>(hit)) {
                    throw std::runtime_error("MTP: inconsistent position after verification");
                }
                ++verified;
                committed_.push_back(token);
                if (hit) {
                    ++accepted;
                    committed_.push_back(draft);
                    head_->advance(first, draft);
                    emit(draft);
                    if (!out.finish_reason.empty()) { break; }
                }
            } else {
                program_.step(token, use_head ? &hidden : nullptr, &logits_, decode);
                committed_.push_back(token);
            }
            token = sampler.pick(logits_);
            emit(token);
        }
        if (head_) {
#ifdef PLANCIA_NANO
            warm(false);
#else
            if (!fixed_) { program_.warm_turn(48); }
#endif
            std::cerr << "request " << job.number << ": MTP " << accepted << '/' << verified << " accepted\n";
        }
#ifdef PLANCIA_NANO
        out.resident = program_.counters().expert_hits - initial.expert_hits;
        out.host = program_.counters().cpu_experts - initial.cpu_experts;
#endif
        out.mtp_verified = verified;
        out.mtp_accepted = accepted;
        out.decode_seconds = seconds_since(start);

        if (!stopped) {
            auto parsed = fe::parse_generated(tekken_, generated, job.starts_in_reasoning);
            live.finish(parsed);
            out.tool_calls = std::move(parsed.tool_calls);
            if (!out.tool_calls.empty() && out.finish_reason == "stop") { out.finish_reason = "tool_calls"; }
            if (parsed.malformed_tool_calls) { std::cerr << "request " << job.number << ": malformed tool call, rendered as text\n"; }
        }
        out.completion_tokens = generated.size();
        out.reasoning_tokens  = live.reasoning_tokens();
        std::cerr << "request " << job.number << ": prompt " << out.prompt_tokens << " (" << out.cached_tokens
                  << " cached), prefill " << out.prefill_tokens / std::max(out.prefill_seconds, 1e-9)
                  << " tok/s, decode " << out.completion_tokens << " in " << out.decode_seconds << " s ("
                  << out.completion_tokens / std::max(out.decode_seconds, 1e-9) << " tok/s), finish " << out.finish_reason << '\n';
        Event done;
        done.kind    = Event::Kind::Done;
        done.outcome = std::move(out);
        job.push(std::move(done));
    }

private:
    static void log_cancelled(const Job& job, const char* phase) {
        std::cerr << "request " << job.number << ": client disconnected during " << phase << '\n';
    }

    m5::Program& program_;
    const fe::Tekken& tekken_;
    int eos_;
    m5::MtpHead* head_;
    bool fixed_;
    std::vector<int> committed_; // token che lo stato di program_ contiene, in ordine
    std::vector<float> logits_;
};

// --------------------------------------------------------------------------- protocollo

struct HttpError : std::runtime_error {
    HttpError(int status_, std::string type_, const std::string& message, std::string code_ = {})
        : std::runtime_error(message), status(status_), type(std::move(type_)), code(std::move(code_)) {}
    int status;
    std::string type, code;
};

[[noreturn]] void bad_request(const std::string& message, std::string code = {}) {
    throw HttpError(400, "invalid_request_error", message, std::move(code));
}

Json error_json(const std::string& message, const std::string& type, const std::string& code = {}) {
    Json error{{"message", message}, {"type", type}, {"param", nullptr}, {"code", nullptr}};
    if (!code.empty()) { error["code"] = code; }
    return Json{{"error", std::move(error)}};
}

void send_json(httplib::Response& res, int status, const Json& body) {
    res.status = status;
    res.set_content(dump(body), "application/json; charset=utf-8");
}

// Il campo, o nullptr se manca o e' null.
const Json* field(const Json& object, const char* name) {
    const auto found = object.find(name);
    return found == object.end() || found->is_null() ? nullptr : &*found;
}

double real_field(const Json& body, const char* name, double fallback, double low, double high) {
    const Json* value = field(body, name);
    if (!value) { return fallback; }
    if (!value->is_number()) { bad_request(std::string(name) + " must be a number"); }
    const double out = value->get<double>();
    if (!(out >= low && out <= high)) { bad_request(std::string(name) + " out of range"); }
    return out;
}

std::int64_t integer_field(const Json& body, const char* name, std::int64_t fallback, std::int64_t low) {
    const Json* value = field(body, name);
    if (!value) { return fallback; }
    if (!value->is_number_integer()) { bad_request(std::string(name) + " must be an integer"); }
    const auto out = value->get<std::int64_t>();
    if (out < low) { bad_request(std::string(name) + " out of range"); }
    return out;
}

bool bool_field(const Json& body, const char* name, bool fallback) {
    const Json* value = field(body, name);
    if (!value) { return fallback; }
    if (!value->is_boolean()) { bad_request(std::string(name) + " must be a boolean"); }
    return value->get<bool>();
}

std::string string_field(const Json& object, const char* name) {
    const Json* value = field(object, name);
    if (!value) { return {}; }
    if (!value->is_string()) { bad_request(std::string(name) + " must be a string"); }
    return value->get<std::string>();
}

std::string content_text(const Json& message) {
    const Json* content = field(message, "content");
    if (!content) { return {}; }
    if (content->is_string()) { return content->get<std::string>(); }
    if (!content->is_array()) { bad_request("content must be a string or an array of parts"); }
    std::string out;
    for (const Json& part : *content) {
        if (!part.is_object()) { bad_request("invalid content part"); }
        const std::string type = string_field(part, "type");
        if (type != "text") { bad_request("part \"" + type + "\" is unsupported. The server accepts text only."); }
        out += string_field(part, "text");
    }
    return out;
}

std::vector<infernix::ChatMessage> parse_messages(const Json& body) {
    using infernix::ChatRole;
    const Json* list = field(body, "messages");
    if (!list || !list->is_array() || list->empty()) { bad_request("messages must be a non-empty array"); }
    std::vector<infernix::ChatMessage> out;
    out.reserve(list->size());
    for (const Json& item : *list) {
        if (!item.is_object()) { bad_request("invalid message"); }
        infernix::ChatMessage message;
        const std::string role = string_field(item, "role");
        if (role == "system") { message.role = ChatRole::System; }
        else if (role == "developer") { message.role = ChatRole::Developer; }
        else if (role == "user") { message.role = ChatRole::User; }
        else if (role == "assistant") { message.role = ChatRole::Assistant; }
        else if (role == "tool") { message.role = ChatRole::Tool; }
        else { bad_request("role \"" + role + "\" unsupported"); }

        infernix::MessagePart part;
        part.kind = infernix::MessagePartKind::Text;
        part.text = content_text(item);
        message.parts.push_back(std::move(part));
        if (message.role == ChatRole::Tool) { message.tool_call_id = string_field(item, "tool_call_id"); }
        if (message.role == ChatRole::Assistant) {
            message.reasoning_content = string_field(item, field(item, "reasoning_content") ? "reasoning_content" : "reasoning");
            if (const Json* calls = field(item, "tool_calls")) {
                if (!calls->is_array()) { bad_request("tool_calls must be an array"); }
                for (const Json& entry : *calls) {
                    const Json* function = entry.is_object() ? field(entry, "function") : nullptr;
                    if (!function || !function->is_object()) { bad_request("tool_calls: missing function"); }
                    infernix::ToolCall call;
                    call.id   = string_field(entry, "id");
                    call.name = string_field(*function, "name");
                    if (call.name.empty()) { bad_request("tool_calls: missing function name"); }
                    if (const Json* arguments = field(*function, "arguments")) {
                        call.arguments_json = arguments->is_string() ? arguments->get<std::string>() : arguments->dump();
                    }
                    message.tool_calls.push_back(std::move(call));
                }
            }
        }
        out.push_back(std::move(message));
    }
    return out;
}

std::vector<std::string> parse_tools(const Json& body) {
    bool wanted = true;
    if (const Json* choice = field(body, "tool_choice")) {
        // Senza decodifica vincolata una chiamata obbligatoria non si puo' garantire.
        const std::string mode = choice->is_string() ? choice->get<std::string>() : std::string();
        if (mode == "none") { wanted = false; }
        else if (mode != "auto") { bad_request("tool_choice: the only supported values are \"auto\" and \"none\""); }
    }
    std::vector<std::string> out;
    const Json* tools = field(body, "tools");
    if (!tools) { return out; }
    if (!tools->is_array()) { bad_request("tools must be an array"); }
    for (const Json& tool : *tools) {
        if (!tool.is_object() || string_field(tool, "type") != "function") { bad_request("tools: only supported type is function"); }
        const Json* function = field(tool, "function");
        if (!function || !function->is_object() || string_field(*function, "name").empty()) {
            bad_request("tools: missing function name");
        }
        // Il frontend aggiunge l'involucro {"type": "function", ...} nell'ordine previsto dal modello.
        if (wanted) { out.push_back(function->dump()); }
    }
    return out;
}

infernix::ReasoningEffort parse_effort(const Json& body, infernix::ReasoningEffort fallback) {
    std::string name = string_field(body, "reasoning_effort");
    if (const Json* reasoning = field(body, "reasoning"); name.empty() && reasoning && reasoning->is_object()) {
        name = string_field(*reasoning, "effort");
    }
    if (!name.empty()) {
        const auto effort = effort_from(name);
        if (!effort) { bad_request("reasoning_effort \"" + name + "\" unknown"); }
        return *effort;
    }
    const Json* extra = field(body, "chat_template_kwargs");
    if (extra && extra->is_object() && !bool_field(*extra, "enable_thinking", true)) { return infernix::ReasoningEffort::None; }
    return fallback;
}

// Configurazione e vocabolario, in sola lettura dopo il caricamento: usati dai thread HTTP.
struct Frontend {
    const fe::Tekken& tekken;
    std::uint32_t context;
    infernix::ReasoningEffort effort;
};

std::shared_ptr<Job> make_job(const Json& body, const Frontend& frontend) {
    if (!body.is_object()) { bad_request("body must be a JSON object"); }
    if (integer_field(body, "n", 1, 1) != 1) { bad_request("n: only one response supported"); }
    if (bool_field(body, "logprobs", false)) { bad_request("logprobs are unsupported"); }
    if (const Json* format = field(body, "response_format")) {
        if (!format->is_object() || string_field(*format, "type") != "text") { bad_request("response_format: only supported type is text"); }
    }
    auto job = std::make_shared<Job>();

    const auto messages = parse_messages(body);
    fe::ChatRenderOptions options;
    options.reasoning_effort = parse_effort(body, frontend.effort);
    options.tool_jsons       = parse_tools(body);
    try {
        auto rendered            = fe::render_chat(frontend.tekken, messages, options);
        job->prompt              = std::move(rendered.ids);
        job->starts_in_reasoning = rendered.starts_in_reasoning;
    } catch (const std::invalid_argument& error) { bad_request(error.what()); }
    if (job->prompt.size() >= frontend.context) {
        bad_request("prompt has " + std::to_string(job->prompt.size()) + " tokens, context holds " +
                        std::to_string(frontend.context), "context_length_exceeded");
    }

    const char* limit = field(body, "max_completion_tokens") ? "max_completion_tokens" : "max_tokens";
    job->max_tokens   = static_cast<std::size_t>(std::min<std::int64_t>(
        integer_field(body, limit, kDefaultMaxTokens, 1), static_cast<std::int64_t>(frontend.context - job->prompt.size())));

#ifdef PLANCIA_NANO
    job->allow_warm = bool_field(body, "plancia_warm", true);
#endif
    job->allow_mtp                  = bool_field(body, "plancia_mtp", true);
    job->parallel_tool_calls        = bool_field(body, "parallel_tool_calls", true);
#ifdef PLANCIA_NANO
    job->sampling.temperature       = real_field(body, "temperature", 0.0, 0.0, 2.0);
#else
    job->sampling.temperature       = real_field(body, "temperature", 1.0, 0.0, 2.0);
#endif
    if (job->sampling.temperature < 1e-3) { job->sampling.temperature = 0; }
    job->sampling.top_p             = real_field(body, "top_p", 1.0, 0.0, 1.0);
    job->sampling.top_k             = static_cast<std::size_t>(std::max<std::int64_t>(0, integer_field(body, "top_k", 0, -1)));
    job->sampling.presence_penalty  = real_field(body, "presence_penalty", 0.0, -2.0, 2.0);
    job->sampling.frequency_penalty = real_field(body, "frequency_penalty", 0.0, -2.0, 2.0);
    job->sampling.seed = field(body, "seed") ? static_cast<std::uint64_t>(integer_field(body, "seed", 0, INT64_MIN))
                                             : (std::uint64_t{std::random_device{}()} << 32) | std::random_device{}();

    if (const Json* stop = field(body, "stop")) {
        const auto add = [&](const Json& value) {
            if (!value.is_string()) { bad_request("stop must contain strings"); }
            auto text = value.get<std::string>();
            if (!text.empty()) { job->stops.push_back(std::move(text)); }
        };
        if (stop->is_array()) {
            if (stop->size() > 16) { bad_request("stop: at most 16 sequences"); }
            for (const Json& value : *stop) { add(value); }
        } else { add(*stop); }
    }
    return job;
}

Json usage_json(const Outcome& out) {
    return Json{{"prompt_tokens", out.prompt_tokens},
                {"completion_tokens", out.completion_tokens},
                {"total_tokens", out.prompt_tokens + out.completion_tokens},
                {"prompt_tokens_details", Json{{"cached_tokens", out.cached_tokens}}},
                {"completion_tokens_details", Json{{"reasoning_tokens", out.reasoning_tokens}}}};
}

// Tempi del motore con i nomi di llama.cpp, letti da Plancia.
Json timings_json(const Outcome& out) {
    return Json{{"mtp_verified", out.mtp_verified}, {"mtp_accepted", out.mtp_accepted},
#ifdef PLANCIA_NANO
                {"expert_gpu", out.resident}, {"expert_cpu", out.host}, {"expert_promotions", out.promotions},
                {"expert_warm_ms", 1000 * out.warm_seconds},
#endif
                {"cache_n", out.cached_tokens},
                {"prompt_n", out.prefill_tokens},
                {"prompt_ms", out.prefill_seconds * 1e3},
                {"prompt_per_second", out.prefill_tokens / std::max(out.prefill_seconds, 1e-9)},
                {"predicted_n", out.completion_tokens},
                {"predicted_ms", out.decode_seconds * 1e3},
                {"predicted_per_second", out.completion_tokens / std::max(out.decode_seconds, 1e-9)}};
}

Json tool_calls_json(const Outcome& out, const std::string& id, bool with_index) {
    Json list = Json::array();
    for (std::size_t index = 0; index < out.tool_calls.size(); ++index) {
        Json entry = Json::object();
        if (with_index) { entry["index"] = index; }
        entry["id"]       = "call_" + id + "_" + std::to_string(index);
        entry["type"]     = "function";
        entry["function"] = Json{{"name", out.tool_calls[index].name}, {"arguments", out.tool_calls[index].arguments_json}};
        list.push_back(std::move(entry));
    }
    return list;
}

// Identita' di una risposta, comune a tutti i suoi frammenti.
struct Reply {
    std::shared_ptr<Job> job;
    std::string id;
    std::int64_t created = 0;

    [[nodiscard]] Json envelope(const char* object) const {
        return Json{{"id", "chatcmpl-" + id}, {"object", object}, {"created", created}, {"model", kModelId}};
    }
};

void answer_whole(const httplib::Request& req, httplib::Response& res, const Reply& reply) {
    std::string reasoning, content;
    for (;;) {
        for (Event& event : reply.job->take(std::chrono::milliseconds(250))) {
            if (event.kind == Event::Kind::Reasoning) { reasoning += event.text; }
            else if (event.kind == Event::Kind::Content) { content += event.text; }
            else if (event.kind == Event::Kind::Failed) { throw HttpError(500, "server_error", event.text); }
            else {
                const Outcome& out = event.outcome;
                Json message{{"role", "assistant"}, {"content", nullptr}};
                if (!content.empty() || out.tool_calls.empty()) { message["content"] = content; }
                if (!reasoning.empty()) { message["reasoning_content"] = reasoning; }
                if (!out.tool_calls.empty()) { message["tool_calls"] = tool_calls_json(out, reply.id, false); }
                Json choice{{"index", 0}, {"message", std::move(message)}, {"logprobs", nullptr}, {"finish_reason", out.finish_reason}};
                Json body       = reply.envelope("chat.completion");
                body["choices"] = Json::array();
                body["choices"].push_back(std::move(choice));
                body["usage"]   = usage_json(out);
                body["timings"] = timings_json(out);
                return send_json(res, 200, body);
            }
        }
        if (req.is_connection_closed()) {
            reply.job->cancelled = true;
            return;
        }
    }
}

void answer_stream(httplib::Response& res, const Reply& reply, bool include_usage) {
    struct State {
        Reply reply;
        bool include_usage;
        bool opened = false;
        Clock::time_point written = Clock::now();
    };
    auto state = std::make_shared<State>(State{reply, include_usage});
    const auto chunk = [](const State& s, Json delta, Json finish) {
        Json body       = s.reply.envelope("chat.completion.chunk");
        body["choices"] = Json::array();
        body["choices"].push_back(Json{{"index", 0}, {"delta", std::move(delta)}, {"logprobs", nullptr}, {"finish_reason", std::move(finish)}});
        if (s.include_usage) { body["usage"] = nullptr; }
        return body;
    };
    const auto line = [](const Json& body) { return "data: " + dump(body) + "\n\n"; };

    res.set_header("Cache-Control", "no-cache");
    res.set_chunked_content_provider(
        "text/event-stream",
        // Ritorna almeno ogni mezzo secondo: fra una chiamata e l'altra httplib controlla che il
        // client sia ancora collegato.
        [state, chunk, line](std::size_t, httplib::DataSink& sink) {
            State& s = *state;
            std::string out;
            if (!s.opened) {
                s.opened = true;
                out += line(chunk(s, Json{{"role", "assistant"}, {"content", ""}}, nullptr));
            }
            bool last = false;
            for (Event& event : s.reply.job->take(std::chrono::milliseconds(out.empty() ? 500 : 0))) {
                switch (event.kind) {
                case Event::Kind::Reasoning:
                    out += line(chunk(s, Json{{"reasoning_content", event.text}}, nullptr));
                    break;
                case Event::Kind::Content:
                    out += line(chunk(s, Json{{"content", event.text}}, nullptr));
                    break;
                case Event::Kind::Failed:
                    out += line(error_json(event.text, "server_error"));
                    last = true;
                    break;
                case Event::Kind::Done: {
                    const Outcome& done = event.outcome;
                    if (!done.tool_calls.empty()) {
                        out += line(chunk(s, Json{{"tool_calls", tool_calls_json(done, s.reply.id, true)}}, nullptr));
                    }
                    Json final_chunk       = chunk(s, Json::object(), done.finish_reason);
                    final_chunk["timings"] = timings_json(done);
                    out += line(final_chunk);
                    if (s.include_usage) {
                        Json usage       = s.reply.envelope("chat.completion.chunk");
                        usage["choices"] = Json::array();
                        usage["usage"]   = usage_json(done);
                        out += line(usage);
                    }
                    last = true;
                    break;
                }
                }
            }
            if (last) { out += "data: [DONE]\n\n"; }
            // Un prefill lungo tace per minuti: un commento tiene viva la connessione.
            if (out.empty() && seconds_since(s.written) >= 10) { out = ": in lavorazione\n\n"; }
            if (!out.empty()) {
                if (!sink.write(out.data(), out.size())) { return false; }
                s.written = Clock::now();
            }
            if (last) { sink.done(); }
            return true;
        },
        [job = reply.job](bool) { job->cancelled = true; });
}

// --------------------------------------------------------------------------- servizio

class Service {
public:
    explicit Service(std::uint32_t context) : context_(context) {
        // Nessuna opzione: su Windows SO_REUSEADDR, il default di httplib, lascerebbe aprire la
        // stessa porta a due server.
        server_.set_socket_options([](socket_t) {});
        server_.set_tcp_nodelay(true);
        server_.set_payload_max_length(kMaxBodyBytes);
        server_.set_read_timeout(30);
        server_.set_write_timeout(60);
        // Ogni risposta in corso o in coda tiene un thread: ne restano per /health.
        server_.new_task_queue = [] { return new httplib::ThreadPool(kMaxQueued + 24); };

        server_.Get("/health", [this](const httplib::Request&, httplib::Response& res) { health(res); });
        server_.Get("/v1/models", [this](const httplib::Request&, httplib::Response& res) {
            (void)ready();
            Json model{{"id", kModelId}, {"object", "model"}, {"created", started_}, {"owned_by", "lightning-infer"},
                       {"max_model_len", context_}};
            Json body{{"object", "list"}, {"data", Json::array()}};
            body["data"].push_back(std::move(model));
            send_json(res, 200, body);
        });
        server_.Post("/v1/chat/completions", [this](const httplib::Request& req, httplib::Response& res) { chat(req, res); });

        server_.set_exception_handler([](const httplib::Request&, httplib::Response& res, std::exception_ptr failure) {
            try {
                std::rethrow_exception(failure);
            } catch (const HttpError& error) {
                if (error.status == 429 || error.status == 503) { res.set_header("Retry-After", "5"); }
                send_json(res, error.status, error_json(error.what(), error.type, error.code));
            } catch (const std::exception& error) {
                std::cerr << "HTTP error: " << error.what() << '\n';
                send_json(res, 500, error_json(error.what(), "server_error"));
            } catch (...) { send_json(res, 500, error_json("internal error", "server_error")); }
        });
        server_.set_error_handler([](const httplib::Request&, httplib::Response& res) {
            if (!res.body.empty()) { return; }
            const char* message = res.status == 404 ? "unknown path"
                                : res.status == 413 ? "request too large" : "invalid request";
            send_json(res, res.status, error_json(message, "invalid_request_error"));
        });
    }

    // Apre la porta e comincia a rispondere; il modello arriva dopo, con serve().
    void listen(const std::string& host, int port) {
        if (!server_.bind_to_port(host, port)) {
            throw std::runtime_error("cannot open " + host + ":" + std::to_string(port) + " (port in use?)");
        }
        std::thread([this] {
            server_.listen_after_bind();
            std::cerr << "FATAL: HTTP server stopped\n";
            std::_Exit(1);
        }).detach();
    }

    void loading(const std::string& message) {
        std::cerr << message << '\n';
        const std::lock_guard lock(mutex_);
        message_ = message;
    }

    void publish(const Frontend& frontend) { frontend_.store(&frontend); }
    Queue& queue() { return queue_; }

private:
    const Frontend& ready() {
        const Frontend* frontend = frontend_.load();
        if (!frontend) { throw HttpError(503, "server_error", "loading model", "loading"); }
        return *frontend;
    }

    void health(httplib::Response& res) {
        if (!frontend_.load()) {
            const std::lock_guard lock(mutex_);
            return send_json(res, 503, Json{{"status", "loading"}, {"loaded", false}, {"message", message_}});
        }
        const auto [busy, waiting] = queue_.load();
        send_json(res, 200, Json{{"status", "ok"}, {"loaded", true}, {"model", kModelId}, {"max_context", context_},
                                 {"busy", busy}, {"queued", waiting}});
    }

    void chat(const httplib::Request& req, httplib::Response& res) {
        const Frontend& frontend = ready();
        const Json body          = Json::parse(req.body, nullptr, false);
        if (body.is_discarded()) { bad_request("invalid JSON"); }
        Reply reply;
        reply.job         = make_job(body, frontend);
        reply.job->number = ++requests_;
        reply.created     = std::chrono::duration_cast<std::chrono::seconds>(std::chrono::system_clock::now().time_since_epoch()).count();
        reply.id          = std::to_string(started_) + "-" + std::to_string(reply.job->number);

        const bool stream   = bool_field(body, "stream", false);
        bool include_usage  = false;
        const Json* options = field(body, "stream_options");
        if (stream && options && options->is_object()) { include_usage = bool_field(*options, "include_usage", false); }

        if (!queue_.push(reply.job)) {
            throw HttpError(429, "rate_limit_error", "queue full: " + std::to_string(kMaxQueued) + " pending requests", "queue_full");
        }
        if (stream) { answer_stream(res, reply, include_usage); }
        else { answer_whole(req, res, reply); }
    }

    httplib::Server server_;
    Queue queue_;
    std::uint32_t context_;
    std::atomic<const Frontend*> frontend_{nullptr};
    std::atomic<std::uint64_t> requests_{0};
    std::int64_t started_ =
        std::chrono::duration_cast<std::chrono::seconds>(std::chrono::system_clock::now().time_since_epoch()).count();
    std::mutex mutex_;
    std::string message_ = "starting";
};

// Esce senza distruttori: i thread HTTP usano ancora vocabolario e coda. L'attesa consegna ai
// client l'ultimo errore; sistema e driver liberano RAM e VRAM.
[[noreturn]] void die(const char* reason) {
    std::cerr << "FATAL: " << reason << std::endl;
    std::this_thread::sleep_for(std::chrono::milliseconds(700));
    std::_Exit(1);
}

// Carica il modello e serve le richieste. Torna solo con un'eccezione di caricamento.
void serve(const Cli& cli, Service& service) {
    const auto start = Clock::now();
    service.loading("Loading dense weights on both GPUs");
    int count = 0;
    CUDA_CHECK(cudaGetDeviceCount(&count));
    if (count < 2) { throw std::runtime_error("two CUDA GPUs required, found " + std::to_string(count)); }
    std::vector<std::unique_ptr<infernix::DeviceContext>> contexts;
    std::vector<infernix::DeviceContext*> devices;
    for (int device = 0; device < 2; ++device) {
        contexts.push_back(std::make_unique<infernix::DeviceContext>(device));
        devices.push_back(contexts.back().get());
    }

    // Il numero di blocchi sta nella configurazione: si apre il file una prima volta per leggerlo.
    std::uint32_t blocks = 0;
    {
        const infernix::artifact::Reader reader(cli.model);
        blocks = static_cast<std::uint32_t>(m5::parse_text_config(reader.directory().component("text").config).blocks.size());
    }
    if (blocks <= kSplit) { throw std::runtime_error("too few blocks for selected split"); }
    const std::vector<std::uint32_t> ends{kSplit, blocks};
    const m5::Model model(cli.model, devices, ends, cli.mtp);

#ifdef PLANCIA_NANO
    if (!model.nano()) { throw std::invalid_argument("expected Nano weights"); }
    if (!cli.mtp && !cli.draft_vocab.empty()) { throw std::invalid_argument("--draft-vocab requires --mtp"); }
#endif
    m5::ProgramOptions options;
    options.max_context = cli.context;
    for (std::size_t index = 0; index < devices.size(); ++index) {
        const infernix::DeviceGuard guard(devices[index]->device);
        std::size_t free_bytes = 0, total_bytes = 0;
        CUDA_CHECK(cudaMemGetInfo(&free_bytes, &total_bytes));
        std::cerr << "GPU " << index << " (" << devices[index]->props.name << "): "
                  << static_cast<double>(free_bytes) / (1ULL << 30) << " GiB free after dense weights, reserve "
                  << cli.reserve_gib[index] << " GiB\n";
        options.segment_cache_bytes.push_back(m5::ProgramOptions::kAllFree);
        options.segment_reserve_bytes.push_back(static_cast<std::uint64_t>(cli.reserve_gib[index] * (1ULL << 30)));
    }
    options.half_caches            = true;
    options.host_experts           = true;
#ifdef PLANCIA_NANO
    options.four_row_verification = cli.mtp;
    options.overlap_nano_experts = true;
    options.nano_fp4_terms = cli.nano_terms;
#endif
    options.paired_verification    = cli.mtp;
    options.expert_swaps_per_token = (cli.mtp || cli.fixed_placement) ? 0 : kWarmSwaps;
    options.prefill_tokens         = kPrefillTokens;
    options.span_tokens            = kSpanTokens;
    options.tensor_prefill         = true;
    options.prefill_helper         = -1; // la scheda col collegamento piu' veloce, misurato
    options.parallel_segments      = true;
    options.pinned_expert_bytes    = static_cast<std::uint64_t>(cli.pin_gib * (1ULL << 30));
    if (!cli.placement.empty()) { options.expert_priority = read_placement(cli.placement, blocks, model.config().moe.experts); }

    service.loading("Loading experts into VRAM and RAM");
    // Reserve the predictor first so the expert cache respects the desktop VRAM margin.
    std::unique_ptr<m5::MtpHead> predictor;
    if (cli.mtp) {
#ifdef PLANCIA_NANO
        predictor = std::make_unique<m5::MtpHead>(model, *devices.back(), 8192);
        if (cli.nano_terms) { predictor->set_nano_fp4(cli.nano_terms); }
        if (!cli.draft_vocab.empty()) { predictor->set_draft_vocab(m5::read_draft_ids(cli.draft_vocab)); }
#else
        predictor = std::make_unique<m5::MtpHead>(model, *devices.back(), 8192, 32);
#endif
        std::cerr << "MTP hybridgate, pinned bytes " << predictor->pinned_bytes() << " byte\n";
    }
    m5::Program program(model, devices, options);
    const auto& made = program.counters();
    std::cerr << "context " << cli.context << " FP16 rows, experts: " << static_cast<double>(made.device_expert_bytes) / (1ULL << 30)
              << " GiB in VRAM, " << static_cast<double>(made.host_bytes) / (1ULL << 30) << " GiB in RAM, loaded in "
              << made.residency_seconds << " s\n";

    service.loading("Preparing vocabulary");
    const fe::Tekken tekken(model.vocabulary(), static_cast<int>(model.config().special_count));
    const Frontend frontend{tekken, cli.context, cli.effort};
    Generator generator(program, tekken, model.config().eos_token_id, predictor.get(), cli.fixed_placement);
    service.publish(frontend);
    std::cerr << "ready in " << seconds_since(start) << " s at http://" << cli.host << ':' << cli.port << "/v1\n";

    for (;;) {
        const auto job = service.queue().pop();
        if (job->cancelled) { continue; }
        try {
            generator.run(*job);
        } catch (const std::exception& error) {
            std::cerr << "request " << job->number << " failed: " << error.what() << '\n';
            Event failed;
            failed.kind = Event::Kind::Failed;
            failed.text = std::string("engine error: ") + error.what();
            job->push(std::move(failed));
            // Lo stato a meta' non e' riusabile. Se nemmeno l'azzeramento riesce, il contesto CUDA
            // e' perso: si esce e Plancia lo mostra, invece di fallire ogni richiesta seguente.
            try {
                generator.reset();
            } catch (const std::exception& lost) { die(lost.what()); }
        }
    }
}

} // namespace

int main(int argc, char** argv) {
    try {
        const Cli cli = parse_cli(argc, argv);
        // Lo split presume 0 = PRO 4000 e 1 = 5080 (desktop), cioe' l'ordine del bus; CUDA da sola
        // le numera per velocita'. Va deciso prima di ogni chiamata CUDA.
        if (!std::getenv("CUDA_DEVICE_ORDER")) { _putenv_s("CUDA_DEVICE_ORDER", "PCI_BUS_ID"); }
        // Vive quanto il processo: i suoi thread HTTP non si fermano prima di _Exit.
        auto* const service = new Service(cli.context);
        service->listen(cli.host, cli.port);
        serve(cli, *service);
    } catch (const std::exception& error) { die(error.what()); }
}
