'use strict';
// Shipped li-nano preset, read from defaults.json only: no model, GPU, process or data folder.
// Usage: node test/li-nano.js
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { presets } = require('../server/defaults.json');

function only(id) {
  const found = presets.filter((p) => p.id === id);
  assert.equal(found.length, 1, `expected one "${id}" preset, found ${found.length}`);
  return found[0];
}

const nano = only('li-nano');
assert.equal(nano.modelId, 'li-nano');
assert.equal(nano.engine, 'lightning-infer');
assert.equal(nano.caps.vision, false);
assert.equal(nano.followClients, false);
assert.equal(nano.ctx, 262144);
assert.equal(nano.maxTokens, nano.ctx);
assert(nano.exe.endsWith('flash-server-nano.exe'));
assert(presets.indexOf(only('basalt-nano')) < presets.indexOf(nano));
assert(!nano.args.includes('--vision'), 'li-nano is text only');

const at = (flag) => {
  assert.equal(nano.args.filter((a) => a === flag).length, 1, `${flag} must appear once`);
  return nano.args.indexOf(flag);
};
assert(!nano.args.includes('--fixed-placement'));
assert(!nano.args.includes('--nano-fp4'));
assert.equal(nano.env.INFERNIX_M5_BATCH_WARM, '1');
// MTP is on by default. The server takes --mtp as a switch, without a value.
const next = nano.args[at('--mtp') + 1];
assert(next === undefined || next.startsWith('--'), '--mtp takes no value');

// The Basalt Nano preset stays exactly as shipped. Update the digest only for an intended change to it.
assert.equal(
  createHash('sha256').update(JSON.stringify(only('basalt-nano'))).digest('hex'),
  '54f1f34ba96c739121f022afcb46a372f5a0727ebbb98448f3a4b4240052ea36',
  'the basalt-nano preset changed',
);

// Use isolated preset data to check editor suggestions and disabling MTP.
const fs = require('node:fs');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'plancia-nano-'));
try {
  process.env.PLANCIA_DATA = dir;
  const local = {...nano, args: [...nano.args, '--nano-fp4', '2', '--draft-vocab', 'test.txt']};
  fs.writeFileSync(path.join(dir, 'presets.json'), JSON.stringify({presets:[only('li-flash'),local]}));
  const editor = require('../server/presets');
  assert(!editor.get('li-flash').flags.some(f => f.flag === '--nano-fp4'));
  assert(editor.get('li-nano').flags.some(f => f.flag === '--nano-fp4'));
  const serial = editor.save('li-nano', {args:local.args.filter(f => f !== '--mtp')});
  assert(!serial.preset.args.includes('--draft-vocab'));
  assert(!serial.preset.args.includes('test.txt'));
} finally {
  fs.rmSync(dir, {recursive:true, force:true});
}
console.log('ok li-nano preset, basalt-nano unchanged');
