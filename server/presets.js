'use strict';
// Modifica dei preset dall'interfaccia: validazione, sincronizzazione fra i campi
// e i flag del motore, backup datato prima di ogni scrittura, ripristino dei
// valori originali (data/presets.default.json, creato una volta sola).
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const runner = require('./runner');

const DEFAULTS = path.join(cfg.DATA, 'presets.default.json');
const BACKUP_RE = /^presets\.backup-\d{8}-\d{9}-\d{2}\.json$/;
const BACKUPS = 10;
// Solo questi campi si cambiano da qui: programma, modello e file richiesti restano quelli del preset.
const EDITABLE = ['name', 'group', 'summary', 'ctx', 'maxTokens', 'efforts', 'port', 'args', 'env', 'loadTimeoutSec'];
// Campi del preset che devono coincidere con un flag del motore, se il motore ce l'ha.
const LINKS = { ctx: ['--max-context', '--ctx', '-c'], maxTokens: ['--default-max-tokens', '--predict'] };
// Flag che Plancia governa da sé (porta e indirizzo): non diventano campi.
const MANAGED = ['--port', '--host'];

function fail(message, field) { const e = new Error(message); if (field) e.field = field; throw e; }
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------ argomenti
const isFlag = (s) => /^--?[A-Za-z]/.test(s);

// Coppie flag/valore lette dagli argomenti: un flag seguito da un altro flag (o dalla fine) è un interruttore.
function parseArgs(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (!isFlag(a)) continue;
    const hasValue = i + 1 < args.length && !isFlag(String(args[i + 1]));
    out.push({ flag: a, value: hasValue ? String(args[i + 1]) : null, at: i });
    if (hasValue) i++;
  }
  return out;
}

function flagValue(args, flags) {
  const found = parseArgs(args).filter((f) => f.value != null);
  for (const fl of flags) { const f = found.find((x) => x.flag === fl); if (f) return f; }
  return null;
}

// I flag che un motore conosce sono quelli già usati da almeno un suo preset (attuale o originale): niente di inventato.
function engineFlags(engine, exe) {
  const seen = new Map();
  for (const p of [...cfg.loadPresets(), ...loadDefaults()]) {
    if (p.engine !== engine) continue;
    if (engine === 'lightning-infer' && exe && p.exe !== exe) continue;
    for (const f of parseArgs(p.args || [])) {
      let e = seen.get(f.flag);
      if (!e) {
        const link = Object.keys(LINKS).find((k) => LINKS[k].includes(f.flag)) || null;
        seen.set(f.flag, e = { flag: f.flag, kind: 'switch', values: [], link, managed: MANAGED.includes(f.flag) });
      }
      if (f.value != null) { e.kind = 'value'; if (!e.values.includes(f.value)) e.values.push(f.value); }
    }
  }
  // The bundled Flash server implements the switch even on a fresh install.
  if (engine === 'lightning-infer' && !seen.has('--mtp')) {
    seen.set('--mtp', {flag:'--mtp', kind:'switch', values:[], link:null, managed:false});
  }
  return [...seen.values()];
}

// ------------------------------------------------------- originali e backup
function ensureDefaults() {
  if (!fs.existsSync(DEFAULTS) && fs.existsSync(cfg.files.presets)) fs.copyFileSync(cfg.files.presets, DEFAULTS);
}

function loadDefaults() { return cfg.readJson(DEFAULTS, { presets: [] }).presets || []; }

function backup() {
  if (!fs.existsSync(cfg.files.presets)) return;
  const d = new Date(), z = (n, l = 2) => String(n).padStart(l, '0');
  const stamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}${z(d.getMilliseconds(), 3)}`;
  let n = 0, file;
  do { file = path.join(cfg.DATA, `presets.backup-${stamp}-${z(n++)}.json`); } while (fs.existsSync(file));
  fs.copyFileSync(cfg.files.presets, file);
  const old = fs.readdirSync(cfg.DATA).filter((f) => BACKUP_RE.test(f)).sort();
  for (const f of old.slice(0, Math.max(0, old.length - BACKUPS))) fs.rmSync(path.join(cfg.DATA, f), { force: true });
}

// Scrittura atomica (file temporaneo + rename, in config.js) preceduta dal backup.
function write(list) {
  ensureDefaults();
  backup();
  cfg.savePresets(list);
}

// ---------------------------------------------------------------- validazione
function int(v, min, max, what, field) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) fail(`${what}: must be an integer between ${min} and ${max}.`, field);
  return v;
}

function text(v, min, max, what, field) {
  if (typeof v !== 'string') fail(`${what}: must be text.`, field);
  const s = v.trim();
  if (s.length < min) fail(`${what}: cannot be empty.`, field);
  if (s.length > max || /[\r\n\0]/.test(s)) fail(`${what}: must be at most ${max} characters on a single line.`, field);
  return s;
}

function reservedPorts() { return [...new Set([8894, 8895, cfg.settings.uiPort, cfg.settings.proxyPort])]; }

function validate(patch) {
  if (!isObj(patch)) fail('The "preset" object with the fields to change is missing.');
  const out = {};
  for (const k of Object.keys(patch)) if (!EDITABLE.includes(k)) fail(`The “${k}” field cannot be edited here (editable fields: ${EDITABLE.join(', ')}).`, k);
  if ('name' in patch) out.name = text(patch.name, 1, 120, 'Name', 'name');
  if ('group' in patch) out.group = text(patch.group, 1, 60, 'Group', 'group');
  if ('summary' in patch) out.summary = text(patch.summary, 0, 600, 'Description', 'summary');
  if ('ctx' in patch) out.ctx = int(patch.ctx, 1, 16777216, 'Context', 'ctx');
  if ('maxTokens' in patch) out.maxTokens = int(patch.maxTokens, 1, 16777216, 'Maximum response', 'maxTokens');
  if ('loadTimeoutSec' in patch) out.loadTimeoutSec = int(patch.loadTimeoutSec, 10, 86400, 'Maximum loading time (seconds)', 'loadTimeoutSec');
  if ('port' in patch) {
    out.port = int(patch.port, 1024, 65535, 'Port', 'port');
    if (reservedPorts().includes(out.port)) fail(`Port ${out.port} is reserved for Plancia (interface and proxy). Choose another one.`, 'port');
  }
  if ('efforts' in patch) {
    const e = patch.efforts;
    if (!Array.isArray(e) || e.length > 8 || e.some((x) => typeof x !== 'string' || !/^[a-z][a-z0-9-]{0,15}$/.test(x))) fail('Effort levels: must be a list of lowercase words (for example low, medium, high), 8 at most.', 'efforts');
    if (new Set(e).size !== e.length) fail('Effort levels: duplicates are not allowed.', 'efforts');
    out.efforts = e.slice();
  }
  if ('args' in patch) {
    const a = patch.args;
    if (!Array.isArray(a) || a.length > 400) fail('Arguments: must be a list of strings (400 at most).', 'args');
    a.forEach((x, i) => {
      if (typeof x !== 'string') fail(`Arguments: argument ${i + 1} is not a string (numbers must be enclosed in quotes).`, 'args');
      if (!x.length || x.length > 4096 || /[\r\n\0]/.test(x)) fail(`Arguments: argument ${i + 1} is empty, too long, or contains a line break.`, 'args');
    });
    out.args = a.slice();
  }
  if ('env' in patch) {
    if (!isObj(patch.env) || Object.keys(patch.env).length > 64) fail('Environment variables: must be a NAME → value object.', 'env');
    for (const [k, v] of Object.entries(patch.env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) fail(`Environment variables: “${k}” is not a valid name (use letters, digits, and _).`, 'env');
      if (typeof v !== 'string' || v.length > 4096 || /[\r\n\0]/.test(v)) fail(`Environment variables: the value of ${k} must be single-line text.`, 'env');
    }
    out.env = Object.assign({}, patch.env);
  }
  return out;
}

// Applica le modifiche a un preset tenendo allineati campi e flag: chi dei due è
// cambiato detta il valore; se sono cambiati entrambi e non coincidono è un errore.
function merge(cur, patch) {
  const next = Object.assign({}, cur, patch);
  if (cur.engine === 'lightning-infer' && cur.modelId === 'li-nano' && patch.args && !patch.args.includes('--mtp')) {
    // The draft vocabulary has no meaning in serial mode and the server rejects it.
    next.args = patch.args.slice();
    for (const f of parseArgs(next.args).reverse()) {
      if (f.flag === '--draft-vocab') next.args.splice(f.at, f.value == null ? 1 : 2);
    }
  }
  if (patch.efforts && !patch.efforts.length) delete next.efforts;
  for (const [field, flags] of Object.entries(LINKS)) {
    const after = flagValue(next.args || [], flags);
    if (!after) continue;
    const before = flagValue(cur.args || [], flags);
    const n = /^\d+$/.test(after.value) ? +after.value : null;
    const fieldChanged = next[field] !== cur[field];
    const flagChanged = !before || before.flag !== after.flag || before.value !== after.value;
    if (fieldChanged && flagChanged && n !== next[field]) fail(`${field === 'ctx' ? 'Context' : 'Maximum response'}: the field is set to ${next[field]}, but ${after.flag} is set to ${after.value} in the arguments. They must match.`, field);
    if (fieldChanged) { next.args = next.args.slice(); next.args[after.at + 1] = String(next[field]); }
    else if (flagChanged) {
      if (!n || n > 16777216) fail(`Arguments: the value of ${after.flag} must be a positive integer.`, 'args');
      next[field] = n;
    }
  }
  // Il piano di memoria a secco (Basalt) ha una sua copia degli stessi flag: segue quelli cambiati.
  if (next.plan && Array.isArray(next.plan.args) && !same(next.args, cur.args)) {
    const was = parseArgs(cur.args || []), now = parseArgs(next.args || []);
    const planArgs = next.plan.args.slice();
    for (const f of parseArgs(planArgs)) {
      if (f.value == null) continue;
      const a = now.find((x) => x.flag === f.flag && x.value != null), b = was.find((x) => x.flag === f.flag);
      if (a && (!b || b.value !== a.value)) planArgs[f.at + 1] = a.value;
    }
    if (!same(planArgs, next.plan.args)) next.plan = Object.assign({}, next.plan, { args: planArgs });
  }
  return next;
}

// ------------------------------------------------------------------ operazioni
// Un preset acceso non si tocca: runner e client rileggono il file mentre il motore gira con i valori vecchi.
function running(id) { return runner.state.presetId === id && !['stopped', 'failed'].includes(runner.state.status); }
function notRunning(id, verb) {
  if (running(id)) fail(`This preset is currently in use: stop the model before ${verb} it${verb === 'editing' ? ', or use “Save as new preset”' : ''}.`);
}

function find(list, id) {
  const i = list.findIndex((p) => p.id === id);
  if (typeof id !== 'string' || i < 0) fail(`Unknown preset: ${id}`);
  return i;
}

// Cosa aggiunge lo stato della pagina a ogni preset: se è tuo (non di serie) e se è stato cambiato.
function annotator() {
  const defs = loadDefaults();
  return (p) => {
    const original = defs.find((d) => d.id === p.id);
    return Object.assign({}, p, { user: !original, modified: !!original && !same(Object.assign({}, p, { missing: undefined, files: undefined, user: undefined, modified: undefined }), original) });
  };
}

function get(id) {
  ensureDefaults();
  const list = cfg.loadPresets();
  const preset = list[find(list, id)];
  const original = loadDefaults().find((d) => d.id === id) || null;
  return {
    preset, original, user: !original, modified: !!original && !same(preset, original), running: running(id),
    flags: engineFlags(preset.engine, preset.exe), links: LINKS, editable: EDITABLE, reservedPorts: reservedPorts(),
  };
}

function save(id, patch) {
  ensureDefaults();
  const list = cfg.loadPresets();
  const i = find(list, id);
  notRunning(id, 'editing');
  list[i] = merge(list[i], validate(patch));
  write(list);
  return get(id);
}

function freeId(list, base) {
  const stem = `${base.replace(/-copia(-\d+)?$/, '')}-copia`.slice(0, 56);
  for (let n = 1; ; n++) { const id = n === 1 ? stem : `${stem}-${n}`; if (!list.some((p) => p.id === id)) return id; }
}

// «Salva come nuovo»: copia del preset (con le eventuali modifiche) sotto un altro id, subito dopo l'originale.
function duplicate(id, { newId, preset: patch } = {}) {
  ensureDefaults();
  const list = cfg.loadPresets();
  const i = find(list, id);
  const clean = validate(patch === undefined ? {} : patch);
  let nid = newId;
  if (nid === undefined || nid === null || nid === '') nid = freeId(list, id);
  else {
    if (typeof nid !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(nid)) fail('New preset ID: use only lowercase letters, digits, periods, hyphens, and _ (64 characters at most).', 'newId');
    if (list.some((p) => p.id === nid) || loadDefaults().some((p) => p.id === nid)) fail(`A preset with the ID “${nid}” already exists: choose another one.`, 'newId');
  }
  const copy = Object.assign(merge(list[i], clean), { id: nid });
  if (!('name' in clean) || list.some((p) => p.name === copy.name)) copy.name = `${copy.name} (copy)`;
  list.splice(i + 1, 0, copy);
  write(list);
  return get(nid);
}

function remove(id) {
  ensureDefaults();
  const list = cfg.loadPresets();
  const i = find(list, id);
  if (loadDefaults().some((d) => d.id === id)) fail('This is a built-in preset and cannot be deleted. You can return it to its original values with “Restore original”.');
  notRunning(id, 'deleting');
  list.splice(i, 1);
  write(list);
  return { ok: true };
}

function reset(id) {
  ensureDefaults();
  const original = loadDefaults().find((d) => d.id === id);
  const list = cfg.loadPresets();
  const i = list.findIndex((p) => p.id === id);
  if (!original) fail(i < 0 ? `Unknown preset: ${id}` : 'You created this preset, so it has no original values to restore.');
  notRunning(id, 'restoring');
  if (i < 0) list.push(original); else list[i] = original;
  write(list);
  return get(id);
}

module.exports = { DEFAULTS, EDITABLE, LINKS, parseArgs, engineFlags, ensureDefaults, annotator, get, save, duplicate, remove, reset };
