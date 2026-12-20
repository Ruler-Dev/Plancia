'use strict';
// Percorso guidato della Libreria in Electron senza finestra: `npx electron test/skill-guide.js`.
// Il server è simulato: nessuna skill viene installata e nessun modello avviato.
// Con PLANCIA_SNAPSHOTS=<cartella> salva anche le immagini.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.join(__dirname, '..'), url = 'https://plancia.test', shots = process.env.PLANCIA_SNAPSHOTS;
app.disableHardwareAcceleration();
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-guide-')));
process.env.PLANCIA_DATA = app.getPath('userData');
const { expand, FLOW, skills } = require('../server/skill-pack');
const library = require('../server/library').get();
const wait = ms => new Promise(ok => setTimeout(ok, ms));

async function test() {
  const snapshot = {
    settings: require('../server/config').settings, runner: { status: 'stopped' }, downloads: [], events: [], presets: [], harnesses: [],
    files: {}, sys: { gpus: [], ram: { totalGB: 64, usedGB: 10 }, disks: [] },
    proxy: { requests: [], totals: { count: 0, active: 0, outputTokens: 0, streamTokens: 0 }, tailscale: {}, url: 'http://127.0.0.1:8895/v1' },
  };
  const calls = [];
  let refuse = false, served = library;
  const isolated = session.fromPartition('plancia-guide-test');
  isolated.protocol.handle('https', async req => {
    const u = new URL(req.url), p = u.pathname.slice(1);
    if (u.origin !== url) return new Response(null, { status: 403 });
    if (p === 'api/library') return Response.json(served);
    if (p === 'api/setup/skills') {
      const body = await req.json();
      calls.push([req.method, body]);
      if (refuse) return Response.json({ error: 'A different skill already exists. Nothing was overwritten' }, { status: 400 });
      return Response.json({ installed: expand(body.id === '@flow' ? FLOW : [body.id]), folder: 'C:\\fake\\skills' });
    }
    if (p.startsWith('api/')) return Response.json({ 'api/history': { points: [], stepMs: 2000 }, 'api/logs': { lines: [] }, 'api/metrics': { requests: [] }, 'api/bench': { running: false, results: [], progress: {} }, 'api/glossaries': { glossaries: [], warnings: [], dependencies: {} } }[p] || {});
    const file = p.startsWith('vendor/') ? path.join(root, 'node_modules/three/build', path.basename(p)) : path.join(root, 'ui', path.basename(p) || 'index.html');
    if (!fs.existsSync(file)) return new Response(null, { status: 404 });
    let body = fs.readFileSync(file);
    const type = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript' }[path.extname(file)];
    if (type === 'text/html') body = body.toString().replace('<head>', '<head><script>window.EventSource=class extends EventTarget{constructor(){super();window.testStream=this}}</script>');
    return new Response(body, { headers: { 'content-type': type ? type + '; charset=utf-8' : 'application/octet-stream' } });
  });
  const w = new BrowserWindow({ width: 1366, height: 900, show: false, webPreferences: { offscreen: !!shots, session: isolated, backgroundThrottling: false, contextIsolation: true, sandbox: true } });
  const errors = [];
  w.webContents.on('console-message', d => { if (d.level === 'error') errors.push(d.message); });
  const run = async code => { try { return await w.webContents.executeJavaScript(code); } catch (e) { throw Error(code + '\n' + e.message); } };
  const click = sel => run(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const label = text => run(`[...document.querySelectorAll('#view-libreria button')].find(b=>b.offsetParent&&b.textContent===${JSON.stringify(text)}).click()`);
  const detail = () => run('document.querySelector("#view-libreria .lib-detail").innerText');
  const ids = () => run('JSON.parse(localStorage.getItem("plancia.skillIds")||"[]")');
  const chatSkills = () => run('[...document.querySelectorAll(".pc-skill")].filter(l=>l.querySelector("input").checked).map(l=>l.querySelector("b").textContent)');
  const name = id => skills.find(s => s.id === id).name;
  const open = async id => { await run('planciaGo("libreria")'); await wait(120); await click(`[data-lib-step="${id}"]`); };

  await w.loadURL(url + '/');
  await run('testStream.dispatchEvent(new MessageEvent("state",{data:' + JSON.stringify(JSON.stringify(snapshot)) + '}))');
  await run('void Object.defineProperty(document,"hidden",{configurable:true,value:false})');

  // Apertura sul percorso e nessun taglio orizzontale, in ogni passo e larghezza.
  await run('planciaGo("libreria")');
  await wait(250);
  assert.match(await detail(), /From idea to finished work/);
  assert.equal(await run('document.querySelectorAll("[data-lib-step]").length'), 10);
  for (const width of [1366, 920, 520]) {
    w.setContentSize(width, 900);
    await wait(150);
    for (const id of ['', ...skills.map(s => s.id)]) {
      await click(`[data-lib-step="${id}"]`);
      const over = await run('[document.documentElement.scrollWidth-innerWidth, document.querySelector("main").scrollWidth-document.querySelector("main").clientWidth]');
      assert(over.every(n => n <= 1), `${width} ${id}: ${over}`);
      if (shots && ['', 'implement'].includes(id)) { await wait(350); fs.writeFileSync(path.join(shots, `guida-${width}-${id || 'inizio'}.png`), (await w.webContents.capturePage()).toPNG()); }
    }
  }
  w.setContentSize(1366, 900);

  // Esempio nella forma giusta per ogni client.
  await open('to-spec');
  const sample = () => run('document.querySelector(".lib-example").textContent');
  const plain = await sample();
  await click('[data-lib-sample="pi"]');
  assert.equal(await sample(), '/skill:to-spec ' + plain);
  await click('[data-lib-sample="opencode"]');
  assert.equal(await sample(), 'Use the to-spec skill for this request.\n\n' + plain);
  await click('[data-lib-sample="chat"]');

  // Una fase alla volta, senza perdere le skill di altro tipo.
  await run('localStorage.setItem("plancia.skillIds",JSON.stringify(["es-skill-italiano","grill-with-docs"]))');
  await open('to-spec');
  await label('Activate and try in chat');
  assert.deepEqual(await ids(), ['es-skill-italiano', 'to-spec']);
  assert.equal(await run('document.querySelector("#view-chat.on textarea").value'), plain);
  await wait(50);
  assert.deepEqual((await chatSkills()).sort(), [name('to-spec'), 'Clear Italian writing'].sort());
  // Una fase aggiunta a mano in chat sparisce riattivando la stessa dal percorso.
  await run(`[...document.querySelectorAll(".pc-skill")].find(l=>l.querySelector("b").textContent===${JSON.stringify(name('retro'))}).querySelector("input").click()`);
  assert.equal((await chatSkills()).length, 3);
  await open('to-spec');
  await click('[data-lib-activate]');
  await wait(50);
  assert.deepEqual((await chatSkills()).sort(), [name('to-spec'), 'Clear Italian writing'].sort());
  await open('code-review');
  await click('[data-lib-activate]');
  assert.deepEqual(await ids(), ['es-skill-italiano', 'code-review']);
  await open('code-review');
  await label('Deactivate');
  assert.deepEqual(await ids(), ['es-skill-italiano']);

  // Installazione: una skill, tutto il percorso, rifiuto del server.
  await open('implement');
  await click('[data-lib-install="pi"]');
  await wait(100);
  assert.match(await detail(), /Ready in Pi: implement, tdd, code-review[\s\S]*\/skill:implement/);
  await open('');
  await click('[data-lib-install="opencode"]');
  await wait(100);
  assert.match(await detail(), /Ready in OpenCode: grill-with-docs/);
  refuse = true;
  await click('[data-lib-install="pi"]');
  await wait(100);
  assert.match(await detail(), /Pi: A different skill already exists/);
  assert.equal(await run('document.querySelector("[data-lib-install=pi]").disabled'), false);
  assert.deepEqual(calls, [['POST', { id: 'implement', target: 'pi' }], ['POST', { id: '@flow', target: 'opencode' }], ['POST', { id: '@flow', target: 'pi' }]]);

  // Dal percorso alle istruzioni e ritorno; l'elenco normale funziona ancora.
  await open('tdd');
  await label('View instructions');
  assert((await detail()).includes('Observe the expected failure'));
  await label('View in guide');
  assert.match(await detail(), /Test-driven development/);

  // Skill eliminata: la fase lo dice e non si attiva.
  served = { ...library, skills: library.skills.filter(s => s.id !== 'tdd') };
  await run('planciaGo("chat")');
  await open('implement');
  await wait(100);
  assert.match(await detail(), /Missing from the Library: tdd/);
  assert.equal(await run('document.querySelector("[data-lib-activate]").disabled'), true);

  assert.deepEqual(errors.filter(e => !/status of 400/.test(e)), []);
  w.destroy();
}
app.whenReady().then(test).then(() => { console.log('skill-guide: ok'); app.exit(0); }, err => { console.error(err); app.exit(1); });
