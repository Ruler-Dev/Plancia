'use strict';
const assert=require('node:assert/strict');
const {compact,enabled}=require('../server/nano-compact');
const model='mistral-5-nano';
const isOn=activeCtx=>enabled({status:'ready',activeCtx},model,'POST','/v1/chat/completions');
assert(isOn(524288));assert(!isOn(1048576));
const input={model,max_tokens:262144,stream:true,messages:[
  {role:'system',content:'Rules'},{role:'user',content:'Old task'},
  {role:'assistant',content:'Old answer'},{role:'user',content:'New input'}
]};
let summaries=0;
function mock(n) {
  let first=true;
  return async (route,b)=>{
    if(route==='/apply-template')return {prompt:'text'};
    if(route==='/tokenize'){const len=first?n:200;first=false;return {tokens:Array(len)};}
    assert.equal(route,'/v1/chat/completions');
    summaries++;
    return {choices:[{message:{content:'Memory'},finish_reason:'stop'}]};
  };
}
(async()=>{
  const below=await compact(input,mock(399999),()=>{});
  assert.equal(summaries,0);
  assert.equal(below.max_tokens,524288-399999-8192);
  for(const n of [400000,600000]){
    const result=await compact(input,mock(n),()=>{});
    assert.equal(result.messages.length,2);
    assert.deepEqual(result.messages[0],input.messages[0]);
    assert.match(result.messages[1].content,/Memory.*New input/s);
    assert.equal(result.max_tokens,262144);
  }
  assert.equal(summaries,1);
  assert.equal(input.messages.length,4);
  const tool={...input,messages:[...input.messages.slice(0,2),
    {role:'assistant',tool_calls:[{id:'one'}]},{role:'tool',tool_call_id:'one',content:'ok'},
    {role:'assistant',tool_calls:[{id:'two'}]},{role:'tool',tool_call_id:'two',content:'ok'}]};
  const result=await compact(tool,mock(410000),()=>{});
  assert.deepEqual(result.messages.slice(-2),tool.messages.slice(-2));
  await assert.rejects(compact({...input,messages:input.messages.slice(0,2)},mock(600000),()=>{}));
  console.log('Nano compaction checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
