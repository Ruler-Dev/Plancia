'use strict';
// GPU (nvidia-smi), RAM e spazio su disco, campionati ogni 2 secondi.
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');

const info = { gpus: [], ram: { totalGB: 0, usedGB: 0 }, disks: [], t: 0 };
const basic = 'index,name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw';
const extended = basic + ',power.limit,fan.speed,clocks.current.graphics,utilization.memory,memory.free';
let query=extended, sampling=false;
const sensor = v => v && Number.isFinite(Number(v)) ? Number(v) : null;
function parseGpus(out) {
  return out.trim().split(/\r?\n/).filter(Boolean).map(line=>{
    const [index,name,...fields]=line.split(',').map(s=>s.trim());
    const [usedMiB,totalMiB,util,temp,power,limit,fanPct,clockMHz,memoryBusy,freeMiB]=fields.map(sensor);
    return {index:+index,name:name?.replace(/^NVIDIA (GeForce )?/,''),usedMiB,totalMiB,util,temp,
      powerW:power==null?null:Math.round(power),limitW:limit==null?null:Math.round(limit),fanPct,clockMHz,memoryBusy,freeMiB};
  }).filter(g=>Number.isInteger(g.index)&&g.name&&g.totalMiB>0&&g.usedMiB!=null);
}
function sampleGpu() {
  if(sampling)return;
  sampling=true;
  execFile('nvidia-smi', [`--query-gpu=${query}`, '--format=csv,noheader,nounits'], { windowsHide:true,timeout:4000 },(err,out)=>{
    sampling=false;
    if(err && query===extended){query=basic;return sampleGpu();}
    info.gpus=err?[]:parseGpus(out);
  });
}
function sample(drives) {
  sampleGpu();
  const total = os.totalmem(), free = os.freemem();
  info.ram = { totalGB: +(total / 2 ** 30).toFixed(1), usedGB: +((total - free) / 2 ** 30).toFixed(1) };
  info.disks = [...new Set(drives)].map((d) => {
    try { const s = fs.statfsSync(d + ':\\'); return { drive: d, freeGB: Math.round((s.bavail * s.bsize) / 2 ** 30), totalGB: Math.round((s.blocks * s.bsize) / 2 ** 30) }; }
    catch { return null; }
  }).filter(Boolean);
  info.t = Date.now();
}

function start(getDrives) {
  const run = () => sample(getDrives());
  run();
  setInterval(run, 2000).unref();
}

module.exports = { info, start, parseGpus };
