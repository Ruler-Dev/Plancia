'use strict';
// Un risultato per modello e ripetizione. Gli errori e i valori assenti non valgono zero.
(() => {
  const metrics = {
    tokS: ['Decode', 'tok/s', 1, 'tokSSource'],
    prefillTokS: ['Prefill', 'tok/s', 1, 'prefillSource'],
    firstTokMs: ['Primo token', 'ms', -1],
    ms: ['Durata', 'ms', -1],
    score: ['Accuratezza', '%', 1],
  };
  function median(values) {
    if(!values.length)return null;
    const a=values.slice().sort((x,y)=>x-y);
    return (a[(a.length-1)>>1]+a[a.length>>1])/2;
  }
  function pairs(rows, a, b, metric) {
    const grouped = new Map(), source=metrics[metric][3];
    for(const row of rows) {
      const col=row.presetId===a?0:row.presetId===b?1:-1;
      if(col<0 || !row.runId || !row.promptId || typeof row.prompt!=='string' || !row.prompt.trim() || !Number.isInteger(row.iteration) || row.iteration<1) continue;
      const key=JSON.stringify([row.runId,row.promptId,row.prompt,row.iteration,row.skillIds||[],row.temperature,row.maxTokens]);
      if(!grouped.has(key)) grouped.set(key,[[],[]]);
      grouped.get(key)[col].push(row);
    }
    const matches=[];
    let excluded=0;
    for(const columns of grouped.values()) {
      if(columns.some(c=>c.length!==1)) {excluded++;continue;}
      const [x,y]=columns.map(c=>c[0]);
      if(x.error||y.error||!Number.isFinite(x[metric])||!Number.isFinite(y[metric])||
          (source && (!['proxy','motore'].includes(x[source])||x[source]!==y[source]))) {excluded++;continue;}
      matches.push({a:x[metric],b:y[metric],left:x.id,right:y.id,label:x.promptName||x.promptId,
        iteration:x.iteration,run:x.runId,at:x.at,estimated:!!source&&x[source]==='proxy'});
    }
    return {matches,excluded};
  }
  function summarize(matches,metric) {
    const sign=metrics[metric][2];
    const x=median(matches.map(r=>r.a)),y=median(matches.map(r=>r.b));
    return {x,y,delta:x==null?null:metric==='score'?y-x:x===0?null:(y/x-1)*100,
      wins:matches.filter(m=>sign*(m.b-m.a)>0).length,
      ties:matches.filter(m=>m.b===m.a).length};
  }
  if(typeof module!=='undefined'&&module.exports){module.exports={pairs,median,summarize};return;}
  let left='',right='',metric='tokS',page=0;
  const pageSize=20;
  // describe(a,b), facoltativa: dice in una parola che cosa si può guardare nelle due risposte.
  function mount(el,onPair,onReset,describe=()=>''){
    el.innerHTML='<header class="duel-head"><div class="nn-kicker">Confronto diretto</div>'+
      '<h2>Stesse prove, due modelli</h2><p class="hint">Ogni coppia usa lo stesso esercizio, esecuzione, ripetizione, skill e parametri. Le velocità devono avere la stessa fonte.</p></header>'+
      '<div class="duel-pick"><label>Modello A<select aria-label="Modello A"></select></label>'+
      '<button class="btn ghost" title="Scambia i modelli" aria-label="Scambia i modelli">⇄</button>'+
      '<label>Modello B<select aria-label="Modello B"></select></label></div>'+
      '<div class="duel-metrics" role="group" aria-label="Misura da confrontare">'+Object.entries(metrics).map(([id,m])=>'<button class="btn sm" data-m="'+id+'">'+m[0]+'</button>').join('')+'</div>'+
      '<div class="duel-report" aria-live="polite"></div>';
    const [a,b]=el.querySelectorAll('select'),report=el.querySelector('.duel-report');
    let rows=[],modelKey='';
    function render() {

      a.value=left;b.value=right;
      for(const button of el.querySelectorAll('[data-m]')) button.setAttribute('aria-pressed',String(button.dataset.m===metric));
      if(!left||!right) {
        report.innerHTML='<div class="empty">Per il confronto servono almeno due modelli nella stessa esecuzione. Scegli un’altra esecuzione, oppure mettine due in coda.<br><button type="button" class="btn" data-bench="pane" data-v="setup">Prepara un confronto</button></div>';
        return;
      }
      const {matches,excluded}=pairs(rows,left,right,metric);
      const n=matches.length;
      const [title,unit,sign]=metrics[metric];
      const note='<p class="hint">'+int(n)+' coppie valide · '+int(excluded)+' escluse o incomplete · '+int(matches.filter(x=>x.estimated).length)+' con stime del proxy</p>';
      if(!n){report.innerHTML=note+'<div class="empty">Nessuna coppia confrontabile per '+title+'. Cambia misura o filtri.</div>';return;}
      const {x,y,delta,wins,ties}=summarize(matches,metric);
      const peak=metric==='score'?100:Math.max(...matches.flatMap(m=>[m.a,m.b]),.001);
      const fmt=v=>num(v,2)+' '+unit;
      const summary=(label,v)=>'<div><small>'+label+'</small><b>'+v+'</b></div>';
      const pages=Math.ceil(n/pageSize);page=Math.min(pages-1,page);
      const fmtDiff=delta==null?'—':(delta>0?'+':'')+num(delta,2)+(metric==='score'?' punti':'%');
      const items=matches.slice(page*pageSize,page*pageSize+pageSize).map(m=>{
        const pa=100*m.a/peak,pb=100*m.b/peak;
        const date=new Date(m.at).toLocaleString('it-IT',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
        const look=describe(m.left,m.right);
        return '<button class="duel-row" data-a="'+esc(m.left)+'" data-b="'+esc(m.right)+'" title="Apri le due risposte">'+
          '<span>'+esc(m.label)+'<small>'+date+' · prova '+int(m.iteration)+(look?' · <em class="duel-look">anteprima '+esc(look)+'</em>':'')+'</small></span><b>'+fmt(m.a)+'</b>'+
          '<span class="duel-track" aria-hidden="true"><i style="left:'+Math.min(pa,pb)+'%;width:'+Math.abs(pa-pb)+'%"></i><em style="left:'+pa+'%"></em><em style="left:'+pb+'%"></em></span>'+
          '<b>'+fmt(m.b)+'</b><span>↗</span></button>';
      }).join('');
      report.innerHTML='<div class="duel-kpis">'+summary('Mediana A',fmt(x))+summary('Mediana B',fmt(y))+summary('Variazione B su A',fmtDiff)+summary('Vittorie di B',wins+' / '+n)+'</div>'+
        note+'<p class="hint">'+(sign===1?'Valori più alti':'Valori più bassi')+' sono migliori. Pareggi · '+int(ties)+'. Seleziona una riga per affiancare le risposte e le loro anteprime.</p>'+
        '<div class="duel-rows">'+items+'</div>'+(pages>1?'<div class="row"><button class="btn sm" data-shift="-1" '+(!page?'disabled':'')+'>←</button>'+(page+1)+' / '+pages+'<button class="btn sm" data-shift="1" '+(page===pages-1?'disabled':'')+'>→</button></div>':'');
    }
    function change(){page=0;onReset();render();}
    function flip(){[left,right]=[right,left];change();}
    a.onchange=()=>{if(a.value===right)flip();else{left=a.value;change();}};
    b.onchange=()=>{if(b.value===left)flip();else{right=b.value;change();}};
    el.querySelector('.duel-pick button').onclick=flip;
    el.addEventListener('click',e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      const d=btn.dataset;
      if(d.a)onPair(d.a,d.b);
      else if(d.m){metric=d.m;change();}
      else if(d.shift){page+=Number(d.shift);onReset();render();}
    });
    return (input,filterChanged)=>{
      rows=input;
      const options=[...new Map(rows.filter(r=>r.presetId).map(r=>[r.presetId,r.presetName||r.model||r.presetId])).entries()];
      const key=JSON.stringify(options);
      if(filterChanged||key!==modelKey){onReset();page=0;}
      if(key!==modelKey){
        modelKey=key; page=0;
        a.innerHTML=b.innerHTML=options.map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join('');
        if(!options.some(o=>o[0]===left))left=options[0]?.[0]||'';
        if(!options.some(o=>o[0]===right)||right===left)right=options.find(o=>o[0]!==left)?.[0]||'';
      }
      render();
    };
  }
  window.PlanciaDuel={mount};
})();
