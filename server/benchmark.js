'use strict';
// Benchmark: una coda sola, un modello alla volta, preset x ripetizioni x prompt.
// Regole di convivenza: i motori accesi fuori da Plancia non si fermano mai, quello di
// Plancia si cambia solo fra i preset scelti e mai con richieste in corso, e se un altro lavoro riserva
// C:/AI/infernix/gpu.lock (qui soltanto letto) la coda non parte o si ferma.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const cfg = require('./config');

const GPU_LOCK = 'C:/AI/infernix/gpu.lock';
const CLIENT = 'Plancia Benchmark';
const LIMITS = {
  presets: 20, prompts: 50, skills: 20, repeats: 20, jobs: 300, maxTokens: 1048576,
  results: 500,            // più di "jobs": una prova non cancella i propri risultati
  text: 400000,            // caratteri per campo di testo
  bytes: 16 * 1024 * 1024, // dimensione complessiva dello storico
};
const TIMES = { poll: 250, idle: 10 * 60000, stop: 60000, externalBack: 20000, abortGrace: 10000 };
const NUMBERS = ['ms', 'firstTokMs', 'promptTokens', 'outputTokens', 'tokS', 'prefillTokS'];

// Solo ENOENT vuol dire "libero": se il lock non si riesce a leggere, si considera preso.
function lockPresent(file) {
  try { fs.lstatSync(file); return true; } catch (e) { return e.code !== 'ENOENT'; }
}

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port });
    const end = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(800, () => end(false));
    s.once('connect', () => end(true));
    s.once('error', () => end(false));
  });
}

// Le dipendenze si caricano al primo uso: evita cicli fra moduli e tiene le prove
// lontane da runner.js, che appena caricato sonda le porte dei preset.
const DEFAULT_DEPS = {
  get runner() { return require('./runner'); },
  get proxy() { return require('./proxy'); },
  get inference() { return require('./inference'); },
  get library() { return require('./library'); },
  get activity() { return require('./activity'); },
  loadPresets: cfg.loadPresets,
  file: path.join(cfg.DATA, 'benchmark.json'),
  gpuLocked() {
    const {status,presetId}=this.runner.state;
    return require('./gpu').foreignLock(['starting','ready','stopping'].includes(status)?presetId:null);
  },
  portOpen,
  times: TIMES,
  limits: LIMITS,
};

class Cancelled extends Error {}
// Ferma tutta la coda; gli altri errori riguardano solo la prova o il preset in corso.
class Fatal extends Error {}

function ids(value, what, max) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || !v)) throw new Error(`${what}: a list of identifiers is required.`);
  const list = [...new Set(value)];
  if (list.length > max) throw new Error(`${what}: at most ${max} allowed.`);
  return list;
}

function number(value, what, min, max, integer) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`${what}: must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}.`);
  }
  return value;
}

function createBenchmark(overrides = {}) {
  const deps = Object.create(DEFAULT_DEPS, Object.getOwnPropertyDescriptors(overrides));
  const T = Object.assign({}, TIMES, overrides.times);
  const L = Object.assign({}, LIMITS, overrides.limits);

  const bench = { running: false, progress: { done: 0, total: 0, label: '' }, error: null };
  let results = null;      // più recenti prima; letti dal disco al primo uso
  let controller = null;
  let finished = Promise.resolve();
  const sizes = new WeakMap();

  // ---------------------------------------------------------------- storico
  function load() {
    if (results) return results;
    results = [];
    let raw;
    try { raw = fs.readFileSync(deps.file, 'utf8'); }
    catch (e) {
      // File presente ma illeggibile: non si parte da vuoto, altrimenti verrebbe sovrascritto.
      if (e.code !== 'ENOENT') { results = null; throw new Error(`Benchmark history cannot be read: ${e.message}`); }
      return results;
    }
    try {
      const list = JSON.parse(raw).results;
      if (!Array.isArray(list)) throw new Error('unexpected format');
      results = list.filter((r) => r && typeof r === 'object' && typeof r.id === 'string');
      prune();
    } catch (e) {
      const aside = `${deps.file}.damaged-${Date.now()}`;
      console.error(`[benchmark] invalid history (${e.message}), kept in ${aside}`);
      try { fs.renameSync(deps.file, aside); }
      catch (err) { results = null; throw new Error(`Benchmark history is damaged and cannot be moved: ${err.message}`); }
    }
    return results;
  }

  function sizeOf(r) {
    if (!sizes.has(r)) sizes.set(r, Buffer.byteLength(JSON.stringify(r)));
    return sizes.get(r);
  }

  function prune() {
    let total = 0, keep = 0;
    while (keep < results.length && keep < L.results) {
      total += sizeOf(results[keep]);
      if (keep > 0 && total > L.bytes) break;   // l'ultimo risultato resta comunque
      keep++;
    }
    results.length = keep;
  }

  async function save(result) {
    results.unshift(result);
    prune();
    for (let attempt = 0; ; attempt++) {
      try { cfg.writeJson(deps.file, { results }); return; }
      catch (e) {
        // Su Windows un antivirus può tenere il file aperto per un attimo.
        if (attempt < 4 && ['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { await pause(50 * (attempt + 1)); continue; }
        throw new Fatal(`Results not saved to disk: ${e.message}`);
      }
    }
  }

  // ------------------------------------------------------------------ attese
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  function check(signal) { if (signal && signal.aborted) throw new Cancelled(); }

  // true appena test() è vero, false allo scadere; l'annullamento interrompe subito.
  async function until(test, timeout, signal) {
    const limit = Date.now() + timeout;
    for (;;) {
      check(signal);
      if (test()) return true;
      if (Date.now() >= limit) return false;
      await new Promise((resolve) => {
        const end = () => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', end); resolve(); };
        const timer = setTimeout(end, T.poll);
        if (signal) signal.addEventListener('abort', end, { once: true });
      });
    }
  }

  function label(text) { bench.progress.label = text; }
  function note(level, text) { try { deps.activity.add('app', level, text); } catch { /* il registro non deve fermare la coda */ } }

  const requestsActive = () => deps.proxy.totals.active > 0;
  function checkLock() {
    if (deps.gpuLocked()) throw new Fatal('The GPU is reserved for another job (gpu.lock present): try again when it has finished.');
  }

  async function waitIdle(signal) {
    if (requestsActive()) label('Waiting for active requests to finish');
    if (!await until(() => !requestsActive(), T.idle, signal)) throw new Fatal('Requests from other clients are still active: benchmark stopped without interrupting them.');
  }

  // Un motore in ascolto che non è quello di Plancia può occupare VRAM anche se la sonda
  // di runner.js non l'ha ancora visto.
  async function checkPorts(exceptPort) {
    const ports = [...new Set(deps.loadPresets().map((p) => p.port).filter((p) => p && p !== exceptPort))];
    const open = await Promise.all(ports.map((p) => deps.portOpen(p)));
    const busy = ports.filter((_, i) => open[i]);
    if (busy.length) throw new Fatal(`Another server is running on port ${busy.join(', ')}: it will not be stopped, so the model cannot be changed.`);
  }

  // ------------------------------------------------------------------ motore
  const serving = (s) => s.status === 'ready' || s.status === 'external';
  const identity = (s) => JSON.stringify([s.presetId, s.port, s.pid, s.modelId]);

  async function stopOwned(signal, expected) {
    const { runner } = deps;
    for (;;) {
      await waitIdle(signal);
      checkLock();
      check(signal);
      if (runner.state.status !== 'ready' || identity(runner.state) !== expected) throw new Fatal('The active model changed during the benchmark.');
      if (!requestsActive()) break;
    }
    // Nessun await fra l'ultimo controllo e qui: stop() passa subito a "stopping" e il
    // proxy da quel momento rifiuta le richieste nuove, quindi non se ne tronca nessuna.
    label('Unloading from memory: ' + (runner.state.modelId || runner.state.presetId));
    const stopping = runner.stop();
    await stopping;
    // L'arresto, una volta chiesto, si attende sempre fino in fondo.
    if (!await until(() => !['stopping', 'ready'].includes(runner.state.status), T.stop)) throw new Fatal('The previous model did not shut down in time.');
    check(signal);
  }

  // Porta in servizio il preset scelto e restituisce l'identità del motore.
  async function activate(target, signal) {
    const { runner } = deps;
    const state = runner.state;
    checkLock();
    if (target.identity) {       // "solo il modello attivo": nessun cambio di motore
      if (!serving(state) || identity(state) !== target.identity) throw new Fatal('The active model changed before the benchmark started.');
      return target.identity;
    }
    if (serving(state) && state.presetId === target.id) return identity(state);
    if (state.status === 'external') throw new Fatal('A model is running outside Plancia: it will not be stopped, so switching to another preset is not possible.');
    if (['starting', 'stopping'].includes(state.status)) throw new Fatal('The engine is already changing state: try again shortly.');

    label(`Preparing ${target.name}`);
    if (state.status === 'ready') {
      const before = identity(state);
      await checkPorts(state.port);
      await stopOwned(signal, before);
    }
    await checkPorts(null);
    check(signal);
    checkLock();
    if (!['stopped', 'failed'].includes(state.status)) throw new Fatal('Another model started in the meantime: benchmark stopped.');

    label(`Loading ${target.name}`);
    const loadStart = Date.now();
    await runner.start(target.id);
    const mine = identity(state);
    const abandon = async () => {
      // Si chiude solo il motore lanciato qui sopra, e solo se sta ancora caricando.
      if (state.status !== 'starting' || identity(state) !== mine) return;
      await runner.stop();
      await until(() => state.status !== 'stopping', T.stop);
    };
    try {
      let why = null;
      // La scadenza del caricamento è quella del preset, gestita da runner.js.
      await until(() => { if (state.error) why = state.error; return !['starting', 'stopping'].includes(state.status); }, Infinity, signal);
      if (state.status === 'external') throw new Fatal('An external model replaced the one being loaded: benchmark stopped.');
      if (state.status !== 'ready') throw new Error(`"${target.name}" did not load: ${why || state.error || 'the engine exited.'}`);
      if (state.presetId !== target.id) throw new Fatal('The active model changed during the benchmark.');
    } catch (e) {
      if (e instanceof Cancelled) await abandon();
      throw e;
    }
    target.loadMs = Date.now() - loadStart;
    return identity(state);
  }

  // Prima di ogni prova: stesso motore, GPU non riservata, nessun'altra richiesta in corso.
  async function ready(expected, external, signal) {
    const { state } = deps.runner;
    await waitIdle(signal);
    checkLock();
    // Un motore esterno molto occupato può saltare una sonda e risultare spento per qualche secondo.
    if (external && state.status === 'stopped') await until(() => state.status !== 'stopped', T.externalBack, signal);
    if (serving(state) && identity(state) !== expected) throw new Fatal('The active model changed during the benchmark.');
    if (['starting', 'stopping'].includes(state.status)) throw new Fatal('The engine was started or stopped by something else during the benchmark.');
    if (!serving(state)) throw new Error(state.error || 'The model shut down.');
  }

  // ------------------------------------------------------------------- prove
  async function generate(run, job, signal) {
    let partial = '';
    const work = Promise.resolve().then(() => deps.inference.generate({
      messages: [{ role: 'user', content: job.prompt.text }],
      skillIds: run.skillIds.slice(), maxTokens: run.maxTokens, temperature: run.temperature,
      signal, client: CLIENT,
      onDelta: (t) => { if (partial.length < L.text) partial += t; },
    }));
    work.catch(() => {});
    let onAbort, timer;
    // Se generate() non reagisce all'annullamento la coda si libera comunque.
    const aborted = new Promise((_, reject) => {
      onAbort = () => { timer = setTimeout(() => reject(new Cancelled()), T.abortGrace); };
      if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const out = await Promise.race([work, aborted]);
      if (!out || typeof out.text !== 'string') throw new Error('The model did not return a valid response.');
      return { out, error: null };
    } catch (e) {
      check(signal);
      return { out: { text: partial }, error: (e && e.message) || String(e) };
    } finally { clearTimeout(timer); signal.removeEventListener('abort', onAbort); }
  }

  function makeResult(run, target, job, out, error) {
    const cut = (v) => (typeof v === 'string' ? v.slice(0, L.text) : '');
    const r = {
      id: crypto.randomUUID(), runId: run.id, at: Date.now(), presetId: target.id, presetName: target.name,
      promptId: job.prompt.id, promptName: job.prompt.name, prompt: job.prompt.text,
      skillIds: run.skillIds.slice(), iteration: job.iteration, maxTokens: run.maxTokens ?? null, temperature: run.temperature ?? null,
      error, text: cut(out.text), reasoning: cut(out.reasoning), model: typeof out.model === 'string' ? out.model : null,
    };
    const check = !error && require('./industry').evaluate(job.prompt, out.text);
    r.category = job.prompt.category || '';
    r.score = check ? check.score : null;
    r.check = check ? check.detail : null;
    r.loadMs = target.loadMs ?? null;
    r.tokSSource = out.tokSSource ?? null;
    r.prefillSource = out.prefillSource ?? null;
    for (const k of NUMBERS) r[k] = typeof out[k] === 'number' && Number.isFinite(out[k]) ? out[k] : null;
    if ((out.text || '').length > L.text || (out.reasoning || '').length > L.text) r.truncated = true;
    return r;
  }

  async function execute(run, signal) {
    const problems = [];
    let failed = 0;
    for (let t = 0; t < run.targets.length; t++) {
      const target = run.targets[t];
      const endOfTarget = (t + 1) * run.jobs.length;
      let expected, job = run.jobs[0];
      try {
        bench.progress.modelIndex = t + 1;
        bench.progress.models = run.targets.length;
        bench.progress.queue = run.targets.map(p => p.name);
        expected = await activate(target, signal);
        const external = deps.runner.state.status === 'external';
        for (job of run.jobs) {
          await ready(expected, external, signal);
          check(signal);
          label(`${target.name}: ${job.prompt.name}${run.repeats > 1 ? ` (${job.iteration} of ${run.repeats})` : ''}`);
          const r = await generate(run, job, signal);
          check(signal);
          const now = deps.runner.state;
          if (!r.error && serving(now) && identity(now) !== expected) r.error = 'The active model changed during the response: invalid measurement.';
          if (r.error) failed++;
          await save(makeResult(run, target, job, r.out, r.error));
          bench.progress.done++;
        }
      } catch (e) {
        if (e instanceof Cancelled || e instanceof Fatal) throw e;
        // Preset non avviabile o motore caduto: un solo errore registrato, poi il preset successivo.
        check(signal);
        problems.push(`${target.name}: ${e.message}`);
        await save(makeResult(run, target, job, {}, e.message));
        bench.progress.done = endOfTarget;
      }
    }
    if (failed) problems.push(failed === 1 ? 'One run failed.' : `${failed} runs failed.`);
    return problems;
  }

  async function runQueue(run, signal) {
    try {
      const problems = await execute(run, signal);
      bench.error = problems.length ? problems.join('\n') : null;
      label(problems.length ? 'Finished with errors' : 'Completed');
      note(problems.length ? 'warn' : 'ok', `Benchmark finished: ${bench.progress.done} of ${bench.progress.total} runs${problems.length ? ', with errors' : ''}.`);
    } catch (e) {
      if (e instanceof Cancelled) {
        label('Stopped');
        note('info', `Benchmark stopped: ${bench.progress.done} of ${bench.progress.total} runs.`);
      } else {
        bench.error = e.message;
        label('Stopped by an error');
        note('warn', `Benchmark stopped by an error: ${e.message}`);
      }
    } finally { controller = null; bench.running = false; }
  }

  // ------------------------------------------------------------------- comandi
  function prepare(body) {
    const b = body && typeof body === 'object' ? body : {};
    const presetIds = ids(b.presetIds, 'Presets', L.presets);
    const promptIds = ids(b.promptIds, 'Prompts', L.prompts);
    const skillIds = ids(b.skillIds, 'Skills', L.skills);
    if (!promptIds.length) throw new Error('Choose at least one prompt.');
    const repeats = b.repeats == null ? 1 : number(b.repeats, 'Repeats', 1, L.repeats, true);
    const maxTokens = b.maxTokens == null ? undefined : number(b.maxTokens, 'Maximum tokens', 1, L.maxTokens, true);
    const temperature = b.temperature == null ? undefined : number(b.temperature, 'Temperature', 0, 2, false);

    const library = deps.library.get();
    const prompts = promptIds.map((id) => {
      const p = library.prompts.find((x) => x.id === id);
      if (!p || typeof p.text !== 'string' || !p.text.trim()) throw new Error(`Unknown or empty prompt: ${id}`);
      return { id: p.id, name: p.name || p.id, text: p.text, category: p.category };
    });
    for (const id of skillIds) if (!library.skills.some((s) => s.id === id)) throw new Error(`Unknown skill: ${id}`);

    const { runner } = deps;
    const { state } = runner;
    if (deps.gpuLocked()) throw new Error('The GPU is reserved for another job (gpu.lock present): try again when it has finished.');
    if (['starting', 'stopping'].includes(state.status)) throw new Error('The engine is starting or stopping: try again when it has finished.');
    if (requestsActive()) throw new Error('Requests are active: wait for them to finish before starting the benchmark.');

    const presets = deps.loadPresets();
    let targets;
    if (!presetIds.length) {
      if (!serving(state)) throw new Error('No model is running: start one or choose the presets to test.');
      const p = presets.find((x) => x.id === state.presetId);
      targets = [{ id: state.presetId, name: p ? p.name : state.modelId || 'Active model', identity: identity(state) }];
    } else {
      targets = presetIds.map((id) => {
        const p = presets.find((x) => x.id === id);
        if (!p) throw new Error(`Unknown preset: ${id}`);
        if (!(serving(state) && state.presetId === id)) {
          if (state.status === 'external') throw new Error('A model is running outside Plancia: it will not be stopped, so you can only test that one.');
          if (p.disabled) throw new Error(`"${p.name}": ${p.disabled}`);
          const missing = runner.presetView(p).missing;
          if (missing.length) throw new Error(`"${p.name}": missing files:\n${missing.join('\n')}`);
        }
        return { id, name: p.name || id };
      });
      // Il modello già acceso va per primo: si risparmia un caricamento.
      if (serving(state)) targets.sort((a, c) => (c.id === state.presetId) - (a.id === state.presetId));
    }
    // Tutti i prompt, poi di nuovo tutti: ripetere subito lo stesso prompt misurerebbe
    // soprattutto la cache del motore.
    const jobs = [];
    for (let i = 1; i <= repeats; i++) for (const prompt of prompts) jobs.push({ prompt, iteration: i });
    const total = targets.length * jobs.length;
    if (total > L.jobs) throw new Error(`Too many runs at once: ${total}, the maximum is ${L.jobs}.`);
    return { id: crypto.randomUUID(), targets, jobs, skillIds, repeats, maxTokens, temperature, total };
  }

  // Tutta sincrona fino a "running = true": due richieste vicine non avviano due code.
  function start(body) {
    if (bench.running) throw new Error('A benchmark is already running.');
    const run = prepare(body);
    load();
    bench.running = true;
    bench.error = null;
    bench.progress = { done: 0, total: run.total, label: 'Starting' };
    controller = new AbortController();
    note('info', `Benchmark started: ${run.total} runs.`);
    finished = runQueue(run, controller.signal);
    return { ok: true, runId: run.id, total: run.total };
  }

  function stop() {
    if (controller && !controller.signal.aborted) {
      label('Stopping');
      controller.abort();
    }
    return { ok: true, running: bench.running };
  }

  const status = () => {
    const {queue,models,modelIndex,...basic} = bench.progress;
    return {running: bench.running, progress: bench.running ? {...basic,queue,models,modelIndex} : basic,error: bench.error};
  };
  const view = () => { const list = load(); return Object.assign(status(), { results: list.slice(), newestFirst: true }); };

  return {
    start, stop, status, view,
    busy: () => bench.running,
    settled: () => finished,
    routes: {
      'GET /api/bench': async () => view(),
      'POST /api/bench/start': async (b) => start(b),
      'POST /api/bench/stop': async () => stop(),
    },
  };
}

module.exports = Object.assign(createBenchmark(), { createBenchmark, lockPresent, GPU_LOCK });
