'use strict';
// Prova end-to-end della dashboard: libreria, chat, benchmark e metriche contro un
// motore finto. Cartella dati temporanea, porte loopback casuali, nessuna GPU.
//   node test/dashboard.js              prova completa
//   node test/dashboard.js --controlla  solo file presenti e sintassi, nessun server
// Uscita: 0 tutto passato, 1 almeno una prova fallita, 2 moduli mancanti o non validi.
// Alcune guardie impediscono di uscire dall'isolamento: rete solo verso le porte della
// prova, scritture solo nella cartella temporanea, processi solo mock e taskkill sui mock.
const fs = require('fs');
const os = require('os');
const net = require('net');
const vm = require('vm');
const path = require('path');
const http = require('http');
const assert = require('assert');
const Module = require('module');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MOCK = path.join(__dirname, 'dashboard-mock.js');
const UI_MODULES = ['viewer', 'library', 'analytics', 'decisions', 'glossaries', 'chat', 'bench'];
const VIEWS = ['view-agenti', 'view-glossari', 'view-chat', 'view-libreria', 'view-benchmark', 'view-viewer'];

// ------------------------------------------------------------ controllo iniziale
function preflight() {
  const problems = [];
  const js = ['server/index.js', 'server/library.js', 'server/benchmark.js', 'server/metrics.js', 'server/inference.js', 'server/proxy.js',
    'ui/app.js', ...UI_MODULES.map((m) => `ui/${m}.js`)];
  const other = ['ui/index.html', 'ui/style.css', 'ui/dashboard.css', ...UI_MODULES.map((m) => `ui/${m}.css`)];
  for (const f of js) {
    const full = path.join(ROOT, f);
    if (!fs.existsSync(full)) { problems.push(`manca ${f}`); continue; }
    const src = fs.readFileSync(full, 'utf8');
    try { new vm.Script(f.startsWith('server/') ? Module.wrap(src) : src, { filename: full }); }
    catch (e) { problems.push(`sintassi ${f}: ${e.message}`); }
  }
  for (const f of other) if (!fs.existsSync(path.join(ROOT, f))) problems.push(`manca ${f}`);
  return problems;
}

const problems = preflight();
if (problems.length) {
  console.error('Dashboard non pronta per la prova:\n' + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(2);
}
if (process.argv.includes('--controlla')) { console.log('File presenti e sintassi valida.'); process.exit(0); }

// -------------------------------------------------------------------- isolamento
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-dashboard-')));
const data = path.join(tmp, 'data'), home = path.join(tmp, 'home');
fs.mkdirSync(data); fs.mkdirSync(home);

const violations = [];
const violation = (text) => { violations.push(text); return Object.assign(new Error('[isolamento] ' + text), { code: 'EISOLAMENTO' }); };
const allowedPorts = new Set();
const ownPids = new Set();
// Il benchmark non parte se esiste il lock della GPU di un altro lavoro. Qui la GPU non si usa:
// il file vero non si guarda nemmeno, e la sua presenza si simula con questa variabile.
const GPU_LOCK = path.resolve('C:/AI/infernix/gpu.lock').toLowerCase();
let gpuLocked = false;

function guardProcesses() {
  const real = Object.assign({}, cp);
  const base = (f) => path.basename(String(f)).toLowerCase().replace(/\.exe$/, '');
  const missing = (f) => Object.assign(new Error(`${f} disattivato nella prova`), { code: 'ENOENT' });
  const ownKill = (f, args) => base(f) === 'taskkill' && Array.isArray(args) && ownPids.has(Number(args[args.indexOf('/PID') + 1]));
  cp.spawn = (f, args, opts) => {
    if (f !== process.execPath || !args || args[0] !== MOCK) throw violation(`avvio di ${f}`);
    const child = real.spawn(f, args, Object.assign({}, opts, { windowsHide: true }));
    if (child.pid) ownPids.add(child.pid);
    return child;
  };
  cp.execFile = (f, args, ...rest) => {
    if (ownKill(f, args)) return real.execFile(f, args, ...rest);
    const cb = rest.find((x) => typeof x === 'function');
    if (base(f) !== 'nvidia-smi') throw violation(`avvio di ${f}`);
    process.nextTick(() => cb && cb(missing(f), '', ''));   // nessuna scheda video da leggere
    return { pid: undefined, on() {}, kill() {} };
  };
  cp.execFileSync = (f, args, opts) => {
    if (ownKill(f, args)) return real.execFileSync(f, args, opts);
    if (base(f) === 'where') throw missing(f);              // nessun client installato
    throw violation(`avvio di ${f}`);
  };
  for (const k of ['exec', 'execSync', 'spawnSync', 'fork']) cp[k] = (f) => { throw violation(`${k} ${f}`); };
}

function guardNetwork() {
  const connect = net.Socket.prototype.connect, listen = net.Server.prototype.listen;
  const target = (args) => {
    const a = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (a && typeof a === 'object') return { port: Number(a.port), host: a.host };
    return { port: Number(a), host: typeof args[1] === 'string' ? args[1] : undefined };
  };
  net.Socket.prototype.connect = function (...args) {
    const t = target(args);
    if (allowedPorts.has(t.port) && [undefined, null, '127.0.0.1', 'localhost'].includes(t.host)) return connect.apply(this, args);
    const e = violation(`connessione a ${t.host || 'localhost'}:${t.port}`);
    process.nextTick(() => this.destroy(e));
    return this;
  };
  net.Server.prototype.listen = function (...args) {
    const t = target(args);
    if (allowedPorts.has(t.port) && t.host === '127.0.0.1') return listen.apply(this, args);
    throw violation(`ascolto su ${t.host || 'tutte le interfacce'}:${t.port}`);
  };
}

function guardFiles() {
  for (const n of ['lstatSync', 'statSync', 'existsSync', 'accessSync']) {
    const real = fs[n];
    fs[n] = function (f, ...rest) {
      if (typeof f !== 'string' || path.resolve(f).toLowerCase() !== GPU_LOCK) return real.call(this, f, ...rest);
      if (n === 'existsSync') return gpuLocked;
      if (gpuLocked) return real.call(this, __filename, ...rest);
      throw Object.assign(new Error('ENOENT (simulato)'), { code: 'ENOENT' });
    };
  }
  const inside = (f) => {
    if (typeof f !== 'string' && !(f instanceof URL)) return true;   // descrittore già aperto
    const p = path.resolve(f instanceof URL ? require('url').fileURLToPath(f) : f).toLowerCase();
    return p === tmp.toLowerCase() || p.startsWith(tmp.toLowerCase() + path.sep);
  };
  const wrap = (obj, name, which) => {
    const real = obj[name];
    obj[name] = function (...args) {
      for (const i of which) if (!inside(args[i])) throw violation(`${name} su ${args[i]}`);
      return real.apply(this, args);
    };
  };
  for (const o of [fs, fs.promises]) {
    for (const n of ['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'createWriteStream', 'mkdir', 'mkdirSync', 'rm', 'rmSync', 'unlink', 'unlinkSync', 'truncate', 'truncateSync']) if (o[n]) wrap(o, n, [0]);
    for (const n of ['rename', 'renameSync']) if (o[n]) wrap(o, n, [0, 1]);
    for (const n of ['copyFile', 'copyFileSync']) if (o[n]) wrap(o, n, [1]);
  }
}

async function freePorts(n) {
  const avoid = new Set([8894, 8895]);
  const servers = [], ports = [];
  while (ports.length < n) {
    const s = net.createServer();
    await new Promise((res, rej) => { s.once('error', rej); s.listen(0, '127.0.0.1', res); });
    servers.push(s);
    if (!avoid.has(s.address().port)) ports.push(s.address().port);
  }
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  return ports;
}

// --------------------------------------------------------------------- strumenti
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`tempo scaduto (${ms} ms): ${what}`);
    await sleep(40);
  }
}

let UI, PROXY, PORT_A, PORT_B, H, server;
const SEGRETO = 'segreto-di-prova-7f3a';
const SKILL_TEXT = 'ISTRUZIONE-ABILITA-91c4: rispondi in modo conciso.';

function request(port, method, p, { headers = {}, body, raw } = {}) {
  const payload = raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, agent: false,
      headers: Object.assign(payload === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }, headers) }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let j = null; try { j = JSON.parse(text); } catch { /* non JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json: j });
      });
    });
    r.setTimeout(20000, () => r.destroy(new Error(`nessuna risposta da ${method} ${p}`)));
    r.on('error', reject);
    r.end(payload);
  });
}
const api = (method, p, body) => request(UI, method, p, { headers: H, body });
async function get(p) { const r = await api('GET', p); assert.strictEqual(r.status, 200, `GET ${p}: ${r.status} ${r.text.slice(0, 200)}`); return r.json; }
const refused = (r, what) => {
  assert.ok(r.status >= 400 && r.status < 500, `${what}: atteso un rifiuto 4xx, arrivato ${r.status}`);
  assert.ok(r.json && typeof r.json.error === 'string' && r.json.error, `${what}: manca {error}`);
};
const mock = async (port) => (await request(port, 'GET', '/__stato')).json;
const release = (port) => request(port, 'POST', '/__rilascia').catch(() => {});
const runnerState = async () => (await get('/api/state')).runner;

async function startEngine(id) {
  const r = await api('POST', '/api/start', { id });
  assert.strictEqual(r.status, 200, `avvio ${id}: ${r.text}`);
  await until(`motore ${id} pronto`, async () => { const s = await runnerState(); assert.notStrictEqual(s.status, 'failed', s.error); return s.status === 'ready' && s.presetId === id; }, 15000);
}
async function stopEngine() {
  if ((await runnerState()).status === 'stopped') return;
  await api('POST', '/api/stop', {});
  await until('motore fermo', async () => (await runnerState()).status === 'stopped', 15000);
}

// Chat NDJSON: righe leggibili man mano che arrivano.
function openChat(body, { headers = H, port = UI } = {}) {
  const payload = JSON.stringify(body);
  const s = { status: null, headers: null, lines: [], ended: false, broken: false, text: '' };
  let pending = '';
  const dec = new (require('string_decoder').StringDecoder)('utf8');
  const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/chat', agent: false,
    headers: Object.assign({ 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }, headers) }, (res) => {
    s.status = res.statusCode; s.headers = res.headers;
    res.on('data', (c) => {
      const t = dec.write(c); s.text += t; pending += t;
      const parts = pending.split('\n'); pending = parts.pop();
      for (const l of parts) if (l.trim()) s.lines.push(JSON.parse(l));
    });
    res.on('end', () => { if (pending.trim()) s.lines.push(JSON.parse(pending)); s.ended = true; });
    res.on('error', () => {}); res.on('close', () => { if (!s.ended) s.broken = true; s.ended = true; });
  });
  req.on('error', () => { s.broken = true; s.ended = true; });
  req.end(payload);
  s.abort = () => req.destroy();
  s.done = () => until('fine della chat', () => s.ended, 20000).then(() => s);
  s.deltas = () => s.lines.filter((l) => 'delta' in l).map((l) => l.delta);
  return s;
}
const ask = (content, extra = {}) => Object.assign({ messages: [{ role: 'user', content }], skillIds: [], maxTokens: 64, temperature: 0.2 }, extra);

const RESULT_NUMBERS = ['ms', 'firstTokMs', 'promptTokens', 'outputTokens', 'tokS', 'prefillTokS'];
const expectedText = (model) => `Risposta di prova da ${model}: perché città`;
function checkResult(r, model) {
  assert.ok(r && typeof r === 'object', 'manca result');
  for (const k of ['text', 'reasoning', ...RESULT_NUMBERS, 'model']) assert.ok(k in r, `result senza «${k}»`);
  for (const k of RESULT_NUMBERS) assert.ok(r[k] === null || (Number.isFinite(r[k]) && r[k] >= 0), `${k} non è un numero valido né null: ${r[k]}`);
  assert.strictEqual(r.text, expectedText(model));
  assert.strictEqual(r.model, model);
  assert.strictEqual(r.promptTokens, 120); assert.strictEqual(r.outputTokens, 24);
  assert.ok(r.ms >= 400, `durata implausibile: ${r.ms} ms`);
  assert.ok(r.firstTokMs >= 200 && r.firstTokMs < r.ms, `primo token implausibile: ${r.firstTokMs} su ${r.ms} ms`);
  // La generazione dura meno della richiesta intera: la velocità non può stare sotto la media complessiva.
  assert.ok(r.tokS >= (24 / r.ms) * 1000 * 0.9 && r.tokS < 1000, `tokS implausibile: ${r.tokS}`);
  assert.ok(r.prefillTokS > 0 && r.prefillTokS <= 120 / 0.2, `prefillTokS implausibile: ${r.prefillTokS}`);
}

const saveItem = (many, item) => api('POST', '/api/library/save', { kind: many, item });

const ids = {};   // elementi creati nella libreria, usati da chat e benchmark
const need = (...names) => { for (const n of names) assert.ok(ids[n], `prerequisito mancante: «${n}» non salvato in libreria`); };
const bench = () => get('/api/bench');
const benchStart = (o) => api('POST', '/api/bench/start', Object.assign({ presetIds: [], promptIds: [], skillIds: [], repeats: 1, maxTokens: 64, temperature: 0 }, o));
const benchIdle = (ms = 30000) => until('benchmark concluso', async () => { const b = await bench(); return b.running ? null : b; }, ms);

async function cleanState() {
  for (const p of [PORT_A, PORT_B]) await release(p);
  const b = await api('GET', '/api/bench');
  if (b.json && b.json.running) { await api('POST', '/api/bench/stop', {}); await benchIdle(15000); }
}

// ------------------------------------------------------------------------- prove
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('interfaccia: pagina, sezioni e file dei moduli serviti con il tipo giusto', async () => {
  const page = await request(UI, 'GET', '/');
  assert.strictEqual(page.status, 200);
  for (const id of VIEWS) assert.ok(page.text.includes(`id="${id}"`), `manca #${id}`);
  const files = ['app', ...UI_MODULES].map((m) => `${m}.js`);
  const at = files.map((f) => page.text.search(new RegExp(`<script[^>]+src="/?${f.replace('.', '\\.')}"`)));
  assert.ok(at.every((x) => x >= 0), `script mancanti: ${files.filter((f, i) => at[i] < 0)}`);
  assert.deepStrictEqual(at, at.slice().sort((a, b) => a - b), 'ordine di caricamento degli script');
  for (const f of [...files, 'vendor/three.module.js', 'vendor/three.core.js']) {
    const r = await request(UI, 'GET', '/' + f);
    assert.strictEqual(r.status, 200, f); assert.match(r.headers['content-type'], /javascript/, f);
  }
  for (const f of ['dashboard', ...UI_MODULES].map((m) => `${m}.css`)) assert.match((await request(UI, 'GET', '/' + f)).headers['content-type'] || '', /text\/css/, f);
  // Percorso grezzo: fuori da ui/ non si legge nulla.
  assert.strictEqual((await request(UI, 'GET', '/%2e%2e/package.json')).status, 404);
  assert.strictEqual((await request(UI, 'GET', '/..%5cpackage.json')).status, 404);
});

test('accesso: senza token, con token errato o da un\'altra origine si riceve 403', async () => {
  const calls = [['GET','/api/glossaries'], ['GET', '/api/library'], ['GET', '/api/metrics'], ['GET', '/api/bench'], ['POST', '/api/bench/start'], ['POST', '/api/bench/stop'], ['POST', '/api/chat']];
  for (const [m, p] of calls) for (const headers of [{}, { 'x-plancia-token': 'sbagliato' }, { ...H, origin: 'http://esempio.invalid' }]) {
    const r = await request(UI, m, p, { headers, body: m === 'POST' ? {} : undefined });
    assert.strictEqual(r.status, 403, `${m} ${p}`); assert.ok(r.json.error);
  }
});

test('atlante e riferimenti tra skill', async () => {
  const {glossaries,dependencies,warnings}=await get('/api/glossaries');
  assert.deepStrictEqual(warnings,[]);
  assert.equal(glossaries.length,30);
  assert(glossaries.every(g=>g.entries.length>=200));
  assert.deepStrictEqual(dependencies['grill-with-docs'],['grilling','domain-modeling']);
});

test('libreria: esempi iniziali con la forma del contratto', async () => {
  const lib = await get('/api/library');
  for (const k of ['prompts', 'skills']) {
    assert.ok(Array.isArray(lib[k]) && lib[k].length, `${k}: servono esempi iniziali`);
    for (const x of lib[k]) for (const f of ['id', 'name', 'text', 'category']) assert.strictEqual(typeof x[f], 'string', `${k}.${f}`);
    assert.strictEqual(new Set(lib[k].map((x) => x.id)).size, lib[k].length, `${k}: id duplicati`);
  }
  assert.deepStrictEqual(JSON.parse(JSON.stringify(require('../server/library').get())), lib, '.get() e GET /api/library coincidono');
});

test('libreria: salvataggio di skill e prompt, testo intatto, conservato su disco', async () => {
  const lib = await get('/api/library');
  const pc = lib.prompts[0].category, sc = lib.skills[0].category;
  const tricky = 'Perché «città»?\n<img src=x onerror=alert(1)>\n```js\nconst a = `${1}`;\n```';
  const items = {
    skill: ['skills', { name: 'Prova abilità', text: SKILL_TEXT, category: sc }],
    uno: ['prompts', { name: 'Prova uno', text: 'Primo prompt. ' + tricky, category: pc }],
    due: ['prompts', { name: 'Prova due', text: 'Secondo prompt', category: pc }],
    errore: ['prompts', { name: 'Prova errore', text: 'Guasto [[ERRORE500]]', category: pc }],
    attesa: ['prompts', { name: 'Prova attesa', text: 'Fermo [[ATTESA]]', category: pc }],
  };
  for (const [key, [many, item]] of Object.entries(items)) {
    const r = await saveItem(many, item);
    assert.strictEqual(r.status, 200, r.text);
    const saved = (await get('/api/library'))[many].find((x) => x.id === r.json.item.id);
    assert.ok(saved, `«${item.name}» compare nella libreria`);
    for (const k of ['name', 'text', 'category']) assert.strictEqual(saved[k], item[k]);
    ids[key] = saved.id;
  }
  const after = await get('/api/library');
  for (const x of [...lib.prompts, ...lib.skills]) assert.ok([...after.prompts, ...after.skills].some((y) => y.id === x.id), `esempio perso: ${x.name}`);
  // Istanza nuova del modulo: rilegge dal disco come dopo un riavvio.
  const file = require.resolve('../server/library'), live = require.cache[file];
  delete require.cache[file];
  try { assert.deepStrictEqual(JSON.parse(JSON.stringify(require(file).get())), after, 'stessa libreria dopo il riavvio'); }
  finally { require.cache[file] = live; }
  assert.ok(!fs.readdirSync(data).some((f) => f.endsWith('.tmp')), 'file temporaneo rimasto');
});

test('libreria: elementi non validi rifiutati senza modificare i dati', async () => {
  need('uno', 'skill');
  const before = await get('/api/library');
  const [pc, sc] = [before.prompts[0].category, before.skills[0].category];
  for (const [many, category] of [['prompts', pc], ['skills', sc]]) {
    for (const [what, item] of [['nome vuoto', { name: '', text: 'x', category }], ['testo non stringa', { name: 'X', text: { a: 1 }, category }], ['testo enorme', { name: 'X', text: 'x'.repeat(1500000), category }]]) {
      refused(await saveItem(many, item), `${many}, ${what}`);
    }
  }
  assert.deepStrictEqual(await get('/api/library'), before);
});

test('libreria: modifica, copia ed eliminazione toccano solo la voce scelta', async () => {
  const before = await get('/api/library');
  for (const many of ['prompts', 'skills']) {
    const made = (await saveItem(many, { name: 'Temporanea', text: 'prima', category: 'Prove' })).json.item;
    assert.strictEqual((await saveItem(many, { ...made, text: 'dopo' })).status, 200);
    assert.deepStrictEqual((await get('/api/library'))[many].filter((x) => x.id === made.id).map((x) => x.text), ['dopo']);
    const dup = await api('POST', '/api/library/duplicate', { kind: many, id: made.id });
    assert.strictEqual(dup.status, 200, dup.text);
    assert.notStrictEqual(dup.json.item.id, made.id); assert.strictEqual(dup.json.item.text, 'dopo');
    for (const id of [made.id, dup.json.item.id]) assert.strictEqual((await api('POST', '/api/library/delete', { kind: many, id })).status, 200);
    refused(await api('POST', '/api/library/delete', { kind: many, id: made.id }), 'voce già eliminata');
  }
  assert.deepStrictEqual(await get('/api/library'), before);
});

test('chat: senza modello acceso arriva un errore leggibile', async () => {
  const c = await openChat(ask('ciao')).done();
  const err = c.lines.map((l) => l.error).find(Boolean);
  assert.ok(typeof err === 'string' && err, `manca {error}: ${c.status} ${c.text.slice(0, 200)}`);
  assert.ok(!c.lines.some((l) => l.result), 'nessun risultato inventato');
});

test('chat: richieste non valide rifiutate prima di raggiungere il motore', async () => {
  await startEngine('mock-a');
  const bad = [{}, { messages: 'ciao' }, { messages: [] }, { messages: [{ role: 'user' }] }, { messages: [{ role: 'user', content: 5 }] }];
  for (const b of bad) refused(await request(UI, 'POST', '/api/chat', { headers: H, body: { skillIds: [], maxTokens: 64, temperature: 0.2, ...b } }), JSON.stringify(b));
  refused(await request(UI, 'POST', '/api/chat', { headers: H, raw: '{rotto' }), 'JSON rotto');
  assert.strictEqual((await mock(PORT_A)).requests.length, 0, 'nulla è arrivato al motore');
});

test('chat: i frammenti arrivano mentre il motore sta ancora generando', async () => {
  const c = openChat(ask('Aspetta [[ATTESA]]'));
  await until('primo frammento', () => c.deltas().length > 0 || c.ended);
  assert.strictEqual(c.status, 200, c.text); assert.match(c.headers['content-type'], /application\/x-ndjson/);
  assert.strictEqual(c.ended, false, 'la risposta è ancora aperta');
  assert.strictEqual(c.deltas().join(''), 'Risposta');
  await until('mock in attesa', async () => (await mock(PORT_A)).held === 1);
  await release(PORT_A);
  await c.done();
  assert.strictEqual(c.deltas().join(''), expectedText('modello-a'));
  assert.deepStrictEqual(Object.keys(c.lines.at(-1)), ['result'], 'result è l\'ultima riga');
  assert.strictEqual(c.lines.filter((l) => l.result).length, 1);
  assert.ok(c.lines.slice(0, -1).every((l) => typeof l.delta === 'string'), 'prima di result solo {delta}');
});

test('chat: cronologia, skill e parametri arrivano al motore; risultato e misure coerenti', async () => {
  need('skill');
  const messages = [{ role: 'user', content: 'Prima domanda' }, { role: 'assistant', content: 'Prima risposta' }, { role: 'user', content: 'Seconda [[SPEZZA]]' }];
  const c = await openChat({ messages, skillIds: [ids.skill], maxTokens: 77, temperature: 0.35 }).done();
  assert.ok(c.lines.at(-1).result, c.text);
  checkResult(c.lines.at(-1).result, 'modello-a');
  assert.strictEqual(c.deltas().join(''), expectedText('modello-a'), 'UTF-8 e righe SSE spezzate ricomposti');
  const up = (await mock(PORT_A)).requests.at(-1);
  assert.strictEqual(up.stream, true); assert.strictEqual(up.maxTokens, 77); assert.strictEqual(up.temperature, 0.35); assert.strictEqual(up.model, 'modello-a');
  const turns = up.messages.filter((m) => m.role !== 'system' && m.role !== 'developer');
  assert.deepStrictEqual(turns.map((m) => m.role), ['user', 'assistant', 'user']);
  turns.forEach((m, i) => assert.ok(JSON.stringify(m.content).includes(messages[i].content)));
  assert.ok(JSON.stringify(up.messages).includes(SKILL_TEXT), 'il testo della skill arriva al modello');
  const plain = await openChat(ask('Senza skill')).done();
  assert.ok(plain.lines.at(-1).result, plain.text);
  assert.ok(!JSON.stringify((await mock(PORT_A)).requests.at(-1).messages).includes(SKILL_TEXT), 'skill non scelta, non inviata');
});

test('chat: dipendenze di grill-with-docs una sola volta e in ordine', async () => {
  const r = await openChat(ask('Definiamo un progetto', {skillIds:['grill-with-docs','grilling']})).done();
  assert.ok(r.lines.at(-1).result,r.text);
  const sys=(await mock(PORT_A)).requests.at(-1).messages.find(m=>m.role==='system').content;
  const lib=await get('/api/library');
  let last=-1;
  for(const id of ['grill-with-docs','grilling','domain-modeling']){
    const text=lib.skills.find(s=>s.id===id).text;
    assert.equal(sys.split(text).length,2);
    assert(sys.indexOf(text)>last);
    last=sys.indexOf(text);
  }
});

test('chat: ragionamento separato e conteggi sconosciuti lasciati a null', async () => {
  let r = (await openChat(ask('[[RAGIONA]]')).done()).lines.at(-1).result;
  assert.ok(r); assert.strictEqual(r.reasoning, 'Penso un attimo'); assert.strictEqual(r.text, expectedText('modello-a'));
  r = (await openChat(ask('[[SENZAUSO]]')).done()).lines.at(-1).result;
  assert.ok(r); assert.strictEqual(r.text, expectedText('modello-a'));
  for (const k of ['promptTokens', 'outputTokens', 'tokS', 'prefillTokS']) assert.strictEqual(r[k], null, `${k} non dichiarato dal motore`);
});

test('chat: errore del motore e risposta troncata non diventano un risultato valido', async () => {
  for (const marker of ['ERRORE500', 'TRONCA']) {
    const c = await openChat(ask(`[[${marker}]]`)).done();
    assert.ok(c.lines.some((l) => typeof l.error === 'string' && l.error), `${marker}: manca {error}: ${c.status} ${c.text.slice(0, 300)}`);
    assert.ok(!c.lines.some((l) => l.result), `${marker}: non deve esserci result`);
  }
  assert.ok((await openChat(ask('Dopo l\'errore')).done()).lines.at(-1).result, 'la chat riparte');
});

test('chat: annullare chiude anche la generazione nel motore', async () => {
  const c = openChat(ask('Annulla [[ATTESA]]'));
  await until('primo frammento', () => c.deltas().length > 0 || c.ended);
  await until('mock in attesa', async () => (await mock(PORT_A)).held === 1);
  c.abort();
  await until('richiesta chiusa nel motore', async () => { const s = await mock(PORT_A); return s.active === 0 && s.requests.at(-1).aborted; });
});

test('metriche: chiamate concluse, client riconosciuti, nessun prompt o segreto', async () => {
  const ext = await request(PROXY, 'POST', '/v1/chat/completions', { headers: { 'user-agent': 'opencode/1.0', authorization: `Bearer ${SEGRETO}` }, body: { model: 'qualsiasi', stream: true, messages: [{ role: 'user', content: 'Testo privato 5d1e' }] } });
  assert.strictEqual(ext.status, 200);
  const held = openChat(ask('[[ATTESA]]'));
  await until('mock in attesa', async () => (await mock(PORT_A)).held === 1);
  const during = (await get('/api/metrics')).requests;
  assert.ok(during.every((r) => r.status !== null && r.ms !== null), 'le chiamate in corso non compaiono');
  await release(PORT_A); await held.done();
  const list = await until('chat registrata', async () => { const l = (await get('/api/metrics')).requests; return l.length === during.length + 1 ? l : null; });
  assert.ok(list.length <= 2000);
  for (let i = 1; i < list.length; i++) assert.ok(list[i].t >= list[i - 1].t, 'ordine dalla più vecchia');
  for (const r of list) for (const k of ['client', 'model', 't', 'ms', 'status', 'outputTokens', 'promptTokens', 'tokS', 'prefillTokS', 'firstTokMs', 'stream']) assert.ok(k in r, `manca ${k}`);
  const good = list.filter((r) => r.client === 'Plancia Chat' && r.status === 200 && r.outputTokens === 24).at(-1);
  assert.ok(good, 'nessuna chiamata «Plancia Chat» completa');
  assert.strictEqual(good.model, 'modello-a'); assert.strictEqual(good.promptTokens, 120); assert.strictEqual(good.stream, true);
  assert.ok(good.ms >= 400 && good.firstTokMs >= 200 && good.tokS > 0 && good.prefillTokS > 0);
  assert.ok(list.some((r) => r.client === 'Plancia Chat' && r.aborted === true), 'chat annullata segnata aborted');
  assert.ok(list.some((r) => r.status === 500), 'errore del motore registrato');
  assert.ok(list.some((r) => r.client === 'opencode'), 'client esterno riconosciuto');
  const raw = JSON.stringify(list);
  for (const s of [SEGRETO, SKILL_TEXT, 'Testo privato 5d1e', 'Risposta di prova', 'Prima domanda']) assert.ok(!raw.includes(s), `trapelato nelle metriche: ${s}`);
});

test('benchmark: parametri non validi rifiutati, nessuna esecuzione parte', async () => {
  need('uno');
  const first = await bench();
  assert.strictEqual(first.running, false); assert.ok(Array.isArray(first.results)); assert.strictEqual(first.newestFirst, true); assert.ok('progress' in first && 'error' in first);
  const before = (await mock(PORT_A)).requests.length;
  const bad = { 'nessun prompt': { promptIds: [] }, 'prompt sconosciuto': { promptIds: ['non-esiste'] }, 'preset sconosciuto': { presetIds: ['non-esiste'] }, 'skill sconosciuta': { skillIds: ['non-esiste'] },
    'ripetizioni zero': { repeats: 0 }, 'ripetizioni negative': { repeats: -1 }, 'ripetizioni frazionarie': { repeats: 1.5 }, 'ripetizioni eccessive': { repeats: 1000000 } };
  const wrong = [];
  for (const [what, patch] of Object.entries(bad)) {
    const r = await benchStart({ promptIds: [ids.uno], ...patch });
    try { refused(r, what); } catch (e) { wrong.push(e.message); }
    await cleanState();
  }
  assert.deepStrictEqual(wrong, []);
  assert.strictEqual((await mock(PORT_A)).requests.length, before);
});

test('benchmark: se la GPU è riservata a un altro lavoro non parte', async () => {
  need('uno');
  const before = (await mock(PORT_A)).requests.length;
  gpuLocked = true;
  try { refused(await benchStart({ promptIds: [ids.uno] }), 'gpu.lock presente'); } finally { gpuLocked = false; }
  assert.strictEqual((await bench()).running, false);
  assert.strictEqual((await mock(PORT_A)).requests.length, before);
});

test('benchmark: prove ripetute in sequenza sul modello attivo, esiti completi e conservati', async () => {
  need('uno', 'due', 'skill');
  const before = { metrics: (await get('/api/metrics')).requests.filter((r) => r.client === 'Plancia Benchmark').length, mock: await mock(PORT_A), results: (await bench()).results.length };
  const r = await benchStart({ promptIds: [ids.uno, ids.due], skillIds: [ids.skill], repeats: 3, maxTokens: 55, temperature: 0.15 });
  assert.strictEqual(r.status, 200, r.text);
  const end = await benchIdle();
  assert.strictEqual(end.error, null); assert.strictEqual(end.progress.done, 6); assert.strictEqual(end.progress.total, 6);
  assert.strictEqual(end.results.length, before.results + 6);
  const run = end.results.slice(0, 6);
  assert.strictEqual(new Set(run.map((x) => x.id)).size, 6, 'id unici');
  assert.strictEqual(new Set(run.map((x) => x.runId)).size, 1, 'stesso runId');
  for (let i = 1; i < run.length; i++) assert.ok(run[i].at <= run[i - 1].at, 'prima i più recenti');
  const lib = await get('/api/library');
  for (const id of [ids.uno, ids.due]) {
    const p = lib.prompts.find((x) => x.id === id), mine = run.filter((x) => x.promptId === id);
    const iter = mine.map((x) => x.iteration).sort((a, b) => a - b);
    assert.strictEqual(iter.length, 3); assert.ok(iter[0] === 0 || iter[0] === 1); assert.deepStrictEqual(iter, [0, 1, 2].map((n) => n + iter[0]));
    for (const x of mine) {
      assert.strictEqual(x.error, null); assert.strictEqual(x.presetId, 'mock-a'); assert.strictEqual(x.promptName, p.name); assert.strictEqual(x.prompt, p.text);
      assert.deepStrictEqual(x.skillIds, [ids.skill]); checkResult(x, 'modello-a');
    }
  }
  const up = await mock(PORT_A), sent = up.requests.slice(before.mock.requests.length);
  assert.strictEqual(sent.length, 6);
  for (const x of sent) { assert.strictEqual(x.maxTokens, 55); assert.strictEqual(x.temperature, 0.15); assert.ok(JSON.stringify(x.messages).includes(SKILL_TEXT)); }
  assert.strictEqual(up.maxActive, 1, 'mai due richieste insieme');
  const m = (await get('/api/metrics')).requests.filter((x) => x.client === 'Plancia Benchmark');
  assert.strictEqual(m.length, before.metrics + 6, 'ogni prova è nelle metriche');
  assert.ok(m.slice(-6).every((x) => x.outputTokens === 24 && x.tokS > 0));
  // Istanza nuova del modulo: i risultati si rileggono dal disco.
  const file = require.resolve('../server/benchmark'), live = require.cache[file];
  delete require.cache[file];
  try { assert.deepStrictEqual(JSON.parse(JSON.stringify(await require(file).routes['GET /api/bench']({}, new URL('http://127.0.0.1/api/bench')))).results, end.results); }
  finally { require.cache[file] = live; }
});

test('benchmark: un prompt che fallisce ha il suo errore e non ferma gli altri', async () => {
  need('errore', 'due');
  const r = await benchStart({ promptIds: [ids.errore, ids.due] });
  assert.strictEqual(r.status, 200, r.text);
  const b = await benchIdle(), run = b.results.filter((x) => x.runId === b.results[0].runId);
  assert.strictEqual(run.length, 2);
  const bad = run.find((x) => x.promptId === ids.errore), good = run.find((x) => x.promptId === ids.due);
  assert.ok(bad && typeof bad.error === 'string' && bad.error, 'errore registrato');
  assert.ok(good && good.error === null); checkResult(good, 'modello-a');
});

test('benchmark: mentre gira blocca chat, motore e preset; si interrompe a richiesta', async () => {
  need('attesa', 'due');
  const r = await benchStart({ promptIds: [ids.attesa, ids.due], repeats: 2 });
  assert.strictEqual(r.status, 200, r.text);
  assert.strictEqual((await bench()).running, true, 'start risponde subito');
  await until('mock in attesa', async () => (await mock(PORT_A)).held === 1);
  const sent = (await mock(PORT_A)).requests.length;
  refused(await benchStart({ promptIds: [ids.due] }), 'secondo benchmark');
  refused(await request(UI, 'POST', '/api/chat', { headers: H, body: ask('ciao') }), 'chat');
  for (const [m, p, b] of [['POST', '/api/start', { id: 'mock-b' }], ['POST', '/api/stop', {}], ['PUT', '/api/preset', { id: 'mock-b', preset: { summary: 'x' } }], ['POST', '/api/preset/duplicate', { id: 'mock-b' }], ['POST', '/api/preset/reset', { id: 'mock-b' }], ['POST', '/api/preset/delete', { id: 'mock-b' }]]) refused(await api(m, p, b), p);
  assert.strictEqual((await runnerState()).status, 'ready');
  assert.strictEqual((await api('POST', '/api/bench/stop', {})).status, 200);
  await benchIdle(10000);
  await until('richiesta interrotta nel motore', async () => (await mock(PORT_A)).active === 0);
  await sleep(300);
  const s = await mock(PORT_A);
  assert.strictEqual(s.requests.length, sent, 'le prove rimaste non partono'); assert.ok(s.requests.at(-1).aborted);
  assert.ok((await openChat(ask('Di nuovo')).done()).lines.at(-1).result, 'la chat torna disponibile');
});

test('benchmark: non interrompe una richiesta attiva di un altro client', async () => {
  need('due');
  const before = (await mock(PORT_A)).requests.length;
  const other = request(PROXY, 'POST', '/v1/chat/completions', { headers: { 'user-agent': 'opencode/1.0' }, body: { model: 'x', stream: true, messages: [{ role: 'user', content: '[[ATTESA]]' }] } });
  other.catch(() => {});
  await until('mock in attesa', async () => (await mock(PORT_A)).held === 1);
  await benchStart({ presetIds: ['mock-b'], promptIds: [ids.due] });   // rifiuto oppure attesa: entrambe le scelte vanno bene
  await sleep(1000);
  const s = await mock(PORT_A);
  assert.strictEqual(s.held, 1, 'la richiesta dell\'altro client è ancora viva');
  assert.strictEqual(s.requests[before].aborted, false);
  await release(PORT_A);
  const r = await other;
  assert.strictEqual(r.status, 200); assert.ok(r.text.includes('[DONE]'));
});

test('benchmark: confronto fra preset scelti, un solo motore acceso alla volta', async () => {
  need('due');
  await benchIdle();
  if ((await runnerState()).presetId !== 'mock-a') { await stopEngine(); await startEngine('mock-a'); }
  const r = await benchStart({ presetIds: ['mock-a', 'mock-b'], promptIds: [ids.due], repeats: 2 });
  assert.strictEqual(r.status, 200, r.text);
  let both = false;
  const b = await until('confronto concluso', async () => {
    const up = await Promise.all([PORT_A, PORT_B].map((p) => mock(p).catch(() => null)));
    if (up[0] && up[1]) both = true;
    const x = await bench(); return x.running ? null : x;
  }, 60000);
  assert.strictEqual(both, false, 'due motori accesi insieme');
  assert.strictEqual(b.error, null); assert.strictEqual(b.progress.done, 4); assert.strictEqual(b.progress.total, 4);
  const run = b.results.filter((x) => x.runId === b.results[0].runId);
  assert.strictEqual(run.length, 4);
  for (const [id, model] of [['mock-a', 'modello-a'], ['mock-b', 'modello-b']]) {
    const mine = run.filter((x) => x.presetId === id);
    assert.strictEqual(mine.length, 2, id); for (const x of mine) { assert.strictEqual(x.error, null); checkResult(x, model); }
  }
});

test('benchmark: un motore esterno si usa ma non si ferma né si sostituisce', async () => {
  need('due');
  await stopEngine();
  const ext = cp.spawn(process.execPath, [MOCK, String(PORT_B), 'modello-b', String(process.pid)], { stdio: 'ignore' });
  try {
    await until('motore esterno riconosciuto', async () => (await runnerState()).status === 'external', 20000);
    const n = (await bench()).results.length;
    const r = await benchStart({ presetIds: ['mock-a'], promptIds: [ids.due] });
    const b = await benchIdle();
    if (r.status === 200) assert.ok(b.error || (b.results.length > n && b.results[0].error), 'il cambio di motore va rifiutato');
    else refused(r, 'cambio di motore');
    assert.strictEqual(ext.exitCode, null, 'il processo esterno è vivo');
    assert.strictEqual((await runnerState()).status, 'external');
    assert.strictEqual((await benchStart({ promptIds: [ids.due] })).status, 200, 'preset vuoti: si usa quello attivo');
    const x = (await benchIdle()).results[0];
    assert.strictEqual(x.error, null); checkResult(x, 'modello-b');
    assert.strictEqual(ext.exitCode, null);
  } finally { ext.kill(); await until('motore esterno chiuso', () => ext.exitCode !== null || ext.signalCode !== null); }
});

test('isolamento: nessun segreto su disco, nessun accesso fuori dalla prova', async () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(data)) assert.ok(!fs.readFileSync(f, 'utf8').includes(SEGRETO), `segreto salvato in ${path.basename(f)}`);
  assert.deepStrictEqual(violations, []);
});

// ------------------------------------------------------------------------- avvio
function cleanup() {
  try { if (server) server.shutdown(); } catch { /* già fermo */ }
  for (const pid of ownPids) { try { process.kill(pid); } catch { /* già uscito */ } }
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { console.error(`Cartella temporanea non eliminata: ${tmp} (${e.code})`); }
}

(async () => {
  const watchdog = setTimeout(() => { console.error('\nFALLITA: la prova non è finita entro 5 minuti.'); cleanup(); process.exit(1); }, 300000);
  [UI, PROXY, PORT_A, PORT_B] = await freePorts(4);
  for (const p of [UI, PROXY, PORT_A, PORT_B]) allowedPorts.add(p);
  const preset = (id, model, port) => ({ id, name: `Finto ${id}`, engine: 'mock', modelId: model, ctx: 32768, maxTokens: 4096, caps: {}, port, exe: process.execPath, args: [MOCK, '{port}', model, String(process.pid)], requires: [] });
  fs.writeFileSync(path.join(data, 'presets.json'), JSON.stringify({ presets: [preset('mock-a', 'modello-a', PORT_A), preset('mock-b', 'modello-b', PORT_B)] }));
  fs.writeFileSync(path.join(data, 'catalog.json'), JSON.stringify({ items: [] }));
  for (const k of Object.keys(process.env)) if (/^PLANCIA_|_proxy$/i.test(k)) delete process.env[k];
  Object.assign(process.env, { PLANCIA_DATA: data, PLANCIA_HOME: home, PLANCIA_UI_PORT: String(UI), PLANCIA_PROXY_PORT: String(PROXY),
    USERPROFILE: home, HOME: home, APPDATA: path.join(home, 'Roaming'), LOCALAPPDATA: path.join(home, 'Local') });
  guardProcesses(); guardNetwork(); guardFiles();

  server = require('../server/index');
  await server.startServer();
  const token = (await request(UI, 'GET', '/')).text.match(/PLANCIA_TOKEN\s*=\s*['"]([0-9a-f]{20,})['"]/);
  assert.ok(token, 'token non trovato nella pagina');
  H = { 'x-plancia-token': token[1] };

  const failed = [];
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failed.push(name); console.error(`  NO  ${name}\n      ${String(e.stack || e).replace(/\n/g, '\n      ')}`); }
    try { await cleanState(); } catch (e) { console.error(`      ripristino dopo la prova: ${e.message}`); }
  }
  clearTimeout(watchdog);
  cleanup();
  console.log(failed.length ? `\n${failed.length} prove fallite su ${tests.length}.` : `\nTutte le ${tests.length} prove passate.`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('\nFALLITA: ' + (e.stack || e)); cleanup(); process.exit(1); });
