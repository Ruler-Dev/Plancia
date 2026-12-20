'use strict';
// Traduzioni inglesi dei glossari: stesse chiavi dell'italiano e nessuna delle anomalie già corrette.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { glossaries, warnings } = require('../server/glossaries').read();

assert.deepEqual(warnings, []);
const dir = path.join(__dirname, '..', 'server', 'glossaries', 'en');
const issues = [];
let rows = 0;
const numbers = s => (s.match(/\d+(?:[.,]\d+)*/g) || []).map(n => n.replace(/[.,]/g, '')).filter(n => n.length > 1);
const upper = s => [...new Set(s.match(/\b[A-Z][A-Z0-9]{2,}\b/g) || [])];
const lost = { numbers: 0, acronyms: 0 };
for (const g of glossaries) {
  const file = path.join(dir, g.id + '.json');
  assert(fs.existsSync(file), g.id + ': manca la traduzione inglese');
  const [name, description, list] = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert(name && description, g.id + ': nome e descrizione inglesi');
  assert.equal(new Set(list.map(x => x[0])).size, list.length, g.id + ': chiavi ripetute');
  assert.deepEqual(new Set(list.map(x => x[0])), new Set(g.entries.map(x => x.term)), g.id + ': chiavi diverse dai termini italiani');
  for (const x of g.entries) {
    rows++;
    assert([x.en.term, x.en.definition, x.en.example].every(s => typeof s === 'string' && s.trim()), g.id + ': campo vuoto in ' + x.term);
    for (const key of ['term', 'definition', 'example']) {
      const it = x[key], en = x.en[key], at = g.id + ' · ' + x.term + ' · ' + key + ': ';
      if (/♪|\uFFFD|I'm sorry|Fuck/.test(en) || /\bthe Commission\b/i.test(en) && !/commissione/i.test(it)) issues.push(at + 'testo estraneo');
      const loop = en.match(/\b(\w{3,})(?:[ ,]+\1\b){2,}/i);
      if (loop && !new RegExp(loop[1] + '\\W+' + loop[1], 'i').test(it)) issues.push(at + 'ripetizione «' + loop[0] + '»');
      if (en.length > 60 && en.length > it.length * 2.6) issues.push(at + 'molto più lungo della fonte');
      if (key !== 'example' && en === it && /\b(?:della|delle|degli|nella|che|sono|con una)\b/i.test(it)) issues.push(at + 'rimasto in italiano');
      const n = numbers(en);
      if (numbers(it).some(v => !n.includes(v))) lost.numbers++;
      if (upper(it).some(v => !en.includes(v) && !/^(?:ONU|IVA|USA|OMS|PMI|IIA|AIA)$/.test(v))) lost.acronyms++;
    }
  }
}
assert.deepEqual(issues, []);
// Pochi casi legittimi: numeri scritti in lettere, sigle tradotte, parole italiane gridate negli esempi.
assert(lost.numbers === 0, 'numeri persi nelle traduzioni: ' + lost.numbers);
assert(lost.acronyms === 0, 'sigle perse nelle traduzioni: ' + lost.acronyms);

// Termini che la traduzione automatica sbagliava: servono da sentinella se i file vengono rigenerati.
const en = (id, term) => glossaries.find(g => g.id === id).entries.find(x => x.term === term).en;
for (const [id, term, expected] of [
  ['inferenza-llm', 'Blocco in testa alla coda', /^head-of-line blocking$/i],
  ['benchmark-e-profilazione', 'Cache fredda', /^cold cache$/i],
  ['audio-interattivo', 'Tutti', /^Tutti$/],
  ['sviluppo-videogiochi', 'Code review', /^code review$/i], ['cyber-difensivo', 'Data loss prevention', /^data loss prevention$/i],
  ['tipografia', 'Tabella GPOS (Glyph Positioning)', /GPOS/], ['reti-informatiche', 'Tabella CAM (MAC address table)', /CAM/],
  ['sistemi-operativi', 'Kernel monolitico', /monolithic/i], ['visualizzazione-dati', 'rosa dei venti', /wind rose/i],
  ['inferenza-llm', 'Attenzione incrociata', /cross-attention/i], ['inferenza-llm', 'Interruttore di circuito', /circuit breaker/i],
  ['modellazione-3d', 'Guscio', /shell/i], ['grafica-per-videogiochi', 'Inquadratura', /framing/i],
]) assert.match(en(id, term).term, expected, id + ' · ' + term);
assert.match(en('coding', 'BigInt').example, /18446744073709551616n/);
assert(!JSON.stringify(glossaries.map(g => g.en)).match(/armor and bones|accident response|tyranny/));
console.log('Inglese:', rows, 'voci, chiavi identiche;', lost.numbers, 'numeri e', lost.acronyms, 'sigle da controllare a mano');
