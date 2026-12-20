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
for (const m of ['runner', 'proxy']) assert.ok(!Object.keys(require.cache).some((f) => f.endsWith(`server${path.sep}${m}.js`)), `${m}.js must not be loaded at startup`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 600; i++) { if (f()) return; await sleep(5); } throw new Error('wait timed out: ' + what); };
let count = 0;

function world(opts = {}) {
  const w = { calls: [], locked: false, openPorts: new Set(), gens: [], concurrent: 0, maxConcurrent: 0, loadFails: {}, loadMs: 10, log: [] };
  const stopped = { status: 'stopped', presetId: null, pid: null, port: null, modelId: null, error: null };
  const presets = ['a', 'b', 'c'].map((id, i) => ({ id, name: id.toUpperCase(), modelId: `m-${id}`, port: 100 + i }));
  presets.push({ id: 'off', name: 'OFF', modelId: 'm-off', port: 110, disabled: 'Not ready.' }, { id: 'gone', name: 'GONE', modelId: 'm-gone', port: 111, missing: ['x.bin'] });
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
      assert.ok(['stopped', 'failed'].includes(w.state.status), 'two engines at once');
      w.serve(id); w.state.status = 'starting';
      const mine = w.state.pid;
      setTimeout(() => {
        if (w.state.pid !== mine || w.state.status !== 'starting') return;
        if (w.loadFails[id]) Object.assign(w.state, { status: 'failed', pid: null, error: w.loadFails[id] }); else w.state.status = 'ready';
      }, w.loadMs);
    },
    stop: () => {
      assert.notStrictEqual(w.state.status, 'external', 'never stop an external engine');
      assert.strictEqual(w.proxy.totals.active, 0, 'stopped with active requests');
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
    library: { get: () => ({ prompts: [{ id: 'p1', name: 'One', text: 'first' }, { id: 'p2', name: 'Two', text: 'second' }], skills: [{ id: 's1', name: 'S', text: 'short' }] }) },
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
  async 'own engine reservation allows benchmarks only on the correct preset'(){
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
  async 'numeric scoring after a model change'(){
    const task = require('../server/industry').prompts.find(p=>p.id==='lab-rc');
    const w=world({answer: async(o,w)=>({text:w.state.presetId==='a'?'{"tau_ms":1.034,"voltage_V":4.323}':'{"tau_ms":1.034,"voltage_V":0}'})});
    w.deps.library.get=()=>({prompts:[task],skills:[]});
    w.bench.start({presetIds:['a','b'],promptIds:[task.id],repeats:1});
    await w.bench.settled();
    const results=(await w.bench.routes['GET /api/bench']()).results;
    assert.deepStrictEqual(results.map(r=>r.score),[50,100]);
    assert(results.every(r=>r.category==='Electronics' && Number.isFinite(r.loadMs)));
    assert(w.gens.every(g=>g.messages[0].content===task.text && !g.messages[0].content.includes('4.323')));
  },
  async 'full matrix: order, skills, parameters, fields and saving'() {
    const w = world(); w.serve('b');
    const r = await w.bench.routes['POST /api/bench/start']({ presetIds: ['a', 'b', 'a'], promptIds: ['p1', 'p2'], skillIds: ['s1'], repeats: 2, maxTokens: 50, temperature: 0 });
    assert.strictEqual(r.total, 8); assert.strictEqual(w.bench.busy(), true);
    assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /already running/);
    await w.bench.settled();
    assert.deepStrictEqual(w.calls, ['stop b', 'start a'], 'the model already running goes first');
    assert.deepStrictEqual(w.gens.map((g) => g.on + g.messages[0].content[0]), ['bf', 'bs', 'bf', 'bs', 'af', 'as', 'af', 'as']);
    assert.strictEqual(w.maxConcurrent, 1);
    const g = w.gens[0];
    assert.deepStrictEqual([g.client, g.skillIds, g.maxTokens, g.temperature, g.messages], ['Plancia Benchmark', ['s1'], 50, 0, [{ role: 'user', content: 'first' }]]);
    const v = await w.bench.routes['GET /api/bench']();
    assert.deepStrictEqual([v.running, v.error, v.newestFirst, v.progress], [false, null, true, { done: 8, total: 8, label: 'Completed' }]);
    const top = v.results[0];
    assert.deepStrictEqual([top.runId, top.presetId, top.promptId, top.promptName, top.prompt, top.iteration, top.error, top.text, top.tokS, top.prefillTokS, top.model],
      [r.runId, 'a', 'p2', 'Two', 'second', 2, null, 'ok', 9.5, null, 'm-a']);
    assert.strictEqual(new Set(v.results.map((x) => x.id)).size, 8);
    assert.deepStrictEqual(benchmark.createBenchmark(w.deps).view().results, v.results, 'reread from disk');
    assert.ok(!fs.existsSync(w.file + '.tmp'));
  },
  async 'validation: nothing starts if the request is invalid'() {
    const w = world(); w.serve('a');
    const bad = [[{}, /at least one prompt/], [null, /at least one prompt/], [{ promptIds: 'p1' }, /list/], [{ promptIds: ['x'] }, /empty prompt/], [{ promptIds: ['p1'], skillIds: ['x'] }, /Unknown skill/],
      [{ promptIds: ['p1'], presetIds: ['x'] }, /Unknown preset/], [{ promptIds: ['p1'], presetIds: ['off'] }, /Not ready/], [{ promptIds: ['p1'], presetIds: ['gone'] }, /x\.bin/],
      [{ promptIds: ['p1'], repeats: 0 }, /Repeats.*integer/], [{ promptIds: ['p1'], repeats: 1.5 }, /Repeats.*integer/], [{ promptIds: ['p1'], maxTokens: '9' }, /Maximum tokens/], [{ promptIds: ['p1'], temperature: 3 }, /Temperature.*number/]];
    for (const [body, re] of bad) { assert.throws(() => w.bench.start(body), re); assert.strictEqual(w.bench.busy(), false); }
    w.proxy.totals.active = 1; assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /Requests are active/); w.proxy.totals.active = 0;
    w.locked = true; assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /gpu\.lock/); w.locked = false;
    w.state.status = 'starting'; assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /starting or stopping/);
    w.state.status = 'stopped'; assert.throws(() => w.bench.start({ promptIds: ['p1'] }), /No model/);
    const few = world({ limits: { jobs: 3 } }); few.serve('a');
    assert.throws(() => few.bench.start({ promptIds: ['p1', 'p2'], repeats: 2 }), /Too many runs/);
    assert.deepStrictEqual([w.calls, w.gens.length], [[], 0]);
  },
  async 'external engine: used, never stopped or replaced'() {
    const w = world(); w.serve('a', 'external');
    assert.throws(() => w.bench.start({ promptIds: ['p1'], presetIds: ['a', 'b'] }), /outside Plancia/);
    // Una sonda mancata fa sembrare spento il motore per un attimo: la coda aspetta.
    w.answer = async () => { w.state.status = 'stopped'; setTimeout(() => { w.state.status = 'external'; }, 15); return { text: 'ok' }; };
    w.bench.start({ promptIds: ['p1', 'p2'] }); await w.bench.settled();
    assert.deepStrictEqual([w.calls, w.bench.status().error, w.bench.view().results.length], [[], null, 2]);
    // Esterno non ancora visto da runner, su un'altra porta: il modello di Plancia resta acceso.
    const u = world(); u.serve('a'); u.openPorts.add(102);
    u.bench.start({ promptIds: ['p1'], presetIds: ['b'] }); await u.bench.settled();
    assert.deepStrictEqual([u.calls, u.state.status], [[], 'ready']); assert.match(u.bench.status().error, /port 102/);
  },
  async 'requests from other clients: waited for, never interrupted'() {
    const w = world({ times: { idle: 1000 } }); w.serve('a');
    w.answer = async () => { w.proxy.totals.active = 1; return { text: 'ok' }; };
    w.bench.start({ promptIds: ['p1'], presetIds: ['a', 'b'] });
    await until(() => /Waiting/.test(w.bench.status().progress.label), 'waiting label');
    await sleep(20); assert.deepStrictEqual(w.calls, []);
    w.answer = async () => ({ text: 'ok' }); w.proxy.totals.active = 0;
    await w.bench.settled(); assert.deepStrictEqual(w.calls, ['stop a', 'start b']);
    const s = world(); s.serve('a'); s.answer = async () => { s.proxy.totals.active = 1; return { text: 'ok' }; };
    s.bench.start({ promptIds: ['p1'], presetIds: ['a', 'b'] }); await s.bench.settled();
    assert.deepStrictEqual(s.calls, []); assert.match(s.bench.status().error, /without interrupting them/);
  },
  async 'gpu.lock appearing midway: the queue stops without touching the engine'() {
    const w = world(); w.serve('a');
    w.answer = async () => { w.locked = true; return { text: 'ok' }; };
    w.bench.start({ promptIds: ['p1', 'p2'], presetIds: ['a', 'b'] }); await w.bench.settled();
    assert.deepStrictEqual([w.calls, w.gens.length, w.state.status], [[], 1, 'ready']); assert.match(w.bench.status().error, /gpu\.lock/);
    const lock = path.join(tmp, 'gpu.lock');
    assert.strictEqual(benchmark.lockPresent(lock), false); fs.mkdirSync(lock); assert.strictEqual(benchmark.lockPresent(lock), true);
  },
  async 'cancellation during response, loading and waiting'() {
    const w = world(); w.serve('a');
    w.answer = (o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('AbortError'))));
    w.bench.start({ promptIds: ['p1', 'p2'] }); await until(() => w.gens.length, 'response');
    const r = await w.bench.routes['POST /api/bench/stop'](); assert.deepStrictEqual(r, { ok: true, running: true });
    await w.bench.settled();
    assert.deepStrictEqual([w.bench.busy(), w.bench.status().error, w.bench.status().progress.label, w.bench.view().results.length, w.calls], [false, null, 'Stopped', 0, []]);
    assert.strictEqual(w.bench.stop().running, false);
    const deaf = world(); deaf.serve('a'); deaf.answer = () => new Promise(() => {});
    deaf.bench.start({ promptIds: ['p1'] }); await until(() => deaf.gens.length, 'response'); deaf.bench.stop(); await deaf.bench.settled();
    assert.strictEqual(deaf.bench.busy(), false, 'generate ignoring the signal');
    const l = world(); l.loadMs = 5000;
    l.bench.start({ promptIds: ['p1'], presetIds: ['a'] }); await until(() => l.state.status === 'starting', 'loading'); l.bench.stop(); await l.bench.settled();
    assert.deepStrictEqual([l.calls, l.state.status, l.gens.length], [['start a', 'stop a'], 'stopped', 0]);
    const now = world(); now.bench.start({ promptIds: ['p1'], presetIds: ['a'] }); now.bench.stop(); await now.bench.settled();
    assert.deepStrictEqual(now.calls, [], 'cancelled before launch');
  },
  async 'errors: failed run, preset that cannot start, crashed engine, changed model'() {
    const w = world(); let n = 0;
    w.loadFails.a = 'Not enough VRAM';
    w.answer = async (o) => { if (++n === 1) { o.onDelta('half '); o.onDelta('response'); throw new Error('context exceeded'); } return { text: 'ok', tokS: NaN }; };
    w.bench.start({ promptIds: ['p1', 'p2'], presetIds: ['a', 'b'] }); await w.bench.settled();
    const v = w.bench.view();
    assert.deepStrictEqual(v.results.map((r) => [r.presetId, r.error && /VRAM|context/.exec(r.error)[0], r.text]), [['b', null, 'ok'], ['b', 'context', 'half response'], ['a', 'VRAM', '']]);
    assert.deepStrictEqual([v.results[0].tokS, v.progress.done, v.progress.total], [null, 4, 4]); assert.match(v.error, /A:.*VRAM/);
    const c = world(); c.serve('a');
    c.answer = async () => { Object.assign(c.state, { status: 'failed', pid: null, error: 'code 1' }); throw new Error('ECONNRESET'); };
    c.bench.start({ promptIds: ['p1', 'p2'], repeats: 3 }); await c.bench.settled();
    assert.deepStrictEqual([c.gens.length, c.bench.view().results.length, c.calls], [1, 2, []], 'no restart and no burst of errors');
    const x = world(); x.serve('a'); x.answer = async () => { x.serve('b'); return { text: 'ok' }; };
    x.bench.start({ promptIds: ['p1', 'p2'], presetIds: ['a'] }); await x.bench.settled();
    assert.match(x.bench.view().results[0].error, /invalid measurement/); assert.match(x.bench.status().error, /changed/); assert.strictEqual(x.gens.length, 1);
  },
  async 'history written before the translation: kept unchanged next to new results'() {
    const w = world(); w.serve('a');
    const old = { id: 'old-1', runId: 'r', promptId: 'lab-adc', promptName: 'ADC e riferimento', prompt: 'Un ADC ideale', category: 'Elettronica', score: 50, check: 'Da rivedere · codice', text: '{"passo_mV":1,"codice":0}' };
    fs.writeFileSync(w.file, JSON.stringify({ results: [old] }));
    w.bench.start({ promptIds: ['p1'] }); await w.bench.settled();
    const r = w.bench.view().results;
    assert.strictEqual(r.length, 2); assert.deepStrictEqual(r[1], old);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(w.file, 'utf8')).results[1], old);
  },
  async 'history: limits, trimmed texts, damaged file kept'() {
    const w = world({ limits: { results: 3, text: 10 } }); w.serve('a'); w.answer = async () => ({ text: 'x'.repeat(50) });
    w.bench.start({ promptIds: ['p1', 'p2'], repeats: 3 }); await w.bench.settled();
    const r = w.bench.view().results;
    assert.deepStrictEqual([r.length, r[0].iteration, r[0].text.length, r[0].truncated], [3, 3, 10, true]);
    const s = world({ limits: { bytes: 900 } }); s.serve('a'); s.answer = async () => ({ text: 'y'.repeat(300) });
    s.bench.start({ promptIds: ['p1'], repeats: 4 }); await s.bench.settled();
    assert.strictEqual(s.bench.view().results.length, 1);
    const b = world(); b.serve('a'); fs.writeFileSync(b.file, '{broken');
    assert.deepStrictEqual(b.bench.view().results, []);
    const aside = fs.readdirSync(tmp).find((f) => f.startsWith(path.basename(b.file) + '.damaged-'));
    assert.strictEqual(fs.readFileSync(path.join(tmp, aside), 'utf8'), '{broken');
    const d = world(); d.serve('a'); d.deps.file = path.join(tmp, 'missing', 'r.json');
    const db = benchmark.createBenchmark(d.deps); db.start({ promptIds: ['p1', 'p2'] }); await db.settled();
    assert.match(db.status().error, /not saved/); assert.strictEqual(db.view().results.length, 1, 'stays in memory');
  },
};

(async () => {
  try { for (const [name, fn] of Object.entries(tests)) { await fn(); console.log('  ok  ' + name); } }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log('benchmark: all tests passed');
})().catch((e) => { console.error(e); process.exitCode = 1; });
