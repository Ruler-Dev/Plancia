'use strict';
// Run with the packaged Electron executable in Node mode. The test only uses a fresh profile.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const root = path.join(__dirname, '../dist/win-unpacked/resources/app.asar');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-test-'));
Object.assign(process.env, {
  PLANCIA_DATA: profile,
  PLANCIA_UI_PORT: '18994',
  PLANCIA_PROXY_PORT: '18995',
  PLANCIA_AI_ROOT: path.join(profile, 'engines'),
  PLANCIA_HOME: profile,
});
const server = require(path.join(root, 'server/index.js'));
async function check() {
  for (const name of ['data', 'docs', 'test', 'scripts', 'native', '.git']) {
    assert(!fs.existsSync(path.join(root, name)), name + ' found in packaged app');
  }
  const { url } = await server.startServer();
  const home = await fetch(url);
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /<html lang="en">/);
  const token = html.match(/window.PLANCIA_TOKEN = '([^']+)'/)[1];
  for (const [file, expected] of [
    ['vendor/three.module.js', /WebGLRenderer/],
    ['vendor/three.core.js', /Object3D/],
    ['api/state', /presets/],
  ]) {
    const response = await fetch(url + file, { headers: { 'x-plancia-token': token } });
    assert.equal(response.status, 200, file);
    assert(expected.test(await response.text()), file);
  }
  const { presets } = JSON.parse(fs.readFileSync(path.join(profile, 'presets.json'), 'utf8'));
  for (const model of ['muse-glimmer-1.5', 'qwen4-35b-a3b', 'mistral-5-flash']) {
    assert(presets.some(p => p.modelId === model), model);
  }
  console.log('Packaged server, UI, Three.js and example profile OK');
}
check().then(() => {
  server.shutdown();
  process.exit(0);
}, error => {
  console.error(error.message);
  process.exit(1);
});
