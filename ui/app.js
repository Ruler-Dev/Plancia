'use strict';
const TOKEN = window.PLANCIA_TOKEN;
const $ = (s) => document.querySelector(s);
let S = null;                 // ultimo stato ricevuto
let currentTab = 'panoramica';
const cache = {};             // html già disegnato, per non ridisegnare a vuoto

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 1) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d });
const int = (v) => Math.round(v).toLocaleString('en-US');
const gb = (b) => num(b / 1e9, b >= 1e10 ? 1 : 2) + ' GB';
const ctxLabel = (n) => (n >= 1048576 ? (n / 1048576).toFixed(n % 1048576 ? 1 : 0) + 'M' : Math.round(n / 1024) + 'K');
const dur = (ms) => (ms == null ? '' : ms < 1000 ? Math.round(ms) + ' ms' : ms < 60000 ? num(ms / 1000, 1) + ' s' : ms < 3600000 ? Math.floor(ms / 60000) + ' min ' + Math.round((ms % 60000) / 1000) + ' s' : Math.floor(ms / 3600000) + ' h ' + Math.round((ms % 3600000) / 60000) + ' min');
const durMin = (ms) => (ms < 60000 ? 'less than 1 min' : ms < 3600000 ? Math.round(ms / 60000) + ' min' : Math.floor(ms / 3600000) + ' h ' + Math.round((ms % 3600000) / 60000) + ' min');
const clock = (t) => new Date(t).toLocaleTimeString('en-US');
const hhmm = (t) => new Date(t).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const when = (t) => (sameDay(t, Date.now()) ? clock(t) : new Date(t).toLocaleDateString('en-US', { day: '2-digit', month: '2-digit' }) + ' ' + clock(t));
const baseName = (p) => String(p).split(/[\\/]/).pop();

async function api(path, body, method) {
  const r = await fetch(path, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: { 'x-plancia-token': TOKEN, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Error ${r.status}`), { field: j.field, status: r.status });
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
  stopped: { icon: '○', word: 'Off', text: 'No model is running. Apps that try to connect get an error until you start one from the Models tab.' },
  starting: { icon: '◔', word: 'Loading', text: 'The engine is reading the model from disk and loading it into memory. This can take from a few seconds to many minutes; connected apps have to wait in the meantime.' },
  ready: { icon: '✓', word: 'Ready', text: 'The model is in memory and is answering requests from connected apps.' },
  failed: { icon: '✕', word: 'Error', text: 'The engine failed to start or exited on its own. The reason is in the engine messages (Activity tab).' },
  stopping: { icon: '◌', word: 'Stopping', text: 'The engine is shutting down and freeing memory.' },
  external: { icon: '↗', word: 'Running outside Plancia', text: 'A model was started by another app (for example “qwen start”). Plancia uses it and forwards requests to it, but does not stop it.' },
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
  s += `<text class="ax" x="${CL}" y="${h - 5}">${rangeMin} min ago</text><text class="ax" x="${f((CL + CW - CR) / 2)}" y="${h - 5}" text-anchor="middle">${num(rangeMin / 2, 1)} min ago</text><text class="ax" x="${CW - CR}" y="${h - 5}" text-anchor="end">now</text>`;
  if (o.limit) {
    s += `<line class="limit" x1="${CL}" x2="${CW - CR}" y1="${f(y(o.limit))}" y2="${f(y(o.limit))}"/><text class="ax" x="${CW - CR - 2}" y="${f(y(o.limit) - 4)}" text-anchor="end">${esc(o.limitLabel || '')}</text>`;
  }
  if (!pts.length) {
    s += `<text class="ax empty" x="${f((CL + CW - CR) / 2)}" y="${f(h / 2)}" text-anchor="middle">${esc(o.empty || 'Collecting data…')}</text>`;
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
  let aria = `${o.label}: no data in this period.`;
  if (pts.length) {
    const vals = pts.map((p) => p[1]);
    aria = `${o.label}. Last ${rangeMin} minutes: now ${o.fmt(vals[vals.length - 1])}, minimum ${o.fmt(Math.min(...vals))}, maximum ${o.fmt(Math.max(...vals))}.`;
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
  return `Min ${fmt(Math.min(...v))}　 Avg ${fmt(v.reduce((a, b) => a + b, 0) / v.length)}　 Max ${fmt(Math.max(...v))}`;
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
  tip.innerHTML = `<b>${esc(c.o.fmt(hp[1]))}</b><span>${esc(hp[3] || c.o.label)}</span><span>at ${clock(hp[0])}</span>`;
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

const sensorText=(v,unit,digits=0)=>Number.isFinite(v)?num(v,digits)+' '+unit:'—';
function drawCharts() {
  if (!$('#view-panoramica').classList.contains('on')) return;
  const gpus = S.sys.gpus;
  // Lo scheletro cambia solo se cambiano le schede: i valori si aggiornano dentro, pezzo per pezzo.
  let sk = gpus.length ? '' : '<p class="gpu-empty">No GPU detected. Check that the NVIDIA driver is available.</p>';
  gpus.forEach((g, i) => {
    sk += `<div class="card chartcard gpu"><h3><span>GPU ${String(g.index).padStart(2,'0')}</span> ${esc(g.name.replace(/^NVIDIA /i,''))}</h3>
      <div class="readout" id="ro-vram${i}"></div><div id="ch-vram${i}"></div><div class="substat" id="st-vram${i}"></div>
      <div class="readout" id="ro-util${i}"></div><div id="ch-util${i}"></div><div class="substat" id="st-util${i}"></div>
      <div class="readout" id="ro-temp${i}"></div><div id="ch-temp${i}"></div><div class="substat" id="st-temp${i}"></div>
      <div class="readout" id="ro-watts${i}"></div><div id="ch-watts${i}"></div><div class="substat" id="st-watts${i}"></div></div>`;
  });
  sk += chartCard('ram', 'System memory (RAM)', 'Your PC’s memory. Large models keep whatever does not fit on the graphics cards here; if it fills up, everything slows down.');
  sk += chartCard('tok', 'Model write speed', 'How many <b>tokens</b> (word fragments) per second the model is generating, across all active requests.');
  sk += chartCard('act', 'Active requests', 'How many requests from connected apps the model is serving right now.');
  sk += chartCard('dl', 'Download speed', 'Megabytes per second for the current download. Details are in the Downloads tab.');
  if (cache['#charts'] !== sk) {
    for (const k of Object.keys(cache)) if (/^#(ch|ro|st)-/.test(k)) delete cache[k];
    draw('#charts', sk);
  }
  gpus.forEach((g, i) => {
    const tot = g.totalMiB / 1024, used = g.usedMiB / 1024;
    const fGb = (v) => num(v, 1) + ' GiB', fPct = (v) => Math.round(v) + '%';
    const vp = H.map((p) => [p.t, p.g[i] ? p.g[i][0] / 1024 : null]);
    const up = H.map((p) => [p.t, p.g[i] ? p.g[i][1] : null]);
    const free = Number.isFinite(g.freeMiB) ? g.freeMiB / 1024 : tot - used;
    const pct = (used / tot) * 100;
    draw('#ro-vram' + i, `<span class="cap">VRAM</span><b>${num(used, 1)} <small>of ${num(tot, 1)} GiB</small></b><span class="tag">${Math.round(pct)}% · ${num(free, 2)} GiB free${free / tot < 0.05 ? ' · ⚠ almost full' : ''}</span>`);
    paint('vram' + i, { pts: vp, yMax: Math.ceil(tot), label: `Video memory used, card ${g.index}`, fmt: fGb, tick: (v) => num(v, 0) + ' GiB' });
    draw('#st-vram' + i, stats(vp, fGb));
    draw('#ro-util' + i, `<span class="cap">GPU load</span><b>${sensorText(g.util,'%')}</b><span class="tag" title="Graphics clock and share of time spent reading or writing device memory">${sensorText(g.clockMHz,'MHz')} · Memory busy ${sensorText(g.memoryBusy,'%')}</span>`);
    paint('util' + i, { pts: up, yMax: 100, h: 104, label: `Usage of card ${g.index}`, fmt: fPct, tick: (v) => v + '%' });
    draw('#st-util' + i, stats(up, fPct));
    for (const [key,label,column,value,unit,detail] of [
      ['temp','Temperature',2,g.temp,'°C','Fan '+sensorText(g.fanPct,'%')],
      ['watts','Power',3,g.powerW,'W',g.limitW>0?'Limit '+sensorText(g.limitW,'W')+(g.powerW!=null?' · '+sensorText(100*g.powerW/g.limitW,'%'):''):'Limit —']
    ]) {
      const id=key+i, pts=H.map(p=>[p.t,p.g[i]?.[column] ?? null]);
      const fmt=v=>sensorText(v,unit,1);
      draw('#ro-'+id,`<span class="cap">${label}</span><b>${fmt(value)}</b><span class="tag">${detail}</span>`);
      paint(id,{pts,h:94,floor:key==='temp'?100:g.limitW||1,label:label+' · '+g.name,fmt,tick:v=>sensorText(v,unit)});
      draw('#st-'+id,stats(pts,fmt));
    }
  });
  const r = S.sys.ram;
  const fGb = (v) => num(v, 1) + ' GB';
  const rp = H.map((p) => [p.t, p.ram]);
  draw('#ro-ram', `<span class="cap">RAM used</span><b>${num(r.usedGB, 0)} <small>of ${num(r.totalGB, 0)} GB</small></b><span class="tag">${r.totalGB ? Math.round((r.usedGB / r.totalGB) * 100) : 0}% · ${num(r.totalGB - r.usedGB, 0)} GB free</span>`);
  paint('ram', { pts: rp, yMax: Math.ceil(r.totalGB) || 1, label: 'RAM used', fmt: fGb, tick: (v) => num(v, 0) + ' GB' });
  draw('#st-ram', stats(rp, fGb));

  const t = S.proxy.totals;
  const live = t.streamTokens != null;
  const fTok = (v) => num(v, 1) + ' tokens/s';
  const tp = H.map((p) => [p.t, p.tok]);
  const lastReq = S.proxy.requests.find((q) => q.tokS != null);
  draw('#ro-tok', `<span class="cap">Now</span><b>${num(H.length ? H[H.length - 1].tok : 0, 1)} <small>tokens/s</small></b><span class="tag">${lastReq ? `last measured response: ${num(lastReq.tokS, 1)} tokens/s (${lastReq.tokSSource === 'motore' ? 'engine' : lastReq.tokSSource === 'proxy' ? 'proxy estimate' : 'source not reported'})` : 'no responses measured yet'}</span>`);
  paint('tok', { pts: tp, floor: 10, label: 'Tokens generated per second', fmt: fTok, tick: (v) => num(v, 0), empty: 'No data yet' });
  draw('#st-tok', live
    ? 'Live estimate: streaming response chunks counted by the proxy (1 chunk ≈ 1 token). The exact value for each response is in the Activity tab.'
    : 'Updates in steps: tokens are counted only when a response ends. Live estimates will be available the next time Plancia restarts.');

  const fAct = (v) => Math.round(v) + (Math.round(v) === 1 ? ' request' : ' requests');
  const ap = H.map((p) => [p.t, p.act]);
  draw('#ro-act', `<span class="cap">Now</span><b>${t.active} <small>active</small></b><span class="tag">${int(t.count)} received since Plancia opened${t.rejected ? ` · ${int(t.rejected)} rejected (no model running)` : ''}</span>`);
  paint('act', { pts: ap, step: true, floor: 2, label: 'Active requests', fmt: fAct, tick: (v) => num(v, 0) });
  draw('#st-act', `Total: ${int(t.promptTokens ?? 0)} tokens read · ${int(t.outputTokens)} tokens written (exact count reported by the engine).`);
  drawDlChart('dl');
}

function drawDlChart(id) {
  const fMb = (v) => num(v, 1) + ' MB/s';
  const dp = H.map((p) => [p.t, p.dl / 1e6]);
  const running = S.downloads.filter((d) => d.status === 'running');
  const now = running.reduce((a, d) => a + d.speed, 0) / 1e6;
  const lim = +S.settings.downloadRateMB || 0;
  draw('#ro-' + id, `<span class="cap">Now</span><b>${num(now, 1)} <small>MB/s</small></b><span class="tag">${running.length ? esc(running[0].name) : 'no active download'}${lim ? ` · limit ${lim} MB/s` : ' · no limit'}</span>`);
  paint(id, { pts: dp, floor: 5, limit: lim || null, limitLabel: lim ? `limit ${lim} MB/s` : '', label: 'Download speed', fmt: fMb, tick: (v) => num(v, 0), empty: 'No data yet' });
  draw('#st-' + id, stats(dp, fMb));
}

// ------------------------------------------------------------------ disegno
function drawMeters() {
  const m = [];
  for (const g of S.sys.gpus) {
    const pct = (g.usedMiB / g.totalMiB) * 100;
    m.push(`<div class="meter" title="Graphics card ${g.index}: ${esc(g.name)} · video memory used ${Math.round(pct)}% · usage ${sensorText(g.util,'%')} · ${sensorText(g.temp,'°C')} · ${sensorText(g.powerW,'W')}">
      <div class="lab"><span>${esc(g.name.replace(/Blackwell/, '').trim())}</span><b>${num(g.usedMiB / 1024, 1)} / ${num(g.totalMiB / 1024, 0)} GiB</b></div>
      <div class="lab gpu-vitals"><span>${sensorText(g.temp,'°C')}</span><span>${sensorText(g.powerW,'W')}</span><span>${sensorText(g.util,'%')} load</span></div>
      <div class="bar ${pct > 95 ? 'full' : pct > 80 ? 'hot' : ''}"><i style="width:${pct.toFixed(1)}%"></i></div></div>`);
  }
  const r = S.sys.ram;
  if (r.totalGB) {
    const pct = (r.usedGB / r.totalGB) * 100;
    m.push(`<div class="meter" title="System memory used: ${Math.round(pct)}%"><div class="lab"><span>RAM</span><b>${num(r.usedGB, 0)} / ${num(r.totalGB, 0)} GB</b></div>
      <div class="bar ${pct > 95 ? 'full' : pct > 85 ? 'hot' : ''}"><i style="width:${pct.toFixed(1)}%"></i></div></div>`);
  }
  draw('#meters', m.join(''));
}

function loadingBlock(r) {
  const secs = Math.round((Date.now() - r.startedAt) / 1000);
  const pct = r.progress != null ? Math.round(r.progress * 100) : null;
  return `<div class="bar big ${pct == null ? 'indet' : ''}" role="progressbar" aria-label="Loading model" ${pct != null ? `aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"` : ''}><i style="width:${pct ?? 100}%"></i></div>
    <div class="status-sub">${pct != null ? `<b>${pct}%</b> · ` : 'The engine does not report a percentage · '}running for ${dur(secs * 1000)}${r.message ? ' · ' + esc(r.message) : ''}</div>`;
}

const BENCH_WHY = 'Benchmark running: wait for it to finish or stop it';
const stopBtn = (label) => `<button class="btn danger" data-action="stop" ${S.benchBusy ? `disabled title="${BENCH_WHY}"` : 'title="Shuts down the engine and frees memory"'}>■ ${label}</button>`;

function stateButtons(r, p) {
  const b = [];
  if (['ready', 'external'].includes(r.status)) b.push('<button class="btn primary" data-action="goto" data-tab="chat">Open chat</button>');
  if (['starting', 'ready'].includes(r.status)) b.push(stopBtn('Stop model'));
  if (r.status === 'stopped' || r.status === 'failed') b.push(`<button class="btn primary" data-action="goto" data-tab="modelli">Choose model</button>`);
  if (r.status === 'failed') b.push(`<button class="btn" data-action="goto" data-tab="attivita">View engine messages</button>`);
  if (p && p.console && r.status === 'ready') b.push(`<a class="btn" href="${esc(p.console)}" target="_blank" rel="noopener" title="The engine’s control page, in your browser">Engine console</a>`);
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
  const saved = S.presets.find((x) => x.id === r.presetId);
  const p = saved && r.activeCtx ? {...saved,ctx:r.activeCtx} : saved;
  const on = r.status !== 'stopped';
  const name = p ? p.name : (r.modelId || '—');
  const copy={
    stopped:'No model in memory',
    starting:'Loading weights into memory.',
    ready:p?.engine ? [p.engine,p.ctx ? ctxLabel(p.ctx)+' tokens of context' : '',r.loadSecs!=null?'Started in '+dur(r.loadSecs*1000):''].filter(Boolean).join('  ·  ') : 'Ready to receive requests.',
    external:'External engine managed by another app.',
    failed:'Failed to start. Check the engine messages.',
    stopping:'Stopping the engine and freeing memory.'
  };
  let h = `<div class="engine-title"><span class="power ${r.status}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2v10M6.5 5.5a8.5 8.5 0 1 0 11 0"/></svg></span>
    <div><h2 class="model-title">${on?esc(name==='—'?STATE[r.status].word:name):'Engine off'}</h2>
    <p class="engine-info">${esc(copy[r.status])}</p></div></div>`;
  const queued = S.swap?.queue?.[0];
  if (queued && !queued.loading && !S.swap.busy) {
    h += `<div class="warnline box">Waiting for the GPU or current job · ${esc(queued.modelId)} · ${int(S.swap.waiting)} queued</div>`;
  }
  if (r.status === 'starting') h += loadingBlock(r);
  if (r.gpuFallback && ['starting','ready','failed'].includes(r.status)) {
    h += `<div class="warnline box">${r.status === 'ready' ? 'GPU fallback active · ' + esc(r.gpuOrder) + ' · ' : ''}${esc(r.gpuFallback)}</div>`;
  }
  if (r.error) h += `<div class="badline box"><b>✕ What went wrong:</b> ${esc(r.error)}</div>`;
  if (on) {
    const facts = [];
    if (p) facts.push(['Engine', esc(p.engine), 'The program that runs the model']);
    if (r.modelId) facts.push(['Model name', `<span class="mono">${esc(r.modelId)}</span>`, 'The name apps use to request it']);
    if (r.port) facts.push(['Engine port', `<span class="mono">${r.port}</span>`, 'Internal use: apps do not connect here but to Plancia’s address']);
    if (p && p.ctx) facts.push(['Context', `${ctxLabel(p.ctx)} tokens`, `How much text the model can keep in mind at once: ${int(p.ctx)} tokens`]);
    if (r.loadSecs != null) facts.push(['Loaded in', dur(r.loadSecs * 1000), 'Time taken to load the model into memory']);
    if (r.startedAt && r.status === 'ready') facts.push(['Running for', durMin(Date.now() - r.startedAt), 'Time since it was started']);
    if (r.pid) facts.push(['Process', `<span class="mono">PID ${r.pid}</span>`, 'Process identifier in Task Manager']);
    if(facts.length||p?.summary)h += `<details class="engine-details" ${det('engine-info')}><summary>Engine details</summary><dl class="facts">${facts.map(([k, v, tip]) => `<div title="${esc(tip)}"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
    if (p && p.summary) h += `<p class="hint" style="margin:10px 0 0">${esc(p.summary)}</p>`;
    if(facts.length||p?.summary)h+='</details>';
  }
  h += stateButtons(r, p);
  // Cos'altro sta succedendo: il download in corso, in una riga.
  const dl = S.downloads.find((d) => d.status === 'running' || d.status === 'verifying');
  const nq = S.downloads.filter((d) => d.status === 'queued').length;
  if (dl) {
    const sp = avgDl() || dl.speed, left = Math.max(0, dl.size - dl.bytes);
    h += `<div class="also"><span aria-hidden="true">↓</span><div><b>Downloading:</b> ${esc(dl.name)} · ${num((dl.bytes / dl.size) * 100, 1)}% (${gb(dl.bytes)} of ${gb(dl.size)})${dl.status === 'verifying' ? ' · integrity check' : ` · ${num(dl.speed / 1e6, 1)} MB/s${sp > 0 ? ' · about ' + durMin((left / sp) * 1000) + ' left' : ''}`}${nq ? ` · ${nq} queued` : ''}</div><button class="btn sm ghost" data-action="goto" data-tab="download">Details</button></div>`;
  }
  draw('#hero', h);

  // Come collegarsi.
  const live = ['ready', 'external'].includes(r.status);
  const ts = S.proxy.tailscale;
  const model = r.modelId || 'model-name';
  const curl = `curl ${S.proxy.url}/chat/completions -H "Content-Type: application/json" -d "{\\"model\\":\\"${model}\\",\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Hello\\"}]}"`;
  let c = `<h2>API connection</h2>
    <p class="hint">Any app compatible with the OpenAI API <b>always uses this address</b>: Plancia forwards the request to whichever model is running. Change models and the address stays the same.</p>
    <div class="steps">
      <div><span class="stepn">1</span><div><b>Address</b> <small>(base URL / endpoint)</small>
        <div class="endpoint"><span class="mono">${esc(S.proxy.url)}</span><button class="btn sm" data-action="copy" data-text="${esc(S.proxy.url)}">Copy</button></div></div></div>
      <div><span class="stepn">2</span><div><b>API key</b>: any text, for example <code>local</code>. <small>It is not checked.</small></div></div>
      <div><span class="stepn">3</span><div><b>Model name</b>: ${r.modelId ? `<code>${esc(r.modelId)}</code> <button class="btn sm ghost" data-action="copy" data-text="${esc(r.modelId)}">Copy</button>` : 'the name of the model you start'}
        <small>${S.settings.rewriteModel ? 'If the app requests a different one, Plancia substitutes the running model.' : 'It must match: automatic substitution is off (Settings).'}</small></div></div>
    </div>
    <div class="${live ? 'okline' : 'warnline'} box">${live ? `✓ This address is currently served by <b>${esc(p ? p.name : r.modelId || 'the running model')}</b>.` : r.status === 'starting' ? '◔ The model is loading: the address will respond as soon as it is ready.' : '○ No model is responding right now: apps that connect get a 503 error.'}</div>
    <p class="hint" style="margin:8px 0 0">Easier: in the <b>Models</b> tab, “Open” starts opencode, pi, Codex, Claude Code or DeepSeek Harness already configured.</p>
    <details ${det('curl')}><summary>Try it from a terminal</summary>
      <p class="hint" style="margin:8px 0 6px">Paste this command into Command Prompt: if everything works, the model replies with a greeting.</p>
      <pre class="cmd">${esc(curl)}</pre><button class="btn sm" data-action="copy" data-text="${esc(curl)}">Copy command</button></details>
    <label class="tsrow"><span><b>Use it from another PC too (Tailscale)</b><small>${ts.enabled ? (ts.url ? '✓ On: reachable from your other PCs connected to Tailscale, never from the local network.' : '⚠ ' + esc(ts.error || 'connecting…')) : 'Off: the address works only from this PC.'}</small></span><input type="checkbox" class="switch" data-setting="tailscale" aria-label="Expose the address on Tailscale" ${S.settings.tailscale ? 'checked' : ''}></label>`;
  if (ts.enabled && ts.url) c += `<div class="endpoint" style="margin-top:6px"><span class="mono" title="Address to use on your other PCs">${esc(ts.url)}</span><button class="btn sm" data-action="copy" data-text="${esc(ts.url)}">Copy</button></div>`;
  draw('#connect', c);
}

// Riquadro di stato compatto nella scheda Modelli.
function drawStatus() {
  const r = S.runner;
  const p = S.presets.find((x) => x.id === r.presetId);
  let h = `<h2>Now</h2><div class="row wrap">${pill(r.status)}</div>`;
  if (r.status !== 'stopped') h += `<div class="status-name" style="margin-top:8px">${esc(p ? p.name : (r.modelId || '—'))}</div>
    <div class="status-sub">${[p && esc(p.engine), r.port && 'port ' + r.port, r.loadSecs != null && 'loaded in ' + dur(r.loadSecs * 1000)].filter(Boolean).join(' · ')}</div>`;
  else h += `<p class="hint" style="margin:8px 0 0">Choose a model on the left and select “Start”.</p>`;
  if (r.status === 'starting') h += loadingBlock(r);
  if (r.status === 'external') h += `<p class="hint" style="margin:10px 0 0">Started by another app: Plancia uses it but does not stop it.</p>`;
  if (r.error) h += `<div class="badline" style="margin-top:10px">✕ ${esc(r.error)}</div>`;
  h += `<div class="endpoint" title="The single address apps connect to"><span class="mono">${esc(S.proxy.url)}</span><button class="btn sm ghost" data-action="copy" data-text="${esc(S.proxy.url)}">Copy</button></div>`;
  const b = [];
  if (['starting', 'ready'].includes(r.status)) b.push(stopBtn('Stop model'));
  if (r.status === 'failed') b.push(`<button class="btn" data-action="goto" data-tab="attivita">View engine messages</button>`);
  if (p && p.console && r.status === 'ready') b.push(`<a class="btn" href="${esc(p.console)}" target="_blank" rel="noopener">Engine console</a>`);
  if (b.length) h += `<div class="row wrap" style="margin-top:12px">${b.join('')}</div>`;
  draw('#status', h);
}

// Cosa dice il preset su schede video e opzioni, letto dagli argomenti del comando.
function presetHardware(p) {
  const a = (p.args || []).map(String);
  const val = (...flags) => { for (const fl of flags) { const i = a.indexOf(fl); if (i >= 0 && i + 1 < a.length) return a[i + 1]; } return null; };
  const gname = (i) => { const g = S.sys.gpus.find((x) => x.index === +i); return g ? `card ${i} (${g.name}, ${Math.round(g.totalMiB / 1024)} GB)` : `card ${i}`; };
  const rows = [];
  const main = val('--gpu', '--devices', '--device');
  if (main != null) {
    const list = main.split(',');
    let how = '';
    if (val('--gpu-mode') === 'peer') how = ' — the first is the main card, the second holds part of the model (“peer” mode)';
    const split = val('--layer-split');
    if (split) how = ` — the first ${split} layers on the first card, the rest on the second`;
    rows.push(['Graphics cards', list.map(gname).join(' + ') + how]);
  } else {
    rows.push(['Graphics cards', a.includes('--fit') ? 'Not fixed in the preset: llama.cpp fills the available cards on its own (--fit option).' : 'Not specified in the preset: the engine chooses them at startup.']);
  }
  const dr = val('--drafter-device'), vi = val('--vision-device');
  if (dr != null) rows.push(['Draft model', gname(dr) + ' — a small model that predicts words ahead and speeds up writing']);
  if (vi != null) rows.push(['Image input', gname(vi)]);
  rows.push(['RAM', 'Not stated in the preset.' + (p.plan ? ' “Memory plan” calculates it without loading anything.' : ' It depends on the engine: check the RAM chart after startup.')]);
  const kv = val('--kv', '--kv-dtype');
  if (kv) rows.push(['Conversation memory', `${kv} format (KV cache: the more compact it is, the more context fits on the card)`]);
  const conf = val('--config');
  if (conf) rows.push(['Engine configuration file', `<span class="mono">${esc(conf)}</span>`]);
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
      if (d) extra = d.status === 'running' ? ` — downloading: ${num((d.bytes / d.size) * 100, 1)}%` : d.status === 'queued' ? ' — queued for download' : d.status === 'verifying' ? ' — downloaded, integrity check in progress' : ` — available from the Downloads tab (${num((d.bytes / d.size) * 100, 1)}% done)`;
      else if (f.role === 'motore') extra = ' — the engine program is not installed or has not been built yet';
    }
    const size = f.exists ? (f.dir ? 'folder' : f.size != null ? gb(f.size) : '') : '';
    return `<li class="${f.exists ? 'has' : 'miss'}"><span class="fic" aria-hidden="true">${f.exists ? '✓' : '✕'}</span><div><b>${f.exists ? 'Present' : 'Missing'}</b> · ${f.role === 'motore' ? 'engine program' : 'model file'}${size ? ' · ' + size : ''}${esc(extra)}<div class="mono path">${esc(f.path)}</div></div></li>`;
  }).join('');
}

// ------------------------------------------------------ scelta del modello
// Lo stesso modello può avere più configurazioni (motore, contesto, pesi): si sceglie
// prima il modello, poi come farlo girare. Le usa anche il selettore della Chat.
const modelTitle = (p) => String(p.modelLabel || p.name || p.modelId || 'Model').replace(/\s*\((?:locale|local)\)\s*$/i, '');
function configTitle(p) {
  const model = modelTitle(p), name = String(p.name || p.id);
  if (!name.toLowerCase().startsWith(model.toLowerCase())) return name;
  const rest = name.slice(model.length);
  if (/^[\p{L}\p{N}]/u.test(rest)) return name;
  return rest.replace(/^[\s·:–—-]+/, '') || 'Base configuration';
}
// I gruppi interni restano salvati in italiano: si traducono solo a schermo.
const groupLabel = (g) => ({ Altro: 'Other', Aggiunti: 'Added' }[g] || g);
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
  if (switching === p.id) return { k: 'active', cls: 'starting', word: 'Waiting to start', why: '' };
  if (isActive(p)) return { k: 'active', cls: r.status, word: STATE[r.status].word + (r.status === 'starting' && r.progress != null ? ` ${Math.round(r.progress * 100)}%` : ''), why: '' };
  if (p.disabled) return { k: 'off', cls: 'off', word: 'Unavailable', why: p.disabled };
  if (missing.length) {
    const d = presetDownload(p);
    return { k: 'off', cls: 'off', word: d ? (d.status === 'queued' ? 'Download queued' : 'Downloading') : missing.length === 1 ? '1 file missing' : `${missing.length} files missing`, why: 'Still needed: ' + missing.map(baseName).join(', ') };
  }
  if (r.status === 'failed' && r.presetId === p.id) return { k: 'ready', cls: 'failed', word: 'Failed to start', why: r.error || 'Check the engine messages in Activity.' };
  return { k: 'ready', cls: 'can', word: 'Ready to start', why: '' };
}
// L'unica azione sensata adesso: action vuota = niente da fare, e why dice perché.
function presetAction(p) {
  const r = S.runner, state = presetState(p);
  if (switching) return { action: '', label: switching === p.id ? 'Waiting' : 'Start', why: 'Switching models' };
  if (state.k === 'active') {
    if (r.status === 'external') return { action: '', label: 'In use', why: 'Started by another app: Plancia does not stop it' };
    if (r.status === 'stopping') return { action: '', label: 'Stopping', why: 'The engine is shutting down' };
    return S.benchBusy ? { action: '', label: 'Stop', why: BENCH_WHY } : { action: 'stop', label: 'Stop', why: 'Shuts down the engine and frees memory' };
  }
  if (state.k === 'off') return { action: '', label: 'Start', why: state.why };
  if (S.benchBusy) return { action: '', label: 'Start', why: BENCH_WHY };
  if (r.status === 'external') return { action: '', label: 'Start', why: 'First close the model running outside Plancia' };
  if (r.status === 'stopping') return { action: '', label: 'Start', why: 'Wait for the previous model to shut down' };
  if (['starting', 'ready'].includes(r.status)) return { action: 'model-switch', label: 'Switch to this', why: 'Stops the current model and starts this configuration' };
  return { action: 'start', label: 'Start', why: 'Loads the model into memory' };
}

let switching = null;         // configurazione che partirà appena si chiude quella attuale
async function switchModel(id) {
  const p = S.presets.find((x) => x.id === id), from = S.presets.find((x) => x.id === S.runner.presetId);
  if (!p || switching) return;
  const n = S.proxy.totals.active;
  if (!confirm(`Switch to “${p.name}”?\n\n“${from ? from.name : S.runner.modelId || 'The current model'}” will be stopped, then loading will begin.${n ? `\n${n === 1 ? 'There is 1 active request: it will be interrupted.' : `There are ${n} active requests: they will be interrupted.`}` : ''}`)) return;
  switching = id; render(); updateModules();
  try {
    await api('/api/stop', {});
    const end = Date.now() + 30000;
    while (!['stopped', 'failed'].includes(S.runner.status)) {
      if (Date.now() > end) throw new Error('The previous model did not shut down in time. Try again shortly.');
      await new Promise((ok) => setTimeout(ok, 200));
    }
    await api('/api/start', { id });
  } finally { switching = null; render(); updateModules(); }
}
window.PlanciaModels = { families: modelFamilies, title: modelTitle, config: configTitle, state: presetState, action: presetAction };

const MF = { q: '', group: '', state: '', engine: '', caps: [] };   // filtri della pagina Modelli
const CAPS = [['vision', 'Reads images', 'The model also accepts images'], ['responses', 'Codex', 'Exposes /v1/responses: required by Codex'], ['anthropic', 'Claude Code', 'Exposes /v1/messages (Anthropic API): required by Claude Code']];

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
      <div class="ms-find"><input type="search" id="ms-q" placeholder="Search by model, engine or feature" aria-label="Search models" spellcheck="false">
        <select id="ms-engine" aria-label="Filter by engine"></select></div>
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
  const own = p.user ? '<span class="ms-tag mine" title="Created by you: can be edited and deleted">yours</span>'
    : p.modified ? '<span class="ms-tag mine" title="Different from the original values: “Edit” → “Restore original” puts it back as it was">modified</span>' : '';
  const tags = CAPS.filter(([k]) => caps[k]).map(([, label, tip]) => `<span class="ms-tag" title="${esc(tip)}">${label}</span>`).join('');
  const cmd = commandLine(p);
  return `<li class="ms-row ${st.k}">
    <div class="ms-name"><h4>${esc(configTitle(p))}${S.settings?.autoPresets?.[p.modelId] ? (S.settings.autoPresets[p.modelId] === p.id ? ' · Automatic' : ' · Manual only') : ''}</h4>${own}</div>
    <div class="ms-cell" title="The program that runs the model"><span class="ms-lab">Engine</span>${esc(p.engine)}</div>
    <div class="ms-cell" title="How much text the model keeps in mind at once: ${int(p.ctx || 0)} tokens"><span class="ms-lab">Context</span>${ctxLabel(p.ctx || 0)}</div>
    <div class="ms-state ${st.cls}"><i aria-hidden="true"></i>${esc(st.word)}</div>
    <div class="ms-go"><button class="btn ${act.action === 'stop' ? 'danger' : ''}" data-action="${act.action || 'none'}" data-id="${id}" aria-label="${esc(`${act.label}: ${p.name}`)}" title="${esc(act.why)}" ${act.action ? '' : 'disabled'}>${act.label}</button></div>
    <div class="ms-about"><p>${esc(p.summary || '')}</p><div>${tags}</div>${st.why ? `<p class="${st.cls === 'failed' ? 'badline' : 'warnline'}">${esc(st.why)}</p>` : ''}</div>
    <div class="ms-more">${p.plan ? `<button class="btn ghost sm" data-action="plan" data-id="${id}" title="Calculates what fits on the graphics cards and what goes in RAM, without loading the model">Memory plan</button>` : ''}
      <button class="btn ghost sm" data-action="edit" data-id="${id}" ${S.benchBusy ? `disabled title="${BENCH_WHY}"` : 'title="Change context, KV cache, port and other parameters"'}>Edit</button></div>
    <details class="pdet" ${det('p:' + p.id)}><summary>Details</summary>
      <h5>Required files</h5><ul class="files">${presetFiles(p)}</ul>
      <h5>Memory and cards</h5><dl class="kv plain">${presetHardware(p).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <h5>Parameters</h5><dl class="kv plain">
        <dt>Context</dt><dd>${int(p.ctx || 0)} tokens <small>(how much text it keeps in mind at once)</small></dd>
        ${p.maxTokens ? `<dt>Maximum response</dt><dd>${int(p.maxTokens)} tokens</dd>` : ''}
        <dt>Engine port</dt><dd>${p.port} <small>(internal: apps use Plancia’s address)</small></dd>
        <dt>Model name</dt><dd><span class="mono">${esc(p.modelId)}</span></dd>
        <dt>Maximum wait</dt><dd>${durMin((p.loadTimeoutSec || 1800) * 1000)} <small>(after this, loading is canceled)</small></dd>
        ${p.efforts ? `<dt>Reasoning levels</dt><dd>${esc(p.efforts.join(', '))}</dd>` : ''}</dl>
      <details ${det('c:' + p.id)}><summary>Exact command line</summary><pre class="cmd">${esc(cmd)}</pre><button class="btn sm" data-action="copy" data-id="${id}" data-text="${esc(cmd)}">Copy</button></details>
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
    draw('#ms-list', '<div class="empty"><p>There are no configurations to start yet.</p><button class="btn" data-action="open" data-what="presets">Open presets.json</button></div>');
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

  draw('#ms-engine', `<option value="">All engines</option>${engines.map((e) => `<option value="${esc(e)}">${esc(e)}</option>`).join('')}`);
  $('#ms-engine').value = MF.engine;
  const off = (p) => presetState(p).k === 'off';
  drawKeep('#ms-filters', `<div class="ms-set" role="group" aria-label="Family">${pick('group', '', 'All families', count('group', () => true))}${groups.map((g) => pick('group', g, groupLabel(g), count('group', (p) => (p.group || 'Altro') === g))).join('')}</div>
    <div class="ms-set" role="group" aria-label="Status">${pick('state', '', 'Any status', count('state', () => true))}${pick('state', 'on', 'Ready to use', count('state', (p) => !off(p)))}${pick('state', 'off', 'Cannot start', count('state', off))}</div>
    <div class="ms-set" role="group" aria-label="Compatibility">${CAPS.map(([k, label, tip]) => `<button type="button" data-ms="cap" data-v="${k}" aria-pressed="${MF.caps.includes(k)}" title="${esc(tip)}">${label}</button>`).join('')}</div>`);

  const r = S.runner, cur = S.presets.find((p) => p.id === r.presetId), curName = cur ? cur.name : r.modelId || 'a model';
  let note = '';
  if (S.benchBusy) note = 'Benchmark running: starting and editing will be available again when it finishes.';
  else if (switching) note = 'Switching models.';
  else if (r.status === 'external') note = `<b>${esc(curName)}</b> is running outside Plancia. To start another configuration, close it from the app that opened it.`;
  else if (['starting', 'ready'].includes(r.status)) note = `<b>${esc(curName)}</b> is in memory. “Switch to this” stops it and starts the configuration you choose.`;
  draw('#ms-note', note);

  const list = modelFamilies().map((f) => ({ ...f, total: f.items.length, items: f.items.filter((p) => hit(p)) })).filter((f) => f.items.length);
  const shown = list.reduce((a, f) => a + f.items.length, 0);
  const filtered = !!(words.length || MF.group || MF.state || MF.engine || MF.caps.length);
  const reset = '<button type="button" class="btn ghost sm" data-ms="reset" data-v="">Clear filters</button>';
  drawKeep('#ms-list', shown ? `<div class="ms-count"><span>${shown === 1 ? '1 configuration' : shown + ' configurations'} · ${list.length === 1 ? '1 model' : list.length + ' models'}</span>${filtered ? reset : ''}</div>
    ${list.map((f) => `<section class="ms-model${f.items.some((p) => presetState(p).k === 'active') ? ' on' : ''}">
      <header><h3>${esc(f.name)}</h3><span>${f.name.toLowerCase().startsWith(f.group.toLowerCase()) ? '' : esc(groupLabel(f.group)) + ' · '}${f.items.length < f.total ? `${f.items.length} of ${f.total}` : f.total} ${f.total === 1 ? 'configuration' : 'configurations'}</span></header>
      <ul>${f.items.map(presetRow).join('')}</ul></section>`).join('')}` : `<div class="empty"><p>No configurations match the filters.</p>${reset}</div>`);
}

function drawHarnesses() {
  const live = ['ready', 'external'].includes(S.runner.status);
  const setup = ['opencode', 'pi', 'deepseek'];     // installazione e modello predefinito si gestiscono in Impostazioni
  const h = S.harnesses.map((x) => {
    const why = x.blocked || (S.benchBusy ? 'wait for the benchmark to finish' : !live ? 'start a model first' : '');
    const sub = x.blocked ? x.blocked : (!x.config ? 'no configuration to write' : x.wired ? 'already configured' : 'configures itself on first launch');
    return `<div class="harness"><div class="who"><b>${esc(x.name)}</b><small>${x.kind === 'app' ? 'application' : 'opens in a terminal window'} · ${esc(sub)}${!x.blocked && why ? ' · ' + why : ''}</small></div>
      ${x.installed === false && setup.includes(x.id) ? `<button class="btn" data-action="goto" data-tab="impostazioni" data-id="${esc(x.id)}" aria-label="Install ${esc(x.name)} from Settings">Install…</button>`
    : `<button class="btn" data-action="launch" data-id="${esc(x.id)}" aria-label="Open ${esc(x.name)}" ${why ? `disabled title="${esc(why)}"` : ''}>Open</button>`}</div>`;
  }).join('');
  drawKeep('#harnesses', (h || '<div class="empty">No compatible apps found on this PC.</div>')
    + '<div class="ms-setup"><p>Installation and the default model for opencode, pi and DeepSeek Harness are managed in Settings.</p><button class="btn sm" data-action="goto" data-tab="impostazioni" data-id="setup">Open Settings</button></div>');
  draw('#cwd-list', S.settings.workdirs.map((w) => `<option value="${esc(w)}">`).join(''));
}

const DL_STATE = {
  idle: ['○', 'Not downloaded'], paused: ['❚❚', 'Paused'], queued: ['…', 'Queued'], running: ['↓', 'Downloading'],
  verifying: ['◔', 'Integrity check (SHA-256)'], done: ['✓', 'Downloaded'], error: ['✕', 'Error'],
};

function drawDownloads() {
  const D = S.downloads;
  const running = D.filter((d) => d.status === 'running' || d.status === 'verifying');
  const queued = D.filter((d) => d.status === 'queued');
  const badge = $('#dl-badge');
  badge.hidden = !(running.length + queued.length); badge.textContent = running.length + queued.length;
  badge.title = `${running.length} active, ${queued.length} queued`;
  draw('#dl-summary', `<div class="tiles">
    <div><b>${running.length}</b><span>active</span></div><div><b>${queued.length}</b><span>queued</span></div>
    <div><b>${D.filter((d) => d.status === 'done').length}</b><span>downloaded</span></div><div><b>${D.filter((d) => d.status === 'error').length}</b><span>failed</span></div>
    <div><b>${+S.settings.downloadRateMB ? S.settings.downloadRateMB + ' MB/s' : 'none'}</b><span>speed limit</span></div></div>`);
  const avg = avgDl();
  // Posizione in coda: dal server se la dichiara, altrimenti l'ordine in elenco.
  const h = D.map((d) => {
    const pct = d.size ? Math.min(100, (d.bytes / d.size) * 100) : 0;
    const left = Math.max(0, d.size - d.bytes);
    const [ic, word] = DL_STATE[d.status] || ['', d.status];
    let btn = '';
    if (d.status === 'running') btn = `<button class="btn" data-action="dl-pause" data-id="${esc(d.id)}" title="Pauses the download: it can be resumed from the same point">❚❚ Pause</button>`;
    else if (d.status === 'queued') btn = `<button class="btn" data-action="dl-pause" data-id="${esc(d.id)}">Remove from queue</button>`;
    else if (d.status === 'idle') btn = `<button class="btn primary" data-action="dl-start" data-id="${esc(d.id)}">↓ Download</button>`;
    else if (d.status === 'paused' || d.status === 'error') btn = `<button class="btn primary" data-action="dl-start" data-id="${esc(d.id)}">↓ Resume</button>`;
    const drive = (d.dest || '')[0] ? d.dest[0].toUpperCase() : '';
    const disk = S.sys.disks.find((x) => x.drive.toUpperCase() === drive);
    const rows = [];
    rows.push(['Downloaded', `<b>${gb(d.bytes)}</b> of ${gb(d.size)} · ${gb(left)} left`]);
    if (d.status === 'running') {
      const sp = avg || d.speed;
      rows.push(['Speed', `<b>${num(d.speed / 1e6, 1)} MB/s</b> now${avg ? ` · last-minute average ${num(avg / 1e6, 1)} MB/s` : ''}${+S.settings.downloadRateMB ? ` · limit ${S.settings.downloadRateMB} MB/s` : ''}`]);
      rows.push(['Time left', sp > 0 ? `<b>about ${durMin((left / sp) * 1000)}</b> · expected to finish ${sameDay(Date.now(), Date.now() + (left / sp) * 1000) ? 'at' : 'tomorrow or later, at'} ${hhmm(Date.now() + (left / sp) * 1000)} <small>(estimate based on the last minute’s average speed)</small>` : 'waiting for the first data…']);
    } else if (d.status === 'queued') {
      rows.push(['Queue', `<b>position ${d.queuePos ?? '—'}${d.queueLen ? ' of ' + d.queueLen : ''}</b> · starts automatically when the current download finishes`]);
    } else if (d.status === 'paused') {
      rows.push(['Resume', 'picks up where it left off, without downloading again']);
    }
    if (d.status !== 'done') {
      let space = disk ? `drive ${drive}: <b>${int(disk.freeGB)} GB</b> free of ${int(disk.totalGB)} GB` : `drive ${drive}: free space unavailable`;
      if (disk) {
        const after = disk.freeGB - left / 2 ** 30;
        space += after < 20 ? ` · <span class="warnline">⚠ not enough: ${int(after)} GB would remain after the download (at least 20 GB must stay free)</span>` : ` · about ${int(after)} GB will remain after the download`;
      }
      rows.push(['Space', space]);
    }
    rows.push([d.status === 'done' ? 'Location' : 'Destination', `<span class="mono path">${esc(d.path || (d.dest + '\\' + d.file))}</span>${d.status !== 'done' && d.bytes > 0 ? ' <small>(until it is complete and verified, the file is named <span class="mono">….part</span>)</small>' : ''}`]);
    rows.push(['Source', `<span class="mono">huggingface.co/${esc(d.repo)}</span>${d.sha256 === false ? ' · no integrity check' : ' · verified with SHA-256 after downloading'}`]);
    return `<div class="dl ${d.status}"><div class="row between top-al"><div><h3>${esc(d.name)}</h3><span class="pill dl-${d.status}"><span class="ic" aria-hidden="true">${ic}</span>${esc(word)}</span></div>${btn}</div>
      <div class="barrow"><div class="bar big ${d.status === 'done' ? 'okbar' : ''}" role="progressbar" aria-label="Download progress for ${esc(d.name)}" aria-valuenow="${pct.toFixed(1)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct.toFixed(2)}%"></i></div><b class="pct">${num(pct, 1)}%</b></div>
      <dl class="kv plain">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      ${d.error ? `<div class="badline box"><b>✕ Error:</b> ${esc(d.error)}</div>` : ''}${d.note ? `<div class="note">ℹ ${esc(d.note)}</div>` : ''}</div>`;
  }).join('');
  draw('#downloads', h || '<div class="empty">The list is empty: add a model from Hugging Face below.</div>');
  draw('#disks', S.sys.disks.map((d) => {
    const usedPct = d.totalGB ? ((d.totalGB - d.freeGB) / d.totalGB) * 100 : 0;
    const pending = D.filter((x) => x.dest && x.dest[0].toUpperCase() === d.drive.toUpperCase() && ['running', 'queued', 'paused'].includes(x.status)).reduce((a, x) => a + Math.max(0, x.size - x.bytes), 0) / 2 ** 30;
    return `<div class="disk"><div class="row between"><b>Drive ${esc(d.drive)}:</b><span><b>${int(d.freeGB)} GB</b> free of ${int(d.totalGB)} GB · ${Math.round(usedPct)}% used</span></div>
      <div class="bar big ${usedPct > 95 ? 'full' : usedPct > 85 ? 'hot' : ''}" role="progressbar" aria-label="Space used on drive ${esc(d.drive)}" aria-valuenow="${Math.round(usedPct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${usedPct.toFixed(1)}%"></i></div>
      ${pending > 0 ? `<small>Active, paused and queued downloads on this drive will take up about ${int(pending)} GB more.</small>` : ''}</div>`;
  }).join('') || '<div class="empty">No drives to show.</div>');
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
  if (!q.done) return ['◔', 'in progress', 'run'];
  const s = q.status;
  if (q.aborted) return ['✕', 'interrupted by the app before it finished', 'warn'];
  if (s >= 200 && s < 300) return ['✓', `succeeded (${s})`, 'ok'];
  if (s === 499) return ['✕', 'interrupted by the app (499)', 'warn'];
  if (s === 502) return ['✕', 'the engine did not respond (502)', 'bad'];
  if (s === 400) return ['✕', 'invalid request (400)', 'bad'];
  return ['✕', `error (${s ?? '?'})`, 'bad'];
}

function drawRequests() {
  const t = S.proxy.totals;
  draw('#req-totals', `${int(t.count)} requests · ${t.active} active · ${int(t.promptTokens ?? 0)} tokens read · ${int(t.outputTokens)} tokens written`);
  const rows = S.proxy.requests.map((q) => {
    const [ic, word, cls] = reqStatus(q);
    const wait = q.firstTokMs ?? q.ttfbMs;
    return `<tr><td>${clock(q.t)}</td><td>${esc(q.client)}</td><td class="mono">${esc(q.model ?? '—')}</td><td class="mono" title="${esc(q.method)} ${esc(q.path)}">${esc(q.path)}</td>
    <td class="st ${cls}"><span aria-hidden="true">${ic}</span> ${esc(word)}</td><td class="num">${dur(wait)}</td><td class="num">${q.done ? dur(q.ms) : dur(Date.now() - q.t) + '…'}</td>
    <td class="num">${q.promptTokens != null ? int(q.promptTokens) : '—'}</td><td class="num">${q.outputTokens != null ? int(q.outputTokens) : (q.liveTokens ? '≈ ' + int(q.liveTokens) : '—')}</td>
    <td class="num">${q.prefillTokS != null ? (q.prefillSource === 'proxy' ? '≈ ' : '') + int(q.prefillTokS) + ' tok/s' : '—'}</td><td class="num">${q.tokS != null ? (q.tokSSource === 'proxy' ? '≈ ' : '') + num(q.tokS, 1) + ' tok/s' : '—'}</td></tr>`;
  }).join('');
  draw('#requests', rows ? `<table><thead><tr><th>Time</th><th>App</th><th>Model</th><th>Request</th><th>Result</th><th class="num">Wait</th><th class="num">Duration</th><th class="num">Tokens read</th><th class="num">Tokens written</th><th class="num">Read speed</th><th class="num">Write speed</th></tr></thead><tbody>${rows}</tbody></table>`
    : `<div class="empty">No requests have passed through ${esc(S.proxy.url)} yet. They will appear here as soon as a connected app sends one to the model.</div>`);
  if ($('#view-attivita').classList.contains('on')) {
    const done = S.proxy.requests.filter((q) => q.done && q.ms != null);
    if (done.length) {
      draw('#req-chart', '<div class="readout" id="ro-lat"></div><div id="ch-lat"></div>');
      const fS = (v) => num(v, 1) + ' s';
      draw('#ro-lat', `<span class="cap">Duration of each completed request</span><span class="tag">one dot per request, at the time it finished · a dot with a cross is a failed or interrupted request</span>`);
      paint('lat', { dots: true, h: 120, floor: 2, pts: done.map((q) => [q.t + q.ms, q.ms / 1000, q.aborted || !(q.status >= 200 && q.status < 300), `${q.client} · ${reqStatus(q)[1]}`]), label: 'Request duration', fmt: fS, tick: (v) => num(v, v < 10 ? 1 : 0) + ' s', empty: 'No requests completed in this period' });
    } else { draw('#req-chart', ''); delete cache['#ro-lat']; delete cache['#ch-lat']; }
  }
}

// Eventi: dal server se li dichiara; altrimenti ricavati dalle righe "app" del log del motore.
const appLines = [];
function eventList() {
  if (S.events) return S.events;
  return appLines.slice(-80).reverse().map((l) => {
    const s = l.s.replace(/^──\s*/, '');
    const level = /pronto|\bready\b/i.test(s) ? 'ok' : /fallito|scaduto|attenzione|failed|timed out|expired|warning/i.test(s) ? 'bad' : /(?:codice|code) [^0]/i.test(s) ? 'warn' : 'info';
    return { n: l.n, t: l.t, kind: 'motore', level, text: s.charAt(0).toUpperCase() + s.slice(1) };
  });
}
const EV_ICON = { ok: '✓', bad: '✕', warn: '⚠', info: '•' };
const EV_KIND = { motore: 'Engine', download: 'Download', app: 'Plancia', richiesta: 'Request' };
const evRow = (e) => `<li class="ev ${e.level}"><span class="evt">${when(e.t)}</span><span class="evi" aria-hidden="true">${EV_ICON[e.level] || '•'}</span><span class="evk">${EV_KIND[e.kind] || esc(e.kind)}</span><span class="evx">${esc(e.text)}</span></li>`;

function reqAsEvent(q) {
  const [, word, cls] = reqStatus(q);
  const bits = [`${q.client}${q.model ? ' → ' + q.model : ''}`, word];
  if (q.done && q.ms != null) bits.push('took ' + dur(q.ms));
  if (q.promptTokens != null) bits.push(int(q.promptTokens) + ' tokens read');
  if (q.outputTokens != null) bits.push(int(q.outputTokens) + ' written');
  if (q.tokS != null) bits.push(num(q.tokS, 1) + ' tokens/s');
  return { t: q.t, kind: 'richiesta', level: cls === 'ok' ? 'ok' : cls === 'run' ? 'info' : cls, text: bits.join(' · ') };
}

function drawEvents() {
  const ev = eventList();
  draw('#events', ev.length ? `<ul>${ev.map(evRow).join('')}</ul>` : '<div class="empty">No events yet: starts, stops and downloads will appear here.</div>');
  const mixed = [...ev.slice(0, 8), ...S.proxy.requests.slice(0, 8).map(reqAsEvent)].sort((a, b) => b.t - a.t).slice(0, 8);
  draw('#recent', mixed.length ? `<ul class="events">${mixed.map(evRow).join('')}</ul>` : '<div class="empty">Nothing to show yet.</div>');
}

function drawSettings() {
  const s = S.settings;
  const chk = (k, title, sub) => `<label class="set"><div><b>${title}</b><small>${sub}</small></div><input type="checkbox" class="switch" data-setting="${k}" ${s[k] ? 'checked' : ''}></label>`;
  draw('#settings', `<h2>Settings</h2><p class="hint">App preferences. Each switch takes effect immediately and is saved.</p>
    ${chk('rewriteModel', 'Accept any model name', 'Plancia replaces the model name requested by an app with the running one, so an app configured for a different model still works.')}
    ${chk('keepOnExit', 'Keep the model running when you close Plancia', 'When off, closing Plancia stops the engine and frees video memory and RAM.')}
    ${chk('tailscale', 'Use the model from another PC too (Tailscale)', 'The address for apps also responds at <code>&lt;Tailscale IP&gt;:' + s.proxyPort + '</code>, for your other computers connected to Tailscale. Never on the local network. If Tailscale is not connected, Plancia retries automatically.')}
    ${chk('downloadLowPriority', 'Low-priority downloads', 'Downloads use little CPU and disk, so they do not slow down the rest of your PC.')}
    <div class="set"><div><b>Files and folders</b><small>Model configurations (presets) are stored in a JSON file you can edit by hand; Plancia reads it again each time a model starts.</small></div>
      <span class="row"><button class="btn" data-action="open" data-what="presets">presets.json</button><button class="btn" data-action="open" data-what="data">Data folder</button></span></div>
    <h2 style="margin-top:18px">Reference</h2>
    <dl class="kv" style="margin-top:8px"><dt>Address for apps</dt><dd>${esc(S.proxy.url)}</dd><dt>Plancia’s name in apps (provider)</dt><dd>${esc(S.provider)}</dd>
      <dt>API key variable</dt><dd>${esc(s.apiKeyEnv)}=local</dd><dt>This interface</dt><dd>http://127.0.0.1:${s.uiPort}/</dd>
      <dt>Download speed limit</dt><dd>${+s.downloadRateMB ? s.downloadRateMB + ' MB/s' : 'none'} (change it in the Downloads tab)</dd></dl>`);
}

// Un benchmark in corso blocca avvii, arresti, preset e chat: lo si dice in ogni scheda tranne la sua.
function drawConflict() {
  $('#bench-badge').hidden = !S.benchBusy;
  draw('#conflict', S.benchBusy && currentTab !== 'benchmark' ? `<div class="card row between wrap" style="max-width:1560px;margin:0 auto 14px">
    <div><b class="warnline">◔ Benchmark running</b><p class="hint" style="margin:2px 0 0">To keep the results accurate, chat, model starts and preset changes are paused until it finishes.</p></div>
    <span class="row"><button class="btn" data-action="goto" data-tab="benchmark">Go to benchmark</button><button class="btn danger" data-action="plancia-bench-stop">Stop</button></span></div>` : '');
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
  if (E && force !== true && peDirty() && !confirm('Close without saving changes to the preset?')) return;
  const id = E && E.id;
  E = null;
  $('#modal').hidden = true; $('#modal-body').innerHTML = '';
  const back = modalBack && modalBack.isConnected ? modalBack : id ? document.querySelector(`[data-action="edit"][data-id="${CSS.escape(id)}"]`) : null;
  modalBack = null;
  if (back) back.focus();
}

// ------------------------------------------------------- editor dei preset
// Etichette dei flag conosciuti: [etichetta, spiegazione, è un percorso].
// È solo un vocabolario: un flag diventa un campo soltanto se un preset dello stesso motore lo usa già.
const FLAG_LABELS = {
  '--mtp': ['MTP for Mistral Flash', 'Experimental. Use temperature 0 with no penalties. Requires about 3.1 GiB of additional pinned RAM. Reload the model after changing this setting.'],
  '--placement': ['Expert frequency', 'Optional file for choosing which experts to load first.', true],
  '--max-context': ['Engine context (tokens)', 'linked to the “Context” field above'],
  '--ctx': ['Engine context (tokens)', 'linked to the “Context” field above'],
  '-c': ['Engine context (tokens)', 'linked to the “Context” field above'],
  '--kv': ['KV cache format', 'conversation memory: the more compact it is, the more context fits on the card'],
  '--kv-dtype': ['KV cache format', 'conversation memory: the more compact it is, the more context fits on the card'],
  '--cache-ram': ['Prompt cache in RAM'],
  '--gpu': ['Graphics cards used', 'comma-separated indexes'],
  '--devices': ['Graphics cards used', 'comma-separated indexes'],
  '--device': ['Main graphics card'],
  '--gpu-mode': ['Multi-card mode'],
  '--layer-split': ['Layers on the first card', 'the rest go on the second'],
  '--drafter-device': ['Draft model card'],
  '--vision-device': ['Image processing card'],
  '--prefill-chunk': ['Prompt reading chunk (prefill)', 'tokens read per pass'],
  '--spec': ['Speculative decoding'],
  '--draft-tokens': ['Draft tokens per step'],
  '--ngram-draft-tokens': ['N-gram draft tokens'],
  '--loop-passes': ['Looped adapter passes'],
  '--default-max-tokens': ['Engine maximum response (tokens)', 'linked to the “Maximum response” field'],
  '--predict': ['Engine maximum response (tokens)', 'linked to the “Maximum response” field'],
  '--max-running': ['Concurrent generations', 'Basalt shares the KV pool between active requests. Reduce this number to save memory.'],
  '--max-pending': ['Waiting requests', 'Qwengine generates one response at a time. Additional requests wait in arrival order.'],
  '--max-concurrency': ['Parallel requests'],
  '--parallel': ['Parallel requests'],
  '--reasoning': ['Reasoning'],
  '--reasoning-effort': ['Reasoning level'],
  '--reasoning-format': ['Reasoning format'],
  '--vision': ['Image input'],
  '--flash-attn': ['Flash attention'],
  '--pending-timeout-ms': ['Maximum queue wait (ms)'],
  '--health-loading': ['/health response while loading (HTTP code)'],
  '--log-colours': ['Log colors'],
  '--model-id': ['Exposed model name', 'must stay the same as the preset’s model name'],
  '--alias': ['Exposed model name', 'must stay the same as the preset’s model name'],
  '--engine': ['Internal engine'],
  '--config': ['Engine configuration file', '', true],
  '--model': ['Model file', '', true],
  '-m': ['Model file', '', true],
  '--model-dir': ['Model folder', '', true],
  '--mmproj': ['Image projector', '', true],
  '--draft-model': ['Draft model', '', true],
  '--dflash-dir': ['Draft model folder', '', true],
  '--ngram-volume': ['N-gram volume', '', true],
  '--loop-adapter': ['Looped adapter', '', true],
  '--chat-template': ['Chat template', '', true],
  '--slot-save-path': ['Saved slots folder', '', true],
};
const FLAG_ORDER = Object.keys(FLAG_LABELS);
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
    if (i < 1) throw new Error(`Environment variables: the line “${line}” is not in the form NAME=value.`);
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
  const rank = (f) => { const i = FLAG_ORDER.indexOf(f.flag); return i < 0 ? 500 + f.at : (FLAG_LABELS[f.flag][2] ? 1000 : 0) + i; };
  const here = parseArgs(E.args).filter((f) => !(peEngine(f.flag) || {}).managed);
  const values = here.filter((f) => f.value != null).sort((a, b) => rank(a) - rank(b));
  const has = new Set(here.map((f) => f.flag));
  const switches = [...here.filter((f) => f.value == null).map((f) => ({ flag: f.flag, at: f.at, on: true })),
    ...E.info.flags.filter((f) => f.kind === 'switch' && !f.managed && !has.has(f.flag)).map((f) => ({ flag: f.flag, at: -1, on: false }))];
  const addable = E.info.flags.filter((f) => f.kind === 'value' && !f.managed && !has.has(f.flag));
  return { values, switches, addable, sig: here.map((f) => `${f.flag}${f.value != null ? '=' : ''}@${f.at}`).join(' ') + '|' + addable.length };
}

function peParamsHtml(P) {
  const lab = (flag) => { const it = FLAG_LABELS[flag]; return `${it ? esc(it[0]) + ' ' : ''}<code>${esc(flag)}</code>${it && it[1] ? ` <small>${esc(it[1])}</small>` : ''}`; };
  let h = '';
  if (P.values.length) {
    h += '<div class="pe-grid">' + P.values.map((f, n) => {
      const known = (peEngine(f.flag) || { values: [] }).values.filter((v) => v !== f.value);
      const wide = (FLAG_LABELS[f.flag] || [])[2] || f.value.length > 28;
      return `<div class="field${wide ? ' wide' : ''}"><label for="pe-f${n}">${lab(f.flag)}</label>
        <span class="row"><input id="pe-f${n}" data-pe="flag" data-flag="${esc(f.flag)}" data-at="${f.at}" value="${esc(f.value)}" spellcheck="false" autocomplete="off"${known.length ? ` list="pe-l${n}"` : ''}>
        <button type="button" class="btn ghost sm" data-action="pe-remove" data-at="${f.at}" title="Removes ${esc(f.flag)} from the arguments" aria-label="Remove ${esc(f.flag)}">Remove</button></span>
        ${known.length ? `<datalist id="pe-l${n}">${known.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}</div>`;
    }).join('') + '</div>';
  }
  if (P.switches.length) {
    h += '<div class="pe-switches" role="group" aria-label="On/off options">' + P.switches.map((s) =>
      `<label class="inline"><input type="checkbox" data-pe="switch" data-flag="${esc(s.flag)}" data-at="${s.at}"${s.on ? ' checked' : ''}> ${lab(s.flag)}</label>`).join('') + '</div>';
  }
  if (!P.values.length && !P.switches.length) h += '<div class="hintline">This preset’s arguments contain no recognizable options.</div>';
  if (P.addable.length) {
    h += `<div class="row wrap pe-add"><label class="inline" for="pe-add">Add a parameter used by other ${esc(E.info.preset.engine)} presets</label>
      <select id="pe-add">${P.addable.map((f) => `<option value="${esc(f.flag)}">${esc(f.flag)}${FLAG_LABELS[f.flag] ? ' — ' + esc(FLAG_LABELS[f.flag][0]) : ''}</option>`).join('')}</select>
      <button type="button" class="btn sm" data-action="pe-add">Add</button></div>`;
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
  $('#pe-ctx-note').innerHTML = (n ? `${int(n)} tokens (${ctxLabel(n)}). ` : '') + (link
    ? `Linked to <code>${esc(link.flag)}</code> in the arguments: changing one changes the other.`
    : `This preset’s arguments have no context flag: the number is used by Plancia and connected clients${cfgFile ? `; the engine’s actual context is set in its configuration file (<span class="mono">${esc(baseName(cfgFile.value))}</span>)` : ''}.`);
  $('#pe-max-note').innerHTML = mlink ? `Linked to <code>${esc(mlink.flag)}</code> in the arguments.` : 'Used by Plancia and connected clients.';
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
  const num = (s, what, field, min, max) => { if (!isInt(s) || +s < min || +s > max) bad(`${what}: enter a whole number between ${int(min)} and ${int(max)}.`, field); return +s; };
  const p = E.info.preset, all = {};
  all.name = E.name.trim();
  if (!all.name) bad('Name: cannot be empty.', 'name');
  all.summary = E.summary.trim();
  all.ctx = num(E.ctx, 'Context', 'ctx', 1, 16777216);
  if (E.maxTokens.trim() || p.maxTokens != null) all.maxTokens = num(E.maxTokens, 'Maximum response', 'maxTokens', 1, 16777216);
  all.port = num(E.port, 'Port', 'port', 1024, 65535);
  if (E.info.reservedPorts.includes(all.port)) bad(`Port ${all.port}: reserved for Plancia (interface and proxy). Choose another one.`, 'port');
  if (E.timeout.trim() || p.loadTimeoutSec != null) all.loadTimeoutSec = num(E.timeout, 'Maximum loading time', 'timeout', 10, 86400);
  if (p.efforts) all.efforts = E.efforts.split(/[\s,;]+/).filter(Boolean);
  const empty = parseArgs(E.args).find((f) => f.value === '');
  if (empty) bad(`The ${empty.flag} parameter is empty: enter a value or remove it.`, 'args');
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
  const lock = info.running ? ' disabled title="This preset is in use: stop the model first"' : '';
  const base = (key, label, attrs, note = '') => `<label class="field"><span>${label}</span><input data-pe="${key}" value="${esc(E[key])}" autocomplete="off" spellcheck="false" ${attrs}>${note}</label>`;
  const number = 'type="number" min="1" step="1" inputmode="numeric"';
  modal(`Edit · ${p.name}`, `<div id="pe" class="pe">
    <p class="hint">Engine <b>${esc(p.engine)}</b> · identifier <code>${esc(p.id)}</code>${info.user ? ' · created by you' : info.modified ? ' · modified from the original' : ' · original values'}. Changes take effect the next time the model starts; before each save, Plancia backs up <code>presets.json</code>.</p>
    ${info.running ? '<div class="warnline box"><b>⚠ This preset is in use right now.</b> To change it, stop the model first; meanwhile, you can save your changes as a new preset.</div>' : ''}
    <div id="pe-msg" class="badline box" role="alert" hidden></div>
    <h4>Basics</h4>
    <div class="pe-grid pe-base">
      ${base('name', 'Name', 'maxlength="120"')}
      ${base('summary', 'Description', 'maxlength="600"')}
      <div class="field wide"><label for="pe-ctx">Context <small>(tokens: how much text the model keeps in mind at once)</small></label>
        <span class="row wrap"><input id="pe-ctx" data-pe="ctx" value="${esc(E.ctx)}" ${number} aria-describedby="pe-ctx-note">
          <span class="seg" role="group" aria-label="Context shortcuts">${CTX_SHORTCUTS.map(([l, v]) => `<button type="button" data-action="pe-ctx" data-v="${v}" title="${int(v)} tokens">${l}</button>`).join('')}</span></span>
        <small id="pe-ctx-note"></small></div>
      ${base('maxTokens', 'Maximum response <small>(tokens)</small>', number + ' aria-describedby="pe-max-note"', '<small id="pe-max-note"></small>')}
      ${base('port', 'Engine port <small>(internal; <code>{port}</code> in the arguments)</small>', 'type="number" min="1024" max="65535" step="1" inputmode="numeric"')}
      ${p.efforts ? base('efforts', 'Effort levels <small>(comma-separated)</small>', '') : ''}
      ${base('timeout', 'Maximum loading time <small>(seconds)</small>', 'type="number" min="10" step="1" inputmode="numeric"')}
    </div>
    <h4>Engine parameters</h4>
    <p class="hint">Read from the command arguments: the original flag is shown next to each field. Only options already used by a ${esc(p.engine)} preset appear here. Plancia manages the port and address (<code>--port</code>, <code>--host</code>).</p>
    <div id="pe-params"></div>
    <details ${det('pe-adv')}><summary>Advanced: raw arguments and environment variables</summary>
      <label class="field"><span>Command arguments <small>(one per line, in the order they are passed; <code>{port}</code> becomes the port)</small></span>
        <textarea id="pe-args" data-pe="args" spellcheck="false"></textarea></label>
      <label class="field"><span>Environment variables <small>(one per line, NAME=value)</small></span>
        <textarea id="pe-env" data-pe="env" class="short" spellcheck="false">${esc(E.env)}</textarea></label>
    </details>
    <h4>Resulting command line</h4>
    <pre class="cmd" id="pe-cmd" tabindex="0" aria-label="Command line preview"></pre>
    <div class="row between wrap pe-actions">
      <span class="row wrap">${info.user ? `<button type="button" class="btn danger" data-action="preset-delete"${lock}>Delete</button>`
        : `<button type="button" class="btn" data-action="preset-reset"${info.running ? lock : info.modified ? ' title="Resets this preset to its default values"' : ' disabled title="This preset already has its original values"'}>Restore original</button>`}</span>
      <span class="row wrap"><button type="button" class="btn ghost" data-action="pe-cancel">Cancel</button>
        <button type="button" class="btn" data-action="preset-save" data-mode="new" title="Creates a copy with these changes and leaves this preset untouched">Save as new preset</button>
        <button type="button" class="btn primary" data-action="preset-save"${lock}>Save</button></span>
    </div></div>`);
  peSync(null);
  $('#pe [data-pe="name"]').focus();
}

function showPlan(id, out) {
  let body;
  try {
    const j = JSON.parse(out.stdout.slice(out.stdout.indexOf('{')));
    const m = j.memory;
    if (!m) body = `<p>${esc(j.memory_reason || 'The engine has no dry-run plan for this combination.')}</p>`;
    else {
      const verdict = { fits: '✓ Everything fits on the cards', ram: '◔ Starts, with some experts in RAM', no: '✕ Does not start' }[m.verdict] || m.verdict;
      const cards = m.cards.map((c) => `<tr><td>${esc(c.role)}</td><td class="num">${gb(c.free)} / ${gb(c.total)}</td><td class="num">${gb(c.weights)}</td><td class="num">${gb(c.kv.full)}</td>
        <td class="num">${c.experts.count.toLocaleString('en-US')} → ${c.experts.full.toLocaleString('en-US')}</td><td class="num">${gb(c.used)}</td></tr>`).join('');
      const lc = Object.entries(m.largest_context || {}).map(([k, v]) => `${esc(k)}: starts with up to ${ctxLabel(v.starts)}`).join(' · ');
      body = `<p><b style="color:${m.verdict === 'no' ? 'var(--bad)' : m.verdict === 'fits' ? 'var(--ok)' : 'var(--warn)'}">${esc(verdict)}</b> · context ${ctxLabel(m.context)} · kv ${esc(m.kv)}${m.why ? ' · ' + esc(m.why) : ''}</p>
        <table><thead><tr><th>Card</th><th class="num">Free / total</th><th class="num">Weights</th><th class="num">Cache at full context</th><th class="num">Experts (startup → full)</th><th class="num">Used</th></tr></thead><tbody>${cards}</tbody></table>
        <p class="hint" style="margin-top:12px">Total experts ${m.experts.total.toLocaleString('en-US')} (${gb(m.experts.bytes)}) · in RAM at full context ${m.host.experts.toLocaleString('en-US')} · pinned RAM ${gb(m.host.total)} of ${gb(m.host.available)} available${lc ? '<br>Maximum context — ' + lc : ''}</p>`;
    }
  } catch { body = ''; }
  if (out.reclaim) body += `<p class="hint">Another server is using the cards right now: the plan assumes it will be stopped (memory counted as free: ${esc(out.reclaim)} MiB).</p>`;
  modal('Memory plan (calculated without loading the model)', `${body}<details style="margin-top:10px"><summary class="hint">Full engine output</summary><pre class="log" style="height:30vh">${esc(out.stdout + '\n' + out.stderr)}</pre></details>`);
}

// ------------------------------------------------------------------- azioni
const actions = {
  start(d, el) { el.disabled = true; return run(api('/api/start', { id: d.id })).finally(() => { el.disabled = false; }); },
  'model-switch': (d) => run(switchModel(d.id)),
  stop() {
    const n = S.proxy.totals.active;
    if (n && !confirm(`${n === 1 ? 'There is 1 active request' : `There are ${n} active requests`}: stopping the model will interrupt the response. Stop it anyway?`)) return;
    run(api('/api/stop', {}));
  },
  'plancia-reload': () => location.reload(),
  'plancia-bench-stop'(d, el) { el.disabled = true; run(api('/api/bench/stop', {})).finally(() => { el.disabled = false; }); },
  copy: (d) => navigator.clipboard.writeText(d.text).then(() => toast('Copied')),
  goto: (d) => showTab(d.tab),
  'goto-log': () => showTab('attivita'),
  range(d) { rangeMin = +d.min; try { localStorage.setItem('plancia.range', rangeMin); } catch { /* pazienza */ } render(); },
  edit: (d) => editPreset(d.id),
  'modal-close': () => closeModal(),
  open: (d) => run(api('/api/open', { what: d.what })),
  'dl-start': (d) => run(api('/api/download/start', { id: d.id })),
  'dl-pause': (d) => run(api('/api/download/pause', { id: d.id })),
  async plan(d, el) {
    el.disabled = true; el.textContent = 'Calculating…';
    try {
      // Se un altro server occupa le schede, la sua memoria tornerà libera: la si dichiara al piano.
      showPlan(d.id, await api('/api/plan', { id: d.id }));
    } catch (e) { modal('Memory plan', `<pre class="log" style="height:auto;max-height:50vh">${esc(e.message)}</pre>`); }
    cache['#ms-list'] = null;
    drawPresets();
  },
  async launch(d) {
    try {
      const r = await api('/api/launch', { id: d.id, cwd: $('#cwd').value.trim() || undefined, setDefault: true });
      const x = S.harnesses.find((h) => h.id === d.id);
      toast(`${x.name} opened${r.changed ? ' · configuration updated (backup saved)' : ''}${d.id === 'deepseek' && r.changed ? '\nIf DeepSeek Harness was already open, close it from the tray and reopen it.' : ''}`);
    } catch (e) { toast(e.message, true); }
  },
  async 'preset-save'(d, el) {
    let patch;
    try { patch = peCollect(); } catch (e) { return peError(e.message, e.field); }
    const asNew = d.mode === 'new';
    if (!asNew && !Object.keys(patch).length) { closeModal(true); return toast('No changes to save'); }
    el.disabled = true;
    try {
      if (asNew) {
        const r = await api('/api/preset/duplicate', { id: E.id, preset: patch });
        closeModal(true); toast(`Created new preset “${r.preset.name}”`);
      } else {
        await api('/api/preset', { id: E.id, preset: patch }, 'PUT');
        closeModal(true); toast('Preset saved: it takes effect the next time the model starts');
      }
    } catch (e) { el.disabled = false; if (E) peError(e.message, e.field); else toast(e.message, true); }
  },
  async 'preset-reset'() {
    if (!confirm(`Restore “${E.info.preset.name}” to its original values? Changes made to this preset will be lost (the backup copy remains).`)) return;
    try { await api('/api/preset/reset', { id: E.id }); closeModal(true); toast('Preset restored to its original values'); } catch (e) { peError(e.message, e.field); }
  },
  async 'preset-delete'() {
    if (!confirm(`Delete the preset “${E.info.preset.name}”? This cannot be undone from here (the backup copy remains).`)) return;
    try { await api('/api/preset/delete', { id: E.id }); closeModal(true); toast('Preset deleted'); } catch (e) { peError(e.message, e.field); }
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
    $('#hf-files').innerHTML = '<div class="empty">Searching…</div>';
    try {
      const r = await api('/api/hf/files', { repo });
      window.hfLast = r;
      $('#hf-files').innerHTML = r.files.length ? `<table style="margin-top:10px"><tbody>${r.files.map((f, i) => `<tr><td class="mono">${esc(f.file)}</td><td class="num">${gb(f.size)}</td>
        <td class="num"><button class="btn sm" data-action="hf-add" data-i="${i}">Add to list</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No large files in this repository.</div>';
    } catch (e) { $('#hf-files').innerHTML = `<div class="badline">✕ ${esc(e.message)}</div>`; }
  },
  async 'hf-add'(d) {
    const r = window.hfLast, f = r.files[+d.i];
    const dest = prompt('Destination folder', 'C:\\AI\\models\\' + r.repo.split('/')[1].toLowerCase());
    if (!dest) return;
    try { await api('/api/catalog/add', { repo: r.repo, revision: r.revision, file: f.file, size: f.size, sha256: f.sha256, dest }); toast('Added to the list'); } catch (e) { toast(e.message, true); }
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
      if (!window[name]) throw new Error(`${name} was not loaded`);
      window[name].mount(el);
      mounted.push({ tab, mod: window[name], failed: '' });
    } catch (e) {
      console.error(`[plancia] tab ${tab}:`, e);
      el.innerHTML = '<div class="card"><div class="empty"><p><b>This tab did not open.</b></p><p>The others are working normally. Try reloading; if that does not help, close and reopen Plancia.</p><button class="btn" data-action="plancia-reload">Reload</button></div></div>';
    }
  }
  if (S) updateModules();
}
function updateModules() {
  for (const m of mounted) {
    try { m.mod.update(S, m.tab === currentTab); m.failed = ''; } catch (e) {
      // Lo stato arriva ogni secondo: lo stesso errore si segnala una volta sola.
      if (m.failed !== e.message) console.error(`[plancia] updating tab ${m.tab}:`, e);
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
  el.textContent = `⚠ Connection to Plancia lost${lastState ? ' at ' + clock(lastState) : ''}: the data below is no longer updating. If it does not come back on its own, close and reopen Plancia.`;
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
