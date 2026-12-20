'use strict';
// Muse Glimmer 1.5 30B su Basalt: preset e voce di catalogo. Fonti e limiti in GLIMMER.md.
// Nessuna lettura o scrittura su disco: i file mancanti li segnala runner.presetView().
const path = require('path').win32;

const VERSION = '0.10.0';   // prima versione di Basalt con l'architettura museglimmer
const FILE = 'Muse-Glimmer-1.5-30B-NVFP4.basalt';
const CTX = 262144;
const ENGINE_DIR = `C:\\AI\\engines\\basalt-${VERSION}\\basalt-v${VERSION}-windows-x64`;
const MODEL_DIR = 'C:\\AI\\models\\muse-glimmer-1.5-basalt';

// Percorso dalla variabile d'ambiente, altrimenti quello predefinito; null se non è assoluto con unità o UNC.
function dir(value, fallback) {
  const s = String(value || '').trim() || fallback;
  return /^([A-Za-z]:[\\/]|\\\\[^\\])/.test(s) ? path.resolve(s) : null;
}
const engineDir = (env) => dir(env.PLANCIA_GLIMMER_ENGINE_DIR, ENGINE_DIR);
const modelDir = (env) => dir(env.PLANCIA_GLIMMER_MODEL_DIR, MODEL_DIR);

function preset(env = process.env) {
  const cwd = engineDir(env), models = modelDir(env);
  if (!cwd || !models) return null;
  const exe = path.join(cwd, 'bin', 'basalt.exe');
  const model = path.join(models, FILE);
  const common = ['--kv', 'int8', '--max-context', String(CTX), '--gpu', '0'];
  return {
    id: 'basalt-glimmer',
    name: 'Muse Glimmer 1.5',
    group: 'Muse Glimmer',
    engine: 'basalt',
    summary: '30B dense · NVFP4 · single GPU (GPU 0) · DFlash 2 drafter · vision',
    modelId: 'muse-glimmer-1.5',
    modelLabel: 'Muse Glimmer 1.5 (local)',
    ctx: CTX,
    maxTokens: 262144,
    efforts: ['low', 'medium', 'high', 'xhigh'],
    caps: { vision: true, responses: true, anthropic: true },
    port: 8891,
    healthPath: '/health',
    loadTimeoutSec: 1800,
    exe,
    cwd,
    args: ['serve', '--model', model, '--alias', 'muse-glimmer-1.5', ...common, '--vision', 'dynamic',
      '--max-running', '10', '--health-loading', '503', '--fit-max-tokens', '--host', '127.0.0.1', '--port', '{port}'],
    env: { CUDA_DEVICE_ORDER: 'PCI_BUS_ID' },
    // Il dialetto manca nelle versioni senza Glimmer: con una di quelle il preset risulta «non avviabile».
    requires: [model, path.join(cwd, 'serve', 'models', 'museglimmer.py')],
    plan: { exe, args: ['--model', model, '--serve', ...common, '--vision', '--gpu-plan'] },
    console: 'http://127.0.0.1:8891/',
  };
}

function catalog(env = process.env) {
  const dest = modelDir(env);
  if (!dest) return null;
  return {
    id: 'muse-glimmer-1.5-basalt',
    name: 'Muse Glimmer 1.5 30B · NVFP4 (Basalt)',
    repo: 'jesdga/Muse-Glimmer-1.5-Basalt',
    revision: 'cc9927ff66a17699b784c3840ca2537e61a841d3',
    file: FILE,
    size: 19307681408,
    sha256: '81e22de281e86879333edc91f5a0b1c9e0bbd98c58f9a6da013921260cab385e',
    dest,
    note: `Engine: Basalt ${VERSION} or later. Version 0.9.0 does not support it.`,
  };
}

module.exports = { preset, catalog };
