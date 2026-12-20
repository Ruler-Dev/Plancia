'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');

if (process.argv[2]==='fixture') {
  const arg=k=>process.argv[process.argv.indexOf(k)+1];
  const order=arg('--gpu'),ctx=arg('--max-context');
  fs.appendFileSync(process.env.ATTEMPTS,order+' '+ctx+' '+arg('--max-running')+'\n');
  if (process.env.SCENARIO==='unrelated') {console.error('invalid model');process.exitCode=1;}
  else if (process.env.SCENARIO==='fail' || (ctx==='1048576' && (order==='1,0'||process.env.SCENARIO==='reduce'))) {
    console.error('[server] error: not enough device memory for the expert tier');
    process.exitCode=1;
  } else {
    require('http').createServer((req,res)=>res.end('{"loaded":true}')).listen(+arg('--port'),'127.0.0.1');
    setTimeout(()=>process.exit(0),4500);
  }
  return;
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'plancia-nano-test-'));
process.env.PLANCIA_DATA=tmp;
process.env.PLANCIA_INFERNIX_ROOT=path.join(tmp,'absent');
const cfg=require('../server/config'),runner=require('../server/runner');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(scenario,n) {
  const attempts=path.join(tmp,scenario+'.txt');
  const p={id:'fixture',name:'Nano',modelId:'mistral-5-nano',ctx:1048576,port:18734,
    engine:'basalt',exe:process.execPath,env:{ATTEMPTS:attempts,SCENARIO:scenario},
    args:[__filename,'fixture','--gpu','1,0','--gpu-mode','peer','--max-context','1048576','--max-running','10','--port','{port}']};
  cfg.savePresets([p]);
  await runner.start(p.id);
  for(let i=0;i<200 && runner.state.status==='starting';i++)await wait(50);
  assert.deepEqual(fs.readFileSync(attempts,'utf8').trim().split('\n'),
    ['1,0 1048576 10','0,1 1048576 10','1,0 524288 10'].slice(0,n));
  assert.deepEqual(cfg.loadPresets(),[p]);
  if(scenario==='reverse'||scenario==='reduce'){
    assert.equal(runner.state.status,'ready');
    assert.equal(runner.activePreset().ctx,n===3?524288:1048576);
    assert.match(runner.state.gpuFallback,new RegExp('Attempt '+n));
    await runner.stop();
    for(let i=0;i<120 && runner.state.status!=='stopped';i++)await wait(50);
    assert.equal(runner.state.status,'stopped');
  } else assert.equal(runner.state.status,'failed');
  console.log('ok',scenario,n);
}
(async()=>{
  await run('unrelated',1);
  await run('reverse',2);
  await run('reduce',3);
  await run('fail',3);
})().catch(e=>{console.error(e);process.exitCode=1;});
