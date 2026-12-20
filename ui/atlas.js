'use strict';
(() => {
  const tones=['var(--wiki-a)','var(--wiki-b)','var(--wiki-skill)'];
  const names=['Discipline','Term','Skill'];
  const {norm,index}=window.PlanciaIndex;
  let root,side,input,back,graph,active=false,loading=false,dirty=true;
  let focus=null,targets=[],history=[],page=0,queued,view,docs;
  let space='', selector, epoch=0;
  const scoped=(route,id=space)=>route+'?space='+encodeURIComponent(id);
  const step=36;
  const q=s=>root.querySelector(s);
  function mount(el) {
    root=el;
    el.innerHTML='<header class="atlas-head"><h2>LLM Wiki</h2><select aria-label="Wiki space" class="wiki-space"><option value="">Glossary</option><option value="personal">Personal</option></select><button class="btn" data-new-wiki>+ New Wiki</button>'+
      '<input type="search" aria-label="Search for a node" placeholder="Search terms, disciplines and skills"><button type="button" class="btn wiki-docs-open">My documents</button></header>'+
      '<div class="atlas-body"><div class="atlas-field"><canvas tabindex="0" aria-label="Drag to rotate, Shift-drag to pan. Use the arrow keys to rotate, Space to pause, + and − to zoom. Every node is also available in the list."></canvas>'+
      '<div class="atlas-tools"><button data-at="back" class="btn sm" aria-label="Back">←</button><button data-at="home" class="btn sm">Full network</button>'+
      '<button data-at="minus" class="btn sm" aria-label="Zoom out">−</button><button data-at="plus" class="btn sm" aria-label="Zoom in">+</button>'+
      '<button data-at="reset" class="btn sm" aria-label="Reset view" title="Reset view">◎</button>'+
      '<button data-at="pause" class="btn sm"></button><button data-at="expand" class="btn sm" aria-expanded="false">Expand</button></div>'+
      '<div class="wiki-tip" hidden><b></b><small></small></div>'+
      '<div class="atlas-legend">'+names.map((n,i)=>'<span><i style="--dot:'+tones[i]+'"></i>'+n+'</span>').join('')+'<span class="wiki-count"></span></div></div>'+
      '<section class="atlas-side" aria-label="Details and links">Indexing…</section></div>';
    selector=q('.wiki-space');
    const create=document.createElement('dialog');
    create.className='wiki-docs wiki-create';
    create.innerHTML='<form><h3>New document Wiki</h3><p class="hint">A separate map, upload queue and Markdown folder. Only documents you add here will appear on this map.</p><label>Wiki name<input required maxlength="64" placeholder="Game design notes" autocomplete="off"></label><p role="alert"></p><footer><button type="button" class="btn">Cancel</button><button class="btn primary">Create Wiki</button></footer></form>';
    el.append(create);
    q('[data-new-wiki]').onclick=()=>{create.querySelector('form').reset();create.querySelector('[role=alert]').textContent='';create.showModal();};
    create.querySelector('button').onclick=()=>create.close();
    create.querySelector('form').onsubmit=async e=>{
      e.preventDefault();
      const submit=create.querySelector('.primary');
      if(submit.disabled)return;
      submit.disabled=true;
      try{
        const entry=await api('/api/wiki/create',{name:create.querySelector('input').value});
        selector.add(new Option(entry.name,entry.id));
        create.close();switchSpace(entry.id);q('.wiki-docs-open').click();
      }catch(err){create.querySelector('[role=alert]').textContent=err.message;}
      finally{submit.disabled=false;}
    };
    selector.onchange=()=>switchSpace(selector.value);
    api('/api/wiki/spaces').then(({spaces=[]})=>{
      for(const item of spaces)if(![...selector.options].some(o=>o.value===item.id))selector.add(new Option(item.name,item.id));
    }).catch(err=>toast(err.message,true));
    docs=documents(el);
    side=q('.atlas-side'); input=q('.atlas-head input');back=q('[data-at=back]');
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
        case 'documents':q('.wiki-docs-open').click();break;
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
          window.dispatchEvent(new CustomEvent('plancia:prompt',{detail:{text:'Explain “'+focus.label+'” in the context of '+focus.parent.label+'. '+focus.text+'\nExplore this example in depth. '+focus.example}}));
          break;
        case 'use':{
          try{
            const raw=JSON.parse(localStorage.getItem('plancia.skillIds')||'[]');
            const selected=new Set(Array.isArray(raw)?raw:[]);selected.add(focus.id);
            localStorage.setItem('plancia.skillIds',JSON.stringify([...selected]));
            window.dispatchEvent(new CustomEvent('plancia:library',{detail:{selectionOnly:true}}));toast('Skill preloaded for chat and benchmark');
          }catch{toast('Skill selection could not be saved',true);}
          break;
        }
      }
    };
    const invalidate=()=>{dirty=true;if(active)load();};
    window.addEventListener('plancia:library',e=>{if(!e.detail?.selectionOnly)invalidate();});
    window.addEventListener('plancia:glossaries',invalidate);
  }
  function switchSpace(id){
    if(id===space)return;
    ++epoch;space=id;selector.value=id;
    focus=graph=queued=null;targets=[];history=[];page=0;input.value='';
    input.placeholder=id?'Search this Wiki':'Search terms, disciplines and skills';
    side.textContent='Indexing…';docs.reset();
    q('.atlas-field').style.visibility='hidden';
    dirty=true;
    if(active)load();
  }
  async function load(){
    if(loading)return;
    loading=true;dirty=false;
    let failed=false;
    try{
      const [a,b]=space?[await api(scoped('/api/wiki/entries')),{skills:[]}]:
        await Promise.all([window.PlanciaGlossaries.catalog(),api('/api/library')]);
      const next=await index(a.glossaries,b.skills,a.dependencies||{},()=>dirty||!active);
      if(!next||dirty||!active){dirty=true;return;}
      const camera=graph&&view.camera();
      graph=next;history=[];
      q('.atlas-field').style.visibility='';
      focus=next.nodes.find(n=>n.kind===focus?.kind&&n.id===focus.id)||null;
      if(queued)resolveOpen();else show(camera);
    }catch{
      side.textContent='LLM Wiki is unavailable. Reopen the tab to try again.';
      failed=true;dirty=true;
    }finally{
      loading=false;
      if(dirty&&active&&!failed)load();
    }
  }
  function open(id,text='',term=''){
    switchSpace('');
    queued={id,text,term};window.planciaGo('atlante');
    if(graph&&!loading&&!dirty)resolveOpen();
  }
  function resolveOpen(){
    const {id,text,term}=queued;
    queued=null;
    const group=graph.groups.find(n=>n.id===id);
    // Callers may pass the source term, its English name or different casing.
    const wanted=term&&norm(term);
    const target=term&&group&&(group.terms.find(n=>n.source===term)||group.terms.find(n=>n.label===term)||group.terms.find(n=>n.lower===wanted||n.sourceLower===wanted));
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
    const row=(n,why)=>'<button class="atlas-node" data-kind="'+n.kind+'" data-node="'+n.key+'"'+(n.it&&n.it.term!==n.label?' title="Italian: '+esc(n.it.term)+'"':'')+'><i style="--dot:'+tones[n.kind]+'"></i>'+esc(n.label)+'<small>'+esc(why)+'</small></button>';
    let detail='',title='',items=[];
    if(search){
      const rank=n=>n.lower===search||n.sourceLower===search?3:n.lower.startsWith(search)?2:n.sourceLower?.startsWith(search)?1:0;
      const found=nodes.filter(n=>(n.search||n.lower).includes(search)).sort((a,b)=>rank(b)-rank(a)||a.label.length-b.label.length);
      title=int(found.length)+(found.length===1?' result':' results');items=found;
    }else if(!focus){
      title='Full index';
      detail='<div class="wiki-stats">'+[[terms.length,'terms'],[groups.length,'disciplines'],[abilities.length,'skills']].map(([n,label])=>'<div><strong>'+int(n)+'</strong>'+label+'</div>').join('')+'</div>'+
        '<p class="hint">Open a discipline to see all its terms. The initial map shows up to 48 per discipline.</p>';
      if(space){
        title=selector.selectedOptions[0].textContent;
        detail='<p class="hint">'+int(terms.length)+' entries · '+int(groups.length)+' disciplines</p><p>'+(terms.length?'Select a discipline or search this Wiki.':'Add a document and start a local model to build this map.')+'</p><button class="btn primary" data-at="documents">Manage documents</button>';
      }
      items=[...groups,...abilities];
    }else{
      title=focus.label;
      detail='<p>'+esc(focus.text.slice(0,480))+(focus.text.length>480?'…':'')+'</p>';
      if(focus.kind===1)detail+='<p class="example">'+esc(focus.example)+'</p><button class="btn sm primary" data-at="chat">Explore in chat</button>'+row(focus.parent,'Discipline');
      if(focus.kind===2)detail+='<button class="btn sm primary" data-at="use">Preload skill</button>';
      if(focus.sources?.length)detail+='<div class="wiki-sources"><b>Sources</b>'+focus.sources.map(s=>'<span>'+esc(s.name)+(s.at?.length?' · '+esc(s.at.join(', ')):'')+'</span>').join('')+'</div>';
      if(focus.it)detail+='<details><summary>Italian</summary><div lang="it"><b>'+esc(focus.it.term)+'</b><p>'+esc(focus.it.definition)+'</p>'+(focus.it.example?'<p>'+esc(focus.it.example)+'</p>':'')+'</div></details>';
      items=focus.terms?[...focus.terms].sort((a,b)=>a.label.localeCompare(b.label,'en',{numeric:true})):[...focus.links.keys()].sort((a,b)=>b.kind-a.kind||a.label.localeCompare(b.label,'en'));
      detail+='<h4>'+int(items.length)+(focus.terms?(items.length===1?' term':' terms'):items.length===1?' text reference or dependency':' text references and dependencies')+'</h4>';
    }
    const perPage=(!focus&&!search)?Math.max(step,items.length):step;
    const pages=Math.max(1,Math.ceil(items.length/perPage));page=Math.max(0,Math.min(page,pages-1));
    targets=items.slice(page*perPage,(page+1)*perPage);
    const pager=pages>1?'<div class="row"><button data-at="prev" class="btn sm" aria-label="Previous page" '+(!page?'disabled':'')+'>←</button> '+(page+1)+' / '+pages+' <button data-at="next" class="btn sm" aria-label="Next page" '+(page+1===pages?'disabled':'')+'>→</button></div>':'';
    side.innerHTML='<div class="nn-kicker">'+(search?'Search':focus?names[focus.kind]:'Catalog')+'</div><h3>'+esc(title)+'</h3>'+detail+pager+
      targets.map(n=>row(n,(!search&&focus?.links.get(n))||n.parent?.label||(n.terms?int(n.terms.length):'Skill'))).join('');
    side.scrollTop=0; back.disabled=!history.length;
    view.set(window.PlanciaWikiLayout.layout(graph,search?null:focus,targets,!search&&!focus),previousCamera);
  }
  // Documenti: caricamento, avanzamento e cartella Markdown. L'elaborazione avviene sul server.
  function documents(el){
    const dialog=document.createElement('dialog');
    dialog.className='wiki-docs';dialog.setAttribute('aria-label','Wiki documents');
    dialog.innerHTML='<header><h3>Wiki documents</h3><button type="button" class="btn ghost" data-wd="close" aria-label="Close">✕</button></header>'+
      '<p class="hint">The active model reads your documents and creates entries in English and Italian, linked to the network and credited to their source.</p>'+
      '<div class="wiki-drop"><input type="file" multiple accept=".txt,.md,.markdown,.pdf" hidden><button type="button" class="btn primary" data-wd="pick">Choose documents</button><span>or drop them here. Text, Markdown or PDF, up to 25 MB.</span></div>'+
      '<div class="wiki-queue"><p role="status"></p><button type="button" class="btn sm" data-wd="pause" hidden>Pause</button><button type="button" class="btn sm" data-wd="resume" hidden>Resume</button></div>'+
      '<ul></ul>'+
      '<section><h4>Markdown folder</h4><p class="hint">Use it as a working folder in Pi, OpenCode, T3 or Orca. File changes appear in the network.</p>'+
      '<div class="wiki-folder"><input type="text" readonly aria-label="Folder path"><button type="button" class="btn" data-wd="copy">Copy path</button><button type="button" class="btn" data-wd="open">Open in Explorer</button></div></section>';
    el.append(dialog);
    const g=s=>dialog.querySelector(s);
    const file=g('input[type=file]'),list=g('ul'),status=g('[role=status]'),folder=g('.wiki-folder input');
    const opener=el.querySelector('.wiki-docs-open');
    let state=null,seen,sending='',polling=null,last=0,drawn='',armed='';
    const labels={queued:'Queued',processing:'Processing',done:'Done',error:'Error',paused:'Paused'};
    const waits={modello:'Waiting: start a model from the Models tab.',model:'Waiting: start a model from the Models tab.',benchmark:'Waiting: resumes when the benchmark ends.',chat:'Waiting: resumes when the chat response ends.'};
    const plural=(n,one,many)=>int(n)+' '+(n===1?one:many);
    function render(){
      if(!state?.docs)return;
      const todo=state.docs.filter(d=>d.status==='queued'||d.status==='processing').length;
      opener.textContent=todo?'Documents · '+int(todo)+' to process':'Documents';
      status.textContent=sending||(state.running?'The model is updating the Wiki.':waits[state.waiting]||(todo?'Queued.':state.docs.length?plural(state.entries,'entry','entries')+' in '+plural(state.disciplines,'personal discipline','personal disciplines')+'.':'No documents uploaded.'));
      if(!sending&&state.warnings?.length)status.textContent+=' Unreadable files: '+state.warnings.join('; ');
      g('[data-wd=pause]').hidden=!todo;
      g('[data-wd=resume]').hidden=!state.docs.some(d=>d.status==='paused');
      if(folder.value!==state.folder)folder.value=state.folder;
      const html=state.docs.map(d=>'<li><div><b>'+esc(d.name)+'</b><small class="'+(d.status==='error'?'bad':'')+'">'+labels[d.status]+
        (d.parts>1&&d.status!=='done'?' · '+int(d.next)+' of '+int(d.parts)+' parts':'')+(d.entries?' · '+plural(d.entries,'entry','entries'):'')+(d.error?' · '+esc(d.error):'')+'</small>'+
        (d.status==='processing'?'<progress max="'+d.parts+'" value="'+d.next+'"></progress>':'')+'</div>'+
        (d.status==='error'?'<button type="button" class="btn sm" data-wd="retry" data-id="'+d.id+'">Retry</button>':'')+
        '<button type="button" class="btn sm ghost" data-wd="remove" data-id="'+d.id+'" '+(d.status==='processing'?'disabled':'')+'>'+(armed===d.id?'Confirm removal':'Remove')+'</button></li>').join('');
      // Un elenco identico non si ridisegna: il fuoco e i clic restano al loro posto.
      if(html!==drawn){
        const held=list.contains(document.activeElement)?document.activeElement.dataset:null;
        list.innerHTML=drawn=html;
        if(held)list.querySelector('[data-wd="'+held.wd+'"][data-id="'+held.id+'"]')?.focus();
      }
    }
    async function read(){
      const ticket=epoch;
      const next=await api(scoped('/api/wiki'));
      if(ticket!==epoch)return null;
      last=Date.now();state=next;render();
      return next;
    }
    async function sync(){
      if(polling)return polling;
      polling=(async()=>{
        const before=state?.running,next=await read();
        // La rete si reindicizza a documento concluso, non a ogni parte.
        if(next?.revision&&(seen===undefined?next.entries>0:next.revision!==seen)&&(!next.running||(before&&next.running!==before))){
          seen=next.revision;
          dirty=true;if(active)load();
        }
      })().finally(()=>{polling=null;});
      return polling;
    }
    const base64=blob=>new Promise((resolve,reject)=>{
      const r=new FileReader();
      r.onload=()=>resolve(r.result.slice(r.result.indexOf(',')+1));r.onerror=()=>reject(Error('The file could not be read.'));
      r.readAsDataURL(blob);
    });
    async function send(files){
      if(sending||!files.length)return;
      const step=900000, destination=space;
      if(!destination)return;
      selector.disabled=q('[data-new-wiki]').disabled=true;
      for(const [i,f] of files.entries()){
        try{
          sending='Uploading '+f.name+(files.length>1?' ('+(i+1)+' of '+files.length+')':'')+'…';render();
          const {upload}=await api(scoped('/api/wiki/upload',destination),{name:f.name,size:f.size});
          for(let offset=0;offset<f.size;offset+=step)
            await api(scoped('/api/wiki/upload',destination),{upload,offset,data:await base64(f.slice(offset,offset+step))});
        }catch(e){toast(f.name+' · '+e.message,true);}
      }
      selector.disabled=q('[data-new-wiki]').disabled=false;
      sending='';
      await sync().catch(()=>{});render();
    }
    function copy(){
      folder.focus();folder.select();
      // L'app nega i permessi del browser: la copia classica funziona senza chiederne.
      const copied=document.execCommand('copy')?Promise.resolve():navigator.clipboard.writeText(folder.value);
      return copied.then(()=>toast('Path copied'),()=>toast('Copy failed. The path is selected: press Ctrl+C.',true));
    }
    opener.onclick=()=>{if(!space)switchSpace('personal');armed='';dialog.querySelector('h3').textContent=selector.selectedOptions[0].textContent+' · Documents';dialog.showModal();sync().catch(e=>toast(e.message,true));};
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
        if(action==='retry')await api(scoped('/api/wiki/resume'),{id});
        else await api(scoped('/api/wiki/'+action),id?{id}:{});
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
      if(!dialog.open)opener.click();
      send(files);
    });
    return {
      reset(){
        state=null;seen=undefined;polling=null;last=0;armed=drawn='';
        list.replaceChildren();folder.value='';status.textContent='';
        opener.textContent=space?'Documents':'My documents';
        if(dialog.open)dialog.close();
      },
      update(visible){
        if(!space)return;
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
