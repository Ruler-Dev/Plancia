'use strict';
// Finto server di inferenza per le prove: /health (503 per 2 s, poi 200),
// /v1/models e /v1/chat/completions in streaming. Non tocca GPU né modelli.
const http = require('http');
const port = +process.argv[2];
const modelId = process.argv[3] || 'mock-model';
const readyAt = Date.now() + 2000;
console.log(`[mock] in ascolto sulla porta ${port}`);

http.createServer((req, res) => {
  if (req.url === '/health') {
    const ok = Date.now() >= readyAt;
    res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(ok ? { status: 'ok', loaded: true } : { loaded: false, progress: 1 - (readyAt - Date.now()) / 2000, message: 'carico' }));
  }
  if (req.url === '/v1/models') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ data: [{ id: modelId }] }));
  }
  if (req.url === '/v1/chat/completions' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const j = JSON.parse(body);
      console.error(`[mock] richiesta per il modello ${j.model}`);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const words = ['ciao', ' da', ' ' + j.model];
      let i = 0;
      const t = setInterval(() => {
        if (i < words.length) return res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: words[i++] } }] })}\n\n`);
        clearInterval(t);
        res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
        res.end();
      }, 120);
    });
    return;
  }
  res.writeHead(404); res.end();
}).listen(port, '127.0.0.1');
