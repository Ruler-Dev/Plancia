'use strict';
const TOKEN = window.PLANCIA_TOKEN;
const $ = (s) => document.querySelector(s);
let S = null;                 // ultimo stato ricevuto
let currentTab = 'panoramica';
const cache = {};             // html già disegnato, per non ridisegnare a vuoto

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 1) => Number(v).toLocaleString('it-IT', { minimumFractionDigits: 0, maximumFractionDigits: d });
const int = (v) => Math.round(v).toLocaleString('it-IT');
const gb = (b) => num(b / 1e9, b >= 1e10 ? 1 : 2) + ' GB';
const ctxLabel = (n) => (n >= 1048576 ? (n / 1048576).toFixed(n % 1048576 ? 1 : 0) + 'M' : Math.round(n / 1024) + 'K');
const dur = (ms) => (ms == null ? '' : ms < 1000 ? Math.round(ms) + ' ms' : ms < 60000 ? num(ms / 1000, 1) + ' s' : ms < 3600000 ? Math.floor(ms / 60000) + ' min ' + Math.round((ms % 60000) / 1000) + ' s' : Math.floor(ms / 3600000) + ' h ' + Math.round((ms % 3600000) / 60000) + ' min');
const durMin = (ms) => (ms < 60000 ? 'meno di 1 min' : ms < 3600000 ? Math.round(ms / 60000) + ' min' : Math.floor(ms / 3600000) + ' h ' + Math.round((ms % 3600000) / 60000) + ' min');
const clock = (t) => new Date(t).toLocaleTimeString('it-IT');
const hhmm = (t) => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const when = (t) => (sameDay(t, Date.now()) ? clock(t) : new Date(t).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }) + ' ' + clock(t));
const baseName = (p) => String(p).split(/[\\/]/).pop();

async function api(path, body, method) {
  const r = await fetch(path, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: { 'x-plancia-token': TOKEN, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Errore ${r.status}`), { field: j.field, status: r.status });
  return j;
}

function toast(text, bad) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = (bad ? '✕ ' : '') + text;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), bad ? 9000 : 4000);
}
const run = (p) => p.catch((e) => toast(e.message, true));

// Mentre un pulsante è premuto il suo riquadro non si ridisegna: altrimenti il clic andrebbe perso.
let pressed = null;
document.addEventListener('mousedown', (ev) => { pressed = ev.target; }, true);
document.addEventListener('mouseup', () => { setTimeout(() => { pressed = null; }, 0); }, true);

function draw(id, html) {
  if (cache[id] === html) return;
  const el = $(id);
  if (!el) return;
  if (pressed && el.contains(pressed) && pressed.closest('button, a, summary, input, select')) return;
  cache[id] = html;
  el.innerHTML = html;
}

// I riquadri <details> aperti restano aperti anche quando la pagina si ridisegna.
const openDetails = new Set();
document.addEventListener('toggle', (ev) => {
  const k = ev.target.dataset && ev.target.dataset.key;
  if (!k) return;
  if (ev.target.open) openDetails.add(k); else openDetails.delete(k);
}, true);
const det = (key) => `data-key="${esc(key)}"${openDetails.has(key) ? ' open' : ''}`;

// ------------------------------------------------------------- stato in parole
// Ogni stato ha un simbolo e un testo: il colore da solo non dice mai nulla.
const STATE = {
  stopped: { icon: '○', word: 'Spento', text: 'Nessun modello è acceso. I programmi che provano a collegarsi ricevono un errore finché non ne avvii uno dalla scheda Modelli.' },
  starting: { icon: '◔', word: 'In caricamento', text: 'Il motore sta leggendo il modello dal disco e lo sta mettendo in memoria. Può durare da pochi secondi a parecchi minuti: nel frattempo i programmi collegati devono aspettare.' },
  ready: { icon: '✓', word: 'Pronto', text: 'Il modello è in memoria e risponde alle richieste dei programmi collegati.' },
  failed: { icon: '✕', word: 'Errore', text: 'L\'avvio non è riuscito, oppure il motore si è chiuso da solo. Il motivo è nei messaggi del motore (scheda Attività).' },
  stopping: { icon: '◌', word: 'In arresto', text: 'Il motore si sta chiudendo e sta liberando la memoria.' },
  external: { icon: '↗', word: 'Acceso fuori da Plancia', text: 'Un modello è stato acceso da un altro programma (per esempio «qwen start»). Plancia lo usa e gli gira le richieste, ma non lo ferma.' },
};
const pill = (st) => `<span class="pill ${st}"><span class="ic" aria-hidden="true">${STATE[st].icon}</span>${esc(STATE[st].word)}</span>`;

// ------------------------------------------------------------------ storico
// Un punto ogni 2 secondi, ultimi 30 minuti. All'apertura lo storico arriva dal
// server (/api/history); poi la pagina lo prosegue con gli stati che riceve.
const H = [];
const STEP = 2000, KEEP = 30 * 60000;
let rangeMin = 15;
try { rangeMin = +localStorage.getItem('plancia.range') || 15; } catch { /* archivio non disponibile */ }
let lastCum = null, lastPt = 0;

function samplePoint() {
  const now = Date.now();
  if (now - lastPt < STEP - 100) return;
  const t = S.proxy.totals;
  // streamTokens: stima dal vivo del proxy. Senza (server non ancora riavviato) restano i totali esatti, che salgono solo a fine risposta.
  const cum = t.streamTokens ?? t.outputTokens;
  const dt = (now - lastPt) / 1000;
  const tok = lastCum == null || dt > 10 ? 0 : Math.max(0, (cum - lastCum) / dt);
  lastCum = cum; lastPt = now;
  H.push({
    t: now, g: S.sys.gpus.map((x) => [x.usedMiB, x.util, x.temp, x.powerW]), ram: S.sys.ram.usedGB,
    dl: S.downloads.reduce((a, d) => a + (d.status === 'running' ? d.speed : 0), 0), tok, act: t.active,
  });
  while (H.length && H[0].t < now - KEEP) H.shift();
}

function niceMax(v, floor = 1) {
  v = Math.max(v, floor);
  const e = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 5, 10]) if (m * e >= v) return m * e;
  return 10 * e;
}

// ------------------------------------------------------------------- grafici
// SVG scritto a mano: una serie per grafico, asse Y da zero, griglia discreta,
// ultimo valore marcato, mirino e fumetto al passaggio del mouse.
const CH = {};                // id -> { o, geo } dell'ultimo disegno
let hover = null;             // { id, t } punto sotto il mouse
const CL = 46, CR = 12, CT = 10, CB = 20;

function chartHtml(id, o, CW) {
  const h = o.h || 132;
  const t1 = Date.now(), t0 = t1 - rangeMin * 60000;
  const pts = o.pts.filter((p) => p[0] >= t0 && p[1] != null && !Number.isNaN(p[1]));
  const peak = pts.reduce((m, p) => Math.max(m, p[1]), 0);
  const yMax = o.yMax || niceMax(Math.max(peak, o.limit || 0) * 1.05, o.floor || 1);
  const x = (t) => CL + ((t - t0) / (t1 - t0)) * (CW - CL - CR);
  const y = (v) => CT + (1 - Math.min(v, yMax) / yMax) * (h - CT - CB);
  const f = (n) => n.toFixed(1);
  const tick = o.tick || ((v) => num(v, v < 10 ? 1 : 0));
  const fillId='trend-'+id;
  let s = `<defs><linearGradient id="${fillId}" x2="0" y2="100%"><stop stop-color="var(--serie)" stop-opacity=".36"/><stop offset="1" stop-color="var(--serie)" stop-opacity=".01"/></linearGradient></defs>`;
  for (const frac of [0, 0.5, 1]) {
    const v = yMax * frac, yy = y(v);
    s += `<line class="grid${frac === 0 ? ' base' : ''}" x1="${CL}" x2="${CW - CR}" y1="${f(yy)}" y2="${f(yy)}"/><text class="ax" x="${CL - 6}" y="${f(yy + 3.5)}" text-anchor="end">${esc(tick(v))}</text>`;
  }
  s += `<text class="ax" x="${CL}" y="${h - 5}">${rangeMin} min fa</text><text class="ax" x="${f((CL + CW - CR) / 2)}" y="${h - 5}" text-anchor="middle">${num(rangeMin / 2, 1)} min fa</text><text class="ax" x="${CW - CR}" y="${h - 5}" text-anchor="end">adesso</text>`;
  if (o.limit) {
    s += `<line class="limit" x1="${CL}" x2="${CW - CR}" y1="${f(y(o.limit))}" y2="${f(y(o.limit))}"/><text class="ax" x="${CW - CR - 2}" y="${f(y(o.limit) - 4)}" text-anchor="end">${esc(o.limitLabel || '')}</text>`;
  }
  if (!pts.length) {
    s += `<text class="ax empty" x="${f((CL + CW - CR) / 2)}" y="${f(h / 2)}" text-anchor="middle">${esc(o.empty || 'Sto raccogliendo i dati…')}</text>`;
  } else if (o.dots) {
    for (const p of pts) s += `<circle class="dotm${p[2] ? ' bad' : ''}" cx="${f(x(p[0]))}" cy="${f(y(p[1]))}" r="4"/>${p[2] ? `<path class="xm" d="M${f(x(p[0]) - 3)} ${f(y(p[1]) - 3)}l6 6m0 -6l-6 6"/>` : ''}`;
  } else {
    // Buchi nei dati (app chiusa, pagina in pausa) spezzano la linea invece di unirla.
    const segs = [];
    let cur = null;
    for (const p of pts) {
      if (!cur || p[0] - cur[cur.length - 1][0] > STEP * 4) segs.push(cur = []);
      cur.push(p);
    }
    const y0 = f(y(0));
    for (const g of segs) {
      let d = '';
      g.forEach((p, i) => {
        if (i === 0) d += `M${f(x(p[0]))} ${f(y(p[1]))}`;
        else d += o.step ? `H${f(x(p[0]))}V${f(y(p[1]))}` : `L${f(x(p[0]))} ${f(y(p[1]))}`;
      });
      s += `<path class="area" style="fill:url(#${fillId});opacity:1" d="${d}L${f(x(g[g.length - 1][0]))} ${y0}L${f(x(g[0][0]))} ${y0}Z"/><path class="line" d="${d}"/>`;
    }
    const last = pts[pts.length - 1];
    s += `<circle class="end" cx="${f(x(last[0]))}" cy="${f(y(last[1]))}" r="3.5"/>`;
  }
  let hp = null;
  if (hover && hover.id === id && pts.length) {
    hp = pts.reduce((a, p) => (Math.abs(p[0] - hover.t) < Math.abs(a[0] - hover.t) ? p : a), pts[0]);
    s += `<line class="cross" x1="${f(x(hp[0]))}" x2="${f(x(hp[0]))}" y1="${CT}" y2="${h - CB}"/><circle class="hov" cx="${f(x(hp[0]))}" cy="${f(y(hp[1]))}" r="4.5"/>`;
  }
  CH[id] = { o, t0, t1, hp, w: CW };
  // Riassunto in parole per chi non vede il grafico.
  let aria = `${o.label}: nessun dato nel periodo.`;
  if (pts.length) {
    const vals = pts.map((p) => p[1]);
    aria = `${o.label}. Ultimi ${rangeMin} minuti: adesso ${o.fmt(vals[vals.length - 1])}, minimo ${o.fmt(Math.min(...vals))}, massimo ${o.fmt(Math.max(...vals))}.`;
  }
  return `<div class="chart" data-chart="${esc(id)}"><svg viewBox="0 0 ${CW} ${h}" role="img" aria-label="${esc(aria)}">${s}</svg></div>`;
}

// Il grafico è largo quanto il suo riquadro (in pixel veri): il testo resta sempre della stessa misura.
function paint(id, o) {
  const el = $('#ch-' + id);
  if (!el) return;
  const w = Math.max(280, Math.min(1400, Math.round(el.clientWidth) || 460));
  draw('#ch-' + id, chartHtml(id, o || CH[id].o, w));
}

function stats(pts, fmt) {
  const t0 = Date.now() - rangeMin * 60000;
  const v = pts.filter((p) => p[0] >= t0 && p[1] != null).map((p) => p[1]);
  if (!v.length) return '';
  return `Min ${fmt(Math.min(...v))}　 Media ${fmt(v.reduce((a, b) => a + b, 0) / v.length)}　 Max ${fmt(Math.max(...v))}`;
}

document.addEventListener('mousemove', (ev) => {
  const el = ev.target.closest && ev.target.closest('.chart');
  const tip = $('#tip');
  if (!el) {
    if (hover) { const id = hover.id; hover = null; tip.hidden = true; if (CH[id]) paint(id); }
    return;
  }
  const id = el.dataset.chart, c = CH[id];
  if (!c) return;
  const r = el.querySelector('svg').getBoundingClientRect();
  const xv = ((ev.clientX - r.left) / r.width) * c.w;
  const t = c.t0 + ((xv - CL) / (c.w - CL - CR)) * (c.t1 - c.t0);
  if (hover && hover.id !== id && CH[hover.id]) { const old = hover.id; hover = null; paint(old); }
  hover = { id, t };
  paint(id);
  const hp = CH[id].hp;
  if (!hp) { tip.hidden = true; return; }
  tip.innerHTML = `<b>${esc(c.o.fmt(hp[1]))}</b><span>${esc(hp[3] || c.o.label)}</span><span>alle ${clock(hp[0])}</span>`;
  tip.hidden = false;
  const w = tip.offsetWidth;
  tip.style.left = Math.min(window.innerWidth - w - 8, ev.clientX + 14) + 'px';
  tip.style.top = Math.max(8, ev.clientY - 14 - tip.offsetHeight) + 'px';
});

function hideTip() { const id = hover && hover.id; hover = null; $('#tip').hidden = true; if (id && CH[id] && $('#ch-' + id)) paint(id); }
document.querySelector('main').addEventListener('scroll', hideTip, { passive: true });
document.addEventListener('mouseleave', hideTip);

function avgDl(ms = 60000) {
  const t0 = Date.now() - ms;
  const v = H.filter((p) => p.t >= t0 && p.dl > 0).map((p) => p.dl);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}

function chartCard(id, title, help) {
  return `<div class="card chartcard"><h3 title="${esc(help.replace(/<[^>]+>/g,''))}">${title}</h3><div class="readout" id="ro-${id}"></div><div id="ch-${id}"></div><div class="substat" id="st-${id}"></div></div>`;
}

function drawCharts() {
  if (!$('#view-panoramica').classList.contains('on')) return;
  const gpus = S.sys.gpus;
  // Lo scheletro cambia solo se cambiano le schede: i valori si aggiornano dentro, pezzo per pezzo.
  let sk = gpus.length ? '' : '<p class="gpu-empty">Nessuna GPU rilevata. Verifica che il driver NVIDIA sia disponibile.</p>';
  gpus.forEach((g, i) => {
    sk += `<div class="card chartcard gpu"><h3><span>GPU ${String(g.index).padStart(2,'0')}</span> ${esc(g.name.replace(/^NVIDIA /i,''))}</h3>
      <div class="readout" id="ro-vram${i}"></div><div id="ch-vram${i}"></div><div class="substat" id="st-vram${i}"></div>
      <div class="readout" id="ro-util${i}"></div><div id="ch-util${i}"></div><div class="substat" id="st-util${i}"></div></div>`;
  });
  sk += chartCard('ram', 'Memoria di sistema (RAM)', 'La memoria del PC. I modelli grandi tengono qui la parte che non entra nelle schede video; se si riempie, tutto rallenta.');
  sk += chartCard('tok', 'Velocità di scrittura del modello', 'Quanti <b>token</b> (pezzetti di parola) al secondo il modello sta generando, sommando tutte le richieste in corso.');
  sk += chartCard('act', 'Richieste in corso', 'Quante domande dei programmi collegati il modello sta servendo in questo momento.');
  sk += chartCard('dl', 'Velocità di download', 'Megabyte al secondo del download in corso. I dettagli sono nella scheda Download.');
  if (cache['#charts'] !== sk) {
    for (const k of Object.keys(cache)) if (/^#(ch|ro|st)-/.test(k)) delete cache[k];
    draw('#charts', sk);
  }
  gpus.forEach((g, i) => {
    const tot = g.totalMiB / 1024, used = g.usedMiB / 1024;
    const fGb = (v) => num(v, 1) + ' GB', fPct = (v) => Math.round(v) + ' %';
    const vp = H.map((p) => [p.t, p.g[i] ? p.g[i][0] / 1024 : null]);
    const up = H.map((p) => [p.t, p.g[i] ? p.g[i][1] : null]);
    const pct = (used / tot) * 100;
    draw('#ro-vram' + i, `<span class="cap">VRAM</span><b>${num(used, 1)} <small>di ${num(tot, 0)} GB</small></b><span class="tag">${Math.round(pct)} % · libera ${num(tot - used, 1)} GB${pct > 95 ? ' · ⚠ quasi piena' : ''}</span>`);
    paint('vram' + i, { pts: vp, yMax: Math.ceil(tot), label: `Memoria video usata, scheda ${g.index}`, fmt: fGb, tick: (v) => num(v, 0) + ' GB' });
    draw('#st-vram' + i, stats(vp, fGb));
    draw('#ro-util' + i, `<span class="cap">Utilizzo</span><b>${g.util} <small>%</small></b><span class="tag">${Math.round(g.temp)} °C${g.powerW ? ' · ' + g.powerW + ' W' : ''}</span>`);
    paint('util' + i, { pts: up, yMax: 100, h: 104, label: `Uso della scheda ${g.index}`, fmt: fPct, tick: (v) => v + ' %' });
    draw('#st-util' + i, stats(up, fPct));
  });
  const r = S.sys.ram;
  const fGb = (v) => num(v, 1) + ' GB';
  const rp = H.map((p) => [p.t, p.ram]);
  draw('#ro-ram', `<span class="cap">RAM usata</span><b>${num(r.usedGB, 0)} <small>di ${num(r.totalGB, 0)} GB</small></b><span class="tag">${r.totalGB ? Math.round((r.usedGB / r.totalGB) * 100) : 0} % · libera ${num(r.totalGB - r.usedGB, 0)} GB</span>`);
  paint('ram', { pts: rp, yMax: Math.ceil(r.totalGB) || 1, label: 'RAM usata', fmt: fGb, tick: (v) => num(v, 0) + ' GB' });
  draw('#st-ram', stats(rp, fGb));

  const t = S.proxy.totals;
  const live = t.streamTokens != null;
  const fTok = (v) => num(v, 1) + ' token/s';
  const tp = H.map((p) => [p.t, p.tok]);
  const lastReq = S.proxy.requests.find((q) => q.tokS != null);
  draw('#ro-tok', `<span class="cap">Adesso</span><b>${num(H.length ? H[H.length - 1].tok : 0, 1)} <small>token/s</small></b><span class="tag">${lastReq ? `ultima risposta misurata: ${num(lastReq.tokS, 1)} token/s (${lastReq.tokSSource === 'motore' ? 'motore' : lastReq.tokSSource === 'proxy' ? 'stima del proxy' : 'fonte non indicata'})` : 'nessuna risposta misurata finora'}</span>`);
  paint('tok', { pts: tp, floor: 10, label: 'Token generati al secondo', fmt: fTok, tick: (v) => num(v, 0), empty: 'Nessun dato ancora' });
  draw('#st-tok', live
    ? 'Stima dal vivo: pezzi di risposta in streaming contati dal proxy (1 pezzo ≈ 1 token). Il valore esatto di ogni risposta è nella scheda Attività.'
    : 'Dato a scatti: i token vengono contati solo a fine risposta. La stima dal vivo arriva al prossimo riavvio di Plancia.');

  const fAct = (v) => Math.round(v) + (Math.round(v) === 1 ? ' richiesta' : ' richieste');
  const ap = H.map((p) => [p.t, p.act]);
  draw('#ro-act', `<span class="cap">Adesso</span><b>${t.active} <small>in corso</small></b><span class="tag">${int(t.count)} ricevute da quando Plancia è aperta${t.rejected ? ` · ${int(t.rejected)} rifiutate (nessun modello acceso)` : ''}</span>`);
  paint('act', { pts: ap, step: true, floor: 2, label: 'Richieste in corso', fmt: fAct, tick: (v) => num(v, 0) });
  draw('#st-act', `In tutto: ${int(t.promptTokens)} token letti · ${int(t.outputTokens)} token scritti (conteggio esatto dichiarato dal motore).`);
  drawDlChart('dl');
}

function drawDlChart(id) {
  const fMb = (v) => num(v, 1) + ' MB/s';
  const dp = H.map((p) => [p.t, p.dl / 1e6]);
  const running = S.downloads.filter((d) => d.status === 'running');
  const now = running.reduce((a, d) => a + d.speed, 0) / 1e6;
  const lim = +S.settings.downloadRateMB || 0;
  draw('#ro-' + id, `<span class="cap">Adesso</span><b>${num(now, 1)} <small>MB/s</small></b><span class="tag">${running.length ? esc(running[0].name) : 'nessun download in corso'}${lim ? ` · limite ${lim} MB/s` : ' · nessun limite'}</span>`);
  paint(id, { pts: dp, floor: 5, limit: lim || null, limitLabel: lim ? `limite ${lim} MB/s` : '', label: 'Velocità di download', fmt: fMb, tick: (v) => num(v, 0), empty: 'Nessun dato ancora' });
  draw('#st-' + id, stats(dp, fMb));
}

// ------------------------------------------------------------------ disegno
function drawMeters() {
  const m = [];
  for (const g of S.sys.gpus) {
    const pct = (g.usedMiB / g.totalMiB) * 100;
    m.push(`<div class="meter" title="Scheda video ${g.index}: ${esc(g.name)} · memoria video usata ${Math.round(pct)} % · uso ${g.util} % · ${Math.round(g.temp)} °C${g.powerW ? ' · ' + g.powerW + ' W' : ''}">
      <div class="lab"><span>${esc(g.name.replace(/Blackwell/, '').trim())}</span><b>${num(g.usedMiB / 1024, 1)} / ${num(g.totalMiB / 1024, 0)} GB</b></div>
      <div class="bar ${pct > 95 ? 'full' : pct > 80 ? 'hot' : ''}"><i style="width:${pct.toFixed(1)}%"></i></div></div>`);
  }
  const r = S.sys.ram;
  if (r.totalGB) {
    const pct = (r.usedGB / r.totalGB) * 100;
    m.push(`<div class="meter" title="Memoria di sistema usata: ${Math.round(pct)} %"><div class="lab"><span>RAM</span><b>${num(r.usedGB, 0)} / ${num(r.totalGB, 0)} GB</b></div>
      <div class="bar ${pct > 95 ? 'full' : pct > 85 ? 'hot' : ''}"><i style="width:${pct.toFixed(1)}%"></i></div></div>`);
  }
  draw('#meters', m.join(''));
}

function loadingBlock(r) {
  const secs = Math.round((Date.now() - r.startedAt) / 1000);
  const pct = r.progress != null ? Math.round(r.progress * 100) : null;
  return `<div class="bar big ${pct == null ? 'indet' : ''}" role="progressbar" aria-label="Caricamento del modello" ${pct != null ? `aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"` : ''}><i style="width:${pct ?? 100}%"></i></div>
    <div class="status-sub">${pct != null ? `<b>${pct} %</b> · ` : 'Il motore non dichiara la percentuale · '}in corso da ${dur(secs * 1000)}${r.message ? ' · ' + esc(r.message) : ''}</div>`;
}

const BENCH_WHY = 'Benchmark in corso: aspetta che finisca oppure interrompilo';
const stopBtn = (label) => `<button class="btn danger" data-action="stop" ${S.benchBusy ? `disabled title="${BENCH_WHY}"` : 'title="Chiude il motore e libera la memoria"'}>■ ${label}</button>`;

function stateButtons(r, p) {
  const b = [];
  if (['ready', 'external'].includes(r.status)) b.push('<button class="btn primary" data-action="goto" data-tab="chat">Apri la chat</button>');
  if (['starting', 'ready'].includes(r.status)) b.push(stopBtn('Ferma il modello'));
  if (r.status === 'stopped' || r.status === 'failed') b.push(`<button class="btn primary" data-action="goto" data-tab="modelli">Scegli modello</button>`);
  if (r.status === 'failed') b.push(`<button class="btn" data-action="goto" data-tab="attivita">Vedi i messaggi del motore</button>`);
  if (p && p.console && r.status === 'ready') b.push(`<a class="btn" href="${esc(p.console)}" target="_blank" rel="noopener" title="Pagina di controllo del motore, nel browser">Console del motore</a>`);
  if(['stopped','ready','external'].includes(r.status))b.push('<button class="btn launch-lab" data-action="goto" data-tab="benchmark"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 16v-5m6.5 5V4M16 16V8"/></svg>Benchmark</button>');
  b.push('<button class="btn wiki-link" data-action="goto" data-tab="atlante">LLM Wiki ↗</button>');
  return b.length ? `<div class="row wrap model-actions" style="margin-top:14px">${b.join('')}</div>` : '';
}

const proxyToggle=$('#proxy-toggle');
proxyToggle.onclick=()=>{
  const panel=$('#connect');
  panel.hidden=!panel.hidden;
  proxyToggle.setAttribute('aria-expanded',String(!panel.hidden));
};
function drawHero() {
  $('#proxy-copy').dataset.text=S.proxy.url;
  if($('#proxy-address').textContent!==S.proxy.url)$('#proxy-address').textContent=S.proxy.url;
  const r = S.runner;
  const p = S.presets.find((x) => x.id === r.presetId);
  const on = r.status !== 'stopped';
  const name = p ? p.name : (r.modelId || '—');
  const copy={
    stopped:'Nessun modello in memoria',
    starting:'Caricamento dei pesi in memoria.',
    ready:p?.engine ? [p.engine,p.ctx ? ctxLabel(p.ctx)+' token di contesto' : '',r.loadSecs!=null?'Avvio in '+dur(r.loadSecs*1000):''].filter(Boolean).join('  ·  ') : 'Pronto a ricevere richieste.',
    external:'Motore esterno gestito da un’altra applicazione.',
    failed:'Avvio non riuscito. Consulta i messaggi del motore.',
    stopping:'Arresto del motore e rilascio della memoria.'
  };
  let h = `<div class="engine-title"><span class="power ${r.status}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2v10M6.5 5.5a8.5 8.5 0 1 0 11 0"/></svg></span>
    <div><h2 class="model-title">${on?esc(name==='—'?STATE[r.status].word:name):'Motore spento'}</h2>
    <p class="engine-info">${esc(copy[r.status])}</p></div></div>`;
  if (r.status === 'starting') h += loadingBlock(r);
  if (r.error) h += `<div class="badline box"><b>✕ Cosa è andato storto:</b> ${esc(r.error)}</div>`;
  if (on) {
    const facts = [];
    if (p) facts.push(['Motore', esc(p.engine), 'Il programma che fa girare il modello']);
    if (r.modelId) facts.push(['Nome del modello', `<span class="mono">${esc(r.modelId)}</span>`, 'Il nome con cui i programmi lo chiedono']);
    if (r.port) facts.push(['Porta del motore', `<span class="mono">${r.port}</span>`, 'Uso interno: i programmi non si collegano qui ma all\'indirizzo di Plancia']);
    if (p && p.ctx) facts.push(['Contesto', `${ctxLabel(p.ctx)} token`, `Quanto testo il modello può tenere presente insieme: ${int(p.ctx)} token`]);
    if (r.loadSecs != null) facts.push(['Caricato in', dur(r.loadSecs * 1000), 'Tempo impiegato a mettere il modello in memoria']);
    if (r.startedAt && r.status === 'ready') facts.push(['Acceso da', durMin(Date.now() - r.startedAt), 'Da quanto tempo è stato avviato']);
    if (r.pid) facts.push(['Processo', `<span class="mono">PID ${r.pid}</span>`, 'Identificativo del processo in Gestione attività']);
    if(facts.length||p?.summary)h += `<details class="engine-details" ${det('engine-info')}><summary>Dettagli del motore</summary><dl class="facts">${facts.map(([k, v, tip]) => `<div title="${esc(tip)}"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
    if (p && p.summary) h += `<p class="hint" style="margin:10px 0 0">${esc(p.summary)}</p>`;
    if(facts.length||p?.summary)h+='</details>';
  }
  h += stateButtons(r, p);
  // Cos'altro sta succedendo: il download in corso, in una riga.
  const dl = S.downloads.find((d) => d.status === 'running' || d.status === 'verifying');
  const nq = S.downloads.filter((d) => d.status === 'queued').length;
  if (dl) {
    const sp = avgDl() || dl.speed, left = Math.max(0, dl.size - dl.bytes);
    h += `<div class="also"><span aria-hidden="true">↓</span><div><b>Download in corso:</b> ${esc(dl.name)} · ${num((dl.bytes / dl.size) * 100, 1)} % (${gb(dl.bytes)} di ${gb(dl.size)})${dl.status === 'verifying' ? ' · controllo di integrità' : ` · ${num(dl.speed / 1e6, 1)} MB/s${sp > 0 ? ' · mancano circa ' + durMin((left / sp) * 1000) : ''}`}${nq ? ` · ${nq} in coda` : ''}</div><button class="btn sm ghost" data-action="goto" data-tab="download">Dettagli</button></div>`;
  }
  draw('#hero', h);

  // Come collegarsi.
  const live = ['ready', 'external'].includes(r.status);
  const ts = S.proxy.tailscale;
  const model = r.modelId || 'nome-del-modello';
  const curl = `curl ${S.proxy.url}/chat/completions -H "Content-Type: application/json" -d "{\\"model\\":\\"${model}\\",\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Ciao\\"}]}"`;
  let c = `<h2>Connessione API</h2>
    <p class="hint">Qualunque programma compatibile con le API di OpenAI usa <b>sempre questo indirizzo</b>: Plancia gira la richiesta al modello acceso in quel momento. Cambi modello, l'indirizzo resta lo stesso.</p>
    <div class="steps">
      <div><span class="stepn">1</span><div><b>Indirizzo</b> <small>(base URL / endpoint)</small>
        <div class="endpoint"><span class="mono">${esc(S.proxy.url)}</span><button class="btn sm" data-action="copy" data-text="${esc(S.proxy.url)}">Copia</button></div></div></div>
      <div><span class="stepn">2</span><div><b>Chiave API</b>: un testo qualsiasi, per esempio <code>local</code>. <small>Non viene controllata.</small></div></div>
      <div><span class="stepn">3</span><div><b>Nome del modello</b>: ${r.modelId ? `<code>${esc(r.modelId)}</code> <button class="btn sm ghost" data-action="copy" data-text="${esc(r.modelId)}">Copia</button>` : 'quello del modello che accendi'}
        <small>${S.settings.rewriteModel ? 'Se il programma ne chiede un altro, Plancia lo sostituisce con quello acceso.' : 'Deve coincidere: la sostituzione automatica è spenta (Impostazioni).'}</small></div></div>
    </div>
    <div class="${live ? 'okline' : 'warnline'} box">${live ? `✓ In questo momento l'indirizzo risponde con <b>${esc(p ? p.name : r.modelId || 'il modello acceso')}</b>.` : r.status === 'starting' ? '◔ Il modello sta caricando: l\'indirizzo risponderà appena è pronto.' : '○ In questo momento non risponde nessun modello: chi si collega riceve l\'errore 503.'}</div>
    <p class="hint" style="margin:8px 0 0">Più comodo: nella scheda <b>Modelli</b> il pulsante «Apri» avvia opencode, pi, Codex, Claude Code o DeepSeek Harness già configurati.</p>
    <details ${det('curl')}><summary>Prova da terminale</summary>
      <p class="hint" style="margin:8px 0 6px">Incolla questo comando nel Prompt dei comandi: se tutto funziona, il modello risponde con un saluto.</p>
      <pre class="cmd">${esc(curl)}</pre><button class="btn sm" data-action="copy" data-text="${esc(curl)}">Copia il comando</button></details>
    <label class="tsrow"><span><b>Usalo anche da un altro PC (Tailscale)</b><small>${ts.enabled ? (ts.url ? '✓ Acceso: raggiungibile dagli altri tuoi PC collegati a Tailscale, mai dalla rete locale.' : '⚠ ' + esc(ts.error || 'collegamento in corso…')) : 'Spento: l\'indirizzo funziona solo da questo PC.'}</small></span><input type="checkbox" class="switch" data-setting="tailscale" aria-label="Esponi l'indirizzo su Tailscale" ${S.settings.tailscale ? 'checked' : ''}></label>`;
  if (ts.enabled && ts.url) c += `<div class="endpoint" style="margin-top:6px"><span class="mono" title="Indirizzo da usare sugli altri PC">${esc(ts.url)}</span><button class="btn sm" data-action="copy" data-text="${esc(ts.url)}">Copia</button></div>`;
  draw('#connect', c);
}

// Riquadro di stato compatto nella scheda Modelli.
function drawStatus() {
  const r = S.runner;
  const p = S.presets.find((x) => x.id === r.presetId);
  let h = `<h2>Adesso</h2><div class="row wrap">${pill(r.status)}</div>`;
  if (r.status !== 'stopped') h += `<div class="status-name" style="margin-top:8px">${esc(p ? p.name : (r.modelId || '—'))}</div>
    <div class="status-sub">${[p && esc(p.engine), r.port && 'porta ' + r.port, r.loadSecs != null && 'caricato in ' + dur(r.loadSecs * 1000)].filter(Boolean).join(' · ')}</div>`;
  else h += `<p class="hint" style="margin:8px 0 0">Scegli un modello qui a sinistra e premi «Avvia».</p>`;
  if (r.status === 'starting') h += loadingBlock(r);
  if (r.status === 'external') h += `<p class="hint" style="margin:10px 0 0">Avviato da un altro programma: Plancia lo usa ma non lo ferma.</p>`;
  if (r.error) h += `<div class="badline" style="margin-top:10px">✕ ${esc(r.error)}</div>`;
  h += `<div class="endpoint" title="L'indirizzo unico a cui si collegano i programmi"><span class="mono">${esc(S.proxy.url)}</span><button class="btn sm ghost" data-action="copy" data-text="${esc(S.proxy.url)}">Copia</button></div>`;
  const b = [];
  if (['starting', 'ready'].includes(r.status)) b.push(stopBtn('Ferma il modello'));
  if (r.status === 'failed') b.push(`<button class="btn" data-action="goto" data-tab="attivita">Vedi i messaggi del motore</button>`);
  if (p && p.console && r.status === 'ready') b.push(`<a class="btn" href="${esc(p.console)}" target="_blank" rel="noopener">Console del motore</a>`);
  if (b.length) h += `<div class="row wrap" style="margin-top:12px">${b.join('')}</div>`;
  draw('#status', h);
}

// Cosa dice il preset su schede video e opzioni, letto dagli argomenti del comando.
function presetHardware(p) {
  const a = (p.args || []).map(String);
  const val = (...flags) => { for (const fl of flags) { const i = a.indexOf(fl); if (i >= 0 && i + 1 < a.length) return a[i + 1]; } return null; };
  const gname = (i) => { const g = S.sys.gpus.find((x) => x.index === +i); return g ? `scheda ${i} (${g.name}, ${Math.round(g.totalMiB / 1024)} GB)` : `scheda ${i}`; };
  const rows = [];
  const main = val('--gpu', '--devices', '--device');
  if (main != null) {
    const list = main.split(',');
    let how = '';
    if (val('--gpu-mode') === 'peer') how = ' — la prima è la principale, la seconda ospita una parte del modello (modalità «peer»)';
    const split = val('--layer-split');
    if (split) how = ` — i primi ${split} strati sulla prima, il resto sulla seconda`;
    rows.push(['Schede video', list.map(gname).join(' + ') + how]);
  } else {
    rows.push(['Schede video', a.includes('--fit') ? 'Non fissate nel preset: llama.cpp riempie da solo le schede disponibili (opzione --fit).' : 'Non indicate nel preset: le sceglie il motore all\'avvio.']);
  }
  const dr = val('--drafter-device'), vi = val('--vision-device');
  if (dr != null) rows.push(['Modello di bozza', gname(dr) + ' — un modello piccolo che anticipa le parole e accelera la scrittura']);
  if (vi != null) rows.push(['Lettura immagini', gname(vi)]);
  rows.push(['RAM', 'Non dichiarata nel preset.' + (p.plan ? ' «Piano memoria» la calcola senza caricare nulla.' : ' Dipende dal motore: guarda il grafico della RAM dopo l\'avvio.')]);
  const kv = val('--kv', '--kv-dtype');
  if (kv) rows.push(['Memoria della conversazione', `formato ${kv} (cache KV: più è compatta, più contesto entra nella scheda)`]);
  const conf = val('--config');
  if (conf) rows.push(['File di configurazione del motore', `<span class="mono">${esc(conf)}</span>`]);
  return rows;
}

function quoteArg(s) { return /[\s"&|<>^]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s; }
function commandLine(p) {
  const env = Object.entries(p.env || {}).map(([k, v]) => `set ${k}=${v}`);
  const args = (p.args || []).map((x) => quoteArg(String(x).replace('{port}', p.port)));
  return [...env, p.cwd ? `cd /d ${quoteArg(p.cwd)}` : null, [quoteArg(p.exe), ...args].join(' ')].filter(Boolean).join('\n');
}

function presetFiles(p) {
  const files = p.files || [p.exe, ...(p.requires || [])].filter(Boolean).map((f, i) => ({ path: f, role: i === 0 ? 'motore' : 'modello', exists: !p.missing.includes(f), dir: false, size: null }));
  return files.map((f) => {
    let extra = '';
    if (!f.exists) {
      const d = S.downloads.find((x) => (x.path || (x.dest + '\\' + x.file)).toLowerCase() === f.path.toLowerCase());
      if (d) extra = d.status === 'running' ? ` — è in download: ${num((d.bytes / d.size) * 100, 1)} %` : d.status === 'queued' ? ' — è in coda nei download' : d.status === 'verifying' ? ' — scaricato, controllo di integrità in corso' : ` — si scarica dalla scheda Download (${num((d.bytes / d.size) * 100, 1)} % fatto)`;
      else if (f.role === 'motore') extra = ' — il programma del motore non è installato o non è ancora compilato';
    }
    const size = f.exists ? (f.dir ? 'cartella' : f.size != null ? gb(f.size) : '') : '';
    return `<li class="${f.exists ? 'has' : 'miss'}"><span class="fic" aria-hidden="true">${f.exists ? '✓' : '✕'}</span><div><b>${f.exists ? 'Presente' : 'Manca'}</b> · ${f.role === 'motore' ? 'programma del motore' : 'file del modello'}${size ? ' · ' + size : ''}${esc(extra)}<div class="mono path">${esc(f.path)}</div></div></li>`;
  }).join('');
}

// ------------------------------------------------------ scelta del modello
// Lo stesso modello può avere più configurazioni (motore, contesto, pesi): si sceglie
// prima il modello, poi come farlo girare. Le usa anche il selettore della Chat.
const modelTitle = (p) => String(p.modelLabel || p.name || p.modelId || 'Modello').replace(/\s*\(locale\)\s*$/i, '');
function configTitle(p) {
  const model = modelTitle(p), name = String(p.name || p.id);
  if (!name.toLowerCase().startsWith(model.toLowerCase())) return name;
  const rest = name.slice(model.length);
  if (/^[\p{L}\p{N}]/u.test(rest)) return name;
  return rest.replace(/^[\s·:–—-]+/, '') || 'Configurazione base';
}
function modelFamilies() {
  const out = new Map();
  for (const p of S.presets) {
    const group = p.group || 'Altro', key = group + '\n' + (p.modelId || p.id);
    if (!out.has(key)) out.set(key, { key, group, name: modelTitle(p), items: [] });
    out.get(key).items.push(p);
  }
  return [...out.values()];
}
const isActive = (p) => S.runner.presetId === p.id && !['stopped', 'failed'].includes(S.runner.status);
const presetDownload = (p) => S.downloads.find((d) => ['running', 'queued', 'verifying'].includes(d.status)
  && (p.missing || []).some((f) => f.toLowerCase() === String(d.path || (d.dest + '\\' + d.file)).toLowerCase()));

// In che condizione è una configurazione: k = active | ready | off.
function presetState(p) {
  const r = S.runner, missing = p.missing || [];
  if (switching === p.id) return { k: 'active', cls: 'starting', word: 'In attesa di avvio', why: '' };
  if (isActive(p)) return { k: 'active', cls: r.status, word: STATE[r.status].word + (r.status === 'starting' && r.progress != null ? ` ${Math.round(r.progress * 100)} %` : ''), why: '' };
  if (p.disabled) return { k: 'off', cls: 'off', word: 'Non disponibile', why: p.disabled };
  if (missing.length) {
    const d = presetDownload(p);
    return { k: 'off', cls: 'off', word: d ? (d.status === 'queued' ? 'Download in coda' : 'In download') : missing.length === 1 ? 'Manca un file' : `Mancano ${missing.length} file`, why: 'Da completare: ' + missing.map(baseName).join(', ') };
  }
  if (r.status === 'failed' && r.presetId === p.id) return { k: 'ready', cls: 'failed', word: 'Avvio non riuscito', why: r.error || 'Controlla i messaggi del motore in Attività.' };
  return { k: 'ready', cls: 'can', word: 'Avviabile', why: '' };
}
// L'unica azione sensata adesso: action vuota = niente da fare, e why dice perché.
function presetAction(p) {
  const r = S.runner, state = presetState(p);
  if (switching) return { action: '', label: switching === p.id ? 'In attesa' : 'Avvia', why: 'Cambio di modello in corso' };
  if (state.k === 'active') {
    if (r.status === 'external') return { action: '', label: 'In uso', why: 'Avviato da un altro programma: Plancia non lo ferma' };
    if (r.status === 'stopping') return { action: '', label: 'In arresto', why: 'Il motore si sta chiudendo' };
    return S.benchBusy ? { action: '', label: 'Ferma', why: BENCH_WHY } : { action: 'stop', label: 'Ferma', why: 'Chiude il motore e libera la memoria' };
  }
  if (state.k === 'off') return { action: '', label: 'Avvia', why: state.why };
  if (S.benchBusy) return { action: '', label: 'Avvia', why: BENCH_WHY };
  if (r.status === 'external') return { action: '', label: 'Avvia', why: 'Chiudi prima il modello acceso fuori da Plancia' };
  if (r.status === 'stopping') return { action: '', label: 'Avvia', why: 'Attendi la chiusura del modello precedente' };
  if (['starting', 'ready'].includes(r.status)) return { action: 'model-switch', label: 'Passa a questa', why: 'Spegne il modello attuale e avvia questa configurazione' };
  return { action: 'start', label: 'Avvia', why: 'Carica il modello in memoria' };
}

let switching = null;         // configurazione che partirà appena si chiude quella attuale
async function switchModel(id) {
  const p = S.presets.find((x) => x.id === id), from = S.presets.find((x) => x.id === S.runner.presetId);
  if (!p || switching) return;
  const n = S.proxy.totals.active;
  if (!confirm(`Passare a «${p.name}»?\n\n«${from ? from.name : S.runner.modelId || 'Il modello attuale'}» viene spento, poi parte il caricamento.${n ? `\n${n === 1 ? 'C\'è una richiesta in corso: verrà interrotta.' : `Ci sono ${n} richieste in corso: verranno interrotte.`}` : ''}`)) return;
  switching = id; render(); updateModules();
  try {
    await api('/api/stop', {});
    const end = Date.now() + 30000;
    while (!['stopped', 'failed'].includes(S.runner.status)) {
      if (Date.now() > end) throw new Error('Il modello precedente non si è chiuso in tempo. Riprova tra poco.');
      await new Promise((ok) => setTimeout(ok, 200));
    }
    await api('/api/start', { id });
  } finally { switching = null; render(); updateModules(); }
}
window.PlanciaModels = { families: modelFamilies, title: modelTitle, config: configTitle, state: presetState, action: presetAction };

const MF = { q: '', group: '', state: '', engine: '', caps: [] };   // filtri della pagina Modelli
const CAPS = [['vision', 'Legge immagini', 'Il modello accetta anche immagini'], ['responses', 'Codex', 'Espone /v1/responses: serve a Codex'], ['anthropic', 'Claude Code', 'Espone /v1/messages (API Anthropic): serve a Claude Code']];

// Come draw(), ma chi usa la tastiera non perde il posto quando la lista si aggiorna.
function drawKeep(id, html) {
  const box = $(id), a = document.activeElement;
  let key = null;
  if (box && a !== box && box.contains(a)) {
    if (a.dataset.action) key = `[data-id="${CSS.escape(a.dataset.id || '')}"][data-action="${a.dataset.action}"]`;
    else if (a.dataset.ms) key = `[data-ms="${a.dataset.ms}"][data-v="${CSS.escape(a.dataset.v || '')}"]`;
    else if (a.tagName === 'SUMMARY') key = `[data-key="${CSS.escape(a.parentElement.dataset.key || '')}"] > summary`;
  }
  draw(id, html);
  if (key && !a.isConnected) box.querySelector(key)?.focus({ preventScroll: true });
}

function buildPicker(box) {
  box.innerHTML = `<div class="ms-tools">
      <div class="ms-find"><input type="search" id="ms-q" placeholder="Cerca modello, motore o caratteristica" aria-label="Cerca tra i modelli" spellcheck="false">
        <select id="ms-engine" aria-label="Filtra per motore"></select></div>
      <div id="ms-filters"></div>
    </div><div id="ms-note" role="status"></div><div id="ms-list"></div>`;
  $('#ms-q').value = MF.q;
  box.addEventListener('input', (ev) => { if (ev.target.id === 'ms-q') { MF.q = ev.target.value; drawPresets(); } });
  box.addEventListener('change', (ev) => { if (ev.target.id === 'ms-engine') { MF.engine = ev.target.value; drawPresets(); } });
  box.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ms]');
    if (!b) return;
    const { ms, v } = b.dataset;
    if (ms === 'cap') MF.caps = MF.caps.includes(v) ? MF.caps.filter((x) => x !== v) : [...MF.caps, v];
    else if (ms === 'reset') { Object.assign(MF, { q: '', group: '', state: '', engine: '', caps: [] }); $('#ms-q').value = ''; $('#ms-q').focus(); }
    else MF[ms] = v;
    setTimeout(drawPresets, 0);    // dopo il rilascio del mouse: draw() non tocca un riquadro premuto
  });
}

function presetRow(p) {
  const st = presetState(p), act = presetAction(p), id = esc(p.id), caps = p.caps || {};
  const own = p.user ? '<span class="ms-tag mine" title="Creata da te: si può modificare ed eliminare">tua</span>'
    : p.modified ? '<span class="ms-tag mine" title="Diversa dai valori originali: «Modifica» → «Ripristina originale» la riporta com\'era">modificata</span>' : '';
  const tags = CAPS.filter(([k]) => caps[k]).map(([, label, tip]) => `<span class="ms-tag" title="${esc(tip)}">${label}</span>`).join('');
  const cmd = commandLine(p);
  return `<li class="ms-row ${st.k}">
    <div class="ms-name"><h4>${esc(configTitle(p))}</h4>${own}</div>
    <div class="ms-cell" title="Il programma che fa girare il modello"><span class="ms-lab">Motore</span>${esc(p.engine)}</div>
    <div class="ms-cell" title="Quanto testo il modello tiene presente insieme: ${int(p.ctx || 0)} token"><span class="ms-lab">Contesto</span>${ctxLabel(p.ctx || 0)}</div>
    <div class="ms-state ${st.cls}"><i aria-hidden="true"></i>${esc(st.word)}</div>
    <div class="ms-go"><button class="btn ${act.action === 'stop' ? 'danger' : ''}" data-action="${act.action || 'none'}" data-id="${id}" aria-label="${esc(`${act.label}: ${p.name}`)}" title="${esc(act.why)}" ${act.action ? '' : 'disabled'}>${act.label}</button></div>
    <div class="ms-about"><p>${esc(p.summary || '')}</p><div>${tags}</div>${st.why ? `<p class="${st.cls === 'failed' ? 'badline' : 'warnline'}">${esc(st.why)}</p>` : ''}</div>
    <div class="ms-more">${p.plan ? `<button class="btn ghost sm" data-action="plan" data-id="${id}" title="Calcola cosa entra nelle schede video e cosa finisce in RAM, senza caricare il modello">Piano memoria</button>` : ''}
      <button class="btn ghost sm" data-action="edit" data-id="${id}" ${S.benchBusy ? `disabled title="${BENCH_WHY}"` : 'title="Cambia contesto, cache KV, porta e gli altri parametri"'}>Modifica</button></div>
    <details class="pdet" ${det('p:' + p.id)}><summary>Dettagli</summary>
      <h5>File necessari</h5><ul class="files">${presetFiles(p)}</ul>
      <h5>Memoria e schede</h5><dl class="kv plain">${presetHardware(p).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <h5>Parametri</h5><dl class="kv plain">
        <dt>Contesto</dt><dd>${int(p.ctx || 0)} token <small>(quanto testo tiene presente insieme)</small></dd>
        ${p.maxTokens ? `<dt>Risposta massima</dt><dd>${int(p.maxTokens)} token</dd>` : ''}
        <dt>Porta del motore</dt><dd>${p.port} <small>(interna: i programmi usano l'indirizzo di Plancia)</small></dd>
        <dt>Nome del modello</dt><dd><span class="mono">${esc(p.modelId)}</span></dd>
        <dt>Attesa massima</dt><dd>${durMin((p.loadTimeoutSec || 1800) * 1000)} <small>(oltre, il caricamento viene annullato)</small></dd>
        ${p.efforts ? `<dt>Livelli di ragionamento</dt><dd>${esc(p.efforts.join(', '))}</dd>` : ''}</dl>
      <details ${det('c:' + p.id)}><summary>Riga di comando esatta</summary><pre class="cmd">${esc(cmd)}</pre><button class="btn sm" data-action="copy" data-id="${id}" data-text="${esc(cmd)}">Copia</button></details>
    </details>
  </li>`;
}

function drawPresets() {
  const box = $('#presets');
  if (!S || !box) return;
  if (!$('#ms-list')) buildPicker(box);
  box.classList.toggle('none', !S.presets.length);
  if (!S.presets.length) {
    for (const id of ['#ms-filters', '#ms-note']) draw(id, '');
    draw('#ms-list', '<div class="empty"><p>Non c\'è ancora nessuna configurazione da avviare.</p><button class="btn" data-action="open" data-what="presets">Apri presets.json</button></div>');
    return;
  }
  // Un filtro su qualcosa che non esiste più (configurazione eliminata) si toglie da solo.
  const groups = [...new Set(S.presets.map((p) => p.group || 'Altro'))], engines = [...new Set(S.presets.map((p) => p.engine))];
  if (MF.group && !groups.includes(MF.group)) MF.group = '';
  if (MF.engine && !engines.includes(MF.engine)) MF.engine = '';

  const words = MF.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (p, skip) => (skip === 'group' || !MF.group || (p.group || 'Altro') === MF.group)
    && (skip === 'state' || !MF.state || (presetState(p).k === 'off') === (MF.state === 'off'))
    && (!MF.engine || p.engine === MF.engine) && MF.caps.every((c) => (p.caps || {})[c])
    && words.every((w) => [modelTitle(p), p.name, p.group, p.engine, p.modelId, p.summary].join(' ').toLowerCase().includes(w));
  const count = (skip, test) => S.presets.filter((p) => hit(p, skip) && test(p)).length;
  const pick = (ms, v, label, n) => `<button type="button" data-ms="${ms}" data-v="${esc(v)}" aria-pressed="${MF[ms] === v}">${esc(label)} <span>${n}</span></button>`;

  draw('#ms-engine', `<option value="">Tutti i motori</option>${engines.map((e) => `<option value="${esc(e)}">${esc(e)}</option>`).join('')}`);
  $('#ms-engine').value = MF.engine;
  const off = (p) => presetState(p).k === 'off';
  drawKeep('#ms-filters', `<div class="ms-set" role="group" aria-label="Famiglia">${pick('group', '', 'Tutte le famiglie', count('group', () => true))}${groups.map((g) => pick('group', g, g, count('group', (p) => (p.group || 'Altro') === g))).join('')}</div>
    <div class="ms-set" role="group" aria-label="Stato">${pick('state', '', 'Ogni stato', count('state', () => true))}${pick('state', 'on', 'Pronte all\'uso', count('state', (p) => !off(p)))}${pick('state', 'off', 'Non avviabili', count('state', off))}</div>
    <div class="ms-set" role="group" aria-label="Compatibilità">${CAPS.map(([k, label, tip]) => `<button type="button" data-ms="cap" data-v="${k}" aria-pressed="${MF.caps.includes(k)}" title="${esc(tip)}">${label}</button>`).join('')}</div>`);

  const r = S.runner, cur = S.presets.find((p) => p.id === r.presetId), curName = cur ? cur.name : r.modelId || 'un modello';
  let note = '';
  if (S.benchBusy) note = 'Benchmark in corso: avvii e modifiche riprendono quando finisce.';
  else if (switching) note = 'Cambio di modello in corso.';
  else if (r.status === 'external') note = `<b>${esc(curName)}</b> è acceso fuori da Plancia. Per avviare un'altra configurazione, chiudilo dal programma che lo ha aperto.`;
  else if (['starting', 'ready'].includes(r.status)) note = `<b>${esc(curName)}</b> è in memoria. «Passa a questa» lo spegne e avvia la configurazione scelta.`;
  draw('#ms-note', note);

  const list = modelFamilies().map((f) => ({ ...f, total: f.items.length, items: f.items.filter((p) => hit(p)) })).filter((f) => f.items.length);
  const shown = list.reduce((a, f) => a + f.items.length, 0);
  const filtered = !!(words.length || MF.group || MF.state || MF.engine || MF.caps.length);
  const reset = '<button type="button" class="btn ghost sm" data-ms="reset" data-v="">Azzera i filtri</button>';
  drawKeep('#ms-list', shown ? `<div class="ms-count"><span>${shown === 1 ? '1 configurazione' : shown + ' configurazioni'} · ${list.length === 1 ? '1 modello' : list.length + ' modelli'}</span>${filtered ? reset : ''}</div>
    ${list.map((f) => `<section class="ms-model${f.items.some((p) => presetState(p).k === 'active') ? ' on' : ''}">
      <header><h3>${esc(f.name)}</h3><span>${f.name.toLowerCase().startsWith(f.group.toLowerCase()) ? '' : esc(f.group) + ' · '}${f.items.length < f.total ? `${f.items.length} di ${f.total}` : f.total} ${f.total === 1 ? 'configurazione' : 'configurazioni'}</span></header>
      <ul>${f.items.map(presetRow).join('')}</ul></section>`).join('')}` : `<div class="empty"><p>Nessuna configurazione corrisponde ai filtri.</p>${reset}</div>`);
}

function drawHarnesses() {
  const live = ['ready', 'external'].includes(S.runner.status);
  const setup = ['opencode', 'pi', 'deepseek'];     // installazione e modello predefinito si gestiscono in Impostazioni
  const h = S.harnesses.map((x) => {
    const why = x.blocked || (S.benchBusy ? 'aspetta la fine del benchmark' : !live ? 'accendi prima un modello' : '');
    const sub = x.blocked ? x.blocked : (!x.config ? 'nessuna configurazione da scrivere' : x.wired ? 'già configurato' : 'si configura da solo al primo lancio');
    return `<div class="harness"><div class="who"><b>${esc(x.name)}</b><small>${x.kind === 'app' ? 'applicazione' : 'si apre in una finestra di terminale'} · ${esc(sub)}${!x.blocked && why ? ' · ' + why : ''}</small></div>
      ${x.installed === false && setup.includes(x.id) ? `<button class="btn" data-action="goto" data-tab="impostazioni" data-id="${esc(x.id)}" aria-label="Installa ${esc(x.name)} da Impostazioni">Installa…</button>`
    : `<button class="btn" data-action="launch" data-id="${esc(x.id)}" aria-label="Apri ${esc(x.name)}" ${why ? `disabled title="${esc(why)}"` : ''}>Apri</button>`}</div>`;
  }).join('');
  drawKeep('#harnesses', (h || '<div class="empty">Nessun programma compatibile trovato su questo PC.</div>')
    + '<div class="ms-setup"><p>Installazione e modello predefinito di opencode, pi e DeepSeek Harness si gestiscono in Impostazioni.</p><button class="btn sm" data-action="goto" data-tab="impostazioni" data-id="setup">Apri Impostazioni</button></div>');
  draw('#cwd-list', S.settings.workdirs.map((w) => `<option value="${esc(w)}">`).join(''));
}

const DL_STATE = {
  idle: ['○', 'Non scaricato'], paused: ['❚❚', 'In pausa'], queued: ['…', 'In coda'], running: ['↓', 'In download'],
  verifying: ['◔', 'Controllo di integrità (SHA-256)'], done: ['✓', 'Scaricato'], error: ['✕', 'Errore'],
};

function drawDownloads() {
  const D = S.downloads;
  const running = D.filter((d) => d.status === 'running' || d.status === 'verifying');
  const queued = D.filter((d) => d.status === 'queued');
  const badge = $('#dl-badge');
  badge.hidden = !(running.length + queued.length); badge.textContent = running.length + queued.length;
  badge.title = `${running.length} in corso, ${queued.length} in coda`;
  draw('#dl-summary', `<div class="tiles">
    <div><b>${running.length}</b><span>in corso</span></div><div><b>${queued.length}</b><span>in coda</span></div>
    <div><b>${D.filter((d) => d.status === 'done').length}</b><span>già scaricati</span></div><div><b>${D.filter((d) => d.status === 'error').length}</b><span>con errore</span></div>
    <div><b>${+S.settings.downloadRateMB ? S.settings.downloadRateMB + ' MB/s' : 'nessuno'}</b><span>limite di velocità</span></div></div>`);
  const avg = avgDl();
  // Posizione in coda: dal server se la dichiara, altrimenti l'ordine in elenco.
  const h = D.map((d) => {
    const pct = d.size ? Math.min(100, (d.bytes / d.size) * 100) : 0;
    const left = Math.max(0, d.size - d.bytes);
    const [ic, word] = DL_STATE[d.status] || ['', d.status];
    let btn = '';
    if (d.status === 'running') btn = `<button class="btn" data-action="dl-pause" data-id="${esc(d.id)}" title="Ferma il download: si può riprendere dallo stesso punto">❚❚ Pausa</button>`;
    else if (d.status === 'queued') btn = `<button class="btn" data-action="dl-pause" data-id="${esc(d.id)}">Togli dalla coda</button>`;
    else if (d.status === 'idle') btn = `<button class="btn primary" data-action="dl-start" data-id="${esc(d.id)}">↓ Scarica</button>`;
    else if (d.status === 'paused' || d.status === 'error') btn = `<button class="btn primary" data-action="dl-start" data-id="${esc(d.id)}">↓ Riprendi</button>`;
    const drive = (d.dest || '')[0] ? d.dest[0].toUpperCase() : '';
    const disk = S.sys.disks.find((x) => x.drive.toUpperCase() === drive);
    const rows = [];
    rows.push(['Scaricati', `<b>${gb(d.bytes)}</b> di ${gb(d.size)} · mancano ${gb(left)}`]);
    if (d.status === 'running') {
      const sp = avg || d.speed;
      rows.push(['Velocità', `<b>${num(d.speed / 1e6, 1)} MB/s</b> adesso${avg ? ` · media dell'ultimo minuto ${num(avg / 1e6, 1)} MB/s` : ''}${+S.settings.downloadRateMB ? ` · limite ${S.settings.downloadRateMB} MB/s` : ''}`]);
      rows.push(['Tempo rimasto', sp > 0 ? `<b>circa ${durMin((left / sp) * 1000)}</b> · fine prevista ${sameDay(Date.now(), Date.now() + (left / sp) * 1000) ? 'alle' : 'domani o oltre, alle'} ${hhmm(Date.now() + (left / sp) * 1000)} <small>(stima sulla velocità media dell'ultimo minuto)</small>` : 'in attesa dei primi dati…']);
    } else if (d.status === 'queued') {
      rows.push(['Coda', `<b>posizione ${d.queuePos ?? '—'}${d.queueLen ? ' di ' + d.queueLen : ''}</b> · parte da solo quando finisce il download in corso`]);
    } else if (d.status === 'paused') {
      rows.push(['Ripresa', 'riparte da dove era arrivato, senza riscaricare']);
    }
    if (d.status !== 'done') {
      let space = disk ? `disco ${drive}: liberi <b>${int(disk.freeGB)} GB</b> di ${int(disk.totalGB)}` : `disco ${drive}: spazio non leggibile`;
      if (disk) {
        const after = disk.freeGB - left / 2 ** 30;
        space += after < 20 ? ` · <span class="warnline">⚠ non basta: a download finito resterebbero ${int(after)} GB (ne servono almeno 20 di margine)</span>` : ` · a download finito ne resteranno circa ${int(after)}`;
      }
      rows.push(['Spazio', space]);
    }
    rows.push([d.status === 'done' ? 'Si trova in' : 'Destinazione', `<span class="mono path">${esc(d.path || (d.dest + '\\' + d.file))}</span>${d.status !== 'done' && d.bytes > 0 ? ' <small>(finché non è completo e verificato il file si chiama <span class="mono">….part</span>)</small>' : ''}`]);
    rows.push(['Origine', `<span class="mono">huggingface.co/${esc(d.repo)}</span>${d.sha256 === false ? ' · senza controllo di integrità' : ' · a fine download viene controllato con SHA-256'}`]);
    return `<div class="dl ${d.status}"><div class="row between top-al"><div><h3>${esc(d.name)}</h3><span class="pill dl-${d.status}"><span class="ic" aria-hidden="true">${ic}</span>${esc(word)}</span></div>${btn}</div>
      <div class="barrow"><div class="bar big ${d.status === 'done' ? 'okbar' : ''}" role="progressbar" aria-label="Avanzamento del download di ${esc(d.name)}" aria-valuenow="${pct.toFixed(1)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct.toFixed(2)}%"></i></div><b class="pct">${num(pct, 1)} %</b></div>
      <dl class="kv plain">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      ${d.error ? `<div class="badline box"><b>✕ Errore:</b> ${esc(d.error)}</div>` : ''}${d.note ? `<div class="note">ℹ ${esc(d.note)}</div>` : ''}</div>`;
  }).join('');
  draw('#downloads', h || '<div class="empty">Elenco vuoto: aggiungi un modello da Hugging Face qui sotto.</div>');
  draw('#disks', S.sys.disks.map((d) => {
    const usedPct = d.totalGB ? ((d.totalGB - d.freeGB) / d.totalGB) * 100 : 0;
    const pending = D.filter((x) => x.dest && x.dest[0].toUpperCase() === d.drive.toUpperCase() && ['running', 'queued', 'paused'].includes(x.status)).reduce((a, x) => a + Math.max(0, x.size - x.bytes), 0) / 2 ** 30;
    return `<div class="disk"><div class="row between"><b>Disco ${esc(d.drive)}:</b><span>liberi <b>${int(d.freeGB)} GB</b> di ${int(d.totalGB)} GB · occupato ${Math.round(usedPct)} %</span></div>
      <div class="bar big ${usedPct > 95 ? 'full' : usedPct > 85 ? 'hot' : ''}" role="progressbar" aria-label="Spazio occupato sul disco ${esc(d.drive)}" aria-valuenow="${Math.round(usedPct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${usedPct.toFixed(1)}%"></i></div>
      ${pending > 0 ? `<small>I download in corso, in pausa o in coda su questo disco occuperanno ancora circa ${int(pending)} GB.</small>` : ''}</div>`;
  }).join('') || '<div class="empty">Nessun disco da mostrare.</div>');
  const rate = $('#rate');
  const cur = String(S.settings.downloadRateMB);
  if (![...rate.options].some((o) => o.value === cur)) rate.add(new Option(cur + ' MB/s', cur), 1);
  if (document.activeElement !== rate) rate.value = cur;
  if ($('#view-download').classList.contains('on')) {
    draw('#dl-chart', '<div class="readout" id="ro-dl2"></div><div id="ch-dl2"></div><div class="substat" id="st-dl2"></div>');
    drawDlChart('dl2');
  }
}

// ---------------------------------------------------------- attività e richieste
function reqStatus(q) {
  if (!q.done) return ['◔', 'in corso', 'run'];
  const s = q.status;
  if (q.aborted) return ['✕', 'interrotta dal programma prima della fine', 'warn'];
  if (s >= 200 && s < 300) return ['✓', `riuscita (${s})`, 'ok'];
  if (s === 499) return ['✕', 'interrotta dal programma (499)', 'warn'];
  if (s === 502) return ['✕', 'il motore non ha risposto (502)', 'bad'];
  if (s === 400) return ['✕', 'richiesta non valida (400)', 'bad'];
  return ['✕', `errore (${s ?? '?'})`, 'bad'];
}

function drawRequests() {
  const t = S.proxy.totals;
  draw('#req-totals', `${int(t.count)} richieste · ${t.active} in corso · ${int(t.promptTokens)} token letti · ${int(t.outputTokens)} token scritti`);
  const rows = S.proxy.requests.map((q) => {
    const [ic, word, cls] = reqStatus(q);
    const wait = q.firstTokMs ?? q.ttfbMs;
    return `<tr><td>${clock(q.t)}</td><td>${esc(q.client)}</td><td class="mono">${esc(q.model ?? '—')}</td><td class="mono" title="${esc(q.method)} ${esc(q.path)}">${esc(q.path)}</td>
    <td class="st ${cls}"><span aria-hidden="true">${ic}</span> ${esc(word)}</td><td class="num">${dur(wait)}</td><td class="num">${q.done ? dur(q.ms) : dur(Date.now() - q.t) + '…'}</td>
    <td class="num">${q.promptTokens != null ? int(q.promptTokens) : '—'}</td><td class="num">${q.outputTokens != null ? int(q.outputTokens) : (q.liveTokens ? '≈ ' + int(q.liveTokens) : '—')}</td>
    <td class="num">${q.prefillTokS != null ? (q.prefillSource === 'proxy' ? '≈ ' : '') + int(q.prefillTokS) + ' tok/s' : '—'}</td><td class="num">${q.tokS != null ? (q.tokSSource === 'proxy' ? '≈ ' : '') + num(q.tokS, 1) + ' tok/s' : '—'}</td></tr>`;
  }).join('');
  draw('#requests', rows ? `<table><thead><tr><th>Ora</th><th>Programma</th><th>Modello</th><th>Richiesta</th><th>Esito</th><th class="num">Attesa</th><th class="num">Durata</th><th class="num">Token letti</th><th class="num">Token scritti</th><th class="num">Lettura</th><th class="num">Scrittura</th></tr></thead><tbody>${rows}</tbody></table>`
    : `<div class="empty">Ancora nessuna richiesta passata da ${esc(S.proxy.url)}. Compariranno qui appena un programma collegato fa una domanda al modello.</div>`);
  if ($('#view-attivita').classList.contains('on')) {
    const done = S.proxy.requests.filter((q) => q.done && q.ms != null);
    if (done.length) {
      draw('#req-chart', '<div class="readout" id="ro-lat"></div><div id="ch-lat"></div>');
      const fS = (v) => num(v, 1) + ' s';
      draw('#ro-lat', `<span class="cap">Durata di ogni richiesta finita</span><span class="tag">un punto per richiesta, all'ora in cui è finita · il punto con la croce è una richiesta fallita o interrotta</span>`);
      paint('lat', { dots: true, h: 120, floor: 2, pts: done.map((q) => [q.t + q.ms, q.ms / 1000, q.aborted || !(q.status >= 200 && q.status < 300), `${q.client} · ${reqStatus(q)[1]}`]), label: 'Durata delle richieste', fmt: fS, tick: (v) => num(v, v < 10 ? 1 : 0) + ' s', empty: 'Nessuna richiesta finita nel periodo' });
    } else { draw('#req-chart', ''); delete cache['#ro-lat']; delete cache['#ch-lat']; }
  }
}

// Eventi: dal server se li dichiara; altrimenti ricavati dalle righe "app" del log del motore.
const appLines = [];
function eventList() {
  if (S.events) return S.events;
  return appLines.slice(-80).reverse().map((l) => {
    const s = l.s.replace(/^──\s*/, '');
    const level = /pronto/.test(s) ? 'ok' : /fallito|scaduto|attenzione/.test(s) ? 'bad' : /codice [^0]/.test(s) ? 'warn' : 'info';
    return { n: l.n, t: l.t, kind: 'motore', level, text: s.charAt(0).toUpperCase() + s.slice(1) };
  });
}
const EV_ICON = { ok: '✓', bad: '✕', warn: '⚠', info: '•' };
const EV_KIND = { motore: 'Motore', download: 'Download', app: 'Plancia', richiesta: 'Richiesta' };
const evRow = (e) => `<li class="ev ${e.level}"><span class="evt">${when(e.t)}</span><span class="evi" aria-hidden="true">${EV_ICON[e.level] || '•'}</span><span class="evk">${EV_KIND[e.kind] || esc(e.kind)}</span><span class="evx">${esc(e.text)}</span></li>`;

function reqAsEvent(q) {
  const [, word, cls] = reqStatus(q);
  const bits = [`${q.client}${q.model ? ' → ' + q.model : ''}`, word];
  if (q.done && q.ms != null) bits.push('durata ' + dur(q.ms));
  if (q.promptTokens != null) bits.push(int(q.promptTokens) + ' token letti');
  if (q.outputTokens != null) bits.push(int(q.outputTokens) + ' scritti');
  if (q.tokS != null) bits.push(num(q.tokS, 1) + ' token/s');
  return { t: q.t, kind: 'richiesta', level: cls === 'ok' ? 'ok' : cls === 'run' ? 'info' : cls, text: bits.join(' · ') };
}

function drawEvents() {
  const ev = eventList();
  draw('#events', ev.length ? `<ul>${ev.map(evRow).join('')}</ul>` : '<div class="empty">Ancora nessun evento: qui compariranno avvii, arresti e download.</div>');
  const mixed = [...ev.slice(0, 8), ...S.proxy.requests.slice(0, 8).map(reqAsEvent)].sort((a, b) => b.t - a.t).slice(0, 8);
  draw('#recent', mixed.length ? `<ul class="events">${mixed.map(evRow).join('')}</ul>` : '<div class="empty">Ancora niente da mostrare.</div>');
}

function drawSettings() {
  const s = S.settings;
  const chk = (k, title, sub) => `<label class="set"><div><b>${title}</b><small>${sub}</small></div><input type="checkbox" class="switch" data-setting="${k}" ${s[k] ? 'checked' : ''}></label>`;
  draw('#settings', `<h2>Impostazioni</h2><p class="hint">Preferenze dell'app. Ogni interruttore ha effetto subito e resta salvato.</p>
    ${chk('rewriteModel', 'Accetta qualsiasi nome di modello', 'Plancia sostituisce il nome del modello chiesto dal programma con quello acceso: un programma configurato per un altro modello funziona comunque.')}
    ${chk('keepOnExit', 'Lascia acceso il modello quando chiudi Plancia', 'Se spento, chiudere Plancia ferma il motore e libera memoria video e RAM.')}
    ${chk('tailscale', 'Usa il modello anche da un altro PC (Tailscale)', 'L\'indirizzo per i programmi risponde anche su <code>&lt;IP Tailscale&gt;:' + s.proxyPort + '</code>, per i tuoi altri computer collegati a Tailscale. Mai sulla rete locale. Se Tailscale non è connesso riprova da solo.')}
    ${chk('downloadLowPriority', 'Download a bassa priorità', 'Lo scaricamento usa poca CPU e poco disco, per non rallentare il resto del PC.')}
    <div class="set"><div><b>File e cartelle</b><small>Le configurazioni dei modelli (preset) sono in un file JSON modificabile a mano; Plancia lo rilegge a ogni avvio di modello.</small></div>
      <span class="row"><button class="btn" data-action="open" data-what="presets">presets.json</button><button class="btn" data-action="open" data-what="data">Cartella dati</button></span></div>
    <h2 style="margin-top:18px">Riferimenti</h2>
    <dl class="kv" style="margin-top:8px"><dt>Indirizzo per i programmi</dt><dd>${esc(S.proxy.url)}</dd><dt>Nome di Plancia nei programmi (provider)</dt><dd>${esc(S.provider)}</dd>
      <dt>Variabile della chiave API</dt><dd>${esc(s.apiKeyEnv)}=local</dd><dt>Questa interfaccia</dt><dd>http://127.0.0.1:${s.uiPort}/</dd>
      <dt>Limite di velocità dei download</dt><dd>${+s.downloadRateMB ? s.downloadRateMB + ' MB/s' : 'nessuno'} (si cambia nella scheda Download)</dd></dl>`);
}

// Un benchmark in corso blocca avvii, arresti, preset e chat: lo si dice in ogni scheda tranne la sua.
function drawConflict() {
  $('#bench-badge').hidden = !S.benchBusy;
  draw('#conflict', S.benchBusy && currentTab !== 'benchmark' ? `<div class="card row between wrap" style="max-width:1560px;margin:0 auto 14px">
    <div><b class="warnline">◔ Benchmark in corso</b><p class="hint" style="margin:2px 0 0">Per non falsare i risultati, chat, avvio dei modelli e modifiche ai preset sono sospesi fino alla fine.</p></div>
    <span class="row"><button class="btn" data-action="goto" data-tab="benchmark">Vai al benchmark</button><button class="btn danger" data-action="plancia-bench-stop">Interrompi</button></span></div>` : '');
}

function render() {
  drawConflict(); drawMeters(); drawHero(); drawStatus(); drawPresets(); drawHarnesses(); drawDownloads(); drawRequests(); drawEvents(); drawSettings(); drawCharts();
  for (const b of document.querySelectorAll('#range button')) { const on = +b.dataset.min === rangeMin; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
}

// --------------------------------------------------------------------- log
const logEl = $('#log');
function addLog(line) {
  if (line.k === 'app') { appLines.push(line); if (appLines.length > 300) appLines.shift(); }
  $('#log-empty').hidden = true;
  const span = document.createElement('span');
  span.className = line.k;
  span.textContent = `${clock(line.t)}  ${line.s}\n`;
  logEl.append(span);
  while (logEl.childNodes.length > 3000) logEl.firstChild.remove();
  if ($('#log-follow').checked) logEl.scrollTop = logEl.scrollHeight;
}

// ------------------------------------------------------------------ modali
let modalBack = null;         // dove torna il fuoco alla chiusura
function modal(title, html) {
  if ($('#modal').hidden) modalBack = document.activeElement;
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = html;
  $('#modal').hidden = false;
}
// Chiude il riquadro; se c'è un preset con modifiche non salvate chiede prima conferma (force la salta).
function closeModal(force) {
  if ($('#modal').hidden) return;
  if (E && force !== true && peDirty() && !confirm('Chiudere senza salvare le modifiche al preset?')) return;
  const id = E && E.id;
  E = null;
  $('#modal').hidden = true; $('#modal-body').innerHTML = '';
  const back = modalBack && modalBack.isConnected ? modalBack : id ? document.querySelector(`[data-action="edit"][data-id="${CSS.escape(id)}"]`) : null;
  modalBack = null;
  if (back) back.focus();
}

// ------------------------------------------------------- editor dei preset
// Etichette in italiano dei flag conosciuti: [etichetta, spiegazione, è un percorso].
// È solo un vocabolario: un flag diventa un campo soltanto se un preset dello stesso motore lo usa già.
const FLAG_IT = {
  '--max-context': ['Contesto del motore (token)', 'legato al campo «Contesto» qui sopra'],
  '--ctx': ['Contesto del motore (token)', 'legato al campo «Contesto» qui sopra'],
  '-c': ['Contesto del motore (token)', 'legato al campo «Contesto» qui sopra'],
  '--kv': ['Formato della cache KV', 'la memoria della conversazione: più è compatta, più contesto entra nella scheda'],
  '--kv-dtype': ['Formato della cache KV', 'la memoria della conversazione: più è compatta, più contesto entra nella scheda'],
  '--cache-ram': ['Cache dei prompt in RAM'],
  '--gpu': ['Schede video usate', 'indici separati da virgola'],
  '--devices': ['Schede video usate', 'indici separati da virgola'],
  '--device': ['Scheda video principale'],
  '--gpu-mode': ['Modalità fra le schede'],
  '--layer-split': ['Strati sulla prima scheda', 'il resto va sulla seconda'],
  '--drafter-device': ['Scheda del modello di bozza'],
  '--vision-device': ['Scheda per le immagini'],
  '--prefill-chunk': ['Blocco di lettura del prompt (prefill)', 'token letti per passata'],
  '--spec': ['Decodifica speculativa'],
  '--draft-tokens': ['Token di bozza per passo'],
  '--ngram-draft-tokens': ['Token di bozza n-gram'],
  '--loop-passes': ['Passate dell\'adapter Looped'],
  '--default-max-tokens': ['Risposta massima del motore (token)', 'legato al campo «Risposta massima»'],
  '--predict': ['Risposta massima del motore (token)', 'legato al campo «Risposta massima»'],
  '--max-concurrency': ['Richieste in parallelo'],
  '--parallel': ['Richieste in parallelo'],
  '--reasoning': ['Ragionamento'],
  '--reasoning-effort': ['Livello di ragionamento'],
  '--reasoning-format': ['Formato del ragionamento'],
  '--vision': ['Lettura immagini'],
  '--flash-attn': ['Flash attention'],
  '--pending-timeout-ms': ['Attesa massima in coda (ms)'],
  '--health-loading': ['Risposta di /health mentre carica (codice HTTP)'],
  '--log-colours': ['Colori nel log'],
  '--model-id': ['Nome del modello esposto', 'deve restare uguale al nome del modello del preset'],
  '--alias': ['Nome del modello esposto', 'deve restare uguale al nome del modello del preset'],
  '--engine': ['Motore interno'],
  '--config': ['File di configurazione del motore', '', true],
  '--model': ['File del modello', '', true],
  '-m': ['File del modello', '', true],
  '--model-dir': ['Cartella del modello', '', true],
  '--mmproj': ['Proiettore per le immagini', '', true],
  '--draft-model': ['Modello di bozza', '', true],
  '--dflash-dir': ['Cartella del modello di bozza', '', true],
  '--ngram-volume': ['Volume n-gram', '', true],
  '--loop-adapter': ['Adapter Looped', '', true],
  '--chat-template': ['Modello di chat (template)', '', true],
  '--slot-save-path': ['Cartella degli slot salvati', '', true],
};
const FLAG_ORDER = Object.keys(FLAG_IT);
const CTX_SHORTCUTS = [['32k', 32768], ['64k', 65536], ['128k', 131072], ['256k', 262144], ['512k', 524288], ['1M', 1048576]];

let E = null;                 // preset in modifica: { id, info, name, summary, ctx, maxTokens, port, efforts, timeout, args, env }
const isFlagArg = (s) => /^--?[A-Za-z]/.test(s);
// Come server/presets.js: un flag seguito da un altro flag (o dalla fine) è un interruttore.
function parseArgs(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (!isFlagArg(args[i])) continue;
    const hasValue = i + 1 < args.length && !isFlagArg(args[i + 1]);
    out.push({ flag: args[i], value: hasValue ? args[i + 1] : null, at: i });
    if (hasValue) i++;
  }
  return out;
}
const isInt = (s) => /^\d+$/.test(String(s).trim());
// Il flag degli argomenti legato a un campo (ctx o maxTokens), se questo preset ce l'ha.
function peLink(field) {
  const found = parseArgs(E.args).filter((f) => f.value != null);
  for (const fl of E.info.links[field] || []) { const f = found.find((x) => x.flag === fl); if (f) return f; }
  return null;
}
const peLinkOf = (flag) => Object.keys(E.info.links).find((k) => E.info.links[k].includes(flag)) || null;
const peEngine = (flag) => E.info.flags.find((f) => f.flag === flag);
const envText = (env) => Object.entries(env || {}).map(([k, v]) => `${k}=${v}`).join('\n');
function envParse(text) {
  const env = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const i = line.indexOf('=');
    if (i < 1) throw new Error(`Variabili d'ambiente: la riga «${line}» non è nella forma NOME=valore.`);
    env[line.slice(0, i).trim()] = line.slice(i + 1);
  }
  return env;
}

function peState(info) {
  const p = info.preset;
  return {
    id: p.id, info, name: p.name || '', summary: p.summary || '', ctx: String(p.ctx ?? ''), maxTokens: String(p.maxTokens ?? ''), port: String(p.port ?? ''),
    efforts: (p.efforts || []).join(', '), timeout: String(p.loadTimeoutSec ?? ''), args: (p.args || []).map(String), env: envText(p.env),
  };
}

// I campi dei parametri: prima quelli che contano (contesto, cache KV, schede…), poi gli altri, in fondo i percorsi.
function peParams() {
  const rank = (f) => { const i = FLAG_ORDER.indexOf(f.flag); return i < 0 ? 500 + f.at : (FLAG_IT[f.flag][2] ? 1000 : 0) + i; };
  const here = parseArgs(E.args).filter((f) => !(peEngine(f.flag) || {}).managed);
  const values = here.filter((f) => f.value != null).sort((a, b) => rank(a) - rank(b));
  const has = new Set(here.map((f) => f.flag));
  const switches = [...here.filter((f) => f.value == null).map((f) => ({ flag: f.flag, at: f.at, on: true })),
    ...E.info.flags.filter((f) => f.kind === 'switch' && !f.managed && !has.has(f.flag)).map((f) => ({ flag: f.flag, at: -1, on: false }))];
  const addable = E.info.flags.filter((f) => f.kind === 'value' && !f.managed && !has.has(f.flag));
  return { values, switches, addable, sig: here.map((f) => `${f.flag}${f.value != null ? '=' : ''}@${f.at}`).join(' ') + '|' + addable.length };
}

function peParamsHtml(P) {
  const lab = (flag) => { const it = FLAG_IT[flag]; return `${it ? esc(it[0]) + ' ' : ''}<code>${esc(flag)}</code>${it && it[1] ? ` <small>${esc(it[1])}</small>` : ''}`; };
  let h = '';
  if (P.values.length) {
    h += '<div class="pe-grid">' + P.values.map((f, n) => {
      const known = (peEngine(f.flag) || { values: [] }).values.filter((v) => v !== f.value);
      const wide = (FLAG_IT[f.flag] || [])[2] || f.value.length > 28;
      return `<div class="field${wide ? ' wide' : ''}"><label for="pe-f${n}">${lab(f.flag)}</label>
        <span class="row"><input id="pe-f${n}" data-pe="flag" data-flag="${esc(f.flag)}" data-at="${f.at}" value="${esc(f.value)}" spellcheck="false" autocomplete="off"${known.length ? ` list="pe-l${n}"` : ''}>
        <button type="button" class="btn ghost sm" data-action="pe-remove" data-at="${f.at}" title="Toglie ${esc(f.flag)} dagli argomenti" aria-label="Togli ${esc(f.flag)}">Togli</button></span>
        ${known.length ? `<datalist id="pe-l${n}">${known.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}</div>`;
    }).join('') + '</div>';
  }
  if (P.switches.length) {
    h += '<div class="pe-switches" role="group" aria-label="Opzioni acceso/spento">' + P.switches.map((s) =>
      `<label class="inline"><input type="checkbox" data-pe="switch" data-flag="${esc(s.flag)}" data-at="${s.at}"${s.on ? ' checked' : ''}> ${lab(s.flag)}</label>`).join('') + '</div>';
  }
  if (!P.values.length && !P.switches.length) h += '<div class="hintline">Negli argomenti di questo preset non ci sono opzioni riconoscibili.</div>';
  if (P.addable.length) {
    h += `<div class="row wrap pe-add"><label class="inline" for="pe-add">Aggiungi un parametro usato da altri preset del motore ${esc(E.info.preset.engine)}</label>
      <select id="pe-add">${P.addable.map((f) => `<option value="${esc(f.flag)}">${esc(f.flag)}${FLAG_IT[f.flag] ? ' — ' + esc(FLAG_IT[f.flag][0]) : ''}</option>`).join('')}</select>
      <button type="button" class="btn sm" data-action="pe-add">Aggiungi</button></div>`;
  }
  return h;
}

function peCommand() {
  let env = {};
  try { env = envParse(E.env); } catch { /* si segnala al salvataggio */ }
  const p = E.info.preset;
  return commandLine({ exe: p.exe, cwd: p.cwd, port: E.port, args: E.args, env });
}

// Riallinea tutto ciò che è a schermo allo stato E, senza toccare il campo in cui si sta scrivendo.
function peSync(source) {
  const box = $('#pe');
  if (!box || !E) return;
  for (const el of box.querySelectorAll('.pe-base [data-pe]')) if (el !== source) el.value = E[el.dataset.pe];
  const raw = $('#pe-args');
  if (raw !== source) raw.value = E.args.join('\n');
  const P = peParams(), holder = $('#pe-params');
  const inside = source && holder.contains(source);
  if (holder.dataset.sig !== P.sig || !inside) {
    const flag = inside ? source.dataset.flag : null;
    holder.innerHTML = peParamsHtml(P);
    holder.dataset.sig = P.sig;
    if (inside) (holder.querySelector(`[data-pe][data-flag="${CSS.escape(flag || '')}"]`) || $('#pe-add') || $('#pe-args')).focus();
  }
  const n = isInt(E.ctx) ? +E.ctx : 0;
  for (const b of box.querySelectorAll('[data-action="pe-ctx"]')) { const on = +b.dataset.v === n; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  const link = peLink('ctx'), mlink = peLink('maxTokens');
  const cfgFile = parseArgs(E.args).find((f) => f.flag === '--config' && f.value);
  $('#pe-ctx-note').innerHTML = (n ? `${int(n)} token (${ctxLabel(n)}). ` : '') + (link
    ? `Legato a <code>${esc(link.flag)}</code> negli argomenti: cambiando l'uno cambia l'altro.`
    : `Negli argomenti di questo preset non c'è un flag di contesto: il numero serve a Plancia e ai client collegati${cfgFile ? `; il contesto vero del motore si imposta nel suo file di configurazione (<span class="mono">${esc(baseName(cfgFile.value))}</span>)` : ''}.`);
  $('#pe-max-note').innerHTML = mlink ? `Legato a <code>${esc(mlink.flag)}</code> negli argomenti.` : 'Usato da Plancia e dai client collegati.';
  $('#pe-cmd').textContent = peCommand();
}

function peInput(el) {
  const k = el.dataset.pe, v = el.value;
  if (k === 'ctx' || k === 'maxTokens') {
    E[k] = v;
    const f = peLink(k);
    if (f && isInt(v) && +v > 0) E.args[f.at + 1] = String(+v);
  } else if (k === 'flag') {
    const at = +el.dataset.at, link = peLinkOf(el.dataset.flag);
    E.args[at + 1] = v.trim();
    if (link && (peLink(link) || {}).at === at && isInt(v)) E[link] = String(+v);
  } else if (k === 'switch') {
    if (el.checked) E.args.push(el.dataset.flag); else E.args.splice(+el.dataset.at, 1);
  } else if (k === 'args') {
    E.args = v.split('\n').map((s) => s.trim()).filter(Boolean);
    for (const field of Object.keys(E.info.links)) { const f = peLink(field); if (f && isInt(f.value)) E[field] = String(+f.value); }
  } else E[k] = v;
  el.removeAttribute('aria-invalid');
  peSync(el);
}

function peError(message, field) {
  const box = $('#pe-msg');
  box.textContent = '✕ ' + message;
  box.hidden = false;
  for (const el of $('#pe').querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
  const map = { loadTimeoutSec: 'timeout', newId: 'name' };
  const el = field && $('#pe').querySelector(`[data-pe="${map[field] || field}"]`);
  if (el) { if (el.closest('details')) el.closest('details').open = true; el.setAttribute('aria-invalid', 'true'); el.focus(); }
  box.scrollIntoView({ block: 'nearest' });
}

// Controlli fatti subito (gli stessi li rifà il server); restituisce solo i campi cambiati rispetto al preset salvato.
function peCollect() {
  const bad = (message, field) => { const e = new Error(message); e.field = field; throw e; };
  const num = (s, what, field, min, max) => { if (!isInt(s) || +s < min || +s > max) bad(`${what}: scrivi un numero intero tra ${int(min)} e ${int(max)}.`, field); return +s; };
  const p = E.info.preset, all = {};
  all.name = E.name.trim();
  if (!all.name) bad('Nome: non può restare vuoto.', 'name');
  all.summary = E.summary.trim();
  all.ctx = num(E.ctx, 'Contesto', 'ctx', 1, 16777216);
  if (E.maxTokens.trim() || p.maxTokens != null) all.maxTokens = num(E.maxTokens, 'Risposta massima', 'maxTokens', 1, 16777216);
  all.port = num(E.port, 'Porta', 'port', 1024, 65535);
  if (E.info.reservedPorts.includes(all.port)) bad(`Porta ${all.port}: è riservata a Plancia (interfaccia e proxy). Scegline un'altra.`, 'port');
  if (E.timeout.trim() || p.loadTimeoutSec != null) all.loadTimeoutSec = num(E.timeout, 'Attesa massima del caricamento', 'timeout', 10, 86400);
  if (p.efforts) all.efforts = E.efforts.split(/[\s,;]+/).filter(Boolean);
  const empty = parseArgs(E.args).find((f) => f.value === '');
  if (empty) bad(`Il parametro ${empty.flag} è vuoto: scrivi un valore oppure toglilo.`, 'args');
  all.args = E.args.slice();
  try { all.env = envParse(E.env); } catch (e) { bad(e.message, 'env'); }
  const patch = {};
  for (const [k, v] of Object.entries(all)) if (JSON.stringify(v) !== JSON.stringify(k === 'summary' ? (p.summary || '') : k === 'env' ? (p.env || {}) : k === 'args' ? (p.args || []).map(String) : p[k])) patch[k] = v;
  return patch;
}
const peDirty = () => { try { return Object.keys(peCollect()).length > 0; } catch { return true; } };

async function editPreset(id) {
  let info;
  try { info = await api('/api/preset?id=' + encodeURIComponent(id)); } catch (e) { return toast(e.message, true); }
  const p = info.preset;
  E = peState(info);
  const lock = info.running ? ' disabled title="Il preset è in uso: ferma prima il modello"' : '';
  const base = (key, label, attrs, note = '') => `<label class="field"><span>${label}</span><input data-pe="${key}" value="${esc(E[key])}" autocomplete="off" spellcheck="false" ${attrs}>${note}</label>`;
  const number = 'type="number" min="1" step="1" inputmode="numeric"';
  modal(`Modifica · ${p.name}`, `<div id="pe" class="pe">
    <p class="hint">Motore <b>${esc(p.engine)}</b> · identificativo <code>${esc(p.id)}</code>${info.user ? ' · creato da te' : info.modified ? ' · modificato rispetto all\'originale' : ' · valori originali'}. Le modifiche valgono dal prossimo avvio del modello; prima di ogni salvataggio Plancia fa una copia di backup di <code>presets.json</code>.</p>
    ${info.running ? '<div class="warnline box"><b>⚠ Questo preset è in uso adesso.</b> Per cambiarlo ferma prima il modello; nel frattempo puoi salvare le modifiche come nuovo preset.</div>' : ''}
    <div id="pe-msg" class="badline box" role="alert" hidden></div>
    <h4>Dati di base</h4>
    <div class="pe-grid pe-base">
      ${base('name', 'Nome', 'maxlength="120"')}
      ${base('summary', 'Descrizione', 'maxlength="600"')}
      <div class="field wide"><label for="pe-ctx">Contesto <small>(token: quanto testo il modello tiene presente insieme)</small></label>
        <span class="row wrap"><input id="pe-ctx" data-pe="ctx" value="${esc(E.ctx)}" ${number} aria-describedby="pe-ctx-note">
          <span class="seg" role="group" aria-label="Scorciatoie per il contesto">${CTX_SHORTCUTS.map(([l, v]) => `<button type="button" data-action="pe-ctx" data-v="${v}" title="${int(v)} token">${l}</button>`).join('')}</span></span>
        <small id="pe-ctx-note"></small></div>
      ${base('maxTokens', 'Risposta massima <small>(token)</small>', number + ' aria-describedby="pe-max-note"', '<small id="pe-max-note"></small>')}
      ${base('port', 'Porta del motore <small>(interna; <code>{port}</code> negli argomenti)</small>', 'type="number" min="1024" max="65535" step="1" inputmode="numeric"')}
      ${p.efforts ? base('efforts', 'Livelli di effort <small>(separati da virgola)</small>', '') : ''}
      ${base('timeout', 'Attesa massima del caricamento <small>(secondi)</small>', 'type="number" min="10" step="1" inputmode="numeric"')}
    </div>
    <h4>Parametri del motore</h4>
    <p class="hint">Letti dagli argomenti del comando: accanto a ogni campo c'è il flag originale. Compaiono solo le opzioni già usate da un preset del motore ${esc(p.engine)}. Porta e indirizzo (<code>--port</code>, <code>--host</code>) li governa Plancia.</p>
    <div id="pe-params"></div>
    <details ${det('pe-adv')}><summary>Avanzate: argomenti grezzi e variabili d'ambiente</summary>
      <label class="field"><span>Argomenti del comando <small>(uno per riga, nell'ordine in cui vengono passati; <code>{port}</code> diventa la porta)</small></span>
        <textarea id="pe-args" data-pe="args" spellcheck="false"></textarea></label>
      <label class="field"><span>Variabili d'ambiente <small>(una per riga, NOME=valore)</small></span>
        <textarea id="pe-env" data-pe="env" class="short" spellcheck="false">${esc(E.env)}</textarea></label>
    </details>
    <h4>Riga di comando risultante</h4>
    <pre class="cmd" id="pe-cmd" tabindex="0" aria-label="Anteprima della riga di comando"></pre>
    <div class="row between wrap pe-actions">
      <span class="row wrap">${info.user ? `<button type="button" class="btn danger" data-action="preset-delete"${lock}>Elimina</button>`
        : `<button type="button" class="btn" data-action="preset-reset"${info.running ? lock : info.modified ? ' title="Riporta questo preset ai valori di serie"' : ' disabled title="Il preset ha già i valori originali"'}>Ripristina originale</button>`}</span>
      <span class="row wrap"><button type="button" class="btn ghost" data-action="pe-cancel">Annulla</button>
        <button type="button" class="btn" data-action="preset-save" data-mode="new" title="Crea una copia con queste modifiche e lascia intatto questo preset">Salva come nuovo preset</button>
        <button type="button" class="btn primary" data-action="preset-save"${lock}>Salva</button></span>
    </div></div>`);
  peSync(null);
  $('#pe [data-pe="name"]').focus();
}

function showPlan(id, out) {
  let body;
  try {
    const j = JSON.parse(out.stdout.slice(out.stdout.indexOf('{')));
    const m = j.memory;
    if (!m) body = `<p>${esc(j.memory_reason || 'Il motore non ha un piano a secco per questa combinazione.')}</p>`;
    else {
      const verdict = { fits: '✓ Entra tutto nelle schede', ram: '◔ Parte, con una quota di esperti in RAM', no: '✕ Non parte' }[m.verdict] || m.verdict;
      const cards = m.cards.map((c) => `<tr><td>${esc(c.role)}</td><td class="num">${gb(c.free)} / ${gb(c.total)}</td><td class="num">${gb(c.weights)}</td><td class="num">${gb(c.kv.full)}</td>
        <td class="num">${c.experts.count.toLocaleString('it-IT')} → ${c.experts.full.toLocaleString('it-IT')}</td><td class="num">${gb(c.used)}</td></tr>`).join('');
      const lc = Object.entries(m.largest_context || {}).map(([k, v]) => `${esc(k)}: parte fino a ${ctxLabel(v.starts)}`).join(' · ');
      body = `<p><b style="color:${m.verdict === 'no' ? 'var(--bad)' : m.verdict === 'fits' ? 'var(--ok)' : 'var(--warn)'}">${esc(verdict)}</b> · contesto ${ctxLabel(m.context)} · kv ${esc(m.kv)}${m.why ? ' · ' + esc(m.why) : ''}</p>
        <table><thead><tr><th>Scheda</th><th class="num">Libera / totale</th><th class="num">Pesi</th><th class="num">Cache a contesto pieno</th><th class="num">Esperti (avvio → pieno)</th><th class="num">Occupata</th></tr></thead><tbody>${cards}</tbody></table>
        <p class="hint" style="margin-top:12px">Esperti totali ${m.experts.total.toLocaleString('it-IT')} (${gb(m.experts.bytes)}) · in RAM a contesto pieno ${m.host.experts.toLocaleString('it-IT')} · RAM bloccata ${gb(m.host.total)} di ${gb(m.host.available)} disponibili${lc ? '<br>Contesto massimo — ' + lc : ''}</p>`;
    }
  } catch { body = ''; }
  if (out.reclaim) body += `<p class="hint">Le schede ora sono occupate da un altro server: il piano è calcolato come se venisse spento (memoria contata libera: ${esc(out.reclaim)} MiB).</p>`;
  modal('Piano di memoria (calcolo senza caricare il modello)', `${body}<details style="margin-top:10px"><summary class="hint">Uscita completa del motore</summary><pre class="log" style="height:30vh">${esc(out.stdout + '\n' + out.stderr)}</pre></details>`);
}

// ------------------------------------------------------------------- azioni
const actions = {
  start(d, el) { el.disabled = true; return run(api('/api/start', { id: d.id })).finally(() => { el.disabled = false; }); },
  'model-switch': (d) => run(switchModel(d.id)),
  stop() {
    const n = S.proxy.totals.active;
    if (n && !confirm(`${n === 1 ? 'C\'è una richiesta in corso' : `Ci sono ${n} richieste in corso`}: fermando il modello la risposta viene interrotta. Fermarlo comunque?`)) return;
    run(api('/api/stop', {}));
  },
  'plancia-reload': () => location.reload(),
  'plancia-bench-stop'(d, el) { el.disabled = true; run(api('/api/bench/stop', {})).finally(() => { el.disabled = false; }); },
  copy: (d) => navigator.clipboard.writeText(d.text).then(() => toast('Copiato')),
  goto: (d) => showTab(d.tab),
  'goto-log': () => showTab('attivita'),
  range(d) { rangeMin = +d.min; try { localStorage.setItem('plancia.range', rangeMin); } catch { /* pazienza */ } render(); },
  edit: (d) => editPreset(d.id),
  'modal-close': () => closeModal(),
  open: (d) => run(api('/api/open', { what: d.what })),
  'dl-start': (d) => run(api('/api/download/start', { id: d.id })),
  'dl-pause': (d) => run(api('/api/download/pause', { id: d.id })),
  async plan(d, el) {
    el.disabled = true; el.textContent = 'Calcolo…';
    try {
      // Se un altro server occupa le schede, la sua memoria tornerà libera: la si dichiara al piano.
      showPlan(d.id, await api('/api/plan', { id: d.id }));
    } catch (e) { modal('Piano di memoria', `<pre class="log" style="height:auto;max-height:50vh">${esc(e.message)}</pre>`); }
    cache['#ms-list'] = null;
    drawPresets();
  },
  async launch(d) {
    try {
      const r = await api('/api/launch', { id: d.id, cwd: $('#cwd').value.trim() || undefined, setDefault: true });
      const x = S.harnesses.find((h) => h.id === d.id);
      toast(`${x.name} aperto${r.changed ? ' · configurazione aggiornata (backup salvato)' : ''}${d.id === 'deepseek' && r.changed ? '\nSe DeepSeek Harness era già aperto, chiudilo dalla tray e riaprilo.' : ''}`);
    } catch (e) { toast(e.message, true); }
  },
  async 'preset-save'(d, el) {
    let patch;
    try { patch = peCollect(); } catch (e) { return peError(e.message, e.field); }
    const asNew = d.mode === 'new';
    if (!asNew && !Object.keys(patch).length) { closeModal(true); return toast('Nessuna modifica da salvare'); }
    el.disabled = true;
    try {
      if (asNew) {
        const r = await api('/api/preset/duplicate', { id: E.id, preset: patch });
        closeModal(true); toast(`Creato il nuovo preset «${r.preset.name}»`);
      } else {
        await api('/api/preset', { id: E.id, preset: patch }, 'PUT');
        closeModal(true); toast('Preset salvato: vale dal prossimo avvio del modello');
      }
    } catch (e) { el.disabled = false; if (E) peError(e.message, e.field); else toast(e.message, true); }
  },
  async 'preset-reset'() {
    if (!confirm(`Riportare «${E.info.preset.name}» ai valori originali? Le modifiche fatte a questo preset vanno perse (resta la copia di backup).`)) return;
    try { await api('/api/preset/reset', { id: E.id }); closeModal(true); toast('Preset riportato ai valori originali'); } catch (e) { peError(e.message, e.field); }
  },
  async 'preset-delete'() {
    if (!confirm(`Eliminare il preset «${E.info.preset.name}»? Non si può annullare da qui (resta la copia di backup).`)) return;
    try { await api('/api/preset/delete', { id: E.id }); closeModal(true); toast('Preset eliminato'); } catch (e) { peError(e.message, e.field); }
  },
  'pe-cancel': () => closeModal(true),
  'pe-ctx'(d) {
    E.ctx = d.v;
    const f = peLink('ctx');
    if (f) E.args[f.at + 1] = d.v;
    peSync(null);
  },
  'pe-remove'(d, el) { E.args.splice(+d.at, 2); peSync(el); },
  'pe-add'() {
    const flag = $('#pe-add').value, f = peEngine(flag), link = peLinkOf(flag);
    if (!f) return;
    E.args.push(flag, link && isInt(E[link]) ? String(+E[link]) : f.values[0]);
    peSync(null);
    const input = $('#pe-params').querySelector(`[data-pe="flag"][data-flag="${CSS.escape(flag)}"]`);
    if (input) input.focus();
  },
  async 'hf-list'() {
    const repo = $('#hf-repo').value.trim();
    $('#hf-files').innerHTML = '<div class="empty">Cerco…</div>';
    try {
      const r = await api('/api/hf/files', { repo });
      window.hfLast = r;
      $('#hf-files').innerHTML = r.files.length ? `<table style="margin-top:10px"><tbody>${r.files.map((f, i) => `<tr><td class="mono">${esc(f.file)}</td><td class="num">${gb(f.size)}</td>
        <td class="num"><button class="btn sm" data-action="hf-add" data-i="${i}">Aggiungi all'elenco</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nessun file grande in questo repository.</div>';
    } catch (e) { $('#hf-files').innerHTML = `<div class="badline">✕ ${esc(e.message)}</div>`; }
  },
  async 'hf-add'(d) {
    const r = window.hfLast, f = r.files[+d.i];
    const dest = prompt('Cartella di destinazione', 'C:\\AI\\models\\' + r.repo.split('/')[1].toLowerCase());
    if (!dest) return;
    try { await api('/api/catalog/add', { repo: r.repo, revision: r.revision, file: f.file, size: f.size, sha256: f.sha256, dest }); toast('Aggiunto all\'elenco'); } catch (e) { toast(e.message, true); }
  },
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (el && actions[el.dataset.action]) actions[el.dataset.action](el.dataset, el);
});
document.addEventListener('change', (ev) => {
  const k = ev.target.dataset.setting;
  if (k) run(api('/api/settings', { [k]: ev.target.checked }));
  if (ev.target.id === 'rate') run(api('/api/settings', { downloadRateMB: +ev.target.value }));
});
$('#modal').addEventListener('click', (ev) => { if (ev.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeModal(); });
document.addEventListener('input', (ev) => { if (E && ev.target.dataset && ev.target.dataset.pe) peInput(ev.target); });
// Con il riquadro aperto il tasto Tab resta al suo interno.
$('#modal').addEventListener('keydown', (ev) => {
  if (ev.key !== 'Tab') return;
  const f = [...$('#modal').querySelectorAll('button, input, select, textarea, summary, [tabindex]')].filter((x) => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
  else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
});

// -------------------------------------------------------------- navigazione
const mainEl = document.querySelector('main');
const scrolls = {};           // scheda -> scorrimento, per ritrovarla dov'era
function showTab(name) {
  const view = document.getElementById('view-' + name);
  if (!view || !view.classList.contains('view')) return false;
  const changed = name !== currentTab;
  const lostFocus = changed && document.activeElement && document.activeElement.closest('.view');
  if (changed) scrolls[currentTab] = mainEl.scrollTop;
  currentTab = name;
  for (const b of document.querySelectorAll('#tabs button')) { const on = b.dataset.tab === name; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v === view);
  if (changed) mainEl.scrollTop = scrolls[name] || 0;
  // Il fuoco era dentro la scheda appena nascosta: lo si porta in quella nuova.
  if (lostFocus) { view.tabIndex = -1; view.focus({ preventScroll: true }); }
  if (name === 'attivita') logEl.scrollTop = logEl.scrollHeight;
  hideTip();
  if (S) { render(); updateModules(); }
  return true;
}
window.planciaGo = showTab;
$('#tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) showTab(b.dataset.tab); });
// Con le frecce ci si sposta fra le voci del menu; Invio o Spazio aprono la scheda.
$('#tabs').addEventListener('keydown', (ev) => {
  const list = [...document.querySelectorAll('#tabs button')], i = list.indexOf(document.activeElement);
  const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[ev.key];
  if (i < 0 || to === undefined || ev.ctrlKey || ev.altKey || ev.metaKey) return;
  ev.preventDefault();
  list[(to + list.length) % list.length].focus();
});

// ------------------------------------------------------------------- moduli
// Ogni scheda dei moduli è un oggetto window.PlanciaX = { mount(el), update(stato, visibile) }.
// Se uno si rompe, il resto di Plancia continua a funzionare.
const MODULES = [['panoramica', 'PlanciaNeural'], ['viewer', 'PlanciaViewer'], ['libreria', 'PlanciaLibrary'], ['agenti', 'PlanciaAnalytics'], ['atlante','PlanciaAtlas'], ['glossari', 'PlanciaGlossaries'], ['chat', 'PlanciaChat'], ['benchmark', 'PlanciaBench']];
const mounted = [];           // { tab, mod, failed } dei moduli montati
function planciaBoot() {
  for (const [tab, name] of MODULES) {
    const el = document.getElementById('view-' + tab);
    try {
      if (!window[name]) throw new Error(`${name} non è stato caricato`);
      window[name].mount(el);
      mounted.push({ tab, mod: window[name], failed: '' });
    } catch (e) {
      console.error(`[plancia] scheda ${tab}:`, e);
      el.innerHTML = '<div class="card"><div class="empty"><p><b>Questa scheda non si è aperta.</b></p><p>Le altre funzionano normalmente. Prova a ricaricare; se non basta, chiudi e riapri Plancia.</p><button class="btn" data-action="plancia-reload">Ricarica</button></div></div>';
    }
  }
  if (S) updateModules();
}
function updateModules() {
  for (const m of mounted) {
    try { m.mod.update(S, m.tab === currentTab); m.failed = ''; } catch (e) {
      // Lo stato arriva ogni secondo: lo stesso errore si segnala una volta sola.
      if (m.failed !== e.message) console.error(`[plancia] aggiornamento della scheda ${m.tab}:`, e);
      m.failed = e.message;
    }
  }
}

// ------------------------------------------------------------------- avvio
api('/api/logs').then((r) => r.lines.forEach(addLog)).catch(() => {});
// Storico già raccolto dal server: riempie i grafici subito, senza aspettare.
api('/api/history').then((r) => {
  const first = H.length ? H[0].t : Infinity;
  H.unshift(...(r.points || []).filter((p) => p.t < first - STEP / 2 && p.t > Date.now() - KEEP));
  if (S) render();
}).catch(() => { /* server senza storico: i grafici partono da adesso */ });
const es = new EventSource('/api/events?token=' + TOKEN);
// Se il collegamento con Plancia cade, lo si dice: i numeri a schermo non sono più aggiornati.
let lastState = 0;
function offline(on) {
  let el = $('#offline');
  if (!on) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'offline'; el.setAttribute('role', 'alert'); document.body.insertBefore(el, document.querySelector('main')); }
  el.textContent = `⚠ Collegamento con Plancia interrotto${lastState ? ' alle ' + clock(lastState) : ''}: i dati qui sotto non si aggiornano più. Se non torna da solo, chiudi e riapri Plancia.`;
}
es.addEventListener('error', () => offline(true));
setInterval(() => { if (lastState && Date.now() - lastState > 6000) offline(true); }, 3000);
es.addEventListener('state', (ev) => {
  S = JSON.parse(ev.data);
  lastState = Date.now(); offline(false);
  if (!$('#cwd').value && S.settings.workdirs[0] && document.activeElement !== $('#cwd')) $('#cwd').value = S.settings.workdirs[0];
  samplePoint();
  render();
  updateModules();
});
es.addEventListener('log', (ev) => addLog(JSON.parse(ev.data)));

window.addEventListener('resize', () => { if (S) render(); });
