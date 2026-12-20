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
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || !v)) throw new Error(`${what}: serve un elenco di identificativi.`);
  const list = [...new Set(value)];
  if (list.length > max) throw new Error(`${what}: al massimo ${max}.`);
  return list;
}

function number(value, what, min, max, integer) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`${what}: serve un numero ${integer ? 'intero ' : ''}fra ${min} e ${max}.`);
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
      if (e.code !== 'ENOENT') { results = null; throw new Error(`Storico dei benchmark non leggibile: ${e.message}`); }
      return results;
    }
    try {
      const list = JSON.parse(raw).results;
      if (!Array.isArray(list)) throw new Error('formato inatteso');
      results = list.filter((r) => r && typeof r === 'object' && typeof r.id === 'string');
      prune();
    } catch (e) {
      const aside = `${deps.file}.rovinato-${Date.now()}`;
      console.error(`[benchmark] storico non valido (${e.message}), conservato in ${aside}`);
      try { fs.renameSync(deps.file, aside); }
      catch (err) { results = null; throw new Error(`Storico dei benchmark rovinato e non spostabile: ${err.message}`); }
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
        throw new Fatal(`Risultati non salvati su disco: ${e.message}`);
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
    if (deps.gpuLocked()) throw new Fatal('La GPU è riservata a un altro lavoro (gpu.lock presente): riprova quando ha finito.');
  }

  async function waitIdle(signal) {
    if (requestsActive()) label('In attesa che finiscano le richieste in corso');
    if (!await until(() => !requestsActive(), T.idle, signal)) throw new Fatal('Ci sono ancora richieste di altri client in corso: benchmark fermato senza interromperle.');
  }

  // Un motore in ascolto che non è quello di Plancia può occupare VRAM anche se la sonda
  // di runner.js non l'ha ancora visto.
  async function checkPorts(exceptPort) {
    const ports = [...new Set(deps.loadPresets().map((p) => p.port).filter((p) => p && p !== exceptPort))];
    const open = await Promise.all(ports.map((p) => deps.portOpen(p)));
    const busy = ports.filter((_, i) => open[i]);
    if (busy.length) throw new Fatal(`Un altro server è acceso sulla porta ${busy.join(', ')}: non viene fermato, quindi il modello non si può cambiare.`);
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
      if (runner.state.status !== 'ready' || identity(runner.state) !== expected) throw new Fatal('Il modello attivo è cambiato durante il benchmark.');
      if (!requestsActive()) break;
    }
    // Nessun await fra l'ultimo controllo e qui: stop() passa subito a "stopping" e il
    // proxy da quel momento rifiuta le richieste nuove, quindi non se ne tronca nessuna.
    label('Scaricamento dalla memoria di ' + (runner.state.modelId || runner.state.presetId));
    const stopping = runner.stop();
    await stopping;
    // L'arresto, una volta chiesto, si attende sempre fino in fondo.
    if (!await until(() => !['stopping', 'ready'].includes(runner.state.status), T.stop)) throw new Fatal('Il modello precedente non si è chiuso in tempo.');
    check(signal);
  }

  // Porta in servizio il preset scelto e restituisce l'identità del motore.
  async function activate(target, signal) {
    const { runner } = deps;
    const state = runner.state;
    checkLock();
    if (target.identity) {       // "solo il modello attivo": nessun cambio di motore
      if (!serving(state) || identity(state) !== target.identity) throw new Fatal('Il modello attivo è cambiato prima dell\'inizio del benchmark.');
      return target.identity;
    }
    if (serving(state) && state.presetId === target.id) return identity(state);
    if (state.status === 'external') throw new Fatal('C\'è un modello acceso fuori da Plancia: non viene fermato, quindi non si può passare a un altro preset.');
    if (['starting', 'stopping'].includes(state.status)) throw new Fatal('Il motore sta già cambiando stato: riprova fra poco.');

    label(`Preparazione di ${target.name}`);
    if (state.status === 'ready') {
      const before = identity(state);
      await checkPorts(state.port);
      await stopOwned(signal, before);
    }
    await checkPorts(null);
    check(signal);
    checkLock();
    if (!['stopped', 'failed'].includes(state.status)) throw new Fatal('Un altro modello si è acceso nel frattempo: benchmark fermato.');

    label(`Caricamento di ${target.name}`);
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
      if (state.status === 'external') throw new Fatal('Un modello esterno ha preso il posto di quello in caricamento: benchmark fermato.');
      if (state.status !== 'ready') throw new Error(`«${target.name}» non si è caricato: ${why || state.error || 'il motore si è chiuso.'}`);
      if (state.presetId !== target.id) throw new Fatal('Il modello attivo è cambiato durante il benchmark.');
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
    if (serving(state) && identity(state) !== expected) throw new Fatal('Il modello attivo è cambiato durante il benchmark.');
    if (['starting', 'stopping'].includes(state.status)) throw new Fatal('Il motore è stato avviato o fermato da altri durante il benchmark.');
    if (!serving(state)) throw new Error(state.error || 'Il modello si è spento.');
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
      if (!out || typeof out.text !== 'string') throw new Error('Il modello non ha restituito una risposta valida.');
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
          label(`${target.name}: ${job.prompt.name}${run.repeats > 1 ? ` (${job.iteration} di ${run.repeats})` : ''}`);
          const r = await generate(run, job, signal);
          check(signal);
          const now = deps.runner.state;
          if (!r.error && serving(now) && identity(now) !== expected) r.error = 'Il modello attivo è cambiato durante la risposta: misura non valida.';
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
    if (failed) problems.push(failed === 1 ? 'Una prova non è riuscita.' : `${failed} prove non sono riuscite.`);
    return problems;
  }

  async function runQueue(run, signal) {
    try {
      const problems = await execute(run, signal);
      bench.error = problems.length ? problems.join('\n') : null;
      label(problems.length ? 'Terminato con errori' : 'Completato');
      note(problems.length ? 'warn' : 'ok', `Benchmark terminato: ${bench.progress.done} prove su ${bench.progress.total}${problems.length ? ', con errori' : ''}.`);
    } catch (e) {
      if (e instanceof Cancelled) {
        label('Interrotto');
        note('info', `Benchmark interrotto: ${bench.progress.done} prove su ${bench.progress.total}.`);
      } else {
        bench.error = e.message;
        label('Fermato per un errore');
        note('warn', `Benchmark fermato: ${e.message}`);
      }
    } finally { controller = null; bench.running = false; }
  }

  // ------------------------------------------------------------------- comandi
  function prepare(body) {
    const b = body && typeof body === 'object' ? body : {};
    const presetIds = ids(b.presetIds, 'Preset', L.presets);
    const promptIds = ids(b.promptIds, 'Prompt', L.prompts);
    const skillIds = ids(b.skillIds, 'Skill', L.skills);
    if (!promptIds.length) throw new Error('Scegli almeno un prompt.');
    const repeats = b.repeats == null ? 1 : number(b.repeats, 'Ripetizioni', 1, L.repeats, true);
    const maxTokens = b.maxTokens == null ? undefined : number(b.maxTokens, 'Token massimi', 1, L.maxTokens, true);
    const temperature = b.temperature == null ? undefined : number(b.temperature, 'Temperatura', 0, 2, false);

    const library = deps.library.get();
    const prompts = promptIds.map((id) => {
      const p = library.prompts.find((x) => x.id === id);
      if (!p || typeof p.text !== 'string' || !p.text.trim()) throw new Error(`Prompt sconosciuto o vuoto: ${id}`);
      return { id: p.id, name: p.name || p.id, text: p.text, category: p.category };
    });
    for (const id of skillIds) if (!library.skills.some((s) => s.id === id)) throw new Error(`Skill sconosciuta: ${id}`);

    const { runner } = deps;
    const { state } = runner;
    if (deps.gpuLocked()) throw new Error('La GPU è riservata a un altro lavoro (gpu.lock presente): riprova quando ha finito.');
    if (['starting', 'stopping'].includes(state.status)) throw new Error('Il motore si sta avviando o fermando: riprova quando ha finito.');
    if (requestsActive()) throw new Error('Ci sono richieste in corso: aspetta che finiscano prima di avviare il benchmark.');

    const presets = deps.loadPresets();
    let targets;
    if (!presetIds.length) {
      if (!serving(state)) throw new Error('Nessun modello acceso: avviane uno o scegli i preset da provare.');
      const p = presets.find((x) => x.id === state.presetId);
      targets = [{ id: state.presetId, name: p ? p.name : state.modelId || 'Modello attivo', identity: identity(state) }];
    } else {
      targets = presetIds.map((id) => {
        const p = presets.find((x) => x.id === id);
        if (!p) throw new Error(`Preset sconosciuto: ${id}`);
        if (!(serving(state) && state.presetId === id)) {
          if (state.status === 'external') throw new Error('C\'è un modello acceso fuori da Plancia: non viene fermato, quindi puoi provare solo quello.');
          if (p.disabled) throw new Error(`«${p.name}»: ${p.disabled}`);
          const missing = runner.presetView(p).missing;
          if (missing.length) throw new Error(`«${p.name}»: file mancanti:\n${missing.join('\n')}`);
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
    if (total > L.jobs) throw new Error(`Troppe prove in una volta: ${total}, il massimo è ${L.jobs}.`);
    return { id: crypto.randomUUID(), targets, jobs, skillIds, repeats, maxTokens, temperature, total };
  }

  // Tutta sincrona fino a "running = true": due richieste vicine non avviano due code.
  function start(body) {
    if (bench.running) throw new Error('Un benchmark è già in corso.');
    const run = prepare(body);
    load();
    bench.running = true;
    bench.error = null;
    bench.progress = { done: 0, total: run.total, label: 'In partenza' };
    controller = new AbortController();
    note('info', `Benchmark avviato: ${run.total} prove.`);
    finished = runQueue(run, controller.signal);
    return { ok: true, runId: run.id, total: run.total };
  }

  function stop() {
    if (controller && !controller.signal.aborted) {
      label('Interruzione in corso');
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
