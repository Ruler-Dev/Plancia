'use strict';
// Prova isolata di motori e modelli: cartelle finte, rete finta, processi finti.
// Non scarica, non converte, non compila e non tocca i dati di Plancia.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-engines-'));
process.env.PLANCIA_DATA = path.join(TMP, 'data');
process.env.PLANCIA_AI_ROOT = path.join(TMP, 'ai');
const AI = process.env.PLANCIA_AI_ROOT;
fs.mkdirSync(AI, { recursive: true });
const cfg = require('../server/config');
const tools = require('../server/engine-tools');
const { create, RECIPES, ENGINES } = require('../server/engines');

const put = (f, data = 'x') => { const p = path.join(AI, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p; };
const SHA = 'a'.repeat(40), SHA2 = 'b'.repeat(40);
const no = (p, re, status) => assert.rejects(async () => p(), (e) => { assert.match(e.message, re); if (status) assert.equal(e.status, status); return true; });

function ggufFile(kv) {
  const parts = [Buffer.from('GGUF'), Buffer.alloc(20)], s = (t) => { const b = Buffer.from(t), n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(b.length)); return Buffer.concat([n, b]); };
  parts[1].writeUInt32LE(3, 0); parts[1].writeBigUInt64LE(BigInt(Object.keys(kv).length), 12);
  for (const [k, v] of Object.entries(kv)) { const t = Buffer.alloc(4); t.writeUInt32LE(typeof v === 'string' ? 8 : 4); const n = Buffer.alloc(4); if (typeof v === 'number') n.writeUInt32LE(v); parts.push(s(k), t, typeof v === 'string' ? s(v) : n); }
  return Buffer.concat(parts);
}

// ------------------------------------------------------------ installazione finta
put('engines/basalt-0.9.0/basalt-v0.9.0-windows-x64/bin/basalt.exe');
put('engines/basalt-0.9.0/basalt-v0.9.0-windows-x64/.venv/Scripts/python.exe');
for (const f of ['.venv/Scripts/python.exe', 'tools/iq_pack.py', 'third_party/llama.cpp/gguf-py/x', 'setup.py']) put('strata-0.1.41/src/' + f);
for (const f of ['convert-venv/Scripts/python.exe', 'src/tools/convert/__main__.py', 'mistral5/tools/convert/mistral5_gguf.py', 'bin/infernix-serve.exe']) put('infernix/' + f);
put('qwengine/build/apps/qwengine-serve.exe');
const pin = (size) => ({ size, sha256: 'c'.repeat(64) });
put('qwengine/runtime-manifest.json', JSON.stringify({
  model: { repo_id: ENGINES.qwengine.sources[0], revision: SHA, files: { 'config.json': pin(10), 'model.safetensors': pin(3e8), 'tokenizer-compat/tokenizer.json': pin(20) } },
  dflash2: { repo_id: 'incoai/Qwen4-35B-A3B-DFlash2', revision: SHA2, files: { 'config.json': pin(11), 'model.safetensors': pin(4e8) } } }));
put('models/flash/Flash-IQ3_S-00001-of-00002.gguf', ggufFile({ 'general.architecture': 'qwen4exp', 'qwen4exp.expert_count': 512 })); put('models/flash/Flash-IQ3_S-00002-of-00002.gguf');
put('models/small/Qwen4.gguf', ggufFile({ 'general.architecture': 'qwen4exp', 'qwen4exp.expert_count': 256 }));
put('models/m5/M5.gguf', ggufFile({ 'general.architecture': 'mistral5' }));
put('models/half/X-00001-of-00002.gguf', ggufFile({ 'general.architecture': 'qwen4exp', 'qwen4exp.expert_count': 512 }));
put('models/nano/Nano.basalt');
put('models/inf/Flash-Next.infernix', 'NINFER\0\0{"architectures":["Qwen4ExpForCausalLM"]}');
put('models/qwen4/config.json', JSON.stringify({ architectures: ['Qwen4MoeForConditionalGeneration'] })); put('models/qwen4/model.safetensors');
const basaltExe = path.join(AI, 'engines/basalt-0.9.0/basalt-v0.9.0-windows-x64/bin/basalt.exe');
cfg.savePresets([{ id: 'b', name: 'Base', group: 'G', engine: 'basalt', exe: basaltExe, modelId: 'b', ctx: 4096, maxTokens: 100, port: 8891, args: ['serve', '--model', 'altro.basalt', '--max-context', '4096', '--port', '{port}'], plan: { exe: basaltExe, args: [] }, disabled: 'no', efforts: ['max'] }]);

// ---------------------------------------------------------------- finti
const net = [], started = [], paused = [], calls = [];
const HF = {
  'jesdga/Qwen4-35B-A3B-Basalt': { tags: ['basalt'], siblings: [{ rfilename: 'Q.basalt', lfs: { size: 5e9, sha256: 'd'.repeat(64) } }, { rfilename: '../fuori.basalt', size: 9 }, { rfilename: 'README.md', size: 3 }] },
  'unsloth/Qwen4-35B-A3B-GGUF': { gguf: { architecture: 'qwen4exp', total: 5.6e10 }, siblings: [{ rfilename: 'Qwen4-IQ3_S.gguf', size: 3e9 }] },
  'unsloth/Qwen3.8-Flash-Next-GGUF': { gguf: { architecture: 'qwen4exp', total: 1.7e11 }, siblings: ['BF16/F-BF16-00001-of-00001.gguf', 'UD-Q4_K_XL/F-UD-Q4_K_XL-00001-of-00002.gguf', 'UD-Q4_K_XL/F-UD-Q4_K_XL-00002-of-00002.gguf', 'mmproj-F16.gguf'].map((rfilename) => ({ rfilename, size: 2e9 })) },
  'Qwen/Qwen4-35B-A3B': { config: { architectures: ['Qwen4MoeForConditionalGeneration'] }, siblings: [{ rfilename: 'config.json', size: 5 }, { rfilename: 'model.safetensors', size: 2e9 }] },
  'privato/x': { gated: 'auto', siblings: [] },
  [ENGINES.qwengine.sources[0]]: { config: { architectures: ['Qwen4MoeForConditionalGeneration'], quantization_config: {} }, siblings: [] },
};
const release = { tag: 'v0.10.0', blocked: true };
const zip = Buffer.from('archivio');
async function fetcher(url, type) {
  net.push(url);
  if (url.endsWith('release.json')) return Buffer.from(JSON.stringify({ schema: 1, version: '0.10.0', assets: [{ name: 'basalt-v0.10.0-windows-x64.zip', size: zip.length, sha256: crypto.createHash('sha256').update(zip).digest('hex') }] }));
  if (type === 'text' && url.includes('image_processor')) return release.blocked ? '#include <dlfcn.h>' : '#ifndef _WIN32\n#include <dlfcn.h>\n#endif';
  if (type === 'text') return 'firma';
  if (url.includes('/releases/latest')) return { tag_name: release.tag };
  if (url.includes('/commits/')) return { sha: SHA2 };
  if (url.includes('?search=')) return [{ id: 'a/b', downloads: 3 }, { id: 'nome non valido' }];
  const repo = url.match(/api\/models\/([^/]+\/[^/?]+)/)[1];
  if (!HF[repo]) throw new Error('huggingface.co responded with 404.');
  return { id: repo, sha: SHA, ...HF[repo] };
}
const downloads = {
  view: () => cfg.loadCatalog().map((i) => ({ id: i.id, size: i.size, bytes: 0, speed: 0, status: started.includes(i.id) ? (started[0] === i.id ? 'running' : 'queued') : 'idle' })),
  start: (id) => started.push(id), pause: (id) => paused.push(id),
};
let behave = () => 0, held = null;
function spawner(exe, args, options) {
  calls.push({ exe, args, options });
  const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.pid = 0;
  // Come un processo vero: l'output arriva dopo che chi ha avviato si è messo in ascolto.
  setImmediate(() => { const r = behave(exe, args, p); if (r === 'wait') held = () => p.emit('close', 1); else p.emit('close', r); });
  return p;
}
const runner = { state: { status: 'stopped' } };
let bench = false, free = 1e13;
const home = path.join(TMP, 'home'); fs.mkdirSync(path.join(home, '.local/bin'), { recursive: true }); fs.writeFileSync(path.join(home, '.local/bin/uv.exe'), '');
const E = create({ ai: AI, home, fetcher, downloads, spawner, runner, benchBusy: () => bench, freeBytes: () => free, verify: (d, sig) => sig === 'firma' });
const call = (route, body = {}) => Promise.resolve().then(() => E.routes[route](body));
const API = '/api/engines';

(async () => {
  // Nomi pubblicati da altri: niente risalite, percorsi assoluti o nomi riservati.
  for (const bad of ['../a', 'a/../b', '/a', 'C:/a', 'a\\b', 'a//b', 'nul', 'a/con.txt', 'a.', '', 'a\0b', 'a:b']) assert.equal(tools.safeRelative(bad), false, bad);
  assert(tools.safeRelative('UD-Q4_K_XL/Modello-00001-of-00002.gguf'));
  // Firma minisign, generata qui con una chiave di prova.
  {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519'), id = Buffer.from('12345678'), data = Buffer.from('rilascio');
    const pk = Buffer.concat([Buffer.from('Ed'), id, publicKey.export({ format: 'der', type: 'spki' }).subarray(12)]).toString('base64');
    const sig = crypto.sign(null, crypto.createHash('blake2b512').update(data).digest(), privateKey), text = `c\n${Buffer.concat([Buffer.from('ED'), id, sig]).toString('base64')}\n`;
    assert.equal(tools.verifyMinisign(data, text, pk), true);
    assert.equal(tools.verifyMinisign(Buffer.from('altro'), text, pk), false);
    assert.equal(tools.verifyMinisign(data, text), false, 'different key');
    assert.equal(tools.verifyMinisign(data, 'niente'), false);
  }

  // Panoramica: solo associazioni verificate sui file, nessuna richiesta in rete e nessun processo.
  let o = await call(`GET ${API}`);
  assert.equal(net.length + calls.length + started.length, 0);
  assert.deepEqual(o.engines.map((e) => e.id), ['strata', 'basalt', 'lightning', 'qwengine']);
  const by = (name) => o.models.find((m) => m.name === name), ids = (name) => by(name).recipes.map((r) => r.id);
  assert.deepEqual(ids('Flash-IQ3_S'), ['strata-pack', 'strata-pack-compat']);
  assert.deepEqual(ids('Qwen4'), [], 'Strata does not prepare Qwen4 35B-A3B');
  assert.deepEqual(ids('M5'), ['li-mistral5']);
  assert.equal(by('X').complete, false); assert.deepEqual(ids('X'), []);
  assert.deepEqual(ids('qwen4'), ['basalt-qwen4-nvfp4', 'basalt-qwen4-mxfp8']);
  assert(by('qwen4').recipes.every((r) => !r.ready && /converter/.test(r.why)));
  assert.equal(by('Nano').launch, true);
  assert.equal(by('Flash-Next').launch, false, 'does not launch without the n-gram volume');
  assert(!Object.values(RECIPES).some((r) => r.engine === 'qwengine'));
  assert.equal(E.busy(), false);

  // Repository: il giudizio viene dai metadati.
  const repo = (engine, name) => call(`POST ${API}/repo`, { engine, repo: name });
  let r = await repo('basalt', 'jesdga/Qwen4-35B-A3B-Basalt');
  assert.deepEqual(r.groups.map((g) => [g.id, g.use, g.count]), [['Q', 'ready', 1]]);
  assert.equal((await repo('strata', 'unsloth/Qwen4-35B-A3B-GGUF')).groups.length, 0);
  assert.deepEqual((await repo('strata', 'unsloth/Qwen3.8-Flash-Next-GGUF')).groups.map((g) => [g.name, g.count]), [['F-UD-Q4_K_XL', 2]]);
  assert.match((await repo('lightning', 'Qwen/Qwen4-35B-A3B')).note, /No files/);
  assert.equal((await repo('qwengine', 'Qwen/Qwen4-35B-A3B')).groups.length, 0);
  assert.equal((await repo('qwengine', ENGINES.qwengine.sources[0])).groups[0].count, 5);
  await no(() => repo('basalt', '../x'), /author\/name/);
  await no(() => repo('toString', 'a/b'), /Unknown engine/);
  assert.deepEqual((await call(`POST ${API}/search`, { engine: 'basalt', q: 'qwen' })).results.map((x) => x.repo), ['a/b']);

  // Download: conferma, revisione, spazio, cartella nuova, passaggio da downloads.js.
  const want = { engine: 'basalt', repo: 'jesdga/Qwen4-35B-A3B-Basalt', revision: SHA, group: 'Q' };
  await no(() => call(`POST ${API}/download`, want), /confirmation/);
  await no(() => call(`POST ${API}/download`, { ...want, confirm: 'true' }), /confirmation/);
  await no(() => call(`POST ${API}/download`, { ...want, revision: 'main', confirm: true }), /Open the repository first/);
  await no(() => call(`POST ${API}/download`, { ...want, group: '../x', confirm: true }), /file group/);
  await no(() => call(`POST ${API}/download`, { engine: 'basalt', repo: 'privato/x', revision: SHA, group: 'x', confirm: true }), /access/);
  free = 1e9; await no(() => call(`POST ${API}/download`, { ...want, confirm: true }), /Not enough disk space/); free = 1e13;
  assert.equal(cfg.loadCatalog().length, 0); assert.equal(started.length, 0);
  // Percorsi e programmi mandati dalla pagina non contano.
  await call(`POST ${API}/download`, { ...want, confirm: true, dest: 'C:\\Windows', file: 'x', exe: 'cmd.exe' });
  let items = cfg.loadCatalog();
  assert.equal(items.length, 1); assert.equal(items[0].dest, path.join(AI, 'models', `jesdga-qwen4-35b-a3b-basalt-${SHA.slice(0, 8)}`)); assert.deepEqual(started, [items[0].id]);
  // Un file diverso già al suo posto non si tocca.
  const clash = path.join(items[0].dest, 'Q.basalt'); fs.mkdirSync(items[0].dest, { recursive: true }); fs.writeFileSync(clash, 'mio');
  await no(() => call(`POST ${API}/download`, { ...want, confirm: true }), /will not be overwritten/);
  assert.equal(fs.readFileSync(clash, 'utf8'), 'mio'); fs.rmSync(items[0].dest, { recursive: true });
  // Il pacchetto Qwengine: file fissati, drafter nella sua sottocartella, prima i piccoli.
  started.length = 0;
  const qw = await call(`POST ${API}/download`, { engine: 'qwengine', repo: ENGINES.qwengine.sources[0], revision: SHA, group: 'qwen4', confirm: true });
  items = cfg.loadCatalog().filter((i) => i.set === qw.set);
  assert.equal(items.length, 5); assert.equal(new Set(items.map((i) => i.id)).size, 5);
  assert(items.filter((i) => i.repo.startsWith('incoai/')).every((i) => i.dest.endsWith('dflash2') && i.revision === SHA2));
  assert.deepEqual(started.map((id) => items.find((i) => i.id === id).size), [10, 11, 20, 3e8, 4e8]);
  // In pausa: prima la coda, per ultimo quello in corso.
  await call(`POST ${API}/download/pause`, { set: qw.set }); assert.equal(paused.length, 5); assert.equal(paused.at(-1), started[0]);
  await no(() => call(`POST ${API}/download/resume`, { set: qw.set }), /confirmation/);
  await no(() => call(`POST ${API}/download/pause`, { set: 'x' }), /Unknown download/);

  // Conversione.
  const flash = by('Flash-IQ3_S'), conv = { model: flash.id, recipe: 'strata-pack', confirm: true };
  await no(() => call(`POST ${API}/convert`, { ...conv, confirm: undefined }), /confirmation/);
  await no(() => call(`POST ${API}/convert`, { ...conv, recipe: 'li-mistral5' }), /does not apply/);
  await no(() => call(`POST ${API}/convert`, { ...conv, recipe: 'constructor' }), /Unknown conversion/);
  await no(() => call(`POST ${API}/convert`, { ...conv, model: flash.path }), /Unknown local model/);
  runner.state.status = 'ready'; await no(() => call(`POST ${API}/convert`, conv), /model is running/, 409); runner.state.status = 'stopped';
  bench = true; await no(() => call(`POST ${API}/convert`, conv), /benchmark/, 409); bench = false;
  assert.equal(calls.length, 0);
  const outOf = (args) => args[args.findIndex((a) => a === '--out' || a === '--output') + 1];
  behave = (exe, args, p) => { p.stdout.emit('data', '[3/4] strato\n'); fs.mkdirSync(outOf(args), { recursive: true }); return 0; };
  await call(`POST ${API}/convert`, conv); assert.equal(E.busy(), true); await no(() => call(`POST ${API}/convert`, conv), /in progress/, 409);
  await E.jobs.wait();
  let j = E.jobs.view(); assert.equal(j.status, 'done', j.error); assert.equal(E.busy(), false);
  let c = calls.pop();
  assert.equal(c.options.shell, false); assert.equal(c.options.env.CUDA_VISIBLE_DEVICES, '-1');
  assert.equal(c.exe, path.join(AI, 'strata-0.1.41/src/.venv/Scripts/python.exe'));
  assert.deepEqual(c.args.slice(0, 5), ['-B', path.join(AI, 'strata-0.1.41/src/tools/iq_pack.py'), '--gguf', flash.path, '--out']);
  assert(tools.inside(path.join(AI, 'models/convertiti'), outOf(c.args))); assert(!c.args.includes('--force'));
  assert(fs.existsSync(path.join(path.dirname(outOf(c.args)), 'plancia-conversion.json')));
  // Un errore non lascia risultati a metà e non tocca l'originale.
  const before = fs.readdirSync(path.join(AI, 'models/convertiti'));
  behave = (exe, args, p) => { fs.mkdirSync(outOf(args), { recursive: true }); p.stderr.emit('data', 'unknown format\n'); return 1; };
  await call(`POST ${API}/convert`, { ...conv, recipe: 'strata-pack-compat' }); await E.jobs.wait();
  assert.match(E.jobs.view().error, /code 1.*unknown format/); assert(calls.pop().args.includes('--compat-bf16'));
  assert.deepEqual(fs.readdirSync(path.join(AI, 'models/convertiti')), before); assert(fs.existsSync(flash.path));
  // Interruzione.
  behave = () => 'wait';
  const { job } = await call(`POST ${API}/convert`, { ...conv, recipe: 'strata-pack-compat' }); while (!held) await new Promise((ok) => setImmediate(ok));
  await no(() => call(`POST ${API}/cancel`, { job: job + 1 }), /not in progress/);
  await call(`POST ${API}/cancel`, { job }); held(); await E.jobs.wait(); assert.equal(E.jobs.view().status, 'cancelled'); calls.length = 0;
  // Mistral 5: l'indice nasce accanto al GGUF e non sostituisce quello che c'è.
  behave = (exe, args) => { fs.writeFileSync(outOf(args), 'i'); return 0; };
  await call(`POST ${API}/convert`, { model: by('M5').id, recipe: 'li-mistral5', confirm: true }); await E.jobs.wait(); assert.equal(E.jobs.view().status, 'done');
  await no(() => call(`POST ${API}/convert`, { model: by('M5').id, recipe: 'li-mistral5', confirm: true }), /will not be overwritten/);

  // Aggiornamenti: il controllo non installa; l'installazione vuole la versione mostrata.
  calls.length = 0;
  const chk = (engine) => call(`POST ${API}/check`, { engine });
  assert.deepEqual([(await chk('basalt')).target, (await chk('lightning')).target, (await chk('qwengine')).target], ['0.10.0', null, null]);
  assert.match((await chk('qwengine')).note, /dlfcn/); release.blocked = false; assert.equal((await chk('qwengine')).target, SHA2); release.blocked = true;
  const up = { engine: 'basalt', target: '0.10.0', confirm: true };
  await no(() => call(`POST ${API}/update`, { ...up, confirm: false }), /confirmation/);
  await no(() => call(`POST ${API}/update`, { ...up, target: '0.9.9' }), /has changed/);
  await no(() => call(`POST ${API}/update`, { engine: 'lightning', target: SHA, confirm: true }), /local branches/);
  assert(calls.every((x) => /git/i.test(x.exe)), 'no installer started');
  calls.length = 0;
  const unpack = (good) => (exe, args) => {
    const b = path.basename(exe);
    if (b === 'curl.exe') fs.writeFileSync(args[args.indexOf('-o') + 1], good ? zip : 'alterato');
    if (b === 'tar.exe') { const d = path.join(args[args.indexOf('-C') + 1], 'basalt-v0.10.0-windows-x64/bin'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'basalt.exe'), 'nuovo'); }
    return 0;
  };
  behave = unpack(false); await call(`POST ${API}/update`, up); await E.jobs.wait();
  assert.match(E.jobs.view().error, /does not match/); assert.deepEqual(fs.readdirSync(path.join(AI, 'engines')), ['basalt-0.9.0']);
  const good = unpack(true), venv = path.join(AI, 'engines/basalt-0.10.0/basalt-v0.10.0-windows-x64');
  behave = (exe, args) => { if (exe.endsWith('uv.exe')) { assert.deepEqual(args, ['sync', '--frozen']); put('engines/basalt-0.10.0/basalt-v0.10.0-windows-x64/.venv/Scripts/python.exe'); } return good(exe, args); };
  calls.length = 0; await call(`POST ${API}/update`, up); await E.jobs.wait();
  assert.equal(E.jobs.view().status, 'done', E.jobs.view().error); assert.equal(calls.at(-1).options.cwd, venv);
  assert.equal(fs.readFileSync(basaltExe, 'utf8'), 'x', 'the previous version is left unchanged');
  assert.deepEqual(fs.readdirSync(path.join(AI, 'engines')).sort(), ['basalt-0.10.0', 'basalt-0.9.0']);
  assert.deepEqual(fs.readdirSync(path.join(AI, 'infernix/bin')), ['infernix-serve.exe']);

  // Configurazione nuova: copia validata, originale intatto.
  const original = JSON.stringify(cfg.loadPresets()[0]);
  await no(() => call(`POST ${API}/preset`, { model: by('Nano').id }), /confirmation/);
  await no(() => call(`POST ${API}/preset`, { model: by('M5').id, confirm: true }), /not supported yet/);
  const p = cfg.loadPresets().find((x) => x.id === 'nano'); assert.equal(p, undefined);
  const made = await call(`POST ${API}/preset`, { model: by('Nano').id, confirm: true });
  const n = cfg.loadPresets().find((x) => x.id === made.id);
  assert.equal(n.exe, path.join(venv, 'bin/basalt.exe')); assert.equal(n.args[n.args.indexOf('--model') + 1], by('Nano').path); assert.equal(n.disabled, undefined); assert.equal(n.efforts, undefined);
  assert.equal(JSON.stringify(cfg.loadPresets().find((x) => x.id === 'b')), original);
  o = await call(`GET ${API}`); assert.equal(by('Nano').preset, n.name);
  assert(fs.readdirSync(cfg.DATA).some((f) => /^presets\.backup/.test(f)));

  // Pannello: si monta, non chiama nulla finché non è visibile e protegge i testi.
  const requests = [], nodes = {};
  const node = () => ({ classList: { add() {}, toggle() {} }, addEventListener(t, f) { this['on' + t] = f; }, contains: () => false, querySelector: () => null, dataset: {}, value: '' });
  const root = Object.assign(node(), { querySelector: (s) => (nodes[s] ||= node()) });
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (x) => `&#${x.charCodeAt(0)};`);
  const state = JSON.parse(JSON.stringify(o)); state.models.find((m) => m.name === 'Nano').name = '<img src=x>';
  const window = {}, sandbox = { window, document: { querySelector: () => root, activeElement: null }, api: async (u, b) => { requests.push([u, b]); return state; }, esc, num: String, int: String, gb: String, CSS: { escape: String }, confirm: () => false, setTimeout, clearTimeout };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../ui/engines.js'), 'utf8'), sandbox);
  window.PlanciaEngines.update({}, false); assert.equal(requests.length, 0);
  window.PlanciaEngines.update({}, true); window.PlanciaEngines.update({}, true); await new Promise((ok) => setImmediate(ok));
  assert.deepEqual(requests.map((x) => x[0]), [API]);
  const html = nodes['[data-part=models]'].innerHTML;
  assert(html.includes('&#60;img') && !html.includes('<img'));
  const press = (dataset) => root.onclick({ target: { closest: () => ({ dataset, disabled: false }) } });
  press({ en: 'preset', model: state.models.find((m) => m.kind === 'basalt').id }); assert.equal(requests.length, 1, 'nothing starts without confirmation');

  console.log(`engines and models: ${Object.keys(RECIPES).length} recipes, ${Object.keys(E.routes).length} routes verified`);
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { fs.rmSync(TMP, { recursive: true, force: true }); setTimeout(() => process.exit(), 50).unref(); });
