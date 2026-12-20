'use strict';
// Motori e modelli dalle Impostazioni: cosa è installato, cosa si può scaricare da
// Hugging Face, cosa si converte con gli strumenti veri di ogni motore, e gli
// aggiornamenti. Regole:
// - dalla pagina arrivano solo identificativi (motore, repository, gruppo, modello,
//   ricetta): percorsi, programmi e argomenti li decide questo file;
// - ogni scrittura va in una cartella nuova: niente viene sostituito;
// - nulla parte da solo: download, conversioni e aggiornamenti chiedono { confirm: true };
// - C:\AI\infernix\bin si legge soltanto.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const cfg = require('./config');
const activity = require('./activity');
const tools = require('./engine-tools');

const GB = 1e9;
const MARGIN = 20 * 2 ** 30;   // stesso margine di server/downloads.js
const SYS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const exists = (f) => fs.existsSync(f);
const dirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name); } catch { return []; } };
const sizeOf = (f) => { try { return fs.statSync(f).size; } catch { return null; } };
const fail = (message, status) => { throw Object.assign(new Error(message), status ? { status } : {}); };
const vnum = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = vnum(a), y = vnum(b); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

// ---------------------------------------------------------------- motori
const ENGINES = {
  strata: {
    name: 'Strata', repo: 'Niko1221/Strata', presetEngine: 'strata', search: 'gguf',
    formats: 'GGUF di Qwen3.8 Flash Next, con un pack preparato da iq_pack.py',
    sources: ['ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF', 'unsloth/Qwen3.8-Flash-Next-GGUF'],
    limits: [
      'Il pack non basta per partire: servono anche configurazione JSON e drafter MTP, che prepara il setup di Strata.',
      'DeepSeek V4.1 e Qwen3.6 35B-A3B si installano dal setup di Strata 0.2. Qwen4 35B-A3B non è fra i suoi modelli.',
      'L’aggiornamento scarica i sorgenti in una cartella nuova. Il motore compilato lo sceglie poi SETUP.bat in quella cartella.',
    ],
  },
  basalt: {
    name: 'Basalt', repo: 'jesdga95/basalt', presetEngine: 'basalt', search: 'basalt',
    formats: 'Un file .basalt già pronto, oppure un checkpoint Qwen4 35B-A3B da convertire',
    sources: ['jesdga/Muse-Glimmer-1.5-Basalt', 'jesdga/Qwen4-35B-A3B-Basalt', 'jesdga/Mistral-5-Nano-Basalt', 'jesdga/Qwen3.8-Flash-Next-Basalt', 'jesdga/Qwen3.8-27B-Basalt', 'jesdga/Qwen3.6-35B-A3B-Basalt', 'RadixArk/Qwen4-35B-A3B-NVFP4', 'Qwen/Qwen4-35B-A3B'],
    limits: [
      'La conversione usa la CPU, senza statistiche di calibrazione: il pack pubblicato dall’autore è più fedele.',
      'La conversione di Qwen3.6 35B-A3B richiede PyTorch con CUDA e qui non è offerta: usa il pack già pronto.',
    ],
  },
  lightning: {
    name: 'Lightning Infer', repo: 'Ruler-Dev/Lightning-Infer', presetEngine: 'infernix', search: 'infernix',
    formats: 'Artifact .infernix, oppure checkpoint e GGUF coperti dalle ricette ufficiali',
    sources: ['wallawalla47/Qwen3.8-Flash-Next-NVIDIA-NVFP4-Dense8-Infernix', 'nvidia/Qwen3.8-Flash-Next-NVFP4', 'Qwen/Qwen3.6-35B-A3B', 'Qwen/Qwen3.8-27B', 'Qwen/Qwen3.6-27B', 'antirez/mistral-5-flash-gguf'],
    limits: [
      'La versione installata non ha l’architettura qwen4_moe: gli artifact di Qwen4 35B-A3B non partono.',
      'Per Mistral 5 Flash compila il server dedicato di Plancia e seleziona il preset Flash.',
      'Il motore è compilato da rami locali: qui si controlla se GitHub ha novità, senza aggiornare. La cartella infernix\\bin non viene toccata.',
    ],
  },
  qwengine: {
    name: 'Qwengine', repo: 'satellitedown/qwengine', presetEngine: 'qwengine', search: null,
    formats: 'Solo Qwen4 35B-A3B in safetensors NVFP4, con drafter DFlash2',
    sources: ['satellitedown/Qwen4-35B-A3B-NVFP4-Abliterated', 'Integral-Inference/Qwen4-35B-A3B-NVFP4'],
    limits: [
      'Legge direttamente il checkpoint NVFP4: non esiste una conversione.',
      'La copia installata è un ramo locale con drafter e visione sulla seconda scheda. Una versione nuova da GitHub non ha quelle opzioni.',
    ],
  },
};

// -------------------------------------------------------------- ricette
// Ogni ricetta è un comando documentato del motore. accept riceve un modello locale già ispezionato.
const QWEN4 = /^Qwen4Moe/, RADIX = 'RadixArk/Qwen4-35B-A3B-NVFP4';   // l'unico checkpoint NVFP4 citato dal convertitore di Basalt
// Quantizzazioni documentate da Strata 0.1.41 (docs/MODELS.md e docs/UNSLOTH_Q4.md): le altre hanno esperti che il motore può non leggere.
const STRATA_QUANT = (n) => (/UD-/.test(n) ? /UD-(Q4_K_XL|IQ4_XS)$/ : /-(Q2_0|IQ2_XS|IQ3_XXS|IQ3_S)$/).test(n);
const RECIPES = {
  'strata-pack': {
    engine: 'strata', name: 'Pack Strata', note: 'Tensori identici al GGUF. Si ferma se trova un formato che il motore non legge.', factor: 0.4,
    accept: (m) => m.kind === 'gguf' && m.arch === 'qwen4exp' && m.experts === 512,
    tool: (t) => t.strataPack,
    command: (t, m, out) => ({ exe: t.strataPack.python, args: ['-B', t.strataPack.script, '--gguf', m.file, '--out', out], cwd: t.strataPack.root }),
  },
  'strata-pack-compat': {
    engine: 'strata', name: 'Pack Strata · compatibilità BF16', note: 'Per i GGUF comuni, come quelli di Unsloth: arrotonda a BF16 le proiezioni piccole.', factor: 0.4,
    accept: (m) => RECIPES['strata-pack'].accept(m),
    tool: (t) => t.strataPack,
    command: (t, m, out) => { const c = RECIPES['strata-pack'].command(t, m, out); return { ...c, args: [...c.args, '--compat-bf16'] }; },
  },
  'basalt-qwen4-nvfp4': {
    engine: 'basalt', name: 'Qwen4 35B-A3B · NVFP4', note: 'Esperti a 4 bit e tabella n-gram IQ4_NL. Un checkpoint già NVFP4 conserva i suoi codici.', factor: 1, vision: true, ext: '.basalt',
    accept: (m) => m.kind === 'checkpoint' && QWEN4.test(m.arch) && (!m.quantized || m.repo === RADIX),
    tool: (t) => t.basaltConvert,
    command: (t, m, out) => ({ exe: t.basaltConvert.python, args: ['-B', t.basaltConvert.script, '--checkpoint', m.dir, '--ple-q', 'iq4_nl', '--workers', '8', '--out', out], cwd: t.basaltConvert.root }),
  },
  'basalt-qwen4-mxfp8': {
    engine: 'basalt', name: 'Qwen4 35B-A3B · MXFP8', note: 'Circa 62 GB, più fedele e più lento. Parte dal checkpoint BF16 originale.', factor: 0.7, vision: true, ext: '.basalt',
    accept: (m) => m.kind === 'checkpoint' && QWEN4.test(m.arch) && !m.quantized,
    tool: (t) => t.basaltConvert,
    command: (t, m, out) => ({ exe: t.basaltConvert.python, args: ['-B', t.basaltConvert.script, '--checkpoint', m.dir, '--experts-mxfp8', '0-39', '--dense-q8-0', '--ple-q', 'q8_0', '--head-i8', '--workers', '8', '--out', out], cwd: t.basaltConvert.root }),
  },
  'li-mistral5': {
    engine: 'lightning', name: 'Mistral 5 Flash · indice Infernix', note: 'Scrive circa 5 MB accanto al GGUF, che resta necessario. Richiede il server dedicato di Plancia.', factor: 0, beside: true, ext: '.infernix',
    accept: (m) => m.kind === 'gguf' && m.arch === 'mistral5',
    tool: (t) => t.liMistral,
    command: (t, m, out) => ({ exe: t.liMistral.python, args: ['-B', '-m', 'tools.convert.mistral5_gguf', '--gguf', m.file, '--output', out], cwd: t.liMistral.root }),
  },
};
function lightning(id, name, repo, recipe, template, note, extra = []) {
  RECIPES[id] = {
    engine: 'lightning', name, note, factor: 1, ext: '.infernix', recipe,
    accept: (m) => m.kind === 'checkpoint' && m.repo === repo,
    repo,
    tool: (t) => t.liConvert,
    command: (t, m, out) => ({
      exe: t.liConvert.python, cwd: t.liConvert.root,
      args: ['-B', '-m', 'tools.convert', '--model', m.dir, '--recipe', recipe, '--components', 'text,vision,mtp',
        ...(template ? ['--resource', `chat_template.jinja=tools/chat_templates/${template}`] : []),
        '--proposal', '--device', 'cpu', '--name', path.basename(out, '.infernix'), '--out', out, ...extra],
    }),
  };
}
lightning('li-flash-dense8', 'Flash Next · Dense8', 'nvidia/Qwen3.8-Flash-Next-NVFP4', 'qwen3_8_flash_next_nvfp4_dense8', null, 'La variante più veloce in generazione. Scrive anche il volume n-gram da 52 GB.');
lightning('li-flash-nvfp4', 'Flash Next · NVFP4 esatto', 'nvidia/Qwen3.8-Flash-Next-NVFP4', 'qwen3_8_flash_next_nvfp4', null, 'Pesi identici a quelli di NVIDIA. Scrive anche il volume n-gram da 52 GB.');
lightning('li-qwen36-35b', 'Qwen3.6 35B-A3B', 'Qwen/Qwen3.6-35B-A3B', 'qwen3_6_35b_a3b', 'qwen3_6.jinja', 'Esperti Q4 e Q5/Q6, proiezioni Q8.');
lightning('li-qwen38-27b', 'Qwen3.8 27B', 'Qwen/Qwen3.8-27B', 'qwen3_8_27b', 'qwen3_8.jinja', 'Proiezioni Q4/Q5, vocabolario Q8.');
lightning('li-qwen36-27b', 'Qwen3.6 27B', 'Qwen/Qwen3.6-27B', 'qwen3_6_27b', 'qwen3_6.jinja', 'Proiezioni Q4/Q5, vocabolario Q6.');

function create(opts = {}) {
  const AI = path.resolve(opts.ai || process.env.PLANCIA_AI_ROOT || path.resolve(cfg.ROOT, '..'));
  const HOME = opts.home || os.homedir();
  const MODELS = path.join(AI, 'models'), INSTALL = path.join(AI, 'engines'), OUTPUT = path.join(MODELS, 'convertiti');
  const LOCKED = path.join(AI, 'infernix', 'bin');
  const fetcher = opts.fetcher || tools.get;
  const downloads = opts.downloads || require('./downloads');
  const presets = opts.presets || require('./presets');
  const runner = opts.runner || require('./runner');
  const benchBusy = opts.benchBusy || (() => require('./benchmark').busy());
  const freeBytes = opts.freeBytes || (() => { try { const s = fs.statfsSync(path.parse(AI).root); return s.bavail * s.bsize; } catch { return null; } });
  const jobs = tools.createJobs({ spawner: opts.spawner, onEnd: (j) => activity.add('app', j.status === 'done' ? 'ok' : j.status === 'cancelled' ? 'warn' : 'bad', `${j.title}: ${j.status === 'done' ? 'completato' : j.error}`) });
  let pending = false;

  const busy = () => pending || jobs.busy();
  const confirmed = (b) => { if (b.confirm !== true) fail('Serve la conferma esplicita.'); };
  const engineOf = (id) => (typeof id === 'string' && Object.hasOwn(ENGINES, id) ? ENGINES[id] : fail('Motore sconosciuto.'));
  function quiet() {
    if (benchBusy()) fail('C’è un benchmark in corso: aspetta che finisca.', 409);
    if (!['stopped', 'failed'].includes(runner.state.status)) fail('C’è un modello acceso: fermalo prima, questa operazione usa molta CPU, RAM e disco.', 409);
  }
  // Una cartella o un file che sta per nascere: dentro l'area dei motori, mai in infernix, mai già esistente.
  function fresh(target) {
    if (!tools.inside(AI, target) || tools.inside(path.join(AI, 'infernix'), target) || path.resolve(target) === LOCKED) fail('Destinazione non ammessa.');
    if (exists(target)) fail(`Esiste già, non viene sovrascritto: ${target}`);
    return target;
  }
  function space(bytes) {
    const free = freeBytes();
    if (free != null && free < bytes + MARGIN) fail(`Spazio insufficiente: servono ${Math.ceil(bytes / GB)} GB più 20 GB di margine, liberi ${Math.floor(free / GB)} GB.`);
  }
  // Operazioni che prima interrogano la rete: il posto si prenota subito, così due clic non si accavallano.
  async function exclusive(fn) {
    if (busy()) fail('C’è già un’operazione in corso sui motori: aspetta o interrompila.', 409);
    pending = true;
    try { return await fn(); } finally { pending = false; }
  }

  // ------------------------------------------------------------ installati
  const git = (dir, ...args) => new Promise((resolve) => {
    const exe = tools.which('git.exe');
    if (!exe) return resolve(null);
    (opts.execFile || execFile)(exe, ['-C', dir, ...args], { windowsHide: true, timeout: 10000 }, (e, out) => resolve(e ? null : String(out).trim()));
  });
  let seen = { at: 0, value: null };
  async function installed(force) {
    if (!force && seen.value && Date.now() - seen.at < 60000) return seen.value;
    const out = { strata: [], basalt: [], lightning: [], qwengine: [] };
    for (const d of dirs(INSTALL)) {
      const m = d.match(/^basalt-(\d+\.\d+\.\d+)$/);
      if (m) {
        const root = path.join(INSTALL, d, `basalt-v${m[1]}-windows-x64`), exe = path.join(root, 'bin', 'basalt.exe');
        if (exists(exe)) out.basalt.push({ version: m[1], root, exe, ready: exists(path.join(root, '.venv', 'Scripts', 'python.exe')) });
      }
    }
    out.basalt.sort((a, b) => (newer(a.version, b.version) ? -1 : 1));
    for (const d of dirs(AI).filter((x) => /^strata(-[\w.]+)?$/.test(x))) {
      const base = path.join(AI, d), root = exists(path.join(base, 'src', 'setup.py')) ? path.join(base, 'src') : base;
      if (!exists(path.join(root, 'setup.py'))) continue;
      const build = cfg.readJson(path.join(base, 'bin', 'BUILD.json'), {});
      const head = exists(path.join(root, '.git')) ? await git(root, 'rev-parse', 'HEAD') : null;
      out.strata.push({ version: build.version || d.replace(/^strata-?/, '') || 'sorgenti', root, head, ready: exists(path.join(root, '.venv', 'Scripts', 'python.exe')) || cfg.loadPresets().some((p) => (p.args || []).some((a) => String(a).toLowerCase().startsWith(root.toLowerCase() + path.sep))) });
    }
    const li = path.join(AI, 'infernix', 'src'), liExe = path.join(LOCKED, 'infernix-serve.exe');
    if (exists(liExe)) { const head = await git(li, 'rev-parse', 'HEAD'); out.lightning.push({ version: head ? head.slice(0, 8) : 'compilazione locale', root: li, exe: liExe, head, ready: true }); }
    for (const root of [path.join(AI, 'qwengine'), ...dirs(INSTALL).filter((d) => /^qwengine-[0-9a-f]{8}$/.test(d)).map((d) => path.join(INSTALL, d))]) {
      const exe = path.join(root, 'build', 'apps', 'qwengine-serve.exe');
      if (!exists(path.join(root, 'runtime-manifest.json'))) continue;
      const head = await git(root, 'rev-parse', 'HEAD'), base = await git(root, 'merge-base', 'HEAD', 'origin/main');
      out.qwengine.push({ version: head ? head.slice(0, 8) : 'compilazione locale', root, exe, head, base: base || head, local: !!base && base !== head, ready: exists(exe) });
    }
    seen = { at: Date.now(), value: out };
    return out;
  }

  // Gli strumenti di conversione davvero presenti. null = manca qualcosa, e il perché va detto nella pagina.
  function toolset(inst) {
    const has = (o, ...files) => (files.every(exists) ? o : null);
    const strata = path.join(AI, 'strata-0.1.41', 'src'), py = path.join(strata, '.venv', 'Scripts', 'python.exe'), iq = path.join(strata, 'tools', 'iq_pack.py');
    const b = inst.basalt.find((x) => x.ready);
    const src = b && path.join(INSTALL, `basalt-src-${b.version}`), script = b && path.join(src, 'tools', 'convert', 'convert.py'), bpy = b && path.join(b.root, '.venv', 'Scripts', 'python.exe');
    const venv = path.join(AI, 'infernix', 'convert-venv', 'Scripts', 'python.exe');
    const li = path.join(AI, 'infernix', 'src'), m5 = path.join(AI, 'infernix', 'mistral5');
    return {
      strataPack: has({ root: strata, python: py, script: iq }, py, iq, path.join(strata, 'third_party', 'llama.cpp', 'gguf-py')),
      basaltConvert: b ? has({ root: src, python: bpy, script }, bpy, script) : null,
      basaltVersion: b ? b.version : null,
      liConvert: has({ root: li, python: venv }, venv, path.join(li, 'tools', 'convert', '__main__.py')),
      liMistral: has({ root: m5, python: venv }, venv, path.join(m5, 'tools', 'convert', 'mistral5_gguf.py')),
    };
  }

  // -------------------------------------------------------- modelli locali
  const ggufCache = new Map();
  function gguf(file) {
    const s = fs.statSync(file), key = `${file}|${s.size}|${s.mtimeMs}`;
    if (!ggufCache.has(key)) { let v; try { v = tools.readGguf(file); } catch { v = {}; } ggufCache.set(key, v); }
    return ggufCache.get(key);
  }
  function artifact(file) {
    const s = fs.statSync(file), key = `${file}|${s.size}|${s.mtimeMs}`;
    if (!ggufCache.has(key)) { let v = null; try { v = tools.readArtifact(file); } catch { /* resta sconosciuto */ } ggufCache.set(key, v); }
    return ggufCache.get(key);
  }
  function scan() {
    const out = [], catalog = cfg.loadCatalog(), active = jobs.view();
    const byPath = new Map(catalog.map((i) => [path.join(i.dest, i.file).toLowerCase(), i]));
    const add = (m) => {
      const files = m.files, items = files.map((f) => byPath.get(f.toLowerCase())).filter(Boolean);
      const marker = cfg.readJson(path.join(m.dir, 'plancia-conversion.json'), null);
      const first = items.find((i) => i.repo) || {};
      m.complete = m.complete !== false && !items.some((i) => sizeOf(path.join(i.dest, i.file)) !== i.size)
        && !catalog.some((i) => m.kind === 'checkpoint' && path.resolve(i.dest) === path.resolve(m.dir) && !exists(path.join(i.dest, i.file)))
        && !(tools.inside(OUTPUT, m.dir) && !marker) && !(active?.status === 'running' && active.output && path.resolve(active.output) === path.resolve(m.dir));
      out.push({ id: tools.createId(m.file || m.dir), name: m.name, kind: m.kind, engine: m.engine, dir: m.dir, file: m.file || null, arch: m.arch || null, experts: m.experts || null, quantized: !!m.quantized, ngram: m.ngram || null, dflash: m.dflash || null,
        size: files.reduce((a, f) => a + (sizeOf(f) || 0), 0), repo: first.repo || null, revision: first.revision || null, recipe: marker?.recipe || null, vision: !!marker?.vision, complete: m.complete });
    };
    const walk = (dir, depth) => {
      let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      const names = entries.filter((e) => e.isFile()).map((e) => e.name), full = (n) => path.join(dir, n);
      for (const n of names.filter((x) => /\.basalt$/i.test(x) && !/-(0[2-9]|[1-9]\d)\.basalt$/i.test(x))) {
        const part = n.match(/^(.*)-01\.basalt$/i);
        add({ kind: 'basalt', engine: 'basalt', name: n.replace(/(-01)?\.basalt$/i, ''), dir, file: full(n), files: part ? names.filter((x) => x.startsWith(part[1] + '-') && /-\d\d\.basalt$/i.test(x)).map(full) : [full(n)] });
      }
      for (const n of names.filter((x) => /\.gguf$/i.test(x) && !/mmproj|imatrix|dspark|engram/i.test(x))) {
        const s = n.match(/^(.*)-(\d{5})-of-(\d{5})\.gguf$/i);
        if (s && +s[2] !== 1) continue;
        const files = s ? Array.from({ length: +s[3] }, (_, i) => full(`${s[1]}-${String(i + 1).padStart(5, '0')}-of-${s[3]}.gguf`)) : [full(n)];
        const g = gguf(full(n));
        add({ kind: 'gguf', engine: g.arch === 'mistral5' ? 'lightning' : 'strata', name: s ? s[1] : n.replace(/\.gguf$/i, ''), dir, file: full(n), files, arch: g.arch, experts: g.experts, complete: files.every(exists) });
      }
      for (const n of names.filter((x) => /\.(infernix|ninfer)$/i.test(x) && !/-(?!00001)\d{5}-of-\d{5}\./.test(x) && !/dflash/i.test(x))) {
        const s = n.match(/^(.*)-00001-of-(\d{5})(\.\w+)$/);
        const files = s ? Array.from({ length: +s[2] }, (_, i) => full(`${s[1]}-${String(i + 1).padStart(5, '0')}-of-${s[2]}${s[3]}`)) : [full(n), ...names.filter((x) => x.startsWith(`${n}.part-`)).map(full)];
        const ngram = names.find((x) => /\.ngram$/i.test(x));
        add({ kind: 'infernix', engine: 'lightning', name: s ? s[1] : n.replace(/\.\w+$/, ''), dir, file: full(n), files, arch: artifact(full(n)), ngram: ngram ? full(ngram) : null, complete: files.every(exists) });
      }
      if (names.includes('config.json') && names.some((x) => /\.safetensors$/.test(x))) {
        const c = cfg.readJson(full('config.json'), {}), arch = c.architectures?.[0] || null;
        if (!/Draft/.test(arch || '')) {
          const index = names.includes('model.safetensors.index.json') ? cfg.readJson(full('model.safetensors.index.json'), {}) : null;
          const shards = index ? [...new Set(Object.values(index.weight_map || {}))].filter(tools.safeRelative) : names.filter((x) => /\.safetensors$/.test(x));
          const dflash = exists(full('dflash2/config.json')) && exists(full('dflash2/model.safetensors')) ? full('dflash2') : null;
          add({ kind: 'checkpoint', engine: QWEN4.test(arch) && c.quantization_config ? 'qwengine' : QWEN4.test(arch) ? 'basalt' : 'lightning', name: path.basename(dir), dir, files: shards.map(full), arch, quantized: !!c.quantization_config, dflash, complete: shards.every((x) => exists(full(x))) });
        }
      }
      if (depth > 0) for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && !/^(ref|dflash2|tokenizer)/.test(e.name)) walk(full(e.name), depth - 1);
    };
    walk(MODELS, 3);
    return out;
  }
  const usesModel = (p, m) => (p.args || []).some((a) => String(a).toLowerCase() === (m.file || m.dir).toLowerCase());
  const model = (id) => scan().find((m) => m.id === id) || fail('Modello locale sconosciuto.');

  function recipesFor(m, t) {
    if (!m.complete) return [];
    return Object.entries(RECIPES).filter(([, r]) => r.accept(m)).map(([id, r]) => ({ id, engine: r.engine, name: r.name, note: r.note, ready: !!r.tool(t),
      why: r.tool(t) ? null : r.engine === 'basalt' && t.basaltVersion ? 'Scarica prima il convertitore di Basalt.' : 'Strumento di conversione non trovato.' }));
  }
  function launchable(m, inst) {
    if (!m.complete) return false;
    if (m.kind === 'basalt') return inst.basalt.some((x) => x.ready);
    if (m.kind === 'infernix') return inst.lightning.length > 0 && (/^Qwen3_5/.test(m.arch) || (/^Qwen4Exp/.test(m.arch) && !!m.ngram));
    return m.kind === 'checkpoint' && QWEN4.test(m.arch) && m.quantized && exists(path.join(m.dir, 'tokenizer-compat')) && inst.qwengine.some((x) => x.ready);
  }

  // ------------------------------------------------------------ hugging face
  const prefer = (s) => s.replace(/(-\d{5}-of-\d{5}|-\d\d)?\.(gguf|basalt)$/i, '');
  function manifest(inst) {
    const q = inst.qwengine[0];
    const j = q && cfg.readJson(path.join(q.root, 'runtime-manifest.json'), null);
    if (!j) return null;
    const list = (spec, sub) => Object.entries(spec.files || {}).filter(([f]) => tools.safeRelative(f)).map(([file, p]) => ({ repo: spec.repo_id, revision: spec.revision, file, size: p.size, sha256: p.sha256, sub }));
    if (![j.model, j.dflash2].every((s) => s && tools.REPO.test(s.repo_id) && tools.SHA.test(s.revision))) return null;
    return { repo: j.model.repo_id, revision: j.model.revision, model: list(j.model, ''), dflash: list(j.dflash2, 'dflash2') };
  }
  const essential = (f) => !/^(\.|assets\/|images?\/|figures\/)/i.test(f) && /\.(safetensors|json|txt|jinja|model|py)$|^(LICENSE|NOTICE|README)/i.test(f) && !/cal_trace/.test(f);
  // I gruppi scaricabili di un repository, con l'esito verificato sui metadati e non sul nome scelto dall'utente.
  function groups(engine, info, inst) {
    const out = [], has = (re) => info.files.filter((f) => re.test(f.file));
    const add = (id, name, files, use, note) => { if (files.length) out.push({ id, name, use, note, size: files.reduce((a, f) => a + f.size, 0), count: files.length, files }); };
    const whole = (use, note) => { if (info.files.some((f) => f.file === 'config.json')) add('checkpoint', 'Checkpoint completo', info.files.filter((f) => essential(f.file)), use, note); };
    const split = (files) => { const g = new Map(); for (const f of files) { const k = prefer(f.file); if (!g.has(k)) g.set(k, []); g.get(k).push(f); } return g; };
    if (engine === 'basalt') {
      for (const [k, files] of split(has(/\.basalt$/i))) add(k, path.basename(k), files, 'ready', 'Pronto per Basalt');
      if (QWEN4.test(info.arch || '') && (!info.quantized || info.repo === RADIX)) whole('convert', 'Da convertire in .basalt');
    } else if (engine === 'strata') {
      // 176,9 miliardi di parametri contro i 56,4 di Qwen4 35B-A3B, che usa la stessa architettura GGUF.
      if (info.gguf?.arch === 'qwen4exp' && info.gguf.params > 1e11) for (const [k, files] of split(has(/\.gguf$/i).filter((f) => !/mmproj|imatrix|mtp|draft/i.test(f.file)))) if (STRATA_QUANT(k)) add(k, path.basename(k), files, 'convert', 'Da preparare con il pack Strata');
    } else if (engine === 'lightning') {
      if (info.tags.includes('qwen4_exp')) add('infernix', 'Artifact Infernix e volume n-gram', [...has(/^[^/]+\.(infernix|ngram)$/i), ...has(/^(LICENSE|NOTICE|README)[^/]*$/i)], 'ready', 'Pronto per Lightning Infer');
      if (out[0] && !has(/\.infernix$/i).length) out.length = 0;
      if (info.gguf?.arch === 'mistral5') for (const [k, files] of split(has(/\.gguf$/i))) add(k, path.basename(k), files, 'convert', 'Da indicizzare. Il convertitore rifiuta i tipi che non conosce');
      if (Object.values(RECIPES).some((r) => r.repo === info.repo)) whole('convert', 'Da convertire con la ricetta ufficiale');
    } else if (engine === 'qwengine') {
      const man = manifest(inst);
      if (man && info.repo === man.repo) add('qwen4', 'Qwen4 35B-A3B NVFP4 e DFlash2', [...man.model, ...man.dflash], 'ready', 'File e impronte SHA-256 fissati da Qwengine');
      else if (man && ENGINES.qwengine.sources.includes(info.repo) && QWEN4.test(info.arch || '') && info.quantized) add('qwen4', 'Qwen4 35B-A3B NVFP4 e DFlash2', [...info.files.filter((f) => essential(f.file)), ...man.dflash], 'ready', 'Pesi base indicati dal README di Qwengine');
    }
    return out;
  }
  async function repoInfo(b, inst) {
    const engine = engineOf(b.engine), man = b.engine === 'qwengine' ? manifest(inst) : null;
    const repo = String(b.repo || '').trim();
    const rev = man && man.repo === repo ? man.revision : b.revision;
    const info = await tools.hfRepo(repo, rev, fetcher);
    return { engine, info, list: groups(b.engine, info, inst) };
  }
  const folder = (info) => path.join(MODELS, `${slug(info.repo)}-${info.revision.slice(0, 8)}`);
  function already(files) {
    const main = files.filter((f) => f.size > 1e8);
    if (!main.length) return null;
    return scan().find((m) => m.complete && main.every((f) => sizeOf(path.join(m.dir, f.sub || '', path.basename(f.file))) === f.size)) || null;
  }

  // ---------------------------------------------------------- aggiornamenti
  const release = async () => {
    const r = await fetcher('https://api.github.com/repos/jesdga95/basalt/releases/latest');
    const m = /^v(\d+\.\d+\.\d+)$/.exec(r.tag_name || '');
    if (!m) fail('Versione di Basalt non riconosciuta.');
    return m[1];
  };
  const mainSha = async (repo, branch = 'main') => { const r = await fetcher(`https://api.github.com/repos/${repo}/commits/${branch}`); if (!tools.SHA.test(r.sha || '')) fail('Risposta di GitHub non riconosciuta.'); return r.sha; };
  async function check(id) {
    const e = engineOf(id), inst = (await installed(true))[id];
    if (id === 'basalt') {
      const v = await release(), cur = inst[0]?.version || null, partial = inst.some((x) => x.version === v && !x.ready);
      return { engine: id, current: cur, latest: v, target: v, available: partial || !cur || newer(v, cur), action: partial ? 'Completa l’ambiente Python' : 'Installa accanto a quella attuale', note: 'Archivio ufficiale per Windows, con firma e SHA-256 controllati.' };
    }
    const sha = await mainSha(e.repo, id === 'lightning' ? 'master' : 'main');
    if (id === 'lightning') return { engine: id, current: inst[0]?.version || null, latest: sha.slice(0, 8), target: null, available: false, changed: !inst.some((x) => x.head === sha), action: null, note: inst.some((x) => x.head === sha) ? 'I sorgenti locali coincidono con GitHub.' : 'GitHub ha sorgenti diversi: l’aggiornamento richiede una compilazione dai tuoi rami.' };
    if (id === 'strata') return { engine: id, current: inst.map((x) => x.version).join(', '), latest: sha.slice(0, 8), target: sha, available: !inst.some((x) => x.head === sha) && !exists(path.join(AI, `strata-${sha.slice(0, 8)}`)), action: 'Scarica i sorgenti in una cartella nuova', note: 'Poi esegui SETUP.bat nella cartella nuova: sceglie il motore compilato e il modello.' };
    const same = inst.some((x) => x.ready && (x.base === sha || x.head === sha));
    const blocked = same ? null : await windowsBlocker(sha);
    return { engine: id, current: inst[0]?.version || null, latest: sha.slice(0, 8), target: blocked ? null : sha, available: !same && !blocked, changed: !same, action: 'Scarica e compila in una cartella nuova', note: same ? 'Il ramo locale parte già dall’ultima versione.' : blocked || 'Scarica circa 1 GB di strumenti CUDA e compila con Visual Studio.' };
  }
  // La versione pubblicata includeva <dlfcn.h>, che su Windows non esiste: senza una protezione la compilazione fallisce di sicuro.
  async function windowsBlocker(sha) {
    const src = await fetcher(`https://raw.githubusercontent.com/satellitedown/qwengine/${sha}/src/text/image_processor.cpp`, 'text');
    const lines = src.split(/\r?\n/), at = lines.findIndex((l) => /^\s*#\s*include\s*<dlfcn\.h>/.test(l));
    if (at < 0) return null;
    let guarded = 0;
    for (const l of lines.slice(0, at)) { if (/^\s*#\s*if/.test(l)) guarded++; else if (/^\s*#\s*endif/.test(l)) guarded--; }
    return guarded > 0 ? null : 'La versione su GitHub non si compila su Windows: include dlfcn.h. Il tuo ramo locale ha già la correzione.';
  }

  const GIT_ENV = { GIT_TERMINAL_PROMPT: '0' };
  function staging() { fs.mkdirSync(INSTALL, { recursive: true }); return fs.mkdtempSync(path.join(INSTALL, '.plancia-')); }
  const clean = (d) => { if (tools.inside(INSTALL, d) && path.basename(d).startsWith('.plancia-')) fs.rmSync(d, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 }); };
  async function clone(ctx, repo, ref, target, sha) {
    const gitExe = tools.which('git.exe') || fail('Git non è installato.');
    const tmp = staging(), dir = path.join(tmp, 'src');
    try {
      ctx.step(`Scarico i sorgenti di ${repo}`);
      await ctx.run(gitExe, ['-c', 'core.autocrlf=false', 'clone', '--depth', '1', '--branch', ref, `https://github.com/${repo}.git`, dir], { cwd: tmp, env: GIT_ENV });
      if (sha) { const head = (await ctx.run(gitExe, ['-C', dir, 'rev-parse', 'HEAD'], { cwd: tmp, env: GIT_ENV })).trim(); if (head !== sha) fail('La versione è cambiata nel frattempo: ripeti il controllo.'); }
      ctx.check();
      fs.renameSync(dir, fresh(target));
    } finally { clean(tmp); }
  }

  async function installBasalt(ctx, v) {
    const parent = path.join(INSTALL, `basalt-${v}`), stem = `basalt-v${v}-windows-x64`, root = path.join(parent, stem);
    const uv = [path.join(HOME, '.local', 'bin', 'uv.exe'), tools.which('uv.exe')].find((f) => f && exists(f)) || fail('uv non è installato: serve per l’ambiente Python di Basalt.');
    if (!exists(path.join(root, 'bin', 'basalt.exe'))) {
      const tmp = staging(), base = `https://github.com/jesdga95/basalt/releases/download/v${v}/`;
      try {
        ctx.step('Controllo la firma del rilascio');
        const raw = await fetcher(base + 'release.json', 'buffer'), sig = await fetcher(base + 'release.json.minisig', 'text');
        if (!(opts.verify || tools.verifyMinisign)(raw, sig)) fail('La firma del rilascio non è valida: niente è stato installato.');
        const rel = JSON.parse(raw.toString('utf8')), asset = (rel.assets || []).find((a) => a.name === `${stem}.zip`);
        if (rel.schema !== 1 || rel.version !== v || !asset || !/^[0-9a-f]{64}$/.test(asset.sha256)) fail('Il manifesto del rilascio non contiene l’archivio per Windows.');
        space(asset.size * 5);
        const zip = path.join(tmp, 'basalt.zip'), dir = path.join(tmp, 'out');
        ctx.step(`Scarico Basalt ${v} (${Math.round(asset.size / 1e6)} MB)`);
        await ctx.run(path.join(SYS, 'curl.exe'), ['-sSL', '--fail', '--proto', '=https', '--proto-redir', '=https', '--retry', '5', '-o', zip, base + asset.name], { cwd: tmp });
        ctx.step('Verifico SHA-256 ed estraggo');
        if (sizeOf(zip) !== asset.size || await tools.sha256(zip) !== asset.sha256) fail('L’archivio scaricato non coincide con il manifesto firmato.');
        fs.mkdirSync(dir);
        await ctx.run(path.join(SYS, 'tar.exe'), ['-xf', zip, '-C', dir], { cwd: tmp });
        if (!exists(path.join(dir, stem, 'bin', 'basalt.exe'))) fail('Contenuto dell’archivio non riconosciuto.');
        ctx.check();
        fs.renameSync(dir, fresh(parent));
      } finally { clean(tmp); }
    }
    ctx.step('Preparo l’ambiente Python');
    await ctx.run(uv, ['sync', '--frozen'], { cwd: root });
    return { text: `Basalt ${v} è installato. Le configurazioni esistenti usano ancora la versione precedente.`, path: root };
  }
  async function installQwengine(ctx, sha) {
    const root = path.join(INSTALL, `qwengine-${sha.slice(0, 8)}`);
    if (!exists(root)) await clone(ctx, ENGINES.qwengine.repo, 'main', root, sha);
    ctx.step('Preparo gli strumenti CUDA');
    await ctx.run(path.join(SYS, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'windows', 'setup-toolchain.ps1')], { cwd: root });
    ctx.step('Compilo');
    await ctx.run(path.join(SYS, 'cmd.exe'), ['/d', '/c', 'scripts\\windows\\build.bat'], { cwd: root });
    if (!exists(path.join(root, 'build', 'apps', 'qwengine-serve.exe'))) fail('La compilazione non ha prodotto il server.');
    return { text: 'Qwengine è compilato in una cartella nuova. La versione in uso resta quella di prima.', path: root };
  }

  // ------------------------------------------------------------- rotte
  async function overview() {
    const inst = await installed(), t = toolset(inst), models = scan(), view = downloads.view(), catalog = cfg.loadCatalog(), list = cfg.loadPresets(), best = inst.basalt.find((x) => x.ready);
    const sets = new Map();
    for (const i of catalog.filter((x) => x.set)) {
      const d = view.find((x) => x.id === i.id); if (!d) continue;
      const s = sets.get(i.set) || { id: i.set, engine: i.engine, name: i.setName || i.repo, repo: i.setRepo || i.repo, size: 0, bytes: 0, speed: 0, files: 0, done: 0, states: new Set(), error: null };
      s.size += d.size; s.bytes += Math.min(d.bytes, d.size); s.speed += d.speed; s.files++; if (d.status === 'done') s.done++; s.states.add(d.status); s.error ||= d.error && `${path.basename(i.file)}: ${d.error}`;
      sets.set(i.set, s);
    }
    const status = (s) => ['running', 'verifying', 'error', 'queued', 'paused'].find((x) => s.states.has(x)) || (s.done === s.files ? 'done' : 'paused');
    return {
      busy: busy(), job: jobs.view(),
      engines: Object.entries(ENGINES).map(([id, e]) => ({ id, name: e.name, repo: e.repo, formats: e.formats, limits: e.limits, sources: e.sources, search: !!e.search,
        versions: inst[id].map((v) => ({ version: v.version, path: v.root, ready: v.ready, local: !!v.local })),
        converter: id === 'basalt' ? { ready: !!t.basaltConvert, version: t.basaltVersion } : null })),
      models: models.map((m) => ({ id: m.id, name: m.name, kind: m.kind, engine: m.engine, path: m.file || m.dir, size: m.size, repo: m.repo, revision: m.revision, complete: m.complete, arch: m.arch, recipes: recipesFor(m, t), launch: launchable(m, inst),
        preset: list.find((p) => usesModel(p, m))?.name || null,
        upgrade: m.kind === 'basalt' && best && list.some((p) => usesModel(p, m)) && !list.some((p) => usesModel(p, m) && path.resolve(p.exe) === path.resolve(best.exe)) ? best.version : null })),
      downloads: [...sets.values()].map((s) => { const r = { ...s, status: status(s) }; delete r.states; return r; }),
    };
  }

  async function search(b) {
    const e = engineOf(b.engine), q = String(b.q || '').trim();
    if (q.length < 2 || q.length > 100) fail('Scrivi almeno due lettere.');
    if (!e.search) fail('Qwengine legge solo i repository consigliati.');
    const r = await fetcher(`https://huggingface.co/api/models?search=${encodeURIComponent(q)}&filter=${e.search}&sort=downloads&limit=20`);
    return { results: (Array.isArray(r) ? r : []).filter((x) => tools.REPO.test(x.id || '')).map((x) => ({ repo: x.id, downloads: +x.downloads || 0, updated: x.lastModified || x.createdAt || null })) };
  }
  async function repository(b) {
    const { info, list } = await repoInfo(b, await installed());
    return { engine: b.engine, repo: info.repo, revision: info.revision, updated: info.updated, license: info.license, gated: info.gated,
      groups: list.map(({ files, ...g }) => ({ ...g, present: already(files)?.name || null })),
      note: info.gated ? 'Il repository richiede di accettare le condizioni su Hugging Face: Plancia non usa il tuo token, quindi non può scaricarlo.' : list.length ? null : `Nessun file che ${ENGINES[b.engine].name} sappia leggere o convertire con gli strumenti installati.` };
  }

  async function download(b) {
    confirmed(b);
    return exclusive(async () => {
      if (!tools.SHA.test(b.revision || '')) fail('Apri prima il repository e scegli i file.');
      const { info, list } = await repoInfo(b, await installed());
      if (info.revision !== b.revision) fail('La revisione è cambiata: riapri il repository.');
      if (info.gated) fail('Il repository richiede un accesso autorizzato.');
      const g = list.find((x) => x.id === b.group) || fail('Gruppo di file sconosciuto.');
      const found = already(g.files);
      if (found) fail(`Già presente: ${found.file || found.dir}`);
      const catalog = cfg.loadCatalog(), root = folder(info), set = `${b.engine}:${slug(info.repo)}:${slug(g.id)}:${info.revision.slice(0, 8)}`;
      if (!tools.inside(MODELS, root)) fail('Destinazione non ammessa.');
      const ids = [], added = [];
      let need = 0;
      // Prima i file piccoli: un errore di configurazione si vede subito e non dopo decine di GB.
      for (const f of [...g.files].sort((x, y) => x.size - y.size)) {
        const repo = f.repo || info.repo, revision = f.revision || info.revision, dest = f.sub ? path.join(root, f.sub) : root, target = path.join(dest, f.file);
        if (!tools.inside(root, target)) fail('Nome di file non ammesso.');
        let item = catalog.find((i) => i.repo === repo && i.revision === revision && i.file === f.file && path.resolve(i.dest) === path.resolve(dest));
        // Un file che c'è già ma non è quello atteso non si tocca.
        if (exists(target) && sizeOf(target) !== f.size) fail(`Esiste già un file diverso, non viene sovrascritto: ${target}`);
        if (!item) { item = { id: `${slug(`${repo}/${f.file}`)}-${revision.slice(0, 8)}${f.sub ? `-${slug(info.repo)}` : ''}`, name: `${path.basename(root)} · ${f.file}`, repo, revision, file: f.file, size: f.size, ...(f.sha256 ? { sha256: f.sha256 } : {}), dest, engine: b.engine, set, setName: g.name, setRepo: info.repo, note: `Motore: ${ENGINES[b.engine].name}.` };
          if (catalog.some((i) => i.id === item.id) || added.some((i) => i.id === item.id)) fail('Voce di catalogo già usata da un altro file.');
          added.push(item); }
        if (!exists(target)) { need += f.size - (sizeOf(target + '.part') || 0); ids.push(item.id); }
      }
      space(need);
      if (added.length) cfg.saveCatalog([...catalog, ...added]);
      for (const id of ids) downloads.start(id);
      return { ok: true, set, files: ids.length };
    });
  }
  function setItems(id) {
    const items = cfg.loadCatalog().filter((i) => i.set && i.set === id);
    return items.length ? items : fail('Download sconosciuto.');
  }
  function pause(b) {
    const items = setItems(b.set), view = downloads.view(), of = (i) => view.find((d) => d.id === i.id)?.status;
    // Prima si svuota la coda: se si fermasse prima quello in corso, partirebbe il successivo.
    for (const i of items.filter((x) => of(x) === 'queued')) downloads.pause(i.id);
    for (const i of items.filter((x) => of(x) === 'running')) downloads.pause(i.id);
    return { ok: true };
  }
  function resume(b) {
    confirmed(b);
    const view = downloads.view();
    for (const i of setItems(b.set)) if (!['done', 'running', 'queued', 'verifying'].includes(view.find((d) => d.id === i.id)?.status)) downloads.start(i.id);
    return { ok: true };
  }

  async function convert(b) {
    confirmed(b);
    return exclusive(async () => {
      quiet();
      const t = toolset(await installed()), m = model(b.model);
      const r = typeof b.recipe === 'string' && Object.hasOwn(RECIPES, b.recipe) ? RECIPES[b.recipe] : fail('Conversione sconosciuta.');
      if (!m.complete) fail('Il modello è incompleto.');
      if (!r.accept(m)) fail('Questa conversione non vale per il modello scelto.');
      if (!r.tool(t)) fail('Lo strumento di conversione non è installato.');
      space(m.size * r.factor);
      const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14), name = path.basename(m.file || m.dir).replace(/(-00001-of-\d{5})?\.gguf$/i, '').slice(0, 80);
      const dir = r.beside ? m.dir : path.join(OUTPUT, `${slug(name)}-${b.recipe}-${stamp}`);
      const out = fresh(r.ext ? path.join(dir, name + r.ext) : path.join(dir, 'pack'));
      const c = r.command(t, m, out);
      const id = jobs.start({ kind: 'convert', title: `Conversione di ${m.name} · ${r.name}`, engine: r.engine, output: r.beside ? null : dir }, async (ctx) => {
        if (!r.beside) { fs.mkdirSync(OUTPUT, { recursive: true }); fs.mkdirSync(dir); }
        try {
          ctx.step('Converto');
          // Le ricette usano la CPU: le schede restano nascoste anche a una libreria che provasse a usarle.
          await ctx.run(c.exe, c.args, { cwd: c.cwd, env: { CUDA_VISIBLE_DEVICES: '-1', PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1', PYTHONUNBUFFERED: '1' } });
          if (!exists(out)) fail('Il convertitore è finito senza scrivere il risultato.');
          if (!r.beside) cfg.writeJson(path.join(dir, 'plancia-conversion.json'), { recipe: b.recipe, engine: r.engine, vision: !!r.vision, source: m.file || m.dir, repo: m.repo, revision: m.revision, at: new Date().toISOString() });
          return { text: `Conversione completata: ${out}`, path: out };
        } catch (e) {
          // La cartella è nata con questo lavoro: un risultato a metà non serve a nessuno.
          if (!r.beside && tools.inside(OUTPUT, dir)) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 }); } catch { ctx.log(`Resti da eliminare a mano: ${dir}`); } }
          throw e;
        }
      });
      return { job: id };
    });
  }

  async function update(b) {
    confirmed(b); engineOf(b.engine);
    return exclusive(async () => {
      quiet();
      if (b.engine === 'lightning') fail('Lightning Infer si aggiorna solo compilando dai rami locali.');
      const c = await check(b.engine);
      if (!c.available || !c.target) fail(c.note || 'Nessun aggiornamento da installare.');
      if (b.target !== c.target) fail('La versione disponibile è cambiata: ripeti il controllo.');
      const name = ENGINES[b.engine].name;
      const work = { basalt: (ctx) => installBasalt(ctx, c.target), qwengine: (ctx) => installQwengine(ctx, c.target),
        strata: async (ctx) => { const root = path.join(AI, `strata-${c.target.slice(0, 8)}`); await clone(ctx, ENGINES.strata.repo, 'main', root, c.target); return { text: `Sorgenti di Strata scaricati. Esegui SETUP.bat in ${root} per completare.`, path: root }; } }[b.engine];
      return { job: jobs.start({ kind: 'update', title: `Aggiornamento di ${name} a ${c.latest}`, engine: b.engine }, async (ctx) => { try { return await work(ctx); } finally { seen.at = 0; } }) };
    });
  }
  async function converter(b) {
    confirmed(b);
    return exclusive(async () => {
      const t = toolset(await installed(true));
      if (!t.basaltVersion) fail('Installa prima Basalt.');
      if (t.basaltConvert) fail('Il convertitore è già presente.');
      const v = t.basaltVersion, target = fresh(path.join(INSTALL, `basalt-src-${v}`));
      return { job: jobs.start({ kind: 'tool', title: `Convertitore di Basalt ${v}`, engine: 'basalt' }, async (ctx) => { await clone(ctx, ENGINES.basalt.repo, `v${v}`, target); return { text: 'Convertitore pronto.', path: target }; }) };
    });
  }

  // Una revisione nuova interessa solo se cambia i file che hai.
  async function checkModel(b) {
    const m = model(b.model);
    if (!m.repo) fail('Non si conosce il repository di origine di questo modello.');
    const info = await tools.hfRepo(m.repo, null, fetcher), mine = cfg.loadCatalog().filter((i) => i.repo === m.repo && tools.inside(i.dest, m.file || path.join(m.dir, 'x')));
    const changed = info.revision === m.revision ? [] : mine.filter((i) => { const f = info.files.find((x) => x.file === i.file); return f && (f.size !== i.size || (i.sha256 && f.sha256 && f.sha256 !== i.sha256)); }).map((i) => i.file);
    return { repo: m.repo, revision: info.revision, changed, text: changed.length ? `Nuova versione: ${changed.length === 1 ? 'è cambiato un file' : `sono cambiati ${changed.length} file`}. Il download va in una cartella separata.` : 'I file che hai sono quelli attuali.' };
  }

  // Una configurazione nuova parte da una dello stesso motore: si copia con presets.js (backup compreso), poi si cambiano programma e modello.
  async function preset(b) {
    confirmed(b);
    if (busy()) fail('Attendi la fine dell’operazione in corso.', 409);
    if (benchBusy()) fail('C’è un benchmark in corso.', 409);
    const inst = await installed(), m = model(b.model);
    if (!launchable(m, inst)) fail('Per questo modello non c’è ancora un avvio supportato.');
    const engine = m.kind === 'basalt' ? 'basalt' : m.kind === 'infernix' ? 'infernix' : 'qwengine', list = cfg.loadPresets();
    const local = inst.qwengine.find((x) => x.ready);
    const base = list.find((p) => p.engine === engine && (engine !== 'infernix' || path.resolve(p.exe) === path.join(LOCKED, 'infernix-serve.exe')) && (engine !== 'qwengine' || path.resolve(p.exe) === path.resolve(local.exe)));
    if (!base) fail('Manca una configurazione di partenza per questo motore.');
    const originals = cfg.readJson(presets.DEFAULTS, {}).presets || [];
    // Stesso modello, Basalt più recente: si copia la configurazione collaudata e cambia solo il programma.
    const tuned = engine === 'basalt' && list.find((p) => p.engine === 'basalt' && usesModel(p, m));
    const fresher = inst.basalt.find((x) => x.ready);
    const mid = tuned ? `${slug(tuned.id)}-${slug(fresher.version)}`.slice(0, 60) : slug(m.name).slice(0, 48);
    let id = mid; for (let n = 2; list.some((p) => p.id === id) || originals.some((p) => p.id === id); n++) id = `${mid}-${n}`;
    if (tuned) {
      if (path.resolve(tuned.exe) === path.resolve(fresher.exe)) fail('Questo modello usa già la versione più recente di Basalt.');
      presets.duplicate(tuned.id, { newId: id, preset: { name: `${tuned.name} · Basalt ${fresher.version}` } });
      const all = cfg.loadPresets(), p = all.find((x) => x.id === id);
      Object.assign(p, { exe: fresher.exe, cwd: fresher.root }, p.plan ? { plan: { ...p.plan, exe: fresher.exe } } : {});
      cfg.savePresets(all);
      return { id, name: p.name };
    }
    const tail = ['--host', '127.0.0.1', '--port', '{port}'];
    let ctx = 131072, args, over = {};
    if (engine === 'basalt') {
      const v = inst.basalt.find((x) => x.ready), known = (cfg.readJson(path.join(v.root, 'docs', 'models', 'models.json'), {}).models || []).find((x) => m.repo && String(x.pack || '').toLowerCase().endsWith(`/${m.repo.toLowerCase()}`));
      const vision = m.vision || !!known?.input?.includes('image');
      ctx = Math.min(ctx, known?.maxContext || ctx);
      args = ['serve', '--model', m.file, '--alias', mid, '--gpu', '0', '--kv', 'int8', '--max-context', String(ctx), ...(vision ? ['--vision', 'dynamic'] : []), '--health-loading', '503', '--fit-max-tokens', ...tail];
      over = { exe: v.exe, cwd: v.root, requires: [m.file], caps: { vision, responses: true, anthropic: true }, plan: { exe: v.exe, args: ['--model', m.file, '--serve', '--kv', 'int8', '--max-context', String(ctx), '--gpu', '0', ...(vision ? ['--vision'] : []), '--gpu-plan'] } };
    } else if (engine === 'qwengine') {
      args = base.args.slice(); ctx = base.ctx;
      const set = (flag, value) => { const i = args.indexOf(flag); if (value == null) { if (i >= 0) args.splice(i, 2); } else if (i >= 0) args[i + 1] = value; else args.unshift(flag, value); };
      set('--model-dir', m.dir); set('--dflash-dir', m.dflash); if (!m.dflash) set('--drafter-device', null); set('--model-id', mid);
      over = { requires: [m.dir, ...(m.dflash ? [m.dflash] : [])] };
    } else if (m.ngram) {
      args = base.args.slice(); ctx = base.ctx;
      const i = args.indexOf('--ngram-volume'), k = args.indexOf('--model-id');
      if (i < 0 || k < 0) fail('La configurazione di partenza non ha gli argomenti attesi.');
      const old = [args[0], args[i + 1]]; args[0] = m.file; args[i + 1] = m.ngram; args[k + 1] = mid;
      over = { requires: [m.file, m.ngram, ...(base.requires || []).filter((f) => !old.includes(f) && /dflash/i.test(f))] };
    } else {
      ctx = 65536;
      args = [m.file, '--max-context', String(ctx), '--kv-dtype', 'int8', '--model-id', mid, ...tail];
      over = { requires: [m.file], caps: { vision: false, responses: false, anthropic: true } };
    }
    presets.duplicate(base.id, { newId: id, preset: { name: `${m.name} (nuovo)`, summary: `Creata da Plancia per ${ENGINES[m.engine].name}. Contesto e schede da verificare prima dell’uso.`, ctx, args, ...(engine === 'basalt' ? { efforts: [] } : {}) } });
    const after = cfg.loadPresets(), p = after.find((x) => x.id === id);
    Object.assign(p, over, { group: 'Aggiunti', modelId: mid, modelLabel: `${m.name} (locale)` });
    delete p.disabled; if (engine !== 'basalt') delete p.plan;
    cfg.savePresets(after);
    return { id, name: p.name };
  }

  return {
    busy, jobs, scan, installed, shutdown: jobs.killSync,
    routes: {
      'GET /api/engines': overview,
      'POST /api/engines/search': search,
      'POST /api/engines/repo': repository,
      'POST /api/engines/download': download,
      'POST /api/engines/download/pause': pause,
      'POST /api/engines/download/resume': resume,
      'POST /api/engines/check': (b) => check(b.engine),
      'POST /api/engines/update': update,
      'POST /api/engines/converter': converter,
      'POST /api/engines/convert': convert,
      'POST /api/engines/cancel': (b) => { jobs.cancel(b.job); return { ok: true }; },
      'POST /api/engines/model/check': checkModel,
      'POST /api/engines/preset': preset,
    },
  };
}

const main = create();
// Un lavoro a metà non sopravvive alla chiusura dell'app (i download sì: li segue server/downloads.js).
process.once('exit', main.shutdown);

module.exports = { routes: main.routes, busy: main.busy, shutdown: main.shutdown, create, ENGINES, RECIPES };
