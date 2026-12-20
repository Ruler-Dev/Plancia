'use strict';
// Proiezione 3D della Wiki. La mappa e la lista condividono le stesse identità.
(() => {
  const {sin,cos,PI}=Math;
  function glow(color){
    const s=document.createElement('canvas');s.width=s.height=64;
    const c=s.getContext('2d'),g=c.createRadialGradient(32,32,0,32,32,32);
    for(const [p,alpha] of [[0,'ff'],[.12,'ce'],[.36,'55'],[.68,'14'],[1,'00']])g.addColorStop(p,color+alpha);
    c.fillStyle=g;c.fillRect(0,0,64,64);return s;
  }
  window.PlanciaCortex=(root,onOpen)=>{
    const canvas=root.querySelector('canvas'),c=canvas.getContext('2d');
    const card=root.querySelector('.wiki-tip'),count=root.querySelector('.wiki-count');
    const control=name=>root.querySelector('[data-at="'+name+'"]');
    let sprites,ink,colors,paper,base,mode=0,showLabels=true;
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    let paused=motion.matches;
    try{
      const saved=localStorage.getItem('plancia.wiki.pause');
      if(saved!=null)paused=saved==='1';
    }catch{}
    let scene,frame=0,last=0,clock=0,hover=null,highlight=null,drag=null;
    let active=false,focused=document.hasFocus(),inView=true,busy=false;
    let yaw=0,pitch=0,zoom=1,tx=0,ty=0;
    let labels=[],hoverBox=null;
    function draw(){
      if(!scene||!active||document.hidden||!inView)return;
      const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
      const d=Math.min(devicePixelRatio,1.5);
      if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
        canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
      }
      c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);
      const {dots,edges,byNode}=scene;
      const selected=hover||highlight;
      const ax=yaw+.09*sin(clock*.28),ay=pitch+.05*sin(clock*.36);
      const ca=cos(ax),sa=sin(ax),cb=cos(ay),sb=sin(ay);
      const radial=mode===0&&scene.overview;
      const callouts=radial&&zoom<1.17&&w>535&&Math.abs(ca)>.82&&Math.abs(cb)>.82;
      const unit=Math.min(callouts?w*.339:w*.475,(h-82)*.495)*zoom;
      const scaleX=mode===0?unit:Math.min(w*.46*zoom,unit*1.54);
      const ox=w*.5+tx,oy=h*.508+ty;
      for(const n of dots){
        const t=n.phase+clock*(.73+n.phase*.06);
        const wander=n.role==='center'?0:(mode===0 ? .004:mode===1 ? .018:.009);
        const x=n.xyz[0]+wander*sin(t),y=n.xyz[1]+wander*cos(t*1.4),z=n.xyz[2]+wander*sin(t*1.7);
        const u=x*ca-z*sa,v=x*sa+z*ca;
        n.depth=v*cb+y*sb;
        const k=1/(1-.18*n.depth);
        n.px=w*.5+tx+scaleX*u*k;
        n.py=h*.508+ty+unit*(y*cb-v*sb)*k;
        n.r=(n.role==='center'?7:n.role==='anchor'?(n.node.kind===0?4.8:3.6):.66+n.phase*.114)*k*Math.min(1.6,Math.sqrt(zoom));
        n.shade=n.node.kind===2?colors[2]:ink[n.tone];
        if(mode===0&&n.role!=='center')n.r*=.82;
      }
      const neighbors=new Set(selected?[selected,...selected.adj.keys()]:[]);
      if(selected)for(const peer of selected.node.links.keys())if(byNode.has(peer))neighbors.add(byNode.get(peer));
      // Tratto e impulso usano la stessa curva di Bézier.
      function segment(a,b,phase){
        const x=a.px,y=a.py,u=b.px,v=b.py;
        const far=Math.hypot(u-x,v-y)>unit*.22;
        let x1=x,y1=y,x2=u,y2=v;
        if(far&&mode===0&&!(a.node.parent===b.node||b.node.parent===a.node)){
          const bend=.42+.10*cos(a.phase+b.phase);
          x1=ox+(x-ox)*bend;y1=oy+(y-oy)*bend;
          x2=ox+(u-ox)*bend;y2=oy+(v-oy)*bend;
        }else if(mode===3&&far){
          const h=Math.min(y,v)-Math.abs(u-x)*.16;
          x1=x;y1=h;x2=u;y2=h;
        }else if(mode===4&&far){
          const k=a.phase*.028+.28;
          x1=x+(u-ox)*k;y1=y+(v-oy)*k;
          x2=u+(x-ox)*k;y2=v+(y-oy)*k;
        }else if(mode===2&&far){
          x1=x+(u-x)*.68;y1=y;x2=u+(x-u)*.68;y2=v;
        }else if(mode===1){
          x1=x+.4*(u-x)+.165*(v-y);y1=y+.4*(v-y)-.165*(u-x);
          x2=u-.25*(u-x);y2=v-.25*(v-y);
        }
        if(phase===undefined){
          c.moveTo(x,y);c.bezierCurveTo(x1,y1,x2,y2,u,v);
        }else{
          const t=phase,q=1-t;
          return [q**3*x+3*q*q*t*x1+3*q*t*t*x2+t**3*u,q**3*y+3*q*q*t*y1+3*q*t*t*y2+t**3*v];
        }
      }
      c.globalCompositeOperation='lighter';
      for(const group of scene.lines){
        c.beginPath();c.strokeStyle=group.color;c.lineWidth=group.bold?1.05:.68;
        c.globalAlpha=selected ? .028:group.opacity;
        for(const e of group.items)segment(e.a,e.b);
        c.stroke();
      }
      if(selected){
        c.beginPath();c.globalAlpha=.78;c.lineWidth=1.25;c.strokeStyle=selected.shade;
        for(const peer of neighbors)if(peer!==selected)segment(selected,peer);
        c.stroke();
      }
      for(const n of dots){
        const x=n.px,y=n.py,r=n.r;
        if(x< -30||x>w+30||y< -30||y>h+30)continue;
        const hot=selected===n;
        c.globalAlpha=selected&&!neighbors.has(n) ? .2:Math.min(1,.76+n.depth*.34+(hot ? .3:0));
        const size=r*(hot?7:n.role==='term'?3.85:4.4);
        c.drawImage(sprites.get(n.shade),x-size,y-size,size*2,size*2);
        c.fillStyle=n.role==='term'?n.shade:paper;
        c.beginPath();
        if(n.node.kind===2){
          c.moveTo(x,y-r*1.35);c.lineTo(x+r*1.35,y);c.lineTo(x,y+r*1.35);c.lineTo(x-r*1.35,y);c.closePath();
        }else c.arc(x,y,r,0,PI*2);
        c.fill();
        if(n.node.kind===0){
          c.beginPath();c.strokeStyle=n.shade;c.lineWidth=1.2;c.arc(x,y,r+2.7,0,PI*2);c.stroke();
        }
        if(hot||n.role==='center'){
          c.strokeStyle=n.shade;c.lineWidth=1.3;
          c.beginPath();c.arc(x,y,r+5+sin(clock*3),0,PI*2);c.stroke();
        }
      }
      // Le scie percorrono esclusivamente i collegamenti del grafo.
      const stride=Math.max(1,Math.ceil(edges.length/54));
      for(let i=0;i<edges.length;i+=stride){
        let {a,b}=edges[i];
        if(selected&&a!==selected&&b!==selected)continue;
        if(a.node.links.get(b.node)==='Cited by'||a.node.links.get(b.node)==='Required by')[a,b]=[b,a];
        const f=(clock*(.29+.17*sin(a.phase))+i*.6180339)%1;
        const [x,y]=segment(a,b,f);
        c.globalAlpha=.87*sin(PI*f);
        c.drawImage(sprites.get(a.shade),x-10,y-10,20,20);
        c.fillStyle=paper;c.beginPath();c.arc(x,y,1.55,0,2*PI);c.fill();
      }
      c.globalAlpha=1;c.globalCompositeOperation='source-over';
      labels=[];
      if(callouts&&showLabels&&!selected){
        // Etichette esterne, la posizione verticale segue il settore.
        c.font='12px "Segoe UI",sans-serif';
        for(const dir of [-1,1]){
          const pack=scene.anchors.filter(n=>n.node.kind===0&&(n.px>=ox?1:-1)===dir)
            .sort((a,b)=>a.py-b.py);
          const samples=Math.min(pack.length,Math.floor((h-120)/27));
          for(let i=0;i<samples;i++){
            const n=pack[Math.floor(i*pack.length/samples)];
            const y=oy+((i+.5)/samples-.5)*Math.min(h-95,unit*2.08)-10;
            const margin=Math.max(16,Math.min(w*.29,(w*.5-unit*.91)+Math.abs(y+10-oy)*.24));
            const width=Math.min(c.measureText(n.node.label).width+14,margin-4);
            const x=dir<0?8:w-8-width;
            if(y<45||y>h-50||width<55)continue;
            let name=n.node.label;
            if(c.measureText(name).width>width-14){
              while(name.length>2&&c.measureText(name+'…').width>width-14)name=name.slice(0,-1);
              name=name.trimEnd()+'…';
            }
            const px=dir<0?x+width:x;
            c.beginPath();c.moveTo(n.px,n.py);
            c.lineTo(px-dir*9,y+10);c.lineTo(px,y+10);c.strokeStyle=n.shade+'88';c.lineWidth=.8;c.stroke();
            c.fillStyle=base+'ec';c.fillRect(x,y,width,20);c.fillStyle=paper;
            c.fillText(name,x+7,y+14);labels.push({x,y,width,n,name});
          }
        }
      }
      const candidates=selected?[...neighbors]:scene.anchors.concat(zoom>1.85?dots.filter(d=>d.role==='term'):[]);
      let limit=selected?9:callouts?0:Math.min(16,Math.floor(w/65)+Math.floor(zoom*2));
      if(hoverBox&&hover){
        const {x,y,width}=hoverBox;
        labels.push(hoverBox);
        c.fillStyle=base;c.beginPath();c.roundRect(x,y,width,20,5);c.fill();
        c.fillStyle='#fff';c.font=(hover.node.kind===0?'600 ':'')+'12px "Segoe UI",sans-serif';
        c.fillText(hoverBox.name||(hover.node.label.length>26?hover.node.label.slice(0,24)+'…':hover.node.label),x+7,y+14);
      }
      for(const n of candidates){
        if(n===hover)continue;
        if(!limit||(!showLabels&&!selected))break;
        if(n.role==='term'&&zoom<1.9&&!selected)continue;
        if(n.px<6||n.px>w-6||n.py<46||n.py>h-41)continue;
        c.font=(n.node.kind===0?'600 ':'')+'12px "Segoe UI",sans-serif';
        const text=n.node.label.length>26?n.node.label.slice(0,24)+'…':n.node.label;
        const width=c.measureText(text).width+14;
        const x=Math.max(4,Math.min(w-width-4,n.px-width/2)),y=n.py+n.r+6;
        if(y>h-54||labels.some(p=>Math.abs(p.y-y)<23&&x<p.x+p.width+5&&x+width+5>p.x))continue;
        c.fillStyle=base+'eb';c.beginPath();c.roundRect(x,y,width,20,5);c.fill();
        c.fillStyle=n.node.kind===2?colors[2]:paper;
        c.fillText(text,x+7,y+14);labels.push({x,y,width,n});limit--;
      }
      if(hover){
        card.style.left=Math.max(5,Math.min(w-card.offsetWidth-6,hover.px+15))+'px';
        card.style.top=Math.max(5,Math.min(h-card.offsetHeight-6,hover.py-card.offsetHeight-9))+'px';
      }
      if(!dots.length){
        c.font='14px "Segoe UI"';c.textAlign='center';c.fillStyle='#b9b2c5';
        c.fillText('No entries to show',w/2,h/2);c.textAlign='left';
      }
    }
    const running=()=>active&&scene?.dots.length&&focused&&inView&&!document.hidden&&!paused&&!busy&&!drag&&!hover&&!highlight;
    function tick(now){
      frame=0;if(!running())return;
      if(!last||now-last>=40){
        if(last)clock+=Math.min(.1,(now-last)/1000);
        last=now;draw();
      }
      frame=requestAnimationFrame(tick);
    }
    function sync(){
      if(frame)cancelAnimationFrame(frame);
      frame=0;last=0;draw();
      if(running())frame=requestAnimationFrame(tick);
    }
    function pick(x,y){
      if(!scene)return null;
      // Conserva l’area che ha attivato il suggerimento anche se le altre
      // etichette vengono ridisposte per mostrare i vicini del nodo.
      const contains=p=>x>=p.x&&x<=p.x+p.width&&y>=p.y&&y<=p.y+20;
      if(hover&&((hoverBox&&contains(hoverBox))||Math.hypot(x-hover.px,y-hover.py)<=hover.r+5))return hover;
      const hit=labels.find(contains);
      if(hit)return hit.n;
      let best=null,score=Infinity;
      for(const n of scene.dots){
        const dist=Math.hypot(n.px-x,n.py-y)/(n.r+5);
        if(dist<=1&&dist<score){score=dist;best=n;}
      }
      return best;
    }
    function point(n){
      hoverBox=n?labels.find(box=>box.n===n):null;
      hover=n;card.hidden=!n;canvas.style.cursor=n?'pointer':'grab';
      if(n){
        const node=n.node;
        card.firstElementChild.textContent=node.label;
        const hub=scene.center?.node;
        const summary=node.terms?int(node.terms.length)+(node.terms.length===1?' term':' terms'):
          (node.parent?.label||'Skill')+' · '+int(node.links.size)+(node.links.size===1?' link':' links');
        let reason='';
        if(hub&&node!==hub){
          if(hub.parent===node)reason='Discipline of '+hub.label;
          else if(node.parent===hub)reason='Term in '+hub.label;
          else if(hub.links.has(node))reason=hub.label+' · '+hub.links.get(node).toLowerCase()+' · '+node.label;
        }
        if(!reason&&hub&&node!==hub){
          const via=[...n.adj.keys()].find(p=>p.adj.has(scene.center));
          if(via)reason='Via '+via.node.label+' · '+via.adj.get(n).toLowerCase()+' · '+node.label;
        }
        card.lastElementChild.textContent=reason||summary;
      }
    }
    function reset(){
      yaw=pitch=tx=ty=clock=0;zoom=1;highlight=null;point(null);sync();
    }
    function scale(f,x=0,y=0){
      const k=Math.max(.55,Math.min(6,zoom*f))/zoom;
      tx=x+(tx-x)*k;ty=y+(ty-y)*k;zoom*=k;point(null);sync();
    }
    function rotate(dx,dy){
      yaw+=dx;pitch=Math.max(-1.5,Math.min(1.5,pitch+dy));point(null);sync();
    }
    canvas.onpointerdown=e=>{
      if(e.button!==0)return;
      canvas.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch,tx,ty,pan:e.shiftKey,hit:pick(e.offsetX,e.offsetY)};
      sync();
    };
    canvas.onpointermove=e=>{
      if(drag){
        if(e.pointerId!==drag.id)return;
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        if(!drag.moved&&Math.hypot(dx,dy)<4)return;
        drag.moved=true;point(null);
        if(drag.pan){tx=drag.tx+dx;ty=drag.ty+dy;}
        else{yaw=drag.yaw+dx*.008;pitch=Math.max(-1.5,Math.min(1.5,drag.pitch-dy*.008));}
        draw();return;
      }
      const n=pick(e.offsetX,e.offsetY);
      if(n!==hover){point(n);sync();}
    };
    canvas.onpointerup=e=>{
      if(!drag||e.pointerId!==drag.id)return;
      const {hit,moved}=drag;drag=null;
      if(hit&&!moved)onOpen(hit.node);else sync();
    };
    canvas.onlostpointercapture=()=>{if(drag){drag=null;sync();}};
    canvas.onpointerleave=()=>{point(null);sync();};
    canvas.onwheel=e=>{
      e.preventDefault();scale(e.deltaY<0?1.15:1/1.15,e.offsetX-canvas.clientWidth/2,e.offsetY-canvas.clientHeight/2);
    };
    const pause=control('pause');
    function playback(){
      pause.textContent=paused?'▷ Animate':'Ⅱ Pause';
      pause.setAttribute('aria-pressed',String(!paused));sync();
    }
    pause.onclick=()=>{
      paused=!paused;
      try{localStorage.setItem('plancia.wiki.pause',paused?'1':'0');}catch{}
      playback();
    };
    control('plus').onclick=()=>scale(1.25);
    control('minus').onclick=()=>scale(.8);
    control('reset').onclick=reset;
    const expand=control('expand');
    expand.onclick=()=>{
      const wide=root.classList.toggle('wiki-wide');
      expand.setAttribute('aria-expanded',String(wide));
      expand.textContent=wide?'Show index':'Expand';
    };
    canvas.onkeydown=e=>{
      const moves={ArrowRight:[.13,0],ArrowLeft:[-.13,0],ArrowUp:[0,.13],ArrowDown:[0,-.13]};
      if(Object.hasOwn(moves,e.key))rotate(...moves[e.key]);
      else if(e.key==='Home')reset();
      else if(e.key===' ')pause.click();
      else if(e.key==='+'||e.key==='=')scale(1.25);
      else if(e.key==='-')scale(.8);
      else if(e.key==='Escape'&&root.classList.contains('wiki-wide'))expand.click();
      else return;
      e.preventDefault();
    };
    window.addEventListener('focus',()=>{focused=true;sync();});
    window.addEventListener('blur',()=>{focused=false;point(null);sync();});
    document.addEventListener('visibilitychange',sync);
    motion.addEventListener('change',()=>{if(motion.matches){paused=true;playback();}});
    new ResizeObserver(sync).observe(canvas);
    new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;sync();}).observe(canvas);
    function rebuild(){
      window.WikiStyle.arrange(scene,mode);
      const bundles=new Map();
      for(const edge of scene.edges){
        const {a,b,member}=edge;
        const bold=a.role==='center'||b.role==='center'||a.node.kind===2||b.node.kind===2;
        const color=(a.node.kind===2||b.node.kind===2)?colors[2]:ink[member?b.tone:a.tone];
        const opacity=bold?(scene.dots.length>200 ? .125:.42):member ? (mode===0 ? .19:.32):scene.dots.length>200?(mode===0 ? .105:.057):.19;
        const key=color+opacity;
        if(!bundles.has(key))bundles.set(key,{color,opacity,bold,items:[]});
        bundles.get(key).items.push(edge);
      }
      scene.lines=[...bundles.values()];
    }
    window.WikiStyle.controls(root,(form,theme,names,center)=>{
      mode=form;showLabels=names;
      ink=theme.slice(1,4);paper=theme[5];base=theme[6];
      colors=[ink[0],ink[1],theme[4]];
      sprites=new Map([...new Set([...colors,...ink])].map(color=>[color,glow(color)]));
      if(scene)rebuild();
      if(center)reset();else sync();
    });
    playback();
    return {
      update(show,benchmark){
        if(active===show&&busy===benchmark)return;
        active=show;busy=benchmark;
        if(!active){drag=null;highlight=null;point(null);}
        sync();
      },
      highlight(node){
        highlight=scene?.byNode.get(node)||null;
        sync();
      },
      camera(){return {yaw,pitch,tx,ty,zoom,clock};},
      set(next,previous){
        scene=next;
        scene.anchors=scene.dots.filter(d=>d.role!=='term');
        if(!scene.center){
          // Alterna discipline e skill senza penalizzare i gruppi, che non hanno citazioni proprie.
          const skills=scene.anchors.filter(d=>d.node.kind===2);
          const others=scene.anchors.filter(d=>d.node.kind!==2);
          scene.anchors=[];
          for(let i=0;i<others.length;i++){
            scene.anchors.push(others[i]);
            if(i%3===2&&skills.length)scene.anchors.push(skills.shift());
          }
          scene.anchors.push(...skills);
        }
        rebuild();
        count.textContent=int(scene.dots.length)+(scene.dots.length===1?' node · ':' nodes · ')+int(scene.edges.length)+(scene.edges.length===1?' link':' links');
        if(previous){
          ({yaw,pitch,tx,ty,zoom,clock}=previous);
          highlight=null;point(null);sync();
        }else reset();
      }
    };
  };
})();
