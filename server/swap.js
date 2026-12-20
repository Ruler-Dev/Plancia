'use strict';
// Cambio automatico del modello per i client del proxy (cfg.settings.autoSwap === true).
// Una richiesta per un modello diverso da quello acceso entra in coda: un gruppo per modello,
// gruppi in ordine di arrivo. Il gruppo di turno aspetta la fine delle risposte in corso,
// ferma il motore SOLO se è di Plancia, avvia il preset e parte tutto insieme quando è pronto.
// I motori esterni non si fermano mai. Qui non passano né si salvano testi delle conversazioni.
//
// Non richiede index.js né proxy.js (niente cicli): il primo chiama setGuard(), il secondo
// setInflight(). runner.js si carica al primo uso perché appena caricato sonda le porte.

const { autoEligible } = require('./config');
const TIMES = {
  poll: 250,
  vramRetry: 8000,
  wait: 30 * 60000,       // attesa massima in coda, fino all'inizio del cambio
  stop: 60000,            // chiusura del motore precedente
  port: 20000,            // liberazione della sua porta
  loadMargin: 120000,     // oltre la scadenza del preset, che è gestita da runner.js
  failCooldown: 30000,    // dopo un caricamento fallito i client che insistono non lo ripetono subito
};
const LIMITS = { waiting: 64 };

// retryAfter in secondi; senza, ai client si chiede di non riprovare da soli.
class SwapError extends Error {
  constructor(status, type, message, retryAfter = null) { super(message); Object.assign(this, { status, type, retryAfter }); }
}

const DEFAULT_DEPS = {
  get runner() { return require('./runner'); },
  get activity() { return require('./activity'); },
  loadPresets: () => require('./config').loadPresets(),
  enabled: () => require('./config').settings.autoSwap === true,
  // runner.js prende gpu.lock per alcuni preset: quello del motore acceso qui non è un divieto,
  // si libera quando il motore si chiude. Qualunque altro lock, o uno illeggibile, sì.
  gpuLocked: require('./gpu').foreignLock,
  recoverOrphan: require('./gpu').recoverOrphan,
  portOpen: (port) => new Promise((resolve) => {
    const s = require('net').connect({ host: '127.0.0.1', port });
    const end = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(800, () => end(false));
    s.once('connect', () => end(true));
    s.once('error', () => end(false));
  }),
};

function createSwap(overrides = {}) {
  const deps = Object.create(DEFAULT_DEPS, Object.getOwnPropertyDescriptors(overrides));
  const T = Object.assign({}, TIMES, overrides.times);
  const L = Object.assign({}, LIMITS, overrides.limits);

  const queue = new Map();      // modelId -> gruppo; l'ordine di inserimento è la coda
  const lastPreset = new Map(); // modelId -> ultimo preset visto acceso in questa sessione
  const failures = new Map();   // modelId -> { until, error }
  let guard = () => false;
  let inflight = () => 0;
  let pumping = false;
  let nextRecovery = 0;
  let changing = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const note = (level, text) => { try { deps.activity.add('motore', level, text); } catch { /* il registro non ferma la coda */ } };
  async function until(test, ms) {
    const limit = Date.now() + ms;
    while (!test()) {
      if (Date.now() >= limit) return false;
      await sleep(T.poll);
    }
    return true;
  }

  function active() {
    const a = deps.runner.active();
    if (a && a.presetId && a.modelId) lastPreset.set(a.modelId, a.presetId);
    return a;
  }

  const usable = (p) => !p.disabled && !(deps.runner.presetView(p).missing || []).length;

  // Più preset possono servire lo stesso modello: vale l'ultimo usato, altrimenti quello col
  // contesto più ampio, cioè quello che harness.modelList() dichiara ai client.
  function presetFor(modelId) {
    const all = deps.loadPresets().filter((p) => p.modelId === modelId);
    if (!all.length) {
      const ids = models().join(', ');
      throw new SwapError(404, 'model_not_found', `Plancia: model “${String(modelId).slice(0, 120)}” does not exist. Available: ${ids || 'none'}.`);
    }
    const ready = all.filter(p => autoEligible(p) && usable(p));
    if (!ready.length && all.some(p => !autoEligible(p))) {
      throw new SwapError(503, 'model_unavailable', 'Plancia: the pinned preset is missing or unavailable. Check the Models tab or start a different configuration manually.');
    }
    if (!ready.length) throw new SwapError(503, 'model_unavailable', `Plancia: model “${modelId}” cannot be started (disabled or missing files). Check it in the Models tab.`);
    return ready.find((p) => p.id === lastPreset.get(modelId))
      || ready.reduce((best, p) => ((p.ctx || 0) > (best.ctx || 0) ? p : best));
  }

  function models() {
    const ids = deps.loadPresets().filter((p) => p.modelId && autoEligible(p) && usable(p)).map((p) => p.modelId);
    const a = active();
    if (a && a.modelId) ids.unshift(a.modelId);
    return [...new Set(ids)];
  }

  const externalError = () => new SwapError(409, 'external_engine', 'Plancia: an engine started outside Plancia is running and will not be stopped. Close it where it was started or use the model that is already active.');

  // Tutto ciò che vieta il cambio. Si ripete subito prima di fermare e di avviare.
  function check(modelId, allowWait = false) {
    if (!deps.enabled()) throw new SwapError(503, 'swap_disabled', 'Plancia: automatic model switching has been disabled.');
    const preset = presetFor(modelId);
    if (deps.runner.state.status === 'external') throw externalError();
    // Keep Qwengine and Basalt clients connected while another job owns the GPU.
    // The existing per-request timer bounds the wait. Never take over a lock.
    const queued = allowWait && ['qwengine', 'basalt'].includes(preset.engine);
    const busy = guard();
    if (queued && busy) return null;
    if (busy) throw new SwapError(503, 'busy', 'Plancia is busy (benchmark, conversion or manual start): the model cannot be switched now. Try again later.', 30);
    if (deps.gpuLocked(['starting', 'ready', 'stopping'].includes(deps.runner.state.status) ? deps.runner.state.presetId : null)) {
      // A server kept alive after Plancia exited can finish while a request waits.
      if (['stopped','failed'].includes(deps.runner.state.status) && Date.now() >= nextRecovery) {
        nextRecovery = Date.now() + 30000;
        if (deps.recoverOrphan(deps.loadPresets())) {
          note('info', 'Released an expired Plancia GPU reservation.');
          return check(modelId, allowWait);
        }
      }
      if (queued) return null;
      throw new SwapError(503, 'gpu_locked', 'Plancia: the GPU is reserved for another job. Try again when it finishes.', 60);
    }
    const f = failures.get(modelId);
    if (f && Date.now() < f.until) throw f.error;
    return preset;
  }

  // onGrant(target) viene chiamata una volta, in modo sincrono rispetto alla verifica del motore:
  // chi la riceve deve contare subito la richiesta fra quelle in corso. Restituisce cancel().
  function acquire(modelId, { onGrant, onError, client = '?', allowSwap = true }) {
    const a = active();
    let group = queue.get(modelId);
    try {
      // Con altri gruppi in attesa anche il modello acceso fa la fila, altrimenti un client
      // molto attivo terrebbe fermi gli altri per sempre.
      if (a && a.modelId === modelId && (!queue.size || guard())) { onGrant(a); return () => {}; }
      if (!allowSwap) throw new SwapError(403, 'forbidden_origin', 'Plancia: an external web page cannot switch the running model.');
      if (waiting() >= L.waiting) throw new SwapError(429, 'queue_full', 'Plancia: too many requests are waiting for a model. Try again later.', 30);
      if (!group) check(modelId, true);
    } catch (e) { onError(e); return () => {}; }

    if (!group) { group = { modelId, client, waiters: new Set(), loading: false }; queue.set(modelId, group); }
    const w = { onGrant, onError, timer: null };
    const drop = () => { clearTimeout(w.timer); group.waiters.delete(w); };
    if (!group.loading) {
      w.timer = setTimeout(() => {
        drop();
        onError(new SwapError(504, 'queue_timeout', `Plancia: timed out waiting for “${modelId}”; the GPU or model is still busy.`, 60));
      }, T.wait);
    }
    group.waiters.add(w);
    pump();
    return drop;
  }

  // Chiude un gruppo consegnando a tutti lo stesso esito. Un'eccezione di un client non tocca gli altri.
  function settle(group, deliver) {
    queue.delete(group.modelId);
    changing = false;
    for (const w of group.waiters) {
      clearTimeout(w.timer);
      try { deliver(w); } catch (e) { console.error(`[swap] ${e.message}`); }
    }
    group.waiters.clear();
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (queue.size) {
        const group = queue.values().next().value;
        try { await serve(group); }
        catch (e) {
          if (!(e instanceof SwapError)) note('bad', `Automatic switch to “${group.modelId}” failed: ${e.message}`);
          // I dettagli (percorsi compresi) restano nel registro locale, non vanno ai client remoti.
          const error = e instanceof SwapError ? e : new SwapError(503, 'swap_failed', `Plancia: the switch to “${group.modelId}” failed. See the Activity tab for details.`);
          settle(group, (w) => w.onError(error));
        }
      }
    } finally { pumping = false; }
  }

  async function serve(group) {
    const { runner } = deps;
    const { state } = runner;
    const grantIfActive = () => {
      const a = active();
      if (!a || a.modelId !== group.modelId) return false;
      settle(group, (w) => w.onGrant(a));
      return true;
    };

    // Attesa: finché non si ferma nulla, chi vuole può annullare e tutto si ricontrolla.
    for (let portsFree = false; ;) {
      if (!group.waiters.size) { queue.delete(group.modelId); return; }
      if (grantIfActive()) return;
      if (!check(group.modelId, !group.loading)) {
        if (!group.reportedWait) {
          note('info', 'Waiting for GPU availability before starting ' + group.modelId + '.');
          group.reportedWait = true;
        }
        portsFree = false;
        await sleep(T.poll);
        continue;
      }
      if (['starting', 'stopping'].includes(state.status) || inflight() > 0) { portsFree = false; await sleep(T.poll); continue; }
      if (portsFree) break;
      await checkPorts(state.status === 'ready' ? state.port : null);
      portsFree = true;
    }

    // Da qui nessun await fino a runner.stop(), che passa subito a "stopping": il proxy smette
    // di inoltrare e nessuna risposta viene troncata.
    changing = true;
    group.loading = true;
    for (const w of group.waiters) clearTimeout(w.timer);
    const from = active();
    note('info', `Automatic switch requested by ${group.client}: ${from ? `“${from.modelId}” → ` : ''}“${group.modelId}”.`);

    if (state.status === 'ready') {
      const port = state.port;
      await runner.stop();
      if (!await until(() => !['ready', 'stopping'].includes(state.status), T.stop)) throw new SwapError(503, 'stop_timeout', 'Plancia: the previous model did not shut down in time.');
      const limit = Date.now() + T.port;
      while (await deps.portOpen(port)) {
        if (Date.now() >= limit) throw new SwapError(503, 'port_busy', 'Plancia: the previous model\'s port was not released.');
        await sleep(T.poll);
      }
      if (!group.waiters.size) { settle(group, () => {}); return; }   // rinunciato da tutti: inutile caricare
    }
    const preset = check(group.modelId);
    if (!['stopped', 'failed'].includes(state.status)) throw new SwapError(503, 'busy', 'Plancia: another model started in the meantime. Try again.', 30);

    // Un caricamento iniziato arriva in fondo anche se i client rinunciano: al nuovo tentativo è pronto.
    let error;
    try { await runner.start(preset.id); }
    catch (e) {
      error = new SwapError(503, 'load_failed', `Plancia: “${group.modelId}” did not start. See the Activity tab for details.`);
      note('bad', `“${preset.name || preset.id}” did not start: ${e.message}`);
    }
    if (!error) {
      let interrupted = false, why = null;
      const done = await until(() => {
        if (state.error) why = state.error;
        if (state.status === 'stopping' && !state.error) interrupted = true;
        return !['starting', 'stopping'].includes(state.status);
      }, (preset.loadTimeoutSec || 1800) * 1000 + T.loadMargin);
      if (grantIfActive()) { failures.delete(group.modelId); return; }
      if (state.status === 'external') throw externalError();
      if (interrupted || (done && state.status === 'stopped' && !why)) throw new SwapError(503, 'load_stopped', `Plancia: loading “${group.modelId}” was interrupted.`);
      // Send a fixed diagnostic only. Engine logs can contain local paths.
      if (done && why?.startsWith('Insufficient VRAM for the expert cache.')) {
        // WDDM may still be releasing the previous engine's allocations.
        // Retry the same preset once, retaining the group and all admission checks.
        if (preset.engine === 'basalt' && !state.gpuFallback && !group.retriedVRAM && group.waiters.size) {
          group.retriedVRAM = true;
          note('info', 'Waiting for GPU memory before retrying ' + group.modelId + ' once.');
          await sleep(T.vramRetry);
          if (!group.waiters.size) { settle(group, () => {}); return; }
          if (state.status === 'failed' && check(group.modelId).id === preset.id) return serve(group);
        }
        error = new SwapError(503, 'load_failed', 'Plancia: insufficient VRAM for the expert cache. Check the primary GPU in Models.');
      } else error = !done || /timed out/i.test(why || '')
        ? new SwapError(504, 'load_timeout', `Plancia: “${group.modelId}” did not load within the allowed time.`)
        : new SwapError(503, 'load_failed', `Plancia: “${group.modelId}” did not load. Check the engine log in Plancia.`);
    }
    failures.set(group.modelId, { until: Date.now() + T.failCooldown, error });
    throw error;
  }

  // Un server sconosciuto sulle porte dei preset può occupare la VRAM: si lascia tutto com'è.
  async function checkPorts(except) {
    const ports = [...new Set(deps.loadPresets().map((p) => p.port).filter((p) => p && p !== except))];
    if ((await Promise.all(ports.map((p) => deps.portOpen(p)))).some(Boolean)) throw externalError();
  }

  const waiting = () => { let n = 0; for (const g of queue.values()) n += g.waiters.size; return n; };

  return {
    acquire, models,
    // true solo mentre il motore viene davvero fermato o caricato dal cambio automatico.
    busy: () => changing,
    // Stato leggibile per l'interfaccia locale: solo nomi e conteggi.
    status: () => ({ busy: changing, waiting: waiting(), queue: [...queue.values()].map((g) => ({ modelId: g.modelId, waiting: g.waiters.size, loading: g.loading })) }),
    setGuard(fn) { guard = typeof fn === 'function' ? fn : () => false; },
    setInflight(fn) { inflight = fn; },
  };
}

module.exports = Object.assign(createSwap(), { createSwap, SwapError });
