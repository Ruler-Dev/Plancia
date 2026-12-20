'use strict';
(() => {
  const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s_–-]+/g,' ').trim();
  const tokens=s=>norm(s).match(/[\p{L}\p{N}+#]+/gu)||[];
  const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  // Indexes whole labels and never infers links from proximity alone.
  // English is what people read. The source term stays the stable ID and still matches.
  async function index(data,skills,deps,stale=()=>false){
    const nodes=[],groups=[],terms=[],abilities=[];
    const source=new Map(),english=new Map();
    function add(kind,id,label,text){
      const n={kind,id,label,text,key:nodes.length,lower:norm(label),links:new Map()}; nodes.push(n);return n;
    }
    function pair(a,b,reason,reverse=reason){
      if(a&&b&&a!==b&&!a.links.has(b)){a.links.set(b,reason);b.links.set(a,reverse);}
    }
    function learn(lookup,label,t){
      const words=tokens(label);
      if(words.join('').length<3)return;
      let branch=lookup;
      for(const word of words){
        if(!branch.has(word))branch.set(word,new Map());
        branch=branch.get(word);
      }
      if(!branch.has(null))branch.set(null,[]);
      branch.get(null).push(t);
    }
    for(const g of data){
      const p=add(0,g.id,g.en?.name||g.name,g.en?.description||g.description||'');groups.push(p);
      p.source=g.name;p.sourceLower=norm(g.name);p.search=p.lower+' '+p.sourceLower;
      if(g.en)p.it={term:g.name,definition:g.description||''};
      p.terms=g.entries.map(e=>{
        const shown=e.en||e,t=add(1,g.id+'/'+e.term,shown.term,shown.definition);
        t.example=shown.example;t.source=e.term;t.sourceLower=norm(e.term);
        if(e.en)t.it={term:e.term,definition:e.definition,example:e.example};
        t.search=norm([e.term,e.definition,e.en?.term,e.en?.definition].join(' '));
        t.parent=p;t.related=e.related;t.sources=e.sources;terms.push(t);
        learn(source,e.term,t);learn(english,shown.term,t);
        return t;
      });
      if(stale())return null;
      await pause();
    }
    for(const s of skills) abilities.push(add(2,s.id,s.name,s.text));
    for(const a of abilities)for(const id of Object.hasOwn(deps,a.id)?deps[a.id]:[])
      pair(a,abilities.find(b=>b.id===id),'Requires','Required by');
    const all=[...abilities,...terms];
    // Everyday words such as “only” or “all” are also entry names: in English running text they cite nothing.
    const common=Math.max(40,all.length*.01);
    for(const lookup of [source,english]){
      const frequency=new Map();
      for(const node of all){
        const n=lookup===source&&node.it||node;
        for(const word of new Set(tokens((n.text??n.definition)+' '+(n.example||'')))){
          if(lookup.has(word))frequency.set(word,(frequency.get(word)||0)+1);
        }
      }
      for(const [word,branch] of lookup)if(frequency.get(word)>common)branch.delete(null);
    }
    // Source text first, so its links keep their direction; English text then adds its own.
    for(const native of [true,false])for(let i=0;i<all.length;i++){
      const n=all[i],read=native&&n.it||n,w=tokens((read.text??read.definition)+' '+(read.example||''));
      const name=x=>native?x.sourceLower??x.lower:x.lower;
      for(let j=0;j<w.length;j++){
        let branch=native?source:english;
        for(let k=j;k<w.length;k++){
          branch=branch.get(w[k]);
          if(!branch)break;
          const entries=branch.get(null);
          if(entries)for(const b of entries)if(name(n)!==name(b))pair(n,b,'Cites','Cited by');
        }
      }
      if(i%400===399){if(stale())return null;await pause();}
    }
    // Links declared by document entries, only towards existing terms and in either language.
    const linked=terms.filter(t=>t.related?.length);
    if(linked.length){
      const byName=new Map();
      for(const t of terms)for(const name of new Set([t.sourceLower,t.lower])){if(!byName.has(name))byName.set(name,[]);byName.get(name).push(t);}
      for(const t of linked)for(const name of t.related){
        const found=byName.get(norm(name))||[];
        pair(t,found.find(b=>b.parent===t.parent)||found[0],'Linked to');
      }
    }
    for(const group of groups)group.sample=group.terms.slice().sort((a,b)=>b.links.size-a.links.size).slice(0,48);
    return {nodes,terms,groups,abilities};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={norm,index};
  else window.PlanciaIndex={norm,index};
})();
