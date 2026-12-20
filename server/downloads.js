'use strict';
// Download dei modelli da Hugging Face con curl: riprendibili, con limite di
// banda e priorità bassa, verificati con SHA-256 prima di finire al loro posto.
// curl gira staccato dall'app: chiudere Plancia non ferma un download, e alla
// riapertura quello in corso viene ritrovato (o ripreso) tramite <file>.part.pid.
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { spawn, execFile } = require('child_process');
const cfg = require('./config');
const activity = require('./activity');

const gbTxt = (b) => (b / 1e9).toLocaleString('en-US', { maximumFractionDigits: 1 });   // per i messaggi degli eventi
const jobs = {};   // id -> { status, bytes, speed, error, pid, timer }

// Un download alla volta: gli altri aspettano in coda (data/queue.json) e partono
// da soli quando quello in corso è finito e verificato, anche dopo un riavvio dell'app.
const queueFile = path.join(cfg.DATA, 'queue.json');
let queue = cfg.readJson(queueFile, []);
if (!Array.isArray(queue)) queue = [];
const saveQueue = () => cfg.writeJson(queueFile, queue);
const busyId = () => Object.keys(jobs).find((k) => jobs[k].pid || jobs[k].status === 'verifying');
function unqueue(id) { if (queue.includes(id)) { queue = queue.filter((q) => q !== id); saveQueue(); } }
function pump() {
  if (!queue.length || busyId()) return;
  const id = queue[0];
  unqueue(id);
  try { start(id); } catch (e) { jobs[id] = { status: 'error', error: e.message }; }
}

const partPath = (item) => path.join(item.dest, item.file + '.part');
const finalPath = (item) => path.join(item.dest, item.file);
const pidPath = (item) => partPath(item) + '.pid';
const errPath = (item) => partPath(item) + '.err';
function sizeOf(f) { try { return fs.statSync(f).size; } catch { return 0; } }
function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
function rm(f) { try { fs.unlinkSync(f); } catch { /* non c'era */ } }
function savedPid(item) { const n = parseInt(fs.existsSync(pidPath(item)) ? fs.readFileSync(pidPath(item), 'utf8') : '', 10); return Number.isFinite(n) ? n : null; }

function lowPriority(pid) {
  if (!cfg.settings.downloadLowPriority) return;
  try { os.setPriority(pid, os.constants.priority.PRIORITY_LOW); } catch { /* processo già uscito */ }
}

function view() {
  return cfg.loadCatalog().map((item) => {
    const j = jobs[item.id] || {};
    const done = fs.existsSync(finalPath(item));
    const bytes = done ? item.size : (j.bytes != null ? j.bytes : sizeOf(partPath(item)));
    let status = queue.includes(item.id) ? 'queued' : (j.status || (bytes > 0 ? 'paused' : 'idle'));
    if (done) status = 'done';
    const qi = queue.indexOf(item.id);
    return { id: item.id, name: item.name, repo: item.repo, file: item.file, dest: item.dest, size: item.size, note: item.note || null,
      path: finalPath(item), queuePos: qi >= 0 ? qi + 1 : null, queueLen: queue.length, sha256: !!item.sha256,
      bytes, status, speed: j.speed || 0, error: j.error || null };
  });
}

// Velocità complessiva dei download in corso, byte/s (per lo storico dei grafici).
function speed() { let s = 0; for (const j of Object.values(jobs)) if (j.pid) s += j.speed || 0; return s; }

// Segue un curl (appena lanciato o ritrovato) finché non esce.
function follow(item, job, pid) {
  job.pid = pid; job.status = 'running'; job.error = null;
  let last = sizeOf(partPath(item)), lastT = Date.now();
  job.bytes = last;
  job.timer = setInterval(() => {
    const now = Date.now(), b = sizeOf(partPath(item));
    job.speed = Math.max(0, (b - last) / ((now - lastT) / 1000));
    job.bytes = b; last = b; lastT = now;
    if (alive(pid)) return;
    clearInterval(job.timer); job.timer = null; job.pid = null; job.speed = 0;
    if (job.restart) { delete jobs[item.id]; try { start(item.id); } catch (e) { jobs[item.id] = { status: 'error', error: e.message }; } return; }
    rm(pidPath(item));
    if (job.wantStop) { job.status = 'paused'; activity.add('download', 'info', `Download of “${item.name}” paused at ${gbTxt(job.bytes)} GB.`); return; }
    if (job.bytes >= item.size) return verify(item, job);
    let why = '';
    try { why = fs.readFileSync(errPath(item), 'utf8').trim().split(/\r?\n/).pop() || ''; } catch { /* nessun messaggio */ }
    job.status = 'error';
    job.error = `The download stopped before it was complete. ${why}`.trim();
    activity.add('download', 'bad', `Download of “${item.name}” interrupted at ${gbTxt(job.bytes)} GB of ${gbTxt(item.size)}. ${why}`.trim());
  }, 2000);
}

function start(id) {
  const item = cfg.loadCatalog().find((i) => i.id === id);
  if (!item) throw new Error('Unknown catalog entry.');
  if (fs.existsSync(finalPath(item))) throw new Error('Already downloaded.');
  if (jobs[id] && (jobs[id].pid || jobs[id].status === 'verifying')) return;
  const old0 = savedPid(item);
  const other = busyId();
  if (other && other !== id && !(old0 && alive(old0))) {
    if (!queue.includes(id)) { queue.push(id); saveQueue(); activity.add('download', 'info', `“${item.name}” added to the queue (position ${queue.length}): it starts when the current download finishes.`); }
    return;
  }
  unqueue(id);
  const job = jobs[id] = { status: 'running', bytes: sizeOf(partPath(item)), speed: 0, error: null, pid: null, timer: null };

  // Un curl di una sessione precedente sta ancora scrivendo questo file: lo si segue.
  const old = savedPid(item);
  if (old && alive(old)) { activity.add('download', 'info', `Reconnected to the running download of “${item.name}” (${gbTxt(job.bytes)} GB of ${gbTxt(item.size)}).`); return follow(item, job, old); }

  fs.mkdirSync(path.dirname(partPath(item)), { recursive: true });
  let free = null;
  try { const s = fs.statfsSync(path.parse(item.dest).root); free = s.bavail * s.bsize; } catch { /* volume non leggibile */ }
  const need = item.size - job.bytes;
  if (free != null && free < need + 20 * 2 ** 30) {
    delete jobs[id];
    throw new Error(`Not enough disk space: ${(need / 1e9).toFixed(0)} GB plus a 20 GB margin required, ${(free / 1e9).toFixed(0)} GB free.`);
  }
  if (job.bytes >= item.size) return verify(item, job);

  const url = `https://huggingface.co/${item.repo}/resolve/${item.revision || 'main'}/${item.file.split('/').map(encodeURIComponent).join('/')}`;
  const rate = +cfg.settings.downloadRateMB || 0;
  const args = ['-sSL', '--fail', '-C', '-', '--retry', '20', '--retry-delay', '10', '--retry-all-errors',
    ...(rate > 0 ? ['--limit-rate', `${rate}M`] : []), '--stderr', errPath(item), '-o', partPath(item), url];
  const proc = spawn('curl.exe', args, { windowsHide: true, detached: true, stdio: 'ignore' });
  proc.on('error', (e) => { job.status = 'error'; job.error = e.message; });
  if (!proc.pid) return;
  proc.unref();
  fs.writeFileSync(pidPath(item), String(proc.pid));
  lowPriority(proc.pid);
  activity.add('download', 'info', `Download of “${item.name}” ${job.bytes > 0 ? `resumed from ${gbTxt(job.bytes)} GB` : 'started'} (${gbTxt(item.size)} GB in total${rate > 0 ? `, limit ${rate} MB/s` : ''}).`);
  follow(item, job, proc.pid);
}

function verify(item, job) {
  rm(errPath(item));
  if (!item.sha256) return finish(item, job);
  job.status = 'verifying';
  const p = execFile('certutil', ['-hashfile', partPath(item), 'SHA256'], { windowsHide: true, maxBuffer: 1 << 20 }, (err, out) => {
    if (err) { job.status = 'error'; job.error = 'SHA-256 verification failed: ' + err.message; activity.add('download', 'bad', `“${item.name}”: integrity check could not be completed (${err.message}).`); return; }
    const hex = (out.split(/\r?\n/)[1] || '').replace(/\s/g, '').toLowerCase();
    if (hex !== item.sha256.toLowerCase()) { job.status = 'error'; job.error = `SHA-256 does not match the expected value (${hex.slice(0, 12)}…): the file is corrupted. Delete the .part file and download it again.`; activity.add('download', 'bad', `“${item.name}”: the downloaded file is corrupted (SHA-256 does not match the expected value).`); return; }
    finish(item, job);
  });
  lowPriority(p.pid);
}

function finish(item, job) {
  try { fs.renameSync(partPath(item), finalPath(item)); job.status = 'done'; activity.add('download', 'ok', `“${item.name}” downloaded${item.sha256 ? ' and verified' : ''}: ${finalPath(item)}`); }
  catch (e) { job.status = 'error'; job.error = e.message; activity.add('download', 'bad', `“${item.name}”: could not move the file into place (${e.message}).`); }
}

function stopPid(pid) { try { process.kill(pid); } catch { /* già uscito */ } }

function pause(id) {
  unqueue(id);
  const j = jobs[id];
  if (j && j.pid) { j.wantStop = true; stopPid(j.pid); }
}

// Cambio del limite di banda: i curl in corso ripartono da dove erano.
function applyRate() {
  for (const j of Object.values(jobs)) if (j.pid) { j.restart = true; stopPid(j.pid); }
}

// All'avvio dell'app: riprende a seguire (o rilancia) i download rimasti in corso.
function resume() {
  for (const item of cfg.loadCatalog()) {
    if (fs.existsSync(finalPath(item)) || savedPid(item) == null) continue;
    try { start(item.id); } catch (e) { jobs[item.id] = { status: 'error', error: e.message }; }
  }
  setInterval(pump, 3000).unref();
}

function hfFiles(repo) {
  return new Promise((resolve, reject) => {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return reject(new Error('Enter the repository as author/name.'));
    https.get(`https://huggingface.co/api/models/${repo}?blobs=true`, { timeout: 20000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`Hugging Face responded with ${res.statusCode} for ${repo}.`));
        try {
          const j = JSON.parse(body);
          resolve({ repo: j.id, revision: j.sha, files: (j.siblings || []).filter((s) => s.lfs).map((s) => ({ file: s.rfilename, size: s.lfs.size, sha256: s.lfs.sha256 })) });
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

function addToCatalog({ repo, revision, file, size, sha256, dest }) {
  const items = cfg.loadCatalog();
  const id = (repo + '/' + file).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (items.some((i) => i.id === id)) throw new Error('Already in the catalog.');
  if (!dest || !path.isAbsolute(dest)) throw new Error('The destination folder must be an absolute path.');
  items.push({ id, name: path.basename(file), repo, revision, file, size, sha256, dest });
  cfg.saveCatalog(items);
  return id;
}

module.exports = { view, speed, start, pause, applyRate, resume, hfFiles, addToCatalog };
