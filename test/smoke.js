'use strict';
// Prova a secco di tutta la catena: API, avvio/arresto di un server finto,
// proxy con riscrittura del modello e profili sintetici dei client
// in una cartella temporanea. Nessun modello caricato.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-test-'));
const data = path.join(tmp, 'data'), home = path.join(tmp, 'home');
fs.mkdirSync(data); fs.mkdirSync(home);
const profiles={
  '.config/opencode/opencode.json':'{"provider":{"demo":{"models":{}}},"model":"demo/test"}',
  '.pi/agent/models.json':'{"providers":{"demo":{"models":[]}}}',
  '.pi/agent/settings.json':'{"defaultModel":"demo","enabledModels":["demo/test"]}',
  '.codex/config.toml':'model = "test"\n',
  '.dsh/profiles/desktop/cordis.patch.yml':'- id: llm-pi-ai\n  config:\n    providers:\n      existing:\n        models: []\n- id: agent-default-model\n  config:\n    provider: existing\n    model: test\n'
};
for(const [rel,content] of Object.entries(profiles)){
  const file=path.join(home,rel);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,content);
}
const MOCK = 18891;
fs.writeFileSync(path.join(data, 'presets.json'), JSON.stringify({ presets: [
  { id: 'mock', followClients: false, name: 'Finto', engine: 'mock', modelId: 'mock-model', ctx: 200000, maxTokens: 4096, efforts: ['low', 'high'],
    caps: { vision: true, responses: true, anthropic: true }, port: MOCK, exe: process.execPath,
    args: [path.join(__dirname, 'mock-server.js'), '{port}', 'mock-model'], requires: [] },
  // Mai avviato (il programma non esiste): serve alle prove dell'editor dei preset, con flag di contesto e piano.
  { id: 'assente', name: 'Senza file', engine: 'mock', modelId: 'altro-modello', ctx: 1000, maxTokens: 500, port: MOCK, exe: 'C:\\non\\esiste.exe',
    args: ['serve', '--max-context', '1000', '--kv', 'int8', '--default-max-tokens', '500', '--lm-head', '--host', '127.0.0.1', '--port', '{port}'], env: { A: '1' },
    plan: { exe: 'C:\\non\\esiste.exe', args: ['--max-context', '1000', '--kv', 'int8', '--vision', '--gpu-plan'] } },
] }));
fs.writeFileSync(path.join(data, 'catalog.json'), JSON.stringify({ items: [] }));
Object.assign(process.env, { PLANCIA_DATA: data, PLANCIA_HOME: home, PLANCIA_UI_PORT: '18894', PLANCIA_PROXY_PORT: '18895' });

const { startServer, shutdown } = require('../server/index');
const harness = require('../server/harness');
const runner = require('../server/runner');
const cfg = require('../server/config');

function req(port, method, p, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      let s = ''; res.setEncoding('utf8'); res.on('data', (c) => { s += c; }); res.on('end', () => resolve({ status: res.statusCode, body: s }));
    });
    r.on('error', reject);
    r.end(body);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (name) => console.log('  ok  ' + name);

// Editor dei preset: tutto sulla cartella dati di prova, mai sul vero data/presets.json.
async function presetEditing(H) {
  const file = path.join(data, 'presets.json'), defaults = path.join(data, 'presets.default.json');
  assert.strictEqual(cfg.files.presets, file, 'le prove devono scrivere solo nella cartella temporanea');
  const disk = () => JSON.parse(fs.readFileSync(file, 'utf8')).presets;
  const one = (id) => disk().find((p) => p.id === id);
  const backups = () => fs.readdirSync(data).filter((f) => f.startsWith('presets.backup-'));
  const call = async (method, p, body) => {
    const r = await req(18894, method, p, { headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, ...JSON.parse(r.body) };
  };
  const put = (id, preset) => call('PUT', '/api/preset', { id, preset });
  const after = (flag, args) => args[args.indexOf(flag) + 1];

  // Originali conservati all'avvio; lettura con l'elenco dei flag del motore.
  const original = fs.readFileSync(file, 'utf8');
  assert.strictEqual(fs.readFileSync(defaults, 'utf8'), original, 'presets.default.json è la copia iniziale');
  assert.strictEqual((await req(18894, 'GET', '/api/preset?id=assente')).status, 403);
  assert.strictEqual((await call('GET', '/api/preset?id=boh')).status, 400);
  let g = await call('GET', '/api/preset?id=mock');
  assert.strictEqual(g.status, 200); assert.strictEqual(g.user, false); assert.strictEqual(g.modified, false); assert.strictEqual(g.running, false);
  const flag = (n) => g.flags.find((f) => f.flag === n);
  assert.deepStrictEqual(flag('--kv'), { flag: '--kv', kind: 'value', values: ['int8'], link: null, managed: false });
  assert.strictEqual(flag('--max-context').link, 'ctx'); assert.strictEqual(flag('--default-max-tokens').link, 'maxTokens');
  assert.strictEqual(flag('--lm-head').kind, 'switch'); assert.strictEqual(flag('--port').managed, true);
  assert.strictEqual(flag('--vision'), undefined, 'i flag del solo piano di memoria non contano');
  assert.strictEqual(backups().length, 0);
  ok('preset: originali conservati, lettura protetta dal token, flag ricavati dai preset dello stesso motore');

  // Modifica: il campo contesto aggiorna il flag (e il piano di memoria); backup prima della scrittura.
  let r = await put('assente', { ctx: 262144, name: 'Senza file 256k', summary: 'prova' });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.modified, true);
  let p = one('assente');
  assert.strictEqual(p.ctx, 262144); assert.strictEqual(after('--max-context', p.args), '262144'); assert.strictEqual(after('--max-context', p.plan.args), '262144');
  assert.strictEqual(p.name, 'Senza file 256k'); assert.strictEqual(p.exe, 'C:\\non\\esiste.exe'); assert.strictEqual(p.maxTokens, 500);
  assert.strictEqual(backups().length, 1);
  assert.strictEqual(fs.readFileSync(path.join(data, backups()[0]), 'utf8'), original, 'il backup è il file di prima');
  assert.ok(!fs.existsSync(file + '.tmp'), 'nessun file temporaneo rimasto');
  assert.strictEqual(fs.readFileSync(defaults, 'utf8'), original, 'gli originali non cambiano');
  // Al contrario: il flag negli argomenti aggiorna i campi (contesto e risposta massima), e il piano segue la cache KV.
  const args2 = p.args.map((a) => (a === '262144' ? '131072' : a === '500' ? '4096' : a === 'int8' ? 'k8v4' : a));
  r = await put('assente', { args: args2 });
  assert.strictEqual(r.status, 200);
  p = one('assente');
  assert.strictEqual(p.ctx, 131072); assert.strictEqual(p.maxTokens, 4096); assert.strictEqual(after('--kv', p.plan.args), 'k8v4'); assert.strictEqual(after('--max-context', p.plan.args), '131072');
  assert.deepStrictEqual(p.plan.args.slice(-2), ['--vision', '--gpu-plan']);
  // Campo e flag cambiati insieme: devono coincidere.
  assert.strictEqual((await put('assente', { ctx: 65536, args: args2.map((a) => (a === '131072' ? '65536' : a)) })).status, 200);
  r = await put('assente', { ctx: 32768, args: args2 });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.field, 'ctx');
  assert.strictEqual(one('assente').ctx, 65536);
  // Lo stato della pagina dice che il preset è cambiato.
  const st = JSON.parse((await req(18894, 'GET', '/api/state', { headers: H })).body);
  assert.deepStrictEqual(st.presets.map((x) => [x.id, x.user, x.modified]), [['mock', false, false], ['assente', false, true]]);
  ok('preset: modifica salvata, contesto e flag sincronizzati nei due versi, piano di memoria allineato, backup fatto');

  // Input non validi: nessuno arriva al file.
  const before = fs.readFileSync(file, 'utf8'), nBackups = backups().length;
  const bad = [
    [{ ctx: -1 }, 'ctx'], [{ ctx: '32768' }, 'ctx'], [{ ctx: 1.5 }, 'ctx'], [{ ctx: 0 }, 'ctx'], [{ maxTokens: 0 }, 'maxTokens'], [{ maxTokens: null }, 'maxTokens'],
    [{ port: 80 }, 'port'], [{ port: 70000 }, 'port'], [{ port: 18894 }, 'port'], [{ port: 18895 }, 'port'], [{ port: 8894 }, 'port'], [{ port: 8895 }, 'port'], [{ port: '8891' }, 'port'],
    [{ args: '--kv int8' }, 'args'], [{ args: ['--ctx', 4096] }, 'args'], [{ args: ['a\nb'] }, 'args'], [{ args: ['serve', '--max-context', 'tanto'] }, 'args'],
    [{ env: { 'A B': 'x' } }, 'env'], [{ env: { A: 1 } }, 'env'], [{ env: [] }, 'env'], [{ name: '  ' }, 'name'], [{ name: 7 }, 'name'],
    [{ efforts: ['Low'] }, 'efforts'], [{ efforts: 'low' }, 'efforts'], [{ loadTimeoutSec: 1 }, 'loadTimeoutSec'], [{ exe: 'C:\\Windows\\System32\\cmd.exe' }, 'exe'], [{ id: 'altro' }, 'id'],
  ];
  for (const [patch, field] of bad) {
    r = await put('assente', patch);
    assert.strictEqual(r.status, 400, JSON.stringify(patch)); assert.strictEqual(r.field, field, JSON.stringify(patch)); assert.ok(r.error.length > 10);
  }
  assert.strictEqual((await put('assente', undefined)).status, 400);
  assert.strictEqual((await put('boh', { ctx: 4096 })).status, 400);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before); assert.strictEqual(backups().length, nBackups);
  ok(`preset: ${bad.length + 2} modifiche non valide rifiutate, file intatto`);

  // Salva come nuovo: copia con le modifiche, subito dopo l'originale, che resta com'era.
  r = await call('POST', '/api/preset/duplicate', { id: 'assente', preset: { ctx: 524288, port: 18892, efforts: ['low', 'high'] } });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.preset.id, 'assente-copia'); assert.strictEqual(r.user, true);
  assert.deepStrictEqual(disk().map((x) => x.id), ['mock', 'assente', 'assente-copia']);
  p = one('assente-copia');
  assert.strictEqual(p.name, 'Senza file 256k (copy)'); assert.strictEqual(p.ctx, 524288); assert.strictEqual(after('--max-context', p.args), '524288'); assert.strictEqual(p.port, 18892);
  assert.deepStrictEqual(p.efforts, ['low', 'high']); assert.strictEqual(one('assente').ctx, 65536); assert.strictEqual(one('assente').efforts, undefined);
  r = await call('POST', '/api/preset/duplicate', { id: 'assente', newId: 'mio-preset', preset: { name: 'Mio' } });
  assert.strictEqual(r.status, 200); assert.strictEqual(one('mio-preset').name, 'Mio');
  assert.strictEqual((await call('POST', '/api/preset/duplicate', { id: 'assente' })).preset.id, 'assente-copia-2');
  for (const newId of ['mock', 'mio-preset', 'Con Spazi', '../fuori', 7]) assert.strictEqual((await call('POST', '/api/preset/duplicate', { id: 'assente', newId })).status, 400, String(newId));
  assert.strictEqual((await call('POST', '/api/preset/duplicate', { id: 'assente', preset: { ctx: 'x' } })).status, 400);
  assert.strictEqual(disk().length, 5);
  // Un livello di effort vuoto toglie il campo; un preset tuo si modifica come gli altri.
  assert.strictEqual((await put('assente-copia', { efforts: [] })).status, 200); assert.ok(!('efforts' in one('assente-copia')));
  ok('preset: «salva come nuovo» crea la copia con un id libero e lascia intatto l\'originale');

  // Eliminazione solo dei preset creati dall'utente; ripristino solo di quelli di serie.
  r = await call('POST', '/api/preset/delete', { id: 'assente' });
  assert.strictEqual(r.status, 400); assert.ok(/built-in/.test(r.error));
  assert.strictEqual((await call('POST', '/api/preset/reset', { id: 'mio-preset' })).status, 400);
  for (const id of ['assente-copia', 'assente-copia-2', 'mio-preset']) assert.strictEqual((await call('POST', '/api/preset/delete', { id })).status, 200);
  assert.strictEqual((await call('POST', '/api/preset/delete', { id: 'mio-preset' })).status, 400);
  r = await call('POST', '/api/preset/reset', { id: 'assente' });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.modified, false);
  assert.deepStrictEqual(disk(), JSON.parse(original).presets, 'dopo il ripristino i preset sono quelli iniziali');
  ok('preset: eliminazione solo dei preset tuoi, ripristino ai valori originali');

  // Tante scritture: restano al massimo 10 backup, i più recenti.
  for (let i = 0; i < 6; i++) assert.strictEqual((await put('assente', { summary: 'giro ' + i })).status, 200);
  const kept = backups().sort();
  assert.strictEqual(kept.length, 10);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(data, kept[9]), 'utf8')).presets[1].summary, 'giro 4', 'l\'ultimo backup è lo stato prima dell\'ultima scrittura');
  JSON.parse(fs.readFileSync(file, 'utf8'));
  ok('preset: backup datati, al massimo 10');
}

(async () => {
  await startServer();
  const page = await req(18894, 'GET', '/');
  const token = /PLANCIA_TOKEN = '([0-9a-f]+)'/.exec(page.body)[1];
  const H = { 'x-plancia-token': token, 'content-type': 'application/json' };
  ok('pagina servita con il token');

  assert.strictEqual((await req(18894, 'GET', '/api/state')).status, 403);
  assert.strictEqual((await req(18894, 'POST', '/api/stop', { headers: { ...H, origin: 'https://example.com' }, body: '{}' })).status, 403);
  ok('API rifiutate senza token o da un\'altra origine');

  let st = JSON.parse((await req(18894, 'GET', '/api/state', { headers: H })).body);
  assert.strictEqual(st.presets.length, 2);
  assert.strictEqual(st.presets[1].missing.length, 1);
  assert.strictEqual((await req(18895, 'GET', '/v1/models')).status, 503);
  ok('stato iniziale; proxy risponde 503 senza modello');

  assert.strictEqual((await req(18894, 'POST', '/api/start', { headers: H, body: '{"id":"assente"}' })).status, 400);
  const savedFollow = cfg.settings.followClients;
  cfg.settings.followClients = ['pi'];
  const piFile = path.join(home, '.pi/agent/settings.json');
  const beforeStart = fs.readFileSync(piFile, 'utf8');
  assert.strictEqual((await req(18894, 'POST', '/api/start', { headers: H, body: '{"id":"mock"}' })).status, 200);
  assert.strictEqual(runner.state.status, 'starting');
  for (let i = 0; i < 40 && runner.state.status !== 'ready'; i++) await sleep(250);
  assert.strictEqual(runner.state.status, 'ready');
  assert.strictEqual(fs.readFileSync(piFile, 'utf8'), beforeStart, 'Manual preset changed Pi default');
  cfg.settings.followClients = savedFollow;
  assert.strictEqual((await req(18894, 'POST', '/api/start', { headers: H, body: '{"id":"mock"}' })).status, 400);
  ok(`avvio del server finto: pronto in ${runner.state.loadSecs}s; secondo avvio rifiutato`);

  const chat = await req(18895, 'POST', '/v1/chat/completions', { headers: { 'content-type': 'application/json', 'user-agent': 'opencode/2.2.5' }, body: JSON.stringify({ model: 'un-altro-nome', stream: true, messages: [] }) });
  assert.strictEqual(chat.status, 200);
  assert.ok(chat.body.includes('mock-model') && !chat.body.includes('un-altro-nome'));
  st = JSON.parse((await req(18894, 'GET', '/api/state', { headers: H })).body);
  const rec = st.proxy.requests[0];
  assert.strictEqual(rec.outputTokens, 3); assert.strictEqual(rec.promptTokens, 12); assert.strictEqual(rec.client, 'opencode');
  ok('proxy: streaming inoltrato, modello riscritto, token e client registrati');

  // Dati per la plancia: stima dal vivo dei token, storico per i grafici, eventi, file dei preset.
  assert.strictEqual(rec.stream, true); assert.strictEqual(rec.model, 'mock-model');
  assert.strictEqual(rec.liveTokens, 3); assert.ok(rec.firstTokMs >= rec.ttfbMs);
  assert.strictEqual(st.proxy.totals.streamTokens, 3);
  assert.strictEqual(st.proxy.totals.rejected, 1);
  assert.strictEqual((await req(18894, 'GET', '/api/history')).status, 403);
  const hist = JSON.parse((await req(18894, 'GET', '/api/history', { headers: H })).body);
  assert.ok(hist.points.length >= 1 && typeof hist.points[0].ram === 'number' && Array.isArray(hist.points[0].g));
  assert.ok(st.events.some((e) => e.kind === 'motore' && e.level === 'ok' && /is ready/.test(e.text)), 'evento pronto');
  assert.deepStrictEqual(st.presets[0].files.map((f) => f.exists), [true]);
  assert.deepStrictEqual(st.presets[1].files.map((f) => [f.role, f.exists]), [['motore', false]]);
  ok('storico, eventi, token dal vivo e file dei preset esposti (storico protetto dal token)');

  // Un preset acceso non si modifica (ma si può leggere).
  const busy = await req(18894, 'PUT', '/api/preset', { headers: H, body: JSON.stringify({ id: 'mock', preset: { name: 'Altro nome' } }) });
  assert.strictEqual(busy.status, 400); assert.ok(/in use/.test(JSON.parse(busy.body).error));
  assert.strictEqual(JSON.parse((await req(18894, 'GET', '/api/preset?id=mock', { headers: H })).body).running, true);
  ok('preset acceso: modifica rifiutata con un messaggio chiaro');

  // Wiring dei client sulle copie.
  const active = runner.activePreset();
  for (const id of ['opencode', 'pi', 'codex', 'deepseek']) {
    const before = harness.list(active).find((h) => h.id === id);
    if (!fs.existsSync(before.config)) { console.log(`  --  ${id}: nessuna configurazione da copiare, salto`); continue; }
    const original = fs.readFileSync(before.config, 'utf8');
    assert.strictEqual(harness.wire(id, active, { setDefault: true }), true, `${id}: prima scrittura`);
    assert.strictEqual(harness.wire(id, active, { setDefault: true }), false, `${id}: la seconda non deve cambiare nulla`);
    const now = fs.readFileSync(before.config, 'utf8');
    assert.ok(now.includes('18895'), `${id}: endpoint`);
    assert.ok(fs.readdirSync(path.dirname(before.config)).some((f) => f.includes('.bak-plancia-')), `${id}: backup`);
    assert.strictEqual(harness.list(active).find((h) => h.id === id).wired, true);
    if (id === 'opencode' || id === 'pi') {
      const a = JSON.parse(original), b = JSON.parse(now);
      const key = id === 'opencode' ? 'provider' : 'providers';
      delete b[key].plancia;
      delete a[key].plancia; // Il profilo reale può già contenere il provider.
      assert.deepStrictEqual(b, a, `${id}: il resto del file è cambiato`);
    }
    if (id === 'deepseek') {
      const strip = (t) => t.split(/\r?\n/).filter((l) => !/^ {4}(provider|model):/.test(l));
      const a = strip(original), b = strip(now);
      const i = b.findIndex((l) => /^ {6}plancia:/.test(l));
      let j = i + 1; while (/^ {8}/.test(b[j])) j++;
      b.splice(i, j - i);
      assert.deepStrictEqual(b, a, 'deepseek: il resto del file è cambiato');
      assert.ok(/^ {4}provider: plancia$/m.test(now) && /^ {4}model: mock-model$/m.test(now), 'deepseek: modello predefinito');
    }
    if (id === 'codex') {
      assert.ok(now.startsWith(original.replace(/\s*$/, '')), 'codex: il blocco va solo in coda');
      const prof = fs.readFileSync(path.join(path.dirname(before.config), 'plancia.config.toml'), 'utf8');
      assert.ok(prof.includes('model = "mock-model"') && prof.includes('model_provider = "plancia"'));
    }
    ok(`wiring ${id}: scritto, idempotente, backup fatto, resto del file intatto`);
  }

  assert.strictEqual((await req(18894, 'POST', '/api/stop', { headers: H, body: '{}' })).status, 200);
  for (let i = 0; i < 40 && runner.state.status !== 'stopped'; i++) await sleep(250);
  assert.strictEqual(runner.state.status, 'stopped');
  assert.strictEqual((await req(18895, 'GET', '/v1/models')).status, 503);
  st = JSON.parse((await req(18894, 'GET', '/api/state', { headers: H })).body);
  assert.ok(/stopped/.test(st.events[0].text), 'evento di arresto');
  ok('arresto: processo terminato, proxy di nuovo 503');

  await presetEditing(H);

  shutdown();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\nTutte le prove passate.');
  process.exit(0);
})().catch((e) => { console.error('\nFALLITA: ' + (e.stack || e)); try { shutdown(); } catch {} process.exit(1); });
