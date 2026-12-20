'use strict';
const assert = require('node:assert/strict');
const {prompts,evaluate}=require('../server/industry');
const fixtures={
  adc:{passo_mV:1,codice:1732},rc:{tau_ms:1.034,tensione_V:4.323},bus:{trame_s:12500,utili_kbit_s:1200},
  opamp:{guadagno:10,min_V:0.8,max_V:2.1},pwm:{frequenza_Hz:2000,duty_pct:37.5,alto_us:187.5},
  ratio:{ruota_rpm:360,velocita_kmh:45.36},drive:{netta_kWh:6.3,consumo:18},torque:{ingresso:56.549,uscita:52.025},
  can:{trame_s:800,occupazione_pct:22.4},aero:{forza_N:356.4,potenza_kW:10.692},
  takt:{takt_s:58,postazioni:4},oee:{disponibilita:87.5,prestazione:89.286,qualita:96,oee:75},
  flow:{stazione:3,pezzi_ora:80},yield:{conformi:8379,scarti:1621},pipeline:{prima_s:80,centesima_s:3545},
  kanban:{pezzi:216,contenitori:9},stock:{soglia:1400,posizione:1370,mancanti:30},
  robot:{x:70,y:40},encoder:{conteggi:20480,gradi:27},cpk:{cp:2,cpk:1.6},pareto:{cause:3,copertura:87},
  cut:{avanzamento:500,tempo_s:90},fft:{secondi:0.5,passo_Hz:2,indice:500},cool:{potenza_kW:8.36,energia_kWh:2.09}
};
assert.equal(new Set(prompts.map(p=>p.id)).size,24);
for(const [id,values] of Object.entries(fixtures)){
  const p=prompts.find(p=>p.id==='lab-'+id);
  const answer=JSON.stringify(values);
  assert.equal(evaluate(p,answer).score,100,id);
  assert.equal(evaluate({...p,text:p.text+'!'},answer),null);
  for(const s of ['[]','null','',answer+' extra',JSON.stringify({...values,extra:1})])
    assert.equal(evaluate(p,s).score,0,id);
  const keys=Object.keys(values);
  const partial={...values,[keys[0]]:String(values[keys[0]])};
  assert.equal(evaluate(p,JSON.stringify(partial)).score,100*(keys.length-1)/keys.length);
}
console.log('24 esercizi industriali verificati');
