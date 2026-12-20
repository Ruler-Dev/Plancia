'use strict';
const assert=require('node:assert/strict');
const {norm,index}=require('../ui/atlas-index');
const item=(term,definition='',example='')=>({term,definition,example});
const data=[
  {id:'video',name:'Video',entries:[item('Frame'),item('Frame time'),item('Frame time GPU'),item('Frame rate')]},
  {id:'misure',name:'Misure',entries:[item('Frame'),item('Timer','Misura il FRAME-TIME GPU','Anche frame rate')]},
];
const skills=[{id:'one',name:'Uno',text:'frame time'},{id:'two',name:'Due',text:'framebuffer'}];
(async()=>{
  assert.equal(norm('Frame_time'),'frame time');
  assert.equal(await index(data,skills,{},()=>true),null);
  const graph=await index(data,skills,{one:['two']});
  const [frame,time,gpu,rate,other,timer]=graph.terms;
  const [one,two]=graph.abilities;
  assert.equal(frame.parent.id,'video');
  assert.equal(other.parent.id,'misure');
  for(const term of [frame,time,gpu,rate,other]){
    assert.equal(timer.links.get(term),'Cita');
    assert.equal(term.links.get(timer),'Citato da');
  }
  assert.equal(one.links.get(two),'Richiede');
  assert.equal(two.links.get(one),'Richiesta da');
  assert.equal(two.links.has(frame),false);
  assert.equal(one.links.has(gpu),false);
  assert.equal(one.links.get(time),'Cita');
  assert(graph.groups[0].sample.includes(time));
  const {layout}=require('../ui/wiki-layout');
  function check(center,rows,overview=false){
    const map=layout(graph,center,rows,overview);
    assert.equal(new Set(map.dots.map(d=>d.node)).size,map.dots.length);
    for(const n of map.dots){
      assert.equal(graph.nodes[n.node.key],n.node);
      assert([n.x,n.y,n.z].every(Number.isFinite));
    }
    for(const {a,b,member} of map.edges){
      if(member)assert(a.node.parent===b.node||b.node.parent===a.node);
      else assert(a.node.links.has(b.node)&&b.node.links.has(a.node));
      assert(a.adj.has(b)&&b.adj.has(a));
    }
    const {arrange,forms,themes}=require('../ui/wiki-style');
    const edges=map.edges.map(e=>[e.a.node.key,e.b.node.key]);
    const positions=new Set();
    assert.equal(forms.length,5);assert.equal(themes.length,5);
    for(let i=0;i<forms.length;i++){
      arrange(map,i);
      const points=map.dots.map(d=>d.xyz);
      assert(points.flat().every(Number.isFinite));
      assert(map.dots.every(d=>Number.isInteger(d.tone)&&d.tone>=0&&d.tone<3));
      positions.add(JSON.stringify(points));
      assert.deepEqual(map.edges.map(e=>[e.a.node.key,e.b.node.key]),edges);
      if(center)assert.deepEqual(map.center.xyz,[0,0,0]);
    }
    if(overview)assert.equal(positions.size,forms.length);
    return map;
  }
  const main=check(null,[],true);
  assert.equal(main.dots.length,graph.nodes.length);
  assert(main.byNode.get(one).adj.has(main.byNode.get(two)));
  assert.notEqual(main.byNode.get(frame),main.byNode.get(other));
  assert.equal(check(frame.parent,[frame]).dots.length,frame.parent.terms.length+1);
  const local=check(frame,[timer]);
  assert(local.byNode.get(timer).adj.has(local.byNode.get(gpu)));
  assert(!local.byNode.get(frame).adj.has(local.byNode.get(gpu)));
  assert.equal(check(null,[]).dots.length,0);
  assert.equal(check(null,[frame,other]).dots.length,2);
  console.log('Indice e mappa 3D della Wiki OK');
})().catch(err=>{console.error(err);process.exitCode=1;});
