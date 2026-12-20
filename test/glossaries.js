'use strict';
const assert = require('node:assert/strict');
const { glossaries, warnings } = require('../server/glossaries').read();
const norm = s => s.normalize('NFKC').toLowerCase().replace(/[\s_–-]+/g,' ').trim();
const minimum=process.argv.includes('--full')?1000:200;
const issues = new Set(warnings);
let terms = 0;
const topics = new Map();
for (const g of glossaries) {
  const count = g.entries.length;
  console.log(g.id,count);
  terms += count;
  const previews = {'motori-fisica':440, 'linguaggi-programmazione':476, 'disegno-illustrazione':611};
  if(count < (previews[g.id] ?? minimum)) issues.add(g.name + ' contiene solo ' + count + ' termini.');
  const set = new Set();
  for(const field of ['definition', 'example']){
    const sentences = new Map();
    for(const entry of g.entries) {
      const term = norm(entry.term);
      set.add(term);
      const text = norm(entry[field]).replaceAll(term,'<termine>');
      if(text==='<'+'termine>' || text.length<8 || /lorem ipsum|^da definire\b|esempio generico|concetto tecnico dell.area/i.test(text))
        issues.add(g.id+' · '+term+' · '+field+' incompleto');
      sentences.set(text,(sentences.get(text)||0)+1);
    }
    for (const [pattern,n] of sentences) if(n>=3) issues.add(g.id+' · '+field+' ripetuto '+n+' volte · '+pattern.slice(0,100));
  }
  for(const [id,other] of topics) {
    const overlap = [...set].filter(t=>other.has(t)).length;
    if(overlap > Math.min(other.size,set.size)*0.4) issues.add(g.id+' e '+id+' condividono '+overlap+' termini');
  }
  topics.set(g.id,set);
  assert.equal(set.size,count);
}
console.log(glossaries.length,'glossari,',terms,'voci');
if (issues.size) { console.error([...issues].slice(0,30).join('\n'));process.exitCode=1; }
assert.equal(glossaries.length,30);
