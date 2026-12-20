'use strict';
(() => {
  const valid = Number.isFinite;
  const colors = ['#ff8938','#b081ff','#ffce7a','#f283be','#9687ff','#e5b4ff'];
  const {sin,cos,PI} = Math;
  const circle = (ctx,x,y,r,color) => {
    ctx.beginPath(); ctx.arc(x,y,r,0,PI*2); ctx.fillStyle=color; ctx.fill();
  };
  function line(c,a,b,color,width=1) {
    c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.lineWidth=width; c.strokeStyle=color; c.stroke();
  }
  function viewport(canvas, render, azimuth, tilt) {
    let a=azimuth,b=tilt,drag,frame;
    const paint = () => {
      frame=0;
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h) return;
      const d=Math.min(devicePixelRatio,2);
      if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
        canvas.width=Math.round(w*d); canvas.height=Math.round(h*d);
      }
      const c=canvas.getContext('2d');
      c.setTransform(d,0,0,d,0,0); c.clearRect(0,0,w,h);
      render(c,w,h,([x,y,z])=>{
        const depth=x*sin(a)+z*cos(a);
        return [x*cos(a)-z*sin(a), y*cos(b)-depth*sin(b),depth*cos(b)+y*sin(b)];
      });
    };
    const draw=()=>{if(!frame) frame=requestAnimationFrame(paint);};
    const reset=()=>{a=azimuth;b=tilt;draw();};
    const move=(x,y)=>{a+=x;b=Math.max(-1.35,Math.min(1.35,b+y));draw();};
    canvas.onpointerdown=e=>{
      if(e.button!==0) return;
      canvas.setPointerCapture(e.pointerId); drag=e;
    };
    canvas.onpointermove=e=>{
      if(!drag||drag.pointerId!==e.pointerId) return;
      move((e.clientX-drag.clientX)*.009,(drag.clientY-e.clientY)*.009);drag=e;
    };
    canvas.onlostpointercapture=()=>{drag=null;};
    canvas.ondblclick=reset;
    canvas.onkeydown=e=>{
      const delta={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,.12],ArrowDown:[0,-.12]}[e.key];
      if(delta){move(...delta);e.preventDefault();}
      if(e.key==='Home') reset();
    };
    const observer=new ResizeObserver(draw);observer.observe(canvas);
    draw();
    return {draw,reset,dispose(){observer.disconnect();cancelAnimationFrame(frame);}};
  }

  let pulse,last;
  function mount(el){
    pulse=el.querySelector('#pulse');
  }
  function trend(values){
    const a=values.slice(0,24).reverse();
    if(a.length<2)return '';
    const min=Math.min(...a),span=Math.max(...a)-min;
    const points=a.map((v,i)=>(i*78/(a.length-1)+1).toFixed(1)+','+(span?25-22*(v-min)/span:14).toFixed(1));
    return '<svg class="pulse-line" viewBox="0 0 80 28" aria-hidden="true"><polyline points="'+points.join(' ')+'"/></svg>';
  }
  function requestInsights(s) {
    const runner=s.runner;
    if(!['ready','external'].includes(runner.status)) return '';
    const ctx=runner.activeCtx || s.presets.find(p=>p.id===runner.presetId)?.ctx;
    const requests=(s.proxy?.requests||[]).filter(r=>
      r.model===runner.modelId && (!runner.startedAt||r.t>=runner.startedAt) &&
      r.method==='POST' && /^\/(?:v1\/)?(?:chat\/completions|completions?|responses|messages|infill)\/?$/.test(r.path) &&
      !r.aborted&&!r.failed);
    const active=requests.filter(r=>!r.done);
    const end=r=>r.t+(r.ms||0);
    const last=requests.filter(r=>r.done&&r.status>=200&&r.status<300)
      .sort((a,b)=>end(b)-end(a))[0];
    const label=r=>'#'+esc(r.n)+' · '+esc(r.client||'API');
    const generating=active.filter(r=>valid(r.firstTokMs)||r.liveTokens>0).length;
    const live=active.length===1
      ? label(active[0])+' · '+(generating?'Streaming':'Waiting for first token')
      : active.length?int(active.length)+' in progress · '+int(generating)+' streaming':'';
    const capacity=valid(ctx)&&ctx>0;
    const header='<header><b>Context window</b><span>'+
      (last?'Last completed · '+label(last)+' · '+clock(end(last)):'Waiting for a completed request')+
      '</span>'+(live?'<em>'+live+'</em>':'')+'</header>';
    if(!last)return header+'<div class="window-wait">'+(capacity?int(ctx)+' tokens available per request. ':'')+
      'Usage appears when the engine reports token counts.</div>';

    // Cached tokens are already part of the prompt. Concurrent requests have separate windows.
    const {promptTokens:input,outputTokens:output,cachedTokens:cached}=last;
    const count=x=>valid(x)&&x>=0;
    const reuse=count(cached)&&count(input)&&cached<=input;
    const used=count(input)&&count(output)?input+output:null;
    const known=capacity&&valid(used);
    const pct=known?100*used/ctx:null;
    const parts=[['cached',reuse?cached:null,'Cached'],['fresh',reuse?input-cached:input,reuse?'New input':'Input'],['generated',output,'Output']];
    const track=known?'<div class="window-track" aria-hidden="true">'+parts.map(([key,n])=>
      count(n)?'<i class="'+key+'" style="width:'+100*n/ctx+'%"></i>':'').join('')+'</div>':'';
    const legend=parts.map(([key,n,title])=>count(n)?'<span class="'+key+'">'+title+' <b>'+int(n)+'</b></span>':'').join('');
    const rate=(v,source)=>count(v)?(source==='proxy'?'≈':'')+num(v,1)+' <small>tok/s</small>':'—';
    const metrics=[['Prefill',rate(last.prefillTokS,last.prefillSource)],['Decode',rate(last.tokS,last.tokSSource)],
      ['First token',count(last.firstTokMs)?dur(last.firstTokMs):'—'],['Total time',count(last.ms)?dur(last.ms):'—']];
    return header+'<div class="window-body"><div><div class="window-count">'+
      (known?'<strong>'+num(pct,1)+'%</strong> ':'')+(valid(used)?int(used):'—')+
      (capacity?' / '+int(ctx):'')+' tokens'+(known?' · '+int(Math.max(0,ctx-used))+' left':'')+'</div>'+
      track+'<div class="window-key">'+legend+'</div></div><dl>'+
      metrics.map(([name,value])=>'<div><dt>'+name+'</dt><dd>'+value+'</dd></div>').join('')+
      '</dl></div>';
  }
  function update(s,visible) {
    if(!visible||!s) return;
    draw('#request-insights',requestInsights(s));
    const t=s.proxy?.totals||{},rows=(s.proxy?.requests||[]).filter(r=>r.done&&!r.aborted&&!r.failed&&r.status<400);
    const rates=rows.map(r=>r.tokS).filter(valid);
    const prefill=rows.map(r=>r.prefillTokS).filter(valid);
    const mean=a=>a.length?num(a.reduce((x,y)=>x+y,0)/a.length,1):'—';
    const estimated=(key)=>rows.some(r=>r[key]==='proxy')?' · includes estimates':'';
    const items=[
      ['Requests · all models',valid(t.count)?int(t.count):'—','',valid(t.active)?int(t.active)+' in progress':'Current session',[]],
      ['Average prefill',mean(prefill),'tok/s',prefill.length?int(prefill.length)+(prefill.length===1?' sample':' samples')+estimated('prefillSource'):'Waiting for data',prefill],
      ['Average decode',mean(rates),'tok/s',rates.length?int(rates.length)+(rates.length===1?' sample':' samples')+estimated('tokSSource'):'Waiting for data',rates],
      ['Peak decode',rates.length?num(Math.max(...rates),1):'—','tok/s',rates.length?'Recent answers'+estimated('tokSSource'):'Waiting for data',[]]
    ];
    const key=JSON.stringify(items);
    if(key!==last){
      pulse.innerHTML=items.map(([label,value,unit,detail,series])=>
        '<article><div>'+label+'</div>'+
        '<strong>'+value+'</strong> <span>'+unit+'</span><small>'+detail+'</small>'+trend(series)+'</article>').join('');
      last=key;
    }
  }
  let lastMap,plot;
  function compare(el,series){
    const signature=JSON.stringify(series);
    if(signature===lastMap) return;
    lastMap=signature;
    plot?.dispose();plot=null;
    el.hidden=!series.length;
    if(!series.length){el.replaceChildren();return;}
    const ranked=series.slice().sort((a,b)=>(b.speed??-1)-(a.speed??-1));
    const scored=ranked.some(r=>valid(r.score));
    const third=scored?'score':'prefill';
    const comparable=new Set(ranked.map(r=>r.tested)).size<=1;
    const max=k=>Math.max(1,...ranked.map(r=>r[k]??0));
    const xMax=max('speed'),zMax=max('latency'),yMax=scored?100:max(third);
    const color=i=>colors[i%colors.length];
    const value=(n,unit='')=>valid(n)?num(n,2)+unit:'—';
    const points=ranked.map((r,i)=>({...r,i})).filter(r=>[r.speed,r.latency,r[third]].every(valid));
    const label=scored?'Accuracy %':'Prefill tok/s';
    const missing=series.length-points.length;
    el.innerHTML='<header><div><div class="nn-kicker">Performance · 3D</div><h2>Average comparison</h2></div>'+
      (points.length?'<button class="btn sm ghost">Reset view</button>':'')+'</header>'+
      (scored&&!comparable?'<p class="nn-warning">Scored prompts differ between series. Filter by the same task before comparing percentages.</p>':'')+
      (points.length?'<canvas tabindex="0" aria-label="3D chart of decode, time to first token and '+label+'. Data is in the table. Drag or use the arrow keys."></canvas>'+
      '<div class="nn-hint">Drag to rotate · Select a name to highlight its point</div>':'')+
      (missing?'<p class="nn-hint">'+missing+' series shown only in the table because of missing measurements.</p>':'')+
      '<div class="nn-scroll"><table><thead><tr><th>Series</th><th>Decode tok/s</th><th>Peak</th><th>Prefill tok/s</th><th>First token</th><th>Accuracy</th><th>Scored</th><th>Errors / trials</th></tr></thead><tbody>'+
      ranked.map((r,i)=>'<tr style="--ink:'+color(i)+'"><td><button data-rank="'+i+'" aria-pressed="false">'+(i+1)+' · '+esc(r.name)+'</button></td>'+
        '<td><div class="nn-bar" style="--fill:'+100*(r.speed||0)/xMax+'%">'+value(r.speed)+'</div></td><td>'+value(r.max)+'</td><td>'+value(r.prefill)+'</td><td>'+value(r.latency,' ms')+
        '</td><td>'+value(r.score,'%')+'</td><td>'+int(r.samples)+'</td><td>'+r.errors+' / '+r.jobs+'</td></tr>').join('')+
      '</tbody></table></div>';
    let selected=-1;
    const buttons=el.querySelectorAll('[data-rank]');
    if(!points.length){buttons.forEach(b=>b.disabled=true);return;}
    plot=viewport(el.querySelector('canvas'),(c,w,h,rotate)=>{
      const scale=Math.min(w*.25,h*.442);
      function project(x,y,z){
        const [u,v]=rotate([(x-.5)*1.98,(.5-y)*1.06,(z-.5)*1.24]);
        return [w/2+u*scale,h*.52+v*scale];
      }
      for(let j=0;j<=5;j++){
        const k=j/5;
        line(c,project(k,0,0),project(k,0,1),'#384c6e');
        line(c,project(0,0,k),project(1,0,k),'#384c6e');
        line(c,project(0,k,0),project(0,k,1),'#30213e');
        line(c,project(0,k,1),project(1,k,1),'#243354');
      }
      c.font='12px Segoe UI';c.textBaseline='middle';
      function text(str,[x,y],dy,ink){
        const width=c.measureText(str).width;
        x=Math.min(w-width-16,Math.max(16,x-width/2));y=Math.min(h-15,Math.max(15,y+dy));
        c.fillStyle='#0a1326e6'; c.fillRect(x-5,y-10,width+10,20); c.fillStyle=ink;c.fillText(str,x,y);
      }
      const origin=project(0,0,0);
      [[project(1,0,0),'Decode · '+num(xMax)+' tok/s',colors[0]],
       [project(0,0,1),'First token · '+num(zMax)+' ms',colors[1]],
       [project(0,1,0),label+' · '+num(yMax),colors[2]]].forEach(([end,name,ink])=>{
        line(c,origin,end,ink,1.5);text(name,end,end[1]<origin[1]?-16:16,ink);
      });
      text('0',origin,13,'#b7c8e6');
      const positioned=[];
      for(const r of points.slice().sort((a,b)=>Number(a.i===selected)-Number(b.i===selected))){
        const x=r.speed/xMax,z=r.latency/zMax,top=project(x,r[third]/yMax,z),base=project(x,0,z),ink=color(r.i);
        c.globalAlpha=selected===-1||selected===r.i?1:.24;
        line(c,base,top,ink+'bb',1.5);
        circle(c,...base,3,ink);
        circle(c,...top,16,ink+'24');circle(c,...top,9,ink+'68');circle(c,...top,5,ink);circle(c,...top,2,'white');
        const name=(r.i+1)+' · '+(r.name.length>26?r.name.slice(0,23)+'…':r.name);
        let dy=-20;
        while(dy>-90&&positioned.some(([u,v])=>Math.abs(u-top[0])<140&&Math.abs(v-top[1]-dy)<22)) dy-=23;
        if(selected===r.i || (selected===-1 && points.length<=10)){
          text(name,top,selected===r.i?-22:dy,ink);positioned.push([top[0],top[1]+dy]);
        }
        c.globalAlpha=1;
      }
    },.62,.49);
    function select(i){
      selected=i;
      buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j))); plot.draw();
    }
    el.querySelector('header button').onclick=()=>{select(-1);plot.reset();};
    buttons.forEach((b,i)=>{
      b.disabled=!points.some(r=>r.i===i);
      b.onclick=()=>select(selected===i?-1:i);
    });
  }
  window.PlanciaNeural={mount,update,compare};
})();
