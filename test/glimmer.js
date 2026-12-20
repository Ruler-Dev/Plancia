'use strict';
// Prove di server/glimmer.js, senza avviare il motore: `node test/glimmer.js`.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-glimmer-'));
process.env.PLANCIA_DATA = tmp;
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const glimmer = require('../server/glimmer');
const val = (args, f) => args[args.indexOf(f) + 1];

const p = glimmer.preset({}), c = glimmer.catalog({});
const model = path.win32.join(c.dest, c.file);

// Predefiniti: nessun dato utente, oggetti indipendenti e serializzabili.
for (const o of [p, c]) {
  assert.deepEqual(JSON.parse(JSON.stringify(o)), o);
  assert.doesNotMatch(JSON.stringify(o), /\\Users\\|AppData/i);
}
assert.notEqual(glimmer.preset({}).args, p.args);

// Preset, piano e catalogo indicano lo stesso file.
assert.equal(val(p.args, '--model'), model);
assert.equal(val(p.plan.args, '--model'), model);
assert.deepEqual(p.requires, [model, path.win32.join(p.cwd, 'serve', 'models', 'museglimmer.py')]);
for (const f of ['--kv', '--gpu', '--max-context']) assert.equal(val(p.args, f), val(p.plan.args, f), f);
assert.equal(val(p.args, '--max-context'), String(p.ctx));
assert.equal(val(p.args, '--alias'), p.modelId);
assert.ok(!p.args.includes('peer'), 'a dense model does not run in peer mode');
assert.match(c.sha256, /^[0-9a-f]{64}$/);
assert.match(c.revision, /^[0-9a-f]{40}$/);

// Percorsi configurabili; quelli relativi sono rifiutati.
const env = { PLANCIA_GLIMMER_ENGINE_DIR: 'D:/motori/basalt', PLANCIA_GLIMMER_MODEL_DIR: 'D:\\modelli con spazi\\' };
assert.equal(glimmer.preset(env).exe, 'D:\\motori\\basalt\\bin\\basalt.exe');
assert.equal(glimmer.preset(env).requires[0], 'D:\\modelli con spazi\\' + c.file);
assert.equal(glimmer.catalog(env).dest, 'D:\\modelli con spazi');
for (const bad of ['modelli', '\\modelli', 'D:modelli']) {
  assert.equal(glimmer.catalog({ PLANCIA_GLIMMER_MODEL_DIR: bad }), null, bad);
  assert.equal(glimmer.preset({ PLANCIA_GLIMMER_MODEL_DIR: bad }), null, bad);
  assert.equal(glimmer.preset({ PLANCIA_GLIMMER_ENGINE_DIR: bad }), null, bad);
}

// Con i moduli veri di Plancia, su una cartella dati temporanea.
const cfg = require('../server/config');
cfg.savePresets([p]);
cfg.saveCatalog([c]);
const presets = require('../server/presets');
const saved = presets.save(p.id, { name: p.name, group: p.group, summary: p.summary, ctx: 131072, maxTokens: p.maxTokens, efforts: p.efforts, port: p.port, args: p.args, env: p.env, loadTimeoutSec: p.loadTimeoutSec }).preset;
assert.equal(val(saved.args, '--max-context'), '131072');
assert.equal(val(saved.plan.args, '--max-context'), '131072');
assert.equal(require('../server/downloads').view()[0].path, path.join(c.dest, c.file));

// Un motore senza il dialetto Glimmer (come la 0.9.0) risulta non avviabile.
const eng = path.join(tmp, 'motore'), mod = path.join(tmp, 'modelli');
fs.mkdirSync(path.join(eng, 'bin'), { recursive: true });
fs.mkdirSync(path.join(eng, 'serve', 'models'), { recursive: true });
fs.mkdirSync(mod);
fs.writeFileSync(path.join(eng, 'bin', 'basalt.exe'), '');
fs.writeFileSync(path.join(mod, c.file), '');
const { presetView } = require('../server/runner');
const local = glimmer.preset({ PLANCIA_GLIMMER_ENGINE_DIR: eng, PLANCIA_GLIMMER_MODEL_DIR: mod });
assert.deepEqual(presetView(local).missing, [local.requires[1]]);
fs.writeFileSync(local.requires[1], '');
assert.deepEqual(presetView(local).missing, []);

console.log('glimmer: ok');
