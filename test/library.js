'use strict';
// Prove della Libreria su una cartella dati temporanea: `node test/library.js`.
// Ricalcola anche i risultati attesi dichiarati negli esempi.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plancia-library-'));
process.env.PLANCIA_DATA = tmp;
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const lib = require('../server/library');
assert.equal(path.dirname(lib.FILE), tmp);
const call = (r, b) => lib.routes[r](b);
const bad = (p, re) => assert.rejects(p, (e) => { assert.match(e.message, re); return true; });
const ex = (id) => [...lib.EXAMPLES.prompts, ...lib.EXAMPLES.skills].find((x) => x.id === id);

async function crud() {
  const first = await call('GET /api/library');
  assert.ok(first.prompts.length >= 10 && first.skills.length >= 6);
  assert.equal(fs.existsSync(lib.FILE), false, 'la lettura non scrive');
  for (const x of [...first.prompts, ...first.skills]) for (const k of ['id', 'name', 'text', 'category', 'check']) assert.equal(typeof x[k], 'string');
  for (const x of first.prompts) assert.ok(x.check.length > 80, x.id);
  const ids = [...first.prompts, ...first.skills].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);

  const { item } = await call('POST /api/library/save', { kind: 'prompts', item: { name: '  My\n prompt ', text: '\r\n  <b>uno</b>\r\ndue\n\n', category: '' } });
  assert.deepEqual([item.name, item.text, item.category], ['My prompt', '  <b>uno</b>\ndue', 'Uncategorized']);
  assert.equal(lib.get().prompts[0].id, item.id);
  await call('POST /api/library/save', { kind: 'prompts', item: { ...item, text: 'tre' } });
  assert.equal(JSON.parse(fs.readFileSync(lib.FILE, 'utf8')).prompts[0].text, 'tre');
  const c1 = (await call('POST /api/library/duplicate', { kind: 'prompts', id: item.id })).item;
  const c2 = (await call('POST /api/library/duplicate', { kind: 'prompts', id: c1.id })).item;
  assert.deepEqual([c1.name, c2.name], ['My prompt (copy)', 'My prompt (copy 2)']);

  // Le copie già salvate con il suffisso italiano non lo accumulano.
  const old = (await call('POST /api/library/save', { kind: 'prompts', item: { name: 'Vecchio (copia 2)', text: 't' } })).item;
  assert.equal((await call('POST /api/library/duplicate', { kind: 'prompts', id: old.id })).item.name, 'Vecchio (copy)');

  const victim = first.skills[0].id;
  await call('POST /api/library/delete', { kind: 'skills', id: victim });
  assert.ok(!lib.get().skills.some((x) => x.id === victim), 'un esempio eliminato non torna da solo');
  await call('POST /api/library/save', { kind: 'skills', item: { ...first.skills[1], text: 'mia versione' } });
  assert.deepEqual(await call('POST /api/library/restore', {}), { added: 1 });
  assert.equal(lib.get().skills.find((x) => x.id === first.skills[1].id).text, 'mia versione');

  const before = fs.readFileSync(lib.FILE, 'utf8');
  const ok = { name: 'n', text: 't' };
  await bad(call('POST /api/library/save', { kind: '__proto__', item: ok }), /Unknown/);
  await bad(call('POST /api/library/save', null), /Unknown/);
  await bad(call('POST /api/library/save', { kind: 'prompts', item: { ...ok, id: 'nope' } }), /no longer exists/);
  await bad(call('POST /api/library/save', { kind: 'prompts', item: { ...ok, name: ' ' } }), /required/);
  await bad(call('POST /api/library/save', { kind: 'prompts', item: { ...ok, text: 'x'.repeat(60001) } }), /at most 60,000 characters allowed, this has 60,001/);
  await bad(call('POST /api/library/save', { kind: 'prompts', item: { ...ok, text: 'a\u0000b' } }), /not valid/);
  await bad(call('POST /api/library/save', { kind: 'prompts', item: { ...ok, text: 'ghp_' + 'a'.repeat(36) } }), /access key/);
  assert.equal(fs.readFileSync(lib.FILE, 'utf8'), before, 'un errore non modifica il file');

  // File rovinato: si lavora con gli esempi e, alla prima scrittura, l'originale resta da parte.
  fs.writeFileSync(lib.FILE, '{ rotto');
  assert.ok(lib.get().prompts.length >= 10);
  lib.save('prompts', ok);
  const aside = fs.readdirSync(tmp).filter((f) => f.startsWith('library.illeggibile-'));
  assert.equal(aside.length, 1);
  assert.equal(fs.readFileSync(path.join(tmp, aside[0]), 'utf8'), '{ rotto');
  while (lib.get().skills.length < lib.LIMITS.items) lib.save('skills', ok);
  assert.throws(() => lib.save('skills', ok), /full/);
}

function skillFiles() {
  const before = fs.readFileSync(lib.FILE, 'utf8');
  let r = lib.parseSkill('\uFEFF---\r\nname: "revisore-testi"\r\ndescription: >-\r\n  Rilegge testi\r\n  in italiano.\r\nallowed-tools: Bash\r\n---\r\n# Titolo\r\n\r\nVedi `scripts/x.py`.\r\n', 'SKILL.md');
  assert.deepEqual(r.item, { name: 'revisore-testi', category: 'Imported', text: 'When to use it: Rilegge testi in italiano.\n\n# Titolo\n\nVedi `scripts/x.py`.', check: '' });
  assert.equal(r.warnings.length, 2);
  r = lib.parseSkill('# Solo titolo\ntesto', 'SKILL.md');
  assert.equal(r.item.name, 'Solo titolo'); assert.equal(r.warnings.length, 0);
  assert.equal(lib.parseSkill('testo', 'C:\\x\\note.md').item.name, 'note');
  assert.equal(lib.parseSkill("---\nname: 'l''altra'\ndescription:\n---\ncorpo").item.name, "l'altra");
  assert.throws(() => lib.parseSkill('---\nname: vuota\n---\n'), /instructions/);
  assert.throws(() => lib.parseSkill(' \n'), /required/);
  assert.throws(() => lib.parseSkill('a\u0000b'), /not valid/);
  assert.equal(fs.readFileSync(lib.FILE, 'utf8'), before, 'leggere un file non salva nulla');
}

// ------------------------------------------------ risultati attesi degli esempi
const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
function slide(g, lamps, s, dir) {
  let [x, y, got] = s;
  const [dx, dy] = DIR[dir];
  while (g[y + dy][x + dx] !== '#') {
    x += dx; y += dy;
    const i = lamps.indexOf(x + ',' + y);
    if (i >= 0) got |= 1 << i;
    if (g[y][x] === 'E' && got === (1 << lamps.length) - 1) return [x, y, got, true];
  }
  return [x, y, got, false];
}

function fox() {
  const { text, check } = ex('es-gioco-volpe');
  const levels = [...text.matchAll(/Level \d\n((?:[#.FLE]+\n)+)/g)].map((m) => m[1].trim().split('\n'));
  const said = [...check.matchAll(/valid solution for level \d is: ([^.]+)\./g)].map((m) => m[1].split(', '));
  const want = /reports (\d+) moves for level 1 and (\d+)/.exec(check).slice(1).map(Number);
  assert.equal(levels.length, 2);
  levels.forEach((g, n) => {
    const lamps = []; let start;
    g.forEach((r, y) => { assert.equal(r.length, 9); [...r].forEach((c, x) => { if (c === 'L') lamps.push(x + ',' + y); if (c === 'F') start = [x, y, 0, false]; }); });
    let front = [start], depth = 0, won = false;
    const seen = new Set([String(start)]);
    while (!won && front.length) {
      depth++;
      const next = [];
      for (const s of front) for (const d of Object.keys(DIR)) { const t = slide(g, lamps, s, d); if (t[3]) won = true; if (!seen.has(String(t))) { seen.add(String(t)); next.push(t); } }
      front = next;
    }
    assert.ok(won); assert.equal(depth, want[n]); assert.equal(said[n].length, want[n]);
    assert.equal(said[n].reduce((s, d) => { assert.equal(s[3], false); return slide(g, lamps, s, d); }, start)[3], true);
  });
}

// Cornice: V - E + F = 0 e volume 12.
function frame() {
  const V = [], Q = [];
  for (const z of [0.5, -0.5]) for (const r of [2, 1]) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) V.push([a * r, b * r, z]);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; Q.push([i, j, 4 + j, 4 + i], [8 + j, 8 + i, 12 + i, 12 + j], [i, 8 + i, 8 + j, j], [4 + i, 4 + j, 12 + j, 12 + i]); }
  const edges = new Set(); let vol = 0;
  for (const q of Q) {
    q.forEach((a, i) => { const k = a + '>' + q[(i + 1) % 4]; assert.ok(!edges.has(k)); edges.add(k); });
    for (const [a, b, c] of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]].map((t) => t.map((i) => V[i]))) vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  assert.deepEqual([V.length, edges.size / 2, Q.length, Math.round(vol * 1e6) / 1e6], [16, 32, 16, 12]);
  assert.match(ex('es-obj-cornice').check, /32 edges[\s\S]*Material volume: 12\./);
}

function coding() {
  const en = (v) => (v / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
  const csv = /```csv\n([\s\S]*?)\n```/.exec(ex('es-codice-ordini').text)[1].split('\n').slice(1).map((l) => [...l.matchAll(/(?:^|;)(?:"((?:[^"]|"")*)"|([^;]*))/g)].map((m) => m[1] ?? m[2]));
  const tot = {}, seen = new Set(); let sum = 0;
  for (const [id, , , cat, ...rest] of csv) {
    const state = rest.pop(), amount = rest.join(';');
    if (state !== 'paid' || seen.has(id) || !amount) continue;
    seen.add(id);
    const v = +amount.replace(/[.,]/g, ''), k = cat.trim().toLowerCase();
    tot[k] = (tot[k] || 0) + v; sum += v;
  }
  const c = ex('es-codice-ordini').check;
  assert.equal(Object.keys(tot).length, 3);
  for (const k of Object.keys(tot)) assert.ok(c.includes(`${k} ${en(tot[k])}`), k);
  assert.ok(c.includes(`Grand total: ${en(sum)}.`)); assert.equal(seen.size, 5);

  // I difetti della funzione da correggere ci sono davvero. Il codice è quello scritto in library.js.
  const src = /```js\n([\s\S]*?)\n```/.exec(ex('es-codice-intervalli').text)[1];
  const buggy = new Function(src + '\nreturn mergeIntervals;')();
  assert.notDeepEqual(buggy([[10, 12], [2, 5], [4, 8]]), [[2, 8], [10, 12]]);
  assert.deepEqual(buggy([[1, 10], [2, 3]]), [[1, 3]]);
  assert.deepEqual(buggy([[1, 3], [3, 6]]), [[1, 3], [3, 6]]);
  assert.deepEqual(buggy([]), [undefined]);
  const input = [[2, 5], [1, 3]]; buggy(input); assert.notDeepEqual(input, [[2, 5], [1, 3]]);

  const dur = (t) => {
    const m = /^\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?\s*$/i.exec(t);
    const n = m && (m[1] || m[2] || m[3]) ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : NaN;
    if (!Number.isSafeInteger(n)) throw new RangeError(t);
    return n;
  };
  const dc = ex('es-codice-durata').check;
  const pairs = [...dc.split('RangeError')[0].matchAll(/"([^"]*)" = (\d+)/g)];
  assert.equal(pairs.length, 6);
  for (const [, t, v] of pairs) assert.equal(dur(t), +v);
  for (const [, t] of /RangeError for: (.*)/.exec(dc)[1].matchAll(/"([^"]*)"/g)) assert.throws(() => dur(t), RangeError);
}

// Le coordinate attese sono i centri degli elementi.
function screen() {
  const { text, check } = ex('es-schermo-rimborso');
  for (const id of ['e2', 'e3', 'e4', 'e5', 'e6', 'e8']) {
    const [x, y, w, hh] = new RegExp(`^${id} \\|.*?\\| (\\d+), (\\d+), (\\d+), (\\d+) \\|`, 'm').exec(text).slice(1).map(Number);
    assert.match(check, new RegExp(`${id}\\b[^;]*?\\(${x + w / 2}, ${y + hh / 2}\\)`), id);
  }
}

function logs() {
  const sec = (t) => t.split(':').reduce((a, b) => a * 60 + +b, 0), ips = {};
  const access = ex('es-log-accessi');
  for (const [, t, r, ip] of access.text.matchAll(/^([\d:]{8}) sshd: (Failed|Accepted) .* from ([\d.]+)$/gm)) { ips[ip] ||= { f: [], ok: 0 }; if (r === 'Failed') ips[ip].f.push(sec(t)); else ips[ip].ok++; }
  assert.equal(Object.keys(ips).length, 4);
  for (const [ip, { f, ok }] of Object.entries(ips)) {
    const rule = f.some((t, i) => i >= 4 && t - f[i - 4] <= 60);
    assert.ok(access.check.includes(`${ip}: ${f.length} / ${ok}, ${ip === '10.0.0.12' ? 'regular activity' : rule ? 'rule triggered' : 'rule not triggered'}`), ip);
  }
  assert.equal(ips['192.0.2.44'].f.at(-1) - ips['192.0.2.44'].f[0], 31);

  const flows = {};
  for (const [, t, from, b] of ex('es-log-traffico').text.matchAll(/^([\d:]{8}),([\w-]+),[\d.]+,\d+,(\d+)$/gm)) { flows[from] ||= { t: [], b: 0 }; flows[from].t.push(sec(t)); flows[from].b += +b; }
  const gap = (n) => flows[n].t.slice(1).map((t, i) => t - flows[n].t[i]);
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const pc = gap('pc-07');
  assert.deepEqual([flows['pc-07'].t.length, flows['pc-07'].b, avg(pc), Math.min(...pc), Math.max(...pc)], [7, 3584, 300, 298, 302]);
  assert.deepEqual([flows['pc-11'].b, ...gap('pc-11'), avg(gap('pc-11'))], [60670, 393, 828, 610.5]);
  assert.deepEqual([flows['srv-time'].b, ...gap('srv-time')], [144, 600, 600]);
}

(async () => {
  await crud(); skillFiles();
  fox(); frame(); coding(); screen(); logs();
  console.log('Library: all tests passed');
})().catch((e) => { console.error(e); process.exitCode = 1; });
