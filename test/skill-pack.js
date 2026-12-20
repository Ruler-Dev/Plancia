'use strict';
// Prova isolata del pacchetto di skill e del percorso guidato: nessun server, installazione o modello.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { skills, expand, DEPENDENCIES, FLOW } = require('../server/skill-pack');

const IDS = ['grill-with-docs', 'grilling', 'domain-modeling', 'to-spec', 'to-tickets', 'implement', 'tdd', 'code-review', 'retro'];
const text = id => skills.find(s => s.id === id).text;

assert.deepStrictEqual(skills.map(s => s.id), IDS);
for (const s of skills) {
  assert.deepStrictEqual(Object.keys(s).sort(), ['category', 'id', 'name', 'text']);
  for (const v of Object.values(s)) assert(typeof v === 'string' && v.trim(), s.id);
  assert(s.text.includes(`https://www.aihero.dev/skills-${s.id} `), `fonte: ${s.id}`);
  assert(s.text.includes('If you cannot read or write files'), `limiti: ${s.id}`);
  assert(s.text.includes('Never claim actions you did not perform'), `onestà: ${s.id}`);
  assert(!/undefined|\[object/.test(s.text), s.id);
  assert(!/[àèéìòù]/i.test(s.text), `inglese: ${s.id}`);
}

// I blocchi di esempio devono essere separati, chiusi e con le etichette attese.
const blocks = [...text('domain-modeling').matchAll(/^```(\S+)\n([\s\S]*?)^```$/gm)];
assert.deepStrictEqual(blocks.map(b => b[1]), ['glossary', 'adr']);
for (const b of blocks) assert(b[2].trim() && !/\.md\b|docs\//.test(b[2]));
assert(/tagged glossary and adr/.test(text('grill-with-docs')));
assert(/one decision-making question at a time/i.test(text('grilling')) && /recommendation/.test(text('grilling')) && /stop and wait/.test(text('grilling')));
assert(/Leave commits and publishing to the user/.test(text('implement')));

// Dipendenze e ordine.
for (const [id, deps] of Object.entries(DEPENDENCIES)) for (const x of [id, ...deps]) assert(IDS.includes(x), x);
assert.deepStrictEqual(FLOW, ['grill-with-docs', 'to-spec', 'to-tickets', 'implement', 'code-review', 'retro']);
assert.deepStrictEqual(expand(FLOW).sort(), [...IDS].sort(), 'il flusso comprende anche i supporti');
assert.deepStrictEqual(expand(['grill-with-docs']), IDS.slice(0, 3));
assert.deepStrictEqual(expand(['implement']), ['implement', 'tdd', 'code-review']);
assert.deepStrictEqual(expand(['grilling']), ['grilling']);
assert.deepStrictEqual(expand(['to-spec', 'to-tickets']), ['to-spec', 'to-tickets']);
assert.deepStrictEqual(expand(['mia', 'domain-modeling', 'grill-with-docs', 'mia', 'grilling']),
  ['mia', 'domain-modeling', 'grill-with-docs', 'grilling']);
assert.deepStrictEqual(expand(['constructor', '__proto__']), ['constructor', '__proto__']);
assert.deepStrictEqual(expand(expand(['grill-with-docs'])), IDS.slice(0, 3));
for (const bad of [undefined, null, 'grilling', {}, []]) assert.deepStrictEqual(expand(bad), []);
const input = ['grill-with-docs'];
expand(input);
assert.deepStrictEqual(input, ['grill-with-docs']);

// Il percorso mostrato in Libreria deve restare allineato al pacchetto.
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../ui/library.js'), 'utf8'), { window });
const guide = JSON.parse(JSON.stringify(window.PlanciaLibrary.guide));
assert.deepStrictEqual(guide.map(g => g.id).sort(), [...IDS].sort());
assert.deepStrictEqual(guide.filter(g => g.step).map(g => [g.step, g.id]), FLOW.map((id, i) => [i + 1, id]));
for (const g of guide) {
  for (const k of ['title', 'lead', 'when', 'skip', 'example', 'expect', 'result', 'next', 'differs']) assert(g[k] && g[k].trim(), `${g.id}: ${k}`);
  assert.deepStrictEqual(g.with || [], DEPENDENCIES[g.id] || [], `supporti: ${g.id}`);
  if (!g.step) assert(DEPENDENCIES[g.used].includes(g.id), `usata da: ${g.id}`);
  for (const v of Object.values(g)) assert(!/[àèéìòù«»]/i.test(String(v)), `inglese: ${g.id}`);
  assert(g.example.endsWith('Reply in English.'), `lingua: ${g.id}`);
  assert(!g.example.startsWith('/'), `in chat un comando accumulerebbe le fasi: ${g.id}`);
  assert.strictEqual((g.example.match(/```/g) || []).length % 2, 0, g.id);
}

// I quattro difetti promessi dall'esempio di revisione ci sono davvero.
const diff = /```diff\n([\s\S]*?)```/.exec(guide.find(g => g.id === 'code-review').example)[1].replace(/^\+/gm, '');
const { placeFreed, confirmOffer } = vm.runInNewContext(diff + '\n;({ placeFreed, confirmOffer })');
assert.throws(() => placeFreed({ waiting: [] }, 0), /undefined/);
const course = { waiting: [{ member: 'Ada' }], enrolled: [] };
placeFreed(course, 0);
assert.strictEqual(course.offer.expiresAt, 7200, 'seconds instead of milliseconds');
assert(confirmOffer(course, 'Ada', 9e9), 'expiry not checked');
assert(confirmOffer(course, 'Ada', 9e9) && course.enrolled.length === 2, 'repeatable confirmation');

console.log('skill-pack: ok');
