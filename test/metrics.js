'use strict';
// Prove della telemetria: un motore finto su loopback e una cartella dati temporanea.
// Nessun modello, nessuna GPU, nessun file vero. Uso: node test/metrics.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { execFileSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-metriche-'));
process.env.PLANCIA_DATA = tmp;
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

const runner = require('../server/runner');
const proxy = require('../server/proxy');
const metrics = require('../server/metrics');
const ok = (name) => console.log('  ok  ' + name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
const delta = (d) => sse({ choices: [{ delta: d }] });

function measure(textIn, cuts, stream = true) {
  const m = metrics.createMeter({ stream });
  const buf = Buffer.from(textIn, 'utf8');
  let prev = 0, at = 1000;
  for (const c of [...cuts, buf.length]) { m.push(buf.subarray(prev, c), at); prev = c; at += 100; }
  m.end(at);
  return m;
}

function units() {
  const chat = sse({ choices: [{ delta: { role: 'assistant', content: '' } }] }) + delta({ reasoning_content: 'perché' })
    + delta({ content: 'è "completion_tokens": 999 😀' }) + delta({ tool_calls: [{ function: { arguments: '{"a"' } }] })
    + sse({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 30 } } }) + sse('[DONE]');
  for (const src of [chat, chat.replace(/\n/g, '\r\n')]) {
    const len = Buffer.byteLength(src);
    for (let i = 1; i < len; i++) {
      const m = measure(src, [i]);
      assert.deepStrictEqual([m.pieces, m.usage.output, m.usage.prompt, m.usage.cached, m.terminal], [3, 7, 50, 30, true], `taglio ${i}`);
    }
    assert.strictEqual(measure(src, Array.from({ length: len - 1 }, (_, i) => i + 1)).pieces, 3);
  }
  ok('SSE spezzato a ogni byte (LF e CRLF): stessi conteggi, testo generato mai scambiato per usage');

  const a = measure([
    { type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 1 } } },
    { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'a' } },
    { type: 'content_block_delta', delta: { type: 'signature_delta', signature: 'zz' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: 'b' } },
    { type: 'message_delta', delta: {}, usage: { output_tokens: 20 } }, { type: 'message_stop' },
  ].map((o) => `event: ${o.type}\n` + sse(o)).join(''), [40, 90]);
  assert.deepStrictEqual([a.pieces, a.usage.output, a.usage.prompt, a.usage.cached, a.terminal], [2, 20, 100, 90, true]);
  const r = measure(sse({ type: 'response.output_text.delta', delta: 'x' }) + sse({ type: 'response.output_item.added', item: {} })
    + `data: ${JSON.stringify({ type: 'response.completed', response: { usage: { input_tokens: 5, output_tokens: 6 } } })}`, [10]);
  assert.deepStrictEqual([r.pieces, r.usage.output, r.usage.prompt, r.terminal], [1, 6, 5, true]);
  ok('protocolli Anthropic e Responses, anche senza riga vuota finale');

  const mk = (pieces, firstAt, lastAt, usage) => ({ pieces, firstAt, lastAt, usage: { output: null, prompt: null, cached: null, timings: null, ...usage } });
  let s = metrics.summarize(mk(101, 1000, 3000, { output: 101, prompt: 1100, cached: 100 }), { ms: 5000 });
  assert.deepStrictEqual([s.tokS, s.tokSSource, s.prefillTokS, s.e2eTokS], [50, 'proxy', 1000, 20.2]);
  s = metrics.summarize(mk(2, 1000, 1300, { output: 500, prompt: 10 }), { ms: 9000 });
  assert.deepStrictEqual([s.tokS, s.tokSSource, s.prefillTokS], [null, null, null], 'risposta consegnata a blocchi: niente velocità inventata');
  s = metrics.summarize(mk(0, null, null, { timings: { cache_n: 20, prompt_n: 80, prompt_ms: 100, predicted_n: 40, predicted_ms: 800 } }), { ms: 1000 });
  assert.deepStrictEqual([s.outputTokens, s.promptTokens, s.cachedTokens, s.tokS, s.tokSSource, s.prefillTokS], [40, 100, 20, 50, 'motore', 800]);
  s = metrics.summarize(mk(40, 1000, 2000, {}), { ms: 3000 });
  assert.deepStrictEqual([s.outputTokens, s.tokS, s.e2eTokS], [null, null, null], 'conteggio ignoto: null');
  ok('velocità: dal motore se dichiarata, misurata se possibile, altrimenti null');

  for (const [ua, name] of [['Plancia Chat', 'Plancia Chat'], ['Plancia Benchmark/1.0', 'Plancia Benchmark'], ['pi-coding-agent/1', 'pi'], ['api-client/2', 'api-client'],
    ['claude-cli/2.1 (external)', 'claude code'], ['', '?']]) assert.strictEqual(proxy.clientName(ua), name);
  ok('nomi dei programmi');
}

const JSON_T = { 'content-type': 'application/json' };
const engine = http.createServer((q, s) => {
  let body = '';
  q.on('data', (c) => { body += c; });
  q.on('end', async () => {
    if (q.method === 'GET') { s.writeHead(200, JSON_T); return s.end('{"data":[]}'); }
    assert.strictEqual(q.headers['accept-encoding'], 'identity');
    const mode = JSON.parse(body).mode;
    if (mode === 'json') { s.writeHead(200, JSON_T); s.write('{"choices":[{"message":{"content":"RISPOSTA-SEGRETA"}}],"usa'); await sleep(20); return s.end('ge":{"prompt_tokens":9,"completion_tokens":4}}'); }
    if (mode === 'errore') { s.writeHead(400, JSON_T); return s.end('{"error":{"message":"no"}}'); }
    s.writeHead(200, { 'content-type': 'text/event-stream' });
    s.write(delta({ role: 'assistant', content: '' }));
    await sleep(250);
    for (let i = 0; i < 6; i++) { s.write(delta({ content: 'RISPOSTA-SEGRETA' })); await sleep(60); if (mode === 'cade' && i === 2) return s.destroy(); }
    s.write(sse({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 6 } }) + sse('[DONE]'));
    if (mode !== 'appeso') s.end();      // "appeso": il motore non chiude mai la connessione
  });
});

function call(port, { mode, ua = 'Plancia Chat', p = '/v1/chat/completions?chiave=URL-SEGRETO', stopWhen } = {}) {
  return new Promise((resolve) => {
    const q = http.request({ host: '127.0.0.1', port, method: mode ? 'POST' : 'GET', path: p, headers: { ...JSON_T, 'user-agent': ua, authorization: 'Bearer CHIAVE-SEGRETA', 'accept-encoding': 'gzip' } }, (r) => {
      let s = '';
      r.on('data', (c) => { s += c; if (stopWhen && s.includes(stopWhen)) { q.destroy(); resolve({ status: r.statusCode, s }); } });
      r.on('end', () => resolve({ status: r.statusCode, s })); r.on('error', () => resolve({ status: r.statusCode, s }));
    });
    q.on('error', () => resolve({}));
    q.end(mode ? JSON.stringify({ model: 'altro', mode, messages: [{ role: 'user', content: 'DOMANDA-SEGRETA' }] }) : undefined);
  });
}

async function viaProxy() {
  await new Promise((r) => engine.listen(0, '127.0.0.1', r));
  const target = { port: engine.address().port, modelId: 'C:\\Users\\qualcuno\\modello.gguf' };
  runner.active = () => target;
  const srv = await proxy.listen(0);
  const port = srv.address().port;
  const list = async () => (await metrics.routes['GET /api/metrics']()).requests;
  const last = async () => { await sleep(50); return (await list()).at(-1); };

  await call(port, { mode: 'stream', ua: 'Plancia Benchmark' });
  let r = await last();
  assert.deepStrictEqual([r.client, r.model, r.path, r.stream, r.done, r.aborted, r.failed, r.status, r.outputTokens, r.promptTokens, r.liveTokens],
    ['Plancia Benchmark', 'modello.gguf', '/v1/chat/completions', true, true, false, false, 200, 6, 100, 6]);
  assert.ok(r.firstTokMs >= 240 && r.firstTokMs > r.ttfbMs + 150, 'il frammento di solo ruolo non è il primo token');
  assert.ok(r.tokS > 5 && r.tokS < 18, `tok/s ${r.tokS}`); assert.ok(r.prefillTokS > 0 && r.ms >= r.firstTokMs);
  ok('streaming attraverso il proxy');

  const j = await call(port, { mode: 'json' });
  assert.ok(j.s.includes('RISPOSTA-SEGRETA')); r = await last();
  assert.deepStrictEqual([r.client, r.stream, r.outputTokens, r.promptTokens, r.tokS, r.firstTokMs], ['Plancia Chat', false, 4, 9, null, null]);
  ok('risposta normale spezzata');

  await call(port, { mode: 'appeso', stopWhen: '[DONE]' }); r = await last();
  assert.deepStrictEqual([r.aborted, r.outputTokens, r.status], [false, 6, 200]);
  await call(port, { mode: 'stream', stopWhen: 'SEGRETA' }); r = await last();
  assert.deepStrictEqual([r.aborted, r.failed, r.outputTokens], [true, false, null]);
  await call(port, { mode: 'cade' }); r = await last();
  assert.deepStrictEqual([r.aborted, r.failed, r.status, r.outputTokens], [false, true, 502, null]);
  await call(port, { mode: 'errore' }); r = await last();
  assert.deepStrictEqual([r.failed, r.status], [true, 400]);
  ok('chiusura dopo [DONE], interruzione, motore caduto, errore 400');

  const before = (await list()).length;
  await call(port, { p: '/v1/models' }); await sleep(50);
  assert.strictEqual((await list()).length, before);
  assert.deepStrictEqual([proxy.totals.active, proxy.totals.count, proxy.totals.outputTokens], [0, 7, 16]);
  const ids = (await list()).map((x) => x.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  ok('elenco modelli fuori dal registro; contatori in pari');

  assert.ok(metrics.flush());
  const disk = fs.readFileSync(metrics.FILE, 'utf8');
  assert.ok(!/SEGRET|qualcuno|Bearer/.test(disk));
  const base = JSON.parse(disk).requests[0];
  for (let i = 0; i < 2100; i++) metrics.record({ ...base, n: i, t: base.t + i, messages: 'SEGRETO' });
  metrics.flush();
  const full = JSON.parse(fs.readFileSync(metrics.FILE, 'utf8')).requests;
  assert.strictEqual(full.length, 2000); assert.strictEqual(full.at(-1).n, 2099); assert.ok(!('messages' in full[0]));
  ok(`registro senza testo né segreti, limitato a 2000 (${Math.round(fs.statSync(metrics.FILE).size / 1024)} KB)`);

  // Rilettura in un altro processo: record estranei scartati, file rotto messo da parte.
  const reload = () => +execFileSync(process.execPath, ['-e', "require(process.argv[1]).routes['GET /api/metrics']().then((r) => console.log(r.requests.length))", require.resolve('../server/metrics')], { env: process.env, stdio: ['ignore', 'pipe', 'ignore'] });
  fs.writeFileSync(metrics.FILE, JSON.stringify({ requests: [...full.slice(0, 5), null, 7, { done: true }, { ...full[0], path: '/privato' }] }));
  assert.strictEqual(reload(), 5);
  fs.writeFileSync(metrics.FILE, '{rotto');
  assert.strictEqual(reload(), 0); assert.ok(fs.existsSync(metrics.FILE + '.corrotto'));
  ok('riavvio: registro riletto e ripulito, file rotto messo da parte');
}

(async () => {
  units();
  await viaProxy();
  console.log('\nTutte le prove della telemetria passate.');
  process.exit(0);
})().catch((e) => { console.error('\nFALLITA: ' + (e.stack || e)); process.exit(1); });
