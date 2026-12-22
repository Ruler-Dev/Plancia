'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'plancia-client-'));
process.env.PLANCIA_HOME = process.env.PLANCIA_DATA = root;
const cfg = require('../server/config');
const h = require('../server/harness');
const variants = [
  {id:'big',modelId:'nano',ctx:1048576},
  {id:'small',modelId:'nano',ctx:131072},
  {id:'other',modelId:'test',ctx:262144},
  {id:'second',modelId:'next',ctx:262144},
];
cfg.savePresets(variants);
cfg.settings.localClientModels = {big:'Nano',second:'Next'};
const s = path.join(root,'.pi','agent','settings.json');
fs.mkdirSync(path.dirname(s),{recursive:true});
fs.writeFileSync(s,JSON.stringify({enabledModels:['remote/x','plancia/test']}));
for (const id of ['opencode','pi']) {
  h.wire(id,variants[1],{persist:true});
  h.wire(id,variants[2],{persist:true});
}
const read = f => JSON.parse(fs.readFileSync(f,'utf8'));
const oc = read(h.DEFS.opencode.config());
const pi = read(h.DEFS.pi.config());
assert.deepEqual(Object.keys(oc.provider.plancia.models),['nano','next']);
assert.equal(oc.provider.plancia.models.nano.limit.context,1048576);
assert.equal(oc.model,'plancia/nano');
assert.equal(read(s).defaultModel,'nano');
assert.deepEqual(read(s).enabledModels,['remote/x','plancia/nano','plancia/next']);
assert.deepEqual(pi.providers.plancia.models.map(m=>m.name),['Nano','Next']);
assert.equal(h.modelList(variants[2]).length,3);
delete cfg.settings.localClientModels;
h.wire('opencode',variants[2],{persist:true});
assert.equal(read(h.DEFS.opencode.config()).model,'plancia/test');
console.log('client list OK');
