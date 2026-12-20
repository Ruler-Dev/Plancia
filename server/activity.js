'use strict';
// Registro degli eventi dell'app in parole semplici: avvii e arresti dei motori,
// download partiti, finiti o falliti. Tenuto in memoria e accodato a
// data/logs/eventi.jsonl, così sopravvive alla chiusura di Plancia.
const fs = require('fs');
const path = require('path');
const cfg = require('./config');

const FILE = path.join(cfg.LOGS, 'eventi.jsonl');
const MAX = 300;
const events = [];   // { n, t, kind: 'motore' | 'download' | 'app', level: 'info' | 'ok' | 'warn' | 'bad', text }
let seq = 0;

try {
  const lines = fs.readFileSync(FILE, 'utf8').split(/\r?\n/).filter(Boolean);
  for (const l of lines.slice(-MAX)) { try { const e = JSON.parse(l); e.n = ++seq; events.push(e); } catch { /* riga rovinata */ } }
  // Il file non cresce senza fine: oltre 2000 righe si tengono le ultime MAX.
  if (lines.length > 2000) fs.writeFileSync(FILE, events.map((e) => JSON.stringify({ t: e.t, kind: e.kind, level: e.level, text: e.text })).join('\n') + '\n');
} catch { /* primo avvio: nessun file */ }

function add(kind, level, text) {
  const e = { n: ++seq, t: Date.now(), kind, level, text: String(text) };
  events.push(e);
  if (events.length > MAX) events.shift();
  fs.appendFile(FILE, JSON.stringify({ t: e.t, kind, level, text: e.text }) + '\n', () => {});
  return e;
}

module.exports = { events, add };
