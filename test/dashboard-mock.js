'use strict';
// Finto motore di inferenza per test/dashboard.js. Nessuna GPU, nessun modello.
//   node dashboard-mock.js <porta> <id modello> <pid del test>
// Il comportamento si sceglie con un marcatore nell'ultimo messaggio utente:
//   [[ATTESA]]     un frammento, poi silenzio fino a POST /__rilascia
//   [[ERRORE500]]  risposta HTTP 500
//   [[TRONCA]]     connessione chiusa a metà risposta
//   [[SENZAUSO]]   nessun conteggio dei token
//   [[RAGIONA]]    frammenti reasoning_content prima del testo
//   [[SPEZZA]]     caratteri UTF-8 e righe SSE divisi fra più pacchetti
// Controllo per le prove: GET /__stato, POST /__rilascia.
const http = require('http');

const port = +process.argv[2];
const modelId = process.argv[3];
const parent = +process.argv[4];
const readyAt = Date.now() + 300;
const PROMPT_TOKENS = 120, OUTPUT_TOKENS = 24;
const requests = [];
const held = new Set();
let active = 0, maxActive = 0;

// Se il test muore, anche il mock si chiude: non restano processi orfani.
setInterval(() => { try { process.kill(parent, 0); } catch { process.exit(0); } }, 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x.text || '').join('') : '');

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function complete(req, res, j) {
  const last = textOf((j.messages || []).filter((m) => m.role === 'user').map((m) => m.content).pop());
  const has = (m) => last.includes(`[[${m}]]`);
  const rec = { n: requests.length, model: j.model, messages: j.messages, temperature: j.temperature, stream: j.stream,
    maxTokens: j.max_tokens ?? j.max_completion_tokens, client: req.headers['user-agent'] || '', aborted: false, finished: false };
  requests.push(rec);
  maxActive = Math.max(maxActive, ++active);
  let closed = false, release = null;
  res.on('close', () => { closed = true; active--; if (!rec.finished) rec.aborted = true; if (release) release(); });

  if (has('ERRORE500')) { rec.finished = true; return json(res, 500, { error: { message: 'guasto simulato' } }); }
  const words = ['Risposta', ' di', ' prova', ' da', ` ${modelId}`, ':', ' perché', ' città'];
  const usage = { prompt_tokens: PROMPT_TOKENS, completion_tokens: OUTPUT_TOKENS, total_tokens: PROMPT_TOKENS + OUTPUT_TOKENS };
  if (!j.stream) {
    rec.finished = true;
    return json(res, 200, { model: modelId, choices: [{ message: { role: 'assistant', content: words.join('') }, finish_reason: 'stop' }], usage });
  }

  const sse = (o) => Buffer.from(`data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`);
  const delta = (d) => sse({ model: modelId, choices: [{ index: 0, delta: d }] });
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.flushHeaders();
  await sleep(250);   // prefill simulato: il proxy calcola la velocità solo sopra 200 ms
  if (has('RAGIONA')) for (const w of ['Penso', ' un', ' attimo']) { if (closed) return; res.write(delta({ reasoning_content: w })); await sleep(20); }
  for (let i = 0; i < words.length; i++) {
    if (closed) return;
    const b = delta({ content: words[i] });
    if (has('SPEZZA')) {
      const multi = b.findIndex((x) => x > 127);
      const at = multi >= 0 ? multi + 1 : Math.floor(b.length / 2);
      res.write(b.subarray(0, at)); await sleep(25); res.write(b.subarray(at));
    } else res.write(b);
    if (i === 0 && has('ATTESA')) {
      await new Promise((r) => { release = r; held.add(r); });
      held.delete(release); release = null;
    }
    if (i === 2 && has('TRONCA')) { await sleep(30); return res.destroy(); }
    await sleep(40);
  }
  if (closed) return;
  res.write(sse({ model: modelId, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
  if (!has('SENZAUSO')) res.write(sse({ model: modelId, choices: [], usage }));
  rec.finished = true;
  res.end(sse('[DONE]'));
}

http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/health') { const ok = Date.now() >= readyAt; return json(res, ok ? 200 : 503, { loaded: ok, progress: ok ? 1 : 0.5 }); }
  if (p === '/v1/models') return json(res, 200, { data: [{ id: modelId }] });
  if (p === '/__stato') return json(res, 200, { pid: process.pid, modelId, active, maxActive, held: held.size, requests });
  if (p === '/__rilascia' && req.method === 'POST') { const n = held.size; for (const r of [...held]) r(); return json(res, 200, { released: n }); }
  if (p === '/v1/chat/completions' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let j;
      try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(res, 400, { error: { message: 'JSON non valido' } }); }
      complete(req, res, j).catch((e) => { console.error(e); res.destroy(); });
    });
    return;
  }
  json(res, 404, { error: { message: 'rotta sconosciuta' } });
}).listen(port, '127.0.0.1', () => console.log(`[mock] ${modelId} su 127.0.0.1:${port}`));
