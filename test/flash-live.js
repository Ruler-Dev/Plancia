'use strict';
// Opt-in checks against an already running local Plancia Flash server with --mtp.
// No launch, stop, client configuration or network access beyond loopback.
const assert=require('node:assert/strict');
async function check(url='http://127.0.0.1:8891/v1',model='mistral-5-flash'){
  const list=await (await fetch(url+'/models')).json();
  assert(list.data.some(m=>m.id===model),'Start the selected server with --mtp and --fixed-placement first.');
  const ask=async (prompt,max_tokens,plancia_mtp,extra={})=>{
    const response=await fetch(url+'/chat/completions',{
      method:'POST',headers:{'content-type':'application/json','user-agent':'Plancia QA'},
      body:JSON.stringify({model,temperature:0,reasoning_effort:'none',plancia_mtp,max_tokens,
        messages:[{role:'user',content:prompt}],...extra}),
      signal:AbortSignal.timeout(240000)
    });
    const body=await response.json();
    assert(response.ok,JSON.stringify(body.error));
    assert.equal(body.model,model);
    assert(body.usage.completion_tokens<=max_tokens);
    const t=body.timings;
    assert(t.mtp_accepted<=t.mtp_verified);
    if(!plancia_mtp||extra.temperature||extra.presence_penalty)assert.equal(t.mtp_verified,0);
    console.log(JSON.stringify({mtp:plancia_mtp,tokens:body.usage.completion_tokens,verified:t.mtp_verified,
      accepted:t.mtp_accepted,decode:t.predicted_per_second.toFixed(2),finish:body.choices[0].finish_reason}));
    return body;
  };
  let accepted=0,rejected=0;
  for(const [text,limit] of [
    ['Implement a Python LRU cache with get and put. Output only the complete Python source, with tests.',161],
    ['Descrivi in italiano tre vantaggi e tre limiti della memorizzazione nella cache.',75],
    ['Repeat exactly: alpha beta gamma delta alpha beta gamma delta alpha beta gamma delta.',12]
  ]){
    const baseline=await ask(text,limit,false);
    const faster=await ask(text,limit,true);
    assert.deepEqual(faster.choices,baseline.choices);
    assert.equal(faster.usage.completion_tokens,baseline.usage.completion_tokens);
    accepted+=faster.timings.mtp_accepted;
    rejected+=faster.timings.mtp_verified-faster.timings.mtp_accepted;
  }
  assert(accepted>0,'No MTP proposals were accepted');
  console.log({accepted,rejected});
  await ask('Count from one to five.',1,true);
  await ask('Count from one to five.',7,true,{temperature:0.6,seed:42});
  await ask('Count from one to five.',7,true,{presence_penalty:0.2});
}
module.exports=check;
if(require.main===module)check(undefined,process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});