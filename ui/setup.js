'use strict';
(()=>{
  const root=$('#client-setup');
  let clients=[],sig='',pending=false;
  root.innerHTML=`<div class="row wrap between"><h2>Apps and local models</h2><button class="btn sm" data-refresh>Detect again</button></div>
    <p class="hint">Choose a model for your tools. You can configure them while the engine is off and start the model with the first request.</p>
    <div class="client-list"></div>
    <h3>Default model</h3>
    <div class="row wrap"><select aria-label="Default configuration" id="client-model"></select><button class="btn primary" data-apply>Apply to selected clients</button></div>
    <p class="hint">Pi and OpenCode use the plancia provider. In T3 Code, enable Pi or OpenCode under Providers. In Orca, choose the same CLI agent. DeepSeek Harness may need to be restarted from the tray. Restart any sessions that are already open too.</p>
    <label class="row"><input type="checkbox" id="client-follow">Update the defaults whenever a model is started manually</label>
    <label class="row"><input type="checkbox" id="client-swap" data-setting="autoSwap">Switch automatically when a client requests it</label>
    <label class="row"><input type="checkbox" id="client-handoff" data-setting="handoff">When switching, attach an extractive summary of the conversation</label>
    <p class="hint">The original history stays in the message. With a private X-Plancia-Session identifier, extracts stay in the proxy’s RAM for 6 hours. To switch models from another computer on your Tailscale network, set PLANCIA_SWAP_KEY and use it as the API key.</p>
    <div data-swap-status role="status"></div>
    <p class="hint">With automatic switching, requests wait their turn. Plancia manages one model at a time. A model started by another app is left untouched.</p>
    <div role="status" id="client-report"></div>`;
  const report=(msg,bad=false)=>{const box=$('#client-report');box.textContent=msg;box.classList.toggle('badline',bad)};
  function list(){
    root.querySelector('.client-list').innerHTML=clients.map(c=>{
      const desktop=['t3','orca'].includes(c.id);
      const selected=S?.settings.followClients?.length?S.settings.followClients.includes(c.id):c.installed;
      return '<div class="client-card"><label>'+(desktop?'':'<input type="checkbox" data-client="'+esc(c.id)+'" '+(selected?'checked':'')+'>')+
        '<b>'+esc(c.name)+'</b></label><small>'+(c.installed?'Installed':'Not installed')+(desktop?' · via Pi / OpenCode':'')+'</small>'+
        (c.pkg?'<button class="btn sm" title="'+esc(c.pkg)+'" data-install="'+esc(c.id)+'">'+(c.installed?'Update':'Install')+'</button>':'<small>Desktop profile</small>')+'</div>';
    }).join('');
  }
  async function refresh(){try{const r=await api('/api/setup');clients=r.clients||[];list()}catch(e){report(e.message,true)}}
  async function perform(fn){
    if(pending)return;
    pending=true;
    for(const b of root.querySelectorAll('button'))b.disabled=true;
    try{await fn()}catch(e){report(e.message,true)}finally{pending=false;for(const b of root.querySelectorAll('button'))b.disabled=false;}
  }
  root.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.hasAttribute('data-refresh'))return perform(refresh);
    if(b.dataset.install){
      const c=clients.find(c=>c.id===b.dataset.install);
      if(!confirm((c.installed?'Update ':'Install ')+c.name+' using '+(c.id==='pi'?'npm':'WinGet')+' ('+c.pkg+')? Save your work before continuing.'))return;
      perform(async()=>{report('In progress · '+c.name);await api('/api/setup/install',{id:c.id});await refresh();report('Completed · '+c.name+'. Apply the model to the clients you want.')});
    }else if(b.hasAttribute('data-apply'))perform(async()=>{
      const ids=[...root.querySelectorAll('[data-client]:checked')].map(x=>x.dataset.client);
      const preset=$('#client-model').value;
      if(!ids.length||!preset)throw Error('Choose an available model and at least one client.');
      if(!confirm('Set the local model for '+ids.join(', ')+'? Plancia backs up existing files before changing them.'))return;
      const {results}=await api('/api/setup/models',{clients:ids,preset});
      const good=results.filter(x=>!x.error).map(x=>x.id);
      await api('/api/settings',{followClients:$('#client-follow').checked?good:[]});
      report(results.map(x=>x.id+' · '+(x.error||(x.changed?'Configuration updated':'Already configured'))).join('\n'),good.length!==ids.length);
    });
  };
  $('#client-follow').onchange=e=>{if(!e.target.checked)run(api('/api/settings',{followClients:[]}));else report('Select Apply to save your client selection.')};
  function update(){
    if(!S)return;
    const visible=currentTab==='impostazioni';
    window.PlanciaEngines?.update(S,visible);
    if(!visible)return;
    const presets=S.presets.filter(p=>p.modelId&&!p.disabled&&!p.missing?.length);
    const html=presets.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+' · '+esc(p.engine)+'</option>').join('');
    const sel=$('#client-model');
    if(html!==sig){const old=sel.value||S.runner.presetId||'infernix-dense8';sel.innerHTML=html;sig=html;if(presets.some(p=>p.id===old))sel.value=old;}
    root.querySelector('[data-swap-status]').textContent=(S.swap?.queue||[]).map(x=>x.modelId+' · '+x.waiting+' waiting').join('  /  ');
    $('#client-handoff').checked=!!S.settings.handoff;
    $('#client-swap').checked=!!S.settings.autoSwap;
    if(!root.dataset.seen){root.dataset.seen='1';$('#client-follow').checked=!!S.settings.followClients?.length;refresh();}
  }
  es.addEventListener('state',update);
  document.addEventListener('click',()=>queueMicrotask(update));
  if(!localStorage.getItem('plancia.setup.v1')){
    const box=document.createElement('div');box.id='setup-first';
    box.innerHTML='<b>Connect your apps</b><span>Install the tools and choose a local model.</span><button class="btn sm primary">Set up</button><button class="btn sm ghost">Later</button>';
    box.onclick=e=>{if(!e.target.matches('button'))return;if(e.target.matches('.primary'))window.planciaGo('impostazioni');localStorage.setItem('plancia.setup.v1','done');box.remove()};
    document.querySelector('#view-panoramica').prepend(box);
  }
})();