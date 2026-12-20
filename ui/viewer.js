'use strict';
// Visore: modelli 3D (OBJ, STL, JSON) disegnati qui con Three.js, pagine e giochi
// eseguiti solo su richiesta in un riquadro isolato. Il testo ricevuto da un modello
// non diventa mai codice o HTML di Plancia: qui dentro è sempre e solo testo.
(() => {
  const MAX_FILE = 60e6, MAX_EDIT = 1.5e6, MAX_TRI = 1.5e6, MAX_WELD = 250000;
  const RELEASE_MS = 30000;      // scheda nascosta: dopo questo tempo si libera la scheda video
  const FRAME_HIDDEN_MS = 60000; // scheda nascosta: dopo questo tempo l'anteprima si ferma
  const SILENT_WARN = 6000, SILENT_STOP = 20000;
  const KINDS = { obj: 'Modello OBJ', stl: 'Modello STL', json: 'Geometria JSON', html: 'Pagina HTML', js: 'JavaScript' };
  const isModel = (k) => k === 'obj' || k === 'stl' || k === 'json';

  /* ------------------------------------------------------------ riconoscere */
  function looksObj(t) { return /^[ \t]*v[ \t]+-?[\d.]/m.test(t) && /^[ \t]*f[ \t]+-?\d/m.test(t); }
  function detect(t) {
    const s = t.trim();
    if (s[0] === '{') {
      try { const j = JSON.parse(s); if (j && (j.vertices || j.positions || j.data)) return 'json'; } catch { /* non è JSON */ }
    }
    if (/^solid\b/i.test(s) && /\bfacet\b/i.test(s)) return 'stl';
    if (/<!doctype html|<(html|head|body|script|canvas|svg|div|style|main|section)\b/i.test(s)) return 'html';
    if (looksObj(s)) return 'obj';
    return /\b(const|let|var|function|import|document|window|THREE)\b/.test(s) ? 'js' : null;
  }
  const LANG = { html: 'html', htm: 'html', svg: 'html', js: 'js', javascript: 'js', mjs: 'js', threejs: 'js', 'three.js': 'js', obj: 'obj', wavefront: 'obj', stl: 'stl', json: 'json', css: 'css' };

  const isModule = (js) => /^\s*(import\s*[\w{*"']|export\s)/m.test(js);
  const inScript = (js) => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  const scriptTag = (js) => `<script${isModule(js) ? ' type="module"' : ''}>\n${inScript(js)}\n</script>`;

  // Dalla risposta di un modello ricava i pezzi mostrabili.
  function extract(text) {
    const out = [], re = /^[ \t]*(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)(?:^[ \t]*\1[ \t]*$|(?![\s\S]))/gm;
    let m, fenced = false;
    text = text.replace(/\r\n/g, '\n');
    while ((m = re.exec(text))) {
      fenced = true;
      const lang = m[2].trim().split(/[\s{:]/)[0].toLowerCase(), body = m[3].trim();
      if (!body) continue;
      const seen = detect(body);
      let kind = LANG[lang] || null;
      if (kind === 'json' && seen !== 'json') kind = null;
      else if (!kind && (!lang || ['text', 'txt', 'plaintext', 'xml'].includes(lang))) kind = seen;
      if (kind) out.push({ kind, text: body });
    }
    if (!fenced) {
      const at = text.search(/<!doctype html|<html\b/i);
      if (at >= 0) {
        const end = text.toLowerCase().lastIndexOf('</html>');
        out.push({ kind: 'html', text: text.slice(at, end > at ? end + 7 : undefined) });
      } else { const kind = detect(text); if (kind) out.push({ kind, text: text.trim() }); }
    }
    // Una pagina divisa in più blocchi si ricompone in una sola.
    const of = (k) => out.filter((b) => b.kind === k), html = of('html'), css = of('css'), js = of('js');
    if (html.length === 1 && (css.length || js.length)) {
      const tail = css.map((b) => '<style>\n' + b.text.replace(/<\/style/gi, '<\\/style') + '\n</style>\n').join('') + js.map((b) => scriptTag(b.text) + '\n').join('');
      const h = html[0].text, at = h.toLowerCase().lastIndexOf('</body>');
      out.unshift({ kind: 'html', label: 'Pagina completa', text: at >= 0 ? h.slice(0, at) + tail + h.slice(at) : h + '\n' + tail });
    }
    return out.filter((b) => b.kind !== 'css');
  }

  // Per le anteprime dentro altre schede servono solo contenuti da vedere:
  // una funzione JavaScript o un JSON di risposta non lo sono.
  const THREE_USE = /\bTHREE\.\w|['"/]three(?=['"@./])/;
  const name3d = (b) => (b.kind === 'obj' ? 'OBJ' : b.kind === 'stl' ? 'STL' : b.kind === 'json' ? 'JSON 3D' : THREE_USE.test(b.text) ? 'Three.js' : 'Pagina');
  function scan(text) {
    return extract(String(text ?? '')).filter((b) => (b.kind === 'json' ? /"(vertices|positions?)"\s*:/.test(b.text)
      : b.kind === 'html' ? /<(html|body|script|canvas|svg|style)\b/i.test(b.text)
      : b.kind === 'js' ? THREE_USE.test(b.text) || /createElement\(\s*['"]canvas/.test(b.text) : true))
      .map((b) => ({ ...b, name: name3d(b), model: isModel(b.kind), is3d: isModel(b.kind) || THREE_USE.test(b.text) }));
  }

  /* ---------------------------------------------------------------- geometria */
  const fail = (msg) => { throw new Error(msg); };
  const emptyMesh = () => ({ v: [], tri: [], part: [], parts: [], n: null, c: null, faces: 0, skipped: 0 });
  function addFace(m, ids, part) {
    const count = m.v.length / 3;
    if (ids.length < 3 || ids.some((i) => !Number.isInteger(i) || i < 0 || i >= count || !Number.isFinite(m.v[i * 3] + m.v[i * 3 + 1] + m.v[i * 3 + 2]))) { m.skipped++; return false; }
    m.faces++;
    for (let k = 1; k < ids.length - 1; k++) { m.tri.push(ids[0], ids[k], ids[k + 1]); m.part.push(part); }
    if (m.part.length > MAX_TRI) fail('Il modello ha troppi triangoli per essere mostrato qui (massimo 1,5 milioni).');
    return true;
  }
  function parseObj(text) {
    const m = emptyMesh(), vn = [], corner = [], col = [], names = new Map();
    let cur = -1, name = '', allNormals = true, anyColor = false;
    if (/\\\r?\n/.test(text)) text = text.replace(/\\\r?\n/g, ' ');
    // Le facce si leggono alla fine: gli indici restano validi anche se il file è disordinato.
    const pending = [];
    for (let at = 0; at < text.length;) {
      let nl = text.indexOf('\n', at); if (nl < 0) nl = text.length;
      let line = text.slice(at, nl); at = nl + 1;
      const hash = line.indexOf('#'); if (hash >= 0) line = line.slice(0, hash);
      const p = line.trim().split(/\s+/);
      if (p[0] === 'v') {
        m.v.push(p.length > 3 ? +p[1] : NaN, +p[2], +p[3]);
        const has = p.length >= 7; anyColor = anyColor || has;
        col.push(has ? +p[4] || 0 : 0.72, has ? +p[5] || 0 : 0.78, has ? +p[6] || 0 : 0.86);
      } else if (p[0] === 'vn') vn.push(+p[1], +p[2], +p[3]);
      else if (p[0] === 'o' || p[0] === 'g' || p[0] === 'usemtl') { name = p.slice(1).join(' '); cur = -1; } else if (p[0] === 'f') {
        if (cur < 0) { if (!names.has(name)) names.set(name, names.size); cur = names.get(name); }
        pending.push([p.slice(1), cur, m.v.length / 3, vn.length / 3]);
      }
    }
    for (const [p, part, nv, nn] of pending) {
      const ids = [], ns = [];
      for (const s of p) {
        const q = s.split('/'), i = parseInt(q[0], 10), k = parseInt(q[2], 10);
        ids.push(i < 0 ? nv + i : i - 1); ns.push(k < 0 ? nn + k : k - 1);
      }
      if (!addFace(m, ids, part)) continue;
      if (ns.some((k) => !(k >= 0 && k < vn.length / 3))) allNormals = false;
      if (allNormals) for (let k = 1; k < ns.length - 1; k++) corner.push(ns[0], ns[k], ns[k + 1]);
    }
    m.parts = [...names.keys()].map((s) => s || 'Senza nome');
    if (anyColor) m.c = col;
    if (allNormals && corner.length) {
      m.n = new Float32Array(corner.length * 3);
      corner.forEach((k, i) => { for (let a = 0; a < 3; a++) m.n[i * 3 + a] = vn[k * 3 + a] || 0; });
    }
    return m;
  }
  const asciiStl = (buffer) => /^\s*solid\b[\s\S]*\bfacet\b/i.test(new TextDecoder().decode(buffer.slice(0, 1024)));
  function parseStl(data) {
    const m = emptyMesh(); m.parts = ['Solido'];
    const push = (a) => { const i = m.v.length / 3; m.v.push(...a); addFace(m, [i, i + 1, i + 2], 0); };
    if (typeof data !== 'string') {
      const dv = new DataView(data), n = data.byteLength >= 84 ? dv.getUint32(80, true) : 0;
      if (!n || 84 + n * 50 > data.byteLength) fail('Il file STL è incompleto o danneggiato.');
      if (n > MAX_TRI) fail('Il modello ha troppi triangoli per essere mostrato qui (massimo 1,5 milioni).');
      for (let i = 0; i < n; i++) { const a = []; for (let k = 0; k < 9; k++) a.push(dv.getFloat32(84 + i * 50 + 12 + k * 4, true)); push(a); }
      return m;
    }
    const re = /\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi; let a = [], x;
    while ((x = re.exec(data))) { a.push(+x[1], +x[2], +x[3]); if (a.length === 9) { push(a); a = []; } }
    return m;
  }
  function parseJson(text) {
    let j; try { j = JSON.parse(text); } catch (e) { fail('Il JSON non è valido: ' + e.message); }
    j = j || {};
    const m = emptyMesh(), d = j.data || {}, at = d.attributes || {};
    const v = j.vertices || j.positions || (at.position && at.position.array);
    let f = j.faces || j.indices || j.triangles || (d.index && d.index.array);
    if (!Array.isArray(v)) fail('Nel JSON manca l’elenco «vertices».');
    const add = (n) => m.v.push(typeof n === 'number' ? n : NaN);
    if (typeof v[0] === 'number') for (let i = 0; i + 2 < v.length; i += 3) { add(v[i]); add(v[i + 1]); add(v[i + 2]); }
    else for (const p of v) { const q = Array.isArray(p) ? p : p ? [p.x, p.y, p.z] : []; add(q[0]); add(q[1]); add(q[2]); }
    if (!Array.isArray(f)) f = Array.from({ length: m.v.length / 3 }, (_, i) => i);
    m.parts = [String(j.name || 'Geometria').slice(0, 80)];
    if (typeof f[0] === 'number') for (let i = 0; i + 2 < f.length; i += 3) addFace(m, [f[i], f[i + 1], f[i + 2]], 0);
    else for (const q of f) addFace(m, Array.isArray(q) ? q : [], 0);
    return m;
  }
  // Misure vere, calcolate sui triangoli: servono anche a giudicare un modello generato.
  function measure(m) {
    const t = m.tri.length / 3;
    if (!t) fail(m.skipped ? 'Nessuna faccia valida: gli indici puntano a vertici che non esistono.' : 'Non ho trovato facce da disegnare.');
    const pos = new Float32Array(t * 9), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < t * 3; i++) for (let a = 0; a < 3; a++) {
      const x = m.v[m.tri[i] * 3 + a]; pos[i * 3 + a] = x;
      if (x < min[a]) min[a] = x;
      if (x > max[a]) max[a] = x;
    }
    const size = max.map((x, a) => x - min[a]), diag = Math.hypot(...size);
    if (!(diag > 1e-12) || diag > 1e15) fail('Le dimensioni del modello non sono valide.');
    let area = 0, vol = 0, flat = 0;
    for (let i = 0; i < t; i++) {
      const p = (k, a) => m.v[m.tri[i * 3 + k] * 3 + a] - min[a];
      const ax = p(0, 0), ay = p(0, 1), az = p(0, 2), bx = p(1, 0), by = p(1, 1), bz = p(1, 2), cx = p(2, 0), cy = p(2, 1), cz = p(2, 2);
      const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
      const s = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
      area += s; if (s <= diag * diag * 1e-14) flat++;
      vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    }
    // Un solido è chiuso se ogni spigolo è percorso una volta per verso da due facce.
    let open = null, multi = null, turned = null;
    if (t <= MAX_WELD) {
      const q = diag * 1e-6, seen = new Map(), ids = new Array(t * 3), edges = new Map();
      for (let i = 0; i < t * 3; i++) {
        const k = [0, 1, 2].map((a) => Math.round((m.v[m.tri[i] * 3 + a] - min[a]) / q)).join(',');
        if (!seen.has(k)) seen.set(k, seen.size);
        ids[i] = seen.get(k);
      }
      for (let i = 0; i < t; i++) {
        const a = ids[i * 3], b = ids[i * 3 + 1], c = ids[i * 3 + 2];
        if (a === b || b === c || a === c) continue;
        for (const [x, y] of [[a, b], [b, c], [c, a]]) {
          const k = Math.min(x, y) * seen.size + Math.max(x, y), e = edges.get(k) || [0, 0];
          e[0]++; e[1] += x < y ? 1 : -1; edges.set(k, e);
        }
      }
      open = 0; multi = 0; turned = 0;
      for (const [n, way] of edges.values()) { if (n === 1) open++; else if (n > 2) multi++; else if (way) turned++; }
    }
    return { pos, size, area, vol: open === 0 && !multi && !turned ? Math.abs(vol) : null, open, multi, turned, flat, tris: t, verts: Math.floor(m.v.length / 3) };
  }
  const parse = (kind, src) => (kind === 'stl' ? parseStl(src) : kind === 'json' ? parseJson(src) : parseObj(src));

  /* ------------------------------------------------------------------ esempi */
  // Una ventola intubata costruita con la matematica: solidi chiusi, scritti in OBJ.
  function demoObj() {
    const out = ['# Ventola intubata, generata da Plancia'], f = (n) => String(+n.toFixed(4));
    let base = 1;
    const add = (name, pts, faces) => {
      out.push('o ' + name);
      for (const p of pts) out.push('v ' + p.map(f).join(' '));
      for (const q of faces) out.push('f ' + q.map((i) => i + base).join(' '));
      base += pts.length;
    };
    const lathe = (name, prof, seg) => { // profilo chiuso [raggio, altezza] ruotato attorno a Y
      const pts = [], faces = [], n = prof.length;
      for (let s = 0; s < seg; s++) { const a = (s / seg) * Math.PI * 2; for (const [r, y] of prof) pts.push([r * Math.cos(a), y, r * Math.sin(a)]); }
      for (let s = 0; s < seg; s++) for (let i = 0; i < n; i++) { const t = (s + 1) % seg, k = (i + 1) % n; faces.push([s * n + i, s * n + k, t * n + k, t * n + i]); }
      add(name, pts, faces);
    };
    lathe('Convogliatore', [[2.08, -0.5], [2.3, -0.56], [2.42, -0.3], [2.4, 0.3], [2.26, 0.56], [2.1, 0.5], [2.05, 0]], 72);
    lathe('Mozzo', [[0.12, -0.46], [0.46, -0.46], [0.56, -0.3], [0.56, 0.2], [0.44, 0.46], [0.26, 0.62], [0.12, 0.64]], 48);
    const pts = [], faces = [], steps = 14, ring = 12;
    for (let b = 0; b < 9; b++) {
      const turn = (b / 9) * Math.PI * 2, at0 = pts.length;
      for (let s = 0; s <= steps; s++) {
        const k = s / steps, r = 0.5 + k * 1.48, tw = 0.95 - k * 0.55, w = 0.34 + 0.2 * Math.sin(k * Math.PI * 0.8), sweep = turn + k * k * 0.3;
        for (let i = 0; i < ring; i++) {
          const a = (i / ring) * Math.PI * 2, x = Math.cos(a) * w, y = Math.sin(a) * 0.055 * (1 - k * 0.45);
          const u = x * Math.cos(tw) - y * Math.sin(tw), h = x * Math.sin(tw) + y * Math.cos(tw);
          pts.push([r * Math.cos(sweep) - u * Math.sin(sweep), h, r * Math.sin(sweep) + u * Math.cos(sweep)]);
        }
      }
      for (let s = 0; s < steps; s++) for (let i = 0; i < ring; i++) { const o = at0 + s * ring, j = (i + 1) % ring; faces.push([o + i, o + ring + i, o + ring + j, o + j]); }
      faces.push(Array.from({ length: ring }, (_, i) => at0 + i), Array.from({ length: ring }, (_, i) => at0 + steps * ring + ring - 1 - i));
    }
    add('Pale', pts, faces);
    return out.join('\n') + '\n';
  }
  const DEMO_THREE = `import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b111c);
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 100);
camera.position.set(7, 6, 9);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x14202c, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(4, 8, 3);
scene.add(sun);

// Un campo di colonne mosso da due onde che si incontrano.
const N = 22;
const bars = new THREE.InstancedMesh(
  new THREE.BoxGeometry(0.26, 1, 0.26),
  new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.15 }), N * N);
bars.frustumCulled = false;
scene.add(bars);
const m = new THREE.Matrix4(), low = new THREE.Color(0x35507a), high = new THREE.Color(0x4fd8b4), c = new THREE.Color();

renderer.setAnimationLoop((ms) => {
  const t = ms / 1000;
  for (let i = 0; i < N * N; i++) {
    const x = (i % N) - (N - 1) / 2, z = Math.floor(i / N) - (N - 1) / 2;
    const h = 1.1 + 0.55 * Math.sin(Math.hypot(x + 4, z) * 0.9 - t * 1.6) + 0.4 * Math.cos(Math.hypot(x - 5, z - 3) * 0.7 - t);
    m.makeScale(1, h, 1).setPosition(x * 0.34, h / 2 - 1, z * 0.34);
    bars.setMatrixAt(i, m);
    bars.setColorAt(i, c.lerpColors(low, high, Math.min(1, Math.max(0, h / 2))));
  }
  bars.instanceMatrix.needsUpdate = true;
  bars.instanceColor.needsUpdate = true;
  controls.update();
  renderer.render(scene, camera);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
`;
  const DEMO_GAME = `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<title>Deriva</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #0b111c; }
  canvas { display: block; width: 100%; height: 100%; outline: none; }
</style>
</head>
<body>
<canvas id="c" tabindex="0" aria-label="Deriva: raccogli i cristalli, evita i detriti"></canvas>
<script>
// Deriva: la navetta ha inerzia. Frecce o WASD per spingere, oppure tieni premuto il mouse.
const cv = document.getElementById('c'), g = cv.getContext('2d');
const keys = new Set(), aim = { on: false, x: 0, y: 0 };
let W, H, ship, gem, rocks, score, best = 0, live = false, last = 0;
const rnd = (a, b) => a + Math.random() * (b - a);
function size() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
function place() { gem = { x: rnd(30, W - 30), y: rnd(50, H - 30) }; }
function start() { ship = { x: W / 2, y: H / 2, vx: 0, vy: 0, a: -Math.PI / 2 }; rocks = []; score = 0; live = true; place(); }
function rock() {
  const a = rnd(0, 6.28), d = Math.hypot(W, H) / 2 + 30, x = W / 2 + Math.cos(a) * d, y = H / 2 + Math.sin(a) * d;
  const to = Math.atan2(rnd(0, H) - y, rnd(0, W) - x), v = rnd(60, 110 + score * 4);
  rocks.push({ x, y, vx: Math.cos(to) * v, vy: Math.sin(to) * v, r: rnd(9, 22) });
}
function step(dt) {
  let ax = (keys.has('arrowright') || keys.has('d')) - (keys.has('arrowleft') || keys.has('a'));
  let ay = (keys.has('arrowdown') || keys.has('s')) - (keys.has('arrowup') || keys.has('w'));
  if (aim.on) { ax = aim.x - ship.x; ay = aim.y - ship.y; }
  const l = Math.hypot(ax, ay);
  if (l) { ship.vx += ax / l * 420 * dt; ship.vy += ay / l * 420 * dt; ship.a = Math.atan2(ay, ax); }
  const drag = Math.exp(-0.7 * dt);
  ship.vx *= drag; ship.vy *= drag;
  ship.x = (ship.x + ship.vx * dt + W) % W; ship.y = (ship.y + ship.vy * dt + H) % H;
  if (Math.hypot(ship.x - gem.x, ship.y - gem.y) < 22) { score++; place(); rock(); }
  rocks = rocks.filter((r) => Math.hypot(r.x - W / 2, r.y - H / 2) < Math.hypot(W, H) / 2 + 60);
  while (rocks.length < 4) rock();
  for (const r of rocks) { r.x += r.vx * dt; r.y += r.vy * dt; if (Math.hypot(r.x - ship.x, r.y - ship.y) < r.r + 8) { live = false; best = Math.max(best, score); } }
}
function text(s, y, px) { g.font = '600 ' + px + 'px system-ui'; g.fillText(s, W / 2, y); }
function draw(t) {
  g.fillStyle = '#0b111c'; g.fillRect(0, 0, W, H);
  g.textAlign = 'center';
  if (ship) {
    g.save(); g.translate(gem.x, gem.y); g.rotate(t / 700); g.fillStyle = '#f4bd5c'; g.fillRect(-7, -7, 14, 14); g.restore();
    g.fillStyle = '#5f7190'; for (const r of rocks) { g.beginPath(); g.arc(r.x, r.y, r.r, 0, 7); g.fill(); }
    g.save(); g.translate(ship.x, ship.y); g.rotate(ship.a); g.fillStyle = '#4fd8b4';
    g.beginPath(); g.moveTo(14, 0); g.lineTo(-9, 8); g.lineTo(-4, 0); g.lineTo(-9, -8); g.fill(); g.restore();
    g.fillStyle = '#e8edf6'; text(String(score), 34, 22);
  }
  if (!live) {
    g.fillStyle = '#e8edf6'; text(ship ? 'Colpito' : 'Deriva', H / 2 - 14, 30);
    g.fillStyle = '#a9b5c9'; text(ship ? 'Record ' + best + '. Spazio o clic per riprovare' : 'Prendi i cristalli, evita i detriti. Spazio o clic per partire', H / 2 + 18, 15);
  }
}
function loop(t) { const dt = Math.min(0.04, (t - last) / 1000); last = t; if (live) step(dt); draw(t); requestAnimationFrame(loop); }
addEventListener('resize', size);
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
  if (k === ' ' && !live) start();
  keys.add(k);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); aim.on = false; });
cv.addEventListener('pointerdown', (e) => { cv.focus(); if (!live) return start(); aim.on = true; aim.x = e.clientX; aim.y = e.clientY; });
cv.addEventListener('pointermove', (e) => { aim.x = e.clientX; aim.y = e.clientY; });
addEventListener('pointerup', () => { aim.on = false; });
size(); requestAnimationFrame(loop);
</script>
</body>
</html>
`;
  const DEMOS = {
    model: { title: 'Ventola intubata', make: () => ({ kind: 'obj', text: demoObj() }) },
    three: { title: 'Campo di onde', make: () => ({ kind: 'js', text: DEMO_THREE }) },
    game: { title: 'Deriva', make: () => ({ kind: 'html', text: DEMO_GAME }) },
  };

  /* ---------------------------------------------------- orbita della visuale */
  // Scritta per Plancia con i nomi dei comandi orbitali usati negli esempi di Three.js.
  // Serve sia al visore sia, copiata come testo, agli esempi nel riquadro isolato:
  // per questo non deve usare nulla di esterno a sé.
  function makeOrbit(T) {
    return class OrbitControls extends T.EventDispatcher {
      constructor(camera, el) {
        super();
        Object.assign(this, {
          object: camera, domElement: el, target: new T.Vector3(), enabled: true, enableDamping: false, dampingFactor: 0.05,
          enableRotate: true, enableZoom: true, enablePan: true, rotateSpeed: 1, zoomSpeed: 1, panSpeed: 1,
          autoRotate: false, autoRotateSpeed: 2, minDistance: 0, maxDistance: Infinity, minZoom: 0, maxZoom: Infinity, minPolarAngle: 0, maxPolarAngle: Math.PI,
          _t: 0, _p: 0, _scale: 1, _pan: new T.Vector3(), _sph: new T.Spherical(), _last: new T.Vector3(Infinity, 0, 0), _aim: new T.Vector3(), _pts: new Map(), _gap: 0,
        });
        this._on = {
          pointerdown: (e) => this._down(e), pointermove: (e) => this._move(e), pointerup: (e) => this._up(e), pointercancel: (e) => this._up(e),
          wheel: (e) => { if (!this.enabled || !this.enableZoom) return; e.preventDefault(); this.zoomBy(Math.pow(0.95, -Math.max(-240, Math.min(240, e.deltaY)) * 0.02 * this.zoomSpeed)); },
          contextmenu: (e) => { if (this.enabled) e.preventDefault(); },
        };
        this.saveState();
        if (el) this.connect(el);
      }
      connect(el) { this.domElement = el; el.style.touchAction = 'none'; for (const k in this._on) el.addEventListener(k, this._on[k], k === 'wheel' ? { passive: false } : undefined); this.update(); }
      dispose() { const el = this.domElement; if (el) for (const k in this._on) el.removeEventListener(k, this._on[k]); }
      disconnect() { this.dispose(); }
      listenToKeyEvents() {}
      saveState() { this.target0 = this.target.clone(); this.position0 = this.object.position.clone(); this.zoom0 = this.object.zoom; }
      reset() { this.target.copy(this.target0); this.object.position.copy(this.position0); this.object.zoom = this.zoom0; this.object.updateProjectionMatrix(); this.update(); }
      getDistance() { return this.object.position.distanceTo(this.target); }
      getPolarAngle() { return this._sph.phi; }
      getAzimuthalAngle() { return this._sph.theta; }
      rotateBy(dx, dy) { const k = 2 * Math.PI / (this.domElement.clientHeight || 1) * this.rotateSpeed; this._t -= dx * k; this._p -= dy * k; this.update(); }
      zoomBy(s) { this._scale *= s; this.update(); }
      panBy(dx, dy) {
        const c = this.object, h = this.domElement.clientHeight || 1;
        const k = (c.isOrthographicCamera ? (c.top - c.bottom) / c.zoom : 2 * this.getDistance() * Math.tan(c.fov * Math.PI / 360)) / h * this.panSpeed;
        c.updateMatrix();
        this._pan.addScaledVector(new T.Vector3().setFromMatrixColumn(c.matrix, 0), -dx * k).addScaledVector(new T.Vector3().setFromMatrixColumn(c.matrix, 1), dy * k);
        this.update();
      }
      _down(e) {
        if (!this.enabled) return;
        try { this.domElement.setPointerCapture(e.pointerId); } catch (_) { /* puntatore già rilasciato */ }
        this._pts.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey || e.ctrlKey });
        this._gap = 0; this.dispatchEvent({ type: 'start' });
      }
      _move(e) {
        const p = this._pts.get(e.pointerId); if (!p || !this.enabled) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
        if (this._pts.size > 1) {
          const [a, b] = [...this._pts.values()], gap = Math.hypot(a.x - b.x, a.y - b.y);
          if (this._gap && gap && this.enableZoom) this.zoomBy(this._gap / gap);
          this._gap = gap; if (this.enablePan) this.panBy(dx / 2, dy / 2);
        } else if (p.pan) { if (this.enablePan) this.panBy(dx, dy); } else if (this.enableRotate) this.rotateBy(dx, dy);
      }
      _up(e) { if (this._pts.delete(e.pointerId)) { this._gap = 0; this.dispatchEvent({ type: 'end' }); } }
      update(dt) {
        const c = this.object, s = this._sph, o = new T.Vector3().subVectors(c.position, this.target), f = this.enableDamping ? this.dampingFactor : 1;
        const spin = this.autoRotate && !this._pts.size ? 2 * Math.PI / 60 * this.autoRotateSpeed * (dt == null ? 1 / 60 : dt) : 0;
        s.setFromVector3(o);
        s.theta += this._t * f - spin;
        s.phi = Math.max(Math.max(0.0001, this.minPolarAngle), Math.min(Math.min(Math.PI - 0.0001, this.maxPolarAngle), s.phi + this._p * f));
        let moved = false;
        if (c.isOrthographicCamera) {
          if (this._scale !== 1) { c.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, c.zoom / this._scale)); c.updateProjectionMatrix(); moved = true; }
        } else s.radius = Math.max(this.minDistance, 1e-9, Math.min(this.maxDistance, s.radius * this._scale));
        this.target.addScaledVector(this._pan, f);
        c.position.copy(this.target).add(o.setFromSpherical(s)); c.lookAt(this.target);
        const keep = this.enableDamping ? 1 - f : 0;
        this._t *= keep; this._p *= keep; this._pan.multiplyScalar(keep); this._scale = 1;
        const eps = s.radius * s.radius * 1e-12;
        moved = moved || !(this._last.distanceToSquared(c.position) <= eps) || this._aim.distanceToSquared(this.target) > eps;
        if (!moved) return false;
        this._last.copy(c.position); this._aim.copy(this.target); this.dispatchEvent({ type: 'change' }); return true;
      }
    };
  }

  /* ------------------------------------------------------- riquadro isolato */
  // Due riquadri uno dentro l'altro, entrambi senza origine e senza privilegi. Le regole
  // stanno su quello esterno, che non contiene codice: quello interno le eredita e non può
  // né allentarle né spostarsi su un altro indirizzo.
  const CSP = "default-src 'none'; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  const META = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta http-equiv="x-dns-prefetch-control" content="off"><meta name="referrer" content="no-referrer">`;
  const ORBIT_SPEC = 'three/addons/controls/OrbitControls.js';

  // Gira dentro il riquadro, prima del contenuto. Anche questa viaggia come testo.
  function sandboxBoot() {
    const app = window.top, post = app.postMessage.bind(app), now = Date.now;
    let bucket = 0, since = 0;
    const send = (type, text) => {
      const t = now(); if (t - since > 1000) { since = t; bucket = 0; }
      if (type === 'log' || type === 'warn' || type === 'error') { if (++bucket > 40) return; }
      post({ plancia: 'viewer', type, text: String(text == null ? '' : text).slice(0, 600) }, '*');
    };
    const show = (v) => { if (v instanceof Error) return v.name + ': ' + v.message; if (typeof v === 'object' && v) { try { return JSON.stringify(v); } catch (_) { return Object.prototype.toString.call(v); } } return String(v); };
    for (const [k, type] of [['log', 'log'], ['info', 'log'], ['debug', 'log'], ['warn', 'warn'], ['error', 'error']]) {
      console[k] = (...a) => { try { send(type, a.slice(0, 12).map(show).join(' ')); } catch (_) { /* oggetto non leggibile */ } };
    }
    addEventListener('error', (e) => { if (e.message) send('error', e.message + (e.lineno ? ' (riga ' + e.lineno + ')' : '')); });
    addEventListener('unhandledrejection', (e) => send('error', show(e.reason)));
    document.addEventListener('securitypolicyviolation', (e) => send('warn', 'Bloccato, il riquadro è senza rete: ' + (e.blockedURI || e.violatedDirective)));
    for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) { try { delete window[k]; } catch (_) { /* assente */ } }
    // Senza origine non c'è archivio: uno finto, in memoria, evita che i giochi si blocchino.
    for (const k of ['localStorage', 'sessionStorage']) {
      const m = new Map();
      try {
        Object.defineProperty(window, k, { configurable: true, value: {
          getItem: (a) => (m.has(String(a)) ? m.get(String(a)) : null), setItem: (a, b) => { m.set(String(a), String(b)); },
          removeItem: (a) => { m.delete(String(a)); }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; },
        } });
      } catch (_) { /* già definito */ }
    }
    // In pausa i fotogrammi richiesti aspettano, e gli intervalli girano a vuoto.
    const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window), every = window.setInterval.bind(window);
    const wait = new Map(); let n = 0, paused = false;
    const arm = (id, cb) => wait.set(id, { cb, real: raf((t) => { if (paused) { wait.set(id, { cb, real: 0 }); return; } wait.delete(id); cb(t); }) });
    window.requestAnimationFrame = (cb) => { const id = ++n; if (paused) wait.set(id, { cb, real: 0 }); else arm(id, cb); return id; };
    window.cancelAnimationFrame = (id) => { const w = wait.get(id); if (w) { if (w.real) caf(w.real); wait.delete(id); } };
    window.setInterval = (cb, ms, ...a) => every(typeof cb === 'function' ? () => { if (!paused) cb(...a); } : cb, ms);
    addEventListener('message', (e) => {
      if (e.source !== app || !e.data || e.data.plancia !== 'viewer') return;
      e.stopImmediatePropagation();
      if (e.data.type === 'ping') send('pong');
      else if (e.data.type === 'pause') paused = true;
      else if (e.data.type === 'resume' && paused) { paused = false; for (const [id, w] of [...wait]) if (!w.real) arm(id, w.cb); }
    });
    addEventListener('DOMContentLoaded', () => { try { window.focus(); } catch (_) { /* facoltativo */ } send('ready'); });
  }

  // Three.js arriva come moduli; il riquadro non può caricare file, quindi diventa testo.
  const spec = (s) => s.split(',').map((x) => x.trim()).filter(Boolean).map((x) => x.split(/\s+as\s+/));
  function bundleThree(core, mod) {
    const names = new Set();
    const wrap = (src) => {
      const ret = [];
      const put = (y, code) => { ret.push(code); names.add(y); };
      src = src.replace(/^import\s*\{([^}]*)\}\s*from\s*['"]\.\/three\.core(?:\.min)?\.js['"];?/gm, (_, a) => 'const {' + spec(a).map(([x, y]) => (y ? x + ': ' + y : x)).join(', ') + '} = __core;');
      src = src.replace(/^export\s*\{([^}]*)\}\s*from\s*['"]\.\/three\.core(?:\.min)?\.js['"];?/gm, (_, a) => { for (const [x, y = x] of spec(a)) put(y, `${y}: __core.${x}`); return ''; });
      src = src.replace(/^export\s*\{([^}]*)\};?/gm, (_, a) => { for (const [x, y = x] of spec(a)) put(y, `${y}: ${x}`); return ''; });
      if (!ret.length || /^(import|export)\b/m.test(src)) fail('Questa versione di Three.js non si può usare nel riquadro isolato.');
      return `'use strict';\n${src}\nreturn {${ret.join(', ')}};`;
    };
    const a = wrap(core); names.clear();
    const b = wrap(mod);
    const code = `window.THREE = (() => { const __core = (() => {${a}\n})();\nreturn (() => {${b}\n})(); })();\nwindow.THREE.OrbitControls = (${makeOrbit})(window.THREE);`;
    return { code: inScript(code), names: [...names] };
  }
  const threeSpec = (s) => (/(^|\/)OrbitControls(\.min)?(\.js)?([?#].*)?$/.test(s) ? ORBIT_SPEC
    : /^(three|(https?:)?\/\/[^?#]*\/three(@[^/?#]+)?)\/?([?#].*)?$/.test(s) || /(^|\/)three(\.module|\.core)?(\.min)?\.js([?#].*)?$/.test(s) ? 'three' : null);

  // Prepara il contenuto: i riferimenti a Three.js in rete diventano la copia locale.
  function prepare(kind, text) {
    const missing = new Set();
    const usesThree = /\bTHREE\b|['"/]three(?=['"@./])/.test(text);
    let body = text;
    if (kind === 'html') {
      body = body.replace(/^\s*<!doctype[^>]*>/i, '').replace(/<script\b[^>]*\btype\s*=\s*["']?importmap["']?[^>]*>[\s\S]*?<\/script\s*>/gi, '');
      body = body.replace(/<script\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>\s*<\/script\s*>/gi, (all, a, b, c) => {
        const url = a || b || c || '';
        if (threeSpec(url)) return '';
        if (!/^(data|blob):/i.test(url)) missing.add(url);
        return all;
      });
    }
    body = body.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(["'])([^"'\n]+)\2/g, (all, pre, q, s) => {
      const to = threeSpec(s);
      if (to) return pre + q + to + q;
      if (/^(https?:|\/\/|\.{0,2}\/|three\/)/.test(s)) missing.add(s);
      return all;
    });
    if (kind === 'js') body = `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b111c;color:#e8edf6;font:14px system-ui}canvas{display:block}</style><body>${scriptTag(body)}`;
    return { body, usesThree, missing: [...missing].map((s) => s.slice(0, 160)) };
  }
  function buildFrame(body, three) {
    let head = `<!DOCTYPE html>${META}<script>(${sandboxBoot})();</script>`;
    if (three) {
      const url = (js) => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(js);
      const imports = {
        three: url(`const T = globalThis.THREE; export const { ${three.names.filter((n) => n !== 'default').join(', ')} } = T; export default T;`),
        [ORBIT_SPEC]: url('export const OrbitControls = globalThis.THREE.OrbitControls;'),
      };
      imports['three/examples/jsm/controls/OrbitControls.js'] = imports[ORBIT_SPEC];
      head += `<script>${three.code}</script><script type="importmap">${JSON.stringify({ imports })}</script>`;
    }
    const inside = (head + body).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return `<!DOCTYPE html>${META}<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b111c}iframe{display:block;border:0;width:100%;height:100%}</style><iframe title="Contenuto" sandbox="allow-scripts" allow="" referrerpolicy="no-referrer" srcdoc="${inside}"></iframe>`;
  }

  /* -------------------------------------------------------------------- vista */
  let root = null, ui = {}, visible = false, tabOn = false;
  let items = [], at = 0, title = '', job = 0;   // job: scarta i lavori superati da uno nuovo
  const item = () => items[at] || null;
  const fmt = (v) => Number(v).toLocaleString('it-IT');
  const fmtSize = (v) => (Math.abs(v) >= 1e6 || (v && Math.abs(v) < 0.001) ? Number(v).toExponential(2).replace('.', ',') : Number(v).toLocaleString('it-IT', { maximumSignificantDigits: 4 }));
  const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function status(text, bad) { if (ui.status.textContent !== text) ui.status.textContent = text; ui.status.classList.toggle('bad', !!bad); }
  function notice(head, text, bad) {
    ui.notice.replaceChildren(node('b', '', head), node('p', '', text || ''));
    ui.notice.classList.toggle('bad', !!bad); ui.notice.hidden = false;
  }

  const TEMPLATE = `
    <button type="button" class="btn vw-back" data-vw="back" hidden></button>
    <div class="sec-head">
      <div><h2>Visore</h2><p class="hint">Apri un modello 3D oppure prova una pagina o un gioco scritto da un modello. Il codice parte solo quando lo avvii tu, in un riquadro isolato e senza rete.</p></div>
      <div class="row wrap vw-open">
        <select data-vw="demo" aria-label="Apri un esempio"><option value="">Esempi</option><option value="model">Ventola intubata (modello 3D)</option><option value="three">Campo di onde (Three.js)</option><option value="game">Deriva (gioco HTML)</option></select>
        <button type="button" class="btn primary" data-vw="file">Apri un file</button>
        <input type="file" data-vw="input" accept=".obj,.stl,.json,.html,.htm,.js,.mjs" aria-label="File da aprire" hidden>
      </div>
    </div>
    <div class="vw-grid">
      <div class="card vw-main">
        <div class="row wrap vw-head">
          <div class="vw-name"><h3 data-vw="title"></h3><small data-vw="status" role="status"></small></div>
          <select data-vw="picker" aria-label="Contenuto da mostrare" hidden></select>
          <div class="row" data-vw="runbar" hidden><button type="button" class="btn primary" data-vw="run">Avvia anteprima</button><button type="button" class="btn danger" data-vw="stop" disabled>Ferma</button></div>
          <button type="button" class="btn" data-vw="full">Schermo intero</button>
        </div>
        <div class="vw-stage" data-vw="stage">
          <div class="vw-pad" data-vw="pad" tabindex="0" role="application" aria-label="Modello 3D: frecce per ruotare, più e meno per lo zoom, zero per inquadrare" hidden></div>
          <div class="vw-frame" data-vw="frame"></div>
          <div class="vw-notice" data-vw="notice"></div>
        </div>
        <div class="vw-tools" data-vw="tools" hidden>
          <div class="seg" role="group" aria-label="Aspetto"><button type="button" data-look="solid" class="on" aria-pressed="true">Superficie</button><button type="button" data-look="wire" aria-pressed="false">Fili</button><button type="button" data-look="both" aria-pressed="false">Entrambi</button></div>
          <div class="seg" role="group" aria-label="Punto di vista"><button type="button" data-view="iso">Tre quarti</button><button type="button" data-view="front">Fronte</button><button type="button" data-view="side">Lato</button><button type="button" data-view="top">Alto</button></div>
          <label class="inline"><input type="checkbox" data-vw="spin">Rotazione</label>
          <label class="inline"><input type="checkbox" data-vw="grid" checked>Griglia</label>
          <label class="inline"><input type="checkbox" data-vw="zup">Asse Z in alto</label>
          <label class="inline" data-vw="partsLab"><input type="checkbox" data-vw="parts" checked>Parti a colori</label>
        </div>
        <p class="hintline vw-help" data-vw="help"></p>
      </div>
      <div class="vw-side">
        <div class="card" data-vw="statsCard" hidden><h3>Misure</h3><dl class="vw-stats" data-vw="stats"></dl><div data-vw="warns"></div></div>
        <div class="card" data-vw="logCard" hidden><div class="row between"><h3>Messaggi</h3><button type="button" class="btn ghost sm" data-vw="logClear">Svuota</button></div><div class="vw-log" data-vw="log" tabindex="0" role="log" aria-label="Messaggi dell'anteprima"></div></div>
        <div class="card vw-source">
          <div class="row between"><h3>Sorgente</h3><select data-vw="kind" aria-label="Tipo di contenuto"></select></div>
          <textarea data-vw="code" spellcheck="false" autocomplete="off" aria-label="Sorgente" placeholder="Incolla qui un OBJ, un STL di testo, una pagina HTML o codice Three.js"></textarea>
          <div class="row wrap"><button type="button" class="btn" data-vw="apply">Mostra</button><button type="button" class="btn" data-vw="copy">Copia</button><button type="button" class="btn" data-vw="save">Salva</button></div>
        </div>
      </div>
    </div>`;

  /* ---------------------------------------------------------------- scena 3D */
  let T = null, Orbit = null, moduleP = null, scene = null, camera, orbit, rig, grid = null, renderer = null, raf = 0, lastT = 0, releaseT = 0, model = null, look = 'solid';
  const PALETTE = [0x1fb58f, 0x4f97f0, 0xc98a1b, 0x9a7df0];
  function threeModule() {
    if (!moduleP) {
      moduleP = (window.THREE ? Promise.resolve(window.THREE) : import('/vendor/three.module.js')).then((m) => { T = m; Orbit = makeOrbit(T); return m; })
        .catch((e) => { moduleP = null; console.error('[plancia] Three.js:', e); throw new Error('Non riesco a caricare Three.js, il motore grafico del visore.'); });
    }
    return moduleP;
  }
  function makeScene() {
    const sc = new T.Scene(), group = new T.Group(), cam = new T.PerspectiveCamera(40, 1, 0.01, 100), key = new T.DirectionalLight(0xffffff, 2.2);
    key.position.set(0.6, 1, 1.2); cam.add(key);
    sc.add(group, new T.HemisphereLight(0xdbe8ff, 0x2a3444, 1.7), cam);
    return [sc, group, cam];
  }
  async function loadThree() {
    await threeModule();
    if (scene) return;
    [scene, rig, camera] = makeScene();
    orbit = new Orbit(camera, ui.pad); orbit.addEventListener('change', draw);
  }
  function makeRenderer(onLose) {
    const r = new T.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    r.setClearColor(0x0b111c); r.domElement.addEventListener('webglcontextlost', onLose);
    return r;
  }
  function fitRenderer(r, cam, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5), c = r.domElement, size = `${w}x${h}x${dpr}`;
    if (c.dataset.size === size) return;
    c.dataset.size = size; r.setPixelRatio(dpr); r.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix();
  }
  function dropRenderer(r, onLose) { r.domElement.removeEventListener('webglcontextlost', onLose); r.dispose(); r.forceContextLoss(); r.domElement.remove(); }
  function makeMeshes(m, s) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(s.pos, 3));
    if (m.n) geo.setAttribute('normal', new T.BufferAttribute(m.n, 3)); else geo.computeVertexNormals();
    const mat = new T.MeshStandardMaterial({ roughness: 0.55, metalness: 0.08, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const wire = new T.MeshBasicMaterial({ color: 0x4fd8b4, wireframe: true });
    return { m, s, geo, mat, wire, solidMesh: new T.Mesh(geo, mat), wireMesh: new T.Mesh(geo, wire) };
  }
  const dropMeshes = (x) => { x.geo.dispose(); x.mat.dispose(); x.wire.dispose(); };
  function tint({ m, s, geo, mat }, byPart) {
    const tinted = byPart || !!m.c;
    if (tinted) {
      const c = new Float32Array(s.tris * 9), pal = PALETTE.map((x) => new T.Color(x)), tmp = new T.Color();
      for (let i = 0; i < s.tris * 3; i++) {
        if (byPart) tmp.copy(pal[m.part[Math.floor(i / 3)] % pal.length]); else { const k = m.tri[i] * 3; tmp.setRGB(m.c[k], m.c[k + 1], m.c[k + 2], T.SRGBColorSpace); }
        c[i * 3] = tmp.r; c[i * 3 + 1] = tmp.g; c[i * 3 + 2] = tmp.b;
      }
      geo.setAttribute('color', new T.BufferAttribute(c, 3));
    } else geo.deleteAttribute('color');
    mat.vertexColors = tinted; mat.color.set(tinted ? 0xffffff : 0xb8c7dc); mat.needsUpdate = true;
  }
  function frameOn(cam, orb, el, center, r, v) {
    const d = { iso: [0.75, 0.5, 1], front: [0, 0, 1], side: [1, 0, 0], top: [0, 1, 0.0005] }[v];
    const aspect = (el.clientWidth || 1) / (el.clientHeight || 1), half = Math.atan(Math.tan(cam.fov * Math.PI / 360) * Math.min(1, aspect));
    cam.near = r / 100; cam.far = r * 100; cam.updateProjectionMatrix();
    orb.minDistance = r * 0.05; orb.maxDistance = r * 40; orb.target.copy(center);
    cam.position.set(...d).normalize().multiplyScalar((r / Math.sin(half)) * 1.02).add(center);
    orb.update();
  }
  function boundsOf(mesh) { const box = new T.Box3().setFromObject(mesh); return { box, center: box.getCenter(new T.Vector3()), radius: box.getSize(new T.Vector3()).length() / 2 }; }
  function padKeys(ev, orb, reset) {
    if (!orb || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const k = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[ev.key];
    if (k) { if (ev.shiftKey) orb.panBy(...k); else orb.rotateBy(...k); } else if (ev.key === '+' || ev.key === '=') orb.zoomBy(0.88); else if (ev.key === '-') orb.zoomBy(1.14); else if (ev.key === '0') reset(); else return;
    ev.preventDefault();
  }
  const awake = () => visible && model && !ui.pad.hidden;
  function draw() { if (!raf && awake()) raf = requestAnimationFrame(frame); }
  function halt() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
  function frame(t) {
    raf = 0; if (!awake()) return;
    if (ui.spin.checked) {
      raf = requestAnimationFrame(frame);
      if (t - lastT < 31) return; // circa 30 fotogrammi al secondo bastano
      orbit.autoRotate = true; orbit.update(Math.min(0.1, (t - lastT) / 1000)); orbit.autoRotate = false;
      lastT = t;
    }
    try { paint(); } catch (e) {
      console.error('[plancia] visore:', e); halt(); ui.spin.checked = false;
      ui.pad.hidden = true; ui.tools.hidden = true;
      notice('La grafica 3D non è disponibile', 'La scheda video non ha accettato il disegno. Riprova con «Aggiorna il modello».', true);
    }
  }
  function paint() {
    const w = ui.pad.clientWidth, h = ui.pad.clientHeight; if (!w || !h) return;
    if (!renderer) { renderer = makeRenderer(onLost); ui.pad.replaceChildren(renderer.domElement); }
    fitRenderer(renderer, camera, w, h);
    renderer.render(scene, camera);
  }
  function onLost(ev) { ev.preventDefault(); releaseGpu(); ui.spin.checked = false; status('La scheda video ha interrotto il disegno. Muovi il modello per riprovare.', true); }
  function releaseGpu() {
    clearTimeout(releaseT); releaseT = 0; halt();
    if (!renderer) return;
    const r = renderer; renderer = null;
    dropRenderer(r, onLost);
  }
  function clearModel() {
    halt();
    if (model) { rig.clear(); dropMeshes(model); model = null; }
    if (grid) { scene.remove(grid); grid.dispose(); grid = null; }
  }
  function setModel(m, s) {
    clearModel();
    model = makeMeshes(m, s);
    rig.add(model.solidMesh, model.wireMesh);
    paintParts(); setLook(look); orient();
  }
  function paintParts() { tint(model, ui.parts.checked && model.m.parts.length > 1); draw(); }
  function setLook(v) {
    look = v;
    for (const b of root.querySelectorAll('[data-look]')) { const on = b.dataset.look === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    if (!model) return;
    model.solidMesh.visible = v !== 'wire'; model.wireMesh.visible = v !== 'solid';
    model.wire.color.set(v === 'both' ? 0x0b111c : 0x4fd8b4); draw();
  }
  function orient() { // asse verticale, griglia e inquadratura
    if (!model) return;
    rig.rotation.x = ui.zup.checked ? -Math.PI / 2 : 0; rig.updateMatrixWorld(true);
    const { box, center: c, radius: r } = boundsOf(model.solidMesh);
    model.center = c; model.radius = r;
    if (grid) { scene.remove(grid); grid.dispose(); }
    const step = Math.pow(10, Math.floor(Math.log10(r))) / 2, cells = Math.ceil(r * 1.6 / step) * 2;
    grid = new T.GridHelper(step * cells, cells, 0x5f7190, 0x233047); grid.position.set(c.x, box.min.y - r * 0.002, c.z); grid.visible = ui.grid.checked; scene.add(grid);
    viewFrom('iso');
  }
  function viewFrom(v) { if (model) { frameOn(camera, orbit, ui.pad, model.center, model.radius, v); draw(); } }
  // Misure e avvisi in parole, uguali nel visore e nelle anteprime.
  function facts(m, s) {
    const closed = s.open === 0 && !s.multi && !s.turned;
    const rows = [['Triangoli', fmt(s.tris)], ['Facce', fmt(m.faces)], ['Vertici', fmt(s.verts)], ['Parti', fmt(m.parts.length)],
      ['Dimensioni X, Y, Z', s.size.map(fmtSize).join(' × ')], ['Superficie', fmtSize(s.area)],
      ['Volume', s.vol == null ? 'non calcolabile' : fmtSize(s.vol)],
      ['Solido chiuso', s.open == null ? 'non controllato' : closed ? 'sì' : 'no']];
    const warns = [];
    if (s.open) warns.push(`Spigoli aperti: ${fmt(s.open)}. La superficie ha dei buchi.`);
    if (s.multi) warns.push(`Spigoli condivisi da più di due facce: ${fmt(s.multi)}.`);
    if (s.turned) warns.push(`Spigoli tra facce orientate in versi opposti: ${fmt(s.turned)}.`);
    if (m.skipped) warns.push(`Facce scartate perché non valide: ${fmt(m.skipped)}.`);
    if (s.flat) warns.push(`Triangoli di area nulla: ${fmt(s.flat)}.`);
    return [rows.map(([k, v]) => { const d = node('div'); d.append(node('dt', '', k), node('dd', '', v)); return d; }), warns.map((x) => node('p', 'warnline', x))];
  }
  function showStats(m, s) {
    const [rows, warns] = facts(m, s);
    ui.stats.replaceChildren(...rows); ui.warns.replaceChildren(...warns); ui.statsCard.hidden = false;
  }
  async function showModel() {
    const d = item(), id = ++job;
    ui.statsCard.hidden = true; ui.tools.hidden = true; ui.pad.hidden = true;
    if (T) clearModel();
    notice('Leggo il modello', ''); status('');
    try {
      await loadThree(); if (id !== job) return;
      const m = parse(d.kind, d.buffer || d.text), s = measure(m);
      ui.zup.checked = d.zup == null ? d.kind === 'stl' : d.zup;
      ui.partsLab.hidden = m.parts.length < 2;
      ui.pad.hidden = false; ui.tools.hidden = false; ui.notice.hidden = true;
      setModel(m, s); showStats(m, s); status(KINDS[d.kind]);
    } catch (e) { if (id === job) { ui.pad.hidden = true; ui.tools.hidden = true; notice('Non riesco a mostrare il modello', e.message, true); status(''); } }
  }

  /* --------------------------------------------------------------- anteprima */
  let run = null, threeText = null;
  // Avvia un contenuto nel riquadro isolato e lo sorveglia. Il contenuto non è fidato:
  // si accettano solo testi brevi, e pochi; se tace o esagera viene fermato.
  function launch(body, three, { host, title: name, status: say, log: note, stopped }) {
    const el = document.createElement('iframe');
    el.setAttribute('sandbox', 'allow-scripts'); el.setAttribute('allow', ''); el.setAttribute('referrerpolicy', 'no-referrer');
    el.title = 'Anteprima isolata: ' + name;
    el.srcdoc = buildFrame(body, three);
    let seen = Date.now(), ready = false, flood = 0, floodAt = 0, paused = false, off = 0, over = false;
    const inner = () => { try { return el.contentWindow && el.contentWindow[0]; } catch { return null; } };
    const tell = (type) => { const w = inner(); if (w) w.postMessage({ plancia: 'viewer', type }, '*'); };
    function end(why, bad) {
      if (over) return;
      over = true; clearInterval(timer); clearTimeout(off); window.removeEventListener('message', hear);
      el.remove(); stopped(why, bad);
    }
    function beat() {
      if (paused) return;
      const quiet = Date.now() - seen;
      if (quiet > SILENT_STOP) return end(ready ? 'Il contenuto non rispondeva più ed è stato fermato.' : 'Il contenuto non è riuscito a partire entro venti secondi.', true);
      if (quiet > SILENT_WARN) say('L’anteprima non risponde. Se resta bloccata si ferma da sola.', true);
      tell('ping');
    }
    function hear(ev) {
      if (!ev.source || ev.source !== inner() || !ev.data || ev.data.plancia !== 'viewer') return;
      const t = Date.now(); if (t - floodAt > 1000) { floodAt = t; flood = 0; }
      if (++flood > 400) return end('Il contenuto inviava troppi messaggi ed è stato fermato.', true);
      const { type } = ev.data, text = typeof ev.data.text === 'string' ? ev.data.text.slice(0, 600) : '';
      seen = t;
      if (type === 'ready') { ready = true; if (paused) tell('pause'); }
      if (type === 'ready' || type === 'pong') { if (ready) say('In esecuzione, isolata e senza rete'); } else if (flood <= 60 && ['log', 'warn', 'error'].includes(type)) note(text, type);
    }
    const timer = setInterval(beat, 2000);
    window.addEventListener('message', hear);
    host.replaceChildren(el); el.focus();
    return {
      stop: end,
      show(on) { // in pausa quando la scheda non si vede
        if (!on && !paused) {
          paused = true; tell('pause');
          off = setTimeout(() => end('Si è fermata perché la scheda è rimasta nascosta per un minuto.'), FRAME_HIDDEN_MS);
        } else if (on && paused) { paused = false; seen = Date.now(); clearTimeout(off); tell('resume'); }
      },
    };
  }
  function log(text, type) {
    const el = ui.log, end = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
    el.append(node('div', type === 'error' ? 'bad' : type === 'warn' ? 'warn' : '', text));
    while (el.childElementCount > 200) el.firstElementChild.remove();
    if (end) el.scrollTop = el.scrollHeight;
  }
  function threeSources() {
    if (!threeText) {
      const get = (n) => fetch('/vendor/' + n).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
      threeText = Promise.all([get('three.core.js'), get('three.module.js')]).then(([a, b]) => bundleThree(a, b), () => fail('La copia locale di Three.js non è disponibile.'));
      threeText.catch(() => { threeText = null; });
    }
    return threeText;
  }
  async function start() {
    const d = item(); if (!d || isModel(d.kind) || !readEditor()) return;
    stop(); const id = ++job;
    ui.log.replaceChildren(); ui.run.disabled = true; status('Preparo l’anteprima');
    try {
      const p = prepare(d.kind, d.text), three = p.usesThree ? await threeSources() : null;
      if (id !== job) return;
      for (const s of p.missing) log('Non disponibile senza rete: ' + s, 'warn');
      ui.notice.hidden = true; ui.stop.disabled = false; ui.run.textContent = 'Riavvia'; status('Anteprima avviata');
      run = launch(p.body, three, { host: ui.frame, title, status, log, stopped });
      run.show(visible);
    } catch (e) { if (id === job) { notice('L’anteprima non è partita', e.message, true); status(''); } } finally { if (id === job) ui.run.disabled = false; }
  }
  function stop() { if (run) run.stop(); }
  function stopped(why, bad) {
    run = null; job++;
    ui.stop.disabled = true; ui.run.disabled = false; ui.run.textContent = 'Avvia anteprima';
    notice('Anteprima ferma', why || 'Avviala di nuovo quando vuoi.', bad); status('');
  }

  /* ------------------------------------------------- anteprime in altre schede */
  // Mostra in un elemento qualunque i contenuti trovati in una risposta. I modelli 3D si
  // disegnano subito, perché sono solo numeri; il codice aspetta sempre il pulsante di avvio.
  function embed(host, text, name) {
    const found = scan(text);
    if (!found.length) return null;
    const el = node('div', 'vw-embed'), stage = node('div', 'vw-embed-stage'), pad = node('div', 'vw-pad'), frameEl = node('div', 'vw-frame'), note = node('div', 'vw-notice');
    const bar = node('div', 'vw-embed-bar'), info = node('small'), dl = node('dl', 'vw-embed-facts'), msgs = node('div', 'vw-embed-log');
    const button = (label, cls, fn) => { const b = node('button', 'btn sm ' + cls, label); b.type = 'button'; b.addEventListener('click', fn); return b; };
    let cur = null, on = true, dead = false, turn = 0, live = null, three = null;
    info.setAttribute('role', 'status'); msgs.setAttribute('role', 'log'); msgs.setAttribute('aria-label', 'Messaggi della scena');
    pad.tabIndex = 0; pad.setAttribute('role', 'application'); pad.setAttribute('aria-label', 'Modello 3D: frecce per ruotare, più e meno per lo zoom, zero per inquadrare');
    const say = (t, bad) => { if (info.textContent !== t) info.textContent = t; info.classList.toggle('bad', !!bad); };
    const tell = (head, body, bad, action) => { note.replaceChildren(node('b', '', head), node('p', '', body), ...(action ? [action] : [])); note.classList.toggle('bad', !!bad); note.hidden = false; };

    const pick = node('select'); pick.setAttribute('aria-label', 'Contenuto da mostrare'); pick.hidden = found.length < 2;
    pick.append(...found.map((b, i) => { const o = node('option', '', `${i + 1}. ${b.label || b.name}`); o.value = i; return o; }));
    const go = button('Avvia', 'primary', play), end = button('Ferma', 'danger', () => { if (live) live.stop(); go.focus(); });
    const wires = button('Fili', '', () => { if (three) three.wires(wires.getAttribute('aria-pressed') !== 'true'); }), fit = button('Inquadra', '', () => { if (three) three.reset(); });
    const full = button('Schermo intero', 'ghost', () => stage.requestFullscreen().catch(() => toast('Schermo intero non disponibile', true)));
    pick.addEventListener('change', () => open(+pick.value));
    bar.append(pick, go, end, wires, fit, full, info);
    stage.append(pad, frameEl, note); el.append(stage, bar, dl, msgs); host.append(el);

    function clear() { turn++; if (live) live.stop(); if (three) { three.free(); three = null; } pad.hidden = true; dl.replaceChildren(); dl.hidden = true; msgs.replaceChildren(); msgs.hidden = true; say(''); }
    function idle() { go.hidden = false; go.disabled = false; end.hidden = true; }
    function open(i) {
      clear(); cur = found[i];
      for (const b of [wires, fit]) b.hidden = !cur.model;
      go.hidden = end.hidden = true; full.hidden = false;
      if (cur.model) return drawModel();
      idle();
      tell(`${cur.name === 'Pagina' ? 'Pagina' : 'Scena ' + cur.name} pronta`, 'È codice scritto dal modello: parte solo quando premi Avvia, in un riquadro isolato e senza rete.');
    }
    async function drawModel() {
      const id = turn;
      tell('Leggo il modello', '');
      try {
        await threeModule(); if (dead || id !== turn) return;
        const m = parse(cur.kind, cur.text), s = measure(m), [rows, warns] = facts(m, s);
        pad.hidden = false; note.hidden = true;
        three = stage3d(pad, m, s, cur.kind === 'stl', (why) => { pad.hidden = true; tell('La grafica 3D non è disponibile', why, true); }, (w) => wires.setAttribute('aria-pressed', String(w)));
        if (on) three.draw();
        dl.replaceChildren(...rows, ...warns); dl.hidden = false; say(`${cur.name}. Trascina per ruotare; fai clic e usa la rotella per lo zoom.`);
      } catch (e) { if (!dead && id === turn) { pad.hidden = true; wires.hidden = fit.hidden = full.hidden = true; tell('Non riesco a mostrare il modello', e.message, true); } }
    }
    async function play() {
      if (dead || live || cur.model) return;
      const id = ++turn; go.disabled = true; msgs.replaceChildren(); msgs.hidden = true; say('Preparo l’anteprima');
      const write = (t, type) => { if (type === 'log') return; msgs.hidden = false; msgs.append(node('div', type === 'error' ? 'bad' : 'warn', t)); while (msgs.childElementCount > 40) msgs.firstElementChild.remove(); };
      try {
        const p = prepare(cur.kind, cur.text), src = p.usesThree ? await threeSources() : null;
        if (dead || id !== turn) return;
        for (const x of p.missing) write('Non disponibile senza rete: ' + x, 'warn');
        note.hidden = true; go.hidden = true; end.hidden = false; say('Anteprima avviata');
        live = launch(p.body, src, { host: frameEl, title: name, status: say, log: write, stopped(why, bad) { live = null; turn++; idle(); say(''); tell('Anteprima ferma', why || 'Avviala di nuovo quando vuoi.', bad); } });
        live.show(on);
      } catch (e) { if (!dead && id === turn) { idle(); say(''); tell('L’anteprima non è partita', e.message, true); } }
    }
    open(0);
    return {
      el,
      get running() { return !!live; },
      halt() { if (live) live.stop('Si è fermata perché l’elenco è stato aggiornato.'); },
      show(v) { if (v === on) return; on = v; if (live) live.show(v); if (three) { if (v) three.draw(); else three.sleep(); } },
      destroy() { if (dead) return; clear(); dead = true; el.remove(); },
    };
  }
  // Scena minima per un modello: si ridisegna solo quando cambia qualcosa.
  function stage3d(pad, m, s, zup, failed, onWire) {
    const [sc, group, cam] = makeScene(), x = makeMeshes(m, s), orb = new Orbit(cam, pad);
    let r = null, ask = 0, awake = true;
    tint(x, m.parts.length > 1);
    group.add(x.solidMesh, x.wireMesh); group.rotation.x = zup ? -Math.PI / 2 : 0; group.updateMatrixWorld(true);
    const { center, radius } = boundsOf(x.solidMesh);
    const lose = (ev) => { ev.preventDefault(); sleep(); failed('La scheda video ha interrotto il disegno. Chiudi e riapri l’anteprima.'); };
    function sleep() { awake = false; cancelAnimationFrame(ask); ask = 0; if (r) { const old = r; r = null; dropRenderer(old, lose); } }
    function draw() { awake = true; if (!ask) ask = requestAnimationFrame(paintNow); }
    function paintNow() {
      ask = 0;
      const w = pad.clientWidth, h = pad.clientHeight; if (!awake || !w || !h) return;
      try {
        if (!r) { r = makeRenderer(lose); pad.replaceChildren(r.domElement); }
        fitRenderer(r, cam, w, h); r.render(sc, cam);
      } catch (e) { sleep(); failed('La scheda video non ha accettato il disegno.'); }
    }
    const wires = (v) => { x.wireMesh.visible = v; x.wire.color.set(0x0b111c); onWire(v); draw(); }, reset = () => { frameOn(cam, orb, pad, center, radius, 'iso'); draw(); };
    // La rotella scorre la pagina finché non si fa clic sul modello.
    orb.enableZoom = false;
    const focus = () => { orb.enableZoom = true; }, blur = () => { orb.enableZoom = false; }, grab = () => pad.focus({ preventScroll: true });
    const keys = (ev) => { const z = orb.enableZoom; orb.enableZoom = true; padKeys(ev, orb, reset); orb.enableZoom = z; };
    const on = { focus, blur, pointerdown: grab, dblclick: reset, keydown: keys };
    for (const k in on) pad.addEventListener(k, on[k]);
    orb.addEventListener('change', () => { if (awake) draw(); });
    const size = new ResizeObserver(() => { if (awake) draw(); }); size.observe(pad);
    wires(false); reset();
    return { draw, sleep, wires, reset, free() { sleep(); size.disconnect(); orb.dispose(); for (const k in on) pad.removeEventListener(k, on[k]); dropMeshes(x); } };
  }

  /* --------------------------------------------------------------- contenuti */
  function show(list, name) {
    items = list; title = String(name || 'Senza titolo').slice(0, 120);
    ui.picker.replaceChildren(...items.map((b, i) => { const o = node('option', '', `${i + 1}. ${b.label || KINDS[b.kind]}`); o.value = i; return o; }));
    ui.picker.hidden = items.length < 2;
    select(0);
  }
  function select(i) {
    stop(); job++; at = i;
    const d = item(), code = !!d && !isModel(d.kind), big = !!d && (!!d.buffer || d.text.length > MAX_EDIT);
    ui.title.textContent = d ? title : 'Nessun contenuto aperto';
    if (d) ui.kind.value = d.kind;
    ui.code.value = big ? (d.buffer ? 'File binario: il contenuto non si può modificare qui.' : 'File troppo grande per essere modificato qui.') : d ? d.text : '';
    ui.code.readOnly = big; ui.kind.disabled = !d || big; ui.copy.disabled = !!d && !!d.buffer; ui.save.disabled = !d; ui.full.hidden = !d;
    ui.apply.hidden = code; ui.apply.textContent = d ? 'Aggiorna il modello' : 'Mostra';
    ui.runbar.hidden = !code; ui.logCard.hidden = !code; ui.run.disabled = false; ui.log.replaceChildren();
    ui.help.textContent = !d ? '' : code ? 'Per i giochi da tastiera fai prima clic nel riquadro. Cambiando scheda l’anteprima va in pausa.' : 'Trascina per ruotare, Maiusc e trascina per spostare, rotella per lo zoom. Da tastiera: frecce, più e meno, zero per inquadrare.';
    if (d && !code) return showModel();
    if (T) clearModel();
    releaseGpu();
    ui.pad.hidden = true; ui.tools.hidden = true; ui.statsCard.hidden = true;
    status(d ? KINDS[d.kind] : '');
    if (d) notice('Pronto da provare', 'Controlla il sorgente, poi avvia l’anteprima. Finché non lo fai, il codice resta semplice testo.');
    else notice('Trascina qui un file', 'OBJ, STL, JSON, HTML o JavaScript. Puoi anche incollare il sorgente o partire da un esempio.');
  }
  function readEditor() { // porta nel contenuto attuale ciò che è scritto nell'editor
    const d = item(); if (!d) return false;
    if (!ui.code.readOnly) d.text = ui.code.value;
    if (!d.buffer && !d.text.trim()) { toast('Il sorgente è vuoto', true); return false; }
    return true;
  }
  function apply() {
    if (item()) { if (!readEditor()) return; if (isModel(item().kind)) showModel(); else start(); return; }
    if (!ui.code.value.trim()) return toast('Il sorgente è vuoto', true);
    openText(ui.code.value, 'Contenuto incollato');
  }
  function openText(text, name) {
    const list = extract(String(text ?? ''));
    if (!list.length) { toast('Qui non c’è un modello 3D né una pagina da mostrare', true); return false; }
    show(list, name); return true;
  }
  async function openFile(f) {
    if (!f) return;
    if (f.size > MAX_FILE) return toast('Il file è troppo grande: il massimo è 60 MB', true);
    const ext = (f.name.split('.').pop() || '').toLowerCase(), kind = ['obj', 'stl', 'json', 'html', 'htm', 'js', 'mjs'].includes(ext) ? LANG[ext] : null;
    if (!kind) return toast('Formato non supportato. Usa OBJ, STL, JSON, HTML o JavaScript', true);
    try {
      const buffer = await f.arrayBuffer();
      show([kind === 'stl' && !asciiStl(buffer) ? { kind, text: '', buffer } : { kind, text: new TextDecoder().decode(buffer) }], f.name);
    } catch (e) { console.error('[plancia] visore:', e); toast('Non riesco a leggere il file', true); }
  }
  function save() {
    const d = item(); if (!d || !readEditor()) return;
    const a = node('a'), url = URL.createObjectURL(new Blob([d.buffer || d.text], { type: 'application/octet-stream' }));
    const base = title.replace(/\.(obj|stl|json|html?|m?js)$/i, '').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 60) || 'contenuto';
    a.href = url; a.download = base + '.' + d.kind; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function refresh() {
    const now = tabOn && !document.hidden;
    if (now === visible) return;
    visible = now; if (run) run.show(visible);
    if (visible) { clearTimeout(releaseT); releaseT = 0; lastT = performance.now(); draw(); } else {
      halt();
      if (renderer) releaseT = setTimeout(releaseGpu, RELEASE_MS);
    }
  }

  function mount(el) {
    root = el; el.innerHTML = TEMPLATE; ui = {};
    for (const n of el.querySelectorAll('[data-vw]')) ui[n.dataset.vw] = n;
    for (const k in KINDS) { const o = node('option', '', KINDS[k]); o.value = k; ui.kind.append(o); }
    ui.file.addEventListener('click', () => ui.input.click());
    ui.input.addEventListener('change', () => { openFile(ui.input.files[0]); ui.input.value = ''; });
    ui.demo.addEventListener('change', () => { const d = DEMOS[ui.demo.value]; ui.demo.value = ''; if (d) show([d.make()], d.title); });
    ui.picker.addEventListener('change', () => select(+ui.picker.value));
    ui.kind.addEventListener('change', () => {
      const d = item(); if (!d) return;
      if (!ui.code.readOnly) d.text = ui.code.value;
      d.kind = ui.kind.value; delete d.label; delete d.zup;
      ui.picker.options[at].textContent = `${at + 1}. ${KINDS[d.kind]}`; select(at);
    });
    ui.run.addEventListener('click', start);
    ui.stop.addEventListener('click', () => { stop(); ui.run.focus(); });
    ui.apply.addEventListener('click', apply); ui.save.addEventListener('click', save);
    ui.code.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); apply(); } });
    ui.copy.addEventListener('click', () => { const d = item(); navigator.clipboard.writeText(d && ui.code.readOnly ? d.text : ui.code.value).then(() => toast('Copiato'), () => toast('Non riesco a copiare', true)); });
    ui.logClear.addEventListener('click', () => ui.log.replaceChildren());
    ui.full.addEventListener('click', () => ui.stage.requestFullscreen().catch(() => toast('Schermo intero non disponibile', true)));
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-look], [data-view]'); if (!b) return;
      if (b.dataset.look) setLook(b.dataset.look); else viewFrom(b.dataset.view);
    });
    ui.spin.addEventListener('change', () => { lastT = performance.now(); draw(); });
    ui.grid.addEventListener('change', () => { if (grid) grid.visible = ui.grid.checked; draw(); });
    ui.zup.addEventListener('change', () => { if (item()) item().zup = ui.zup.checked; orient(); });
    ui.parts.addEventListener('change', () => { if (model) paintParts(); });
    ui.pad.addEventListener('dblclick', () => viewFrom('iso'));
    ui.pad.addEventListener('pointerdown', () => ui.pad.focus({ preventScroll: true }));
    ui.pad.addEventListener('keydown', (ev) => padKeys(ev, orbit, () => viewFrom('iso')));
    ui.back.addEventListener('click', () => { stop(); if (typeof window.planciaGo === 'function') window.planciaGo(origin); });
    const files = (ev) => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
    el.addEventListener('dragover', (ev) => { if (files(ev)) { ev.preventDefault(); ui.stage.classList.add('drop'); } });
    el.addEventListener('dragleave', (ev) => { if (!el.contains(ev.relatedTarget)) ui.stage.classList.remove('drop'); });
    el.addEventListener('drop', (ev) => { if (files(ev)) { ev.preventDefault(); ui.stage.classList.remove('drop'); openFile(ev.dataTransfer.files[0]); } });
    document.addEventListener('visibilitychange', refresh);
    new ResizeObserver(draw).observe(ui.pad);
    select(0);
  }
  // La scheda di provenienza: il pulsante in alto riporta lì, con lo stesso scorrimento.
  let origin = '';
  function comeFrom() {
    const v = document.querySelector('.view.on'), id = v ? v.id.replace(/^view-/, '') : '';
    if (!id || id === 'viewer' || id === origin) return;
    origin = id; ui.back.hidden = false; ui.back.textContent = '← Torna a ' + (v.getAttribute('aria-label') || id);
  }
  function update(_state, on) { tabOn = !!on; if (root) { if (!on) comeFrom(); refresh(); } }
  // Usata da Chat e Benchmark: mostra il contenuto, senza mai eseguirlo da sola.
  function open(text, name) {
    if (!root) return false;
    comeFrom();
    const ok = openText(text, name);
    if (ok && typeof window.planciaGo === 'function') window.planciaGo('viewer');
    return ok;
  }
  window.PlanciaViewer = { mount, update, open, scan, embed };
})();
