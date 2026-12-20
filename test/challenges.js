'use strict';
// Ricalcola i risultati attesi delle prove avanzate: `node test/challenges.js`.
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { prompts } = require('../server/challenges');
const get = (id) => prompts.find((p) => p.id === 'adv-' + id);
const block = (id, lang) => new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n```').exec(get(id).text)[1];
const has = (id, ...parts) => { for (const s of parts) assert.ok(get(id).check.includes(s), `${id}: «${s}»`); };

function shape() {
  assert.ok(prompts.length >= 10);
  assert.equal(new Set(prompts.map((p) => p.id)).size, prompts.length);
  assert.equal(new Set(prompts.map((p) => p.name)).size, prompts.length);
  for (const p of prompts) {
    assert.deepEqual(Object.keys(p).sort(), ['category', 'check', 'id', 'name', 'text']);
    assert.match(p.id, /^adv-[a-z0-9-]{1,60}$/);
    assert.ok(p.name.length <= 120 && p.category.length <= 40, p.id);
    assert.ok(p.text.length > 400 && p.text.length < 60000, p.id);
    assert.ok(p.check.length > 80 && p.check.length < 12000, p.id);
  }
  for (const k of ['debugging', 'SQL', 'Three.js', 'OBJ e STL', 'più vincoli']) assert.ok(prompts.some((p) => p.category === 'Avanzate: ' + k), k);
}

function cache() {
  const Buggy = new Function(block('debug-cache', 'js') + '\nreturn Cache;')();
  class Fixed {
    constructor(max, ttl, now) { Object.assign(this, { max, ttl, now, m: new Map() }); }
    live(e) { return this.now() - e.t < this.ttl; }
    get(k) {
      const e = this.m.get(k);
      this.m.delete(k);
      if (!e || !this.live(e)) return undefined;
      this.m.set(k, e);
      return e.v;
    }
    set(k, v) {
      this.m.delete(k);
      if (this.m.size >= this.max) for (const [x, e] of this.m) if (!this.live(e)) this.m.delete(x);
      if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value);
      this.m.set(k, { v, t: this.now() });
    }
  }
  const steps = [...get('debug-cache').text.matchAll(/t=(\d+) (get|set) (\w)(?: (\d+))?/g)];
  assert.equal(steps.length, 10);
  const play = (C) => {
    let t = 0; const c = new C(2, 100, () => t), out = [];
    for (const [, at, op, k, v] of steps) { t = +at; if (op === 'set') c.set(k, +v); else out.push(String(c.get(k))); }
    return out.join(', ');
  };
  has('debug-cache', `originale: ${play(Buggy)}\n`, `corretta: ${play(Fixed)}\n`);
}

async function pool() {
  const buggy = new Function(block('debug-concorrenza', 'js') + '\nreturn mappa;')();
  const r = await buggy([1, 2, 3], 2, async (x) => x), now = [...r];
  await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual(now, [1, 1]); assert.ok(r.length > now.length);
  has('debug-concorrenza', `contiene ${now.length} elementi, entrambi 1`);
  const free = [0, 0], spans = [40, 10, 20, 15].map((d) => { const w = free[0] <= free[1] ? 0 : 1, s = free[w]; free[w] = s + d; return `${s}-${s + d}`; });
  has('debug-concorrenza', `primo ${spans[0]}, secondo ${spans[1]}, terzo ${spans[2]}, quarto ${spans[3]}`, `complessiva ${Math.max(...free)} ms`);
}

// Superficie chiusa: ogni spigolo percorso una volta per verso. Restituisce conteggi, area e volume.
function solid(V, Q) {
  const edges = new Set(); let vol = 0, area = 0;
  for (const q of Q) {
    q.forEach((a, i) => { const k = a + '>' + q[(i + 1) % q.length]; assert.ok(!edges.has(k), 'spigolo ripetuto ' + k); edges.add(k); });
    for (let i = 1; i < q.length - 1; i++) {
      const [a, b, c] = [q[0], q[i], q[i + 1]].map((x) => V[x]), u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      area += Math.hypot(...n) / 2; vol += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
    }
  }
  for (const k of edges) assert.ok(edges.has(k.split('>').reverse().join('>')), 'spigolo aperto ' + k);
  return { v: V.length, f: Q.length, e: edges.size / 2, area, vol };
}
function mesh() {
  const rows = block('debug-mesh', 'obj').split('\n').map((l) => l.split(' '));
  const V = rows.filter((r) => r[0] === 'v').map((r) => r.slice(1).map(Number)), Q = rows.filter((r) => r[0] === 'f').map((r) => r.slice(1).map((x) => x - 1));
  assert.deepEqual(V[8], V[6]); assert.equal(Math.max(...Q.flat()), 9); assert.throws(() => solid(V, Q.slice(0, 4)));
  const fix = ['1 4 3 2', '2 3 7 6', '3 4 8 7', '4 1 5 8'], quad = (s) => s.split(' ').map((x) => x - 1);
  assert.deepEqual(solid(V.slice(0, 8), [Q[1], Q[2], ...fix.map(quad)]), { v: 8, f: 6, e: 12, area: 52, vol: 24 });
  has('debug-mesh', fix[0], fix[2], fix[3], 'superficie 52, volume 24', 'Spigoli 12');
}
function flange() {
  const prof = [...get('obj-flangia').text.split('Vincoli')[0].matchAll(/\((\d), (\d)\)/g)].map((m) => [+m[1], +m[2]]), n = prof.length, S = 24, V = [], Q = [];
  assert.equal(n, 6);
  for (let s = 0; s < S; s++) for (const [r, y] of prof) V.push([r * Math.cos(s / S * 2 * Math.PI), y, r * Math.sin(s / S * 2 * Math.PI)]);
  for (let s = 0; s < S; s++) for (let i = 0; i < n; i++) { const t = (s + 1) % S, j = (i + 1) % n; Q.push([s * n + i, t * n + i, t * n + j, s * n + j]); }
  const m = solid(V, Q);
  assert.deepEqual([m.v, m.f, m.e, Math.abs(m.vol).toFixed(2)], [144, 144, 288, '65.22']);
  assert.equal(Math.abs(prof.reduce((a, p, i) => { const q = prof[(i + 1) % n]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, 5);
  assert.equal((21 * Math.PI).toFixed(2), '65.97');
  has('obj-flangia', '288 spigoli', 'area della sezione 5', 'volume 65,22', '65,97');
}
// La staffa si misura a cubetti da 5 mm: un conto indipendente dalla triangolazione.
function bracket() {
  const full = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < 8 && z < 4 && (y < 2 || (y < 6 && x < 3)) && !(y < 2 && x >= 4 && x < 6 && z >= 1 && z < 3);
  let vol = 0, area = 0;
  for (let x = 0; x < 8; x++) for (let y = 0; y < 6; y++) for (let z = 0; z < 4; z++) if (full(x, y, z)) {
    vol += 125;
    for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) if (!full(x + a, y + b, z + c)) area += 25;
  }
  assert.deepEqual([vol, area], [13000, 4400]);
  // Un foro passante: V - E + F = 0 ed E = 3F/2, quindi F = 2V = 2 × (12 + 8) = 40.
  has('stl-staffa', '40 triangoli', '4.400 mm²', '13.000 mm³');
}

function sql() {
  const run = (id, query, extra = '') => { const db = new DatabaseSync(':memory:'); db.exec(block(id, 'sql') + extra); return db.prepare(query).all().map((r) => Object.values(r).join(' | ')); };
  const sessions = run('sql-sessioni', `WITH e AS (SELECT DISTINCT utente, istante, unixepoch(istante) s FROM eventi),
    n AS (SELECT *, CASE WHEN s - LAG(s) OVER (PARTITION BY utente ORDER BY s) <= 1800 THEN 0 ELSE 1 END nuova FROM e),
    g AS (SELECT *, SUM(nuova) OVER (PARTITION BY utente ORDER BY s) k FROM n),
    x AS (SELECT utente, k, COUNT(*) c, (MAX(s) - MIN(s)) / 60 d, MIN(istante) da FROM g GROUP BY utente, k),
    r AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY utente ORDER BY d DESC, da) p FROM x)
    SELECT utente, COUNT(*), SUM(c), MAX(d), MAX(CASE WHEN p = 1 THEN da END) FROM r GROUP BY utente ORDER BY utente`);
  assert.equal(sessions.length, 3);
  has('sql-sessioni', sessions.join('\n'));
  const sold = `WITH a AS (SELECT *, SUM(pezzi) OVER (PARTITION BY articolo ORDER BY giorno, id) fine FROM acquisti),
      v AS (SELECT *, SUM(pezzi) OVER (PARTITION BY articolo ORDER BY giorno, id) fine FROM vendite)
    SELECT v.id, v.articolo, v.pezzi, SUM((min(a.fine, v.fine) - max(a.fine - a.pezzi, v.fine - v.pezzi)) * a.costo)
    FROM v JOIN a ON a.articolo = v.articolo AND a.fine > v.fine - v.pezzi AND a.fine - a.pezzi < v.fine GROUP BY v.id ORDER BY v.id`;
  const left = `WITH a AS (SELECT *, SUM(pezzi) OVER (PARTITION BY articolo ORDER BY giorno, id) fine FROM acquisti),
      t AS (SELECT articolo, SUM(pezzi) p FROM vendite GROUP BY articolo),
      r AS (SELECT a.articolo, a.costo, max(0, min(a.pezzi, a.fine - COALESCE(t.p, 0))) q FROM a LEFT JOIN t ON t.articolo = a.articolo)
    SELECT articolo, SUM(q), SUM(q * costo) FROM r GROUP BY articolo ORDER BY articolo`;
  has('sql-fifo', run('sql-fifo', sold).join('\n'), run('sql-fifo', left).join('\n'), '43000 + 15000 = 58000', '7800 + 4200 = 12000');
  assert.ok(run('sql-fifo', left, "INSERT INTO acquisti VALUES (6,'2026-01-08','RONDELLA',10,5);").includes('RONDELLA | 10 | 50'));
}

function three() {
  const z = [24, 12, 36], rpm = [10, -10 * z[0] / z[1], 10 * z[0] / z[2]], r = z.map((n) => 0.25 * n / 2);
  assert.deepEqual(r, [3, 1.5, 4.5]); assert.deepEqual([r[0] + r[1], r[0] + 2 * r[1] + r[2]], [4.5, 10.5]);
  assert.deepEqual(rpm.map((v) => (Math.round(v * 6 * 3 * 1e6) / 1e6 + 3600) % 360), [180, 0, 120]);
  const it = (v) => (Math.abs(v) < 5e-9 ? 0 : v).toFixed(2).replace('.', ',');
  const ik = (x, y) => {
    const d = Math.hypot(x, y), R = Math.min(5, Math.max(1, d)), dir = d ? Math.atan2(y, x) : 0;
    const q2 = -Math.acos(Math.max(-1, Math.min(1, (R * R - 13) / 12))), q1 = dir - Math.atan2(2 * Math.sin(q2), 3 + 2 * Math.cos(q2));
    assert.ok(Math.hypot(3 * Math.cos(q1) + 2 * Math.cos(q1 + q2) - R * Math.cos(dir), 3 * Math.sin(q1) + 2 * Math.sin(q1 + q2) - R * Math.sin(dir)) < 1e-9);
    return [q1, q2].map((q) => it(q * 180 / Math.PI)).join(' e ');
  };
  for (const [label, x, y] of [['3, 2', 3, 2], ['0, 4', 0, 4], ['6, 0', 6, 0], ['0,5, 0', 0.5, 0]]) has('three-braccio', `(${label}): ${ik(x, y)}`);
}

function shifts() {
  const N = ['Ada', 'Bruno', 'Carla', 'Dario', 'Elena', 'Fabio', 'Gina', 'Hugo'], day = (s) => s >> 1, pm = (s) => s & 1;
  const rules = [(p) => day(p.Ada) < day(p.Bruno), (p) => !pm(p.Carla) && day(p.Carla) > 0, (p) => day(p.Dario) === day(p.Elena), (p) => pm(p.Fabio), (p) => day(p.Gina) === day(p.Fabio) + 1,
    (p) => pm(p.Hugo) !== pm(p.Bruno), (p) => pm(p.Elena), (p) => day(p.Hugo) > 0 && day(p.Hugo) < 3, (p) => day(p.Carla) < day(p.Dario), (p) => day(p.Bruno) < day(p.Carla)];
  const nine = [];
  (function go(i, used, p) {
    if (i === N.length) { if (rules.slice(0, 9).every((r) => r(p))) nine.push({ ...p }); return; }
    for (let s = 0; s < 8; s++) if (!(used >> s & 1)) { p[N[i]] = s; go(i + 1, used | 1 << s, p); }
  })(0, 0, {});
  const one = nine.filter(rules[9]), DAYS = ['lunedì', 'martedì', 'mercoledì', 'giovedì'], slot = (s) => `${DAYS[day(s)]} ${pm(s) ? 'pomeriggio' : 'mattina'}`;
  assert.deepEqual([nine.length, one.length], [4, 1]);
  const who = (s) => N.find((n) => one[0][n] === s);
  has('vincoli-turni', 'le soluzioni sono 4', ...DAYS.map((d, i) => `${d}: ${who(i * 2)} mattina, ${who(i * 2 + 1)} pomeriggio`));
  for (const p of nine) if (p !== one[0]) {
    for (const n of ['Ada', 'Fabio', 'Gina', 'Dario', 'Elena']) assert.equal(p[n], one[0][n]);
    assert.ok(get('vincoli-turni').check.split('\n').some((l) => ['Bruno', 'Carla', 'Hugo'].every((n) => l.includes(`${n} ${slot(p[n])}`))), JSON.stringify(p));
  }
}

function workshop() {
  const jobs = {}, { text, check } = get('vincoli-officina');
  for (const [, k, d, after, men, lift] of text.matchAll(/^\| ([A-G]) \| (\d) \| ([^|]+) \| (\d) \| (sì|no) \|$/gm)) jobs[k] = { d: +d, after: after.match(/\b[A-G]\b/g) || [], men: +men, lift: lift === 'sì' ? 1 : 0 };
  const K = Object.keys(jobs), sum = (a, f) => a.reduce((x, k) => x + jobs[k][f], 0);
  assert.equal(K.length, 7);
  const best = (men, lifts) => {
    let top = 99;
    (function go(t, at) {
      if (K.every((k) => at[k] != null)) { top = Math.min(top, Math.max(...K.map((k) => at[k] + jobs[k].d))); return; }
      if (t >= top - 1 || t > 25) return;
      const on = K.filter((k) => at[k] != null && at[k] + jobs[k].d > t), can = K.filter((k) => at[k] == null && jobs[k].after.every((p) => at[p] != null && at[p] + jobs[p].d <= t));
      for (let m = (1 << can.length) - 1; m >= 0; m--) {
        const add = can.filter((_, i) => m >> i & 1), now = [...on, ...add];
        if (sum(now, 'men') <= men && sum(now, 'lift') <= lifts) go(t + 1, { ...at, ...Object.fromEntries(add.map((k) => [k, t])) });
      }
    })(0, {});
    return top;
  };
  const top = best(2, 1);
  has('vincoli-officina', `Durata minima: ${top} ore`, `Con due ponti: ${best(2, 2)} ore`, `Con tre tecnici e un ponte: ${best(3, 1)} ore`);
  const at = Object.fromEntries([...check.split('Un piano valido: ')[1].split('.')[0].matchAll(/([A-G]) (\d+)/g)].map((m) => [m[1], +m[2]]));
  for (let t = 0; t < top; t++) { const on = K.filter((k) => at[k] <= t && t < at[k] + jobs[k].d); assert.ok(sum(on, 'men') <= 2 && sum(on, 'lift') <= 1); }
  for (const k of K) for (const p of jobs[k].after) assert.ok(at[p] + jobs[p].d <= at[k]);
  assert.equal(Math.max(...K.map((k) => at[k] + jobs[k].d)), top);
}

function projects() {
  const list = [...get('vincoli-portafoglio').text.matchAll(/^\| ([A-H]) \| (\d+) \| (\d+) \|$/gm)].map((m) => [m[1], +m[2], +m[3]]);
  assert.equal(list.length, 8);
  const rank = (extra = 0) => {
    const out = [];
    for (let m = 0; m < 256; m++) {
      const s = list.filter((_, i) => m >> i & 1), h = (k) => s.some((x) => x[0] === k), cost = s.reduce((a, x) => a + x[1], 0) + (h('E') ? extra : 0);
      if (cost <= 50 && (!h('C') || h('G')) && (!h('F') || h('D')) && !(h('A') && h('F')) && (h('B') || h('H'))) out.push([s.reduce((a, x) => a + x[2], 0), cost, s.map((x) => x[0]).join(', ')]);
    }
    const top = [...new Set(out.map((x) => x[0]))].sort((a, b) => b - a);
    return top.slice(0, 2).map((v) => out.filter((x) => x[0] === v).sort((a, b) => (a[2] < b[2] ? -1 : 1)));
  };
  const [first, second] = rank();
  assert.equal(first.length, 1); assert.equal(second.length, 2);
  has('vincoli-portafoglio', `${first[0][2]}: costo ${first[0][1]}, valore ${first[0][0]}`, `Secondo valore: ${second[0][0]}`, ...second.map((x) => `${x[2]} (costo ${x[1]})`));
  assert.deepEqual(rank(1)[0], second);
}

(async () => {
  shape(); cache(); await pool(); mesh(); flange(); bracket(); sql(); three(); shifts(); workshop(); projects();
  console.log(`${prompts.length} prove avanzate verificate`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
