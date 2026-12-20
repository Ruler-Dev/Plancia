'use strict';
const assert = require('node:assert/strict');
const {prompts,evaluate}=require('../server/industry');
const fixtures={
  adc:{step_mV:1,code:1732},rc:{tau_ms:1.034,voltage_V:4.323},bus:{frames_s:12500,payload_kbit_s:1200},
  opamp:{gain:10,min_V:0.8,max_V:2.1},pwm:{frequency_Hz:2000,duty_pct:37.5,high_us:187.5},
  ratio:{wheel_rpm:360,speed_kmh:45.36},drive:{net_kWh:6.3,consumption:18},torque:{input:56.549,output:52.025},
  can:{frames_s:800,load_pct:22.4},aero:{force_N:356.4,power_kW:10.692},
  takt:{takt_s:58,stations:4},oee:{availability:87.5,performance:89.286,quality:96,oee:75},
  flow:{station:3,parts_hour:80},yield:{conforming:8379,scrap:1621},pipeline:{first_s:80,hundredth_s:3545},
  kanban:{parts:216,containers:9},stock:{threshold:1400,position:1370,shortfall:30},
  robot:{x:70,y:40},encoder:{counts:20480,degrees:27},cpk:{cp:2,cpk:1.6},pareto:{causes:3,coverage:87},
  cut:{feed_rate:500,time_s:90},fft:{seconds:0.5,step_Hz:2,index:500},cool:{power_kW:8.36,energy_kWh:2.09}
};
assert.equal(new Set(prompts.map(p=>p.id)).size,24);
for(const [id,values] of Object.entries(fixtures)){
  const p=prompts.find(p=>p.id==='lab-'+id);
  const answer=JSON.stringify(values);
  assert.match(p.check,/^Automatic check/);
  assert.equal(evaluate(p,answer).score,100,id);
  assert.equal(evaluate({...p,text:p.text+'!'},answer),null);
  for(const s of ['[]','null','',answer+' extra',JSON.stringify({...values,extra:1})])
    assert.equal(evaluate(p,s).score,0,id);
  const keys=Object.keys(values);
  const partial={...values,[keys[0]]:String(values[keys[0]])};
  assert.equal(evaluate(p,JSON.stringify(partial)).score,100*(keys.length-1)/keys.length);
}
// A library saved before the translation keeps its Italian text and its original keys.
const legacy={id:'lab-adc',text:'Un ADC ideale a 12 bit usa Vref = 4,096 V e un passo pari a Vref/4096. Il codice in uscita è floor(Vin/passo). Calcola il passo in mV e il codice per 1,7324 V.\nRispondi con un solo oggetto JSON, senza testo aggiuntivo. Usa esattamente queste chiavi, in ordine di domanda: passo_mV, codice. Usa valori numerici senza unità, arrotondati a tre decimali quando necessario.'};
assert.equal(evaluate(legacy,'{"passo_mV":1,"codice":1732}').score,100);
assert.equal(evaluate(legacy,'{"passo_mV":1,"codice":1}').score,50);
assert.equal(evaluate(legacy,'{"step_mV":1,"code":1732}').score,0);
console.log('24 industrial exercises verified');
