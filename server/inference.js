'use strict';
// Chat e benchmark passano dallo stesso proxy dei client esterni.
const http = require('node:http');
const { performance } = require('node:perf_hooks');
const cfg = require('./config');
const runner = require('./runner');
const library = require('./library');
const { expand } = require('./skill-pack');
const { createMeter, summarize } = require('./metrics');

function prepare({ messages, skillIds = [], maxTokens = 4096, temperature = 0.7 }) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 4096 ||
      messages.at(-1)?.role !== 'user') throw Error('Inserisci un messaggio per il modello.');
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 1048576 ||
      !Number.isFinite(temperature) || temperature < 0 || temperature > 2)
    throw Error('Limite di token o temperatura non validi.');
  if (!Array.isArray(skillIds) || skillIds.length > 64 || skillIds.some(id => typeof id !== 'string'))
    throw Error('Elenco delle skill non valido.');
  const turns = messages.map(m => {
    if (!m || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim())
      throw Error('Messaggio vuoto o non valido.');
    return { role: m.role, content: m.content };
  });
  const selected = expand(skillIds);
  if (selected.length) {
    const { skills } = library.get();
    const instructions = selected.map(id => {
      const skill = skills.find(s => s.id === id);
      if (!skill) throw Error('Skill non disponibile. Ricarica la libreria e controlla le dipendenze.');
      return skill.name + '\n' + skill.text;
    }).join('\n\n');
    turns.unshift({ role: 'system', content: instructions });
  }
  const model = runner.active()?.modelId;
  if (!model) throw Error('Avvia un modello dalla scheda Modelli prima di inviare.');
  return { model, messages: turns, stream: true, stream_options: { include_usage: true }, max_tokens: maxTokens, temperature };
}

async function generate({ signal, onDelta, client = 'Plancia Chat', ...params }) {
  const request = prepare(params);
  const bytes = Buffer.from(JSON.stringify(request));
  if (bytes.length > 8 * 1024 * 1024) throw Error('Riduci la conversazione o le skill selezionate.');
  const started = performance.now();
  const response = await new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1', port: cfg.settings.proxyPort, path: '/v1/chat/completions',
      method: 'POST', signal, headers: { 'User-Agent': client, 'Content-Type': 'application/json',
        'Content-Length': bytes.length, 'Accept-Encoding': 'identity' }
    }, resolve);
    req.once('error', reject);
    req.end(bytes);
  });
  let text = '', reasoning = '', error = '', finished = false, size = 0;
  const stream = /text\/event-stream/i.test(response.headers['content-type'] || '');
  const meter = createMeter({ stream, onEvent(data) {
    if (data.error) error = String(data.error.message || data.error).slice(0, 1000);
    const choice = data.choices?.[0];
    if (!choice) return;
    if (choice.finish_reason != null) finished = true;
    const message = choice.delta || choice.message;
    const delta = message?.content ?? choice.text;
    const thought = message?.reasoning_content ?? message?.reasoning;
    if (typeof thought === 'string') reasoning += thought;
    if (typeof delta === 'string' && delta) {
      text += delta;
      onDelta?.(delta);
    }
  }});
  for await (const chunk of response) {
    size += chunk.length;
    if (size > 32 * 1024 * 1024) throw Error('Risposta troppo grande per Plancia.');
    meter.push(chunk, performance.now());
  }
  const end = performance.now();
  meter.end(end);
  if (error || response.statusCode >= 400 || meter.failed)
    throw Error(error || 'Il motore ha rifiutato la richiesta (HTTP ' + response.statusCode + ').');
  if (stream && !finished && !meter.terminal) throw Error('La risposta del motore si è interrotta.');
  if (!text && !reasoning) throw Error('Nessun testo restituito dal motore.');
  const ms = Math.round(end - started);
  return { model: request.model, text, reasoning, ms,
    firstTokMs: meter.firstAt == null ? null : Math.round(meter.firstAt - started),
    ...summarize(meter, { ms, startAt: started }) };
}

let active = 0;
async function handle(req, res) {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  active++;
  try {
    let buf = '', tooBig = false;
    req.setEncoding('utf8');
    for await (const s of req) {
      if (buf.length + s.length > 2000000) tooBig = true;
      if (!tooBig) buf += s;
    }
    if (tooBig) throw Error('La conversazione supera il limite di due milioni di caratteri.');
    let body;
    try { body = JSON.parse(buf); } catch { throw Error('JSON non valido.'); }
    const { messages, skillIds, maxTokens, temperature } = body || {};
    const line = obj => {
      if (res.destroyed) return;
      if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
      res.write(JSON.stringify(obj) + '\n');
    };
    const result = await generate({ messages, skillIds, maxTokens, temperature,
      signal: controller.signal, onDelta: delta => line({ delta }) });
    line({ result });
    res.end();
  } catch (e) {
    if (res.destroyed) return;
    if (!res.headersSent) res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: e.message }) + '\n');
  } finally { active--; }
}

module.exports = { generate, handle, busy: () => active > 0 };
