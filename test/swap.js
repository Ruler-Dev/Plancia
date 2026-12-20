'use strict';
// Prove del cambio automatico del modello: motori finti su loopback, runner simulato, dati
// temporanei. Nessun modello, nessuna GPU, nessun processo. Uso: node test/swap.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-swap-'));
process.env.PLANCIA_DATA = tmp;
process.env.PLANCIA_INFERNIX_ROOT = tmp;
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

const cfg = require('../server/config');
const runner = require('../server/runner');
const swapModule = require('../server/swap');
const ok = (name) => console.log('  ok  ' + name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, what) { for (let i = 0; i < 400; i++) { if (test()) return; await sleep(5); } throw new Error('mai successo: ' + what); }

// Motore finto: registra il modello acceso e i corpi ricevuti, tiene aperte le risposte a comando.
const engine = { bodies: [], open: 0, cut: 0, hold: null };
const server = http.createServer((q, s) => {
  const parts = [];
  q.on('data', (c) => parts.push(c));
  q.on('end', async () => {
    engine.bodies.push({ on: state.modelId, raw: Buffer.concat(parts) });
    engine.open++;
    let done = false;
    s.on('close', () => { engine.open--; if (!done) engine.cut++; });
    if (engine.hold) await engine.hold;
    done = true;
    s.writeHead(200, { 'content-type': 'application/json' });
    s.end(JSON.stringify({ da: state.modelId, ...(cfg.settings.handoff?{choices:[{message:{content:'visible answer',reasoning_content:'never copy'}}]}:{}) }));
  });
});

let state, log, loadMs, failWith, portInUse, locked, guardOn, presets, notes;
function reset() {
  for (const k of Object.keys(state || {})) delete state[k];
  state = Object.assign(state || {}, { status: 'stopped', presetId: null, port: null, modelId: null, error: null });
  log = []; loadMs = 30; failWith = null; portInUse = () => false; locked = false; guardOn = false; notes = [];
  presets = [
    { id: 'a-corto', modelId: 'A', ctx: 1000 }, { id: 'a-lungo', modelId: 'A', ctx: 9000 }, { id: 'b', modelId: 'B' }, { id: 'c', modelId: 'C' },
    { id: 'off', modelId: 'SPENTO', disabled: 'motivo' }, { id: 'senza', modelId: 'MANCA', missing: ['C:\\segreto\\x.gguf'] },
  ].map((p) => ({ name: p.id, loadTimeoutSec: 5, port: server.address().port, ...p }));
  engine.bodies.length = 0; engine.hold = null; engine.cut = 0;
  cfg.settings.autoSwap = true; cfg.settings.rewriteModel = true;
}
const up = (id, status = 'ready') => { const p = presets.find((x) => x.id === id); Object.assign(state, { status, presetId: id, modelId: p.modelId, port: p.port, error: null }); };
const down = () => Object.assign(state, { status: 'stopped', presetId: null, modelId: null, port: null, error: null });
const fake = {
  get state() { return state; },
  activePreset: () => presets.find(p => p.id === state.presetId),
  presetView: (p) => ({ ...p, missing: p.missing || [] }),
  active: () => (['ready', 'external'].includes(state.status) ? { port: state.port, modelId: state.modelId, presetId: state.presetId } : null),
  async start(id) {
    assert.ok(['stopped', 'failed'].includes(state.status), 'start con un motore acceso');
    log.push('start ' + id);
    await sleep(2);
    if (failWith === 'throw') throw new Error('Missing files:\nC:\\segreto\\x.gguf');
    up(id, 'starting');
    setTimeout(() => { if (state.status === 'starting') { if (failWith) Object.assign(state, { status: 'failed', error: failWith }); else state.status = 'ready'; } }, loadMs);
  },
  async stop() {
    assert.notStrictEqual(state.status, 'external', 'un motore esterno non si ferma mai');
    assert.strictEqual(engine.open, 0, 'stop con risposte in corso');
    log.push('stop ' + state.presetId);
    state.status = 'stopping';
    setTimeout(down, 15);
  },
};
const make = (o = {}) => {
  const s = swapModule.createSwap({
    runner: fake, loadPresets: () => presets, gpuLocked: () => locked, portOpen: async (p) => portInUse(p),
    activity: { add: (k, l, t) => notes.push(t) }, ...o, times: { poll: 5, stop: 300, port: 100, failCooldown: 150, loadMargin: 100, ...o.times },
  });
  s.setGuard(() => guardOn);
  return s;
};

// Il proxy usa l'istanza del modulo: ne sostituisco i metodi prima di caricarlo.
let current;
for (const k of ['acquire', 'models', 'setInflight']) swapModule[k] = (...a) => (k === 'setInflight' ? (swapModule.inflight = a[0]) : current[k](...a));
runner.active = fake.active;
runner.activePreset = fake.activePreset;
Object.defineProperty(runner, 'state', {get: () => state});
const proxy = require('../server/proxy');
const use = (o) => { current = make(o); current.setInflight(swapModule.inflight); return current; };

let port;
function call(model, o = {}) {
  let q;
  const raw = o.raw ?? JSON.stringify({ model, messages: [{ role: 'user', content: 'ciao' }] });
  const p = new Promise((resolve) => {
    q = http.request({ host: '127.0.0.1', port, agent: false, method: o.method || 'POST', path: o.path || '/v1/chat/completions', headers: { 'content-type': 'application/json', 'user-agent': o.ua || 'opencode/1', ...o.headers } }, (r) => {
      let s = '';
      r.on('data', (c) => { s += c; });
      r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, body: JSON.parse(s) }));
    });
    q.on('error', () => resolve({ status: 0 }));
    q.end(o.method === 'GET' ? undefined : raw);
  });
  p.abort = () => q.destroy();
  return p;
}
const hold = () => { let free; engine.hold = new Promise((r) => { free = r; }); return () => { engine.hold = null; free(); }; };
const type = (r) => [r.status, r.body.error.type];

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  reset(); use();
  const listener = await proxy.listen(0);
  port = listener.address().port;

  const flash = require('../server/defaults.json').presets.find(p => p.id === 'li-flash');
  assert.equal(flash.args.filter(a => a === '--mtp').length, 1);
  assert(!flash.args.includes('--fixed-placement'));
  presets.push({ ...flash, port: server.address().port });
  up(flash.id);
  for (const autoSwap of [true, false]) {
    cfg.settings.autoSwap = autoSwap;
    cfg.settings.rewriteModel = false;
    for (const [extra, expected] of [[{}, 0], [{ temperature: 0.6 }, 0.6], [{ plancia_mtp: false }, undefined], [{ presence_penalty: 1 }, undefined]]) {
      const raw = JSON.stringify({ model: flash.modelId, messages: [{ role: 'user', content: 'hello' }], ...extra });
      assert.equal((await call(flash.modelId, {raw})).status, 200);
      assert.equal(JSON.parse(engine.bodies.at(-1).raw).temperature, expected);
    }
  }
  reset(); use();
  // A manual override stays active until unloaded and cannot change the next automatic start.
  cfg.settings.autoPresets = { A: 'a-corto' };
  up('a-lungo');
  assert.equal((await call('A')).status, 200);
  assert.equal(state.presetId, 'a-lungo');
  down();
  assert.equal((await call('A')).status, 200);
  assert.equal(state.presetId, 'a-corto');
  down();
  presets[0].missing = ['adapter'];
  assert.deepStrictEqual(type(await call('A')), [503, 'model_unavailable']);
  assert(!((await call(null, {method:'GET',path:'/v1/models'})).body.data.some(m=>m.id==='A')));
  presets.shift();
  assert.deepStrictEqual(type(await call('A')), [503, 'model_unavailable']);
  delete cfg.settings.autoPresets;
  ok('pinned model, manual override and no fallback when missing');
  reset(); use();
  // --- legacy
  cfg.settings.autoSwap = false;
  assert.deepStrictEqual(type(await call('B')), [503, 'no_model']);
  up('a-lungo');
  assert.strictEqual((await call('B')).body.da, 'A');
  assert.strictEqual(JSON.parse(engine.bodies[0].raw).model, 'A');
  for (const v of [undefined, 'true', 1]) { cfg.settings.autoSwap = v; assert.strictEqual((await call('B')).body.da, 'A'); }
  assert.deepStrictEqual(log, []);
  ok('autoSwap diverso da true: proxy di sempre, con riscrittura del modello');

  // --- elenco
  reset(); use();
  let r = await call(null, { method: 'GET', path: '/v1/models' });
  assert.deepStrictEqual([r.status, r.body.data.map((m) => m.id)], [200, ['A', 'B', 'C']]);
  assert.deepStrictEqual(log, []);
  ok('GET /v1/models da spento: tutti i modelli avviabili, una volta ciascuno');

  // --- cambio e corpo intatto
  const raw = '{ "messages":[{"role":"user","content":"perché 😀 \\u00e8  "}],\n "n":12345678901234567890, "model":"A" }';
  r = await call(null, { raw });
  assert.deepStrictEqual([r.status, r.body.da, log], [200, 'A', ['start a-lungo']]);
  assert.ok(engine.bodies[0].raw.equals(Buffer.from(raw)), 'corpo alterato');
  assert.strictEqual((await call('B')).body.da, 'B');
  assert.deepStrictEqual(log, ['start a-lungo', 'stop a-lungo', 'start b']);
  await call('B');
  assert.strictEqual(log.length, 3);
  assert.ok(!notes.join().includes('ciao'));
  ok('avvio da spento, cambio, contesto inoltrato byte per byte, nessun testo nel registro');

  reset(); use(); up('a-lungo');
  cfg.settings.handoff=true;
  const shared={headers:{'x-plancia-session':'shared-test-session-123456789'}};
  assert.strictEqual((await call('A',shared)).status,200);
  assert.strictEqual((await call('B',shared)).status,200);
  const handed=JSON.parse(engine.bodies.at(-1).raw).messages[0].content;
  assert.match(handed,/assistant — visible answer/);assert.doesNotMatch(handed,/never copy/);
  assert.strictEqual((await call('A')).status,200);
  assert.strictEqual(JSON.parse(engine.bodies.at(-1).raw).messages[0].content,'ciao');
  cfg.settings.handoff=false;
  ok('passaggio al nuovo modello solo per la stessa sessione, senza ragionamento');
  reset(); use(); up('a-corto');
  await call('A'); await call('B'); await call('A');
  assert.deepStrictEqual(log, ['stop a-corto', 'start b', 'stop b', 'start a-corto']);
  ok('più preset per lo stesso modello: torna l\'ultimo usato, altrimenti il contesto più ampio');

  // --- aggregazione e FIFO
  reset(); use(); up('a-lungo');
  let free = hold();
  const first = call('A');
  await until(() => engine.open === 1, 'prima richiesta');
  const order = [];
  const track = (m, n) => call(m).then((x) => { order.push(n); assert.strictEqual(x.body.da, m); });
  const all = [track('B', 'B1')]; await until(() => current.status().waiting === 1, 'B1');
  all.push(track('C', 'C1')); await until(() => current.status().waiting === 2, 'C1');
  all.push(track('B', 'B2')); await until(() => current.status().waiting === 3, 'B2');
  all.push(track('A', 'A2')); await until(() => current.status().waiting === 4, 'A2');
  assert.deepStrictEqual([log, current.busy(), proxy.totals.active], [[], false, 1], 'in coda non conta come attiva');
  free();
  await Promise.all([first, ...all]);
  assert.deepStrictEqual(log, ['stop a-lungo', 'start b', 'stop b', 'start c', 'stop c', 'start a-lungo']);
  assert.deepStrictEqual([order.slice(0, 2).sort(), order.slice(2), engine.cut], [['B1', 'B2'], ['C1', 'A2'], 0]);
  ok('FIFO per gruppi, stesso modello aggregato, risposte in corso mai troncate');

  reset(); use(); loadMs = 60;
  const many = [call('B'), call('B')];
  await until(() => state.status === 'starting', 'caricamento');
  assert.strictEqual(current.busy(), true);
  many.push(call('B'));
  free = hold();
  await until(() => engine.open === 3, 'tre richieste insieme');
  assert.strictEqual(current.busy(), false);
  free(); await Promise.all(many);
  assert.deepStrictEqual(log, ['start b']);
  ok('richieste concorrenti, anche arrivate durante il caricamento: un solo avvio; busy() corretto');

  reset(); use();
  presets.find(p => p.id === 'b').engine = 'qwengine';
  locked = true;
  const queued = Array.from({length: 10}, () => call('B'));
  await until(() => current.status().waiting === 10, 'Qwengine clients queued');
  assert.deepStrictEqual(log, []);
  locked = false;
  const served = await Promise.all(queued);
  assert.ok(served.every(r => r.body.da === 'B'));
  assert.deepStrictEqual(log, ['start b']);
  reset(); use({times: {wait: 80}});
  presets.find(p => p.id === 'b').engine = 'qwengine';
  locked = true;
  assert.deepStrictEqual(type(await call('B')), [504, 'queue_timeout']);
  locked = false;
  await sleep(20);
  assert.deepStrictEqual(log, []);
  ok('Qwengine waits for the GPU, starts once and expires abandoned requests');

  reset();
  locked = true;
  use({recoverOrphan: () => {locked=false;return true;}});
  presets.find(p=>p.id==='b').engine='basalt';
  assert.equal((await call('B')).status,200);
  assert.deepStrictEqual(log,['start b']);
  assert.equal(current.status().waiting,0);
  ok('Basalt resumes after a stale reservation without a client retry');

  reset(); use();
  presets.find(p => p.id === 'b').engine = 'basalt';
  up('b', 'starting');
  locked = true;
  guardOn = true;
  const joining = call('B');
  await until(() => current.status().waiting === 1, 'Basalt client queued during manual start');
  guardOn = false;
  locked = false;
  up('b');
  assert.equal((await joining).body.da, 'B');
  assert.deepStrictEqual(log, []);
  ok('Basalt requests arriving during startup join the existing load');

  // --- interni di Plancia
  reset(); use();
  for (const ua of ['Plancia Chat', 'Plancia Benchmark', 'Plancia Wiki']) assert.deepStrictEqual(type(await call('B', { ua })), [503, 'no_model']);
  up('a-lungo');
  assert.strictEqual((await call('B', { ua: 'Plancia Chat' })).body.da, 'A');
  assert.deepStrictEqual(log, []);
  ok('Chat, Benchmark e Wiki non fanno mai partire un cambio');

  // --- divieti, senza toccare il motore
  reset(); use(); up('a-lungo');
  assert.deepStrictEqual(type(await call('X')), [404, 'model_not_found']);
  assert.deepStrictEqual(type(await call('SPENTO')), [503, 'model_unavailable']);
  r = await call('MANCA');
  assert.deepStrictEqual(type(r), [503, 'model_unavailable']);
  assert.ok(!JSON.stringify(r.body).includes('segreto'));
  assert.strictEqual(r.headers['x-should-retry'], 'false');
  guardOn = true;
  r = await call('B');
  assert.deepStrictEqual([...type(r), r.headers['retry-after']], [503, 'busy', '30']);
  assert.strictEqual((await call('A')).status, 200);
  guardOn = false; locked = true;
  assert.deepStrictEqual(type(await call('B')), [503, 'gpu_locked']);
  locked = false;
  assert.deepStrictEqual(type(await call('B', { headers: { origin: 'https://sito.example' } })), [403, 'forbidden_origin']);
  assert.deepStrictEqual(type(await call(null, { raw: '{no' })), [400, 'invalid_json']);
  assert.deepStrictEqual(type(await call('B', { headers: { 'content-encoding': 'gzip' } })), [415, 'unsupported_encoding']);
  assert.strictEqual((await call(null, { raw: '{"messages":[]}' })).body.da, 'A');
  presets.push({ id: 'altra', modelId: 'D', port: 1 }); portInUse = (p) => p === 1;
  assert.deepStrictEqual(type(await call('B')), [409, 'external_engine']);
  assert.deepStrictEqual([log, state.status], [[], 'ready']);
  state.status = 'external';
  assert.deepStrictEqual(type(await call('B')), [409, 'external_engine']);
  assert.strictEqual((await call('A')).status, 200);
  assert.deepStrictEqual(log, []);
  ok('modello ignoto, guardia, gpu.lock, pagina web, corpo non valido, motore esterno: errore chiaro e nessun cambio');

  // --- gpu.lock vero, in una cartella temporanea
  const lockDir = path.join(tmp, 'gpu.lock'), owner = path.join(lockDir, 'owner.txt');
  const gpu = require('../server/gpu');
  const recover = (check = () => true) => gpu.recoverOrphan([{id:'nano',engine:'basalt'}], check);
  const old = 'Plancia 2147483647 nano 2026-12-20T19:55:54.616Z';
  fs.mkdirSync(lockDir);
  for (const value of ['foreign',old.replace('nano','unknown'),old.replace('2147483647',process.pid),old+' engine='+process.pid]) {
    fs.writeFileSync(owner,value);
    assert.equal(recover(),false);
    assert.equal(fs.readFileSync(owner,'utf8'),value);
  }
  fs.writeFileSync(owner,old);
  assert.equal(recover(()=>false),false);
  assert.equal(recover(()=>{throw Error('probe failed');}),false);
  assert.equal(recover(()=>{fs.writeFileSync(owner,'another owner');return true;}),false);
  assert.equal(fs.readFileSync(owner,'utf8'),'another owner');
  for(const value of [old,old+' engine=2147483646']) {
    fs.writeFileSync(owner,value);
    assert.equal(recover(),true);
    assert(!fs.existsSync(lockDir));
    fs.mkdirSync(lockDir);
  }
  fs.rmdirSync(lockDir);
  ok('GPU recovery checks app and engine PIDs, ownership, idle probe and legacy records');
  reset();
  current = swapModule.createSwap({ runner: fake, loadPresets: () => presets, portOpen: async () => false, activity: { add() {} }, times: { poll: 5 } });
  current.setInflight(swapModule.inflight);
  up('a-lungo');
  fs.mkdirSync(lockDir);
  assert.deepStrictEqual(type(await call('B')), [503, 'gpu_locked']);
  fs.writeFileSync(owner, `Plancia ${process.pid} conversione 2026`);
  assert.deepStrictEqual(type(await call('B')), [503, 'gpu_locked']);
  assert.deepStrictEqual(log, []);
  fs.writeFileSync(owner, `Plancia ${process.pid} a-lungo 2026`);
  up('a-lungo', 'starting');
  const warming = call('A');
  await until(() => current.status().waiting === 1, 'own GPU during startup');
  up('a-lungo');
  assert.equal((await warming).body.da, 'A');
  const own = call('B');
  await until(() => state.status === 'stopping', 'arresto'); fs.rmSync(lockDir, { recursive: true });
  assert.strictEqual((await own).body.da, 'B');
  ok('gpu.lock: quello del motore di Plancia acceso non blocca il cambio, ogni altro sì');

  // --- la guardia scatta in attesa, o fra arresto e avvio
  reset(); use(); up('a-lungo');
  free = hold();
  const a1 = call('A'); await until(() => engine.open === 1, 'a1');
  const b1 = call('B'); await until(() => current.status().waiting === 1, 'b1');
  guardOn = true;
  assert.deepStrictEqual(type(await b1), [503, 'busy']);
  free(); await a1;
  assert.deepStrictEqual(log, []);
  guardOn = false;
  const b2 = call('B'); await until(() => state.status === 'stopping', 'arresto'); guardOn = true;
  assert.deepStrictEqual(type(await b2), [503, 'busy']);
  assert.deepStrictEqual([log, current.busy()], [['stop a-lungo'], false]);
  ok('guardia ricontrollata prima di fermare e prima di avviare');

  // --- annullamenti
  reset(); use(); up('a-lungo');
  free = hold();
  const a2 = call('A'); await until(() => engine.open === 1, 'a2');
  const gone = call('B'); await until(() => current.status().waiting === 1, 'gone');
  gone.abort(); await until(() => current.status().queue.length === 0, 'coda vuota');
  free(); await a2; await sleep(30);
  assert.deepStrictEqual(log, []);
  loadMs = 60;
  const late = call('B'); await until(() => state.status === 'starting', 'caricamento'); late.abort();
  await until(() => state.status === 'ready' && !current.busy(), 'caricamento concluso');
  const n = engine.bodies.length;
  assert.strictEqual((await call('B')).status, 200);
  assert.deepStrictEqual([log, engine.bodies.length], [['stop a-lungo', 'start b'], n + 1]);
  ok('abort: in coda non cambia nulla; a caricamento iniziato si conclude e serve al nuovo tentativo');

  // --- limiti e tempi
  reset(); use({ limits: { waiting: 1 }, times: { wait: 80 } }); up('a-lungo');
  free = hold();
  const a3 = call('A'); await until(() => engine.open === 1, 'a3');
  const slow = call('B'); await until(() => current.status().waiting === 1, 'slow');
  r = await call('C');
  assert.deepStrictEqual([...type(r), r.headers['retry-after']], [429, 'queue_full', '30']);
  assert.deepStrictEqual(type(await slow), [504, 'queue_timeout']);
  free(); assert.strictEqual((await a3).status, 200);
  assert.deepStrictEqual([log, engine.cut], [[], 0]);
  ok('coda piena e attesa scaduta');

  // --- caricamenti falliti
  for (const transient of [true,false]) {
    reset(); use({times:{vramRetry:40}});
    presets.find(p=>p.id==='b').engine='basalt';
    failWith='Insufficient VRAM for the expert cache.';
    const clients=[call('B'),call('B')];
    await until(()=>notes.some(t=>t.includes('before retrying')), 'VRAM retry');
    if(transient) failWith=null;
    const replies=await Promise.all(clients);
    assert(replies.every(x=>x.status===(transient?200:503)));
    assert.deepStrictEqual(log,['start b','start b']);
  }
  reset(); use(); failWith = 'Insufficient VRAM for the expert cache. private details';
  const oom = await call('B');
  assert.deepStrictEqual(type(oom), [503, 'load_failed']);
  assert.match(oom.body.error.message, /VRAM/);
  assert(!oom.body.error.message.includes('private details'));
  reset(); use(); failWith = 'The server exited with code 1.';
  const pair = await Promise.all([call('B'), call('B')]);
  for (const x of pair) assert.deepStrictEqual(type(x), [503, 'load_failed']);
  assert.deepStrictEqual(type(await call('B')), [503, 'load_failed']);
  assert.deepStrictEqual(log, ['start b'], 'i tentativi ravvicinati non ricaricano');
  failWith = null;
  assert.strictEqual((await call('C')).status, 200);
  await sleep(160);
  assert.strictEqual((await call('B')).status, 200);
  reset(); use(); failWith = 'throw';
  r = await call('B');
  assert.deepStrictEqual(type(r), [503, 'load_failed']);
  assert.ok(!JSON.stringify(r.body).includes('segreto') && notes.join().includes('segreto'));
  reset(); use(); loadMs = 1e6;
  const halted = call('B'); await until(() => state.status === 'starting', 'caricamento'); await fake.stop();
  assert.deepStrictEqual(type(await halted), [503, 'load_stopped']);
  reset(); use(); loadMs = 1e6; presets.find((p) => p.id === 'b').loadTimeoutSec = 0.05;
  assert.deepStrictEqual(type(await call('B')), [504, 'load_timeout']);
  assert.strictEqual(current.busy(), false);
  ok('caricamento fallito, interrotto o scaduto: tutti avvisati, coda libera, percorsi solo nel registro locale');

  assert.strictEqual(proxy.totals.active, 0);
  console.log('\nTutte le prove del cambio automatico passate.');
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
