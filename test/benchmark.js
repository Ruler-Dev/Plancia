'use strict';
// Prove della coda benchmark con runner, proxy, inferenza e libreria finti: nessun
// processo, nessuna porta, nessun modello. I dati stanno in una cartella temporanea.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-bench-'));
process.env.PLANCIA_DATA = path.join(tmp, 'data');
const benchmark = require('../server/benchmark');
for (const m of ['runner', 'proxy']) assert.ok(!Object.keys(require.cache).some((f) => f.endsWith(`server${path.sep}${m}.js`)), `${m}.js non va caricato all'avvio`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 600; i++) { if (f()) return; await sleep(5); } throw new Error('attesa scaduta: ' + what); };
let count = 0;

function world(opts = {}) {
  const w = { calls: [], locked: false, openPorts: new Set(), gens: [], concurrent: 0, maxConcurrent: 0, loadFails: {}, loadMs: 10, log: [] };
  const stopped = { status: 'stopped', presetId: null, pid: null, port: null, modelId: null, error: null };
  const presets = ['a', 'b', 'c'].map((id, i) => ({ id, name: id.toUpperCase(), modelId: `m-${id}`, port: 100 + i }));
  presets.push({ id: 'off', name: 'OFF', modelId: 'm-off', port: 110, disabled: 'Non pronto.' }, { id: 'gone', name: 'GONE', modelId: 'm-gone', port: 111, missing: ['x.bin'] });
  let pid = 1;
  w.state = Object.assign({}, stopped);
  w.serve = (id, status = 'ready') => { const p = presets.find((x) => x.id === id); Object.assign(w.state, { status, presetId: id, pid: status === 'ready' ? pid++ : null, port: p.port, modelId: p.modelId, error: null }); };
  w.proxy = { totals: { active: 0 } };
  w.runner = {
    state: w.state,
    presetView: (p) => Object.assign({ missing: [] }, p),
    start: async (id) => {
      w.calls.push('start ' + id);
      await sleep(2);
      assert.ok(['stopped', 'failed'].includes(w.state.status), 'due motori insieme');
      w.serve(id); w.state.status = 'starting';
      const mine = w.state.pid;
      setTimeout(() => {
        if (w.state.pid !== mine || w.state.status !== 'starting') return;
        if (w.loadFails[id]) Object.assign(w.state, { status: 'failed', pid: null, error: w.loadFails[id] }); else w.state.status = 'ready';
      }, w.loadMs);
    },
    stop: () => {
      assert.notStrictEqual(w.state.status, 'external', 'mai fermare un motore esterno');
      assert.strictEqual(w.proxy.totals.active, 0, 'arresto con richieste in corso');
      w.calls.push('stop ' + w.state.presetId);
      w.state.status = 'stopping';
      setTimeout(() => Object.assign(w.state, stopped), 8);
      return Promise.resolve(true);
    },
  };
  w.answer = opts.answer || (async () => ({ text: 'ok' }));
  w.file = path.join(tmp, `r${++count}.json`);
  w.deps = {
    runner: w.runner, proxy: w.proxy, loadPresets: () => presets, file: w.file,
    inference: { generate: async (o) => {
      w.gens.push(Object.assign({ on: w.state.presetId }, o));
      w.maxConcurrent = Math.max(w.maxConcurrent, ++w.concurrent);
      try { await sleep(2); return Object.assign({ text: '', reasoning: '', ms: 5, firstTokMs: 1, promptTokens: 3, outputTokens: 2, tokS: 9.5, prefillTokS: null, model: w.state.modelId }, await w.answer(o, w)); }
      finally { w.concurrent--; }
    } },
    library: { get: () => ({ prompts: [{ id: 'p1', name: 'Uno', text: 'primo' }, { id: 'p2', name: 'Due', text: 'secondo' }], skills: [{ id: 's1', name: 'S', text: 'breve' }] }) },
    activity: { add: (...a) => w.log.push(a) },
    gpuLocked: () => w.locked,
    portOpen: async (p) => w.openPorts.has(p),
    times: Object.assign({ poll: 3, idle: 60, stop: 200, externalBack: 40, abortGrace: 30 }, opts.times),
    limits: opts.limits,
  };
  w.bench = benchmark.createBenchmark(w.deps);
  return w;
}

const tests = {
  async 'la prenotazione del proprio motore permette i benchmark solo sul preset corretto'(){
    const w=world();w.serve('a');delete w.deps.gpuLocked;
    const bench=benchmark.createBenchmark(w.deps);
    const dir=path.join(tmp,'gpu.lock'),owner=path.join(dir,'owner.txt');
    const old=process.env.PLANCIA_INFERNIX_ROOT;
    process.env.PLANCIA_INFERNIX_ROOT=tmp;
    fs.mkdirSync(dir);
    try {
      fs.writeFileSync(owner,`Plancia ${process.pid} b 2026`);
      assert.throws(()=>bench.start({promptIds:['p1']}),/gpu.lock/);
      fs.writeFileSync(owner,`Plancia ${process.pid} a 2026`);
      bench.start({promptIds:['p1']});await bench.settled();
      assert.strictEqual(w.gens.length,1);
      w.serve('a','external');
      assert.throws(()=>bench.start({promptIds:['p1']}),/gpu.lock/);
    } finally {
      if(old===undefined)delete process.env.PLANCIA_INFERNIX_ROOT;else process.env.PLANCIA_INFERNIX_ROOT=old;
      fs.unlinkSync(owner);fs.rmdirSync(dir);
    }
  },
  async 'valutazione numerica dopo il cambio del modello'(){
    const task = require('../server/industry').prompts.find(p=>p.id==='lab-rc');
    const w=world({answer: async(o,w)=>({text:w.state.presetId==='a'?'{"tau_ms":1.034,"tensione_V":4.323}':'{"tau_ms":1.034,"tensione_V":0}'})});
    w.deps.library.get=()=>({prompts:[task],skills:[]});
    w.bench.start({presetIds:['a','b'],promptIds:[task.id],repeats:1});
    await w.bench.settled();
    const results=(await w.bench.routes['GET /api/bench']()).results;
    assert.deepStrictEqual(results.map(r=>r.score),[50,100]);
    assert(results.every(r=>r.category==='Elettronica' && Number.isFinite(r.loadMs)));
    assert(w.gens.every(g=>g.messages[0].content===task.text && !g.messages[0].content.includes('4.323')));
  },
  async 'matrice completa: ordine, skill, parametri, campi e salvataggio'() {
    const w = world(); w.serve('b');
    const r = await w.bench.routes['POST /api/bench/start']({ presetIds: ['a', 'b', 'a'], promptIds: ['p1', 'p2'], skillIds: ['s1'], repeats: 2, maxTokens: 50, temperature: 0 });
    assert.strictEqual(r.total, 8); assert.strictEqual(w.bench.busy(), true);
    assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /già in corso/);
    await w.bench.settled();
    assert.deepStrictEqual(w.calls, ['stop b', 'start a'], 'il modello già acceso va per primo');
    assert.deepStrictEqual(w.gens.map((g) => g.on + g.messages[0].content[0]), ['bp', 'bs', 'bp', 'bs', 'ap', 'as', 'ap', 'as']);
    assert.strictEqual(w.maxConcurrent, 1);
    const g = w.gens[0];
    assert.deepStrictEqual([g.client, g.skillIds, g.maxTokens, g.temperature, g.messages], ['Plancia Benchmark', ['s1'], 50, 0, [{ role: 'user', content: 'primo' }]]);
    const v = await w.bench.routes['GET /api/bench']();
    assert.deepStrictEqual([v.running, v.error, v.newestFirst, v.progress], [false, null, true, { done: 8, total: 8, label: 'Completato' }]);
    const top = v.results[0];
    assert.deepStrictEqual([top.runId, top.presetId, top.promptId, top.promptName, top.prompt, top.iteration, top.error, top.text, top.tokS, top.prefillTokS, top.model],
      [r.runId, 'a', 'p2', 'Due', 'secondo', 2, null, 'ok', 9.5, null, 'm-a']);
    assert.strictEqual(new Set(v.results.map((x) => x.id)).size, 8);
    assert.deepStrictEqual(benchmark.createBenchmark(w.deps).view().results, v.results, 'riletti dal disco');
    assert.ok(!fs.existsSync(w.file + '.tmp'));
  },
  async 'validazione: nulla parte se la richiesta non è valida'() {
    const w = world(); w.serve('a');
    const bad = [[{}, /almeno un prompt/], [null, /almeno un prompt/], [{ promptIds: 'p1' }, /elenco/], [{ promptIds: ['x'] }, /Prompt sconosciuto/], [{ promptIds: ['p1'], skillIds: ['x'] }, /Skill/],
      [{ promptIds: ['p1'], presetIds: ['x'] }, /Preset sconosciuto/], [{ promptIds: ['p1'], presetIds: ['off'] }, /Non pronto/], [{ promptIds: ['p1'], presetIds: ['gone'] }, /x\.bin/],
      [{ promptIds: ['p1'], repeats: 0 }, /Ripetizioni/], [{ promptIds: ['p1'], repeats: 1.5 }, /Ripetizioni/], [{ promptIds: ['p1'], maxTokens: '9' }, /Token/], [{ promptIds: ['p1'], temperature: 3 }, /Temperatura/]];
    for (const [body, re] of bad) { assert.throws(() => w.bench.start(body), re); assert.strictEqual(w.bench.busy(), false); }
    w.proxy.totals.active = 1; assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /richieste in corso/); w.proxy.totals.active = 0;
    w.locked = true; assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /gpu\.lock/); w.locked = false;
    w.state.status = 'starting'; assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /avviando/);
    w.state.status = 'stopped'; assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /Nessun modello/);
    const few = world({ limits: { jobs: 3 } }); few.serve('a');
    assert.throws(() => few.bench.start({ promptIds: ['p1', 'p2'], repeats: 2 }), /Troppe prove/);
    assert.deepStrictEqual([w.calls, w.gens.length], [[], 0]);
  },
  async 'motore esterno: si usa, non si ferma né si sostituisce'() {
    const w = world(); w.serve('a', 'external');
    assert.throws(() => w.bench.start({ promptIds: ['p1'], presetIds: ['a', 'b'] }), /fuori da Plancia/);
    // Una sonda mancata fa sembrare spento il motore per un attimo: la coda aspetta.
    w.answer = async () => { w.state.status = 'stopped'; setTimeout(() => { w.state.status = 'external'; }, 15); return { text: 'ok' }; };
    w.bench.start({ promptIds: ['p1', 'p2'] }); await w.bench.settled();
    assert.deepStrictEqual([w.calls, w.bench.status().error, w.bench.view().results.length], [[], null, 2]);
    // Esterno non ancora visto da runner, su un'altra porta: il modello di Plancia resta acceso.
    const u = world(); u.serve('a'); u.openPorts.add(102);
    u.bench.start({ promptIds: ['p1'], presetIds: ['b'] }); await u.bench.settled();
    assert.deepStrictEqual([u.calls, u.state.status], [[], 'ready']); assert.match(u.bench.status().error, /porta 102/);
  },
  async 'richieste di altri client: si attendono, mai interrotte'() {
    const w = world({ times: { idle: 1000 } }); w.serve('a');
    w.answer = async () => { w.proxy.totals.active = 1; return { text: 'ok' }; };
    w.bench.start({ promptIds: ['p1'], presetIds: ['a', 'b'] });
    await until(() => /attesa/.test(w.bench.status().progress.label), 'etichetta di attesa');
    await sleep(20); assert.deepStrictEqual(w.calls, []);
    w.answer = async () => ({ text: 'ok' }); w.proxy.totals.active = 0;
    await w.bench.settled(); assert.deepStrictEqual(w.calls, ['stop a', 'start b']);
    const s = world(); s.serve('a'); s.answer = async () => { s.proxy.totals.active = 1; return { text: 'ok' }; };
    s.bench.start({ promptIds: ['p1'], presetIds: ['a', 'b'] }); await s.bench.settled();
    assert.deepStrictEqual(s.calls, []); assert.match(s.bench.status().error, /senza interromperle/);
  },
  async 'gpu.lock comparso a metà: la coda si ferma senza toccare il motore'() {
    const w = world(); w.serve('a');
    w.answer = async () => { w.locked = true; return { text: 'ok' }; };
    w.bench.start({ promptIds: ['p1', 'p2'], presetIds: ['a', 'b'] }); await w.bench.settled();
    assert.deepStrictEqual([w.calls, w.gens.length, w.state.status], [[], 1, 'ready']); assert.match(w.bench.status().error, /gpu\.lock/);
    const lock = path.join(tmp, 'gpu.lock');
    assert.strictEqual(benchmark.lockPresent(lock), false); fs.mkdirSync(lock); assert.strictEqual(benchmark.lockPresent(lock), true);
  },
  async 'annullamento durante risposta, caricamento e attesa'() {
    const w = world(); w.serve('a');
    w.answer = (o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('AbortError'))));
    w.bench.start({ promptIds: ['p1', 'p2'] }); await until(() => w.gens.length, 'risposta');
    const r = await w.bench.routes['POST /api/bench/stop'](); assert.deepStrictEqual(r, { ok: true, running: true });
    await w.bench.settled();
    assert.deepStrictEqual([w.bench.busy(), w.bench.status().error, w.bench.status().progress.label, w.bench.view().results.length, w.calls], [false, null, 'Interrotto', 0, []]);
    assert.strictEqual(w.bench.stop().running, false);
    const deaf = world(); deaf.serve('a'); deaf.answer = () => new Promise(() => {});
    deaf.bench.start({ promptIds: ['p1'] }); await until(() => deaf.gens.length, 'risposta'); deaf.bench.stop(); await deaf.bench.settled();
    assert.strictEqual(deaf.bench.busy(), false, 'generate che ignora il segnale');
    const l = world(); l.loadMs = 5000;
    l.bench.start({ promptIds: ['p1'], presetIds: ['a'] }); await until(() => l.state.status === 'starting', 'caricamento'); l.bench.stop(); await l.bench.settled();
    assert.deepStrictEqual([l.calls, l.state.status, l.gens.length], [['start a', 'stop a'], 'stopped', 0]);
    const now = world(); now.bench.start({ promptIds: ['p1'], presetIds: ['a'] }); now.bench.stop(); await now.bench.settled();
    assert.deepStrictEqual(now.calls, [], 'annullato prima di lanciare');
  },
  async 'errori: prova fallita, preset non avviabile, motore caduto, modello cambiato'() {
    const w = world(); let n = 0;
    w.loadFails.a = 'VRAM insufficiente';
    w.answer = async (o) => { if (++n === 1) { o.onDelta('mezza '); o.onDelta('risposta'); throw new Error('contesto superato'); } return { text: 'ok', tokS: NaN }; };
    w.bench.start({ promptIds: ['p1', 'p2'], presetIds: ['a', 'b'] }); await w.bench.settled();
    const v = w.bench.view();
    assert.deepStrictEqual(v.results.map((r) => [r.presetId, r.error && /VRAM|contesto/.exec(r.error)[0], r.text]), [['b', null, 'ok'], ['b', 'contesto', 'mezza risposta'], ['a', 'VRAM', '']]);
    assert.deepStrictEqual([v.results[0].tokS, v.progress.done, v.progress.total], [null, 4, 4]); assert.match(v.error, /A:.*VRAM/);
    const c = world(); c.serve('a');
    c.answer = async () => { Object.assign(c.state, { status: 'failed', pid: null, error: 'codice 1' }); throw new Error('ECONNRESET'); };
    c.bench.start({ promptIds: ['p1', 'p2'], repeats: 3 }); await c.bench.settled();
    assert.deepStrictEqual([c.gens.length, c.bench.view().results.length, c.calls], [1, 2, []], 'nessun riavvio né errori a raffica');
    const x = world(); x.serve('a'); x.answer = async () => { x.serve('b'); return { text: 'ok' }; };
    x.bench.start({ promptIds: ['p1', 'p2'], presetIds: ['a'] }); await x.bench.settled();
    assert.match(x.bench.view().results[0].error, /misura non valida/); assert.match(x.bench.status().error, /cambiato/); assert.strictEqual(x.gens.length, 1);
  },
  async 'storico: limiti, testi tagliati, file rovinato conservato'() {
    const w = world({ limits: { results: 3, text: 10 } }); w.serve('a'); w.answer = async () => ({ text: 'x'.repeat(50) });
    w.bench.start({ promptIds: ['p1', 'p2'], repeats: 3 }); await w.bench.settled();
    const r = w.bench.view().results;
    assert.deepStrictEqual([r.length, r[0].iteration, r[0].text.length, r[0].truncated], [3, 3, 10, true]);
    const s = world({ limits: { bytes: 900 } }); s.serve('a'); s.answer = async () => ({ text: 'y'.repeat(300) });
    s.bench.start({ promptIds: ['p1'], repeats: 4 }); await s.bench.settled();
    assert.strictEqual(s.bench.view().results.length, 1);
    const b = world(); b.serve('a'); fs.writeFileSync(b.file, '{rotto');
    assert.deepStrictEqual(b.bench.view().results, []);
    const aside = fs.readdirSync(tmp).find((f) => f.startsWith(path.basename(b.file) + '.rovinato-'));
    assert.strictEqual(fs.readFileSync(path.join(tmp, aside), 'utf8'), '{rotto');
    const d = world(); d.serve('a'); d.deps.file = path.join(tmp, 'manca', 'r.json');
    const db = benchmark.createBenchmark(d.deps); db.start({ promptIds: ['p1', 'p2'] }); await db.settled();
    assert.match(db.status().error, /non salvati/); assert.strictEqual(db.view().results.length, 1, 'resta in memoria');
  },
};

(async () => {
  try { for (const [name, fn] of Object.entries(tests)) { await fn(); console.log('  ok  ' + name); } }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log('benchmark: tutte le prove superate');
})().catch((e) => { console.error(e); process.exitCode = 1; });
