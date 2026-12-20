'use strict';
// Capture only the isolated demo renderer. No desktop recording, user sessions or live HTTP.
const {app}=require('electron');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {setTimeout:wait}=require('node:timers/promises');
const demo=fs.mkdtempSync(path.join(os.tmpdir(),'plancia-media-'));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('use-angle','swiftshader');
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.setPath('userData',demo);
process.env.PLANCIA_DATA=demo;
process.env.PLANCIA_HOME=demo;
const root=path.join(__dirname,'..'), out=path.join(root,'docs/media');
const dist=path.join(root,'dist');
for(const dir of [out,dist])fs.mkdirSync(dir,{recursive:true});
async function record(){
  const {w,snapshot,endpoints,sendState,run,errors}=await require('../test/demo-window')(true);
  w.setContentSize(1440,900);
  w.webContents.setFrameRate(24);
  await run('document.querySelector("#setup-first .ghost")?.click();window.dispatchEvent(new Event("focus"))');
  const live={...snapshot,runner:{status:'ready',modelId:'Simulation A',startedAt:Date.now()-40000,port:8880},
    proxy:{...snapshot.proxy,requests:endpoints.metrics.requests.slice().reverse(),totals:{...snapshot.proxy.totals,count:60,active:2}}};
  await sendState(live);
  const heartbeat=setInterval(()=>sendState(live).catch(()=>{}),1500);
  const ff=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-threads','2','-f','image2pipe','-framerate','12','-vcodec','png','-i','-','-an','-vcodec','libx264','-preset','veryfast','-threads','3','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',path.join(dist,'Plancia-tour.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']});
  const done=once(ff,'close');
  async function shot(name,seconds,action){
    await wait(480);
    for(let i=0;i<12*seconds;i++){
      const now=Date.now();
      if(action)await action(i);
      if(i===6){
        const copy=await run('document.querySelector(".view.on").innerText');
        if(/Collegamento con Plancia|disconnected|Errore di|Panoramica|Configurazione del|Tutte le|Impostazioni|Seleziona|Disciplina|Scegli una/.test(copy))throw Error('Check language or heartbeat on '+name);
      }
      const frame=await w.webContents.capturePage();
      if(frame.getSize().width!==1440||frame.getSize().height!==900)throw Error('Unexpected frame size');
      const buf=frame.toPNG();
      if(i===6)fs.writeFileSync(path.join(out,name+'.png'),buf);
      if(!ff.stdin.write(buf))await once(ff.stdin,'drain');
      await wait(Math.max(0,83-(Date.now()-now)));
    }
    console.log(name);
  }
  const go=tab=>run('planciaGo('+JSON.stringify(tab)+')');
  const click=sel=>run('document.querySelector('+JSON.stringify(sel)+').click()');
  try{
    await go('panoramica');
    await shot('dashboard',3);
    await go('atlante');
    for(let i=0;i<100&&!await run('!!document.querySelector(".atlas-node")');i++)await wait(100);
    await run('window.dispatchEvent(new Event("focus"));if(document.querySelector("[data-at=pause]").getAttribute("aria-pressed")!=="true")document.querySelector("[data-at=pause]").click()');
    await shot('wiki',4,i=>i===26?click('[data-form="2"]'):null);
    await run('PlanciaAtlas.open("inferenza-llm","","Prefill")');
    await shot('term',3);
    await go('glossari');
    await wait(1200);
    const q='flickering shadows';
    await shot('search',4,i=>i<q.length?run('(()=>{const s=document.querySelector("#view-glossari input[type=search]");s.value='+JSON.stringify(q.slice(0,i+1))+';s.dispatchEvent(new Event("input"));})()'):null);
    fs.writeFileSync(path.join(out,'search.png'),(await w.webContents.capturePage()).toPNG());
    live.proxy.totals.active=0;
    await sendState(live);
    await go('benchmark');await wait(300);
    await click('[data-bench="pane"][data-v="setup"]');
    await click('[data-bench=industrial]');
    await shot('benchmark',3);
    await click('[data-bench="pane"][data-v="duel"]');await click('.duel-pick button');
    await shot('compare',3);
    await click('[data-bench="pane"][data-v="plots"]');
    await run('document.querySelector(".plot-card").scrollIntoView({block:"center"})');
    await shot('charts',5,i=>i===30?run('document.querySelectorAll(".plot-modes button")[1].click()'):null);
    if(errors.length)throw Error(errors.join('\n'));
  }finally{clearInterval(heartbeat);ff.stdin.end();w.destroy();}
  const [code]=await done;
  if(code)throw Error('ffmpeg '+code);
}
app.whenReady().then(record).then(()=>app.exit(0),e=>{console.error(e);app.exit(1);});