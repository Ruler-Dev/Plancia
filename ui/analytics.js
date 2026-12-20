'use strict';
// Scheda Agenti: prestazioni reali dei programmi collegati, calcolate da /api/metrics.
// Regola di fondo: misura, stima e dato assente restano sempre distinguibili.
//   42,1     misurato (dichiarato dal motore, o cronometrato quando è un tempo)
//   ≈ 42,1   stimato: velocità ricavata dal proxy guardando arrivare la risposta
//   —        il dato non c'è: non entra mai nelle medie e non vale zero
window.PlanciaAnalytics = (() => {
  // Le quattro serie del tema più due, verificate per contrasto e daltonismo sul fondo dei riquadri.
  // Il colore appartiene all'agente, non alla sua posizione: cambiare filtro non ricolora nessuno.
  const COLORS = ['var(--mint, #1fb58f)', 'var(--azure, #4f97f0)', 'var(--amber, #c98a1b)', 'var(--violet, #9a7df0)', '#d9628f', '#86a53a'];
  const OTHER = 'var(--faint, #8c9ab1)';
  const ST = {
    ok: { l: 'Riuscite', one: 'Riuscita', c: 'var(--mint, #1fb58f)', i: '✓' },
    ab: { l: 'Interrotte', one: 'Interrotta', c: 'var(--warn)', i: '◌' },
    err: { l: 'Errori', one: 'Errore', c: 'var(--bad)', i: '✕' },
  };
  const PERIODS = [['all', 'Tutto il registro'], ['15', 'Ultimi 15 minuti'], ['60', 'Ultima ora'], ['360', 'Ultime 6 ore'], ['1440', 'Ultime 24 ore'], ['10080', 'Ultimi 7 giorni']];
  const PAGE = 25, LIMIT = 2000;

  const nf = (v, d) => Number(v).toLocaleString('it-IT', { maximumFractionDigits: d });
  const fInt = (v) => nf(Math.round(v), 0);
  const fSpeed = (v) => nf(v, v >= 100 ? 0 : 1);
  const fMs = (ms) => (ms < 1000 ? Math.round(ms) + ' ms' : ms < 60000 ? nf(ms / 1000, ms < 10000 ? 2 : 1) + ' s'
    : ms < 3600000 ? Math.floor(ms / 60000) + ' min ' + Math.floor((ms % 60000) / 1000) + ' s'
      : Math.floor(ms / 3600000) + ' h ' + Math.floor((ms % 3600000) / 60000) + ' min');
  const fCompact = (v) => (v >= 1e6 ? nf(v / 1e6, 1) + ' Mln' : v >= 1e4 ? nf(v / 1e3, 1) + 'K' : fInt(v));
  const fPct = (v) => nf(v * 100, v > 0 && v < 0.1 ? 1 : 0) + '%';
  const p2 = (n) => String(n).padStart(2, '0');
  const fTime = (t) => { const d = new Date(t); return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
  const fDate = (t) => { const d = new Date(t); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}`; };
  const fWhen = (t) => (new Date(t).toDateString() === new Date().toDateString() ? '' : fDate(t) + ' ') + fTime(t);
  const fin = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const fReq = (n) => fInt(n) + (n === 1 ? ' richiesta' : ' richieste');
  const DASH = '<span class="pa-na" title="Dato assente: non misurato">—</span>';

  const METRICS = {
    dec: { l: 'Generazione', f: (v) => fSpeed(v) + ' tok/s', get: (r) => dec(r), est: (r) => r.decEst, d: 'Velocità con cui il modello scrive la risposta (decode).' },
    pre: { l: 'Prefill', f: (v) => fSpeed(v) + ' tok/s', get: (r) => pre(r), est: (r) => r.preEst, d: 'Velocità di lettura del prompt. Se il motore non dichiara i token presi dalla cache, la stima può risultare più alta del vero.' },
    ttft: { l: 'Primo token', f: fMs, get: (r) => r.ttft, est: () => false, d: 'Attesa tra la richiesta e il primo pezzo di risposta (TTFT). Esiste solo per le risposte in streaming.' },
    e2e: { l: 'Complessiva', f: (v) => fSpeed(v) + ' tok/s', get: (r) => r.e2e, est: () => false, d: 'Token scritti diviso durata totale, attesa compresa: quanto rende la richiesta vista dal programma.' },
    ms: { l: 'Durata', f: fMs, get: (r) => r.ms, est: () => false, d: 'Durata totale, dalla richiesta all\'ultimo byte.' },
    out: { l: 'Token scritti', f: (v) => fInt(v) + ' token', get: (r) => r.out, est: () => false, d: 'Token scritti in ogni risposta, secondo il conteggio del motore.' },
  };

  let root = null, tip = null, dlg = null;
  let all = [], loaded = false, loading = false, error = null, fetchedAt = 0, lastTry = 0, seenKey = null, dataSig = '';
  let visible = false, rejected = null, lastRender = 0, lastW = 0, brushing = false, pendingRender = false, page = 0;
  let trendPts = [], cursor = -1, colorNames = [];
  const DEF = { period: 'all', agent: '', model: '', outcome: '', src: 'all' };
  const F = { ...DEF, from: null, to: null };
  const V = { metric: 'dec', axis: 'time', by: 'agent', sort: { agents: ['last', -1], models: ['last', -1], reqs: ['t', -1] } };

  try {
    const s = JSON.parse(localStorage.getItem('plancia.analytics') || '{}');
    if (METRICS[s.metric]) V.metric = s.metric;
    if (s.axis === 'seq') V.axis = 'seq';
    if (s.by === 'model') V.by = 'model';
    if (Array.isArray(s.colors)) colorNames = s.colors.filter((x) => typeof x === 'string').slice(0, COLORS.length);
  } catch { /* preferenze non disponibili */ }
  const save = () => { try { localStorage.setItem('plancia.analytics', JSON.stringify({ metric: V.metric, axis: V.axis, by: V.by, colors: colorNames })); } catch { /* idem */ } };

  // ---------------------------------------------------------------- dati
  function normalize(q, i) {
    const t = fin(q.t);
    if (t == null || q.done === false) return null;
    const status = fin(q.status), ms = fin(q.ms), ttft = fin(q.firstTokMs), out = fin(q.outputTokens), live = fin(q.liveTokens);
    const st = q.aborted || status === 499 ? 'ab' : !q.failed && status >= 200 && status < 400 ? 'ok' : 'err';
    const agent = String(q.client ?? '').trim(), tokS = fin(q.tokS), prefill = fin(q.prefillTokS);
    return {
      id: String(q.id ?? `${t}-${q.n ?? i}`), t, agent: agent && agent !== '?' ? agent : 'Sconosciuto', model: String(q.model ?? '').trim() || 'Modello non indicato',
      path: String(q.path ?? ''), method: String(q.method ?? ''), status, failed: !!q.failed, st, stream: q.stream === true, ms, ttft, ttfb: fin(q.ttfbMs),
      out, outEst: out == null && live > 0 ? live : null, inp: fin(q.promptTokens), cached: fin(q.cachedTokens),
      dec: tokS, decEst: tokS != null && q.tokSSource !== 'motore', pre: prefill, preEst: prefill != null && q.prefillSource !== 'motore',
      e2e: fin(q.e2eTokS), genMs: ms != null && ttft != null ? Math.max(0, ms - ttft) : null,
    };
  }
  const dec = (r) => (F.src === 'all' || !r.decEst ? r.dec : null);
  const pre = (r) => (F.src === 'all' || !r.preEst ? r.pre : null);

  function setColors() {
    const seen = [...new Set(all.map((r) => r.agent))];
    const before = colorNames.join('\n');
    for (const a of seen) {
      if (colorNames.includes(a)) continue;
      if (colorNames.length < COLORS.length) colorNames.push(a);
      else { const free = colorNames.findIndex((n) => !seen.includes(n)); if (free >= 0) colorNames[free] = a; }
    }
    if (colorNames.join('\n') !== before) save();
  }
  const slot = (a) => colorNames.indexOf(a);
  const color = (a) => COLORS[slot(a)] || OTHER;

  function filtered() {
    const from = F.from ?? (F.period === 'all' ? -Infinity : Date.now() - F.period * 60000), to = F.to ?? Infinity;
    return all.filter((r) => r.t >= from && r.t <= to && (!F.agent || r.agent === F.agent) && (!F.model || r.model === F.model)
      && (!F.outcome || r.st === F.outcome));
  }

  function quant(s, q) { const p = (s.length - 1) * q, i = Math.floor(p); return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (p - i); }
  function stats(rows, get, est) {
    const a = []; let sum = 0, max = null, ests = 0;
    for (const r of rows) {
      const v = get(r);
      if (v == null) continue;
      a.push(v); sum += v;
      if (est(r)) ests++;
      if (!max || v > get(max)) max = r;
    }
    if (!a.length) return { n: 0, mean: null, med: null, p95: null, max: null, maxRow: null, est: false, maxEst: false };
    a.sort((x, y) => x - y);
    return { n: a.length, mean: sum / a.length, med: quant(a, 0.5), p95: quant(a, 0.95), max: a[a.length - 1], maxRow: max, est: ests > 0, maxEst: est(max) };
  }
  function agg(rows) {
    const o = { n: rows.length, ok: 0, ab: 0, err: 0, outSum: 0, outN: 0, outEst: 0, inpSum: 0, inpN: 0, cachedSum: 0, cachedN: 0, last: 0 };
    let wT = 0, wS = 0;
    for (const r of rows) {
      o[r.st]++; o.last = Math.max(o.last, r.t);
      if (r.out != null) { o.outSum += r.out; o.outN++; } else if (r.outEst) o.outEst += r.outEst;
      if (r.inp != null) { o.inpSum += r.inp; o.inpN++; }
      if (r.cached != null) { o.cachedSum += r.cached; o.cachedN++; }
      if (r.out > 0 && dec(r) > 0) { wT += r.out; wS += r.out / r.dec; }
    }
    for (const k of Object.keys(METRICS)) o[k] = stats(rows, METRICS[k].get, METRICS[k].est);
    o.weighted = wS ? wT / wS : null;
    return o;
  }
  function groups(rows, key) {
    const m = new Map();
    for (const r of rows) { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r); }
    return [...m].map(([name, rs]) => ({ name, ...agg(rs) }));
  }

  async function load() {
    if (loading) return;
    loading = true; lastTry = Date.now();
    root.classList.add('pa-loading'); drawStatus();
    const hadError = error;
    try {
      const j = await api('/api/metrics');
      if (!Array.isArray(j.requests)) throw new Error('La risposta non contiene il registro delle richieste.');
      const sig = JSON.stringify(j.requests);
      const changed = sig !== dataSig || !loaded || hadError;
      error = null; fetchedAt = Date.now();
      if (changed) {
        all = j.requests.map(normalize).filter(Boolean).sort((a, b) => a.t - b.t);
        dataSig = sig; loaded = true;
        setColors(); render();
      }
    } catch (e) {
      error = e.message || 'Errore di rete';
      if (error !== hadError) render();
    } finally {
      loading = false; root.classList.remove('pa-loading'); drawStatus();
    }
  }

  // --------------------------------------------------------------- pezzi di html
  const val = (v, f, est) => (v == null ? DASH : `${est ? '<span class="pa-est" title="Stima, o media che contiene stime">≈</span> ' : ''}${esc(f(v))}`);
  // Ogni agente ha anche una forma, perché il colore da solo non basta a tutti.
  function mark(shape, x, y, r, fill, hollow, extra = '') {
    const s = {
      1: `M${x - r} ${y - r}h${2 * r}v${2 * r}h${-2 * r}z`,
      2: `M${x} ${y - r * 1.3}L${x + r * 1.3} ${y}L${x} ${y + r * 1.3}L${x - r * 1.3} ${y}z`,
      3: `M${x} ${y - r * 1.2}L${x + r * 1.2} ${y + r}H${x - r * 1.2}z`,
      4: `M${x - r * 1.2} ${y - r * .4}h${r * .8}v${-r * .8}h${r * .8}v${r * .8}h${r * .8}v${r * .8}h${-r * .8}v${r * .8}h${-r * .8}v${-r * .8}h${-r * .8}z`,
      5: `M${x} ${y + r * 1.2}L${x + r * 1.2} ${y - r}H${x - r * 1.2}z`,
    }[shape];
    const paint = hollow ? `style="fill:var(--panel);stroke:${fill};stroke-width:1.6"` : `style="fill:${fill};stroke:var(--panel);stroke-width:1"`;
    return s ? `<path d="${s}" ${paint} ${extra}/>` : `<circle cx="${x}" cy="${y}" r="${r}" ${paint} ${extra}/>`;
  }
  const swatch = (a) => `<svg class="pa-sw" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">${mark(slot(a), 7, 7, 4.4, color(a), false)}</svg>`;
  const badge = (r) => `<span class="pa-st ${r.st}"><span aria-hidden="true">${ST[r.st].i}</span> ${ST[r.st].one}${r.status != null && r.st === 'err' ? ` (${esc(r.status)})` : ''}</span>`;
  const emptyBox = (title, text, btn = '') => `<div class="pa-empty"><b>${esc(title)}</b><p>${esc(text)}</p>${btn}</div>`;
  function why(r) {
    if (r.st === 'ok') return 'Risposta completata.';
    if (r.st === 'ab') return 'Il programma ha chiuso il collegamento prima della fine.';
    if (r.failed && r.status >= 200 && r.status < 400) return 'La risposta era iniziata, poi il motore ha segnalato un errore.';
    return { 400: 'Richiesta non valida.', 401: 'Accesso non autorizzato.', 404: 'Indirizzo non trovato sul motore.', 413: 'Richiesta troppo grande.', 429: 'Troppe richieste.', 500: 'Errore interno del motore.', 502: 'Il motore non ha risposto.', 503: 'Motore non disponibile.' }[r.status]
      || (r.status == null ? 'Esito non registrato.' : 'Il motore ha risposto con un errore.');
  }

  function niceMax(v) {
    if (!(v > 0)) return 1;
    const p = 10 ** Math.floor(Math.log10(v)), n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 4 : n <= 6 ? 6 : n <= 8 ? 8 : 10) * p;
  }
  const axisTime = (t, span) => (span > 36 * 3600000 ? fDate(t) + ' ' + fTime(t).slice(0, 5) : span > 300000 ? fTime(t).slice(0, 5) : fTime(t));
  function domain(rows) {
    let a = Infinity, b = -Infinity;
    for (const r of rows) { if (r.t < a) a = r.t; if (r.t > b) b = r.t; }
    if (b - a < 10000) { const m = (a + b) / 2; a = m - 5000; b = m + 5000; }
    return [a, b];
  }

  // La cornice si disegna una volta sola, così i filtri non perdono mai il fuoco.
  function frame() {
    const seg = (k, opts, label) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" data-pa="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
    return `
    <div class="sec-head pa-head">
      <div><h2>Agenti</h2><p class="hint">Il registro conserva le metriche delle richieste ed esclude il testo delle conversazioni.</p></div>
      <div class="pa-tools"><span class="pa-status" id="pa-status"></span>
        <button type="button" class="btn sm" data-pa="reload">Aggiorna</button>
        <button type="button" class="btn sm" data-pa="csv" title="Le richieste filtrate, pronte per Excel">Esporta CSV</button>
        <button type="button" class="btn sm" data-pa="json" title="Richieste filtrate e statistiche per agente e modello">Esporta JSON</button></div>
    </div>
    <div id="pa-error"></div>
    <div class="pa-filters" role="group" aria-label="Filtri">
      <label>Periodo<select data-f="period"></select></label>
      <label>Agente<select data-f="agent"></select></label>
      <label>Modello<select data-f="model"></select></label>
      <label>Esito<select data-f="outcome"><option value="">Tutti</option><option value="ok">Riuscite</option><option value="ab">Interrotte</option><option value="err">Errori</option></select></label>
      <label title="Alcuni motori dichiarano le proprie velocità. Per gli altri Plancia le stima guardando arrivare la risposta.">Velocità<select data-f="src"><option value="all">Misure e stime</option><option value="motore">Solo dichiarate dal motore</option></select></label>
      <button type="button" class="btn ghost sm" data-pa="reset">Azzera filtri</button>
    </div>
    <div class="pa-scope"><span id="pa-scope"></span><span class="pa-key"><b>≈</b> stima <b>—</b> dato assente, escluso dalle medie</span></div>
    <div id="pa-blank"></div>
    <div id="pa-body" hidden>
      <div class="pa-kpis" id="pa-kpis"></div>
      <div class="card"><h3>Prestazioni per agente</h3><p class="hint">Velocità in tok/s. Seleziona un agente per filtrare i risultati.</p><div class="pa-scroll" id="pa-agents"></div></div>
      <div class="card"><div class="pa-cardhead"><div><h3>Andamento</h3><p class="hint" id="pa-trend-d"></p></div>
        <div class="pa-segs">${seg('metric', Object.entries(METRICS).map(([k, m]) => [k, m.l]), 'Misura mostrata')}${seg('axis', [['time', 'Orario'], ['seq', 'Sequenza']], 'Asse orizzontale')}</div></div>
        <div class="pa-legend" id="pa-legend"></div><div class="pa-plot" id="pa-trend"></div><p class="pa-foot" id="pa-trend-n"></p></div>
      <div class="card"><div class="pa-cardhead"><div><h3>Confronto delle velocità</h3><p class="hint">La barra è la media, la tacca a destra è il massimo raggiunto.</p></div>${seg('by', [['agent', 'Agenti'], ['model', 'Modelli']], 'Confronta per')}</div>
        <div class="pa-two"><div><h4>Generazione, tok/s</h4><div class="pa-plot" id="pa-cmp-dec"></div></div><div><h4>Prefill, tok/s</h4><div class="pa-plot" id="pa-cmp-pre"></div></div></div></div>
      <div class="pa-two">
        <div class="card"><h3>Attesa del primo token</h3><p class="hint" id="pa-hist-d"></p><div class="pa-plot" id="pa-hist"></div></div>
        <div class="card"><h3>Esiti nel tempo</h3><div class="pa-legend">${Object.values(ST).map((s) => `<span><i style="background:${s.c}"></i>${s.l}</span>`).join('')}</div><div class="pa-plot" id="pa-out"></div><div id="pa-errs"></div></div>
      </div>
      <div class="card"><h3>Modelli</h3><p class="hint">Le stesse misure, raggruppate per modello.</p><div class="pa-scroll" id="pa-models"></div></div>
      <div class="card"><h3>Richieste</h3><p class="hint">Scegli l'ora di una richiesta per leggere tutti i suoi dati.</p><div class="pa-scroll" id="pa-reqs"></div><div class="pa-pager" id="pa-pager"></div></div>
    </div>
    <dialog class="pa-dialog" id="pa-dialog" aria-labelledby="pa-dlg-title"></dialog>
    <div class="pa-tip" id="pa-tip" aria-hidden="true" hidden></div><div class="pa-sr" id="pa-live" aria-live="polite"></div>`;
  }
  const q = (s) => root.querySelector(s);

  function fill(sel, opts, value) {
    const sig = JSON.stringify(opts);
    if (sel.dataset.sig !== sig && document.activeElement !== sel) {   // un menu aperto non si tocca
      sel.replaceChildren(...opts.map(([v, l]) => new Option(l, v)));
      sel.dataset.sig = sig;
    }
    if (sel.value !== value) sel.value = value;
  }
  function drawFilters() {
    const names = (key, cur) => {
      const s = new Set(all.map((r) => r[key]));
      if (cur) s.add(cur);
      return [['', 'Tutti'], ...[...s].sort((a, b) => a.localeCompare(b, 'it')).map((n) => [n, n])];
    };
    const custom = F.from != null;
    fill(q('[data-f=period]'), custom ? [['custom', 'Intervallo scelto'], ...PERIODS] : PERIODS, custom ? 'custom' : F.period);
    fill(q('[data-f=agent]'), names('agent', F.agent), F.agent);
    fill(q('[data-f=model]'), names('model', F.model), F.model);
    q('[data-f=outcome]').value = F.outcome; q('[data-f=src]').value = F.src;
    q('[data-pa=reset]').disabled = !custom && Object.keys(DEF).every((k) => F[k] === DEF[k]);
    for (const b of root.querySelectorAll('.seg [data-pa]')) { const on = V[b.dataset.pa] === b.dataset.v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  }
  function drawStatus() {
    q('#pa-status').textContent = loading && !loaded ? 'Lettura del registro…' : error ? (loaded ? `Dati fermi alle ${fTime(fetchedAt)}` : 'Registro non disponibile') : loaded ? `Aggiornato alle ${fTime(fetchedAt)}` : '';
  }

  // --------------------------------------------------------------- tabelle
  function table(id, cols, rows, caption) {
    const [sk, dir] = V.sort[id], col = cols.find((c) => c.k === sk) || cols[0];
    const sorted = [...rows].sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;   // i dati assenti stanno sempre in fondo
      return (typeof x === 'string' ? x.localeCompare(y, 'it') : x - y) * dir;
    });
    const head = cols.map((c) => {
      const on = c.k === col.k;
      return `<th class="${c.num ? 'num' : ''}" aria-sort="${on ? (dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-pa="sort" data-t="${id}" data-v="${c.k}" data-fk="s:${id}:${c.k}"${c.d ? ` title="${esc(c.d)}"` : ''}>${c.l}<span aria-hidden="true">${on ? (dir > 0 ? ' ↑' : ' ↓') : ''}</span></button></th>`;
    }).join('');
    return (from = 0, to = sorted.length) => `<table><caption class="pa-sr">${esc(caption)}</caption><thead><tr>${head}</tr></thead><tbody>${sorted.slice(from, to).map((r) => `<tr>${cols.map((c) => `<td class="${c.num ? 'num' : ''}">${c.cell(r)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  const groupCols = (kind) => [
    { k: 'name', l: kind === 'agent' ? 'Agente' : 'Modello', get: (g) => g.name, cell: (g) => `<button type="button" class="pa-link" data-pa="open-${kind}" data-v="${esc(g.name)}" data-fk="${kind}:${esc(g.name)}" title="${esc(g.name)}">${kind === 'agent' ? swatch(g.name) : ''}<span>${esc(g.name)}</span></button>` },
    { k: 'n', l: 'Richieste', num: 1, get: (g) => g.n, cell: (g) => fInt(g.n) },
    { k: 'decMean', l: 'Generazione media', num: 1, d: 'Media delle velocità di scrittura', get: (g) => g.dec.mean, cell: (g) => val(g.dec.mean, fSpeed, g.dec.est) },
    { k: 'decMax', l: 'Generazione max', num: 1, d: 'Generazione più veloce', get: (g) => g.dec.max, cell: (g) => val(g.dec.max, fSpeed, g.dec.maxEst) },
    { k: 'preMean', l: 'Prefill medio', num: 1, d: 'Media delle velocità di lettura del prompt', get: (g) => g.pre.mean, cell: (g) => val(g.pre.mean, fSpeed, g.pre.est) },
    { k: 'preMax', l: 'Prefill max', num: 1, d: 'Prefill più veloce', get: (g) => g.pre.max, cell: (g) => val(g.pre.max, fSpeed, g.pre.maxEst) },
    { k: 'ttft', l: 'TTFT mediano', num: 1, d: 'Metà delle risposte è iniziata entro questo tempo', get: (g) => g.ttft.med, cell: (g) => val(g.ttft.med, fMs) },
    { k: 'out', l: 'Token scritti', num: 1, d: 'Solo token dichiarati dal motore', get: (g) => (g.outN ? g.outSum : null), cell: (g) => (g.outN ? fInt(g.outSum) : DASH) },
    { k: 'err', l: 'Errori', num: 1, d: 'Richieste fallite, escluse quelle interrotte dal programma', get: (g) => g.err / g.n, cell: (g) => (g.err ? `<span class="pa-st err">${fInt(g.err)} (${fPct(g.err / g.n)})</span>` : '0') },
    { k: 'last', l: 'Ultima', num: 1, get: (g) => g.last, cell: (g) => fWhen(g.last) },
  ];
  const reqCols = [
    { k: 't', l: 'Ora', get: (r) => r.t, cell: (r) => `<button type="button" class="pa-link" data-pa="open-req" data-v="${esc(r.id)}" data-fk="r:${esc(r.id)}">${fWhen(r.t)}</button>` },
    { k: 'agent', l: 'Agente', get: (r) => r.agent, cell: (r) => `<span class="pa-name" title="${esc(r.agent)}">${swatch(r.agent)}<span>${esc(r.agent)}</span></span>` },
    { k: 'model', l: 'Modello', get: (r) => r.model, cell: (r) => `<span class="pa-name" title="${esc(r.model)}"><span>${esc(r.model)}</span></span>` },
    { k: 'st', l: 'Esito', get: (r) => ST[r.st].one, cell: badge },
    { k: 'dec', l: 'Generazione', num: 1, d: 'tok/s', get: (r) => r.dec, cell: (r) => val(r.dec, fSpeed, r.decEst) },
    { k: 'pre', l: 'Prefill', num: 1, d: 'tok/s', get: (r) => r.pre, cell: (r) => val(r.pre, fSpeed, r.preEst) },
    { k: 'ttft', l: 'TTFT', num: 1, get: (r) => r.ttft, cell: (r) => val(r.ttft, fMs) },
    { k: 'ms', l: 'Durata', num: 1, get: (r) => r.ms, cell: (r) => val(r.ms, fMs) },
    { k: 'inp', l: 'Token letti', num: 1, get: (r) => r.inp, cell: (r) => val(r.inp, fInt) },
    { k: 'out', l: 'Token scritti', num: 1, get: (r) => r.out ?? r.outEst, cell: (r) => val(r.out ?? r.outEst, fInt, r.out == null) },
  ];

  // --------------------------------------------------------------- disegno
  // force: ridisegno chiesto dall'utente. Gli aggiornamenti automatici aspettano se un pulsante è premuto.
  function render(force) {
    if (!visible) return;
    if (brushing || (!force && root.querySelector('button:active'))) { pendingRender = true; return; }
    pendingRender = false; lastRender = Date.now();
    const active = document.activeElement, fk = root.contains(active) && !dlg.contains(active) ? active.dataset.fk : null;
    hideTip(); drawFilters(); drawStatus();
    q('#pa-error').innerHTML = error ? `<div class="pa-alert" role="alert"><div><b>Non riesco a leggere il registro delle prestazioni.</b><br>${esc(error)}${loaded ? ' Qui sotto restano gli ultimi dati letti.' : ''}</div><button type="button" class="btn sm" data-pa="reload">Riprova</button></div>` : '';
    const rows = filtered(), blank = q('#pa-blank');
    q('#pa-body').hidden = !rows.length;
    for (const b of root.querySelectorAll('[data-pa=csv],[data-pa=json]')) b.disabled = !rows.length;
    q('#pa-scope').textContent = all.length ? `${fReq(rows.length)} su ${fInt(all.length)} nel registro${F.from != null ? `, dal ${fDate(F.from)} ${fTime(F.from)} al ${fDate(F.to)} ${fTime(F.to)}` : ''}${all.length >= LIMIT ? `. Il registro conserva le ultime ${fInt(LIMIT)}` : ''}` : '';
    if (!rows.length) {
      blank.innerHTML = !loaded ? (error ? '' : emptyBox('Lettura del registro…', 'Un momento.'))
        : !all.length ? emptyBox('Ancora nessuna richiesta completata', 'Accendi un modello e fai una domanda da un programma collegato o dalla Chat. Le misure compaiono qui appena la risposta finisce.', '<button type="button" class="btn" data-pa="go" data-v="modelli">Vai ai modelli</button>')
          : emptyBox('Nessuna richiesta con questi filtri', `Richieste nel registro: ${fInt(all.length)}. Nessuna corrisponde alla selezione.`, '<button type="button" class="btn" data-pa="reset">Azzera filtri</button>');
      trendPts = [];
      return;
    }
    blank.innerHTML = '';
    drawKpis(rows);
    const ga = groups(rows, 'agent'), gm = groups(rows, 'model');
    q('#pa-agents').innerHTML = table('agents', groupCols('agent'), ga, 'Statistiche per agente')();
    q('#pa-models').innerHTML = table('models', groupCols('model'), gm, 'Statistiche per modello')();
    const pages = Math.ceil(rows.length / PAGE);
    page = Math.min(page, pages - 1);
    q('#pa-reqs').innerHTML = table('reqs', reqCols, rows, 'Elenco delle richieste')(page * PAGE, (page + 1) * PAGE);
    q('#pa-pager').innerHTML = pages > 1 ? `<button type="button" class="btn sm" data-pa="page" data-v="-1" data-fk="pg-"${page ? '' : ' disabled'}>Precedenti</button><span>Pagina ${page + 1} di ${pages}</span><button type="button" class="btn sm" data-pa="page" data-v="1" data-fk="pg+"${page < pages - 1 ? '' : ' disabled'}>Successive</button>` : '';
    drawTrend(rows);
    const cmp = V.by === 'agent' ? ga : gm;
    drawCompare('#pa-cmp-dec', cmp, 'dec'); drawCompare('#pa-cmp-pre', cmp, 'pre');
    drawHist(rows); drawOutcomes(rows);
    lastW = q('#pa-trend').clientWidth;
    if (fk) [...root.querySelectorAll('[data-fk]')].find((e) => e.dataset.fk === fk)?.focus({ preventScroll: true });
  }

  function drawKpis(rows) {
    const a = agg(rows), skip = (v, e) => (F.src === 'all' ? 0 : rows.filter((r) => r[v] != null && r[e]).length), sd = skip('dec', 'decEst'), sp = skip('pre', 'preEst');
    const none = (n, text) => (n ? `stime escluse dal filtro: ${fInt(n)}` : text);
    const tile = (l, v, sub, d = '') => `<div class="pa-kpi"${d ? ` title="${esc(d)}"` : ''}><span class="l">${l}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
    const maxBtn = (s, k) => `<button type="button" class="pa-link" data-pa="open-req" data-v="${esc(s.maxRow.id)}" data-fk="max:${k}" title="Apri la richiesta che ha raggiunto il massimo">${s.maxEst ? '≈ ' : ''}${esc(fSpeed(s.max))}</button>`;
    q('#pa-kpis').innerHTML = tile('Richieste', fInt(a.n), `${fPct(a.ok / a.n)} riuscite`)
      + tile('Generazione media', a.dec.n ? `${val(a.dec.mean, fSpeed, a.dec.est)} <small>tok/s</small>` : DASH, a.dec.n ? `max ${maxBtn(a.dec, 'dec')}, campioni: ${fInt(a.dec.n)}${sd ? `, stime escluse: ${fInt(sd)}` : ''}` : none(sd, 'nessuna velocità disponibile'), METRICS.dec.d)
      + tile('Prefill medio', a.pre.n ? `${val(a.pre.mean, fSpeed, a.pre.est)} <small>tok/s</small>` : DASH, a.pre.n ? `max ${maxBtn(a.pre, 'pre')}, campioni: ${fInt(a.pre.n)}${sp ? `, stime escluse: ${fInt(sp)}` : ''}` : none(sp, 'nessun dato di lettura del prompt'), METRICS.pre.d)
      + tile('Primo token, mediana', val(a.ttft.med, fMs), a.ttft.n ? `95% entro ${fMs(a.ttft.p95)}, campioni: ${fInt(a.ttft.n)}` : 'nessuna risposta in streaming', METRICS.ttft.d)
      + tile('Token scritti', a.outN ? fCompact(a.outSum) : DASH, `${a.inpN ? fCompact(a.inpSum) + ' letti' : 'letti: dato assente'}${a.outEst ? `, più ≈ ${fCompact(a.outEst)} scritti stimati` : ''}`, 'Somma dei token dichiarati dal motore. Le stime sono contate a parte.')
      + tile('Errori', fInt(a.err), `${fPct(a.err / a.n)} del totale, interrotte: ${fInt(a.ab)}${rejected ? `. Rifiutate a modello spento: ${fInt(rejected)}` : ''}`, 'Le richieste arrivate senza un modello acceso sono contate dall\'ultimo avvio di Plancia, senza filtri, e non compaiono nell\'elenco.');
  }

  function drawTrend(rows) {
    const M = METRICS[V.metric], host = q('#pa-trend'), seq = V.axis === 'seq', isTime = V.metric === 'ms' || V.metric === 'ttft';
    const pts = rows.filter((r) => M.get(r) != null), miss = rows.length - pts.length;
    q('#pa-trend-d').textContent = M.d;
    const names = [...new Set(pts.map((r) => r.agent))].sort((a, b) => (slot(a) < 0 ? 99 : slot(a)) - (slot(b) < 0 ? 99 : slot(b)));
    q('#pa-legend').innerHTML = names.map((n) => `<button type="button" data-pa="pick-agent" data-v="${esc(n)}" data-fk="lg:${esc(n)}" aria-pressed="${F.agent === n}" title="${F.agent === n ? 'Mostra di nuovo tutti' : 'Mostra solo questo agente'}">${swatch(n)}${esc(n)}</button>`).join('');
    cursor = -1; trendPts = [];
    if (!pts.length) {
      q('#pa-trend-n').textContent = '';
      const onlyEst = F.src !== 'all' && (V.metric === 'dec' || V.metric === 'pre') && rows.some((r) => r[V.metric] != null);
      host.innerHTML = emptyBox(`${M.l}: nessun dato`, onlyEst ? 'Per queste richieste esistono solo stime. Nel filtro Velocità scegli «Misure e stime» per vederle.' : 'Le richieste selezionate non riportano questa misura.');
      return;
    }
    const W = Math.max(280, host.clientWidth), H = 260, L = 62, R = 14, T = 12, B = 28, pw = W - L - R, ph = H - T - B;
    const [t0, t1] = seq ? [0, Math.max(1, pts.length - 1)] : domain(pts);
    let top = Math.max(...pts.map(M.get));
    const unit = !isTime ? 1 : top >= 60000 ? 60000 : top >= 1000 ? 1000 : 1;   // tacche tonde anche in secondi e minuti
    top = niceMax(top / unit) * unit;
    const X = (v) => L + (v - t0) / (t1 - t0) * pw, Y = (v) => T + ph - v / top * ph;
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = top * i / 4, y = Y(v), lab = isTime ? nf(v / unit, 2) + (unit === 60000 ? ' min' : unit === 1000 ? ' s' : ' ms') : fCompact(v) === '0' || v >= 10 ? fCompact(v) : nf(v, 2);
      g += `<line class="pa-grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text x="${L - 8}" y="${y + 4}" text-anchor="end">${esc(lab)}</text>`;
    }
    const nx = Math.min(W < 520 ? 3 : 6, seq ? pts.length : 6);
    for (let i = 0; i < nx; i++) {
      const v = nx === 1 ? t0 : t0 + (t1 - t0) * i / (nx - 1);
      g += `<text x="${X(v)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === nx - 1 ? 'end' : 'middle'}">${seq ? 'n. ' + (Math.round(v) + 1) : axisTime(v, t1 - t0)}</text>`;
    }
    trendPts = pts.map((r, i) => ({ r, v: M.get(r), x: X(seq ? i : r.t), y: Y(M.get(r)) }));
    const buckets = Math.min(36, Math.max(6, Math.ceil(pts.length / 4)));
    let lines = '', dots = '';
    for (const n of names) {
      const mine = trendPts.filter((p) => p.r.agent === n), by = new Map();
      for (const p of mine) { const b = Math.min(buckets - 1, Math.floor((p.x - L) / pw * buckets)); if (!by.has(b)) by.set(b, []); by.get(b).push(p); }
      let d = '', prev = null;
      for (const b of [...by.keys()].sort((a, c) => a - c)) {
        const ps = by.get(b), x = ps.reduce((s, p) => s + p.x, 0) / ps.length, y = ps.reduce((s, p) => s + p.y, 0) / ps.length;
        d += `${prev == null || b - prev > 4 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`; prev = b;
      }
      if (by.size > 1) lines += `<path d="${d}" style="fill:none;stroke:${color(n)};stroke-width:2" stroke-linejoin="round" stroke-linecap="round"/>`;
      dots += mine.map((p) => mark(slot(n), +p.x.toFixed(1), +p.y.toFixed(1), pts.length > 300 ? 2.6 : 4, color(n), M.est(p.r), `opacity="${pts.length > 80 ? .5 : .9}"`)).join('');
    }
    host.innerHTML = `<svg id="pa-tsvg" data-fk="trend" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" tabindex="0" role="group" aria-label="${esc(`${M.l}: ${fReq(pts.length)}. Frecce per scorrere i punti, Invio per aprire la richiesta.`)}">${g}${dots}${lines}<rect id="pa-brush" y="${T}" height="${ph}" width="0" x="0"/><line id="pa-cross" y1="${T}" y2="${T + ph}" visibility="hidden"/><circle id="pa-focus" r="8" visibility="hidden"/></svg>`;
    q('#pa-trend-n').textContent = `Un segno per richiesta, la linea è la media per intervallo.${pts.some(M.est) ? ' Segno vuoto: stima.' : ''}${miss ? ` Richieste senza questa misura, non disegnate: ${fInt(miss)}.` : ''}${seq ? '' : ' Trascina sul grafico per scegliere un intervallo.'}`;
  }

  function drawCompare(sel, gs, key) {
    const host = q(sel), list = gs.filter((g) => g[key].n).sort((a, b) => b[key].mean - a[key].mean), show = list.slice(0, 8);
    if (!show.length) { host.innerHTML = emptyBox('Nessun dato', F.src !== 'all' ? 'Il motore non ha dichiarato questa velocità per le richieste selezionate.' : 'Le richieste selezionate non riportano questa velocità.'); return; }
    const M = METRICS[key], W = Math.max(240, host.clientWidth), RH = 42, H = show.length * RH + (list.length > 8 ? 20 : 0);
    const pw = W - 74, top = Math.max(...show.map((g) => g[key].max)), cut = Math.floor(W / 7.4);
    const bars = show.map((g, i) => {
      const s = g[key], y = i * RH, w = Math.max(3, s.mean / top * pw), mx = Math.max(w, s.max / top * pw), c = V.by === 'agent' ? color(g.name) : OTHER;
      const r = Math.min(4, w), e = s.est ? '≈ ' : '';
      const text = [`${e}${M.f(s.mean)} di media`, g.name, `Massimo ${s.maxEst ? '≈ ' : ''}${M.f(s.max)}`, `Mediana ${e}${M.f(s.med)}`, `Campioni: ${fInt(s.n)} su ${fReq(g.n)}`].join('\n');
      return `<g class="pa-hit" tabindex="0" role="button" data-pa="open-${V.by}" data-v="${esc(g.name)}" data-fk="c:${key}:${esc(g.name)}" data-tip="${esc(text)}" aria-label="${esc(text.replace(/\n/g, ', '))}"><rect class="pa-band" x="1" y="${y + 1}" width="${W - 2}" height="${RH - 4}" rx="5"/><text class="pa-strong" x="4" y="${y + 15}">${esc(g.name.length > cut ? g.name.slice(0, cut - 1) + '…' : g.name)}</text>
      <line x1="${w + 4}" x2="${mx + 4}" y1="${y + 27}" y2="${y + 27}" style="stroke:${c}" opacity=".55"/><path d="M4 ${y + 21}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${12 - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}H4z" style="fill:${c}"/><line x1="${mx + 4}" x2="${mx + 4}" y1="${y + 20}" y2="${y + 34}" style="stroke:${c};stroke-width:2"/>
      <text class="pa-strong" x="${W - 4}" y="${y + 31}" text-anchor="end">${e}${esc(fSpeed(s.mean))}</text></g>`;
    }).join('');
    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="${esc(M.l)}: media e massimo">${bars}${list.length > 8 ? `<text x="4" y="${H - 5}">Altri ${list.length - 8} nella tabella</text>` : ''}</svg>`;
  }

  // Colonne: ognuna è una pila di [valore, colore].
  function columns(host, cols, label, name) {
    const W = Math.max(240, host.clientWidth), H = 190, L = 38, T = 10, B = 26, ph = H - T - B, n = cols.length, bw = (W - L - 4) / n, w = Math.min(24, Math.max(2, bw - 2));
    const top = Math.max(2, niceMax(Math.max(...cols.map((c) => c.parts.reduce((s, p) => s + p[0], 0)))));
    let h = '';
    for (let i = 0; i <= 2; i++) { const y = T + ph - ph * i / 2; h += `<line class="pa-grid" x1="${L}" x2="${W - 4}" y1="${y}" y2="${y}"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${fCompact(top * i / 2)}</text>`; }
    cols.forEach((c, i) => {
      const x = L + i * bw + (bw - w) / 2, parts = c.parts.filter((p) => p[0]);
      let y = T + ph, s = '';
      parts.forEach(([v, col], k) => {
        const hh = Math.max(1.5, v / top * ph - (k ? 2 : 0)), y1 = y - (k ? 2 : 0), r = k === parts.length - 1 ? Math.min(4, w / 2, hh) : 0;
        s += `<path d="M${x} ${y1}v${-(hh - r)}a${r} ${r} 0 0 1 ${r} ${-r}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${hh - r}z" style="fill:${col}"/>`;
        y = y1 - hh;
      });
      h += `<g class="pa-hit"${parts.length ? ` tabindex="0" role="img" data-fk="h:${name}:${i}" data-tip="${esc(c.tip)}" aria-label="${esc(c.tip.replace(/\n/g, ', '))}"` : ''}><rect class="pa-band" x="${L + i * bw}" y="${T}" width="${bw}" height="${ph}"/>${s}</g>`;
      if (c.lab) h += `<text x="${c.anchor === 'start' ? L : c.anchor === 'end' ? W - 4 : L + (i + .5) * bw}" y="${H - 7}" text-anchor="${c.anchor || 'middle'}">${esc(c.lab)}</text>`;
    });
    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="${esc(label)}">${h}</svg>`;
  }
  function drawHist(rows) {
    const s = stats(rows, METRICS.ttft.get, METRICS.ttft.est), host = q('#pa-hist');
    q('#pa-hist-d').textContent = 'Quante risposte iniziano in ciascuna fascia di attesa.' + (s.n ? ` Mediana ${fMs(s.med)}, 95% entro ${fMs(s.p95)}.${rows.length - s.n ? ` Richieste senza questa misura: ${fInt(rows.length - s.n)}.` : ''}` : '');
    if (!s.n) { host.innerHTML = emptyBox('TTFT non disponibile', 'Si misura solo quando il programma chiede la risposta in streaming.'); return; }
    const E = [0, 250, 500, 1000, 2000, 5000, 10000, 30000, 60000, Infinity], N = ['<0,25 s', '<0,5 s', '<1 s', '<2 s', '<5 s', '<10 s', '<30 s', '<60 s', '≥60 s'];
    const c = N.map(() => 0);
    for (const r of rows) if (r.ttft != null) c[Math.max(0, E.findIndex((e, i) => r.ttft < E[i + 1]))]++;
    let a = c.findIndex(Boolean), b = c.length - 1;
    while (!c[b]) b--;
    a = Math.max(0, a - 1); b = Math.min(c.length - 1, b + 1);
    columns(host, c.slice(a, b + 1).map((v, i) => {
      const k = a + i;
      return { parts: [[v, 'var(--azure, #4f97f0)']], lab: host.clientWidth < 420 && b - a > 5 && i % 2 ? '' : N[k], tip: `${fReq(v)} (${fPct(v / s.n)})\n${k === N.length - 1 ? 'Da 60 s in su' : `Da ${fMs(E[k])} a ${k === N.length - 2 ? '60 s' : fMs(E[k + 1])}`}` };
    }), 'Distribuzione del tempo al primo token', 'ttft');
  }
  function drawOutcomes(rows) {
    const host = q('#pa-out'), [t0, t1] = domain(rows), n = host.clientWidth < 420 ? 14 : 24, step = (t1 - t0) / n;
    const c = Array.from({ length: n }, () => ({ ok: 0, ab: 0, err: 0 }));
    for (const r of rows) c[Math.min(n - 1, Math.floor((r.t - t0) / step))][r.st]++;
    columns(host, c.map((b, i) => {
      const from = t0 + i * step, span = t1 - t0;
      return {
        parts: ['ok', 'ab', 'err'].map((k) => [b[k], ST[k].c]), lab: i === 0 ? axisTime(t0, span) : i === n - 1 ? axisTime(t1, span) : '', anchor: i ? 'end' : 'start',
        tip: `${fReq(b.ok + b.ab + b.err)}\n${fWhen(from)} – ${fWhen(from + step)}\nRiuscite: ${b.ok}, interrotte: ${b.ab}, errori: ${b.err}`,
      };
    }), 'Esiti delle richieste nel tempo', 'esiti');
    const bad = new Map();
    for (const r of rows) {
      if (r.st === 'ok') continue;
      const k = r.st === 'ab' ? 'ab' : 'err' + r.status;
      if (!bad.has(k)) bad.set(k, { r, n: 0, who: new Set() });
      const b = bad.get(k); b.n++; b.who.add(r.agent);
    }
    q('#pa-errs').innerHTML = bad.size ? `<ul class="pa-errs">${[...bad.values()].sort((a, b) => b.n - a.n).map((b) => `<li>${badge(b.r.st === 'ab' ? { st: 'ab', status: null } : b.r)}<span>${esc(why(b.r))}<small>${esc([...b.who].join(', '))}</small></span><b>${fInt(b.n)}</b></li>`).join('')}</ul>` : '<p class="pa-foot">Nessun errore e nessuna interruzione nella selezione.</p>';
  }

  // --------------------------------------------------------------- dettagli
  const kv = (list) => `<dl class="kv">${list.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  function openDialog(title, sub, body, actions) {
    hideTip();
    dlg.innerHTML = `<div class="pa-dlghead"><div><h3 id="pa-dlg-title">${title}</h3><p class="hint">${sub}</p></div><button type="button" class="btn sm" data-pa="close">Chiudi</button></div>${body}<div class="pa-dlgfoot">${actions}</div>`;
    if (!dlg.open) dlg.showModal(); else dlg.querySelector('[data-pa=close]').focus();
    dlg.scrollTop = 0;
  }
  function openReq(id) {
    const r = all.find((x) => x.id === id);
    if (!r) { toast('Questa richiesta non è più nel registro.', true); return; }
    const decText = r.dec == null ? DASH : val(r.dec, METRICS.dec.f, r.decEst) + (r.decEst ? '<small>stimata dal proxy, dal primo all\'ultimo frammento ricevuto</small>' : '<small>dichiarata dal motore</small>');
    openDialog(`Richiesta delle ${fTime(r.t)}`, `${badge(r)} ${esc(why(r))}`, kv([
      ['Agente', `${swatch(r.agent)} ${esc(r.agent)}`], ['Modello', esc(r.model)], ['Quando', `${fDate(r.t)} ${fTime(r.t)}`], ['Chiamata', esc(`${r.method} ${r.path}`.trim()) || DASH],
      ['Risposta in streaming', r.stream ? 'sì' : 'no'], ['Generazione', decText],
      ['Prefill', r.pre == null ? DASH : val(r.pre, METRICS.pre.f, r.preEst) + (r.preEst ? `<small>stimato dall'attesa del primo token${r.cached == null ? '. Token in cache non dichiarati: può essere più alto del vero' : ''}</small>` : '<small>dichiarato dal motore</small>')],
      ['Velocità complessiva', r.e2e == null ? DASH : METRICS.e2e.f(r.e2e) + '<small>attesa compresa</small>'],
      ['Primo token (TTFT)', r.ttft == null ? DASH + '<small>misurato solo in streaming</small>' : fMs(r.ttft)], ['Prima risposta del motore', val(r.ttfb, fMs)],
      ['Dal primo token alla fine', val(r.genMs, fMs)], ['Durata totale', val(r.ms, fMs)], ['Token letti', val(r.inp, fInt)], ['Di cui dalla cache', val(r.cached, fInt)], ['Token scritti', val(r.out ?? r.outEst, fInt, r.out == null)],
    ]), `<button type="button" class="btn" data-pa="open-agent" data-v="${esc(r.agent)}">Dettaglio dell'agente</button>`);
  }
  function openGroup(kind, name) {
    const rows = filtered().filter((r) => r[kind] === name);
    if (!rows.length) { toast('Nessuna richiesta con i filtri attuali.'); return; }
    const a = agg(rows), other = kind === 'agent' ? 'model' : 'agent';
    const line = (k) => {
      const s = a[k], f = METRICS[k].f;
      return `<tr><th scope="row">${METRICS[k].l}</th><td class="num">${val(s.mean, f, s.est)}</td><td class="num">${val(s.med, f, s.est)}</td><td class="num">${val(s.p95, f, s.est)}</td><td class="num">${s.n ? `<button type="button" class="pa-link" data-pa="open-req" data-v="${esc(s.maxRow.id)}" title="Apri questa richiesta">${s.maxEst ? '≈ ' : ''}${esc(f(s.max))}</button>` : DASH}</td><td class="num">${fInt(s.n)}</td></tr>`;
    };
    const sub = groups(rows, other).sort((x, y) => y.n - x.n);
    openDialog(`${kind === 'agent' ? swatch(name) + ' ' : ''}${esc(name)}`, `Con i filtri attuali: ${fReq(a.n)}. Riuscite: ${fInt(a.ok)}, interrotte: ${fInt(a.ab)}, errori: ${fInt(a.err)}.`,
      `<div class="pa-scroll"><table><thead><tr><th>Misura</th><th class="num">Media</th><th class="num">Mediana</th><th class="num" title="Il 95% dei valori sta sotto questo">95º percentile</th><th class="num">Massimo</th><th class="num">Campioni</th></tr></thead><tbody>${Object.keys(METRICS).map(line).join('')}</tbody></table></div>
      ${kv([['Generazione pesata sui token', a.weighted == null ? DASH : (a.dec.est ? '≈ ' : '') + METRICS.dec.f(a.weighted) + '<small>token totali diviso tempo totale: le risposte lunghe contano di più</small>'], ['Token scritti', (a.outN ? fInt(a.outSum) : DASH) + (a.outEst ? `<small>più ≈ ${fInt(a.outEst)} stimati</small>` : '')], ['Token letti', a.inpN ? fInt(a.inpSum) + (a.cachedN ? `<small>${fInt(a.cachedSum)} presi dalla cache, dove dichiarato</small>` : '') : DASH], ['Ultima richiesta', fWhen(a.last)]])}
      <h4>${kind === 'agent' ? 'Modelli usati' : 'Agenti che lo usano'}</h4><div class="pa-scroll"><table><thead><tr><th>Nome</th><th class="num">Richieste</th><th class="num">Generazione media</th><th class="num">max</th><th class="num">Prefill medio</th><th class="num">max</th></tr></thead><tbody>${sub.map((g) => `<tr><td><span class="pa-name" title="${esc(g.name)}">${other === 'agent' ? swatch(g.name) : ''}<span>${esc(g.name)}</span></span></td><td class="num">${fInt(g.n)}</td><td class="num">${val(g.dec.mean, fSpeed, g.dec.est)}</td><td class="num">${val(g.dec.max, fSpeed, g.dec.maxEst)}</td><td class="num">${val(g.pre.mean, fSpeed, g.pre.est)}</td><td class="num">${val(g.pre.max, fSpeed, g.pre.maxEst)}</td></tr>`).join('')}</tbody></table></div>`,
      `<button type="button" class="btn primary" data-pa="pick-${kind}" data-v="${esc(name)}" data-keep="1">Filtra tutta la pagina</button>`);
  }

  // --------------------------------------------------------------- esportazione
  function download(name, type, text) {
    const u = URL.createObjectURL(new Blob([text], { type })), a = document.createElement('a');
    a.href = u; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
  function exportData(kind) {
    const rows = filtered();
    if (!rows.length) return;
    const d = new Date(), name = `plancia-prestazioni-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
    const rec = (r) => ({
      data: new Date(r.t).toISOString(), agente: r.agent, modello: r.model, metodo: r.method, percorso: r.path, esito: ST[r.st].one, stato: r.status, streaming: r.stream,
      durata_ms: r.ms, ttft_ms: r.ttft, token_letti: r.inp, token_letti_dalla_cache: r.cached, token_scritti: r.out, token_scritti_stimati: r.outEst,
      generazione_tok_s: r.dec, generazione_stimata: r.dec == null ? null : r.decEst, prefill_tok_s: r.pre, prefill_stimato: r.pre == null ? null : r.preEst, complessiva_tok_s: r.e2e,
    });
    if (kind === 'json') {
      const g = (key) => groups(rows, key).map((x) => {
        const s = (m) => ({ campioni: x[m].n, media: x[m].mean, mediana: x[m].med, p95: x[m].p95, massimo: x[m].max, contiene_stime: x[m].est });
        return { nome: x.name, richieste: x.n, riuscite: x.ok, interrotte: x.ab, errori: x.err, generazione_tok_s: s('dec'), prefill_tok_s: s('pre'), complessiva_tok_s: s('e2e'), ttft_ms: s('ttft'), durata_ms: s('ms'), token_scritti: x.outN ? x.outSum : null, token_letti: x.inpN ? x.inpSum : null };
      });
      download(name + '.json', 'application/json', JSON.stringify({ esportato: d.toISOString(), filtri: { ...F }, nota: 'null indica un dato assente. Le velocità stimate sono ricavate dal proxy, le altre sono dichiarate dal motore.', agenti: g('agent'), modelli: g('model'), richieste: rows.map(rec) }, null, 2));
    } else {
      // Il nome dell'agente arriva dal programma collegato: l'apostrofo evita che Excel lo esegua come formula.
      const cell = (v) => {
        if (v == null) return '';
        if (typeof v === 'boolean') return v ? 'sì' : 'no';
        if (typeof v === 'number') return String(v).replace('.', ',');
        const s = /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
        return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const list = rows.map(rec);
      download(name + '.csv', 'text/csv;charset=utf-8', '\ufeff' + [Object.keys(list[0]).join(';'), ...list.map((r) => Object.values(r).map(cell).join(';'))].join('\r\n'));
    }
  }

  // --------------------------------------------------------------- interazione
  function showTip(text, x, y) {
    const [head, ...rest] = text.split('\n'), b = document.createElement('b');
    b.textContent = head;
    tip.replaceChildren(b, ...rest.map((s) => { const d = document.createElement('div'); d.textContent = s; return d; }));
    tip.style.left = tip.style.top = '0';
    tip.hidden = false;
    // Coordinate relative alla scheda, così un antenato trasformato non sposta il riquadro.
    const w = tip.offsetWidth, h = tip.offsetHeight, o = root.getBoundingClientRect();
    const left = x + 14 + w > o.right ? x - w - 14 : x + 14;
    tip.style.left = Math.max(0, left - o.left) + 'px';
    tip.style.top = Math.max(8, Math.min(y - h / 2, innerHeight - h - 8)) - o.top + 'px';
  }
  function hideTip() {
    tip.hidden = true; cursor = -1;
    for (const s of ['#pa-cross', '#pa-focus']) q(s)?.setAttribute('visibility', 'hidden');
  }
  function pointAt(i, speak) {
    const p = trendPts[i], svg = q('#pa-tsvg');
    if (!p || !svg) return;
    const M = METRICS[V.metric], c = q('#pa-cross'), f = q('#pa-focus'), o = svg.getBoundingClientRect(), est = M.est(p.r);
    const text = [`${est ? '≈ ' : ''}${M.f(p.v)}`, p.r.agent, p.r.model, `${fWhen(p.r.t)}, ${ST[p.r.st].one.toLowerCase()}`, ...(est ? ['Valore stimato'] : [])].join('\n');
    showTip(text, o.left + p.x, o.top + p.y); cursor = i;
    c.setAttribute('x1', p.x); c.setAttribute('x2', p.x); c.setAttribute('visibility', 'visible');
    f.setAttribute('cx', p.x); f.setAttribute('cy', p.y); f.setAttribute('visibility', 'visible');
    if (speak) q('#pa-live').textContent = text.replace(/\n/g, ', ');
  }
  function nearest(x, y) {
    let best = -1, bd = Infinity;
    trendPts.forEach((p, i) => { const d = (p.x - x) ** 2 + ((p.y - y) * .5) ** 2; if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function setFilter(k, v) { F[k] = v; page = 0; render(true); }
  function act(b) {
    const k = b.dataset.pa, v = b.dataset.v;
    if (k === 'reload') load();
    else if (k === 'csv' || k === 'json') exportData(k);
    else if (k === 'reset') { Object.assign(F, DEF, { from: null, to: null }); page = 0; render(true); q('[data-f=period]').focus({ preventScroll: true }); }
    else if (k === 'metric' || k === 'axis' || k === 'by') { V[k] = v; save(); render(true); }
    else if (k === 'sort') { const s = V.sort[b.dataset.t]; V.sort[b.dataset.t] = s[0] === v ? [v, -s[1]] : [v, ['name', 'agent', 'model', 'st'].includes(v) ? 1 : -1]; page = 0; render(true); }
    else if (k === 'page') { page = Math.max(0, page + +v); render(true); }
    else if (k === 'open-req') openReq(v);
    else if (k === 'open-agent' || k === 'open-model') openGroup(k.slice(5), v);
    else if (k === 'pick-agent' || k === 'pick-model') { const key = k.slice(5); if (dlg.open) dlg.close(); setFilter(key, F[key] === v && !b.dataset.keep ? '' : v); }
    else if (k === 'close') dlg.close();
    else if (k === 'go') window.planciaGo?.(v);
  }

  function startBrush(ev) {
    const svg = ev.target.closest?.('#pa-tsvg');
    if (!svg || ev.button !== 0) return;
    const o = svg.getBoundingClientRect(), L = 62, R = o.width - 14, clamp = (x) => Math.max(L, Math.min(R, x - o.left));
    const x0 = clamp(ev.clientX), px = ev.clientX - o.left, py = ev.clientY - o.top, hit = nearest(px, py);
    const canDrag = V.axis === 'time' && ev.pointerType !== 'touch', [d0, d1] = domain(trendPts.map((p) => p.r)), rect = q('#pa-brush');
    let moved = false;
    brushing = true;
    const move = (e) => {
      const x = clamp(e.clientX);
      if (!canDrag || (!moved && Math.abs(x - x0) < 8)) return;
      if (!moved) { moved = true; hideTip(); }
      rect.setAttribute('x', Math.min(x, x0)); rect.setAttribute('width', Math.abs(x - x0));
    };
    const end = (e) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      brushing = false; rect.setAttribute('width', 0);
      if (e.type === 'pointerup' && moved) {
        const at = (x) => d0 + (x - L) / (R - L) * (d1 - d0), x = clamp(e.clientX), a = at(Math.min(x, x0)), b = at(Math.max(x, x0));
        if (trendPts.some((p) => p.r.t >= a && p.r.t <= b)) { F.from = Math.floor(a); F.to = Math.ceil(b); page = 0; render(true); return; }
        toast('Nessuna richiesta in quell\'intervallo.');
      } else if (e.type === 'pointerup' && hit >= 0 && Math.hypot(trendPts[hit].x - px, trendPts[hit].y - py) < 24) openReq(trendPts[hit].r.id);
      if (pendingRender) render();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }

  function bind() {
    root.addEventListener('click', (ev) => {
      if (ev.target === dlg) {   // clic sullo sfondo; il margine interno della finestra non conta
        const o = dlg.getBoundingClientRect();
        if (ev.clientX < o.left || ev.clientX > o.right || ev.clientY < o.top || ev.clientY > o.bottom) dlg.close();
        return;
      }
      const b = ev.target.closest('[data-pa]');
      if (b && !b.disabled) act(b);
    });
    root.addEventListener('change', (ev) => {
      const k = ev.target.dataset.f;
      if (!k) return;
      if (k === 'period') { if (ev.target.value === 'custom') return; F.from = F.to = null; setFilter('period', ev.target.value); }
      else setFilter(k, ev.target.value);
    });
    root.addEventListener('keydown', (ev) => {
      const t = ev.target;
      if (t.id === 'pa-tsvg') {
        const n = trendPts.length, to = { ArrowRight: cursor + 1, ArrowLeft: cursor < 0 ? n - 1 : cursor - 1, Home: 0, End: n - 1 }[ev.key];
        if (to != null) { ev.preventDefault(); pointAt(Math.max(0, Math.min(n - 1, to)), true); }
        else if (ev.key === 'Enter' && cursor >= 0) { ev.preventDefault(); openReq(trendPts[cursor].r.id); }
      } else if (t.matches('g[data-pa]') && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); act(t); }
      if (ev.key === 'Escape' && !dlg.open) hideTip();
    });
    root.addEventListener('focusin', (ev) => {
      const g = ev.target.closest('[data-tip]');
      if (g && g.matches(':focus-visible')) { const o = g.getBoundingClientRect(); showTip(g.dataset.tip, o.left + o.width / 2, o.top + o.height / 2); }
    });
    root.addEventListener('focusout', hideTip);
    root.addEventListener('pointerleave', () => { if (!brushing) hideTip(); });
    root.addEventListener('pointermove', (ev) => {
      if (brushing) return;
      const g = ev.target.closest?.('[data-tip]'), svg = ev.target.closest?.('#pa-tsvg');
      if (g) showTip(g.dataset.tip, ev.clientX, ev.clientY);
      else if (svg) { const o = svg.getBoundingClientRect(); pointAt(nearest(ev.clientX - o.left, ev.clientY - o.top)); }
      else if (!tip.hidden) hideTip();
    });
    root.addEventListener('pointerdown', startBrush);
    document.addEventListener('scroll', () => { if (!tip.hidden) hideTip(); }, { capture: true, passive: true });
    new ResizeObserver(() => { const w = q('#pa-trend').clientWidth; if (visible && w && Math.abs(w - lastW) > 1) render(); }).observe(root);
  }

  function mount(el) {
    if (root || !el) return;
    root = document.createElement('div'); root.className = 'pa'; root.innerHTML = frame();
    el.append(root); tip = q('#pa-tip'); dlg = q('#pa-dialog');
    drawFilters(); bind();
  }
  // Chiamata a ogni fotografia dello stato: rilegge il registro solo se è finita qualche richiesta.
  function update(state, isVisible) {
    if (!root) return;
    const entering = !!isVisible && !visible;
    visible = !!isVisible;
    if (!visible) { if (dlg.open) dlg.close(); if (!tip.hidden) hideTip(); return; }
    const t = state?.proxy?.totals, now = Date.now(), rej = fin(t?.rejected), rejChanged = rej !== rejected;
    rejected = rej;
    if (entering || pendingRender || rejChanged || (F.period !== 'all' && F.from == null && now - lastRender > 30000)) render();
    const key = t ? String(t.count - t.active) : null;
    if (!loading && now - lastTry >= (error ? 10000 : 2000) && (!loaded || error || key !== seenKey || now - fetchedAt > 60000)) { seenKey = key; load(); }
  }
  return { mount, update };
})();
