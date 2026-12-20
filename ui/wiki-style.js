'use strict';
// Queste viste ridispongono gli stessi nodi, senza aggiungere archi al grafo.
(() => {
  const {sin,cos,PI}=Math, TAU=2*PI;
  const forms=[
    ['Iride','M10 1.8a8.2 8.2 0 1 0 .1 0M10 5a5 5 0 1 0 .1 0M4 5l12 10M5 16 15 4'],
    ['Isole','M7 2a4 4 0 1 0 .1 0M14 9a4 4 0 1 0 .1 0M4 12a2.5 2.5 0 1 0 .1 0'],
    ['Elica','M4 1C4 10 16 10 16 19M16 1C16 10 4 10 4 19M5 4h10M7 7h6M5 16h10M7 13h6'],
    ['Strati','M1 6l9-4 9 4-9 4Z M1 10l9 4 9-4M1 14l9 4 9-4'],
    ['Raggiera','M10 10V1M10 10L1 7M10 10l-6 8M10 10l6 8M10 10l9-3M10 4l6 4-2 7H6L4 8Z']
  ];
  // Nome, tre colori per il grafo, skill, testo, fondo.
  const themes=[
    ['Laguna','#76ffe0','#20c4ed','#627dff','#ffbf83','#d6fff5','#030b10'],
    ['Bosco','#e1ff76','#7de39d','#18a39c','#ff9b72','#eeffd9','#07100b'],
    ['Orchidea','#ffacbf','#fa51a6','#a26cff','#67ede3','#ffe8ef','#100612'],
    ['Ghiaccio','#f1f8ff','#91c8ff','#4673f5','#cbddff','#e1f3ff','#080d16'],
    ['Ambra','#fff3ba','#ffc04f','#ff6640','#f5eede','#fff3cd','#110b06']
  ];
  function arrange(scene,mode){
    const {dots,byNode}=scene;
    const anchors=dots.filter(n=>n.role==='anchor');
    const topics=anchors.filter(n=>n.node.kind===0);
    const skills=anchors.filter(n=>n.node.kind===2);
    const {overview}=scene;
    const order=anchors.slice();
    if(overview&&mode!==0&&topics.length){
      // Alterna skill e discipline senza assegnare alle skill un solo piano.
      order.length=0;
      let used=0;
      for(let j=0;j<topics.length;j++){
        order.push(topics[j]);
        const end=Math.round((j+1)*skills.length/topics.length);
        while(used<end)order.push(skills[used++]);
      }
    }
    const groupIndex=new Map(order.map((n,i)=>[n,i]));
    const allTerms=scene.center?.node.kind===0;
    const N=Math.max(1,allTerms?dots.length-1:anchors.length);
    let seq=0;
    const clusters=new Map();
    for(const n of dots){
      if(n.role==='center'){
        n.xyz=[0,0,0];n.tone=0;continue;
      }
      let owner=byNode.get(n.node.parent);
      if(owner?.role!=='anchor')owner=null;
      if(!owner&&!allTerms&&n.role==='term')owner=[...n.adj.keys()].find(a=>a.role==='anchor');
      const i=allTerms?seq++:groupIndex.get(owner||n)??0;
      const group=owner||n;
      const k=clusters.get(group)||0;
      clusters.set(group,k+1);
      const u=(i+.5)/N;
      const phase=n.phase,noise=phase/TAU;
      const a=TAU*u-PI/2;
      const leaf=!!owner,spread=leaf ? .035+.125*Math.sqrt((k%48)/48):0;
      let x,y,z;
      if(mode===0){
        // Un settore per disciplina. Le skill formano una seconda orbita interna.
        const skill=overview&&group.node.kind===2;
        const total=overview?(skill?skills.length:topics.length):N;
        const position=skill?skills.indexOf(group):i;
        const frac=leaf?(((k-1)%16+.5)/16-.5)*.88:0;
        const angle=TAU*(position+.5+frac)/total-PI/2;
        const r=skill ? .37:allTerms ? .43+.5*noise:leaf ? .67+.064*Math.floor((k-1)/16)+.033*noise:.89;
        x=r*cos(angle);y=r*sin(angle);z=.1*sin(a*3)+(leaf ? .12*sin(phase):0);
      }else if(mode===1){
        // I centri seguono l'affinità calcolata sui rimandi dell'indice.
        const f=leaf ? .84+.2*sin(phase*3):1;
        x=group.x+(n.x-group.x)*f;y=group.y+(n.y-group.y)*f;z=n.z;
      }else if(mode===2){
        const t=(Math.floor(i/2)+.5)/Math.ceil(N/2)+(leaf ? .021*sin(phase):0);
        const theta=TAU*1.18*t+(i%2)*PI-.45;
        const rad=.51+.57*spread*cos(phase)+(allTerms ? .1*sin(phase):0);
        x=rad*cos(theta);y=(t-.5)*1.76+spread*.65*sin(phase);z=rad*sin(theta);
        const tilt=-.16;
        [x,y]=[x*cos(tilt)-y*sin(tilt),x*sin(tilt)+y*cos(tilt)];
      }else if(mode===3){
        const layer=i%3, angle=TAU*(Math.floor(i/3)+.5)/Math.ceil(N/3);
        const radius=allTerms ? .22+.7*Math.sqrt(noise):.73+.82*spread*cos(phase);
        const phi=angle+spread*sin(phase);
        x=radius*cos(phi);z=radius*sin(phi);
        y=(layer-1)*.575+.294*z+spread*.68*sin(phase);
      }else{
        const arm=i%6,angle=arm*TAU/6-PI/2;
        const frac=(Math.floor(i/6)+.5)/Math.ceil(N/6);
        const r=.16+.81*frac+spread*.54*cos(phase);
        const off=spread*.43*sin(phase)+(allTerms ? .046*sin(phase):0);
        x=cos(angle)*r-sin(angle)*off;y=sin(angle)*r+cos(angle)*off;
        z=.28*sin(arm*2+frac)+spread*sin(phase);
      }
      n.xyz=[x,y,z];
      n.tone=mode===3?i%3:mode===2?i%2*2:mode===4?i%3:Math.min(2,Math.floor((x+1)*1.5));
    }
  }
  function controls(root,onChange){
    let shape=0,palette=0,labels=true;
    try{
      const data=JSON.parse(localStorage.getItem('plancia.wiki.design')||'{}');
      if(Number.isInteger(data.shape)&&forms[data.shape])shape=data.shape;
      if(Number.isInteger(data.palette)&&themes[data.palette])palette=data.palette;
      labels=data.labels!==false;
    }catch{}
    const bar=document.createElement('div');
    bar.className='wiki-design';
    bar.innerHTML='<div class="wiki-forms" role="group" aria-label="Forma della rete">'+forms.map(([name,path],i)=>
      '<button data-form="'+i+'"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="'+path+'"/></svg>'+name+'</button>').join('')+
      '</div><div class="wiki-colors" role="group" aria-label="Colori della rete">'+themes.map(([name,a,b,c],i)=>
      '<button data-palette="'+i+'" aria-label="'+name+'" title="'+name+'" style="--swatch:linear-gradient(140deg,'+a+','+b+' 50%,'+c+')"></button>').join('')+
      '<button data-names title="Mostra o nascondi i nomi" aria-label="Etichette">Aa</button></div>';
    root.querySelector('.atlas-head').after(bar);
    function apply(reset){
      const theme=themes[palette];
      for(const [i,name] of ['a','b','c','skill','text','ground'].entries())root.style.setProperty('--wiki-'+name,theme[i+1]);
      document.body.style.setProperty('--wiki-rail',theme[1]);
      for(const b of bar.querySelectorAll('button')){
        const on=b.hasAttribute('data-names')?labels:b.hasAttribute('data-form')?+b.dataset.form===shape:+b.dataset.palette===palette;
        b.setAttribute('aria-pressed',String(on));
      }
      onChange(shape,theme,labels,reset);
    }
    bar.onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const prev=shape;
      if('form' in b.dataset)shape=+b.dataset.form;
      else if('palette' in b.dataset)palette=+b.dataset.palette;
      else labels=!labels;
      try{localStorage.setItem('plancia.wiki.design',JSON.stringify({shape,palette,labels}));}catch{}
      apply(prev!==shape);
    };
    apply(false);
  }
  const api={forms,themes,arrange,controls};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else window.WikiStyle=api;
})();
