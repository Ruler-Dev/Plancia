'use strict';
(() => {
  const tones=['var(--wiki-a)','var(--wiki-b)','var(--wiki-skill)'];
  const names=['Disciplina','Termine','Skill'];
  const {norm,index}=window.PlanciaIndex;
  let root,side,input,back,graph,active=false,loading=false,dirty=true;
  let focus=null,targets=[],history=[],page=0,queued,view,docs;
  const step=36;
  const q=s=>root.querySelector(s);
  function mount(el) {
    root=el;
    el.innerHTML='<header class="atlas-head"><h2>LLM Wiki</h2>'+
      '<input type="search" aria-label="Cerca un nodo" placeholder="Cerca termini, discipline e skill"><button type="button" class="btn wiki-docs-open">Documenti</button></header>'+
      '<div class="atlas-body"><div class="atlas-field"><canvas tabindex="0" aria-label="Trascina per ruotare, Maiusc e trascina per spostarti. Usa le frecce, Spazio per la pausa, + e − per lo zoom. Nodi accessibili anche nella lista."></canvas>'+
      '<div class="atlas-tools"><button data-at="back" class="btn sm" aria-label="Indietro">←</button><button data-at="home" class="btn sm">Tutta la rete</button>'+
      '<button data-at="minus" class="btn sm" aria-label="Riduci">−</button><button data-at="plus" class="btn sm" aria-label="Ingrandisci">+</button>'+
      '<button data-at="reset" class="btn sm" aria-label="Centra" title="Centra">◎</button>'+
      '<button data-at="pause" class="btn sm"></button><button data-at="expand" class="btn sm" aria-expanded="false">Espandi</button></div>'+
      '<div class="wiki-tip" hidden><b></b><small></small></div>'+
      '<div class="atlas-legend">'+names.map((n,i)=>'<span><i style="--dot:'+tones[i]+'"></i>'+n+'</span>').join('')+'<span class="wiki-count"></span></div></div>'+
      '<section class="atlas-side" aria-label="Dettagli e collegamenti">Indicizzazione…</section></div>';
    docs=documents(el);
    side=q('.atlas-side'); input=q('input');back=q('[data-at=back]');
    input.oninput=()=>{page=0;show();};
    input.onkeydown=e=>{if(e.key==='Enter'&&targets[0]&&norm(input.value))go(targets[0]);};
    view=window.PlanciaCortex(el,node=>{
      if(el.classList.contains('wiki-wide'))q('[data-at=expand]').click();
      go(node);
    });
    const trace=e=>{
      const row=e.target.closest('[data-node]');
      view.highlight(row?graph.nodes[+row.dataset.node]:null);
    };
    side.addEventListener('pointerover',trace);
    side.addEventListener('focusin',trace);
    side.onpointerleave=side.onfocusout=()=>view.highlight(null);
    root.onclick=e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled||!graph)return;
      if(b.dataset.node!==undefined){go(graph.nodes[Number(b.dataset.node)]);return;}
      switch(b.dataset.at){
        case 'home':go(null);break;
        case 'back':{
          const previous=history.pop();
          if(previous){focus=previous.focus;input.value=previous.text;page=previous.page;show(previous.camera);}
          break;
        }
        case 'next':page++;show();break;
        case 'prev':page--;show();break;
        case 'chat':
          window.planciaGo('chat');
          window.dispatchEvent(new CustomEvent('plancia:prompt',{detail:{text:'Spiegami «'+focus.label+'» nel contesto di '+focus.parent.label+'. '+focus.text+'\nApprofondisci questo esempio. '+focus.example}}));
          break;
        case 'use':{
          try{
            const raw=JSON.parse(localStorage.getItem('plancia.skillIds')||'[]');
            const selected=new Set(Array.isArray(raw)?raw:[]);selected.add(focus.id);
            localStorage.setItem('plancia.skillIds',JSON.stringify([...selected]));
            window.dispatchEvent(new CustomEvent('plancia:library',{detail:{selectionOnly:true}}));toast('Skill precaricata per chat e benchmark');
          }catch{toast('Salvataggio delle skill non disponibile',true);}
          break;
        }
      }
    };
    const invalidate=()=>{dirty=true;if(active)load();};
    window.addEventListener('plancia:library',e=>{if(!e.detail?.selectionOnly)invalidate();});
    window.addEventListener('plancia:glossaries',invalidate);
  }
  async function load(){
    if(loading)return;
    loading=true;dirty=false;
    let failed=false;
    try{
      const refresh=!graph&&await docs.first();
      const [a,b]=await Promise.all([window.PlanciaGlossaries.catalog(refresh),api('/api/library')]);
      const next=await index(a.glossaries,b.skills,a.dependencies||{},()=>dirty||!active);
      if(!next||dirty||!active){dirty=true;return;}
      const camera=graph&&view.camera();
      graph=next;history=[];
      focus=next.nodes.find(n=>n.kind===focus?.kind&&n.id===focus.id)||null;
      if(queued)resolveOpen();else show(camera);
    }catch{
      side.textContent='LLM Wiki non disponibile. Riapri la scheda per riprovare.';
      failed=true;dirty=true;
    }finally{
      loading=false;
      if(dirty&&active&&!failed)load();
    }
  }
  function open(id,text='',term=''){
    queued={id,text,term};window.planciaGo('atlante');
    if(graph&&!loading&&!dirty)resolveOpen();
  }
  function resolveOpen(){
    const {id,text,term}=queued;
    queued=null;
    const group=graph.groups.find(n=>n.id===id);
    const target=term&&group?.terms.find(n=>n.label===term);
    go(target||group||null,target?'':term||text);
  }
  function go(n,text=''){
    if(focus!==n||input.value!==text||page){
      history.push({focus,text:input.value,page,camera:view.camera()});
      if(history.length>60)history.shift();
    }
    focus=n;input.value=text;page=0;show();
  }
  function show(previousCamera){
    if(!graph)return;
    const search=norm(input.value),{terms,nodes,groups,abilities}=graph;
    const row=(n,why)=>'<button class="atlas-node" data-kind="'+n.kind+'" data-node="'+n.key+'"><i style="--dot:'+tones[n.kind]+'"></i>'+esc(n.label)+'<small>'+esc(why)+'</small></button>';
    let detail='',title='',items=[];
    if(search){
      const found=nodes.filter(n=>(n.search||n.lower).includes(search)).sort((a,b)=>Number(b.lower.startsWith(search))-Number(a.lower.startsWith(search))||a.label.length-b.label.length);
      title=int(found.length)+' risultati';items=found;
    }else if(!focus){
      title='Indice generale';
      detail='<div class="wiki-stats">'+[[terms.length,'termini'],[groups.length,'discipline'],[abilities.length,'skill']].map(([n,label])=>'<div><strong>'+int(n)+'</strong>'+label+'</div>').join('')+'</div>'+
        '<p class="hint">Apri una disciplina per vedere tutti i termini. La mappa iniziale ne mostra fino a 48 per disciplina.</p>';
      items=[...groups,...abilities];
    }else{
      title=focus.label;
      detail='<p>'+esc(focus.text.slice(0,480))+(focus.text.length>480?'…':'')+'</p>';
      if(focus.kind===1)detail+='<p class="example">'+esc(focus.example)+'</p><button class="btn sm primary" data-at="chat">Approfondisci in chat</button>'+row(focus.parent,'Disciplina');
      if(focus.kind===2)detail+='<button class="btn sm primary" data-at="use">Precarica skill</button>';
      if(focus.sources?.length)detail+='<div class="wiki-sources"><b>Fonti</b>'+focus.sources.map(s=>'<span>'+esc(s.name)+(s.at?.length?' · '+esc(s.at.join(', ')):'')+'</span>').join('')+'</div>';
      if(focus.en)detail+='<details><summary>English</summary><b>'+esc(focus.en.term)+'</b><p>'+esc(focus.en.definition)+'</p><p>'+esc(focus.en.example)+'</p></details>';
      items=focus.terms?[...focus.terms].sort((a,b)=>a.label.localeCompare(b.label,"it",{numeric:true})):[...focus.links.keys()].sort((a,b)=>b.kind-a.kind||a.label.localeCompare(b.label,'it'));
      detail+='<h4>'+int(items.length)+(focus.terms?' termini':' riferimenti testuali e dipendenze')+'</h4>';
    }
    const perPage=(!focus&&!search)?Math.max(step,items.length):step;
    const pages=Math.max(1,Math.ceil(items.length/perPage));page=Math.max(0,Math.min(page,pages-1));
    targets=items.slice(page*perPage,(page+1)*perPage);
    const pager=pages>1?'<div class="row"><button data-at="prev" class="btn sm" '+(!page?'disabled':'')+'>←</button> '+(page+1)+' / '+pages+' <button data-at="next" class="btn sm" '+(page+1===pages?'disabled':'')+'>→</button></div>':'';
    side.innerHTML='<div class="nn-kicker">'+(search?'Cerca':focus?names[focus.kind]:'Catalogo')+'</div><h3>'+esc(title)+'</h3>'+detail+pager+
      targets.map(n=>row(n,(!search&&focus?.links.get(n))||n.parent?.label||(n.terms?int(n.terms.length):'Skill'))).join('');
    side.scrollTop=0; back.disabled=!history.length;
    view.set(window.PlanciaWikiLayout.layout(graph,search?null:focus,targets,!search&&!focus),previousCamera);
  }
  // Documenti: caricamento, avanzamento e cartella Markdown. L'elaborazione avviene sul server.
  function documents(el){
    const dialog=document.createElement('dialog');
    dialog.className='wiki-docs';dialog.setAttribute('aria-label','Documenti della Wiki');
    dialog.innerHTML='<header><h3>Documenti della Wiki</h3><button type="button" class="btn ghost" data-wd="close" aria-label="Chiudi">✕</button></header>'+
      '<p class="hint">Il modello attivo legge i documenti e crea voci in italiano e in inglese, collegate alla rete e con la fonte indicata.</p>'+
      '<div class="wiki-drop"><input type="file" multiple accept=".txt,.md,.markdown,.pdf" hidden><button type="button" class="btn primary" data-wd="pick">Scegli documenti</button><span>oppure trascinali qui. Testo, Markdown o PDF fino a 25 MB.</span></div>'+
      '<div class="wiki-queue"><p role="status"></p><button type="button" class="btn sm" data-wd="pause" hidden>Metti in pausa</button><button type="button" class="btn sm" data-wd="resume" hidden>Riprendi</button></div>'+
      '<ul></ul>'+
      '<section><h4>Cartella Markdown</h4><p class="hint">Usala come cartella di lavoro in Pi, OpenCode, T3 o Orca. Le modifiche ai file compaiono nella rete.</p>'+
      '<div class="wiki-folder"><input type="text" readonly aria-label="Percorso della cartella"><button type="button" class="btn" data-wd="copy">Copia percorso</button><button type="button" class="btn" data-wd="open">Apri in Explorer</button></div></section>';
    el.append(dialog);
    const g=s=>dialog.querySelector(s);
    const file=g('input[type=file]'),list=g('ul'),status=g('[role=status]'),folder=g('.wiki-folder input');
    const opener=el.querySelector('.wiki-docs-open');
    let state=null,seen,sending='',polling=null,last=0,drawn='',armed='';
    const labels={queued:'In coda',processing:'In elaborazione',done:'Completato',error:'Errore',paused:'In pausa'};
    const waits={modello:'In attesa: avvia un modello dalla scheda Modelli.',benchmark:'In attesa: riprende alla fine del benchmark.',chat:'In attesa: riprende alla fine della risposta in chat.'};
    function render(){
      if(!state?.docs)return;
      const todo=state.docs.filter(d=>d.status==='queued'||d.status==='processing').length;
      opener.textContent=todo?'Documenti · '+int(todo)+' da elaborare':'Documenti';
      status.textContent=sending||(state.running?'Il modello sta aggiornando la Wiki.':waits[state.waiting]||(todo?'In coda.':state.docs.length?int(state.entries)+' voci in '+int(state.disciplines)+' discipline personali.':'Nessun documento caricato.'));
      if(!sending&&state.warnings?.length)status.textContent+=' File non leggibili: '+state.warnings.join('; ');
      g('[data-wd=pause]').hidden=!todo;
      g('[data-wd=resume]').hidden=!state.docs.some(d=>d.status==='paused');
      if(folder.value!==state.folder)folder.value=state.folder;
      const html=state.docs.map(d=>'<li><div><b>'+esc(d.name)+'</b><small class="'+(d.status==='error'?'bad':'')+'">'+labels[d.status]+
        (d.parts>1&&d.status!=='done'?' · '+int(d.next)+' di '+int(d.parts)+' parti':'')+(d.entries?' · '+int(d.entries)+' voci':'')+(d.error?' · '+esc(d.error):'')+'</small>'+
        (d.status==='processing'?'<progress max="'+d.parts+'" value="'+d.next+'"></progress>':'')+'</div>'+
        (d.status==='error'?'<button type="button" class="btn sm" data-wd="retry" data-id="'+d.id+'">Riprova</button>':'')+
        '<button type="button" class="btn sm ghost" data-wd="remove" data-id="'+d.id+'" '+(d.status==='processing'?'disabled':'')+'>'+(armed===d.id?'Conferma rimozione':'Rimuovi')+'</button></li>').join('');
      // Un elenco identico non si ridisegna: il fuoco e i clic restano al loro posto.
      if(html!==drawn){
        const held=list.contains(document.activeElement)?document.activeElement.dataset:null;
        list.innerHTML=drawn=html;
        if(held)list.querySelector('[data-wd="'+held.wd+'"][data-id="'+held.id+'"]')?.focus();
      }
    }
    async function read(){
      const next=await api('/api/wiki');
      last=Date.now();state=next;render();
      return next;
    }
    async function sync(){
      if(polling)return polling;
      polling=(async()=>{
        const before=state?.running,next=await read();
        // La rete si reindicizza a documento concluso, non a ogni parte.
        if(next.revision&&(seen===undefined?next.entries>0:next.revision!==seen)&&(!next.running||(before&&next.running!==before))){
          await window.PlanciaGlossaries.catalog(true);
          seen=next.revision;
          window.dispatchEvent(new CustomEvent('plancia:glossaries'));
        }
      })().finally(()=>{polling=null;});
      return polling;
    }
    const base64=blob=>new Promise((resolve,reject)=>{
      const r=new FileReader();
      r.onload=()=>resolve(r.result.slice(r.result.indexOf(',')+1));r.onerror=()=>reject(Error('File non leggibile.'));
      r.readAsDataURL(blob);
    });
    async function send(files){
      if(sending||!files.length)return;
      const step=900000;
      for(const [i,f] of files.entries()){
        try{
          sending='Caricamento di '+f.name+(files.length>1?' ('+(i+1)+' di '+files.length+')':'')+'…';render();
          const {upload}=await api('/api/wiki/upload',{name:f.name,size:f.size});
          for(let offset=0;offset<f.size;offset+=step)
            await api('/api/wiki/upload',{upload,offset,data:await base64(f.slice(offset,offset+step))});
        }catch(e){toast(f.name+' · '+e.message,true);}
      }
      sending='';
      await sync().catch(()=>{});render();
    }
    function copy(){
      folder.focus();folder.select();
      // L'app nega i permessi del browser: la copia classica funziona senza chiederne.
      const copied=document.execCommand('copy')?Promise.resolve():navigator.clipboard.writeText(folder.value);
      return copied.then(()=>toast('Percorso copiato'),()=>toast('Copia non riuscita: il percorso è selezionato, premi Ctrl+C.',true));
    }
    opener.onclick=()=>{armed='';dialog.showModal();sync().catch(e=>toast(e.message,true));};
    dialog.onclick=async e=>{
      if(e.target===dialog){dialog.close();return;}
      const b=e.target.closest('[data-wd]');
      if(!b)return;
      const action=b.dataset.wd,id=b.dataset.id;
      if(action==='close')return dialog.close();
      if(action==='pick')return file.click();
      if(action==='copy')return copy();
      if(action==='remove'&&armed!==id){armed=id;render();return;}
      armed='';
      try{
        if(action==='retry')await api('/api/wiki/resume',{id});
        else await api('/api/wiki/'+action,id?{id}:{});
        if(action!=='open')await read();
        sync().catch(()=>{});
      }catch(err){toast(err.message,true);}
    };
    file.onchange=()=>{send([...file.files]);file.value='';};
    const drop=g('.wiki-drop');
    const hasFiles=e=>[...e.dataTransfer?.types||[]].includes('Files');
    el.addEventListener('dragover',e=>{if(hasFiles(e)){e.preventDefault();drop.classList.add('over');}});
    el.addEventListener('dragleave',()=>drop.classList.remove('over'));
    el.addEventListener('drop',e=>{
      if(!hasFiles(e))return;
      e.preventDefault();drop.classList.remove('over');
      const files=[...e.dataTransfer.files];
      if(!dialog.open)dialog.showModal();
      send(files);
    });
    return {
      // Alla prima apertura il catalogo può essere già in memoria da un'altra scheda.
      async first(){
        try{const next=await read();seen=next.revision;return next.entries>0;}catch{return false;}
      },
      update(visible){
        const open=state?.docs?.some(d=>d.status==='queued'||d.status==='processing');
        if((visible&&graph||open)&&!document.hidden&&Date.now()-last>(open||dialog.open?2000:6000)){last=Date.now();sync().catch(()=>{});}
      }
    };
  }
  window.PlanciaAtlas={mount,open,update(state,visible){
    const entering=visible&&!active;active=visible;
    view.update(visible,!!state?.benchBusy);
    docs.update(visible);
    if(entering&&dirty)load();
  }};
})();
