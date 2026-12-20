'use strict';
// GPU (nvidia-smi), RAM e spazio su disco, campionati ogni 2 secondi.
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');

const info = { gpus: [], ram: { totalGB: 0, usedGB: 0 }, disks: [], t: 0 };
const Q = 'index,name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw';

function sample(drives) {
  execFile('nvidia-smi', [`--query-gpu=${Q}`, '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 4000 }, (err, out) => {
    if (!err) {
      info.gpus = out.trim().split(/\r?\n/).filter(Boolean).map((l) => {
        const [index, name, used, total, util, temp, power] = l.split(',').map((s) => s.trim());
        return { index: +index, name: name.replace(/^NVIDIA (GeForce )?/, ''), usedMiB: +used, totalMiB: +total, util: +util, temp: +temp, powerW: Math.round(+power) || null };
      });
    }
  });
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

module.exports = { info, start };
