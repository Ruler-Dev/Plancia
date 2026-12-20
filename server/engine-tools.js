'use strict';
// Attrezzi di server/engines.js: lettura dei metadati GGUF, firma dei rilasci Basalt,
// elenco dei file su Hugging Face ed esecuzione di un lavoro alla volta.
// Qui non si sceglie nulla: programmi e argomenti arrivano solo da server/engines.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile, execFileSync } = require('child_process');

const REPO = /^[A-Za-z0-9][\w.-]{0,95}\/[A-Za-z0-9][\w.-]{0,95}$/;
const SHA = /^[0-9a-f]{40}$/;

// Un nome di file pubblicato da altri: solo relativo, senza risalite e senza caratteri che Windows tratta a modo suo.
function safeRelative(name) {
  if (typeof name !== 'string' || !name || name.length > 300 || !/^[\w.+@=, ()[\]/-]+$/.test(name)) return false;
  return name.split('/').every((p) => p && p !== '.' && p !== '..' && !/[. ]$/.test(p) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p));
}

function inside(parent, child) {
  const r = path.relative(path.resolve(parent), path.resolve(child));
  return !!r && !r.startsWith('..') && !path.isAbsolute(r);
}

// Identificativo stabile di un modello locale: alla pagina si dà questo, mai un percorso da rimandare indietro.
const createId = (file) => crypto.createHash('sha256').update(path.resolve(file).toLowerCase()).digest('hex').slice(0, 16);

// ------------------------------------------------------------------ GGUF
// Legge solo i primi metadati (architettura, blocchi, esperti): si ferma al primo
// elenco lungo, cioè al vocabolario, che sta sempre dopo.
const SIZES = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8];
function readGguf(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(1 << 20);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    if (n < 24 || buf.toString('latin1', 0, 4) !== 'GGUF') throw new Error('Not a GGUF file.');
    const count = Number(buf.readBigUInt64LE(16));
    const kv = {};
    let at = 24;
    const need = (k) => { if (at + k > n) throw new RangeError('end of the block read'); };
    const u64 = () => { need(8); const v = Number(buf.readBigUInt64LE(at)); at += 8; return v; };
    const str = () => { const k = u64(); need(k); const s = buf.toString('utf8', at, at + k); at += k; return s; };
    const value = (t) => {
      if (t === 8) return str();
      if (t === 9) {
        need(4); const et = buf.readUInt32LE(at); at += 4;
        const len = u64();
        if (et === 8 || et === 9) { for (let i = 0; i < len; i++) value(et); } else { if (!SIZES[et]) throw new Error('Invalid GGUF metadata.'); need(SIZES[et] * len); at += SIZES[et] * len; }
        return undefined;
      }
      const size = SIZES[t];
      if (!size) throw new Error('Invalid GGUF metadata.');
      need(size);
      const p = at; at += size;
      if (t === 4) return buf.readUInt32LE(p);
      if (t === 5) return buf.readInt32LE(p);
      if (t === 10) return Number(buf.readBigUInt64LE(p));
      if (t === 2) return buf.readUInt16LE(p);
      return undefined;
    };
    try {
      for (let i = 0; i < count; i++) { const k = str(); need(4); const t = buf.readUInt32LE(at); at += 4; const v = value(t); if (v !== undefined) kv[k] = v; }
    } catch (e) { if (!(e instanceof RangeError)) throw e; }
    const arch = kv['general.architecture'] || null;
    return { arch, name: kv['general.name'] || null, experts: kv[`${arch}.expert_count`] || null, blocks: kv[`${arch}.block_count`] || null };
  } finally { fs.closeSync(fd); }
}

// Architettura dichiarata in testa a un artifact .infernix o .ninfer.
function readArtifact(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(4096), n = fs.readSync(fd, buf, 0, buf.length, 0), s = buf.toString('latin1', 0, n);
    return s.startsWith('NINFER') ? s.match(/"architectures?"\s*:\s*\[?\s*"(\w+)"/)?.[1] || null : null;
  } finally { fs.closeSync(fd); }
}

// -------------------------------------------------------------- minisign
// Chiave pubblica di jesdga/basalt, dichiarata in docs/release-manifest.md della versione installata.
const BASALT_KEY = 'RWRhA2IaIZdjqpYwsI09d0kn79OedZqql6BE0BIpxuM49IRvLdET+a65';
function verifyMinisign(data, signature, key = BASALT_KEY) {
  const pk = Buffer.from(key, 'base64');
  const sig = Buffer.from(String(signature).split(/\r?\n/)[1] || '', 'base64');
  if (pk.length !== 42 || sig.length !== 74 || !sig.subarray(2, 10).equals(pk.subarray(2, 10))) return false;
  const alg = sig.toString('latin1', 0, 2);
  if (alg !== 'ED' && alg !== 'Ed') return false;
  const pub = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), pk.subarray(10)]), format: 'der', type: 'spki' });
  return crypto.verify(null, alg === 'ED' ? crypto.createHash('blake2b512').update(data).digest() : data, pub, sig.subarray(10));
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file, { highWaterMark: 1 << 20 }).on('error', reject).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex')));
  });
}

// ------------------------------------------------------------------ rete
async function get(url, type = 'json') {
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'plancia' } }); }
  catch (e) { throw new Error(`${new URL(url).host} is not responding (${e.cause?.code || e.name}).`); }
  if (!r.ok) throw new Error(`${new URL(url).host} responded with ${r.status}${r.status === 401 || r.status === 404 ? ': it does not exist or requires access' : r.status === 403 || r.status === 429 ? ': rate limit reached, try again later' : ''}.`);
  return type === 'json' ? r.json() : type === 'buffer' ? Buffer.from(await r.arrayBuffer()) : r.text();
}

// Come downloads.hfFiles, ma con anche i file piccoli (config, tokenizer): servono ai convertitori.
async function hfRepo(repo, revision, fetcher = get) {
  if (!REPO.test(repo || '')) throw new Error('Enter the repository as author/name.');
  if (revision != null && !SHA.test(revision)) throw new Error('Invalid revision.');
  const j = await fetcher(`https://huggingface.co/api/models/${repo}${revision ? `/revision/${revision}` : ''}?blobs=true`);
  if (!SHA.test(j.sha || '')) throw new Error('Unrecognized response from Hugging Face.');
  return {
    repo: j.id, revision: j.sha, gated: !!j.gated, updated: j.lastModified || null, tags: (j.tags || []).map(String),
    license: j.cardData?.license || null,
    arch: j.config?.architectures?.[0] || null, quantized: !!j.config?.quantization_config,
    gguf: j.gguf ? { arch: j.gguf.architecture || null, params: j.gguf.total || 0 } : null,
    files: (j.siblings || []).filter((s) => safeRelative(s.rfilename) && Number.isSafeInteger(s.lfs?.size ?? s.size))
      .map((s) => ({ file: s.rfilename, size: s.lfs?.size ?? s.size, sha256: /^[0-9a-f]{64}$/.test(s.lfs?.sha256 || '') ? s.lfs.sha256 : null })),
  };
}

function which(name, env = process.env) {
  for (const d of String(env.PATH || env.Path || '').split(path.delimiter)) {
    if (!d || !path.isAbsolute(d)) continue;
    const f = path.join(d, name);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// ---------------------------------------------------------------- lavori
// Un lavoro alla volta. ctx.run avvia un programma senza shell, a bassa priorità, e ne tiene le ultime righe.
function createJobs({ spawner = spawn, onEnd = () => {} } = {}) {
  let job = null, child = null, seq = 0;
  const alive = () => !!job && job.status === 'running';
  function log(text) {
    for (const raw of String(text).split(/[\r\n]+/)) {
      const s = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trimEnd();
      if (!s) continue;
      const m = s.match(/^\s*\[(?:ngram )?(\d+)\/(\d+)\]/);
      if (m && +m[2] > 0) job.progress = Math.min(1, +m[1] / +m[2]);
      job.log.push(s.slice(0, 500));
      if (job.log.length > 300) job.log.shift();
    }
  }
  const stopped = () => { if (job.cancelled) throw new Error('Cancelled.'); };
  const ctx = {
    log,
    check: stopped,
    step(text) { stopped(); job.step = text; job.progress = null; log(`── ${text}`); },
    run(exe, args, { cwd, env } = {}) {
      stopped();
      return new Promise((resolve, reject) => {
        const p = child = spawner(exe, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
        if (p.pid) { try { os.setPriority(p.pid, os.constants.priority.PRIORITY_LOW); } catch { /* già uscito */ } }
        let out = '';
        p.stdout.on('data', (d) => { out = (out + d).slice(-20000); log(d); });
        p.stderr.on('data', log);
        p.on('error', (e) => { if (child === p) child = null; reject(new Error(`${path.basename(exe)} could not start: ${e.message}`)); });
        p.on('close', (code) => {
          if (child === p) child = null;
          if (job.cancelled) reject(new Error('Cancelled.'));
          else if (code === 0) resolve(out);
          else reject(new Error(`${path.basename(exe)} exited with code ${code}. ${job.log.filter((l) => !l.startsWith('── ')).at(-1) || ''}`.trim()));
        });
      });
    },
  };
  function start(info, work) {
    if (alive()) throw Object.assign(new Error(`“${job.title}” is already in progress: wait for it to finish or cancel it.`), { status: 409 });
    const me = job = { id: ++seq, ...info, status: 'running', step: '', progress: null, log: [], startedAt: Date.now(), endedAt: null, error: null, result: null, cancelled: false };
    me.done = Promise.resolve().then(() => work(ctx)).then((r) => { me.status = 'done'; me.result = r || null; }, (e) => { me.status = me.cancelled ? 'cancelled' : 'error'; me.error = e.message; })
      .then(() => { me.endedAt = Date.now(); onEnd(me); });
    return me.id;
  }
  function cancel(id) {
    if (!alive() || job.id !== id) throw new Error('This job is not in progress.');
    job.cancelled = true;
    // /T: anche i processi figli (il convertitore usa più processi).
    if (child?.pid) execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  }
  function killSync() {
    if (!alive() || !child?.pid) return;
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* già uscito */ }
  }
  const view = () => { if (!job) return null; const { done, cancelled, log: lines, ...j } = job; return { ...j, log: lines.slice(-60) }; };
  return { start, cancel, killSync, view, busy: alive, wait: () => (job ? job.done : Promise.resolve()) };
}

module.exports = { REPO, SHA, createId, safeRelative, inside, readGguf, readArtifact, verifyMinisign, sha256, get, hfRepo, which, createJobs };
