'use strict';
// Dati dell'app: tutto in data/*.json, leggibile e modificabile a mano.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = process.env.PLANCIA_DATA || path.join(ROOT, 'data');
const LOGS = path.join(DATA, 'logs');
fs.mkdirSync(LOGS, { recursive: true });

const DEFAULT_SETTINGS = {
  uiPort: 8894,            // interfaccia e API di controllo (solo 127.0.0.1)
  proxyPort: 8895,         // endpoint stabile per i client: http://127.0.0.1:8895/v1
  autoSwap: false,
  handoff: false,
  followClients: [],
  rewriteModel: true,      // il proxy riscrive "model" con l'id del modello attivo
  keepOnExit: false,       // il server sopravvive alla chiusura dell'app
  tailscale: false,        // il proxy ascolta anche sull'IP Tailscale (mai sulla LAN)
  downloadRateMB: 8,       // limite banda dei download, MB/s (0 = illimitato)
  downloadLowPriority: true,
  apiKeyEnv: 'PLANCIA_API_KEY',
  workdirs: [],            // cartelle di lavoro recenti per i client a terminale
};

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') console.error(`[config] ${file}: ${e.message}`); return fallback; }
}

function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

const files = {
  settings: path.join(DATA, 'settings.json'),
  presets: path.join(DATA, 'presets.json'),
  catalog: path.join(DATA, 'catalog.json'),
};

const settings = Object.assign({}, DEFAULT_SETTINGS, readJson(files.settings, {}));
if (process.env.PLANCIA_UI_PORT) settings.uiPort = +process.env.PLANCIA_UI_PORT;
if (process.env.PLANCIA_PROXY_PORT) settings.proxyPort = +process.env.PLANCIA_PROXY_PORT;

function saveSettings(patch) {
  if ('handoff' in patch && typeof patch.handoff!=='boolean') throw Error('Invalid summary setting.');
  if ('autoSwap' in patch && typeof patch.autoSwap!=='boolean') throw Error('Invalid automatic model switching setting.');
  if ('followClients' in patch && (!Array.isArray(patch.followClients)||patch.followClients.some(id=>!['pi','opencode','deepseek'].includes(id)))) throw Error('Invalid client.');
  const allowed = ['handoff','autoSwap','followClients','rewriteModel', 'keepOnExit', 'tailscale','downloadRateMB', 'downloadLowPriority', 'workdirs'];
  for (const k of allowed) if (k in patch) settings[k] = patch[k];
  const onDisk = readJson(files.settings, {});
  for (const k of allowed) onDisk[k] = settings[k];
  writeJson(files.settings, onDisk);
  return settings;
}

function loadPresets() { return readJson(files.presets, { presets: [] }).presets || []; }
// A pin restricts automatic starts only. Explicit starts still use loadPresets().
function autoEligible(p) {
  const pins = settings.autoPresets;
  return !pins || !Object.hasOwn(pins, p.modelId) || pins[p.modelId] === p.id;
}
function savePresets(presets) { writeJson(files.presets, { presets }); }
function loadCatalog() { return readJson(files.catalog, { items: [] }).items || []; }
function saveCatalog(items) { writeJson(files.catalog, { items }); }

module.exports = { ROOT, DATA, LOGS, files, settings, saveSettings, autoEligible, loadPresets, savePresets, loadCatalog, saveCatalog, readJson, writeJson };
