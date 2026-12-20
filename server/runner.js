'use strict';
// Avvio, arresto e stato del server di inferenza. Un solo modello alla volta:
// VRAM e RAM non ne reggono due.
const fs = require('fs');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const cfg = require('./config');
const activity = require('./activity');

const events = new EventEmitter();
const LOG_MAX = 3000;
const logLines = [];
let logSeq = 0;
let logStream = null;

const state = {
  status: 'stopped',   // stopped | starting | ready | failed | stopping | external
  presetId: null,
  pid: null,
  port: null,
  modelId: null,
  startedAt: null,
  loadSecs: null,
  progress: null,      // 0..1 mentre carica, se il motore lo dichiara
  message: null,
  error: null,
  logFile: null,
};
let child = null;
let releaseGpu=null;
let healthTimer = null;

function log(text, kind = 'out') {
  for (const raw of String(text).split(/\r?\n/)) {
    const s = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
    if (!s.trim()) continue;
    const line = { n: ++logSeq, t: Date.now(), k: kind, s };
    logLines.push(line);
    if (logLines.length > LOG_MAX) logLines.shift();
    if (logStream) logStream.write(`${new Date(line.t).toISOString().slice(11, 19)} ${s}\n`);
    events.emit('log', line);
  }
}

function httpGet(port, p, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: p, timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 65536) body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

function portBusy(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port });
    s.setTimeout(800);
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('timeout', () => { s.destroy(); resolve(false); });
    s.on('error', () => resolve(false));
  });
}

function missingFiles(preset) {
  const need = [preset.exe, ...(preset.requires || [])].filter(Boolean);
  return need.filter((f) => !fs.existsSync(f));
}

// Ogni file che serve al preset, con presenza e dimensione: il primo è il programma del motore.
function fileInfo(f, role) {
  try { const s = fs.statSync(f); return { path: f, role, exists: true, dir: s.isDirectory(), size: s.isDirectory() ? null : s.size }; }
  catch { return { path: f, role, exists: false, dir: false, size: null }; }
}

function presetView(p) {
  const files = [p.exe ? fileInfo(p.exe, 'motore') : null, ...(p.requires || []).filter(Boolean).map((f) => fileInfo(f, 'modello'))].filter(Boolean);
  return Object.assign({}, p, { missing: files.filter((f) => !f.exists).map((f) => f.path), files });
}

function setState(patch) {
  Object.assign(state, patch);
  events.emit('state');
}

async function start(presetId) {
  if (child || state.status === 'starting' || state.status === 'ready') {
    throw new Error('A model is already running: stop it first.');
  }
  const preset = cfg.loadPresets().find((p) => p.id === presetId);
  if (!preset) throw new Error(`Unknown preset: ${presetId}`);
  if (preset.disabled) throw new Error(preset.disabled);
  return launch(preset);
}

async function launch(preset, fallback = null) {
  const miss = missingFiles(preset);
  if (miss.length) throw new Error('Missing files:\n' + miss.join('\n'));
  if (await portBusy(preset.port)) {
    throw new Error(`Port ${preset.port} is in use: another server is running (for example, from "qwen start"). Stop it first.`);
  }

  const args = (preset.args || []).map((a) => String(a).replace('{port}', preset.port));
  const gpu = args.indexOf('--gpu') + 1;
  const mode = args.indexOf('--gpu-mode') + 1;
  const context = args.indexOf('--max-context') + 1;
  const originalOrder = args[gpu];
  const canReverse = preset.engine === 'basalt' && preset.modelId === 'mistral-5-nano'
    && gpu && mode && args[mode] === 'peer' && /^\d+,\d+$/.test(args[gpu]) && !args.includes('--gpu-share');
  const canReduce = canReverse && fallback?.attempt === 2 && context && Number(args[context]) === 1048576;
  if (fallback) args[gpu] = fallback.order;
  if (fallback?.attempt === 3) args[context] = '524288';
  const env = Object.assign({}, process.env, preset.env || {});
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const logFile = fallback?.logFile || path.join(cfg.LOGS, `${preset.id}-${stamp}.log`);
  logStream = fs.createWriteStream(logFile, { flags: 'a' });

  if (fallback) log(fallback.reason,'app');
  log(`── starting ${preset.name} (${preset.engine}) on port ${preset.port}`, 'app');
  log(`${preset.exe} ${args.join(' ')}`, 'app');
  activity.add('motore', 'info', `Starting “${preset.name}” (engine ${preset.engine}, port ${preset.port}): loading.`);
  const label = preset.name;

  if(require('./gpu').managed(preset)) {
    try{releaseGpu=require('./gpu').acquire(preset.id);}
    catch(e){log(e.message,'err');logStream.end();logStream=null;throw e;}
  }
  const unlock=releaseGpu;
  try {child = spawn(preset.exe, args, { cwd: preset.cwd || path.dirname(preset.exe), env, windowsHide: true });}
  catch(e){unlock?.();releaseGpu=null;logStream.end();logStream=null;throw e;}
  unlock?.track?.(child.pid);
  const clean=()=>{unlock?.();if(unlock===releaseGpu)releaseGpu=null;};
  child.once('error',clean);
  child.once('exit',clean);
  const me = child;
  // Keep the diagnostic local to this launch. A log line can span pipe reads.
  let expertMemoryError = false;
  function collect(stream, kind) {
    let tail = '';
    stream.on('data', d => {
      if (preset.engine === 'basalt' && state.status === 'starting') {
        tail = (tail + d.toString()).slice(-8192);
        if (/not enough device memory for the expert tier/i.test(tail)) expertMemoryError = true;
      }
      log(d, kind);
    });
  }
  collect(child.stdout, 'out');
  collect(child.stderr, 'err');
  child.on('error', (e) => {
    log(`start failed: ${e.message}`, 'app');
    if (child === me) { child = null; stopHealth(); setState({ status: 'failed', error: e.message, pid: null }); activity.add('motore', 'bad', `“${label}” did not start: ${e.message}`); }
  });
  child.on('exit', (code) => {
    if (child !== me) return;
    child = null;
    stopHealth();
    const wasStopping = state.status === 'stopping';
    log(`── process exited (code ${code})`, 'app');
    if (logStream) { logStream.end(); logStream = null; }
    if (state.status === 'starting' && expertMemoryError && ((!fallback && canReverse) || canReduce)) {
      const [primary, peer] = args[gpu].split(',');
      const attempt = canReduce ? 3 : 2;
      const order = canReduce ? originalOrder : peer+','+primary;
      const reason = canReduce
        ? `Attempt 3: insufficient VRAM in both GPU orders at 1M. Using 524,288 tokens with GPU order ${order}. Saved preset unchanged.`
        : `Attempt 2: insufficient VRAM for the expert cache on GPU ${primary}. Using GPU ${peer} as primary and GPU ${primary} as peer. Saved preset unchanged.`;
      activity.add('motore','warn',`“${label}” · ${reason}`);
      setState({pid:null, progress:null, message:reason, gpuFallback:reason});
      launch(preset,{order,attempt,reason,logFile}).catch(e=>{
        setState({status:'failed',pid:null,error:e.message});
        activity.add('motore','bad',`“${label}” · GPU retry failed: ${e.message}`);
      });
      return;
    }
    if (wasStopping) {
      const why = state.error;
      setState({ status: 'stopped', presetId: null, pid: null, port: null, modelId: null, progress: null, message: null, error: null });
      activity.add('motore', why ? 'warn' : 'info', why ? `“${label}” stopped: ${why}` : `“${label}” stopped: memory released.`);
    } else {
      const error = fallback && expertMemoryError && state.status === 'starting'
        ? 'Insufficient VRAM for the expert cache. All GPU fallback attempts failed.'
        : expertMemoryError && state.status === 'starting'
        ? 'Insufficient VRAM for the expert cache. Free GPU memory or select the GPU with more free memory first.'
        : `The server exited with code ${code}. Check the log.`;
      setState({ status: 'failed', pid: null, progress: null, error });
      activity.add('motore', 'bad', `“${label}” · ${error}`);
    }
  });

  setState({
    status: 'starting', presetId: preset.id, pid: child.pid, port: preset.port, modelId: preset.modelId,
    startedAt: fallback ? state.startedAt : Date.now(), loadSecs: null, progress: null, message: null, error: null, logFile,
    activeCtx: fallback?.attempt === 3 ? 524288 : preset.ctx,
    gpuFallback: fallback?.reason || null, gpuOrder: gpu ? args[gpu] : null,
  });
  watchHealth(preset);
}

function watchHealth(preset) {
  stopHealth();
  const watched = child;
  const deadline = Date.now() + (preset.loadTimeoutSec || 1800) * 1000;
  const tick = async () => {
    if (!child) return;
    const r = await httpGet(preset.port, preset.healthPath || '/health');
    if (!child || watched !== child) return;
    if (r && r.status === 200) {
      let loaded = true;
      try { const j = JSON.parse(r.body); if (j && j.loaded === false) loaded = false; } catch { /* non JSON: 200 basta */ }
      if (loaded && state.status === 'starting') {
        const secs = Math.round((Date.now() - state.startedAt) / 1000);
        log(`── model ready in ${secs}s`, 'app');
        setState({ status: 'ready', loadSecs: secs, progress: 1, message: null });
        activity.add('motore', 'ok', `“${preset.name}” is ready: loaded in ${secs} s.${state.gpuFallback ? ' Active GPU order: '+state.gpuOrder+'.' : ''}`);
      }
    } else if (r && state.status === 'starting') {
      try {
        const j = JSON.parse(r.body);
        const p = typeof j.progress === 'number' ? j.progress : (j.load && typeof j.load.percent === 'number' ? j.load.percent / 100 : null);
        if (p != null || j.message) setState({ progress: p, message: j.message || null });
      } catch { /* risposta non JSON */ }
    } else if (!r && state.status === 'ready') {
      log('warning: /health is not responding', 'app');
    }
    if (state.status === 'starting' && Date.now() > deadline) {
      log(`── loading timed out (${preset.loadTimeoutSec || 1800}s)`, 'app');
      setState({ error: 'Loading timed out.' });
      stop();
      return;
    }
    healthTimer = setTimeout(tick, state.status === 'ready' ? 5000 : 1000);
  };
  healthTimer = setTimeout(tick, 1000);
}

function stopHealth() { if (healthTimer) { clearTimeout(healthTimer); healthTimer = null; } }

function stop() {
  return new Promise((resolve) => {
    if (!child) return resolve(false);
    const pid = child.pid;
    setState({ status: 'stopping' });
    log('── stopping the server', 'app');
    activity.add('motore', 'info', 'Stop requested: the engine is shutting down.');
    // /T: anche i figli (Strata e Basalt tengono il motore come processo figlio).
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve(true));
  });
}

function stopSync() {
  if (!child) return;
  try { require('child_process').execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); releaseGpu?.();releaseGpu=null; } catch { /* già uscito */ }
}

// Server acceso fuori dall'app (tipicamente "qwen start"): lo si riconosce dalla
// porta e dall'id del modello, lo si usa attraverso il proxy, non lo si ferma.
async function probeExternal() {
  if (child || ['starting', 'ready', 'stopping'].includes(state.status)) return;
  const presets = cfg.loadPresets();
  const ports = [...new Set(presets.map((p) => p.port).filter(Boolean))];
  for (const port of ports) {
    const r = await httpGet(port, '/v1/models', 1500);
    if (child) return;
    if (!r || r.status !== 200) continue;
    let ids = [];
    try { ids = (JSON.parse(r.body).data || []).map((m) => m.id); } catch { continue; }
    const match = presets.find((p) => p.port === port && ids.includes(p.modelId));
    const modelId = match ? match.modelId : ids[0];
    if (state.status !== 'external' || state.port !== port || state.modelId !== modelId) {
      setState({ status: 'external', activeCtx:null, gpuFallback:null, gpuOrder:null, presetId: match ? match.id : null, port, modelId, pid: null, error: null, progress: null, message: null, startedAt: null, loadSecs: null });
      activity.add('motore', 'info', `Found a model running outside Plancia on port ${port} (${modelId || 'unknown ID'}): it will be used, not stopped.`);
    }
    return;
  }
  if (state.status === 'external') {
    setState({ status: 'stopped', presetId: null, port: null, modelId: null });
    activity.add('motore', 'info', 'The model running outside Plancia is no longer responding: it is considered stopped.');
  }
}
setInterval(() => { probeExternal().catch(() => {}); }, 5000).unref();
probeExternal().catch(() => {});

function active() {
  if (state.status === 'ready' || state.status === 'external') return { port: state.port, modelId: state.modelId, presetId: state.presetId };
  return null;
}

function activePreset() {
  const a = active();
  if (!a) return null;
  const p = cfg.loadPresets().find((x) => x.id === a.presetId);
  if (p && state.status === 'ready' && state.activeCtx) return {...p,ctx:state.activeCtx};
  return p || { id: null, name: a.modelId, modelId: a.modelId, port: a.port, ctx: 131072, maxTokens: 32768, caps: {} };
}

// Piano di memoria a secco (Basalt --gpu-plan): non legge i pesi.
function plan(presetId, reclaim) {
  return new Promise((resolve, reject) => {
    const preset = cfg.loadPresets().find((p) => p.id === presetId);
    if (!preset || !preset.plan) return reject(new Error('This preset has no memory plan.'));
    const args = preset.plan.args.slice();
    if (reclaim) args.push('--plan-reclaim-mib', reclaim);
    execFile(preset.plan.exe, args, { cwd: preset.cwd, env: Object.assign({}, process.env, preset.env || {}), windowsHide: true, timeout: 120000, maxBuffer: 8 << 20 },
      (err, stdout, stderr) => {
        if (err && !stdout) return reject(new Error((stderr || err.message).trim().slice(-2000)));
        resolve({ stdout, stderr });
      });
  });
}

module.exports = { state, events, start, stop, stopSync, active, activePreset, presetView, logLines, log, plan, httpGet };
