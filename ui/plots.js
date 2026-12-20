'use strict';
// Una sola scena alla volta. Nessun ciclo di rendering quando il grafico è fermo.
(() => {
  const palette=['#ff7925','#9756ff','#ffbf62','#e15bb9','#d3acff','#ff5e65','#facda1','#ba82ff'];
  const modes=['Matrice','Traiettorie','Dispersione','Accuratezza','Prefill','Primo token','Ripetizioni'];
  const valid=Number.isFinite;
  // Ogni curva confronta le ripetizioni con la prima dello stesso prompt.
  // Una esecuzione fissa prompt, skill e parametri per tutti i preset.
  function repetitions(rows){
    const paths=new Map(), buckets=new Map();
    for(const r of rows){
      if(!r.run||!r.preset||!r.prompt||!['motore','proxy'].includes(r.source)||
         !Number.isInteger(r.iteration)||r.iteration<1||r.iteration>20)continue;
      const key=JSON.stringify([r.run,r.preset,r.prompt]);
      if(!paths.has(key))paths.set(key,new Map());
      const seq=paths.get(key);
      seq.set(r.iteration,seq.has(r.iteration)||r.error||!valid(r.speed)||r.speed<=0?null:r);
    }
    for(const seq of paths.values()){
      const first=seq.get(1);
      if(!first)continue;
      let usable=false;
      for(const [i,row] of seq){
        if(i===1||row?.source!==first.source)continue;
        if(!buckets.has(i))buckets.set(i,[]);
        buckets.get(i).push(100*row.speed/first.speed);
        usable=true;
      }
      if(usable){
        if(!buckets.has(1))buckets.set(1,[]);
        buckets.get(1).push(100);
      }
    }
    const result=[];
    for(const [iteration,a] of buckets){
      a.sort((x,y)=>x-y);
      result[iteration-1]={iteration,n:a.length,ratio:(a[(a.length-1)>>1]+a[a.length>>1])/2};
    }
    return result;
  }
  if(typeof module!=='undefined'&&module.exports){module.exports={repetitions};return;}
  let root,stage,overlay,output,tip,gl,renderer,scene,camera,observer,drag,frame,context,angles;
  let mode=0,hidden=false,version=0,last='',data=[],groups=[],marks=[],labels=[],hits=[],highlight=-1;
  function reset(){angles=[.57,.49,1];paint();}
  function dispose(){
    if(!scene)return;
    const items=new Set();
    scene.traverse(o=>{if(o.geometry)items.add(o.geometry);if(o.material)items.add(o.material);});
    items.forEach(item=>item.dispose());scene.clear();scene=null;
  }
  function suspend(){
    if(!last&&!renderer)return;
    version++;last='';observer?.disconnect();cancelAnimationFrame(frame);frame=0;
    dispose(); renderer?.dispose();renderer?.forceContextLoss(); renderer=null;context=null;
    if(stage)stage.replaceChildren();
    hits=[];marks=[];labels=[];
  }
  function mount(el){
    root=el;
    root.innerHTML='<header class="plot-top"><div><div class="nn-kicker">Laboratorio · WebGL</div><h2>Profili di inferenza</h2></div>'+
      '<div class="row"><button class="btn sm" data-gl3="reset">Centra</button><button class="btn sm" data-gl3="hide">Disattiva WebGL</button></div></header>'+
      '<div class="plot-modes">'+modes.map((n,i)=>'<button class="btn sm" data-mode="'+i+'">'+n+'</button>').join('')+'</div>'+
      '<p class="hint plot-caption"></p><div class="plot-stage"></div><div class="plot-key"></div><div class="plot-prompts"></div><div class="nn-hint plot-help">Trascina per ruotare · Frecce e tasti + / − per navigare · Passa su un punto per i valori</div>';
    stage=root.querySelector('.plot-stage');output=root.querySelector('.plot-caption');
    root.onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      if(b.dataset.gl3==='reset')reset();
      if(b.dataset.gl3==='hide'){hidden=!hidden;suspend();refresh();}
      if(b.dataset.mode!==undefined){mode=Number(b.dataset.mode);highlight=-1;refresh();}
      if(b.dataset.series!==undefined){highlight=highlight===+b.dataset.series?-1:+b.dataset.series;refresh();}
    };
  }
  function turn(dx,dy,scale=1){
    angles[0]+=dx; angles[1]=Math.min(1.34,Math.max(.05,angles[1]+dy));
    angles[2]=Math.min(2.4,Math.max(.55,angles[2]*scale));paint();
  }
  function controls(canvas){
    canvas.tabIndex=0;
    canvas.setAttribute('aria-label','Grafico WebGL interattivo. I dati sono nella tabella dei risultati.');
    canvas.onpointerdown=e=>{if(e.button===0){canvas.setPointerCapture(e.pointerId);drag=e;tip.hidden=true;}};
    canvas.onlostpointercapture=()=>{drag=null;};
    canvas.onpointerleave=()=>{tip.hidden=true;};
    canvas.onpointermove=e=>{
      if(drag){turn((drag.clientX-e.clientX)*.009,(e.clientY-drag.clientY)*.008);drag=e;return;}
      let distance=19,point;
      for(const p of hits){
        const d=Math.hypot(e.offsetX-p.x,e.offsetY-p.y);
        if(d<distance){distance=d;point=p;}
      }
      tip.hidden=!point;
      if(!point)return;
      tip.textContent=point.text;
      tip.style.left=Math.max(0,Math.min(e.offsetX+12,stage.clientWidth-tip.offsetWidth-6))+'px';
      tip.style.top=Math.max(0,Math.min(e.offsetY+12,stage.clientHeight-tip.offsetHeight-6))+'px';
    };
    canvas.onkeydown=e=>{
      const delta={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,.12],ArrowDown:[0,-.12],'+':[0,0,1.1],'-':[0,0,.91]}[e.key];
      if(delta){turn(...delta);e.preventDefault();}
      if(e.key==='Home')reset();
    };
  }
  async function refresh(){
    const token=++version;
    root.querySelector('[data-gl3=hide]').textContent=hidden?'Attiva WebGL':'Disattiva WebGL';
    root.querySelector('[data-gl3=reset]').disabled=hidden;
    for(const b of root.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed',String(+b.dataset.mode===mode));
    stage.hidden=hidden;
    root.querySelector('.plot-help').hidden=hidden;
    const key=root.querySelector('.plot-key');key.hidden=hidden;
    root.querySelector('.plot-prompts').hidden=hidden;
    if(hidden){output.textContent='WebGL spento. Rimangono disponibili la proiezione leggera e le tabelle.';return;}
    key.innerHTML=groups.map((g,i)=>'<button class="btn sm ghost" data-series="'+i+'" aria-pressed="'+(i===highlight)+'" style="color:'+palette[i]+'">'+(i+1)+' · '+esc(g.name)+'</button>').join('');
    try{
      if(!renderer){
        gl=await import('/vendor/three.module.js');
        if(token!==version)return;
        const canvas=document.createElement('canvas');
        context=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'});
        if(!context)throw Error('WebGL 2 non disponibile');
        renderer=new gl.WebGLRenderer({canvas,context,alpha:true,antialias:true});
        camera=new gl.OrthographicCamera(-1,1,1,-1,.1,80);
        overlay=document.createElement('canvas');overlay.className='labels';overlay.setAttribute('aria-hidden','true');
        tip=document.createElement('div');tip.className='plot-tip';tip.hidden=true;
        stage.replaceChildren(canvas,overlay,tip);controls(canvas);
        canvas.addEventListener('webglcontextlost',()=>{if(renderer?.domElement===canvas)fallback();});
        observer=new ResizeObserver(paint);observer.observe(stage);reset();
      }
      create();paint();
    }catch(e){if(token===version)fallback();}
  }
  function fallback(){
    hidden=true;suspend();refresh();
    output.textContent='WebGL 2 non disponibile. Usa il grafico leggero e i valori esatti qui sotto.';
  }
  function update(el,rows,running){
    const signature=JSON.stringify([running,rows]);
    if(signature===last)return;
    if(!root)mount(el);
    if(!rows.length||running){
      suspend();root.hidden=true;
      last=signature;return;
    }
    root.hidden=false; last=signature;
    data=rows.filter(r=>!r.error).reverse();
    const rate=new Map();
    for(const r of rows){
      if(!rate.has(r.series))rate.set(r.series,{sum:0,count:0,first:r});
      if(!r.error&&valid(r.speed)){const a=rate.get(r.series);a.sum+=r.speed;a.count++;}
    }
    const avg=a=>a.count?a.sum/a.count:-1;
    groups=[...rate.values()].sort((a,b)=>avg(b)-avg(a)).slice(0,8).map(a=>a.first);
    highlight=-1;refresh();
  }
  function create(){
    dispose();scene=new gl.Scene();marks=[];labels=[];tip.hidden=true;
    const grid=new gl.GridHelper(8,10,0x765672,0x352638);
    grid.scale.z=.66;scene.add(grid);
    scene.add(new gl.HemisphereLight(0xfff0ff,0xa679ff,1.25));
    const key=new gl.DirectionalLight(0xffe6d4,2.1);key.position.set(6,9,5);scene.add(key);
    const V=(x,y,z)=>new gl.Vector3(x,y,z);
    function path(points,color,opacity=1){
      if(points.length<2)return;
      scene.add(new gl.Line(new gl.BufferGeometry().setFromPoints(points),new gl.LineBasicMaterial({color,transparent:true,opacity})));
    }
    function label(pos,text,color='#bfb5cf'){labels.push({pos,text,color});}
    const series=groups.map(g=>data.filter(r=>g.series===r.series));
    const limited=new Set(data.map(r=>r.series)).size>groups.length;
    const prompts=[...new Map(data.map(r=>[r.prompt,r.label])).entries()].slice(0,12);
    const slot=(i,n,span)=>span*((i+.5)/n-.5);
    const peak=(k,rows=data)=>Math.max(1,...rows.map(r=>valid(r[k])?r[k]:0));
    const metric=['speed','speed','speed','score','prefill','delay','ratio'][mode];
    const unit=[' tok/s',' tok/s',' tok/s','%',' tok/s',' ms','%'][mode];
    const cycles=mode===6?series.map(repetitions):[];
    const yMax=mode===3?100:mode===6?Math.max(110,peak('ratio',cycles.flat())):peak(metric);
    const height=v=>v*3.65/yMax;
    const message=[
      'Altezza media di decode per prompt e serie in tok/s. Ogni riga corrisponde a una serie.',
      'Decode in tok/s per prova, in ordine cronologico all’interno di ogni serie. I vuoti interrompono la linea.',
      'Una sfera per prova con tutte e tre le misure. Altezza del decode, larghezza del prefill e profondità del tempo al primo token.',
      'Percentuale media di campi corretti per esercizio e serie. I dischi sul piano indicano zero.',
      'Prefill medio per prompt e serie in tok/s. Le colonne più alte indicano maggiore velocità.',
      'Tempo medio al primo token per prompt e serie in ms. Le colonne più basse indicano una risposta più rapida.',
      'Ripetizioni · Mediana del decode rispetto alla prima prova (100%). Ogni rapporto usa la stessa esecuzione, configurazione, fonte e prompt. Servono almeno due prove riuscite.'
    ];
    const barrels=[0,3,4,5].includes(mode), xMax=peak('prefill'),zMax=peak('delay');
    const count=Math.max(1,...(mode===6?cycles:series).map(a=>a.length));
    const sphere=new gl.SphereGeometry(1,12,10),box=new gl.BoxGeometry(1,1,1);
    for(let i=0;i<5;i++){
      const y=3.65*i/4;
      path([V(-4,y,2.64),V(-4,y,-2.64),V(4,y,-2.64)],0x896499,.26);
      label(V(-4.42,y,2.64),num(yMax*i/4,1)+(unit==='%'?'%':''));
    }
    label(V(-4,4.14,2.64),['Decode tok/s','Decode tok/s','Decode tok/s','Score','Prefill tok/s','TTFT ms','Decode relativo'][mode],'#ffaf74');
    if(barrels){
      prompts.forEach(([id,name],i)=>label(V(slot(i,prompts.length,8),0,3.06),'P'+(i+1)));
    }else if(mode===6){
      for(let j=0;j<count;j++)if(count<=10||j%2===0||j===count-1)label(V(slot(j,count,8),0,3.06),'R'+(j+1));
      path([V(-4,height(100),2.64),V(4,height(100),2.64)],0xffe6c6,.7);
    }else if(mode===2){
      label(V(3,0,3),'Prefill · '+num(xMax)+' tok/s','#d4a9ff');
      label(V(4,0,-2.84),'TTFT · '+num(zMax)+' ms','#ffa633');
    }else{
      label(V(-3.7,0,3),'Prova 1');label(V(3.7,0,3),'Prova '+count);
    }
    series.forEach((rows,i)=>{
      const ink=palette[i],alpha=highlight===-1||highlight===i?1:.13;
      const z=slot(i,series.length,5.25);
      const mat=new gl.MeshStandardMaterial({color:ink,emissive:ink,emissiveIntensity:.21,roughness:.48,opacity:alpha,transparent:alpha<1});
      function mark(pos,desc,block=false){
        const mesh=new gl.Mesh(block?box:sphere,mat);
        mesh.position.copy(pos);
        if(block){
          mesh.position.y=pos.y/2;
          mesh.scale.set(Math.min(.82,5.6/prompts.length),pos.y,Math.min(.8,3.8/series.length));
        }else mesh.scale.setScalar(mode===2?.091:.081);
        scene.add(mesh);marks.push({pos,text:groups[i].name+'\n'+desc,color:ink,show:alpha===1});
      }
      if(mode!==2)label(V(4.35,0,z),'S'+(i+1),ink);
      if(barrels){
        prompts.forEach(([id,name],j)=>{
          const values=rows.filter(r=>r.prompt===id&&valid(r[metric])).map(r=>r[metric]);
          if(!values.length)return;
          const mean=values.reduce((a,b)=>a+b)/values.length;
          mark(V(slot(j,prompts.length,8),height(mean),z),'P'+(j+1)+' · '+name+'\n'+num(mean,2)+unit+' · n = '+int(values.length),mean>0);
        });
      }else if(mode===6){
        let points=[];
        for(let j=0;j<cycles[i].length;j++){
          const r=cycles[i][j];
          if(!r){path(points,ink,alpha);points=[];continue;}
          const pos=V(slot(j,count,8),height(r.ratio),z);
          points.push(pos);
          mark(pos,'Ripetizione '+r.iteration+'\n'+num(r.ratio,1)+'% · n = '+int(r.n));
        }
        path(points,ink,alpha);
      }else{
        let points=[];
        rows.forEach((r,j)=>{
          if(!valid(r.speed)){path(points,ink,alpha);points=[];return;}
          if(mode===2&&(!valid(r.delay)||!valid(r.prefill)))return;
          const x=mode===2?8*r.prefill/xMax-4:slot(j,count,8);
          const pos=V(x,height(r.speed),mode===2?2.64-5.28*r.delay/zMax:z);
          let desc=r.label+' · prova '+(j+1)+'\n'+num(r.speed,2)+' tok/s';
          if(mode===2){
            desc+='\nPrefill '+num(r.prefill)+' tok/s · '+num(r.delay)+' ms';
            path([pos,V(x,0,pos.z)],ink,.3*alpha);
          }else points.push(pos);
          mark(pos,desc);
        });
        if(mode===1)path(points,ink,alpha);
      }
    });
    if(!marks.length){sphere.dispose();box.dispose();}
    const clipped=barrels&&new Set(data.map(r=>r.prompt)).size>prompts.length;
    output.textContent=message[mode]+(limited?' Prime 8 serie.':'')+(clipped?' Primi 12 prompt.':'')+
      (!marks.length?' Nessuna misura disponibile con questi filtri.':'');
    root.querySelector('.plot-prompts').innerHTML=barrels?prompts.map(([,name],i)=>'<span><b>P'+(i+1)+'</b> '+esc(name)+'</span>').join(''):'';
    stage.hidden=!marks.length;
    root.querySelector('.plot-help').hidden=!marks.length;
  }
  function paint(){
    if(frame||!renderer)return;
    frame=requestAnimationFrame(()=>{
      frame=0; const w=stage.clientWidth,h=stage.clientHeight;
      if(!w||!h||!renderer||!scene)return;
      const [yaw,pitch,scale]=angles;
      const ratio=Math.min(1.5,devicePixelRatio);
      const size=Math.max(4.4,h*5.65/w)/scale;
      Object.assign(camera,{left:-size*w/h,right:size*w/h,top:size,bottom:-size});
      camera.position.set(17*Math.sin(yaw)*Math.cos(pitch),1.53+17*Math.sin(pitch),17*Math.cos(yaw)*Math.cos(pitch));
      camera.lookAt(0,1.53,0);camera.updateProjectionMatrix();
      if(overlay.width!==Math.round(w*ratio)||overlay.height!==Math.round(h*ratio)){
        overlay.width=Math.round(w*ratio);overlay.height=Math.round(h*ratio);
        renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);
      }
      renderer.render(scene,camera);
      const c=overlay.getContext('2d');c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,w,h);
      const project=pos=>{const p=pos.clone().project(camera); return {x:w*(1+p.x)/2,y:h*(1-p.y)/2};};
      hits=marks.filter(m=>m.show).map(m=>({...m,...project(m.pos)}));
      c.font='12px Segoe UI';c.textAlign='center';
      const taken=[];
      function place(x,y,width){
        const half=width/2+4;
        if(x<half||x>w-half||y<10||y>h-10||
           taken.some(p=>Math.abs(p.y-y)<20&&Math.abs(p.x-x)<p.half+half+3))return false;
        taken.push({x,y,half});return true;
      }
      for(const l of labels){
        const {x,y}=project(l.pos);
        if(!place(x,y,c.measureText(l.text).width))continue;
        c.fillStyle=l.color;c.fillText(l.text,x,y+4);
      }
      if(hits.length<=16)for(const m of hits){
        c.fillStyle=m.color;
        const value=m.text.split('\n')[2]?.split(' · ')[0];
        if(value){
          const width=c.measureText(value).width;
          const y=[m.y-20,m.y+20].find(y=>
            !hits.some(p=>p!==m&&Math.abs(p.x-m.x)<width/2+10&&Math.abs(p.y-y)<15)&&place(m.x,y,width));
          if(y===undefined)continue;
          c.fillStyle='#080509ee';c.fillRect(m.x-width/2-4,y-9,width+8,18);
          c.fillStyle=m.color;c.fillRect(m.x-width/2-4,y-9,2,18);
          c.fillStyle='#fff7f4';c.fillText(value,m.x,y+4);
        }
      }
    });
  }
  window.PlanciaPlots={suspend,update};
})();
