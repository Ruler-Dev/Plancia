'use strict';
(() => {
  const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s_–-]+/g,' ').trim();
  const tokens=s=>norm(s).match(/[\p{L}\p{N}+#]+/gu)||[];
  const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  // Indicizza etichette intere. Non inferisce dipendenze dalla sola vicinanza.
  async function index(data,skills,deps,stale=()=>false){
    const nodes=[],groups=[],terms=[],abilities=[],lookup=new Map();
    function add(kind,id,label,text){
      const n={kind,id,label,text,key:nodes.length,lower:norm(label),links:new Map()}; nodes.push(n);return n;
    }
    function pair(a,b,reason,reverse=reason){
      if(a&&b&&a!==b&&!a.links.has(b)){a.links.set(b,reason);b.links.set(a,reverse);}
    }
    for(const g of data){
      const p=add(0,g.id,g.name,g.description);groups.push(p);
      p.terms=g.entries.map(e=>{
        const t=add(1,g.id+'/'+e.term,e.term,e.definition);t.example=e.example;t.en=e.en;t.search=norm([e.term,e.definition,e.en?.term,e.en?.definition].join(' '));t.parent=p;t.related=e.related;t.sources=e.sources;terms.push(t);
        const words=tokens(e.term);
        if(words.length&&words.join('').length>=3){
          let branch=lookup;
          for(const word of words){
            if(!branch.has(word))branch.set(word,new Map());
            branch=branch.get(word);
          }
          if(!branch.has(null))branch.set(null,[]);
          branch.get(null).push(t);
        }
        return t;
      });
      if(stale())return null;
      await pause();
    }
    for(const s of skills) abilities.push(add(2,s.id,s.name,s.text));
    for(const a of abilities)for(const id of Object.hasOwn(deps,a.id)?deps[a.id]:[])
      pair(a,abilities.find(b=>b.id===id),'Richiede','Richiesta da');
    const all=[...abilities,...terms];
    for(let i=0;i<all.length;i++){
      const n=all[i],w=tokens(n.text+' '+(n.example||''));
      for(let j=0;j<w.length;j++){
        let branch=lookup;
        for(let k=j;k<w.length;k++){
          branch=branch.get(w[k]);
          if(!branch)break;
          const entries=branch.get(null);
          if(entries)for(const b of entries)if(n.lower!==b.lower)pair(n,b,'Cita','Citato da');
        }
      }
      if(i%400===399){if(stale())return null;await pause();}
    }
    // Collegamenti dichiarati dalle voci nate dai documenti: solo verso termini esistenti.
    const linked=terms.filter(t=>t.related?.length);
    if(linked.length){
      const byName=new Map();
      for(const t of terms){if(!byName.has(t.lower))byName.set(t.lower,[]);byName.get(t.lower).push(t);}
      for(const t of linked)for(const name of t.related){
        const found=byName.get(norm(name))||[];
        pair(t,found.find(b=>b.parent===t.parent)||found[0],'Collegata a');
      }
    }
    for(const group of groups)group.sample=group.terms.slice().sort((a,b)=>b.links.size-a.links.size).slice(0,48);
    return {nodes,terms,groups,abilities};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={norm,index};
  else window.PlanciaIndex={norm,index};
})();
