'use strict';
// Telemetria delle richieste passate dal proxy: lettura di token e tempi dalle
// risposte dei motori, registro delle ultime chiamate concluse e GET /api/metrics.
// Nel registro finiscono solo numeri, nome del programma, modello e tipo di
// richiesta: mai testo, indirizzi, intestazioni o identificativi dei client.
const fs = require('fs');
const path = require('path');
const { StringDecoder } = require('string_decoder');
const cfg = require('./config');

const MAX = 2000;
const FILE = path.join(cfg.DATA, 'metrics.json');
const FILE_MAX = 8 * 1024 * 1024;      // un registro sano sta sotto 1 MB
const BODY_MAX = 32 * 1024 * 1024;     // oltre, la risposta passa comunque ma non si analizza
const SAVE_DELAY = 5000;

// ------------------------------------------------------------ lettura delle risposte
const count = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
const positive = (v) => (Number.isFinite(v) && v > 0 ? v : null);
const maxOf = (a, b) => (a == null ? b : b == null ? a : Math.max(a, b));
const text = (v) => typeof v === 'string' && v.length > 0;

// L'evento porta testo generato? Non contano i frammenti di solo ruolo o vuoti, che
// molti motori mandano prima ancora di leggere il prompt. Contano ragionamento e strumenti.
function hasOutput(j) {
  if (typeof j.type === 'string') {
    if (j.type === 'content_block_delta') return !!j.delta && (text(j.delta.text) || text(j.delta.thinking) || text(j.delta.partial_json));
    if (/^response\..+\.delta$/.test(j.type)) return text(j.delta);
  }
  if (Array.isArray(j.choices)) {
    return j.choices.some((c) => {
      if (!c) return false;
      if (text(c.text)) return true;
      const d = c.delta;
      if (!d) return false;
      if (text(d.content) || text(d.reasoning_content) || text(d.reasoning) || text(d.refusal)) return true;
      if (Array.isArray(d.content) && d.content.some((p) => p && (text(p.text) || text(p.thinking)))) return true;
      const calls = [].concat(d.tool_calls || [], d.function_call ? [{ function: d.function_call }] : []);
      return calls.some((t) => t && t.function && (text(t.function.name) || text(t.function.arguments)));
    });
  }
  return text(j.content) && 'stop' in j;   // /completion nativo di llama.cpp
}

const isFinal = (j) => j.type === 'message_stop' || j.type === 'response.completed' || j.type === 'response.incomplete';

// Legge i conteggi solo dai campi previsti dai protocolli: un testo generato che
// contiene "completion_tokens" non li può falsare. I conteggi parziali crescono: vale il massimo.
function readUsage(j, u) {
  for (const x of [j.usage, j.message && j.message.usage, j.response && j.response.usage]) {
    if (!x || typeof x !== 'object') continue;
    u.output = maxOf(u.output, count(x.completion_tokens) ?? count(x.output_tokens));
    const details = x.prompt_tokens_details || x.input_tokens_details || {};
    // Anthropic tiene fuori da input_tokens la parte presa dalla cache; OpenAI la comprende.
    const read = count(x.cache_read_input_tokens), made = count(x.cache_creation_input_tokens);
    const inp = count(x.prompt_tokens) ?? count(x.input_tokens);
    if (inp != null) u.prompt = maxOf(u.prompt, inp + (read || 0) + (made || 0));
    u.cached = maxOf(u.cached, count(details.cached_tokens) ?? read);
  }
  const t = j.timings || (j.response && j.response.timings);
  if (t && typeof t === 'object') u.timings = t;
}

// Un misuratore per risposta. push() riceve i byte così come arrivano: gli eventi SSE e i
// caratteri UTF-8 possono essere spezzati ovunque. I tempi sono ms di un orologio monotono.
function createMeter({ stream, onToken, onEvent } = {}) {
  const usage = { output: null, prompt: null, cached: null, timings: null };
  const m = { pieces: 0, firstAt: null, lastAt: null, terminal: false, failed: false, push, end, usage };
  const dec = new StringDecoder('utf8');
  let line = '', data = [], size = 0, skip = false;
  const body = [];

  function read(raw, at) {
    let j;
    try { j = JSON.parse(raw); } catch { return; }
    if (!j || typeof j !== 'object') return;
    readUsage(j, usage);
    if (onEvent) onEvent(j);
    if (j.error || j.type === 'error' || j.type === 'response.failed') m.failed = true;
    if (!stream) return;
    if (isFinal(j)) m.terminal = true;
    if (hasOutput(j)) {
      m.pieces++;
      if (m.firstAt == null) m.firstAt = at;
      m.lastAt = at;
      if (onToken) onToken();
    }
  }
  function dispatch(at) {
    const raw = data.join('\n'), drop = skip;
    data = []; size = 0; skip = false;
    if (drop || !raw) return;
    if (raw.trim() === '[DONE]') { m.terminal = true; return; }
    read(raw, at);
  }
  function onLine(l, at) {
    if (l.endsWith('\r')) l = l.slice(0, -1);
    if (!l) return dispatch(at);
    if (!l.startsWith('data:') || skip) return;
    data.push(l.slice(l[5] === ' ' ? 6 : 5));
  }
  function feed(s, at) {
    const parts = s.split('\n');
    for (let i = 0; i < parts.length; i++) {
      size += parts[i].length;
      if (size > BODY_MAX) { skip = true; data = []; line = ''; }
      if (!skip) line += parts[i];
      else if (i < parts.length - 1) line = parts[i] === '' || parts[i] === '\r' ? '' : 'x';
      if (i < parts.length - 1) { const l = line; line = ''; onLine(l, at); }
    }
  }
  function push(chunk, at) {
    if (stream) return feed(dec.write(chunk), at);
    size += chunk.length;
    if (size > BODY_MAX) { body.length = 0; skip = true; } else if (!skip) body.push(chunk);
  }
  function end(at) {
    if (!stream) { if (body.length) read(Buffer.concat(body).toString('utf8'), at); body.length = 0; return; }
    feed(dec.end(), at);
    if (line) { const l = line; line = ''; onLine(l, at); }
    dispatch(at);               // alcuni motori chiudono senza la riga vuota finale
  }
  return m;
}

// Numeri finali di una chiamata; null quando il valore non è noto, mai una stima spacciata per misura.
// - tokS: velocità di scrittura. Quella dichiarata dal motore ('motore'); altrimenti i token
//   arrivati dopo il primo frammento diviso il tempo fra primo e ultimo frammento ('proxy').
// - prefillTokS: lettura del prompt, senza i token presi dalla cache quando il motore li dichiara.
// - e2eTokS: token scritti / durata totale, attesa compresa: sempre definibile, non è la velocità di scrittura.
function summarize(m, { ms, sentMs = 0, startAt = 0 }) {
  const u = m.usage, t = u.timings || {};
  const cacheN = count(t.cache_n);
  const out = u.output ?? count(t.predicted_n) ?? null;
  const inp = u.prompt ?? (count(t.prompt_n) != null ? count(t.prompt_n) + (cacheN || 0) : null);
  const cached = u.cached ?? cacheN;
  const r = { outputTokens: out, promptTokens: inp, cachedTokens: cached, tokS: null, tokSSource: null, prefillTokS: null, prefillSource: null, e2eTokS: null };
  const round1 = (v) => Math.round(v * 10) / 10;

  // Un motore che consegna tutto in pochi blocchi non si può cronometrare da fuori.
  const steady = m.pieces >= 2 && out != null && out / m.pieces <= 16;
  const genMs = m.pieces ? m.lastAt - m.firstAt : 0;
  if (t.predicted_n > 1 && positive(t.predicted_ms)) {
    r.tokS = round1(positive(t.predicted_per_second) ?? (t.predicted_n / t.predicted_ms) * 1000); r.tokSSource = 'motore';
  } else if (steady && out > 1 && genMs >= 200) {
    r.tokS = round1((out * (m.pieces - 1) / m.pieces / genMs) * 1000); r.tokSSource = 'proxy';
  }
  const fresh = inp == null ? null : inp - (cached || 0);
  const waitMs = m.firstAt == null ? 0 : m.firstAt - startAt - sentMs;
  if (t.prompt_n > 1 && positive(t.prompt_ms)) {
    r.prefillTokS = Math.round(positive(t.prompt_per_second) ?? (t.prompt_n / t.prompt_ms) * 1000); r.prefillSource = 'motore';
  } else if (steady && fresh > 1 && waitMs > 200) {
    r.prefillTokS = Math.round((fresh / waitMs) * 1000); r.prefillSource = 'proxy';
  }
  if (out > 0 && ms > 0) r.e2eTokS = round1((out / ms) * 1000);
  return r;
}

// ------------------------------------------------------------ registro persistente
// Solo le chiamate che fanno generare il modello: elenchi di modelli e conteggi di token
// riempirebbero il registro. Il filtro garantisce anche che il percorso salvato sia uno di questi.
const GENERATION = /^\/(?:v1\/)?(?:chat\/completions|completions?|responses|messages|infill)$/;
const isGeneration = (method, p) => method === 'POST' && GENERATION.test(p);

const NUMBERS = ['n', 't', 'ms', 'status', 'ttfbMs', 'firstTokMs', 'liveTokens', 'promptTokens', 'cachedTokens', 'outputTokens', 'tokS', 'prefillTokS', 'e2eTokS'];
const SOURCES = ['motore', 'proxy'];

function label(v, max) {
  // Un modello indicato con un percorso locale perde la cartella, che può contenere il nome utente.
  let s = String(v).replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  if (/^[a-z]:[\\/]|^[\\/]/i.test(s)) s = s.split(/[\\/]/).filter(Boolean).pop() || '';
  return s.slice(0, max) || null;
}

// Copia con soli campi ammessi e del tipo giusto: vale sia in scrittura sia rileggendo il file.
function clean(rec) {
  if (!rec || typeof rec !== 'object' || rec.done !== true || !isGeneration(rec.method, rec.path)) return null;
  if (!(rec.t > 0) || !Number.isFinite(rec.ms)) return null;
  const o = {};
  for (const k of NUMBERS) o[k] = Number.isFinite(rec[k]) && rec[k] >= 0 ? rec[k] : null;
  o.id = `${o.t}-${o.n}`;
  o.method = 'POST'; o.path = rec.path;
  o.client = label(rec.client ?? '?', 40) || '?';
  o.model = rec.model == null ? null : label(rec.model, 200);
  o.stream = rec.stream === true; o.done = true; o.aborted = rec.aborted === true; o.failed = rec.failed === true;
  for (const k of ['tokSSource', 'prefillSource']) o[k] = SOURCES.includes(rec[k]) ? rec[k] : null;
  return o;
}

function load() {
  try {
    if (fs.statSync(FILE).size > FILE_MAX) throw new Error('file troppo grande');
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!j || !Array.isArray(j.requests)) throw new Error('formato sconosciuto');
    return j.requests.map(clean).filter(Boolean).slice(-MAX);
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    // Niente messaggio originale: quello di JSON.parse riporta pezzi del file.
    console.error('[metriche] registro illeggibile: messo da parte come metrics.json.corrotto');
    try { fs.renameSync(FILE, FILE + '.corrotto'); } catch { /* si riparte comunque da zero */ }
    return [];
  }
}

const log = load();
let timer = null, dirty = false;

function flush() {
  clearTimeout(timer); timer = null;
  if (!dirty) return true;
  const tmp = FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, requests: log }), 'utf8');
    fs.renameSync(tmp, FILE);
    dirty = false;
    return true;
  } catch (e) {               // disco pieno o file in uso: riprova alla prossima richiesta
    if (e.code !== 'ENOENT') console.error(`[metriche] salvataggio non riuscito (${e.code || 'errore'})`);
    return false;
  }
}
process.on('exit', flush);

function record(rec) {
  const o = clean(rec);
  if (!o) return;
  log.push(o);
  if (log.length > MAX) log.splice(0, log.length - MAX);
  dirty = true;
  if (!timer) { timer = setTimeout(flush, SAVE_DELAY); timer.unref(); }
}

const routes = {
  // Ultime 2000 chiamate concluse, dalla più vecchia alla più recente (ordine di conclusione).
  'GET /api/metrics': async () => ({ requests: log.slice() }),
};

module.exports = { routes, record, flush, createMeter, summarize, isGeneration, MAX, FILE };
