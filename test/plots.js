'use strict';
const assert=require('node:assert/strict');
const {repetitions}=require('../ui/plots');
const a={run:'demo',preset:'A',prompt:'1',iteration:1,speed:20,source:'motore'};
const b={...a,iteration:2,speed:30};
const c={...a,prompt:'2',speed:100};
const d={...c,iteration:2,speed:90};
const both=repetitions([b,d,c,a]);
assert.deepEqual(both,[{iteration:1,n:2,ratio:100},{iteration:2,n:2,ratio:120}]);
assert.equal(repetitions([a,{...b,iteration:4}])[1],undefined);
assert.equal(repetitions([a,{...b,iteration:4}])[3].ratio,150);
assert.equal(repetitions([a,b,b]).length,0);
assert.equal(repetitions([a,a,b]).length,0);
assert.equal(repetitions([b,d]).length,0);
assert.equal(repetitions([{...a,source:'proxy'},{...b,source:'proxy'}])[1].ratio,150);
for(const diff of [{speed:0},{speed:null},{speed:Infinity},{error:true},{source:'proxy'},{source:null},
  {run:'other'},{preset:'B'},{prompt:'2'},{iteration:21},{iteration:0}])
  assert.deepEqual(repetitions([a,{...b,...diff}]),[],JSON.stringify(diff));
console.log('Grafici per ripetizione OK');
