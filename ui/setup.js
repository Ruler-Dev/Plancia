'use strict';
(()=>{
  const root=$('#client-setup');
  let clients=[],sig='',pending=false;
  root.innerHTML=`<div class="row wrap between"><h2>Programmi e modelli locali</h2><button class="btn sm" data-refresh>Rileva di nuovo</button></div>
    <p class="hint">Scegli un modello per i tuoi strumenti. Puoi configurarli a motore spento e avviare il modello dalla prima richiesta.</p>
    <div class="client-list"></div>
    <h3>Modello predefinito</h3>
    <div class="row wrap"><select aria-label="Configurazione predefinita" id="client-model"></select><button class="btn primary" data-apply>Applica ai client selezionati</button></div>
    <p class="hint">Pi e OpenCode usano il provider plancia. In T3 Code abilita Pi oppure OpenCode in Providers. In Orca scegli lo stesso agente CLI. DeepSeek Harness può richiedere un riavvio dalla tray. Riavvia anche eventuali sessioni già aperte.</p>
    <label class="row"><input type="checkbox" id="client-follow">Aggiorna i predefiniti a ogni avvio manuale di un modello</label>
    <label class="row"><input type="checkbox" id="client-swap" data-setting="autoSwap">Cambio automatico su richiesta del client</label>
    <label class="row"><input type="checkbox" id="client-handoff" data-setting="handoff">Al cambio, allega un riepilogo estrattivo della conversazione</label>
    <p class="hint">La cronologia originale rimane nel messaggio. Con un identificatore privato X-Plancia-Session gli estratti restano nella RAM del proxy per 6 ore. Per cambiare modello da un altro computer sulla rete Tailscale, imposta PLANCIA_SWAP_KEY e usala come chiave API.</p>
    <div data-swap-status role="status"></div>
    <p class="hint">Con il cambio automatico le richieste attendono il proprio turno. Plancia gestisce un solo modello alla volta. Un modello avviato da un altro programma rimane intatto.</p>
    <div role="status" id="client-report"></div>`;
  const report=(msg,bad=false)=>{const box=$('#client-report');box.textContent=msg;box.classList.toggle('badline',bad)};
  function list(){
    root.querySelector('.client-list').innerHTML=clients.map(c=>{
      const desktop=['t3','orca'].includes(c.id);
      const selected=S?.settings.followClients?.length?S.settings.followClients.includes(c.id):c.installed;
      return '<div class="client-card"><label>'+(desktop?'':'<input type="checkbox" data-client="'+esc(c.id)+'" '+(selected?'checked':'')+'>')+
        '<b>'+esc(c.name)+'</b></label><small>'+(c.installed?'Installato':'Assente')+(desktop?' · via Pi / OpenCode':'')+'</small>'+
        (c.pkg?'<button class="btn sm" title="'+esc(c.pkg)+'" data-install="'+esc(c.id)+'">'+(c.installed?'Aggiorna':'Installa')+'</button>':'<small>Profilo desktop</small>')+'</div>';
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
      if(!confirm((c.installed?'Aggiornare ':'Installare ')+c.name+' tramite '+(c.id==='pi'?'npm':'WinGet')+' ('+c.pkg+')? Salva il lavoro prima di continuare.'))return;
      perform(async()=>{report('Operazione in corso · '+c.name);await api('/api/setup/install',{id:c.id});await refresh();report('Operazione completata · '+c.name+'. Applica il modello ai client desiderati.')});
    }else if(b.hasAttribute('data-apply'))perform(async()=>{
      const ids=[...root.querySelectorAll('[data-client]:checked')].map(x=>x.dataset.client);
      const preset=$('#client-model').value;
      if(!ids.length||!preset)throw Error('Scegli un modello disponibile e almeno un client.');
      if(!confirm('Impostare il modello locale per '+ids.join(', ')+'? Plancia crea una copia dei file esistenti prima della modifica.'))return;
      const {results}=await api('/api/setup/models',{clients:ids,preset});
      const good=results.filter(x=>!x.error).map(x=>x.id);
      await api('/api/settings',{followClients:$('#client-follow').checked?good:[]});
      report(results.map(x=>x.id+' · '+(x.error||(x.changed?'Configurazione aggiornata':'Già configurato'))).join('\n'),good.length!==ids.length);
    });
  };
  $('#client-follow').onchange=e=>{if(!e.target.checked)run(api('/api/settings',{followClients:[]}));else report('Premi Applica per salvare la scelta dei client.')};
  function update(){
    if(!S)return;
    const visible=currentTab==='impostazioni';
    window.PlanciaEngines?.update(S,visible);
    if(!visible)return;
    const presets=S.presets.filter(p=>p.modelId&&!p.disabled&&!p.missing?.length);
    const html=presets.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+' · '+esc(p.engine)+'</option>').join('');
    const sel=$('#client-model');
    if(html!==sig){const old=sel.value||S.runner.presetId||'infernix-dense8';sel.innerHTML=html;sig=html;if(presets.some(p=>p.id===old))sel.value=old;}
    root.querySelector('[data-swap-status]').textContent=(S.swap?.queue||[]).map(x=>x.modelId+' · '+x.waiting+' in attesa').join('  /  ');
    $('#client-handoff').checked=!!S.settings.handoff;
    $('#client-swap').checked=!!S.settings.autoSwap;
    if(!root.dataset.seen){root.dataset.seen='1';$('#client-follow').checked=!!S.settings.followClients?.length;refresh();}
  }
  es.addEventListener('state',update);
  document.addEventListener('click',()=>queueMicrotask(update));
  if(!localStorage.getItem('plancia.setup.v1')){
    const box=document.createElement('div');box.id='setup-first';
    box.innerHTML='<b>Collega i tuoi programmi</b><span>Installa gli strumenti e scegli il modello locale.</span><button class="btn sm primary">Configura</button><button class="btn sm ghost">Più tardi</button>';
    box.onclick=e=>{if(!e.target.matches('button'))return;if(e.target.matches('.primary'))window.planciaGo('impostazioni');localStorage.setItem('plancia.setup.v1','done');box.remove()};
    document.querySelector('#view-panoramica').prepend(box);
  }
})();