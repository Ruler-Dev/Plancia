'use strict';
// Client (harness): registra il provider "plancia" nella configurazione di
// ciascuno e li lancia già puntati sul modello attivo. Ogni file toccato viene
// prima copiato in <file>.bak-plancia-<data>; il resto del file non si tocca.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const cfg = require('./config');

const PROVIDER = 'plancia';
const HOME = process.env.PLANCIA_HOME || os.homedir();
const LOCAL = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const ROAMING = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const baseUrl = () => `http://127.0.0.1:${cfg.settings.proxyPort}/v1`;
const rootUrl = () => `http://127.0.0.1:${cfg.settings.proxyPort}`;

function which(name) {
  try { return execFileSync('where.exe', [name], { windowsHide: true, encoding: 'utf8' }).split(/\r?\n/)[0].trim() || null; }
  catch { return null; }
}
function firstExisting(list) { return list.find((p) => p && fs.existsSync(p)) || null; }

const DEFS = {
  opencode: {
    name: 'opencode', kind: 'terminale', needs: null,
    exe: () => firstExisting([path.join(LOCAL, 'Microsoft', 'WinGet', 'Packages', 'SST.opencode_Microsoft.Winget.Source_8wekyb3d8bbwe', 'opencode.exe')]) || which('opencode.exe'),
    config: () => path.join(HOME, '.config', 'opencode', 'opencode.json'),
  },
  pi: {
    name: 'pi', kind: 'terminale', needs: null,
    exe: () => firstExisting([path.join(ROAMING, 'npm', 'pi.cmd')]) || which('pi.cmd'),
    config: () => path.join(HOME, '.pi', 'agent', 'models.json'),
  },
  deepseek: {
    name: 'DeepSeek Harness', kind: 'app', needs: null,
    exe: () => firstExisting([path.join(LOCAL, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe')]),
    config: () => path.join(HOME, '.dsh', 'profiles', 'desktop', 'cordis.patch.yml'),
  },
  codex: {
    name: 'Codex', kind: 'terminale', needs: 'responses',
    exe: () => firstExisting([path.join(LOCAL, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe')]) || which('codex.exe'),
    config: () => path.join(HOME, '.codex', 'config.toml'),
  },
  claude: {
    name: 'Claude Code', kind: 'terminale', needs: 'anthropic',
    exe: () => firstExisting([path.join(HOME, '.local', 'bin', 'claude.exe')]) || which('claude.exe'),
    config: () => null,   // nessun file: bastano le variabili d'ambiente al lancio
  },
};

// Un modello per ogni id distinto dei preset; per quello attivo valgono i suoi numeri.
function modelList(active) {
  const byId = new Map();
  for (const p of cfg.loadPresets()) {
    if (!p.modelId || p.disabled || !cfg.autoEligible(p)) continue;
    const cur = byId.get(p.modelId);
    if (!cur || (p.ctx || 0) > cur.ctx) byId.set(p.modelId, { id: p.modelId, name: p.modelLabel || p.name, ctx: p.ctx || 131072, maxTokens: p.maxTokens || 262144, vision: !!(p.caps && p.caps.vision), efforts: p.efforts || null });
  }
  if (active && active.modelId) {
    byId.set(active.modelId, { id: active.modelId, name: active.modelLabel || active.name, ctx: active.ctx || 131072, maxTokens: active.maxTokens || 262144, vision: !!(active.caps && active.caps.vision), efforts: active.efforts || null });
  }
  return [...byId.values()];
}

function backupOnce(file) {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const bak = `${file}.bak-plancia-${day}`;
  if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
}

function writeIfChanged(file, text) {
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (old === text) return false;
  if (old !== null) backupOnce(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  return true;
}

function eol(text) { return text.includes('\r\n') ? '\r\n' : '\n'; }

// ------------------------------------------------------------------ opencode
function wireOpencode(models, selected, replace) {
  const file = DEFS.opencode.config();
  const d = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { $schema: 'https://opencode.ai/config.json' };
  if(replace){d.provider={};d.enabled_providers=[PROVIDER];}
  d.provider = d.provider || {};
  const entry = { npm: '@ai-sdk/openai-compatible', name: 'Plancia (local)', options: { baseURL: baseUrl(), apiKey: 'local', timeout: d.provider[PROVIDER]?.options?.timeout ?? 7200000 }, models: {} };
  for (const m of models) {
    // Senza queste capacità dichiarate opencode assume il minimo: niente allegati né reasoning.
    entry.models[m.id] = {
      name: m.name, attachment: m.vision, reasoning: true, tool_call: true, temperature: true,
      modalities: { input: m.vision ? ['text', 'image'] : ['text'], output: ['text'] },
      limit: { context: m.ctx, output: m.maxTokens },
    };
  }
  d.provider[PROVIDER] = entry;
  if (selected) d.model = d.small_model = PROVIDER + '/' + selected;
  return writeIfChanged(file, JSON.stringify(d, null, 2) + '\n');
}

// ------------------------------------------------------------------------ pi
function wirePi(models, selected, replace, curated) {
  const file = DEFS.pi.config();
  const d = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  d.providers = replace?{}:d.providers || {};
  d.providers[PROVIDER] = {
    baseUrl: baseUrl(), api: 'openai-completions', apiKey: 'local',
    compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
    // 'reasoning': true è obbligatorio o pi non mostra nulla del thinking.
    models: models.map((m) => ({ id: m.id, name: m.name, reasoning: true, contextWindow: m.ctx, maxTokens: m.maxTokens, input: m.vision ? ['text', 'image'] : ['text'] })),
  };
  let changed = writeIfChanged(file, JSON.stringify(d, null, 2) + '\n');
  const settings = path.join(path.dirname(file), 'settings.json');
  if (selected || fs.existsSync(settings)) {
    const s = fs.existsSync(settings) ? JSON.parse(fs.readFileSync(settings, 'utf8')) : {};
    if (selected) {s.defaultProvider = PROVIDER; s.defaultModel = selected;}
    if(replace)s.enabledModels=[];
    if (Array.isArray(s.enabledModels)) {
      if (curated) s.enabledModels = s.enabledModels.filter(key => typeof key !== 'string' || !key.startsWith(PROVIDER + '/'));
      for (const m of models) if (!s.enabledModels.includes(`${PROVIDER}/${m.id}`)) s.enabledModels.push(`${PROVIDER}/${m.id}`);
    }
    if (selected || Array.isArray(s.enabledModels)) changed = writeIfChanged(settings, JSON.stringify(s, null, 2) + '\n') || changed;
  }
  return changed;
}

// --------------------------------------------------------------------- codex
// Solo il provider va in config.toml; il profilo vive in plancia.config.toml
// (dalla 0.145 i profili non stanno più in [profiles.<nome>]).
function wireCodex(models, active) {
  const file = DEFS.codex.config();
  if (!fs.existsSync(file)) throw new Error('Codex config.toml not found.');
  let text = fs.readFileSync(file, 'utf8');
  const nl = eol(text);
  const block = [
    '# --- aggiunto da Plancia ---------------------------------------------',
    '# Active only with `codex --profile plancia`; the default provider is left unchanged.',
    `[model_providers.${PROVIDER}]`,
    'name = "Plancia (local)"',
    `base_url = "${baseUrl()}"`,
    'wire_api = "responses"',
    `env_key = "${cfg.settings.apiKeyEnv}"`,
    '# --- fine blocco Plancia ----------------------------------------------',
  ].join(nl);
  const re = /# --- aggiunto da Plancia[\s\S]*?# --- fine blocco Plancia -+/;
  text = re.test(text) ? text.replace(re, block) : text.replace(/\s*$/, '') + nl + nl + block + nl;
  let changed = writeIfChanged(file, text);

  const m = models.find((x) => x.id === (active && active.modelId)) || models[0];
  const prof = path.join(path.dirname(file), `${PROVIDER}.config.toml`);
  const keys = { model: `"${m.id}"`, model_provider: `"${PROVIDER}"`, model_context_window: String(m.ctx) };
  const old = fs.existsSync(prof) ? fs.readFileSync(prof, 'utf8') : '';
  const lines = old.split(/\r?\n/);
  // Codex scrive stato suo in questo file ([projects.*]): si toccano solo le chiavi in testa.
  let headEnd = lines.findIndex((l) => l.trimStart().startsWith('['));
  if (headEnd < 0) headEnd = lines.length;
  const head = lines.slice(0, headEnd).filter((l) => l.trim() !== '');
  for (const [k, v] of Object.entries(keys)) {
    const i = head.findIndex((l) => l.split('=')[0].trim() === k);
    if (i >= 0) head[i] = `${k} = ${v}`; else head.push(`${k} = ${v}`);
  }
  const tail = lines.slice(headEnd);
  const out = head.join('\n') + '\n' + (tail.length ? '\n' + tail.join('\n').replace(/\s*$/, '') + '\n' : '');
  changed = writeIfChanged(prof, out) || changed;
  return changed;
}

// ---------------------------------------------------------- DeepSeek Harness
// cordis.patch.yml si modifica come testo, per blocchi di rientro: così commenti
// e ordine del resto del file restano identici. Se la struttura non è quella
// attesa non si scrive nulla.
function wireDeepseek(models, active, setDefault) {
  const file = DEFS.deepseek.config();
  if (!fs.existsSync(file)) throw new Error('cordis.patch.yml not found: the DSH "desktop" profile is missing.');
  const original = fs.readFileSync(file, 'utf8');
  const nl = eol(original);
  const lines = original.split(/\r?\n/);
  const indent = (l) => l.length - l.trimStart().length;

  const iEntry = lines.findIndex((l) => /^- id: llm-pi-ai\s*$/.test(l));
  if (iEntry < 0) throw new Error('cordis.patch.yml has no "- id: llm-pi-ai" entry: the file was not modified.');
  let iEnd = lines.findIndex((l, i) => i > iEntry && /^- /.test(l));
  if (iEnd < 0) iEnd = lines.length;
  const iProv = lines.findIndex((l, i) => i > iEntry && i < iEnd && /^ {4}providers:\s*$/.test(l));
  if (iProv < 0) throw new Error('The llm-pi-ai entry in cordis.patch.yml has no "config.providers": the file was not modified.');

  // Toglie un eventuale blocco "plancia:" già presente.
  const iOld = lines.findIndex((l, i) => i > iProv && i < iEnd && new RegExp(`^ {6}${PROVIDER}:\\s*$`).test(l));
  if (iOld >= 0) {
    let j = iOld + 1;
    while (j < lines.length && (lines[j].trim() === '' || indent(lines[j]) > 6)) j++;
    lines.splice(iOld, j - iOld);
  }
  const block = [
    `      ${PROVIDER}:`,
    '        streamIdleTimeoutMs: 3600000',
    '        timeoutMs: 3600000',
    '        displayName: Plancia (local)',
    '        api: openai-completions',
    `        baseURL: ${baseUrl()}`,
    '        models:',
  ];
  for (const m of models) {
    block.push(`          - id: ${m.id}`, `            name: ${m.id}`, `            contextWindow: ${m.ctx}`, `            maxTokens: ${m.maxTokens}`, '            input:', '              - text');
    if (m.vision) block.push('              - image');
    if (m.efforts) { block.push('            reasoningEfforts:'); for (const e of m.efforts) block.push(`              ${e}: ${e}`); }
  }
  block.push(`        apiKeyEnv: ${cfg.settings.apiKeyEnv}`);
  lines.splice(iProv + 1, 0, ...block);

  if (setDefault && active && active.modelId) {
    const iDef = lines.findIndex((l) => /^- id: agent-default-model\s*$/.test(l));
    if(iDef < 0) throw new Error('The DeepSeek profile has no agent-default-model.');
    if (iDef >= 0) {
      let foundProvider=false,foundModel=false;
      let k = iDef + 1;
      while (k < lines.length && !/^- /.test(lines[k])) {
        if (/^ {4}provider:/.test(lines[k])) {foundProvider=true;lines[k] = `    provider: ${PROVIDER}`;}
        if (/^ {4}model:/.test(lines[k])) {foundModel=true;lines[k] = `    model: ${active.modelId}`;}
        k++;
      }
      if(!foundModel||!foundProvider) throw new Error('The DeepSeek profile is missing model fields.');
    }
  }
  return writeIfChanged(file, lines.join(nl));
}

function wire(id, active, opts = {}) {
  const catalog = (id === 'pi' || id === 'opencode') && cfg.settings.localClientModels;
  let models = modelList(active);
  if (catalog) {
    // Use the named preset's limits even when a shorter variant is running.
    const presets = cfg.loadPresets();
    models = Object.entries(catalog).map(([key, name]) => {
      const p = presets.find(x => x.id === key && !x.disabled && x.modelId && cfg.autoEligible(x));
      if (!p) throw new Error('Unavailable client preset: ' + key);
      return {id:p.modelId, name, ctx:p.ctx || 131072, maxTokens:p.maxTokens || 262144, vision:!!p.caps?.vision};
    });
    if (new Set(models.map(m => m.id)).size !== models.length) throw new Error('Duplicate client model ID.');
    if (!models.some(m => m.id === active?.modelId)) active = null;
  }
  if (!models.length) throw new Error('No preset has a model ID.');
  switch (id) {
    case 'opencode': return wireOpencode(models, opts.persist && active?.modelId,opts.replace);
    case 'pi': return wirePi(models, opts.persist && active?.modelId,opts.replace,!!catalog);
    case 'codex': return wireCodex(models, active);
    case 'deepseek': return wireDeepseek(models, active, !!opts.setDefault);
    case 'claude': return false;
    default: throw new Error(`Unknown client: ${id}`);
  }
}

function isWired(id) {
  const def = DEFS[id];
  const file = def.config();
  if (!file) return true;
  try {
    const text = fs.readFileSync(file, 'utf8');
    if (id === 'opencode') return !!(JSON.parse(text).provider || {})[PROVIDER];
    if (id === 'pi') return !!(JSON.parse(text).providers || {})[PROVIDER];
    if (id === 'codex') return text.includes(`[model_providers.${PROVIDER}]`);
    if (id === 'deepseek') return new RegExp(`^ {6}${PROVIDER}:\\s*$`, 'm').test(text);
  } catch { /* file assente o illeggibile */ }
  return false;
}

function list(active) {
  return Object.entries(DEFS).map(([id, def]) => {
    const exe = def.exe();
    let blocked = null;
    if (!exe) blocked = 'not installed';
    else if (active && def.needs && !(active.caps && active.caps[def.needs])) {
      blocked = def.needs === 'responses' ? 'the active model does not expose /v1/responses' : 'the active model does not expose the Anthropic API';
    }
    return { id, name: def.name, kind: def.kind, installed: !!exe, wired: isWired(id), blocked, config: def.config() };
  });
}

// Finestra di terminale nuova. cmd /k ""exe" argomenti": le virgolette esterne
// le toglie cmd, quelle attorno al percorso restano.
function openTerminal(exe, args, cwd, env) {
  const line = `/k ""${exe}" ${args}"`;
  const p = spawn('cmd.exe', [line], { cwd, env, detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
  p.unref();
}

function launch(id, active, opts = {}) {
  const def = DEFS[id];
  if (!def) throw new Error(`Unknown client: ${id}`);
  if (!active) throw new Error('No active model: start one first.');
  const exe = def.exe();
  if (!exe) throw new Error(`${def.name} is not installed.`);
  if (def.needs && !(active.caps && active.caps[def.needs])) throw new Error(`${def.name} does not work with this model.`);
  const changed = wire(id, active, opts);
  const cwd = opts.cwd && fs.existsSync(opts.cwd) ? opts.cwd : HOME;
  const env = Object.assign({}, process.env, { [cfg.settings.apiKeyEnv]: 'local' });
  const model = active.modelId;
  switch (id) {
    case 'opencode': openTerminal(exe, `--model ${PROVIDER}/${model}`, cwd, env); break;
    case 'pi': openTerminal(exe, `--provider ${PROVIDER} --model ${model}`, cwd, env); break;
    case 'codex': openTerminal(exe, `--profile ${PROVIDER}`, cwd, env); break;
    case 'claude':
      Object.assign(env, { ANTHROPIC_BASE_URL: rootUrl(), ANTHROPIC_AUTH_TOKEN: 'local', ANTHROPIC_MODEL: model, ANTHROPIC_SMALL_FAST_MODEL: model, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' });
      delete env.ANTHROPIC_API_KEY;
      openTerminal(exe, '', cwd, env);
      break;
    case 'deepseek': spawn(exe, [], { cwd: path.dirname(exe), env, detached: true, stdio: 'ignore' }).unref(); break;
  }
  return { changed };
}

module.exports = { HOME, DEFS, list, wire, launch, modelList, PROVIDER };
