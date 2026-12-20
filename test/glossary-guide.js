'use strict';
// Approfondimenti e ricerca dei glossari, su tutte le voci e senza browser.
const assert = require('node:assert/strict');
const guide = require('../ui/glossary-guide.js');
const { glossaries: data } = require('../server/glossaries').read();

// Ogni disciplina ha temi scritti per lei, completi in entrambe le lingue.
for (const g of data) {
  const themes = guide.themes(g.id);
  assert(themes?.length >= 4, g.id + ': temi mancanti');
  for (const t of themes) for (const key of ['title', 'why', 'how', 'pitfall', 'check']) for (const lang of ['it', 'en'])
    assert(t[key][lang]?.length > 3 && !/^undefined|\|/.test(t[key][lang]), g.id + ': ' + key + ' ' + lang);
}
assert.equal(guide.disciplines.length, data.length);

// Tutte le voci: guida completa, esempi e confronti presi da voci diverse, testo davvero più ampio.
let total = 0, growth = 0;
const started = performance.now();
for (const g of data) for (const x of g.entries) {
  const d = guide.explain(x, g, data);
  total++;
  assert([d.kind, d.theme, d.why, d.how, d.pitfall, d.check, d.ask].every(Boolean), g.id + ' · ' + x.term);
  assert(d.examples.length >= 2 && d.contrast, g.id + ' · ' + x.term + ': collegamenti insufficienti');
  const linked = [...d.before, ...d.after, ...d.similar];
  assert(linked.every(y => y.entry !== x) && new Set(linked.map(y => y.entry)).size === linked.length, g.id + ' · ' + x.term + ': collegamento ripetuto');
  assert(d.twins.every(y => !g.entries.includes(y.entry)));
  growth += (d.why + d.how + d.pitfall + d.check + d.ask + d.examples.map(y => y.example).join('') + d.contrast.definition).length / (x.definition + x.example).length;
}
assert(growth / total > 3, 'approfondimenti poco più lunghi della voce');
console.log('Approfondimenti:', total, 'voci,', (growth / total).toFixed(1) + '× il testo di partenza,', Math.round(performance.now() - started), 'ms');

// Un collegamento «citata» deve essere verificabile nel testo.
const coding = data.find(g => g.id === 'coding');
const worker = { term: 'Prova', definition: 'Usa una closure per nascondere lo stato.', example: 'La closure conserva il contatore.' };
const small = { id: 'prova', name: 'Prova', entries: [worker, ...coding.entries.filter(x => /^closure$/i.test(x.term))] };
assert.equal(small.entries.length, 2);
assert.equal(guide.explain(worker, small).before[0].term, small.entries[1].term);

// Inglese: guida in inglese; se la voce non è tradotta resta leggibile in italiano.
const md = guide.markdown(coding.entries[0], coding, data, 'en');
assert.match(md, /Going deeper/); assert.doesNotMatch(md, /Approfondimento|Errore comune/);

// Documento personale: schema standard, senza inglese, descrizione o guida di disciplina.
const custom = { id: 'ricette', name: 'Ricette', entries: [
  { term: 'Roux', definition: 'Base di burro e farina per addensare.', example: 'Il roux cuoce due minuti.', related: ['Besciamella', 'Voce assente'] },
  { term: 'Besciamella', definition: 'Salsa di latte legata con roux.', example: 'La lasagna usa la besciamella.' },
  { term: 'Sale', definition: 'Cloruro di sodio.', example: 'Un pizzico.' }] };
const withCustom = [...data, custom];
for (const lang of ['it', 'en']) for (const x of custom.entries) {
  const d = guide.explain(x, custom, withCustom, lang);
  assert(d.why && d.check && !d.known);
  assert.doesNotMatch(guide.markdown(x, custom, withCustom, lang), /undefined|null/);
}
assert.equal(guide.explain(custom.entries[0], custom, withCustom).before[0].term, 'Besciamella');
assert.equal(guide.explain({ ...custom.entries[2] }, { ...custom, entries: [custom.entries[2]] }).examples.length, 0);

// Ricerca
const all = withCustom.flatMap(g => g.entries.map(x => { guide.prepare(x, g.name); return x; }));
const find = (q, o) => guide.search(q, all, { key: all, ...o });
const top = (q, n = 5) => find(q).rows.slice(0, n).map(r => r.entry.term).join(' | ');
assert.match(top('mutex', 1), /^Mutex$/i);
assert.match(top('GPU', 1), /^GPU$/);
assert.match(top('  RACE   condition ', 1), /^Race condition$/i);
assert.match(top('attenzione incrociata', 1), /^Attenzione incrociata$/i);
assert.match(top('cross-attention', 2), /Attenzione incrociata/i, 'cerca anche nei nomi inglesi');
assert.match(top('incrociata attenzione', 2), /Attenzione incrociata/i, 'l’ordine delle parole non conta');
assert.match(top('roux'), /Roux/);
assert.equal(find('mutx').note.corrected, 'mutex');
assert.match(top('deadlok', 1), /Deadlock/i);
assert.match(find('contrsto colore').note.corrected, /contrasto colore/);
assert.match(top('ombre che sfarfallano'), /shadow acne/i, 'parole comuni verso il termine tecnico');
assert.match(top('evitare duplicati quando ripeto una richiesta'), /idempoten/i);
assert.match(top('il modello inventa le risposte', 4), /allucinazion|grounding/i);
assert(find('C++').rows.length > 3 && find('C++').rows.length < 200);
assert.equal(find('qzxvkj').rows.length, 0);
assert.equal(find('').rows.length, 0);
assert.doesNotThrow(() => ['(', '[a-z', '\\', '***', '<b>', '?'].forEach(q => find(q)));
for (const { entry } of find('latenza', { field: 'name' }).rows) assert.match(guide.flat(entry.term + ' ' + (entry.en?.term || '')), /laten/);
assert(find('mutex', { field: 'def' }).rows.length > 0);
assert(find('accesso esclusivo a una risorsa condivisa', { similar: true }).rows.length > 5);
const scores = find('cache').rows.map(r => r.score);
assert.deepEqual(scores, [...scores].sort((a, b) => b - a));

// Evidenziazione: i pezzi ricompongono sempre il testo originale.
for (const s of ['Mutex e <b>lock</b>', 'àèì mutex', '']) assert.equal(guide.marks(s, ['mutex']).map(p => p.text).join(''), s);
assert(guide.marks('Il mutex protegge', ['mutex']).some(p => p.hit && p.text === 'mutex'));

// Velocità: una lettera digitata non deve bloccare la pagina.
const t = performance.now();
for (const q of ['cache', 'come ridurre la latenza', 'shader', 'indice']) find(q);
const each = (performance.now() - t) / 4;
assert(each < 400, 'ricerca lenta: ' + each.toFixed(0) + ' ms');
console.log('Ricerca: ok,', each.toFixed(0), 'ms di media su', all.length, 'voci');
