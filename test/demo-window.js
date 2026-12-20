'use strict';
// Mock data and isolated renderer shared by the desktop checks and documentation tour.
const {app, BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),url='https://plancia.test';
module.exports=async function demoWindow(tour=false){
  const snapshot = {
    settings:require('../server/config').settings,
    runner:{status:'stopped'}, downloads: [], events:[], presets:[], harnesses:[],
    files:{}, sys:{gpus:[{name:'RTX PRO 4000 Blackwell',index:0,usedMiB:18250,totalMiB:24576,util:65,temp:64,powerW:122,limitW:145,fanPct:47,clockMHz:2100,memoryBusy:35,freeMiB:6240},
      {name:'RTX 5080',index:1,usedMiB:12340,totalMiB:16384,util:72,temp:61,powerW:186}],ram:{totalGB:128,usedGB:19},disks:[]},
    proxy:{requests:[], totals:{count:0,active:0,outputTokens:0,streamTokens:0}, tailscale:{}, url:'http://127.0.0.1:8895/v1'}
  };
  const endpoints = {
    setup:{clients:[{id:'pi',name:'Pi',installed:true,pkg:'pi'},{id:'opencode',name:'OpenCode CLI',installed:true,pkg:'OpenCode'}]},
    'wiki/spaces':{spaces:[{id:'personal',name:'Personal'}]},
    'wiki/entries':{glossaries:[]},
    'wiki/create':{id:'design',name:'Design notes'},
    wiki:{docs:[],warnings:[],folder:'C:/example/wiki',revision:'test',entries:0,disciplines:0},
    engines:{engines:Object.entries(require('../server/engines').ENGINES).map(([id,e])=>({id,...e,versions:[],converter:null})),models:[],downloads:[],busy:false},
    history:{points:Array.from({length:450},(_,j)=>({
      t:Date.now()-(450-j)*2000,ram:18+Math.sin(j/70),act:2,dl:0,tok:18+Math.sin(j/20),
      g:snapshot.sys.gpus.map((g,i)=>[g.usedMiB*(j<100?0.35:0.87)+350*Math.sin(j/23+i)+g.usedMiB*.04*Math.sin(j/15)+65*Math.cos(j*2.7),g.util+9*Math.sin(j/7)+15*Math.sin(j/31+i),g.temp+4*Math.sin(j/15),g.powerW+10*Math.sin(j/7)])
    })),stepMs:2000}, logs:{lines:[]}, metrics:{requests:Array.from({length:60},(_,i)=>({
      t:Date.now()-(60-i)*4096, n:i, id:'req'+i, path:'/v1/chat/completions',client:['Plancia Chat','Plancia Benchmark','opencode'][i%3],
      model:'model-'+i%2,status:200,done:true,ms:9800,firstTokMs:650,stream:true,promptTokens:250,outputTokens:170,
      tokS:19+4*Math.sin(i),prefillTokS:370+i, tokSSource:'motore',prefillSource:'motore'
    }))}, bench:{running:false,results:[],progress:{}},
    glossaries:{...require('../server/glossaries').read(),dependencies:require('../server/skill-pack').DEPENDENCIES},library:require('../server/library').get()
  };
  for (const [j,name] of ['Simulation A','Simulation B','Simulation C','Simulation D'].entries()) {
    for(let i=1;i<=3;i++) for(let k=0;k<4;k++) endpoints.bench.results.push({
      id:name+i+k,runId:'demo',at:Date.now()-i*60000,promptId:'lab-'+k,promptName:['RC','Takt time','OEE','FFT'][k],presetId:name,presetName:name,
      model:name,iteration:i,skillIds:[],prompt:'Test '+k,tokSSource:'motore',prefillSource:'motore',score:[100,50,75,0][(j+k)%4],tokS:[21,36,13,28][j]+i+5*Math.sin(i+j+k),
      prefillTokS:300+j*82+k*40,firstTokMs:[420,635,300,860][j]+i*38+k*54,ms:7200,outputTokens:140,promptTokens:250,text:'{}'
    });
  }
  const isolated = session.fromPartition('plancia-ui-test');
  isolated.protocol.handle('https', req => {
    const u = new URL(req.url);
    if(u.origin !== url) return new Response(null,{status:403});
    const p = u.pathname.slice(1);
    if(p.startsWith('api/')) return Response.json(endpoints[p.slice(4)] || {});
    const file = p.startsWith('vendor/') ? path.join(root,'node_modules/three/build',path.basename(p)) : path.join(root,'ui',path.basename(p)||'index.html');
    if(!fs.existsSync(file)) return new Response(null,{status:404});
    const type = {'.css':'text/css','.html':'text/html','.js':'text/javascript','.png':'image/png','.svg':'image/svg+xml'}[path.extname(file)];
    let body = fs.readFileSync(file);
    if(type==='text/html') body = body.toString().replace('<head>', '<head><script>window.EventSource=class extends EventTarget{constructor(){super();window.testStream=this}}</script>');
    return new Response(body,{headers:{'content-type':type ? type+'; charset=utf-8':'application/octet-stream'}});
  });
  const w = new BrowserWindow({width:1366,height:840,show:false,webPreferences:{offscreen:tour||!!process.env.PLANCIA_SNAPSHOTS,session:isolated,backgroundThrottling:false,contextIsolation:true,sandbox:true}});
  if(process.env.PLANCIA_SNAPSHOTS)w.webContents.setFrameRate(15);
  const errors = [];
  w.webContents.on('console-message',d=>{if(d.level==='error'||d.level===3){errors.push(d.message);console.error(d.message.slice(0,350));}});
  const run = async script => {
    try {return await w.webContents.executeJavaScript(script);}
    catch(e){console.error('Script:',script.slice(0,100), await w.webContents.executeJavaScript('[document.title,typeof testStream,typeof planciaGo,document.body.innerText.slice(0,150)]'));throw e;}
  };
  await w.loadURL(url+'/');
  const sendState=state=>run('testStream.dispatchEvent(new MessageEvent("state",{data:'+JSON.stringify(JSON.stringify(state))+'}))');
  await sendState(snapshot);
  // Finestra nascosta, ma la vista sotto test deve comportarsi come in primo piano.
  await run('void Object.defineProperty(document,"hidden",{configurable:true,value:false})');

  return {w,snapshot,endpoints,sendState,run,errors};
};
