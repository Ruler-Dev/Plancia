'use strict';
// Una particella per voce. Anche i legami usati per disporre le discipline
// vengono dalle citazioni dei loro termini, comprese le voci fuori campo.
(() => {
  const {sin,cos,sqrt,PI}=Math;
  const cached=new WeakMap();
  function hash(node){
    let h=2166136261;
    for(const c of node.id)h=Math.imul(h^c.charCodeAt(0),16777619);
    return (h>>>0)/4294967296;
  }
  function regions(graph){
    if(cached.has(graph))return cached.get(graph);
    const roots=[...graph.groups,...graph.abilities];
    const anchors=new Map(roots.map((node,i)=>{
      const a=i*2.399963, r=sqrt((i+.6)/roots.length);
      return [node,{node,x:r*cos(a),y:r*sin(a),z:.67*sin(PI*2*hash(node)),weights:new Map()}];
    }));
    for(const n of graph.nodes){
      const a=anchors.get(n.parent||n);
      for(const other of n.links.keys()){
        const b=anchors.get(other.parent||other);
        if(a!==b)a.weights.set(b,(a.weights.get(b)||0)+1);
      }
    }
    const list=[...anchors.values()];
    // Forze di separazione e di richiamo. La profondità fa parte della distanza.
    for(let step=0;step<90;step++){
      for(const a of list){
        a.dx=-.033*a.x;a.dy=-.036*a.y;a.dz=-.018*a.z;
        for(const b of list){
          if(a===b)continue;
          const dx=a.x-b.x,dy=a.y-b.y,dz=a.z-b.z;
          const d2=dx*dx+dy*dy+.025*dz*dz+.002;
          const weight=Math.log1p(a.weights.get(b)||0);
          const f=.0028/d2-.00038*weight;
          a.dx+=dx*f;a.dy+=dy*f;a.dz+=.22*dz*f;
        }
      }
      for(const a of list){
        a.x+=a.dx;a.y+=a.dy;a.z+=a.dz;
      }
    }
    // Separa i gruppi anche sul piano di lettura iniziale, senza cambiare
    // le adiacenze. Lascia un margine esterno per i termini di ogni gruppo.
    const size=Math.max(.01,...list.filter(a=>a.node.kind===0).map(a=>Math.hypot(a.x,a.y)));
    for(const a of list){
      const k=.74/size;
      a.x*=k;a.y*=k;a.z=.48*Math.tanh(a.z*1.6);
    }
    const gap=Math.min(.325,1.96/sqrt(list.length));
    for(let i=0;i<60;i++){
      for(const a of list){
        const r=Math.hypot(a.x,a.y),max=a.node.kind===0 ? .735:.925;
        if(r>max){a.x*=max/r;a.y*=max/r;}
        for(const b of list){
          if(a===b)continue;
          const dx=a.x-b.x,dy=a.y-b.y,d=Math.hypot(dx,dy);
          if(d>0&&d<gap){
            const k=.47*(gap-d)/d;
            a.x+=dx*k;a.y+=dy*k;b.x-=dx*k;b.y-=dy*k;
          }
        }
      }
    }
    cached.set(graph,anchors);
    return anchors;
  }
  function layout(graph,center,targets,overview){
    const dots=[],edges=[],byNode=new Map();
    function add(node,x,y,z,role){
      if(byNode.has(node))return byNode.get(node);
      const n={node,x,y,z,role,phase:hash(node)*PI*2,adj:new Map()};
      dots.push(n);byNode.set(node,n);return n;
    }
    function link(a,b){
      if(!a||!b||a===b||a.adj.has(b))return;
      const member=a.node.parent===b.node||b.node.parent===a.node;
      const reason=member?'Appartenenza':a.node.links.get(b.node);
      if(!reason)return;
      a.adj.set(b,reason);b.adj.set(a,member?reason:b.node.links.get(a.node));
      edges.push({a,b,member});
    }
    // Volumi locali deterministici attorno alla disciplina di appartenenza.
    function cluster(hub,members,scale){
      members.forEach((node,i)=>{
        const t=hash(node)*PI*2, phi=i*2.399963+hub.phase, v=sin(t);
        const length=scale*(.35+.65*sqrt((i+.6)/members.length));
        const radius=length*(1-.45*v*v);
        const dot=add(node,hub.x+radius*cos(phi),hub.y+radius*sin(phi),hub.z+length*v,'term');
        link(dot,hub);
      });
    }
    if(overview){
      const anchors=regions(graph);
      for(const [node,p] of anchors){
        const hub=add(node,p.x,p.y,p.z,'anchor');
        if(node.terms)cluster(hub,node.sample,.127+.014*Math.log1p(p.weights.size));
      }
    }else{
      const hub=center&&add(center,0,0,0,'center');
      if(center?.terms){
        cluster(hub,center.terms,.97);
        for(const node of targets)byNode.get(node).role='anchor';
      }else{
        const neighbors=targets.slice();
        if(center?.parent)neighbors.unshift(center.parent);
        neighbors.forEach((node,i)=>{
          const phi=i*2.399963,r=neighbors.length===1?(center ? .57 : 0):.21+.69*sqrt((i+.25)/neighbors.length);
          const dot=add(node,r*cos(phi),r*sin(phi),r*sin(2*PI*hash(node))*.77,'anchor');
          link(hub,dot);
        });
        // Un secondo anello di rimandi reali contestualizza i vicini della voce aperta.
        if(center){
          for(const node of targets){
            const parent=byNode.get(node);
            let added=0;
            for(const other of node.links.keys()){
              if(byNode.has(other)||center.links.has(other))continue;
              const angle=hash(other)*PI*2,r=.075+.115*hash(node);
              const dot=add(other,parent.x+r*cos(angle),parent.y+r*sin(angle),parent.z+.12*sin(2*angle),'term');
              link(parent,dot);
              if(++added===7)break;
            }
          }
        }
      }
    }
    // I rimandi secondari sono scelti solo fra voci visibili e realmente collegate.
    // Vicino a un nodo evidenziato il renderer mostra anche i rimandi oltre il limite.
    for(const a of dots){
      for(const other of a.node.links.keys()){
        const b=byNode.get(other);
        if(!b||a.node.key>=b.node.key)continue;
        if(!overview||a.node.kind===2||b.node.kind===2||a.node.parent===b.node.parent||
           (a.adj.size<4&&b.adj.size<4))link(a,b);
      }
    }
    return {dots,edges,byNode,overview,center:byNode.get(center)};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={layout,regions};
  else window.PlanciaWikiLayout={layout};
})();
