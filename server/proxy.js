'use strict';
// Endpoint stabile per i client: inoltra tutto al server attivo, qualunque sia
// la sua porta, e tiene il registro delle richieste. Ascolta su 127.0.0.1 e,
// se l'interruttore Tailscale è acceso, anche sull'IP Tailscale di questo PC.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');
const cfg = require('./config');
const runner = require('./runner');
const metrics = require('./metrics');
const swap = require('./swap');
const nanoCompact = require('./nano-compact');

const REQ_MAX = 200;
const requests = [];
let seq = 0;
// streamTokens: stima dal vivo dei token generati (frammenti con testo delle risposte in
// streaming), per il grafico token/s; outputTokens è il conteggio esatto dichiarato dal
// motore a fine risposta. rejected: richieste arrivate mentre nessun modello era acceso.
const totals = { count: 0, promptTokens: 0, outputTokens: 0, active: 0, streamTokens: 0, rejected: 0 };
// Solo le richieste inoltrate: quelle in coda per un altro modello non contano come attive.
swap.setInflight(() => totals.active);

// Nome del programma dallo User-Agent. I nomi di Plancia vengono per primi e per intero.
function clientName(ua) {
  ua = String(ua || '');
  const low = ua.toLowerCase();
  if (/^plancia[ -]benchmark\b/.test(low)) return 'Plancia Benchmark';
  if (/^plancia[ -]chat\b/.test(low)) return 'Plancia Chat';
  const known = [['opencode', 'opencode'], ['codex', 'codex'], ['claude-cli', 'claude code'], ['claude-code', 'claude code'], [/(^|[^a-z0-9])pi-/, 'pi'], ['dsh', 'deepseek harness'], ['hermes', 'hermes'], ['curl', 'curl'], ['python', 'python']];
  for (const [needle, name] of known) if (needle instanceof RegExp ? needle.test(low) : low.includes(needle)) return name;
  return ua.split(/[\/ ]/)[0].replace(/[^\w.-]/g, '').slice(0, 24) || '?';
}

// --- Cambio automatico del modello (cfg.settings.autoSwap). Il corpo va letto tutto per
// conoscere il modello richiesto, poi si inoltra byte per byte com'è arrivato.
const BODY_MAX = 64 * 1024 * 1024;        // per richiesta: basta per contesti da un milione di token
const HELD_MAX = 256 * 1024 * 1024;       // in tutto, fra lettura e coda
let held = 0;

function refuse(res, e) {
  totals.rejected++;
  if (res.destroyed || res.headersSent) return;
  const headers = { 'content-type': 'application/json; charset=utf-8' };
  if (e.retryAfter) headers['retry-after'] = String(e.retryAfter);
  else headers['x-should-retry'] = 'false';   // rispettato dagli SDK OpenAI e Anthropic
  if (e.close) headers.connection = 'close';
  res.writeHead(e.status, headers);
  // "type" in testa serve ai client Anthropic, "error" a tutti.
  res.end(JSON.stringify({ type: 'error', error: { message: e.message, type: e.type, code: e.type } }));
}

// Una pagina web qualunque aperta su questo PC non deve poter far cambiare modello.
function localOrigin(origin) {
  if (!origin) return true;
  try { return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname); } catch { return false; }
}

function handle(req, res) {
  // Chat, Benchmark e Wiki usano sempre il modello già acceso.
  if (cfg.settings.autoSwap !== true || /^plancia\b/i.test(req.headers['user-agent'] || '')) return relay(req, res, runner.active());
  if (req.method === 'GET' && /^\/(v1\/)?models\/?$/.test(req.url.split('?')[0])) {
    req.resume();
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ object: 'list', data: swap.models().map((id) => ({ id, object: 'model', created: 0, owned_by: 'plancia' })) }));
  }
  if (req.method !== 'POST' || !/json/i.test(req.headers['content-type'] || '')) return relay(req, res, runner.active());
  routeByModel(req, res);
}

function routeByModel(req, res) {
  let chunks = [], size = 0, over = false, cancel = null;
  const release = () => { held -= size; size = 0; chunks = []; };
  const reject = (e) => { over = true; release(); refuse(res, e); };
  const stop = (status, type, message, retryAfter) => { req.resume(); reject({ status, type, message, retryAfter, close: true }); };
  res.on('close', () => { over = true; release(); if (cancel) cancel(); });
  req.on('error', () => {});               // segue sempre "close" sulla risposta
  if (!/^(identity)?$/i.test(req.headers['content-encoding'] || '')) return stop(415, 'unsupported_encoding', 'Plancia: with automatic model switching, the request body must be sent uncompressed.');
  req.on('data', (c) => {
    if (over) return;
    size += c.length; held += c.length;
    if (size > BODY_MAX) return stop(413, 'request_too_large', 'Plancia: the request exceeds 64 MiB.');
    if (held > HELD_MAX) return stop(429, 'queue_full', 'Plancia: too much data is waiting for a model. Try again later.', 30);
    chunks.push(c);
  });
  req.on('end', () => {
    if (over) return;
    let body = Buffer.concat(chunks);
    chunks = [];
    let model;
    let payload;
    try { payload=JSON.parse(body.toString('utf8'));model=payload?.model; }
    catch { return reject({ status: 400, type: 'invalid_json', message: 'Plancia: the request body is not valid JSON.' }); }
    const previous=runner.active()?.modelId;
    const go = (target) => {
      over=true;release();
      const capture={};
      if(cfg.settings.handoff&&target?.modelId===model&&
        (previous!==model||req.headers['x-plancia-session'])&&
        require('./handoff').prepare(payload,req.headers,previous!==model,capture))
        body=Buffer.from(JSON.stringify(payload));
      relay(req,res,target,body,capture);
    };
    if (typeof model !== 'string' || !model) return go(runner.active());   // nessuna scelta: il modello acceso
    const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    const remote=process.env.PLANCIA_SWAP_KEY;
    if(!local&&model!==previous&&(!remote||req.headers.authorization!=='Bearer '+remote))
      return reject({status:403,type:'remote_swap_denied',message:'Remote model switching is disabled or the key is missing.'});
    cancel = swap.acquire(model, { client: clientName(req.headers['user-agent']), allowSwap: localOrigin(req.headers.origin), onGrant: go, onError: reject });
  });
}

// Inoltra a target. received: corpo già letto da routeByModel, da passare intatto.
function relay(req, res, target, received = null, capture = null) {
  if (!target) {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Plancia: no active model. Start one from the app.', type: 'no_model' } }));
    req.resume();
    totals.rejected++;
    return;
  }
  const start = performance.now();   // monotono: un cambio d'ora non falsa le durate
  const since = () => Math.round(performance.now() - start);
  const rec = {
    n: ++seq, t: Date.now(), method: req.method, path: req.url.split('?')[0], client: clientName(req.headers['user-agent']),
    model: target.modelId || null, stream: false, liveTokens: 0,
    status: null, ms: null, ttfbMs: null, firstTokMs: null, promptTokens: null, outputTokens: null, cachedTokens: null,
    tokS: null, tokSSource: null, prefillTokS: null, prefillSource: null, e2eTokS: null, aborted: false, failed: false, done: false,
  };
  requests.push(rec);
  if (requests.length > REQ_MAX) requests.shift();
  totals.count++; totals.active++;

  const headers = Object.assign({}, req.headers, { host: `127.0.0.1:${target.port}` });
  delete headers['x-plancia-session'];
  if(process.env.PLANCIA_SWAP_KEY && headers.authorization==='Bearer '+process.env.PLANCIA_SWAP_KEY)delete headers.authorization;
  headers['accept-encoding'] = 'identity';   // su loopback comprimere non serve, e nasconderebbe i conteggi dei token
  const wantsRewrite = cfg.settings.rewriteModel && target.modelId && req.method === 'POST'
    && /json/i.test(req.headers['content-type'] || '');

  const flashMtp = target.modelId === 'mistral-5-flash' && runner.state.status === 'ready'
    && req.method === 'POST' && /^\/(v1\/)?chat\/completions\/?$/.test(rec.path)
    && /json/i.test(req.headers['content-type'] || '') && runner.activePreset()?.args?.includes('--mtp');

  let finished = false, up = null, upEnded = false, meter = null, sentMs = 0;
  // Unico punto di chiusura, una volta sola per richiesta qualunque sia l'esito.
  const finish = (status) => {
    if (finished) return;
    finished = true;
    rec.ms = since();
    // Molti client chiudono appena letto [DONE], senza aspettare la fine della connessione:
    // la risposta è completa, non interrotta.
    if (status === 499 && !(meter && meter.terminal)) rec.aborted = true;
    // Motore caduto a metà risposta: le intestazioni dicevano 200, ma la chiamata è fallita.
    rec.status = status === 502 ? 502 : rec.status || status;
    if (meter) {
      if (upEnded) meter.end(performance.now());
      Object.assign(rec, metrics.summarize(meter, { ms: rec.ms, sentMs, startAt: start }));
      if (rec.outputTokens != null) totals.outputTokens += rec.outputTokens;
      if (rec.promptTokens != null) totals.promptTokens += rec.promptTokens;
    }
    rec.failed = !rec.aborted && (!(rec.status >= 200 && rec.status < 400) || !!(meter && meter.failed));
    if(!rec.aborted&&!rec.failed&&meter&&(rec.stream?meter.terminal:upEnded))capture?.commit?.();
    rec.done = true;
    totals.active--;
    metrics.record(rec);
  };

  const autoCompact = nanoCompact.enabled(runner.state,target.modelId,req.method,rec.path);
  const controller = new AbortController();
  const forward = async (body) => {
    if (autoCompact && body && !finished) {
      const note = (level,text)=>require('./activity').add('motore',level,text);
      try {
        const payload = JSON.parse(body);
        const compacted = await nanoCompact.compact(payload,nanoCompact.local(target.port,controller.signal),note);
        body = Buffer.from(JSON.stringify(compacted));
      } catch {
        if (finished) return;
        const message = 'Nano 512K: unable to compact this request safely. Check the latest message and attachments. Original history preserved.';
        note('warn',message);
        finish(422);
        return refuse(res,{status:422,type:'context_compaction_failed',message});
      }
    }
    if (finished) return;
    if (flashMtp && body) {
      try {
        const payload = JSON.parse(body);
        if (Array.isArray(payload?.messages) && payload.temperature === undefined &&
            payload.plancia_mtp !== false && !payload.presence_penalty && !payload.frequency_penalty) {
          payload.temperature = 0;
          body = Buffer.from(JSON.stringify(payload));
        }
      } catch { /* Leave malformed input for the engine to report. */ }
    }
    if (body) { headers['content-length'] = Buffer.byteLength(body); delete headers['transfer-encoding']; }
    sentMs = performance.now() - start;
    up = http.request({ host: '127.0.0.1', port: target.port, method: req.method, path: req.url, headers }, (ur) => {
      rec.status = ur.statusCode;
      rec.ttfbMs = since();
      res.writeHead(ur.statusCode, ur.headers);
      rec.stream = /event-stream/i.test(ur.headers['content-type'] || '');
      if (metrics.isGeneration(rec.method, rec.path)) {
        meter = metrics.createMeter({
          stream: rec.stream,
          onEvent: capture?.onEvent,
          onToken: () => {
            if (rec.firstTokMs == null) rec.firstTokMs = since();
            rec.liveTokens++; totals.streamTokens++;
          },
        });
      }
      ur.on('data', (c) => {
        res.write(c);
        if (meter && !finished) meter.push(c, performance.now());
      });
      ur.on('end', () => { upEnded = true; res.end(); finish(ur.statusCode); });
      ur.on('error', () => { finish(502); res.destroy(); });
    });
    up.on('error', (e) => {
      finish(502);
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: `Plancia: the model server is not responding (${e.code || e.message}).`, type: 'upstream' } }));
      } else res.destroy();
    });
    if (body) up.end(body); else req.pipe(up);
  };
  res.on('close', () => { controller.abort(); finish(499); if (up && !upEnded) up.destroy(); });

  req.on('error', () => finish(499));   // il client ha chiuso mentre inviava
  if (received || (!wantsRewrite && !flashMtp && !autoCompact)) return forward(received);
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    let body = Buffer.concat(chunks);
    try {
      const j = JSON.parse(body.toString('utf8'));
      if (wantsRewrite && j && typeof j === 'object' && typeof j.model === 'string' && j.model !== target.modelId) {
        j.model = target.modelId;
        body = Buffer.from(JSON.stringify(j), 'utf8');
      }
    } catch { /* corpo non JSON: passa com'è */ }
    forward(body);
  });
}

function listen(port, host = '127.0.0.1') {
  const server = http.createServer(handle);
  // Un prefill lungo può tacere per molti minuti: nessun timeout lato proxy.
  server.requestTimeout = 0;
  server.headersTimeout = 0;
  server.timeout = 0;
  server.keepAliveTimeout = 120000;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

// --- Tailscale: un secondo ascolto dello stesso proxy sull'IP 100.x di questo PC,
// per gli agenti su un altro computer della tailnet. Mai 0.0.0.0, mai la LAN.
const tailscale = { enabled: false, ip: null, url: null, error: null };
let tsServer = null;
let tsTimer = null;
let tsBusy = false;

function tailscaleIp() {
  if (process.env.PLANCIA_TAILSCALE_IP) return Promise.resolve({ ip: process.env.PLANCIA_TAILSCALE_IP });
  const exe = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
  if (!fs.existsSync(exe)) return Promise.resolve({ error: 'Tailscale is not installed.' });
  return new Promise((resolve) => {
    execFile(exe, ['ip', '-4'], { windowsHide: true, timeout: 5000 }, (err, out) => {
      const ip = String(out || '').split(/\r?\n/).map((s) => s.trim()).find((s) => /^100\.\d+\.\d+\.\d+$/.test(s));
      resolve(ip ? { ip } : { error: 'Tailscale is not connected.' });
    });
  });
}

function closeTs() {
  if (tsServer) { tsServer.close(); tsServer.closeAllConnections?.(); tsServer = null; }
  tailscale.ip = null; tailscale.url = null;
}

// Allinea l'ascolto allo stato voluto e all'IP attuale (che cambia se Tailscale
// si disconnette o si riconnette): richiamata al cambio dell'interruttore e ogni 20 s.
async function syncTailscale() {
  if (tsBusy) return;
  tsBusy = true;
  try {
    if (!tailscale.enabled) { closeTs(); tailscale.error = null; return; }
    const r = await tailscaleIp();
    if (!tailscale.enabled) { closeTs(); return; }
    if (!r.ip) { closeTs(); tailscale.error = r.error; return; }
    if (tsServer && tailscale.ip === r.ip) { tailscale.error = null; return; }
    closeTs();
    try {
      tsServer = await listen(cfg.settings.proxyPort, r.ip);
      tsServer.on('error', () => {});
      tailscale.ip = r.ip; tailscale.url = `http://${r.ip}:${cfg.settings.proxyPort}/v1`; tailscale.error = null;
    } catch (e) {
      tailscale.error = e.code === 'EADDRINUSE' ? `${r.ip}:${cfg.settings.proxyPort} is already in use (by another proxy, such as qwen --tailscale?).` : e.message;
    }
  } finally { tsBusy = false; }
}

function setTailscale(on) {
  tailscale.enabled = !!on;
  clearInterval(tsTimer);
  tsTimer = on ? setInterval(syncTailscale, 20000) : null;
  if (tsTimer) tsTimer.unref();
  return syncTailscale();
}

module.exports = { listen, clientName, requests, totals, tailscale, setTailscale };
