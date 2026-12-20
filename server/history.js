'use strict';
// Storico per i grafici: un punto ogni 2 secondi, ultimi 30 minuti, in memoria.
// Non lancia nulla: rilegge ciò che sysinfo, downloads e proxy hanno già misurato.
const sysinfo = require('./sysinfo');
const downloads = require('./downloads');
const proxy = require('./proxy');

const STEP_MS = 2000;
const MAX = 900;
const points = [];   // { t, g: [[usedMiB, util%, °C, W], …], ram: GB, dl: byte/s, tok: token/s (stima), act: richieste in corso }
let lastTok = null, lastT = 0;

function sample() {
  const now = Date.now();
  const cum = proxy.totals.streamTokens;
  const dt = (now - lastT) / 1000;
  const tok = lastTok == null || dt <= 0 ? 0 : Math.max(0, (cum - lastTok) / dt);
  lastTok = cum; lastT = now;
  points.push({
    t: now,
    g: sysinfo.info.gpus.map((x) => [x.usedMiB, x.util, x.temp, x.powerW]),
    ram: sysinfo.info.ram.usedGB,
    dl: Math.round(downloads.speed()),
    tok: Math.round(tok * 10) / 10,
    act: proxy.totals.active,
  });
  if (points.length > MAX) points.shift();
}

function start() { sample(); setInterval(sample, STEP_MS).unref(); }

module.exports = { points, start, STEP_MS };
