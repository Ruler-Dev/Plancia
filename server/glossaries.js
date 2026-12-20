'use strict';
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, 'glossaries');
const names = ['games', 'web', 'systems', 'inference', 'arts', 'ux', 'backend', 'worlds', 'agents', 'disegno', 'motori-fisica', 'linguaggi-programmazione'];
const normalize = s => s.normalize('NFKC').toLowerCase().replace(/[\s_–-]+/g, ' ').trim();

function read() {
  const glossaries = [], warnings = [], ids = new Set();
  for (const name of names) {
    try {
      const file = JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8').replace(/^\uFEFF/, ''));
      for (const g of file.glossaries || file) {
        if (!g.name || !g.id || ids.has(g.id) || !Array.isArray(g.entries)) throw Error('Schema non valido');
        const seen = new Set(), entries = [];
        let extra=[];
        if(!/^[a-z0-9-]+$/.test(g.id)) throw Error('ID non valido');
        try {
          const content=JSON.parse(fs.readFileSync(path.join(dir,'extra',g.id+'.json'),'utf8').replace(/^\uFEFF/,''));
          if(!Array.isArray(content)) throw Error('Schema non valido');
          extra=content;
        } catch(e) { if(e.code!=='ENOENT') warnings.push('Estensione non valida per '+g.name); }
        for (const entry of g.entries.concat(extra)) {
          const row = Array.isArray(entry) ? {term: entry[0], definition: entry[1], example: entry[2]} : entry;
          if (!row || /indica un concetto tecnico del dominio|caso concreto dell.area|scenario tipico\.$/i.test(row.definition + ' ' + row.example)) {
            warnings.push('Voce generica in ' + g.name);
            continue;
          }
          if (![row.term, row.definition, row.example].every(s => typeof s === 'string' && s.trim())) {
            warnings.push('Voce incompleta in ' + g.name);
            continue;
          }
          const key = normalize(row.term);
          if (seen.has(key)) { warnings.push(g.name + ' · duplicato ' + row.term); continue; }
          seen.add(key);
          entries.push({ term: row.term.trim(), definition: row.definition.trim(), example: row.example.trim() });
        }
        ids.add(g.id);
        const group={ id:g.id, name:g.name, description:g.description, entries };
        try {
          const [name,description,translated]=JSON.parse(fs.readFileSync(path.join(dir,'en',g.id+'.json'),'utf8'));
          group.en={name,description};
          const map=new Map(translated.map(([source,term,definition,example])=>[source,{term,definition,example}]));
          for(const row of entries) if(map.has(row.term))row.en=map.get(row.term);
        } catch(e){if(e.code!=='ENOENT')warnings.push('English · '+g.name);}
        glossaries.push(group);
      }
    } catch { warnings.push('Dati non disponibili per ' + name); }
  }
  return { glossaries, warnings };
}
module.exports = { read };
