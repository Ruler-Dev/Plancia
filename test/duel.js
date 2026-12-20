'use strict';
const assert=require('node:assert/strict');
const {pairs,median,summarize}=require('../ui/duel');
const a={id:'a',presetId:'A',runId:'r',promptId:'p',prompt:'Lab',iteration:1,temperature:0,
  maxTokens:1024,skillIds:['x','y'],tokS:10,tokSSource:'motore',prefillTokS:500,prefillSource:'proxy',score:0,ms:20};
const b={...a,id:'b',presetId:'B',tokS:15,score:75,ms:10};
const compare=(changes={},metric='tokS')=>pairs([a,{...b,...changes}],'A','B',metric);
assert.equal(median([]),null);
assert.equal(median([3,5,1]),3);
assert.equal(median([4,3,7,9]),5.5);
assert.deepEqual(summarize(compare().matches,'tokS'),{x:10,y:15,delta:50,wins:1,ties:0});
assert.deepEqual(summarize(compare({},'score').matches,'score'),{x:0,y:75,delta:75,wins:1,ties:0});
assert.deepEqual(summarize(compare({},'ms').matches,'ms'),{x:20,y:10,delta:-50,wins:1,ties:0});
assert.equal(summarize(compare({ms:20},'ms').matches,'ms').ties,1);
assert.equal(summarize([{a:0,b:12}],'ms').delta,null);
assert.equal(compare({},'prefillTokS').matches[0].estimated,true);
for(const changes of [{runId:'other'},{promptId:'p2'},{prompt:'changed'},{prompt:''},{iteration:2},
  {temperature:1},{maxTokens:512},{skillIds:['y','x']},{skillIds:[]},{error:'timeout'},
  {tokS:null},{tokS:Infinity},{tokS:'15'},{tokSSource:'proxy'},{tokSSource:null}]) {
  const {matches,excluded}=compare(changes);
  assert.equal(matches.length,0,JSON.stringify(changes));
  assert(excluded>0);
}
assert.equal(compare({prefillSource:'motore'},'prefillTokS').matches.length,0);
for(const rows of [[a],[a,b,b],[a,a,b],[{...a,tokSSource:null},{...b,tokSSource:null}]])
  assert.deepEqual(pairs(rows,'A','B','tokS'),{matches:[],excluded:1});
assert.equal(pairs([b,a,{...a,iteration:2},{...b,iteration:2}],'A','B','tokS').matches.length,2);
console.log('Confronto A/B OK');
