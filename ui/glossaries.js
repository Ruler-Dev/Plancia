(() => {
  'use strict';
  let root, index, list, search, group, page = 0, data = [], all = [], loading = false;
  let scoped = false, results = [], note = {}, tokens = [], trail = [], guide = null, pending = 0;
  const selected = new Set(), count = 24;
  const get = s => root.querySelector(s);
  let shared, lang='it', field='all', sort='best';
  const display=x=>lang==='en' && x.en || x;
  const en=()=>lang==='en';
  const say=(it,eng)=>en()?eng:it;
  const collator=new Intl.Collator('it',{numeric:true,sensitivity:'base'});
  const alpha=(a,b)=>collator.compare(display(a).term,display(b).term);
  const home=x=>data[Number(x.key.split('.')[0])];
  const EXAMPLES=['come ridurre la latenza','ombre che sfarfallano','query lenta','il modello inventa le risposte','contrasto colore','race condition'];

  // Le guide e la ricerca stanno in un modulo a parte: se manca, i glossari restano consultabili.
  let helper;
  function loadGuide(){
    return helper ||= new Promise(resolve=>{
      if(window.PlanciaGlossaryGuide)return resolve(window.PlanciaGlossaryGuide);
      const s=document.createElement('script');
      s.src='glossary-guide.js';
      s.onload=()=>resolve(window.PlanciaGlossaryGuide||null);
      s.onerror=()=>{helper=null;s.remove();resolve(null);};
      document.head.append(s);
    });
  }
  // L'indice di ricerca si prepara a pause, senza fermare l'interfaccia; una ricerca lo completa subito.
  let ready = 0;
  const prepareOne=x=>{const g=home(x);guide.prepare(x,g.name+' '+(g.en?.name||''));};
  function prepareAll(){while(ready<all.length)prepareOne(all[ready++]);}
  function warm(){
    clearTimeout(pending);
    if(!guide||ready>=all.length)return;
    pending=setTimeout(()=>{const end=performance.now()+10;while(ready<all.length&&performance.now()<end)prepareOne(all[ready++]);warm();},16);
  }
  function find(query,similar){
    if(guide){
      prepareAll();
      return guide.search(query,all,{field:similar?'all':field,similar,key:all});
    }
    const q=query.trim().toLowerCase(),part=x=>(field==='name'?[x.term]:field==='def'?[x.definition]:[x.term,x.definition,x.example]).join(' ').toLowerCase();
    return {rows:all.filter(x=>part(x).includes(q)||x.en&&part(x.en).includes(q)).map(entry=>({entry,score:1})),tokens:[],note:{}};
  }
  const text=s=>guide&&tokens.length?guide.marks(s,tokens).map(p=>p.hit?'<mark>'+esc(p.text)+'</mark>':esc(p.text)).join(''):esc(s);

  function prompt(value){
    window.planciaGo('chat');
    window.dispatchEvent(new CustomEvent('plancia:prompt',{detail:{text:value}}));
  }
  function ask(){
    const query=search.value.trim();
    if(!query)return search.focus();
    const candidates=find(query,true).rows.map(r=>r.entry).filter(x=>!scoped||home(x)===group).slice(0,10);
    prompt('Quale termine tecnico corrisponde a questa descrizione? '+query+'\nConfronta le interpretazioni più plausibili, motiva la scelta e indica un criterio pratico per distinguerle. Se manca un dettaglio, chiedimelo. Distingui le ipotesi dai termini del glossario.\n'+format(candidates));
  }
  function chat(x){
    const row=display(x),d=guide?.explain(x,home(x),data,lang);
    const name=en()&&home(x).en?.name||x.group;
    if(en())return prompt('Explain '+row.term+' in '+name+' in detail. '+row.definition+'\nWork through this example, explain the mechanism and contrast it with a common misconception. '+row.example+
      (d?.contrast?'\nAlso compare it with '+d.contrast.term+': '+d.contrast.definition:'')+(d?'\nFinish with a check I can run myself. Starting point: '+d.ask:''));
    prompt('Approfondisci «' + row.term + '» in ' + name + '. ' + row.definition + '\nParti da questo esempio e sviluppalo passo dopo passo. ' + row.example+
      (d?.contrast?'\nConfrontalo con «'+d.contrast.term+'»: '+d.contrast.definition:'')+(d?'\nConcludi con una verifica che posso fare da solo. Punto di partenza: '+d.ask:''));
  }
  function catalog(refresh=false) {
    if(!shared||refresh){
      const request=api('/api/glossaries');
      shared=request;
      request.catch(()=>{if(shared===request)shared=null;});
    }
    return shared;
  }
  function mount(el) {
    root = el;
    root.innerHTML = `<header class="gl-title"><div><h2>Glossari</h2><p class="hint" id="gl-count"></p></div>
      <button class="btn ghost" data-gl="atlas">LLM Wiki ↗</button>
      <button class="btn ghost" data-gl="refresh">Aggiorna</button></header>
      <div class="gl-search"><div class="gl-box"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4.5 4.5"/></svg>
        <input type="search" autocomplete="off" spellcheck="false" placeholder="Cerca un termine o descrivi il problema" aria-label="Cerca termine, definizione o esempio" aria-describedby="gl-hint">
        <kbd aria-hidden="true">/</kbd><button class="btn ghost sm" data-gl="clear" hidden>Cancella</button></div>
      <div class="gl-options"><select aria-label="Campo di ricerca" data-field><option value="all">Tutti i campi</option><option value="name">Nome</option><option value="def">Definizione</option><option value="similar">Concetti simili</option></select>
      <select aria-label="Ordine dei risultati" data-sort><option value="best">Più pertinenti</option><option value="az">A–Z</option></select>
      <select aria-label="Lingua delle voci" data-language><option value="it">Italiano</option><option value="en">English · automatic</option><option value="both">IT + EN</option></select>
      <button class="btn sm" data-gl="ask" title="Prepara la domanda con i candidati più vicini, poi premi Invia in chat">Chiedi all’agente ↗</button></div>
      <div class="gl-tips" id="gl-hint" aria-live="polite"></div></div>
      <div class="gl-frame"><nav aria-label="Discipline"></nav><div class="gl-content">
        <header class="gl-controls"><button class="btn ghost" data-gl="all">Seleziona pagina</button>
        <button class="btn ghost" data-gl="none">Deseleziona</button><button class="btn ghost" data-gl="md">Esporta .md</button>
        <button class="btn" data-gl="skill">Crea skill</button></header>
        <div id="gl-list"></div></div></div>`;
    index = get('nav'); list = get('#gl-list'); search = get('input[type=search]');
    list.addEventListener('keydown',e=>{
      if(e.key==='Enter'&&e.target.matches('[data-gl-page]'))e.target.dispatchEvent(new Event('change',{bubbles:true}));
    });
    get('[data-language]').onchange=e=>{lang=e.target.value;page=0;render()};
    get('[data-field]').onchange=e=>{field=e.target.value;page=0;render()};
    get('[data-sort]').onchange=e=>{sort=e.target.value;page=0;render()};
    search.oninput = () => { if(!search.value.trim()) scoped=false; page = 0; trail=[]; render(); };
    search.onkeydown = e => {
      if(e.key==='Enter'&&results.length){e.preventDefault();reveal(list.querySelector('article'));}
      else if(e.key==='Escape'&&search.value){e.preventDefault();query('');}
    };
    document.addEventListener('keydown',e=>{
      if(e.key!=='/'||e.ctrlKey||e.metaKey||e.altKey||!root.classList.contains('on')||e.target.closest?.('input,textarea,select,[contenteditable]'))return;
      e.preventDefault();search.focus();search.select();
    });
    // L'evento toggle non risale: lo si ascolta in cattura, una volta sola.
    list.addEventListener('toggle',e=>{if(e.target.matches('[data-context]')&&e.target.open)fill(e.target);},true);
    root.addEventListener('change', e => {
      if(e.target.matches('[data-gl-page]')){
        page=Math.max(0,Math.floor(Number(e.target.value)||1)-1);
        render();
        get('[data-gl-page]').focus();
        return;
      }
      if (!e.target.matches('[data-entry]')) return;
      const item = itemAt(e.target.dataset.entry);
      if (e.target.checked) selected.add(item); else selected.delete(item);
      controls();
    });
    root.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.group !== undefined) {
        group = data[Number(b.dataset.group)]; page = 0; trail=[]; scoped=!!search.value.trim(); render();
        return;
      }
      if (b.dataset.query !== undefined) { query(b.dataset.query); return; }
      switch (b.dataset.gl) {
        case 'ask': ask();return;
        case 'clear': query('');return;
        case 'atlas': window.PlanciaAtlas.open(group?.id,search.value); return;
        case 'global': scoped=false; page=0; break;
        case 'refresh': load(true); return;
        case 'node': {
          const row=itemAt(b.dataset.key);
          window.PlanciaAtlas.open(row.groupId,'',row.term);
          return;
        }
        case 'go': {
          const from=b.closest('article').querySelector('[data-entry]').dataset.entry;
          trail.push({q:search.value,group,scoped,page,key:from}); go(itemAt(b.dataset.key)); return;
        }
        case 'back': {
          const x=trail.pop();
          search.value=x.q; group=x.group; scoped=x.scoped; page=x.page; render();
          reveal(cardOf(x.key));
          return;
        }
        case 'prev': --page; break;
        case 'next': ++page; break;
        case 'none': selected.clear(); break;
        case 'all': list.querySelectorAll('[data-entry]').forEach(x => selected.add(itemAt(x.dataset.entry))); break;
        case 'md': download(); return;
        case 'skill': save(b); return;
        case 'chat': chat(itemAt(b.dataset.key)); return;
        default: return;
      }
      render();
    });
  }
  function query(value){
    search.value=value; scoped=false; page=0; trail=[]; render(); search.focus();
  }
  const cardOf=key=>list.querySelector(`[data-entry="${key}"]`)?.closest('article');
  // Apre una voce collegata nel suo elenco alfabetico, con il modo di tornare indietro.
  function go(x){
    search.value=''; scoped=false; group=home(x);
    page=Math.floor([...group.entries].sort(alpha).indexOf(x)/count);
    render();
    reveal(cardOf(x.key));
  }
  function reveal(card){
    const d=card?.querySelector('[data-context]');
    if(!d)return;
    d.open=true; fill(d);
    list.scrollTop+=card.getBoundingClientRect().top-list.getBoundingClientRect().top-8;
    d.querySelector('summary').focus({preventScroll:true});
  }
  function itemAt(key) {
    const [i, j] = key.split('.').map(Number);
    return data[i].entries[j];
  }
  function controls() {
    const btn = get('[data-gl=skill]');
    btn.textContent = selected.size ? 'Crea skill · ' + int(selected.size) : 'Crea skill';
    btn.disabled = get('[data-gl=none]').disabled = !selected.size;
    get('[data-gl=md]').title = (selected.size ? 'Esporta le voci selezionate' : search.value.trim() ? 'Esporta i risultati' : 'Esporta il glossario aperto') + ' con gli approfondimenti';
  }
  const chips=items=>items.map(x=>`<button class="gl-chip" data-query="${esc(x)}">${esc(x)}</button>`).join('');
  function tips(q){
    if(!q)return '<span>Prova</span>'+chips(EXAMPLES);
    if(!results.length)return '<span>Nessuna voce trovata'+(scoped?' in questa disciplina':'')+'. Prova con meno parole, oppure chiedi all’agente.</span>'+(scoped?'<button class="gl-chip" data-gl="global">Cerca in tutte le discipline</button>':'');
    if(note.corrected)return '<span>Nessun risultato per «'+esc(q)+'». Ecco le voci per</span>'+chips([note.corrected]);
    if(note.partial)return '<span>Nessuna voce contiene tutte le parole. Ecco le più vicine'+(note.related?', cercando anche':'')+'</span>'+chips(note.related||[]);
    return '<span>'+(field==='similar'?'Somiglianza per parole in comune · IT + EN':sort==='az'?'Risultati A–Z':'Prima i nomi che corrispondono, poi definizioni ed esempi')+'</span>';
  }
  function render() {
    if (!group) return;
    const q = search.value.trim(), similar=field==='similar';
    const found=q?find(q,similar):{rows:[],tokens:[],note:{}};
    tokens=found.tokens; note=found.note;
    const counts=new Map();
    for(const {entry} of found.rows)counts.set(entry.groupId,(counts.get(entry.groupId)||0)+1);
    get('[data-gl=ask]').disabled=!q;
    get('[data-gl=clear]').hidden=!q;
    get('[data-sort]').disabled=!q;
    index.innerHTML = (q ? '<button data-gl="global" aria-pressed="'+!scoped+'">Tutte le discipline<span>'+found.rows.length+'</span></button>' : '') + data.map((g,i)=>({g,i})).sort((a,b)=>collator.compare(display(a.g).name,display(b.g).name)).map(({g,i}) => {
      const n=q?counts.get(g.id)||0:g.entries.length;
      return `<button data-group="${i}" ${n?'':'class="none" '}aria-pressed="${group === g && (!q || scoped)}">${esc(display(g).name)}<span>${n}</span></button>`;
    }).join('');
    if(q){
      const rows=found.rows.filter(r=>!scoped||r.entry.groupId===group.id);
      rows.sort((a,b)=>(sort==='az'?0:b.score-a.score)||alpha(a.entry,b.entry));
      results=rows.map(r=>r.entry);
    } else results=[...group.entries].sort(alpha);
    get('.gl-tips').innerHTML=tips(q);
    const pages = Math.max(1, Math.ceil(results.length / count));
    page = Math.max(0, Math.min(page, pages - 1));
    const back=trail.length?`<button class="btn sm" data-gl="back">← Torna a ${esc(display(itemAt(trail.at(-1).key)).term)}</button>`:'';
    list.innerHTML = `<div class="gl-nav">${back}<h3>${q ? int(results.length) + (results.length===1?' risultato':' risultati') : esc(display(group).name)}</h3>
      <button class="btn ghost sm" data-gl="prev" ${page ? '' : 'disabled'} aria-label="Pagina precedente">←</button>
      <span><input data-gl-page type="number" aria-label="Vai alla pagina" min="1" max="${pages}" value="${page+1}"> / ${pages}</span>
      <button class="btn ghost sm" data-gl="next" ${page + 1 === pages ? 'disabled' : ''} aria-label="Pagina successiva">→</button></div>
      <p class="hint">${q ? (scoped ? esc(display(group).name) : 'Ricerca su tutte le discipline') : esc(display(group).description||'')}</p><div class="gl-cards">` +
      results.slice(page*count, (page+1)*count).map(card).join('') + '</div>';
    list.scrollTop = 0;
    controls();
    // Una corrispondenza esatta si apre da sola: chi scrive il nome di un termine vuole leggerlo.
    if(q&&guide&&!page&&results.length&&!similar&&!trail.length){
      const want=guide.flat(q);
      if([results[0].term,results[0].en?.term].some(t=>t&&guide.flat(t)===want)){const d=list.querySelector('[data-context]');d.open=true;fill(d);}
    }
  }
  function card(x){
    const row=display(x),g=home(x);
    return `<article><label><input type="checkbox" data-entry="${x.key}" ${selected.has(x) ? 'checked' : ''}>
        <strong>${text(row.term)}</strong></label><p>${text(row.definition)}</p><div>${text(row.example)}</div>
        ${lang==='both'&&x.en?'<section lang="en"><b>'+text(x.en.term)+'</b><p>'+text(x.en.definition)+'</p><p>'+text(x.en.example)+'</p></section>':''}
        ${lang!=='it'&&!x.en?'<small class="gl-only">'+say('Solo in italiano','Italian only')+'</small>':''}
        <details data-context="${x.key}"><summary>${say('Approfondisci e confronta','Go deeper and compare')}</summary></details>
        <footer><small>${esc(display(g).name)}</small><button class="btn ghost sm" data-key="${x.key}" data-gl="node">LLM Wiki ↗</button><button class="btn ghost sm" data-key="${x.key}" data-gl="chat">In chat ↗</button></footer></article>`;
  }
  const link=(x,label)=>`<button class="gl-chip" data-gl="go" data-key="${x.entry.key}" title="${esc(x.definition)}">${esc(label||x.term)}</button>`;
  function fill(el){
    if(el.children.length>1)return;
    const x=itemAt(el.dataset.context);
    if(!guide){el.insertAdjacentHTML('beforeend','<p class="hint">Approfondimenti non disponibili: manca il file glossary-guide.js.</p>');return;}
    const d=guide.explain(x,home(x),data,lang),row=display(x);
    const path=(title,items,label=y=>y.term)=>items.length?`<div><h5>${title}</h5><div class="gl-links">${items.map(y=>link(y,label(y))).join('')}</div></div>`:'';
    const step=(title,body)=>`<li><b>${title}</b><p>${esc(body)}</p></li>`;
    el.insertAdjacentHTML('beforeend',`<div class="gl-deep"${en()?' lang="en"':''}>
      <p class="gl-tags"><span>${esc(d.kind)}</span><span>${say('Guida del tema','Theme guide')} · ${esc(d.theme)}</span></p>
      <div class="gl-cols"><section><h4>${say('Come usarla','How to use it')}</h4><ol>
        ${step(say('Perché conta','Why it matters'),d.why)}
        ${d.before.length?step(say('Cosa serve sapere','What to know first'),d.before.slice(0,2).map(y=>y.term+': '+y.definition).join(' ')):''}
        ${step(say('Come si applica','How to apply it'),d.how)}
        ${step(say('Come verificare','How to check'),d.check)}</ol>
        <p class="gl-warn"><b>${say('Errore comune.','Common mistake.')}</b> ${esc(d.pitfall)}</p>
        <p class="gl-ask"><b>${say('Mettiti alla prova.','Test yourself.')}</b> ${esc(d.ask)}</p></section>
      <section>${d.examples.length?`<h4>${say('Esempi collegati','Linked examples')}</h4>`+d.examples.map(y=>`<div class="gl-case">${link(y)}<small>${esc(y.why)}</small><p>${esc(y.example)}</p></div>`).join(''):''}
        ${d.contrast?`<h4>${say('Confronta','Compare')}</h4><div class="gl-vs"><div><b>${esc(row.term)}</b><p>${esc(row.definition)}</p></div><div><b>${esc(d.contrast.term)}</b><p>${esc(d.contrast.definition)}</p></div></div>`:''}</section></div>
      <div class="gl-path">${path(say('Concetti citati','Concepts mentioned'),d.before)}${path(say('Dove ritorna','Where it returns'),d.after)}${path(say('Voci vicine','Nearby entries'),d.similar)}${path(say('In altre discipline','In other disciplines'),d.twins,y=>y.group)}</div></div>`);
  }
  function format(rows,deep=false) {
    return rows.map(x => {
      const g=home(x),both=lang==='both'&&x.en;
      const part=y=>'## '+y.term+' · '+(y===x?x.group:g.en?.name||x.group)+'\n\n'+y.definition+'\n\n'+y.example;
      return (both?[x,x.en]:[display(x)]).map(part).concat(deep&&guide?guide.markdown(x,g,data,lang):[]).join('\n\n');
    }).join('\n\n');
  }
  function download() {
    if (!group) return;
    const url = URL.createObjectURL(new Blob([format(selected.size ? [...selected] : results,true)], {type:'text/markdown;charset=utf-8'}));
    const a = document.createElement('a'); a.href = url; a.download = selected.size ? 'selezione.md' : search.value.trim() ? 'risultati.md' : group.id + '.md'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function save(button) {
    const rows = [...selected];
    if (!rows.length) return;
    const text = 'Use this terminology when answering domain-specific questions.\n\n' + format(rows);
    if (text.length > 60000) return toast('Seleziona meno termini. Una skill può contenere fino a 60.000 caratteri.', true);
    button.disabled = true;
    try {
      const name = rows[0].group + ' · ' + rows[0].term + (rows.length === 1 ? '' : ' + ' + (rows.length-1));
      await api('/api/library/save', {kind:'skills', item:{name:name.slice(0,120), category:'Glossari', text}});
      window.dispatchEvent(new CustomEvent('plancia:library'));
      selected.clear(); render();
      toast('Skill salvata in Libreria. Puoi precaricarla nella chat o nel benchmark.');
    } catch (e) { toast(e.message, true); } finally { controls(); }
  }
  async function load(refresh=false) {
    if (loading) return;
    loading = true;
    try {
      const [{glossaries, warnings}, loaded] = await Promise.all([catalog(refresh), loadGuide()]);
      guide = loaded;
      if(refresh)window.dispatchEvent(new CustomEvent('plancia:glossaries'));
      const keys = new Set([...selected].map(x => x.group + '\n' + x.term));
      selected.clear(); trail=[]; clearTimeout(pending);
      data = glossaries; all = []; ready = 0;
      data.forEach((g,i) => g.entries.forEach((x,j) => {
        x.groupId = g.id; x.group = g.name; x.key = i + '.' + j;
        all.push(x);
        if (keys.has(x.group + '\n' + x.term)) selected.add(x);
      }));
      group = data.find(g => g.id === group?.id) || data[0];
      get('#gl-count').textContent = data.length + ' discipline · ' + int(all.length) + ' termini' + (warnings.length ? ' · Alcune voci non disponibili' : '');
      render();
      warm();
    } catch (e) { get('#gl-count').textContent = e.message; } finally { loading = false; }
  }
  let opened = false;
  window.PlanciaGlossaries = { mount, catalog, update(_, visible) { if (visible && !opened) { opened = true; load(); } } };
})();
