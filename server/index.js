'use strict';
// Plancia: piano di controllo. Serve l'interfaccia e le API su 127.0.0.1:uiPort
// e il proxy per i client su 127.0.0.1:proxyPort. Si avvia da Electron (main.js)
// o da solo: `node server/index.js`.
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const cfg = require('./config');
const runner = require('./runner');
const proxy = require('./proxy');
const sysinfo = require('./sysinfo');
const downloads = require('./downloads');
const harness = require('./harness');
const activity = require('./activity');
const history = require('./history');
const presets = require('./presets');
const library = require('./library');
const benchmark = require('./benchmark');
const metrics = require('./metrics');
const inference = require('./inference');

const UI = path.join(cfg.ROOT, 'ui');
const TOKEN = crypto.randomBytes(18).toString('hex');
const STARTED = Date.now();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function drives() {
  const d = new Set([cfg.ROOT[0]]);
  for (const i of cfg.loadCatalog()) if (i.dest) d.add(i.dest[0].toUpperCase());
  return [...d];
}

function snapshot() {
  const active = runner.activePreset();
  return {
    runner: runner.state,
    swap: swap.status(),
    presets: cfg.loadPresets().map(runner.presetView).map(presets.annotator()),
    sys: sysinfo.info,
    downloads: downloads.view(),
    harnesses: harness.list(active),
    proxy: { port: cfg.settings.proxyPort, url: `http://127.0.0.1:${cfg.settings.proxyPort}/v1`, totals: proxy.totals, tailscale: proxy.tailscale, requests: proxy.requests.slice(-60).reverse() },
    settings: cfg.settings,
    provider: harness.PROVIDER,
    files: cfg.files,
    logsDir: cfg.LOGS,
    events: activity.events.slice(-80).reverse(),
    startedAt: STARTED,
    benchBusy: benchmark.busy(),
  };
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { s += c; if (s.length > 2e6) reject(new Error('request body too large')); });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch { reject(new Error('invalid JSON')); } });
    req.on('error', reject);
  });
}

// Le API avviano processi: si accettano solo dalla pagina servita da qui.
function allowed(req, url) {
  const host = (req.headers.host || '').split(':')[0];
  if (host !== '127.0.0.1' && host !== 'localhost') return false;
  const origin = req.headers.origin;
  if (origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) return false;
  const tok = req.headers['x-plancia-token'] || url.searchParams.get('token');
  return tok === TOKEN;
}

// Mentre gira un benchmark il motore e i preset sono suoi: cambiarli falserebbe la
// prova o la interromperebbe a metà. Il controllo si fa a corpo già letto, subito
// prima di agire. Il benchmark si ferma solo dalla sua rotta (/api/bench/stop).
function conflict(message) { return Object.assign(new Error(message), { status: 409 }); }
const exclusive = (fn) => async (b, url) => {
  if (swap.busy() && url.pathname!=='/api/stop') throw conflict('Automatic model switch in progress.');
  if (benchmark.busy()) throw conflict('A benchmark is running: wait for it to finish or stop it from the Benchmark tab.');
  return fn(b, url);
};

// runner.start controlla la porta prima di creare il processo: due richieste nello
// stesso istante passerebbero entrambe, quindi qui se ne accetta una per volta.
let starting = false;
async function startModel(id) {
  if (wiki.busy()||engines.busy()||swap.busy()) throw conflict('Wait for the current job to finish.');
  if (starting) throw conflict('A model is already starting: wait a moment.');
  starting = true;
  try {
    await runner.start(id);
    if(cfg.settings.followClients?.length && cfg.loadPresets().find(p=>p.id===id)?.followClients !== false) {
      const follow=()=>{
        if(runner.state.status==='starting'&&runner.state.presetId===id)return;
        runner.events.off('state',follow);
        if(runner.state.status==='ready'&&runner.state.presetId===id){
          try{for(const r of setup.configure(cfg.settings.followClients,id))if(r.error)runner.log(r.id+' · '+r.error,'err');}
          catch(e){runner.log(e.message,'err');}
        }
      };
      runner.events.on('state',follow);follow();
    }
  } finally { starting = false; }
}

const setup=require('./setup');
const wiki=require('./wiki'),swap=require('./swap'),engines=require('./engines');
swap.setGuard(()=>benchmark.busy()||starting||wiki.busy()||engines.busy()||inference.busy());
const routes = {
  ...wiki.routes,
  ...Object.fromEntries(Object.entries(engines.routes).map(([k,fn])=>[k,k.startsWith('POST')?exclusive(fn):fn])),
  'GET /api/setup':()=>({clients:setup.clients()}),
  'POST /api/setup/install':exclusive(b=>setup.install(b.id)),
  'POST /api/setup/models':exclusive(b=>({results:setup.configure(b.clients,b.preset)})),
  'POST /api/setup/skills':b=>setup.installSkills(b.id,b.target),
  ...library.routes,
  'GET /api/glossaries': () => {const result=require('./glossaries').read();return {...result,dependencies:require('./skill-pack').DEPENDENCIES};},
  ...benchmark.routes,
  ...metrics.routes,
  // Un avvio accettato ma non ancora visibile nello stato del motore non va scavalcato.
  'POST /api/bench/start': async (b, url) => {
    if (wiki.busy()||engines.busy()||swap.busy()||swap.status().waiting) throw conflict('Wait for the current requests to complete.');
    if (inference.busy()) throw conflict('Wait for the chat response to finish or stop it.');
    if (starting) throw conflict('A model is starting: try again in a moment.');
    return benchmark.routes['POST /api/bench/start'](b, url);
  },
  'GET /api/state': async () => snapshot(),
  'GET /api/logs': async () => ({ lines: runner.logLines.slice(-800) }),
  // Storico per i grafici (un punto ogni 2 s, ultimi 30 minuti): la pagina lo chiede una volta all'apertura.
  'GET /api/history': async () => ({ stepMs: history.STEP_MS, points: history.points }),
  'POST /api/start': exclusive(async (b) => { await startModel(b.id); return { ok: true }; }),
  'POST /api/stop': exclusive(async () => { await runner.stop(); return { ok: true }; }),
  'POST /api/plan': async (b) => {
    // Se le schede sono occupate (un altro server acceso), il piano va fatto come
    // se quella memoria tornasse libera: resta fuori circa 1,2 GiB per il desktop.
    const preset = cfg.loadPresets().find((p) => p.id === b.id);
    const gpuArg = preset && preset.plan ? preset.plan.args[preset.plan.args.indexOf('--gpu') + 1] : '0';
    const wanted = String(gpuArg).split(',').map(Number);
    const reclaim = sysinfo.info.gpus.filter((g) => wanted.includes(g.index) && g.usedMiB > 4096).map((g) => `${g.index}:${g.usedMiB - 1200}`).join(',');
    const out = await runner.plan(b.id, reclaim || null);
    return Object.assign(out, { reclaim: reclaim || null });
  },
  // Preset: lettura, modifica (solo i campi ammessi, validati), copia, ripristino, eliminazione.
  // Ogni scrittura passa da server/presets.js: backup datato, poi file temporaneo + rename.
  'GET /api/preset': async (b, url) => presets.get(url.searchParams.get('id')),
  'PUT /api/preset': exclusive(async (b) => presets.save(b.id, b.preset)),
  'POST /api/preset': exclusive(async (b) => presets.save(b.id, b.preset)),
  'POST /api/preset/duplicate': exclusive(async (b) => presets.duplicate(b.id, { newId: b.newId, preset: b.preset })),
  'POST /api/preset/reset': exclusive(async (b) => presets.reset(b.id)),
  'POST /api/preset/delete': exclusive(async (b) => presets.remove(b.id)),
  // Anche i client aspettano: verrebbero configurati sul modello di passaggio del
  // benchmark, e le loro richieste ne sporcherebbero i tempi.
  'POST /api/launch': exclusive(async (b) => {
    const r = harness.launch(b.id, runner.activePreset(), { cwd: b.cwd, setDefault: b.setDefault });
    if (b.cwd) cfg.saveSettings({ workdirs: [b.cwd, ...cfg.settings.workdirs.filter((w) => w !== b.cwd)].slice(0, 8) });
    return r;
  }),
  'POST /api/wire': exclusive(async (b) => ({ changed: harness.wire(b.id, runner.activePreset(), { setDefault: b.setDefault }) })),
  'POST /api/download/start': async (b) => { downloads.start(b.id); return { ok: true }; },
  'POST /api/download/pause': async (b) => { downloads.pause(b.id); return { ok: true }; },
  'POST /api/hf/files': async (b) => downloads.hfFiles(String(b.repo || '').trim()),
  'POST /api/catalog/add': async (b) => ({ id: downloads.addToCatalog(b) }),
  'POST /api/settings': async (b) => {
    const before = cfg.settings.downloadRateMB;
    cfg.saveSettings(b);
    if (cfg.settings.downloadRateMB !== before) downloads.applyRate();
    if ('tailscale' in b) await proxy.setTailscale(cfg.settings.tailscale);
    return cfg.settings;
  },
  'POST /api/open': async (b) => {
    const map = { logs: cfg.LOGS, presets: cfg.files.presets, data: cfg.DATA };
    const target = map[b.what];
    if (!target) throw new Error('Unknown destination.');
    execFile('explorer.exe', [target], { windowsHide: false }, () => {});
    return { ok: true };
  },
};

function handle(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    const html = fs.readFileSync(path.join(UI, 'index.html'), 'utf8').replace('__TOKEN__', TOKEN);
    res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
    return res.end(html);
  }
  if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
    if (['/vendor/three.module.js', '/vendor/three.core.js'].includes(url.pathname)) {
      const file = path.join(cfg.ROOT, 'node_modules', 'three', 'build', path.basename(url.pathname));
      if (!fs.existsSync(file)) return send(res, 404, { error: 'Three.js is missing' });
      res.writeHead(200, { 'content-type': MIME['.js'], 'cache-control': 'no-cache' });
      return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    }
    const file = path.join(UI, path.normalize(url.pathname).replace(/^([\\/])+/, ''));
    if (!file.startsWith(UI + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    return fs.createReadStream(file).pipe(res);
  }
  if (!allowed(req, url)) return send(res, 403, { error: 'Access denied.' });

  if (req.method === 'GET' && url.pathname === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    const push = (ev, data) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
    const onLog = (line) => push('log', line);
    const timer = setInterval(() => push('state', snapshot()), 1000);
    push('state', snapshot());
    runner.events.on('log', onLog);
    req.on('close', () => { clearInterval(timer); runner.events.off('log', onLog); });
    return;
  }
  // Chat: risponde a pezzi (NDJSON) e legge da sé il corpo, quindi sta fuori dalle rotte JSON.
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    if(swap.busy()){req.resume();return send(res,409,{error:'Model switch in progress.'});}
    if (benchmark.busy()) { req.resume(); return send(res, 409, { error: 'A benchmark is running: chat will be available again when it finishes or you stop it.' }); }
    Promise.resolve().then(() => inference.handle(req, res)).catch((e) => {
      console.error(`[chat] ${e.message}`);
      if (res.headersSent) res.destroy(); else send(res, 500, { error: e.message });
    });
    return;
  }
  const fn = routes[`${req.method} ${url.pathname}`];
  if (!fn) return send(res, 404, { error: 'Unknown route.' });
  (req.method === 'POST' || req.method === 'PUT' ? readBody(req) : Promise.resolve({}))
    .then((b) => fn(b, url))
    .then((out) => send(res, 200, out))
    .catch((e) => send(res, e.status === 409 ? 409 : 400, e.field ? { error: e.message, field: e.field } : { error: e.message }));
}

async function startServer() {
  require('./bundled').seed(cfg);
  presets.ensureDefaults();
  if(require('./gpu').recoverOrphan(cfg.loadPresets())) {
    activity.add('motore','info','Released an expired Plancia GPU reservation after checking the previous app and engine processes.');
  }
  sysinfo.start(drives);
  downloads.resume();
  history.start();
  await proxy.listen(cfg.settings.proxyPort);
  proxy.setTailscale(cfg.settings.tailscale);
  if (cfg.settings.tailDashboard === true) {
    const node = path.join(process.env.ProgramFiles || 'C:/Program Files', 'nodejs', 'node.exe');
    const bridge = require('node:child_process').spawn(!__dirname.includes('app.asar') && fs.existsSync(node) ? node : process.execPath,
      [require.resolve('./tail-dashboard'), cfg.files.settings, String(process.pid)],
      {windowsHide:true, stdio:'ignore', env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});
    bridge.on('error', e => activity.add('dashboard','bad',e.message));
    bridge.unref();
  }
  const server = http.createServer(handle);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(cfg.settings.uiPort, '127.0.0.1', resolve); });
  const url = `http://127.0.0.1:${cfg.settings.uiPort}/`;
  console.log(`[plancia] interface ${url}  ·  proxy http://127.0.0.1:${cfg.settings.proxyPort}/v1`);
  return { url };
}

function shutdown() {
  metrics.flush();
  // I download non si fermano: curl gira staccato e alla riapertura viene ritrovato.
  if (!cfg.settings.keepOnExit) runner.stopSync();
}

module.exports = { startServer, shutdown };

if (require.main === module) {
  startServer().catch((e) => { console.error(`[plancia] ${e.code === 'EADDRINUSE' ? 'port already in use: is Plancia already open?' : e.message}`); process.exit(1); });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { shutdown(); process.exit(0); });
}
