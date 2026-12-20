'use strict';
// Electron senza finestra visibile, con origine, dati e motore simulati.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('use-angle', 'swiftshader');
app.setPath('userData', fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'plancia-ui-')));
process.env.PLANCIA_DATA = app.getPath('userData');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const url = 'https://plancia.test';
async function test() {
  const {w,snapshot,endpoints,sendState,run,errors}=await require('./demo-window')();
  const tabs = await run('Array.from(document.querySelectorAll("#tabs [data-tab]"), x=>x.dataset.tab)');
  assert.equal(tabs.length,12);
  await run(`(() => {
    const temp = document.querySelector('#view-chat input[step="0.1"]');
    const select = args => PlanciaChat.update({runner:{status:'ready',presetId:'li-flash',modelId:'mistral-5-flash'},presets:[{id:'li-flash',args}]},false);
    select(['--mtp']);
    if (temp.value !== '0') throw Error('Flash MTP default');
    temp.value = '0.5'; temp.dispatchEvent(new Event('input'));
    select([]);
    if (temp.value !== '0.7') throw Error('Shared temperature changed');
    select(['--mtp']);
    if (temp.value !== '0.5') throw Error('Flash override lost');
  })()`);
  for(const width of [1366,920]){
    w.setContentSize(width,760);
    for(const tab of tabs) {
      await sendState(snapshot);
      await run('planciaGo('+JSON.stringify(tab)+')');
      await wait(tab==='benchmark'?220:100);
      if(tab==='atlante') for(let i=0;i<80 && !await run('!!document.querySelector(".atlas-node")');i++) await wait(100);
      await wait(90);
      const state=await run('(()=>{const e=document.querySelector(".view.on"); return [e.id,e.innerText.length,document.documentElement.scrollWidth-innerWidth,document.querySelector("main").scrollWidth-document.querySelector("main").clientWidth]})()');
      if (width === 1366 && process.env.PLANCIA_SNAPSHOTS) {
        fs.writeFileSync(path.join(process.env.PLANCIA_SNAPSHOTS,tab+'.png'),(await w.webContents.capturePage()).toPNG());
      }
      if(tab==='panoramica'){
        assert.equal(await run('document.querySelectorAll("#pulse article").length'),4);
        const sensors=await run('document.querySelector("#charts").innerText');
        for(const label of ['Temperature','64 °C','Fan 47 %','2,100 MHz','Limit 145 W','Memory busy 35 %'])assert(sensors.includes(label),sensors);
        assert(!sensors.includes('NaN'),sensors);
        assert.equal(await run('document.querySelectorAll(".gpu [id^=ch-temp] svg, .gpu [id^=ch-watts] svg").length'),4);
        assert.equal(await run('document.querySelectorAll(".gpu-vitals").length'),2);
        assert(await run('document.getElementById("connect").hidden'));
        await run('document.getElementById("proxy-toggle").click()');
        assert.equal(await run('document.getElementById("proxy-copy").dataset.text'),snapshot.proxy.url);
        assert(!await run('document.getElementById("connect").hidden'));
        await run('document.getElementById("proxy-toggle").click()');
        const live={...snapshot,runner:{status:'ready',modelId:'Modello di prova',startedAt:Date.now()-40000,port:8880},
          proxy:{...snapshot.proxy,requests:endpoints.metrics.requests.slice().reverse(),totals:{...snapshot.proxy.totals,count:60,active:2}}};
        await sendState(live);
        await wait(340);
        assert.equal(await run('document.querySelectorAll("#pulse .pulse-line").length'),2);
        assert(await run('!!document.querySelector("#hero [data-action=stop]")'));
        if(process.env.PLANCIA_SNAPSHOTS)fs.writeFileSync(path.join(process.env.PLANCIA_SNAPSHOTS,'live'+width+'.png'),(await w.webContents.capturePage()).toPNG());
        const req={n:27,t:Date.now()-20000,method:'POST',path:'/v1/chat/completions',client:'opencode',
          model:live.runner.modelId,status:200,ms:15000,firstTokMs:1100,promptTokens:17127,outputTokens:1007,
          cachedTokens:13803,prefillTokS:304,tokS:13,done:true};
        const usage={...live,runner:{...live.runner,presetId:'sample'},presets:[{id:'sample',name:'Sample',ctx:262144}],
          proxy:{...live.proxy,requests:[{...req,n:28,done:false,liveTokens:400},{...req,n:29,failed:true},
            {...req,n:30,model:'other'},{...req,n:31,t:Date.now()-60000,ms:60000},req]}};
        await sendState(usage);
        await wait(340);
        const info=await run('document.querySelector("#request-insights").innerText');
        for(const text of ['#27','#28','18,134 / 262,144','244,010 left','13,803','3,324','1,007','304','1.1 s'])assert(info.includes(text),info);
        assert(await run('document.querySelector("#request-insights").scrollWidth<=document.querySelector("#request-insights").clientWidth'));
        await sendState({...usage,runner:{...usage.runner,startedAt:Date.now()}});
        await wait(340);
        assert(await run('!document.querySelector(".window-count")'));
        await sendState(snapshot);
      }
      if(tab==='atlante'){
        assert(await run('document.querySelectorAll(".atlas-node").length>=27'));
        assert.equal(await run('document.querySelector(".atlas-head h2").textContent'),'LLM Wiki');
        await run('window.dispatchEvent(new Event("focus"));if(document.querySelector("[data-at=pause]").getAttribute("aria-pressed")!=="true")document.querySelector("[data-at=pause]").click()');
        const sample='(()=>{const c=document.querySelector(".atlas-field canvas");const values=c.getContext("2d").getImageData(c.width/3,c.height/3,200,150).data;return values.reduce((x,v)=>x+v,0)})()';
        await wait(320);
        const before=await run(sample);
        // Offscreen Electron can skip a frame under CPU load. Check for an actual pixel change.
        let moved=false;
        for(let i=0;i<25&&!moved;i++){await wait(200);moved=before!==await run(sample);}
        assert(moved,'Animazione della Wiki');
        await run('document.querySelector("[data-at=pause]").click()');
        const shapes=new Set();
        for(let i=0;i<5;i++){
          await run(`document.querySelector('[data-form="${i}"]').click();document.querySelector('[data-palette="${i}"]').click()`);
          assert.equal(await run('document.querySelector("[data-form][aria-pressed=true]").dataset.form'),String(i));
          assert.equal(await run('document.querySelector("[data-palette][aria-pressed=true]").dataset.palette'),String(i));
          assert(await run('document.querySelector("main").scrollWidth<=document.querySelector("main").clientWidth+1'));
          shapes.add(await run(sample));
          if(width===1366&&process.env.PLANCIA_SNAPSHOTS){
            await wait(340);
            fs.writeFileSync(path.join(process.env.PLANCIA_SNAPSHOTS,'design'+i+'.png'),(await w.webContents.capturePage()).toPNG());
          }
        }
        assert.equal(shapes.size,5);
        await run('document.querySelector("[data-names]").click();document.querySelector("[data-palette]").click()');
        assert.deepEqual(await run('JSON.parse(localStorage.getItem("plancia.wiki.design"))'),{shape:4,palette:0,labels:false});
        await run('document.querySelector("[data-names]").click()');
        await run('document.querySelector("[data-form]").click();document.querySelector("[data-palette]").click()');
        const paused=await run(sample);
        await wait(160);
        assert(paused===await run(sample),'Pausa della Wiki');
        await run('document.querySelector(".atlas-field canvas").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight"}))');
        assert(paused!==await run(sample),'Rotazione della Wiki');
        await run('document.querySelector("[data-at=expand]").click()');
        await wait(400);
        assert(await run('!!document.querySelector(".wiki-wide")'));
        if(width===1366&&process.env.PLANCIA_SNAPSHOTS)fs.writeFileSync(path.join(process.env.PLANCIA_SNAPSHOTS,'wiki.png'),(await w.webContents.capturePage()).toPNG());
        await run('document.querySelector("[data-at=expand]").click();document.querySelector("[data-at=reset]").click();window.dispatchEvent(new Event("blur"))');
        await wait(190);
        const hit=await run(`(()=>{
          const c=document.querySelector('.atlas-field canvas'),box=c.getBoundingClientRect();
          const tip=document.querySelector('.wiki-tip');
          for(let y=.52;y<.95;y+=.03)for(let x=box.width/2;x<box.width-10;x+=4){
            const args={clientX:box.left+x,clientY:box.top+box.height*y,pointerId:1,pointerType:'mouse',bubbles:true};
            c.dispatchEvent(new PointerEvent('pointermove',args));
            if(!tip.hidden){
              const value=tip.querySelector('b').textContent;
              // Evento sintetico senza un puntatore fisico attivo.
              c.setPointerCapture=()=>{};
              try{for(const t of ['pointerdown','pointerup'])c.dispatchEvent(new PointerEvent(t,args));}
              finally{delete c.setPointerCapture;}
              return value;
            }
          }
        })()`);
        assert(hit);
        assert.equal(await run('document.querySelector(".atlas-side h3").textContent'),hit);
        await run('document.querySelector("[data-at=back]").click()');
        assert.equal(await run('document.querySelector(".atlas-side h3").textContent'),'Full index');
        await run('PlanciaAtlas.open("inferenza-llm","","Prefill")');
        assert.equal(await run('document.querySelector(".atlas-side h3").textContent'),'Prefill');
        assert(await run('document.querySelector(".atlas-side").innerText.includes("LLM inference")'));
        await wait(340);
        if(width===1366&&process.env.PLANCIA_SNAPSHOTS)fs.writeFileSync(path.join(process.env.PLANCIA_SNAPSHOTS,'wiki-prefill.png'),(await w.webContents.capturePage()).toPNG());
        await run('document.querySelector("[data-at=home]").click()');
        await run(`(()=>{const s=document.querySelector('.atlas-head input');s.value='Design interview with documentation';s.dispatchEvent(new Event('input'));document.querySelector('.atlas-node').click()})()`);
        assert(await run('document.querySelector(".atlas-side").innerText.includes("Requires")'));
        await run('document.querySelector("[data-at=back]").click()');
        assert.equal(await run('document.querySelector(".atlas-head input").value'),'Design interview with documentation');
        await run('document.querySelector("[data-at=home]").click()');
        await run(`(()=>{const s=document.querySelector('.atlas-head input');s.value='a';s.dispatchEvent(new Event('input'));document.querySelector('[data-at=next]').click()})()`);
        const first=await run('document.querySelector(".atlas-node").dataset.node');
        await run('document.querySelector(".atlas-node").click();document.querySelector("[data-at=back]").click()');
        assert.equal(await run('document.querySelector(".atlas-node").dataset.node'),first);
        await run('document.querySelector("[data-at=home]").click()');
        if(width===1366){
          await run(`document.querySelector('[data-new-wiki]').click();
            document.querySelector('.wiki-create input').value='Design notes';
            document.querySelector('.wiki-create form').requestSubmit()`);
          for(let i=0;i<60&&!await run('!!document.querySelector("[data-at=documents]")');i++)await wait(100);
          assert.equal(await run('document.querySelector(".atlas-side h3")?.textContent'),'Design notes');
          assert.equal(await run('document.querySelectorAll(".atlas-node").length'),0);
          await run(`document.querySelector('dialog.wiki-docs[open]').close();
            const spaceSelector=document.querySelector('.wiki-space');
            spaceSelector.value='';spaceSelector.dispatchEvent(new Event('change'))`);
          for(let i=0;i<80&&!await run('!!document.querySelector(".atlas-node")');i++)await wait(100);
          assert(await run('document.querySelectorAll(".atlas-node").length>=30'));
        }
      }
      if(tab==='benchmark'){
        const pane=async name=>{await run(`document.querySelector('[data-bench="pane"][data-v="${name}"]').click()`);await wait(100);
          assert(await run('document.querySelector("main").scrollWidth<=document.querySelector("main").clientWidth+1'),name);};
        await pane('setup');
        assert(await run('!document.querySelector(".plot-stage canvas")'));
        await run('document.querySelector("[data-bench=industrial]").click()');
        assert.equal(await run('document.querySelectorAll("[data-check=prompt]:checked").length'),24);
        await run(`document.querySelector('[data-part=suiteName]').value='Industria ${width}';document.querySelector('[data-bench=store]').click();document.querySelector('[data-bench=none]').click()`);
        assert.equal(await run('document.querySelectorAll("[data-check=prompt]:checked").length'),0);
        await run('document.querySelector("[data-bench=recall]").click()');
        assert.equal(await run('document.querySelectorAll("[data-check=prompt]:checked").length'),24);
        await run(`document.querySelector('[data-part=suiteName]').value='Industria ${width}';document.querySelector('[data-bench=store]').click()`);
        assert(await run('document.querySelector("[data-part=suiteInfo]").textContent.includes("already in use")'));
        await pane('duel');
        assert.equal(await run('document.querySelectorAll(".duel-row").length'),12);
        await run('document.querySelector(".duel-pick button").click()');
        assert.equal(await run('document.querySelector(".duel-pick select").value'),'Simulation B');
        assert(await run('!!document.querySelector(".duel-row").getClientRects().length && !document.querySelector("[data-part=setup]").getClientRects().length'));
        await wait(480);
        if(process.env.PLANCIA_SNAPSHOTS)fs.writeFileSync(path.join(process.env.PLANCIA_SNAPSHOTS,'duel'+width+'.png'),(await w.webContents.capturePage()).toPNG());
        await run('document.querySelector(".duel-row").click()');
        assert.equal(await run('document.querySelectorAll(".bench-answers article").length'),2);
        await run('document.querySelector(".duel-pick button").click()');
        assert.equal(await run('document.querySelectorAll(".bench-answers article").length'),0);
        await pane('log');
        assert(await run('!!document.querySelector("[data-part=table] tbody tr")'));
        await pane('plots');
        assert.equal(await run('document.querySelectorAll(".nn-map tbody tr").length'),4);
        await run('document.querySelector(".plot-card").scrollIntoView({block:"center"})');
        await wait(380);
        assert(await run('!!document.querySelector(".plot-stage canvas")'));
        for(const [i,title] of ['Height','Decode','One sphere','Average percentage','Average prefill','Average time','Repetitions'].entries()){
          await run('document.querySelectorAll(".plot-modes button")['+i+'].click()');
          await wait(process.env.PLANCIA_SNAPSHOTS?360:135);
          assert.equal(await run('document.querySelector(".plot-modes [aria-pressed=true]").dataset.mode'),String(i));
          assert((await run('document.querySelector(".plot-caption").textContent')).includes(title));
          assert(await run('!document.querySelector(".plot-stage").hidden'));
          if(width===1366&&process.env.PLANCIA_SNAPSHOTS)
            fs.writeFileSync(path.join(process.env.PLANCIA_SNAPSHOTS,'plot'+i+'.png'),(await w.webContents.capturePage()).toPNG());
        }
        await run('document.querySelectorAll(".plot-modes button")[0].click()');
        await wait(130);
        if(width===1366 && process.env.PLANCIA_SNAPSHOTS)
          fs.writeFileSync(path.join(process.env.PLANCIA_SNAPSHOTS,'plots.png'),(await w.webContents.capturePage()).toPNG());
        await run('document.querySelector("[data-gl3=hide]").click()');
        assert(await run('!document.querySelector(".plot-stage canvas")'));
        await run('document.querySelector("[data-gl3=hide]").click()');
        await wait(150);
        assert(await run('!!document.querySelector(".plot-stage canvas")'));
        await run(`(()=>{const original=HTMLCanvasElement.prototype.getContext;window.restoreContext=()=>{HTMLCanvasElement.prototype.getContext=original;};HTMLCanvasElement.prototype.getContext=function(t,...opts){return t==='webgl2'?null:original.call(this,t,...opts)};const b=document.querySelector('[data-gl3=hide]');b.click();b.click()})()`);
        await wait(120);
        assert(await run('document.querySelector(".plot-caption").innerText.includes("unavailable")'));
        await run('restoreContext();document.querySelector("[data-gl3=hide]").click()');
        await wait(180);
        assert(await run('!!document.querySelector(".plot-stage canvas")'));
        await run('document.querySelector(".nn-map").scrollIntoView({block:"center"})');
        await wait(150);
        if(width===1366 && process.env.PLANCIA_SNAPSHOTS)
          fs.writeFileSync(path.join(process.env.PLANCIA_SNAPSHOTS,'map.png'),(await w.webContents.capturePage()).toPNG());
        assert(await run('document.querySelector(".nn-map canvas").width>300'));
        await run('document.querySelector(".nn-map [data-rank]").click()');
        assert(await run('!!document.querySelector(".nn-map [aria-pressed=true]")'));
        await run('document.querySelector(".nn-map header button").click()');
        assert(await run(`(()=>{const el=document.querySelector('.plot-card');PlanciaPlots.update(el,[{series:'mock',speed:22}],true);return el.hidden&&!el.querySelector('canvas')})()`));
        assert(await run(`(()=>{const el=document.createElement('section'); PlanciaNeural.compare(el,[{name:"Prova",speed:null,latency:null,prefill:null,score:null,max:null,samples:0,jobs:1,errors:1}]);return el.innerText.includes('—') && !el.querySelector('canvas')})()`));
      }
      console.log(width,...state); assert.equal(state[0],'view-'+tab); assert(state[1]>0); assert(state[2] <= 1 && state[3] <= 1, 'Layout tagliato: '+tab);
    }
  }
  await run('planciaGo("glossari")');
  assert(await run('!!document.querySelector("#gl-list article")'));
  await run(`(()=>{const s=document.querySelector('[data-gl-page]');s.value='3';s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  assert.equal(await run('document.querySelector("[data-gl-page]").value'),'3');
  await run(`(()=>{const s=document.querySelector('#view-glossari input[type=search]');s.value='GPU';s.dispatchEvent(new Event('input'));document.querySelector('#view-glossari [data-group="10"]').click()})()`);
  assert(await run(`document.querySelector('#view-glossari input[type=search]').value==='GPU' && !!document.querySelector('#gl-list article')`));
  const term=await run('document.querySelector("#gl-list strong").textContent');
  await run('document.querySelector("#gl-list [data-gl=node]").click()');
  assert.equal(await run('document.querySelector("#view-atlante.on .atlas-side h3").textContent'),term);
  await run('planciaGo("glossari")');
  await run('document.querySelector("#gl-list [data-entry]").click()');
  assert.equal(await run('document.querySelector("[data-gl=skill]").disabled'),false);
  await run('document.querySelector("#gl-list [data-gl=chat]").click()');
  assert(await run('!!document.querySelector("#view-chat.on textarea")?.value'));
  for(const script of ['console.log("demo-online")', 'console.log("demo-online", THREE.REVISION, new THREE.BoxGeometry().type)']){
    const source = '<!doctype html><html><body><script>'+script+'</script></body></html>';
    await run('PlanciaViewer.open('+JSON.stringify(source)+',"demo.html");document.querySelector("[data-vw=run]").click()');
    await wait(1800);
    const result = await run('document.querySelector("#view-viewer").innerText');
    console.log(result.slice(-310));assert(result.includes('demo-online'), 'Anteprima non avviata');
    await run('document.querySelector("[data-vw=stop]").click()');
  }
  await run('PlanciaViewer.open('+JSON.stringify('v 0 0 0\nv 0 1 0\nv 1 0 0\nf 1 2 3\n')+',"triangolo.obj")');
  await wait(1000);
  assert(await run('!!document.querySelector("#view-viewer canvas")'));
  await run('planciaGo("chat");PlanciaDecisions.update("mock",[{role:"assistant",content:"\x60\x60\x60glossary\\n**Motore**: Software per eseguire un modello.\\n\x60\x60\x60"}], ["grill-with-docs"])');
  assert(await run('!document.querySelector(".pdec").hidden'));
  await run('PlanciaDecisions.forget("mock")');
  assert.equal(errors.length,0);
  w.destroy();
}
app.whenReady().then(test).then(()=>{console.log('Plancia desktop OK');app.exit(0);},err=>{console.error(err);app.exit(1);});
