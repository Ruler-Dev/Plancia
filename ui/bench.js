'use strict';
// Benchmark: prepara le prove in tre passaggi, segue l'avanzamento e confronta i risultati.
// Parole: un «esercizio» è un prompt della Libreria; una «prova» è un esercizio eseguito una volta da un modello.
// Usa da app.js: api, esc, num, int, toast. Gli attributi sono data-bench (non data-action).
(() => {
  const POLL_RUN = 2000, POLL_BG = 8000, POLL_IDLE = 20000, PAGE = 40, MAX_CMP = 4, MAX_SERIES = 4, MAX_TEXT = 20000;
  const STORE = 'plancia.bench', SKILL_STORE = 'plancia.skillIds';
  const LIMITS = { repeats: [1, 20, true], maxTokens: [1, 1048576, true], temperature: [0, 2, false] };
  const MAX_JOBS = 300, MAX_PROMPTS = 50, MAX_OTHER = 20; // gli stessi limiti di server/benchmark.js
  // Profondità pronte. I token comprendono il ragionamento: sotto i 4096 codice e modelli 3D restano spesso a metà.
  const DEPTH = {
    quick: { name: 'Quick', text: 'One pass per task. Good for a first impression.', repeats: '1', maxTokens: '4096', temperature: '0.2' },
    normal: { name: 'Standard', text: 'Three passes, so you also see how much results vary.', repeats: '3', maxTokens: '8192', temperature: '0.2' },
    deep: { name: 'Thorough', text: 'Five passes and long answers. For choosing between closely matched models.', repeats: '5', maxTokens: '16384', temperature: '0.2' },
  };
  const LONG = 4096;
  // Verifica automatica: solo gli esercizi con soluzione numerica custodita dal server (server/industry.js).
  const isAuto = (p) => p.id.startsWith('lab-') && /^(verifica automatica|automat(ic|ed))/i.test(p.check);
  const isVisual = (p) => /three|3d|\bobj\b|\bstl\b|giochi|\bgam(es?|ing)\b/i.test(p.category);
  const isLong = (p) => isVisual(p) || p.id.startsWith('adv-') || /programmazione|codice|programming|coding|\bcode\b/i.test(p.category);
  const KITS = {
    industrial: { name: 'Industry and calculation', text: 'Problems with numeric answers, scored automatically.', pick: (a) => a.filter((p) => p.id.startsWith('lab-')) },
    visual: { name: '3D and games', text: 'OBJ, STL, Three.js scenes and games. View the results in a preview.', pick: (a) => a.filter(isVisual) },
    hard: { name: 'Advanced challenge', text: 'Debugging, SQL, geometry and multi-constraint scenarios.', pick: (a) => a.filter((p) => p.id.startsWith('adv-')) },
    mix: { name: 'One per category', text: 'A sample of everything for a general overview.', pick: (a) => [...new Map(a.slice().reverse().map((p) => [p.category, p])).values()].reverse() },
  };
  const VERDICTS = { ok: 'Passed', part: 'Partial', no: 'Failed' };
  const FIELD = { repeats: 'Repetitions', maxTokens: 'Maximum tokens', temperature: 'Temperature' };
  const rate = (v) => `${num(v, v < 100 ? 1 : 0)} tok/s`;
  const time = (v) => (v < 1000 ? `${int(v)} ms` : v < 60000 ? `${num(v / 1000, 1)} s` : `${Math.floor(v / 60000)} min ${Math.floor((v % 60000) / 1000)} s`);
  const METRICS = {
    score: {tab: 'Accuracy', name:'Numeric accuracy', fmt: v => num(v,1)+'%', best:1, help:'Percentage of correct fields per answer, for tasks with a numeric solution only. Invalid format = 0. Trials without automatic scoring are excluded.'},
    tokS: { tab: 'Generation', name: 'Generation speed', fmt: rate, best: 1, help: 'Tokens generated per second. Higher is better.' },
    prefillTokS: { tab: 'Prefill', name: 'Prefill speed', fmt: rate, best: 1, help: 'Prompt tokens processed per second. Higher is better; cache reuse by the engine raises this value.' },
    firstTokMs: { tab: 'First token', name: 'Time to first token', fmt: time, best: -1, help: 'Time between the request and the first part of the answer. Lower is better.' },
    ms: { tab: 'Duration', name: 'Total duration', fmt: time, best: -1, help: 'Total trial time. Lower is better, but it also depends on the length of the answer.' },
    outputTokens: { tab: 'Tokens', name: 'Output tokens', fmt: (v) => int(v), best: 0, help: 'Answer length in tokens. It does not indicate quality on its own.' },
  };

  let root = null, st = null, visible = false;
  let lib = { prompts: [], skills: [] }, libOk = false, libErr = '', libAt = 0, libBusy = false;
  let B = { running: false, progress: null, results: [], error: null }, loaded = false, benchErr = '', due = 0, inflight = 0, seq = 0;
  let starting = false, stopping = false, startedAt = 0, formErr = '', ack = '';
  let shown = PAGE, search = '', category = '', evaluation = '', lastSkillRaw = null;
  const cfg = { mode: 'active', presets: new Set(), prompts: new Set(), skills: new Set(), repeats: DEPTH.normal.repeats, maxTokens: DEPTH.normal.maxTokens, temperature: DEPTH.normal.temperature };
  const F = { run: 'latest', preset: '', prompt: '', skill: '', outcome: '' };
  let metric = 'tokS', group = 'preset';
  const picked = new Set();
  const drawn = new Map();
  let held = null, lastBusy = null;
  let pane = 'setup', duel, priorRows, priorFilter;
  const SUITES = 'plancia.suites.v1', VERDICT_STORE = 'plancia.verdicts.v1';
  let verdicts = {}, peeked = '', justDone = false;
  const seenViews = new Map(); // id del risultato -> contenuti mostrabili (le risposte salvate non cambiano)
  const live = new Map();      // anteprime montate: chiave del posto -> { box, h }

  const q = (name) => root.querySelector(`[data-part="${name}"]`);
  const ok = (v) => typeof v === 'number' && Number.isFinite(v);
  const show = (m, v) => (ok(v) ? METRICS[m].fmt(v) : '—');
  const plural = (n, one, many) => `${int(n)} ${n === 1 ? one : many}`;
  const date = (t) => new Date(t).toLocaleString('en-US', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const list = (v) => (Array.isArray(v) ? v : []);
  // Gli esiti già archiviati in italiano restano intatti: si traducono solo quando vengono mostrati.
  const CHECKS = { 'Formato JSON non valido': 'Invalid JSON format', 'Campi diversi da quelli richiesti': 'Fields differ from those requested', 'Tutti i campi corretti': 'All fields correct' };
  const checkText = (v) => (Object.hasOwn(CHECKS, v || '') ? CHECKS[v] : String(v || '').replace(/^Da rivedere · /, 'Needs review · '));

  // ---------------------------------------------------------------- memoria
  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ mode: cfg.mode, presets: [...cfg.presets], prompts: [...cfg.prompts], repeats: cfg.repeats, maxTokens: cfg.maxTokens, temperature: cfg.temperature, metric, group }));
    } catch { /* archivio non disponibile: la pagina funziona lo stesso */ }
  }
  function restore() {
    try {
      const o = JSON.parse(localStorage.getItem(STORE) || '{}');
      if (o.mode === 'multi') cfg.mode = 'multi';
      for (const k of ['presets', 'prompts']) list(o[k]).forEach((x) => cfg[k].add(String(x)));
      for (const k of Object.keys(LIMITS)) if (o[k] != null) cfg[k] = String(o[k]);
      if (Object.hasOwn(METRICS, o.metric)) metric = o.metric;
      if (o.group === 'skill') group = 'skill';
    } catch { /* preferenze illeggibili: restano i valori iniziali */ }
    try {
      const v = JSON.parse(localStorage.getItem(VERDICT_STORE) || '{}');
      for (const k of Object.keys(v || {})) if (Object.hasOwn(VERDICTS, v[k])) verdicts[k] = v[k];
    } catch { /* valutazioni illeggibili: si riparte da zero */ }
  }
  // Le skill scelte in Libreria valgono come proposta: si riprendono solo quando là cambiano.
  function takeSkills() {
    let raw = null;
    try { raw = localStorage.getItem(SKILL_STORE); } catch { return; }
    if (raw === lastSkillRaw) return;
    lastSkillRaw = raw;
    try { cfg.skills = new Set(list(JSON.parse(raw || '[]')).map(String)); } catch { cfg.skills = new Set(); }
  }

  // ---------------------------------------------------------------- disegno
  // Si riscrive solo ciò che è cambiato, mai sotto un pulsante premuto.
  function draw(name, html) {
    const el = q(name);
    if (drawn.get(name) === html) return;
    if (held && el.contains(held)) return;
    const a = document.activeElement;
    const key = a && a !== el && el.contains(a) ? a.dataset.k : null;
    const open = [...el.querySelectorAll('details[data-k]')].filter((d) => d.open).map((d) => d.dataset.k);
    const scrolls = [...el.querySelectorAll('[data-scroll]')].map((x) => [x.dataset.scroll, x.scrollTop, x.scrollLeft]);
    const top = el.scrollTop;
    el.innerHTML = html;
    drawn.set(name, html);
    el.scrollTop = top;
    const byKey = (k) => el.querySelector(`[data-k="${CSS.escape(k)}"]`);
    for (const k of open) { const d = byKey(k); if (d) d.open = true; }
    for (const [k, t, l] of scrolls) { const x = el.querySelector(`[data-scroll="${CSS.escape(k)}"]`); if (x) { x.scrollTop = t; x.scrollLeft = l; } }
    if (key) { const f = byKey(key); if (f) f.focus({ preventScroll: true }); }
  }
  function syncChecks() {
    const sets = { preset: cfg.presets, prompt: cfg.prompts, skill: cfg.skills, pick: picked };
    for (const i of root.querySelectorAll('input[data-check]')) {
      if (i.dataset.check === 'category') {
        const a = inGroup(i.value), n = a.filter((p) => cfg.prompts.has(p.id)).length;
        i.checked = n > 0 && n === a.length; i.indeterminate = n > 0 && n < a.length;
        continue;
      }
      const on = sets[i.dataset.check].has(i.value);
      if (i.checked !== on) i.checked = on;
      if (i.dataset.check === 'pick') i.disabled = !on && picked.size >= MAX_CMP;
    }
  }

  const SKELETON = `
    <header class="lab-header">
      <h2>Benchmark</h2>
      <div role="group" aria-label="Benchmark section" class="lab-nav">
        <button data-bench="pane" data-v="setup" aria-pressed="true">Set up</button>
        <button data-bench="pane" data-v="plots">Charts</button>
        <button data-bench="pane" data-v="duel">A/B comparison</button>
        <button data-bench="pane" data-v="log">History</button>
      </div>
    </header>
    <div data-part="progress"></div>
    <div data-part="setup">
    <div class="bench-setup">
      <div class="bench-form">
        <section class="card bench-step" data-step="1" aria-labelledby="bench-t1">
          <div class="bench-step-head"><span class="stepn" aria-hidden="true">1</span><div><h2 id="bench-t1">What do you want to test?</h2><p class="hint">Start with a ready-made collection, which replaces your selection, or build your own by category.</p></div><span class="bench-count" data-part="promptCount"></span></div>
          <div data-part="kits" class="bench-cards bench-kits"></div>
          <div data-part="cats"></div>
          <details class="bench-fold" data-part="single"><summary>Choose individual tasks</summary>
            <div class="row wrap bench-tools">
              <input type="search" data-in="search" placeholder="Search for a task" aria-label="Search tasks" spellcheck="false">
              <select data-in="category" aria-label="Category"><option value="">All categories</option></select>
              <select data-in="evaluation" aria-label="Scoring type"><option value="">All scoring types</option><option value="auto">Automatic</option><option value="manual">Manual</option></select>
              <button type="button" class="btn sm" data-bench="all">Select visible</button>
            </div>
            <div data-part="prompts" class="bench-list tall"></div>
          </details>
        </section>
        <section class="card bench-step" data-step="2" aria-labelledby="bench-t2">
          <div class="bench-step-head"><span class="stepn" aria-hidden="true">2</span><div><h2 id="bench-t2">Which model?</h2><p class="hint">Choose one to measure it, or several to compare them on the same tasks.</p></div></div>
          <div class="bench-cards bench-two" role="group" aria-label="Models to test">
            <button type="button" class="bench-card" data-bench="mode" data-v="active"><b>Running model</b><small>Starts immediately, without switching engines.</small></button>
            <button type="button" class="bench-card" data-bench="mode" data-v="multi"><b>Multiple queued models</b><small>Plancia loads and tests them one after another.</small></button>
          </div>
          <div data-part="targets"></div>
        </section>
        <section class="card bench-step" data-step="3" aria-labelledby="bench-t3">
          <div class="bench-step-head"><span class="stepn" aria-hidden="true">3</span><div><h2 id="bench-t3">How thorough?</h2><p class="hint">More repetitions give more reliable averages but take longer.</p></div></div>
          <div data-part="depth" class="bench-cards bench-three"></div>
          <details class="bench-fold"><summary>Adjust repetitions, tokens and temperature manually</summary>
            <div class="bench-fields">
              <label class="field"><span>Repetitions</span><input type="number" data-in="repeats" min="1" max="20" step="1"><small>1 to 20 per task.</small></label>
              <label class="field"><span>Maximum tokens</span><input type="number" data-in="maxTokens" min="1" max="1048576" step="1"><small>Includes reasoning.</small></label>
              <label class="field"><span>Temperature</span><input type="number" data-in="temperature" min="0" max="2" step="0.1"><small>0 to 2. Lower values give more consistent answers.</small></label>
            </div>
          </details>
          <details class="bench-fold"><summary><span data-part="skillCount">Add instructions (skills)</span></summary>
            <p class="hint">Optional. Selected instructions are added to every task and may affect results.</p>
            <div data-part="skills" class="bench-list"></div>
          </details>
          <details class="bench-fold"><summary>Saved configurations</summary>
            <div class="bench-saved">
              <div class="row wrap"><select data-part="suites" aria-label="Saved configurations"></select><button type="button" class="btn sm" data-bench="recall">Load</button><button type="button" class="btn ghost sm" data-bench="forget">Delete</button></div>
              <div class="row wrap"><input data-part="suiteName" maxlength="64" aria-label="New configuration name" placeholder="New configuration name"><button type="button" class="btn sm" data-bench="store">Save current</button></div>
              <small role="status" data-part="suiteInfo"></small>
            </div>
          </details>
        </section>
      </div>
      <aside class="card bench-side" aria-labelledby="bench-t4">
        <h2 id="bench-t4">Summary</h2>
        <div data-part="summary"></div>
        <div data-part="problem" role="status"></div>
        <div class="row wrap bench-run">
          <button type="button" class="btn primary" data-bench="start" data-part="start">Start benchmark</button>
          <button type="button" class="btn danger" data-bench="stop" data-part="stop" hidden>Stop</button>
        </div>
      </aside>
    </div>
    </div>
    <div data-part="reports" hidden>
    <div class="sec-head bench-results-head"><div><p class="hint">Averages include successful trials only.</p></div>
      <div class="row wrap"><button type="button" class="btn sm" data-bench="csv">Export CSV</button><button type="button" class="btn sm" data-bench="json">Export JSON</button></div></div>
    <div data-part="loading"></div>
    <div data-part="results" hidden>
      <div class="bench-filters card">
        ${[['run', 'Run'], ['preset', 'Model'], ['prompt', 'Task'], ['skill', 'Skill'], ['outcome', 'Outcome']].map(([k, n]) => `<label class="field"><span>${n}</span><select data-filter="${k}"></select></label>`).join('')}
        <button type="button" class="btn sm" data-bench="reuse" title="Copy this run’s models, tasks, skills and repetitions to Set up">Reuse this configuration</button>
      </div>
      <section data-part="duel" class="duel" hidden></section>
      <div data-part="charts" hidden>
      <div data-part="kpi" class="bench-kpi"></div>
      <section data-part="plots" class="plot-card"></section>
      <section data-part="map" class="nn-map"></section>
      <div class="row wrap between bench-measure">
        <div class="seg" role="group" aria-label="Metric shown in charts">${Object.entries(METRICS).map(([k, m]) => `<button type="button" data-bench="metric" data-v="${k}" title="${esc(m.help)}">${m.tab}</button>`).join('')}</div>
        <div class="seg" role="group" aria-label="What to compare"><button type="button" data-bench="group" data-v="preset">Compare models</button><button type="button" data-bench="group" data-v="skill">Compare skills</button></div>
      </div>
      <p class="hint" data-part="metricHelp"></p>
      <div class="bench-charts">
        <section class="card" data-part="chartSeries"></section>
        <section class="card" data-part="chartPrompts"></section>
        <section class="card bench-wide" data-part="chartTrend"></section>
      </div>
      </div>
      <div data-part="compare"></div>
      <div data-part="log" hidden>
      <section class="card"><h2>Trial history</h2><p class="hint">Select one to four trials to read answers side by side. View 3D models, scenes and pages here without leaving this tab.</p><div data-part="table"></div></section>
    </div>
    </div></div>
    <div class="tip bench-tip" data-part="tip" hidden></div>`;

  // ------------------------------------------------------- modelli e motore
  const presets = () => list(st && st.presets);
  const runner = () => (st && st.runner) || {};
  const usable = (p) => !p.disabled && !list(p.missing).length;
  const presetName = (id) => { const p = presets().find((x) => x.id === id); return p ? p.name : null; };
  const activeName = () => presetName(runner().presetId) || runner().modelId || 'unnamed model';
  const chosen = () => presets().filter((p) => cfg.presets.has(p.id) && usable(p));
  // Il server comincia dal modello già acceso, per risparmiare un caricamento.
  const queue = () => chosen().sort((a, b) => (b.id === runner().presetId) - (a.id === runner().presetId));
  const isLive = () => runner().status === 'ready' || runner().status === 'external';
  function switching() {
    if (cfg.mode !== 'multi') return false;
    const c = chosen();
    return c.length > 0 && !(c.length === 1 && runner().status === 'ready' && c[0].id === runner().presetId);
  }
  const needsAck = () => switching() && runner().status === 'ready';
  const ackKey = () => [runner().presetId, ...chosen().map((p) => p.id)].join('|');
  function toggle(b, on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }

  function renderTargets() {
    for (const b of root.querySelectorAll('[data-bench="mode"]')) toggle(b, b.dataset.v === cfg.mode);
    const r = runner();
    let h = '';
    if (!st) h = '<div class="empty">Waiting for engine status…</div>';
    else if (cfg.mode === 'active') {
      if (isLive()) h = `<div class="bench-engine"><span class="dot ${esc(r.status)}"></span><div><b>${esc(activeName())}</b><small>${r.status === 'external' ? 'Running outside Plancia.' : 'Running and ready.'} The engine will not be switched or stopped.</small></div></div>`;
      else h = `<div class="bench-engine"><span class="dot ${esc(r.status || '')}"></span><div><b>${r.status === 'starting' ? 'The model is loading' : r.status === 'stopping' ? 'The engine is stopping' : 'No model running'}</b><small>${r.status === 'starting' ? 'You can start the benchmark as soon as it is ready.' : 'Start one from the Models tab, or choose “Multiple queued models”.'}</small></div><button type="button" class="btn sm" data-bench="go" data-v="modelli" data-k="go-models">Go to Models</button></div>`;
    } else {
      h = '<div class="bench-list" data-scroll="presets">';
      h += presets().map((p) => {
        const why = p.disabled ? (typeof p.disabled === 'string' ? p.disabled : 'Configuration disabled') : list(p.missing).length ? 'Model files are missing' : '';
        const on = r.presetId === p.id && isLive();
        return `<label class="bench-opt${why ? ' off' : ''}"><input type="checkbox" data-check="preset" data-k="preset:${esc(p.id)}" value="${esc(p.id)}"${why ? ' disabled' : ''}><span><b>${esc(p.name)}</b><small>${esc(why || p.summary || '')}</small></span><span class="chips">${on ? '<span class="chip eng">running</span>' : ''}<span class="chip">${esc(p.engine || '')}</span></span></label>`;
      }).join('') || '<div class="empty">No configurations available.</div>';
      h += '</div>';
      const names = `<ol class="bench-queue">${queue().map((p) => `<li>${esc(p.name)}${r.presetId === p.id && isLive() ? ' <small>already running, so it goes first</small>' : ''}</li>`).join('')}</ol>`, any = chosen().length > 0;
      if (r.status === 'external') h += '<div class="box bench-note warn"><b>The running model is not managed by Plancia.</b> The benchmark cannot stop it to switch configurations. Choose “Running model”, or close it from the program that started it.</div>';
      else if (any && !switching()) h += '<div class="box bench-note">You chose the model that is already running, so the engine will not be switched.</div>';
      else if (any) {
        h += `<div class="box bench-note warn"><b>The benchmark will switch engines.</b> ${needsAck() ? `<b>${esc(activeName())}</b> is running now and will be stopped to make room for the others.` : ''} Each load may take several minutes, and the last model stays running at the end.<h4>${chosen().length > 1 ? 'Queue order' : 'Model to start'}</h4>${names}`;
        if (needsAck()) h += '<label class="bench-ack"><input type="checkbox" data-ack data-k="ack"> <span>I understand: connected programs will lose access to the current model during the trials.</span></label>';
        h += '</div>';
      }
    }
    draw('targets', h);
    const a = root.querySelector('[data-ack]');
    if (a) a.checked = ack === ackKey();
  }

  // -------------------------------------------------------- prompt e skill
  function visiblePrompts() {
    const s = search.trim().toLocaleLowerCase('en-US');
    return lib.prompts.filter((p) => (!category || p.category === category) && (!evaluation || isAuto(p) === (evaluation === 'auto')) && (!s || `${p.name} ${p.category} ${p.text}`.toLocaleLowerCase('en-US').includes(s)));
  }
  const libProblem = (empty) => (libErr ? `<div class="badline">Library unavailable: ${esc(libErr)}</div><div><button type="button" class="btn sm" data-bench="reload" data-k="reload">Try again</button></div>` : libOk ? `<div class="empty"><p>${empty}</p><button type="button" class="btn sm" data-bench="go" data-v="libreria" data-k="go-lib">Open Library</button></div>` : '<div class="empty">Loading library…</div>');
  const option = (kind, o) => `<label class="bench-opt"><input type="checkbox" data-check="${kind}" data-k="${kind}:${esc(o.id)}" value="${esc(o.id)}"><span><b>${esc(o.name)}</b><small class="bench-clip">${esc(o.text.slice(0, 220))}</small></span><span class="chips">${kind === 'prompt' ? `<span class="chip${isAuto(o) ? ' eng' : ''}">${isAuto(o) ? 'automatic' : 'manual'}</span>` : ''}${o.category ? `<span class="chip bench-chip-cat">${esc(o.category)}</span>` : ''}</span></label>`;
  // Una categoria con esercizi dei due tipi compare in entrambi i gruppi: la chiave li distingue.
  const groupKey = (p) => (isAuto(p) ? 'auto|' : 'manual|') + p.category;
  const inGroup = (key) => lib.prompts.filter((p) => groupKey(p) === key);
  const sameSet = (a, set) => a.length > 0 && a.length === set.size && a.every((p) => set.has(p.id));
  function renderKits() {
    const sel = new Set(selPrompts().map((p) => p.id));
    draw('kits', Object.entries(KITS).map(([k, kit]) => {
      const a = kit.pick(lib.prompts);
      if (!a.length && k !== 'industrial') return '';
      return `<button type="button" class="bench-card" data-bench="${k === 'industrial' ? k : 'kit'}" data-v="${k}" data-k="kit:${k}" aria-pressed="${sameSet(a, sel)}"${a.length ? '' : ' disabled'}><b>${kit.name}</b><small>${kit.text}</small><span class="bench-num">${plural(a.length, 'task', 'tasks')}</span></button>`;
    }).join(''));
    const all = [...groups(lib.prompts, groupKey)].sort((a, b) => a[0].localeCompare(b[0], 'en-US'));
    const block = (type, title, text) => {
      const a = all.filter(([k]) => k.startsWith(type + '|'));
      return a.length ? `<div class="bench-group"><h3>${title}</h3><p class="hint">${text}</p><div class="bench-cats">${a.map(([key, list]) => {
        const name = key.slice(type.length + 1), n = list.filter((p) => sel.has(p.id)).length;
        return `<div class="bench-cat${n ? ' some' : ''}"><label><input type="checkbox" data-check="category" data-k="cat:${esc(key)}" value="${esc(key)}"><span><b>${esc(name)}</b><small>${n ? `${int(n)} of ${int(list.length)} selected` : plural(list.length, 'task', 'tasks')}</small></span></label><button type="button" class="btn ghost sm" data-bench="browse" data-v="${esc(key)}" data-k="see:${esc(key)}" aria-label="View tasks in ${esc(name)}">View</button></div>`;
      }).join('')}</div></div>` : '';
    };
    draw('cats', block('auto', 'Automatic scoring', 'Plancia checks the numbers and assigns a score from 0 to 100.')
      + block('manual', 'Manual scoring', 'Read the answer or view its preview, then use the checklist beside it to give your verdict.'));
  }
  function renderLibrary() {
    renderKits();
    draw('prompts', !lib.prompts.length ? libProblem('The Library contains no tasks.') : visiblePrompts().map((p) => option('prompt', p)).join('') || '<div class="empty">No tasks match your search.</div>');
    draw('skills', !lib.skills.length ? libProblem('There are no saved skills.') : lib.skills.map((p) => option('skill', p)).join(''));
    const cats = [...new Set(lib.prompts.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en-US'));
    setOptions(root.querySelector('[data-in="category"]'), [['', 'All categories'], ...cats.map((c) => [c, c])], category);
    const ev = root.querySelector('[data-in="evaluation"]');
    if (ev.value !== evaluation) ev.value = evaluation;
  }
  function setOptions(sel, opts, value) {
    const html = opts.map(([v, n]) => `<option value="${esc(v)}">${esc(n)}</option>`).join('');
    if (sel.benchHtml !== html) {
      if (document.activeElement === sel && sel.benchHtml) return; // menu forse aperto: si aggiorna dopo
      sel.innerHTML = html; sel.benchHtml = html;
    }
    if (sel.value !== value) sel.value = value;
  }
  async function loadLibrary() {
    if (libBusy) return;
    libBusy = true; libAt = Date.now();
    try {
      const r = await api('/api/library');
      const clean = (a) => list(a).filter((x) => x && x.id != null).map((x) => ({ id: String(x.id), name: String(x.name || 'Untitled'), text: String(x.text || ''), category: String(x.category || 'Uncategorized'), check: String(x.check || '') }));
      lib = { prompts: clean(r.prompts), skills: clean(r.skills) };
      libOk = true; libErr = '';
      if (category && !lib.prompts.some((p) => p.category === category)) category = '';
    } catch (e) { libErr = e.message; }
    libBusy = false;
    renderForm(); renderResults();
  }

  // ---------------------------------------------------- riepilogo e avvio
  const selPrompts = () => lib.prompts.filter((p) => cfg.prompts.has(p.id));
  const selSkills = () => lib.skills.filter((p) => cfg.skills.has(p.id));
  function value(k) {
    const [lo, hi, whole] = LIMITS[k], s = String(cfg[k]).trim(), v = Number(s);
    return s === '' || !Number.isFinite(v) || v < lo || v > hi || (whole && !Number.isInteger(v)) ? null : v;
  }
  const activeRequests = () => (st && st.proxy && st.proxy.totals && st.proxy.totals.active) || 0;
  function selectionIssue() {
    const np = selPrompts().length, nm = cfg.mode === 'multi' ? chosen().length : 1;
    if (!np) return 'Choose at least one task in step 1.';
    if (np > MAX_PROMPTS) return `You selected ${int(np)} tasks; the maximum is ${MAX_PROMPTS} at a time. Remove some categories.`;
    if (selSkills().length > MAX_OTHER || nm > MAX_OTHER) return `You can choose up to ${MAX_OTHER} skills and ${MAX_OTHER} configurations at a time.`;
    for (const k of Object.keys(LIMITS)) if (value(k) == null) return `${FIELD[k]}: enter a ${LIMITS[k][2] ? 'whole number' : 'value'} from ${num(LIMITS[k][0])} to ${num(LIMITS[k][1])}.`;
    if (np * nm * value('repeats') > MAX_JOBS) return `This would run ${int(np * nm * value('repeats'))} trials; the maximum is ${MAX_JOBS}. Reduce the number of tasks, models or repetitions.`;
    return '';
  }
  function problem() {
    const r = runner();
    if (benchErr && !loaded) return `Benchmark service unavailable: ${benchErr}`;
    if (!st || !loaded) return 'Waiting for Plancia’s status…';
    if (B.running) return 'A benchmark is already running. You can prepare the next one while you wait.';
    if (r.status === 'starting' || r.status === 'stopping') return 'Wait for the engine to finish starting or stopping.';
    if (!selPrompts().length) return selectionIssue();
    if (cfg.mode === 'active' && !isLive()) return 'Start a model, or choose multiple queued models in step 2.';
    if (cfg.mode === 'multi' && r.status === 'external') return 'With an external engine, you can only test the model that is already running.';
    if (cfg.mode === 'multi' && !chosen().length) return 'Choose at least one model to queue in step 2.';
    const issue=selectionIssue();
    if(issue)return issue;
    if (activeRequests() > 0) return `${activeRequests() === 1 ? 'The model is handling 1 request' : `The model is handling ${int(activeRequests())} requests`}. You can start the benchmark once the model is idle.`;
    if (needsAck() && ack !== ackKey()) return 'Confirm the engine switch in step 2.';
    return '';
  }
  // Stima solo se ogni combinazione è già stata misurata con le stesse skill.
  function estimate() {
    const ids = cfg.mode === 'multi' ? chosen().map((p) => p.id) : [runner().presetId];
    const n = value('repeats'), skills = selSkills().map((x) => x.id).sort().join('+');
    if (!n || !ids[0]) return null;
    let sum = 0;
    for (const id of ids) for (const p of selPrompts()) {
      const s = stats(B.results.filter((r) => r.presetId === id && r.promptId === p.id && skillKey(r) === skills), 'ms');
      if (!s.n) return null;
      sum += s.mean * n;
    }
    return sum || null;
  }
  function renderSummary() {
    for (const k of Object.keys(LIMITS)) {
      const i = root.querySelector(`[data-in="${k}"]`);
      if (document.activeElement !== i && i.value !== cfg[k]) i.value = cfg[k];
      i.setAttribute('aria-invalid', String(value(k) == null));
    }
    const m = cfg.mode === 'multi' ? chosen().length : isLive() ? 1 : 0, p = selPrompts().length, n = value('repeats') || 0, sk = selSkills().length;
    const est = estimate(), jobs = m * p * n, chosenPrompts = selPrompts(), auto = chosenPrompts.filter(isAuto).length;
    const depth = Object.keys(DEPTH).find((k) => Object.keys(LIMITS).every((f) => Number(cfg[f]) === Number(DEPTH[k][f])));
    const valid = Object.keys(LIMITS).every((k) => value(k) != null);
    draw('promptCount', `<b>${int(p)}</b> of ${int(lib.prompts.length)} selected${p ? ' <button type="button" class="btn ghost sm" data-bench="none" data-k="none">Clear</button>' : ''}`);
    q('skillCount').textContent = sk ? `Instructions added: ${plural(sk, 'skill', 'skills')}` : 'Add instructions (skills)';
    draw('depth', Object.entries(DEPTH).map(([k, d]) => `<button type="button" class="bench-card" data-bench="depth" data-v="${k}" data-k="depth:${k}" aria-pressed="${k === depth}"><b>${d.name}</b><small>${d.text}</small><span class="bench-num">${plural(+d.repeats, 'repetition', 'repetitions')}${m * p ? `, ${plural(m * p * d.repeats, 'trial', 'trials')}` : ''}</span></button>`).join('')
      + (depth ? '' : `<p class="hint bench-custom">Custom settings: ${valid ? `${plural(n, 'repetition', 'repetitions')}, ${int(value('maxTokens'))} tokens, temperature ${num(value('temperature'), 2)}` : 'one or more values are invalid'}.</p>`));
    const step = (i, done, title, main, sub) => {
      root.querySelector(`[data-step="${i}"]`).classList.toggle('done', done);
      return `<li class="${done ? 'done' : ''}"><button type="button" data-bench="jump" data-v="${i}" data-k="jump:${i}"><span class="stepn" aria-hidden="true">${done ? '✓' : i}</span><span><small>${title}${done ? '' : ', incomplete'}</small><b>${main}</b>${sub ? `<small>${sub}</small>` : ''}</span></button></li>`;
    };
    const names = cfg.mode === 'multi' ? queue().map((x) => x.name) : isLive() ? [activeName()] : [];
    const tight = valid && value('maxTokens') < LONG && chosenPrompts.some(isLong);
    draw('summary', `<ol class="bench-recap">${step(1, p > 0 && p <= MAX_PROMPTS, 'Tasks', p ? plural(p, 'task', 'tasks') : 'None selected', p ? [auto ? `${int(auto)} scored automatically` : '', p - auto ? `${int(p - auto)} to score manually` : ''].filter(Boolean).join(', ') : '')}${step(2, m > 0, 'Models', names.length > 1 ? `${int(names.length)} queued` : names.length ? esc(names[0]) : cfg.mode === 'multi' ? 'None queued' : 'None running', names.length > 1 ? esc(names.join(', then ')) : '')}${step(3, valid, 'Execution', depth ? DEPTH[depth].name : 'Custom', valid ? `${plural(n, 'repetition', 'repetitions')}, up to ${int(value('maxTokens'))} tokens${sk ? `, ${plural(sk, 'skill', 'skills')}` : ''}` : '')}</ol>
      <div class="bench-total"><b>${int(jobs)}</b><span>${jobs === 1 ? 'trial' : 'trials'}</span>${jobs ? `<small>${plural(p, 'task', 'tasks')} × ${plural(m, 'model', 'models')} × ${plural(n, 'repetition', 'repetitions')}</small>` : ''}${est ? `<small>About ${esc(time(est))} based on your history, excluding model loading.</small>` : jobs ? '<small>A time estimate will be available after the first run.</small>' : ''}</div>
      ${tight ? `<div class="box bench-note warn">With ${int(value('maxTokens'))} tokens, code and 3D models may be cut off. <button type="button" class="btn sm" data-bench="tokens" data-k="tokens">Increase to ${int(+DEPTH.normal.maxTokens)}</button></div>` : ''}`);
    const why = problem();
    draw('problem', formErr ? `<div class="badline">Could not start: ${esc(formErr)}</div>` : why ? `<p class="hint">${esc(why)}</p>` : '');
    const b = q('start'), s = q('stop');
    b.disabled = starting || !!why;
    b.textContent = starting ? 'Starting…' : jobs && !why ? `Start ${plural(jobs, 'trial', 'trials')}` : 'Start benchmark';
    s.hidden = !B.running;
    s.disabled = stopping;
    s.textContent = stopping ? 'Stopping…' : 'Stop';
  }
  function renderForm() { renderTargets(); renderLibrary(); syncChecks(); renderSummary(); }

  async function start() {
    if (starting || problem()) return renderSummary();
    starting = true; formErr = ''; renderSummary();
    const body = {
      presetIds: cfg.mode === 'multi' ? chosen().map((p) => p.id) : [], promptIds: selPrompts().map((p) => p.id), skillIds: selSkills().map((p) => p.id),
      repeats: value('repeats'), maxTokens: value('maxTokens'), temperature: value('temperature'),
    };
    const total = Math.max(1, body.presetIds.length) * body.promptIds.length * body.repeats;
    try {
      await api('/api/bench/start', body);
      seq++; inflight = 0; // una lettura partita prima dell'avvio non vale più
      startedAt = Date.now(); stopping = false; ack = ''; due = 0;
      B = { ...B, running: true, error: null, progress: { done: 0, total, label: 'Preparing the first trial' } };
      justDone = false;
      window.PlanciaPlots.suspend(); previews();
      toast('Benchmark started');
    } catch (e) { formErr = e.message; }
    starting = false;
    renderForm(); renderProgress(); poll();
  }
  async function stop() {
    if (stopping || !B.running) return;
    stopping = true; renderProgress(); renderSummary();
    try { await api('/api/bench/stop', {}); } catch (e) { stopping = false; toast(e.message, true); }
    due = 0; renderProgress(); renderSummary(); poll();
  }

  // ---------------------------------------------------------- avanzamento
  async function poll() {
    if (inflight || Date.now() < due) return;
    const my = ++seq;
    inflight = my;
    try {
      const r = await api('/api/bench');
      if (my !== seq) return;
      const was = B.running;
      B = { running: !!r.running, progress: r.progress || null, results: list(r.results), error: r.error || null };
      loaded = true; benchErr = '';
      if (was && !B.running) finished();
      if (!B.running) { startedAt = 0; stopping = false; }
    } catch (e) {
      if (my !== seq) return;
      benchErr = e.message;
    } finally { if (inflight === my) inflight = 0; }
    due = Date.now() + (B.running ? (visible ? POLL_RUN : POLL_BG) : POLL_IDLE);
    renderProgress(); renderSummary(); renderResults();
  }
  // Il server segnala un errore anche quando la coda è arrivata in fondo ma qualche prova è fallita.
  const completed = () => !!B.progress && B.progress.total > 0 && B.progress.done >= B.progress.total;
  function finished() {
    const label = (B.progress && B.progress.label) || '';
    justDone = B.results.length > 0;
    if (stopping || /^(interrotto|interrupted|stopped|cancell?ed)$/i.test(label)) toast('Benchmark stopped. Completed trials remain in the history.');
    else if (B.error) toast(`${completed() ? 'Benchmark finished with errors' : 'Benchmark stopped'}: ${B.error}`, true);
    else toast('Benchmark finished');
  }
  function renderProgress() {
    let h = '';
    if (benchErr && loaded) h += `<div class="box bench-note warn">Could not refresh the benchmark: ${esc(benchErr)}. Showing the most recent data received.</div>`;
    if (B.running) {
      const p = B.progress || {}, total = p.total || 0, done = Math.min(p.done || 0, total), pct = total ? Math.floor(done / total * 100) : 0;
      // Con almeno una prova conclusa, il risultato più recente appartiene all'esecuzione in corso.
      const cur = done && B.results[0] ? B.results.filter((r) => r.runId === B.results[0].runId) : [], bad = cur.filter((r) => r.error).length;
      h += `<section class="card bench-progress" aria-label="Benchmark in progress"><div class="row between wrap"><div class="bench-now"><h3>${stopping ? 'Stopping benchmark' : 'Benchmark in progress'}</h3><p>${esc(p.label || 'Preparing')}</p></div><div class="row"><b class="pct">${pct}%</b><button type="button" class="btn danger" data-bench="stop" data-k="stop"${stopping ? ' disabled' : ''}>${stopping ? 'Stopping…' : 'Stop'}</button></div></div>
        ${p.models > 1 ? '<div class="nn-queue">'+list(p.queue).map((name,i)=>'<span class="'+(i+1===p.modelIndex?'now':i+1<p.modelIndex?'done':'')+'">'+(i+1)+' · '+esc(name)+'</span>').join('')+'</div>' : ''}
        <div class="bar big" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
        <div class="row wrap bench-live"><span>${int(done)} of ${plural(total, 'trial', 'trials')}</span>${startedAt ? `<span>Running for ${esc(time(Math.max(1000, Math.floor((Date.now() - startedAt) / 1000) * 1000)))}</span>` : ''}${done ? `<span class="${bad ? 'bench-bad' : ''}">${bad ? plural(bad, 'error', 'errors') : 'No errors'}</span>` : ''}<span>Chat is paused until the benchmark ends.</span></div>
        ${cur.length ? `<ul class="bench-recent">${cur.slice(0, 3).map((r) => `<li><b>${esc(r.promptName || 'Prompt')}</b><span>${esc(seriesName(r, 'preset'))}</span><span class="${r.error ? 'bench-bad' : ''}">${r.error ? `Error: ${esc(String(r.error).slice(0, 160))}` : esc(`${show('tokS', r.tokS)} in ${show('ms', r.ms)}`)}</span></li>`).join('')}</ul>` : ''}</section>`;
    } else if (B.error) h += `<div class="box bench-note bad" role="alert"><b>${completed() ? 'The last benchmark finished with errors.' : 'The last benchmark stopped.'}</b> ${esc(B.error)}</div>`;
    if (!B.running && justDone && pane === 'setup') h += '<div class="box bench-note bench-finished"><b>The answers are ready.</b> View the metrics in the charts, or read and score the answers in the history.<div class="row wrap"><button type="button" class="btn primary" data-bench="pane" data-v="plots" data-k="done:plots">Open charts</button><button type="button" class="btn" data-bench="pane" data-v="log" data-k="done:log">Read answers</button></div></div>';
    draw('progress', h);
  }

  // -------------------------------------------------------------- risultati
  const skillKey = (r) => list(r.skillIds).map(String).sort().join('+');
  const skillName = (id) => (lib.skills.find((x) => x.id === id) || {}).name || id;
  const seriesId = (r, g = group) => (g === 'skill' ? skillKey(r) : String(r.presetId || r.model || ''));
  function seriesName(r, g = group) {
    if (g === 'skill') return list(r.skillIds).map((x) => skillName(String(x))).sort().join(' + ') || 'No skills';
    return String(presetName(r.presetId) || r.presetName || r.model || r.presetId || 'Unspecified model');
  }
  const promptKey = (r) => String(r.promptId || r.promptName || '');
  function stats(rows, m) {
    const v = rows.filter((r) => !r.error && ok(r[m])).map((r) => r[m]);
    return v.length ? { n: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, min: Math.min(...v), max: Math.max(...v) } : { n: 0, mean: 0, min: 0, max: 0 };
  }
  function groups(rows, key) {
    const m = new Map();
    for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    return m;
  }
  const runRows = () => {
    if (F.run === 'all') return B.results;
    const id = F.run === 'latest' ? String(B.results[0] && B.results[0].runId) : F.run;
    return B.results.filter((r) => String(r.runId) === id);
  };
  const filtered = (rows) => rows.filter((r) => (!F.preset || seriesId(r, 'preset') === F.preset) && (!F.prompt || promptKey(r) === F.prompt)
    && (!F.skill || (F.skill === 'none' ? !list(r.skillIds).length : list(r.skillIds).map(String).includes(F.skill.slice(3))))
    && (!F.outcome || (F.outcome === 'todo' ? needsVerdict(r) : F.outcome === 'view' ? !!viewOf(r) : (F.outcome === 'bad') === !!r.error)));
  const needsVerdict = (r) => !r.error && !ok(r.score) && !verdicts[r.id];
  // Che cosa si può guardare in una risposta: solo riconoscimento del testo, nessuna esecuzione.
  function viewOf(r) {
    const id = String(r.id);
    if (!seenViews.has(id)) {
      const a = r.text && window.PlanciaViewer && window.PlanciaViewer.scan ? window.PlanciaViewer.scan(r.text) : [];
      seenViews.set(id, a.length ? { name: a[0].name, label: a[0].is3d ? '3D preview' : 'Preview' } : null);
    }
    return seenViews.get(id);
  }
  // Ogni [data-preview] nella pagina visibile riceve la sua anteprima. Dopo un ridisegno i modelli
  // si rimettono al loro posto; il codice in esecuzione si ferma e non riparte mai da solo.
  function previews() {
    const busy = B.running || !!(st && st.benchBusy), places = new Map();
    for (const el of root.querySelectorAll('[data-preview]')) if (!el.closest('[hidden]')) places.set(el.dataset.preview, el);
    for (const [k, x] of live) if (busy || !places.has(k)) { x.h.destroy(); x.box.remove(); live.delete(k); }
    for (const [k, el] of places) {
      if (busy) { if (!el.firstChild) el.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: 'Previews are unavailable until the benchmark ends so they do not skew the measurements.' })); continue; }
      let x = live.get(k);
      if (x && x.box.parentNode === el) continue;
      if (!x) {
        const r = find(k.slice(2)), box = document.createElement('div'), h = r && window.PlanciaViewer.embed(box, String(r.text), `${r.promptName || 'Benchmark'}, ${seriesName(r, 'preset')}`);
        if (!h) continue;
        live.set(k, x = { box, h });
      } else x.h.halt();
      el.replaceChildren(x.box);
      x.h.show(visible && !document.hidden);
    }
  }
  const showPreviews = () => { for (const x of live.values()) x.h.show(visible && !document.hidden); };
  function syncVerdicts() { for (const b of root.querySelectorAll('[data-bench="verdict"]')) toggle(b, verdicts[b.dataset.id] === b.dataset.v); }
  // Il colore segue la serie, non la classifica: i filtri non lo cambiano. Oltre le quattro, colore neutro.
  function slots(rows) {
    const m = new Map();
    for (let i = rows.length - 1; i >= 0; i--) { const k = seriesId(rows[i]); if (!m.has(k)) m.set(k, m.size < MAX_SERIES ? m.size + 1 : 0); }
    return m;
  }
  const tipAttr = (lines) => `data-tip="${esc(lines.join('\n'))}"`;

  function renderFilters() {
    const runs = [...groups(B.results, (r) => String(r.runId))];
    const uniq = (key, name) => [...new Map(B.results.map((r) => [key(r), name(r)]))].sort((a, b) => a[1].localeCompare(b[1], 'en-US'));
    const opts = {
      run: [['latest', 'Latest run'], ['all', 'All runs'], ...runs.map(([id, a]) => [id, `${date(a[a.length - 1].at)}, ${plural(a.length, 'trial', 'trials')}`])],
      preset: [['', 'All'], ...uniq((r) => seriesId(r, 'preset'), (r) => seriesName(r, 'preset'))],
      prompt: [['', 'All'], ...uniq(promptKey, (r) => String(r.promptName || 'Untitled'))],
      skill: [['', 'All'], ['none', 'No skills'], ...[...new Set(B.results.flatMap((r) => list(r.skillIds).map(String)))].map((id) => ['id:' + id, skillName(id)])],
      outcome: [['', 'All'], ['ok', 'Completed'], ['bad', 'With errors'], ['todo', 'Needs manual scoring'], ['view', 'With preview']],
    };
    for (const k of Object.keys(opts)) {
      if (!opts[k].some(([v]) => v === F[k])) F[k] = k === 'run' ? 'latest' : '';
      setOptions(root.querySelector(`[data-filter="${k}"]`), opts[k], F[k]);
    }
    root.querySelector('[data-bench="reuse"]').disabled = F.run === 'all';
  }

  const pc = (v, max) => (max ? v / max * 100 : 0).toFixed(2);
  function barRow(x, s, max, head) {
    const F1 = METRICS[metric].fmt, name = `<span class="bench-name" title="${esc(x.name)}">${esc(x.name)}</span>`;
    if (!s.n) return `<div class="bench-bar">${name}<span class="hintline">no data</span></div>`;
    const tip = [head, `Average ${F1(s.mean)}`, `${F1(s.min)} to ${F1(s.max)}`, plural(s.n, 'trial', 'trials')];
    const range = s.max > s.min ? `<i class="bench-range" style="left:${pc(s.min, max)}%;width:${pc(s.max - s.min, max)}%"></i>` : '';
    return `<div class="bench-bar" tabindex="0" role="img" aria-label="${esc(tip.join(', '))}" data-k="bar:${esc(head)}" ${tipAttr(tip)}>${name}<span class="bench-track"><i class="bench-fill s${x.slot}" style="width:${pc(s.mean, max)}%"></i>${range}</span><span class="bench-val">${esc(F1(s.mean))}</span></div>`;
  }
  const legend = (ser) => `<div class="bench-legend">${ser.map((x) => `<span><i class="s${x.slot}"></i>${esc(x.name)}</span>`).join('')}</div>`;

  function renderCharts(rows, slot) {
    const M = METRICS[metric], order = [...slot.keys()];
    const series = [...groups(rows, (r) => seriesId(r))].map(([id, a]) => ({ id, name: seriesName(a[0]), slot: slot.get(id) || 0, s: stats(a, metric) })).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const ranked = [...series].sort((a, b) => (b.s.n ? 1 : 0) - (a.s.n ? 1 : 0) || (M.best < 0 ? a.s.mean - b.s.mean : b.s.mean - a.s.mean));
    const maxS = Math.max(0, ...series.map((x) => x.s.max)), any = series.some((x) => x.s.n);
    const none = '<div class="empty">No measurements match these filters.</div>';
    draw('chartSeries', `<h3>${M.name} by ${group === 'skill' ? 'skill' : 'model'}</h3><p class="hint">Average across trials. The thin line spans the minimum and maximum.</p>${any ? `<div class="bench-bars">${ranked.map((x) => barRow(x, x.s, maxS, x.name)).join('')}</div>` : none}`);

    const vis = series.filter((x) => x.slot);
    const prompts = [...groups(rows, promptKey).values()].map((a) => ({ name: String(a[0].promptName || 'Untitled'), by: groups(a, (r) => seriesId(r)) })).sort((a, b) => a.name.localeCompare(b.name, 'en-US'));
    for (const p of prompts) p.s = new Map(series.map((x) => [x.id, stats(p.by.get(x.id) || [], metric)]));
    const maxP = Math.max(0, ...prompts.flatMap((p) => vis.map((x) => p.s.get(x.id).max)));
    let h = `<h3>${M.name} by task</h3>`;
    if (!any) h += none;
    else {
      h += vis.length > 1 ? legend(vis) : `<p class="hint">${esc(vis[0] ? vis[0].name : '')}</p>`;
      h += `<div class="bench-bars by-prompt" data-scroll="prompts">${prompts.slice(0, 12).map((p) => `<div><h4>${esc(p.name)}</h4>${vis.map((x) => barRow(x, p.s.get(x.id), maxP, `${p.name}, ${x.name}`)).join('')}</div>`).join('')}</div>`;
      if (prompts.length > 12 || series.length > vis.length) h += '<p class="hint">The chart shows up to 12 tasks and 4 series. The table includes them all.</p>';
      h += `<details data-k="matrix"><summary>Comparison table</summary><div class="scroll-x" data-scroll="matrix"><table><thead><tr><th scope="col">Task</th>${series.map((x) => `<th scope="col" class="num">${esc(x.name)}</th>`).join('')}</tr></thead><tbody>${prompts.map((p) => {
        const v = [...p.s.values()].filter((s) => s.n).map((s) => s.mean), best = M.best && new Set(v).size > 1 ? (M.best > 0 ? Math.max(...v) : Math.min(...v)) : null;
        return `<tr><th scope="row">${esc(p.name)}</th>${series.map((x) => {
          const s = p.s.get(x.id), bad = (p.by.get(x.id) || []).filter((r) => r.error).length;
          return `<td class="num">${s.n ? esc(M.fmt(s.mean)) : '—'}<small>${s.n && s.mean === best ? `<b class="bench-best">${M.best > 0 ? 'highest' : 'lowest'} average</b>, ` : ''}${plural(s.n, 'trial', 'trials')}${bad ? `, ${plural(bad, 'error', 'errors')}` : ''}</small></td>`;
        }).join('')}</tr>`;
      }).join('')}</tbody></table></div></details>`;
    }
    draw('chartPrompts', h);
  }

  // Andamento fra esecuzioni: guarda tutto lo storico, con gli altri filtri attivi.
  function renderTrend(slot) {
    const M = METRICS[metric];
    const runs = [...groups(filtered(B.results), (r) => String(r.runId))].map(([id, a]) => ({ id, a, at: Math.min(...a.map((r) => r.at)) })).sort((a, b) => a.at - b.at).slice(-20);
    const rows = runs.flatMap((r) => r.a).sort((a, b) => b.at - a.at);
    // Serie assenti dall'esecuzione mostrata: prendono i colori rimasti liberi.
    slot = new Map(slot);
    for (const k of slots(rows).keys()) if (!slot.has(k)) { const used = new Set(slot.values()); slot.set(k, [1, 2, 3, 4].find((n) => !used.has(n)) || 0); }
    const by = groups(rows, (r) => seriesId(r));
    const ser = [...by].filter(([id]) => slot.get(id)).map(([id, a]) => ({ slot: slot.get(id), name: seriesName(a[0]), pts: runs.map((r) => stats(r.a.filter((x) => seriesId(x) === id), metric)) })).filter((s) => s.pts.some((p) => p.n)).sort((a, b) => a.slot - b.slot);
    const head = `<h3>${M.name} over time</h3><p class="hint">Average per run, oldest to newest (last 20). For a fair comparison, filter by a single task.${by.size > ser.length ? ' Up to 4 series are shown.' : ''}</p>`;
    if (runs.length < 2 || !ser.length) return draw('chartTrend', head + '<div class="empty">At least two runs with measurements are needed to show a trend.</div>');
    const W = Math.max(260, Math.round(q('chartTrend').clientWidth - 32) || 600), H = 210, L = 78, R = 16, T = 12, D = 26;
    const peak = Math.max(...ser.flatMap((s) => s.pts.map((p) => p.mean)), 1e-9), e = 10 ** Math.floor(Math.log10(peak)), max = [1, 2, 4, 6, 8, 10].map((x) => x * e).find((x) => x >= peak) || 10 * e;
    const step = (W - L - R) / (runs.length - 1), x = (i) => L + i * step, y = (v) => T + (1 - v / max) * (H - T - D);
    let s = [0, 0.5, 1].map((f) => `<line class="bench-grid" x1="${L}" x2="${W - R}" y1="${y(max * f)}" y2="${y(max * f)}"/><text x="${L - 10}" y="${y(max * f) + 4}" text-anchor="end">${esc(M.fmt(max * f))}</text>`).join('');
    s += `<text x="${L}" y="${H - 5}">${esc(date(runs[0].at))}</text><text x="${W - R}" y="${H - 5}" text-anchor="end">${esc(date(runs[runs.length - 1].at))}</text>`;
    for (const a of ser) {
      const pts = a.pts.map((p, i) => (p.n ? [x(i).toFixed(1), y(p.mean).toFixed(1)] : null)).filter(Boolean);
      s += `<polyline class="bench-line s${a.slot}" points="${pts.map((p) => p.join(',')).join(' ')}"/>${pts.map((p) => `<circle class="bench-dot s${a.slot}" cx="${p[0]}" cy="${p[1]}" r="5"/>`).join('')}`;
    }
    s += runs.map((r, i) => {
      const tip = [date(r.at), ...ser.filter((a) => a.pts[i].n).map((a) => `${a.name}: ${M.fmt(a.pts[i].mean)}`)], l = Math.max(L - 12, x(i) - step / 2), r2 = Math.min(W, x(i) + step / 2);
      return `<rect class="bench-hit" tabindex="0" role="img" aria-label="${esc(tip.join(', '))}" data-k="run:${esc(r.id)}" ${tipAttr(tip)} x="${l.toFixed(1)}" y="${T}" width="${(r2 - l).toFixed(1)}" height="${H - T - D}"/>`;
    }).join('');
    draw('chartTrend', `${head}${legend(ser)}<svg class="bench-trend" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(M.name)} over the last ${runs.length} runs">${s}</svg>`);
  }

  function renderTable(rows) {
    const page = rows.slice(0, shown), open = (r) => peeked === String(r.id) && viewOf(r);
    draw('table', rows.length ? `<div class="scroll-x" data-scroll="table"><table class="bench-table"><thead><tr><th scope="col"><span class="bench-sr">Compare</span></th><th scope="col">When</th><th scope="col">Task</th><th scope="col">Model</th><th scope="col" class="num">Trial</th><th scope="col" class="num">Generation</th><th scope="col" class="num">Prefill</th><th scope="col" class="num">First token</th><th scope="col" class="num">Duration</th><th scope="col" class="num">Tokens</th><th scope="col">Outcome</th><th scope="col"><span class="bench-sr">Actions</span></th></tr></thead><tbody>${page.map((r) => `<tr>
      <td><input type="checkbox" data-check="pick" data-k="pick:${esc(r.id)}" value="${esc(r.id)}" aria-label="Compare ${esc(r.promptName || 'trial')} from ${esc(date(r.at))}"></td><td>${esc(date(r.at))}</td>
      <td class="bench-wrap"><b>${esc(r.promptName || 'Untitled')}</b>${list(r.skillIds).length ? `<small>${esc(seriesName(r, 'skill'))}</small>` : ''}</td><td class="bench-wrap">${esc(seriesName(r, 'preset'))}</td>
      <td class="num">${ok(r.iteration) ? int(r.iteration) : '—'}</td>${['tokS', 'prefillTokS', 'firstTokMs', 'ms', 'outputTokens'].map((m) => `<td class="num">${esc(show(m, r[m]))}</td>`).join('')}
      <td class="bench-wrap${r.error ? ' bench-bad' : ''}">${r.error ? `<b>Error</b><small title="${esc(r.error)}">${esc(String(r.error).slice(0, 180))}</small>` : (ok(r.score) ? '<b>'+esc(show('score',r.score))+'</b><small>'+esc(checkText(r.check))+'</small>' : verdicts[r.id] ? `<b>${VERDICTS[verdicts[r.id]]}</b><small>scored manually</small>` : 'Completed<small>needs scoring</small>')}</td>
      <td><div class="row bench-acts">${viewOf(r) ? `<button type="button" class="btn sm" data-bench="peek" data-id="${esc(r.id)}" data-k="peek:${esc(r.id)}" aria-expanded="${!!open(r)}">${open(r) ? 'Close' : viewOf(r).label}</button>` : ''}<button type="button" class="btn ghost sm" data-bench="read" data-id="${esc(r.id)}" data-k="read:${esc(r.id)}"${r.text || r.error ? '' : ' disabled title="No saved answer"'}>Read</button></div></td></tr>${open(r) ? `<tr class="bench-peek"><td colspan="12"><div data-preview="t:${esc(r.id)}"></div></td></tr>` : ''}`).join('')}</tbody></table></div>
      <div class="row between wrap bench-more"><span class="hint">${int(page.length)} of ${plural(rows.length, 'trial', 'trials')}</span>${rows.length > page.length ? '<button type="button" class="btn sm" data-bench="more" data-k="more">Show more</button>' : ''}</div>` : '<div class="empty">No trials match the filters.</div>');
    previews();
  }

  const SOURCE = { motore: 'measured by the engine', proxy: 'estimated by the proxy' };
  const cut = (v) => { const s = String(v || ''); return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + '\n\n[Text shortened. Open it in the viewer or export it to read it in full.]' : s; };
  function renderCompare() {
    const a = [...picked].map(find).filter(Boolean);
    if (!a.length) { draw('compare', ''); return previews(); }
    const howTo = (r) => (lib.prompts.find((p) => p.id === String(r.promptId) && p.text === r.prompt) || {}).check;
    draw('compare', `<section class="card bench-compare" aria-label="Answer comparison"><div class="row between wrap"><h2>${a.length === 1 ? 'Selected answer' : 'Answer comparison'}</h2><button type="button" class="btn ghost sm" data-bench="clear" data-k="clear">Close</button></div>
      ${new Set(a.map(promptKey)).size > 1 ? '<div class="warnline">These answers come from different tasks, so their timings are not directly comparable.</div>' : ''}
      <div class="bench-answers">${a.map((r) => `<article data-id="${esc(r.id)}"><header><h3>${esc(seriesName(r, 'preset'))}</h3><small>${esc(r.promptName || '')}, trial ${ok(r.iteration) ? int(r.iteration) : '—'}, ${esc(date(r.at))}</small><small>${esc(seriesName(r, 'skill'))}</small></header>
        ${ok(r.score) ? '<p>Accuracy '+esc(show('score',r.score))+' · '+esc(checkText(r.check))+'</p>' : ''}
        <dl>${['tokS', 'firstTokMs', 'ms', 'outputTokens'].map((m) => `<div><dt>${METRICS[m].tab}</dt><dd>${esc(show(m, r[m]))}</dd></div>`).join('')}</dl>
        ${r.error ? `<div class="badline">${esc(r.error)}</div>` : ''}${viewOf(r) ? `<div data-preview="c:${esc(r.id)}"></div>` : ''}
        ${ok(r.score) || r.error ? '' : `${howTo(r) ? `<details class="bench-how" data-k="how:${esc(r.id)}" open><summary>What to check</summary><pre>${esc(howTo(r))}</pre></details>` : ''}<div class="bench-verdict" role="group" aria-label="Your verdict"><span>Your verdict</span>${Object.entries(VERDICTS).map(([v, n]) => `<button type="button" class="btn sm" data-bench="verdict" data-id="${esc(r.id)}" data-v="${v}" data-k="v:${v}:${esc(r.id)}">${n}</button>`).join('')}</div>`}
        <h4>Answer</h4><pre tabindex="0" data-scroll="out:${esc(r.id)}" data-k="out:${esc(r.id)}">${esc(cut(r.text) || 'The answer contains no text.')}</pre>
        ${r.truncated ? '<small>The answer was too long and was only partially saved.</small>' : ''}${r.reasoning ? `<details data-k="why:${esc(r.id)}"><summary>Reasoning</summary><pre>${esc(cut(r.reasoning))}</pre></details>` : ''}<details data-k="ask:${esc(r.id)}"><summary>Task text</summary><pre>${esc(cut(r.prompt))}</pre></details><details data-k="src:${esc(r.id)}"><summary>Measurement details</summary><p class="hint">Generation speed: ${esc(SOURCE[r.tokSSource] || 'unavailable')}. Prefill speed: ${esc(SOURCE[r.prefillSource] || 'unavailable')}.${ok(r.loadMs) ? ` Model loading time: ${esc(time(r.loadMs))}.` : ''}</p></details>
        <div class="row wrap"><button type="button" class="btn sm" data-bench="view" data-id="${esc(r.id)}" data-k="cview:${esc(r.id)}"${viewOf(r) ? '' : ' hidden'}>Open in viewer</button><button type="button" class="btn ghost sm" data-bench="copy" data-id="${esc(r.id)}" data-k="copy:${esc(r.id)}"${r.text ? '' : ' disabled'}>Copy</button></div></article>`).join('')}</div></section>`);
    syncVerdicts(); previews();
  }

  function switchPane(name) {
    if(name!==pane&&(pane==='duel'||name==='duel'))picked.clear();
    pane=name;
    if(pane!=='setup')justDone=false;
    hideTip();
    q('setup').hidden=pane!=='setup';
    q('reports').hidden=pane==='setup';
    q('charts').hidden=pane!=='plots';
    q('duel').hidden=pane!=='duel';
    q('log').hidden=pane!=='log';
    q('compare').hidden=!['log','duel'].includes(pane);
    root.querySelector('.bench-results-head').hidden=pane==='duel';
    for (const b of root.querySelectorAll('[data-bench="pane"]')) toggle(b,b.dataset.v===pane);
    for (const k of ['preset','outcome']) root.querySelector('[data-filter="'+k+'"]').parentElement.hidden=pane==='duel';
    if (pane!=='plots') window.PlanciaPlots.suspend();
    if (pane==='setup') renderForm();
    else renderResults();
    renderProgress(); previews();
    root.closest('main').scrollTop=0;
  }
  function renderResults() {
    if (!visible || pane==='setup') return;
    const has = B.results.length > 0;
    q('results').hidden = !has;
    for (const k of ['csv', 'json']) root.querySelector(`[data-bench="${k}"]`).disabled = !has;
    draw('loading', has ? '' : `<div class="card empty">${!loaded ? (benchErr ? `Results unavailable: ${esc(benchErr)}` : 'Loading results…') : 'No saved trials. Prepare your first benchmark in Set up.'}</div>`);
    if (!has) { window.PlanciaPlots.suspend(); previews(); return; }
    for (const id of picked) if (!find(id)) picked.delete(id);
    renderFilters();
    if(pane==='duel'){
      const filters=JSON.stringify([F.run,F.prompt,F.skill]);
      if(priorRows!==B.results||priorFilter!==filters){
        const common=runRows().filter(r=>(!F.prompt||promptKey(r)===F.prompt)&&
          (!F.skill||(F.skill==='none'?!list(r.skillIds).length:list(r.skillIds).map(String).includes(F.skill.slice(3)))));
        duel(common,priorFilter!==filters);
        priorRows=B.results;priorFilter=filters;
      }
      renderCompare(); return;
    }
    if(pane==='log'){
      renderCompare();renderTable(filtered(runRows()));syncChecks();return;
    }
    for (const b of root.querySelectorAll('[data-bench="metric"]')) toggle(b, b.dataset.v === metric);
    for (const b of root.querySelectorAll('[data-bench="group"]')) toggle(b, b.dataset.v === group);
    q('metricHelp').textContent = METRICS[metric].help;
    const scope = runRows(), rows = filtered(scope), slot = slots(scope), bad = rows.filter((r) => r.error).length;
    const tok = rows.reduce((a, r) => a + (ok(r.outputTokens) ? r.outputTokens : 0), 0);
    draw('kpi', [['Trials', rows.length], ['Successful', rows.length - bad], ['Errors', bad], ['Models', groups(rows, (r) => seriesId(r, 'preset')).size], ['Tasks', groups(rows, promptKey).size], ['Output tokens', tok]].map(([n, v]) => `<div><span>${n}</span><b${n === 'Errors' && v ? ' class="bench-bad"' : ''}>${int(v)}</b></div>`).join(''));
    window.PlanciaPlots.update(q('plots'), rows.map(r=>({
      series:seriesId(r),name:seriesName(r),prompt:promptKey(r),label:r.promptName||r.promptId,
      at:r.at,iteration:r.iteration,run:r.runId,preset:r.presetId,source:r.tokSSource,
      speed:r.tokS,prefill:r.prefillTokS,delay:r.firstTokMs,score:r.score,error:!!r.error
    })), B.running || document.hidden || !!st?.benchBusy);
    window.PlanciaNeural.compare(q('map'), [...groups(rows, r => seriesId(r)).values()].map(a => {
      const summary = m => { const s = stats(a,m); return s.n ? s.mean : null; };
      const samples = stats(a,'score').n;
      return {name:seriesName(a[0]), speed:summary('tokS'), prefill:summary('prefillTokS'),
        latency:summary('firstTokMs'), score:summary('score'), samples,
        tested:[...new Set(a.filter(r=>!r.error && ok(r.score)).map(promptKey))].sort().join('|'),
        jobs:a.length, errors:a.filter(r=>r.error).length, max:stats(a,'tokS').n ? stats(a,'tokS').max : null};
    }));
    const estimated = rows.filter(r=>!r.error && (r.tokSSource==='proxy'||r.prefillSource==='proxy')).length;
    if(estimated) q('metricHelp').textContent += ' Trials with at least one speed estimated by the proxy: '+int(estimated)+'.';
    renderCharts(rows, slot); renderTrend(slot);
  }

  // --------------------------------------------------------- esportazione
  function download(name, type, text) {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type }));
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function csvCell(v) {
    if (v == null) return '';
    if (typeof v === 'number') return String(v);
    let s = String(v);
    if (/^\s*[=+\-@]/.test(s)) s = "'" + s; // le risposte non devono diventare formule nel foglio di calcolo
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function exportRows(kind) {
    const rows = filtered(runRows());
    if (!rows.length) return toast('No results to export with these filters', true);
    const name = `plancia-benchmark-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
    if (kind === 'json') return download(name + '.json', 'application/json', JSON.stringify(rows.map((r) => (verdicts[r.id] ? { ...r, valutazione: VERDICTS[verdicts[r.id]] } : r)), null, 2));
    const cols = [['Accuracy %', r => r.score], ['Numeric check',r=>r.check&&checkText(r.check)], ['Manual verdict', (r) => VERDICTS[verdicts[r.id]]], ['Loading ms', r=>r.loadMs], ['Category',r=>r.category], ['Generation source',r=>r.tokSSource], ['Prefill source',r=>r.prefillSource], ['Date', (r) => new Date(r.at).toISOString()], ['Run', (r) => r.runId], ['Configuration', (r) => seriesName(r, 'preset')], ['Model', (r) => r.model], ['Prompt', (r) => r.promptName], ['Skill', (r) => seriesName(r, 'skill')], ['Trial', (r) => r.iteration],
      ['Generation tok/s', (r) => r.tokS], ['Prefill tok/s', (r) => r.prefillTokS], ['First token ms', (r) => r.firstTokMs], ['Duration ms', (r) => r.ms], ['Prompt tokens', (r) => r.promptTokens], ['Output tokens', (r) => r.outputTokens], ['Error', (r) => r.error], ['Prompt text', (r) => r.prompt], ['Answer', (r) => r.text]];
    download(name + '.csv', 'text/csv;charset=utf-8', '\ufeff' + [cols.map((c) => c[0]), ...rows.map((r) => cols.map((c) => c[1](r)))].map((r) => r.map(csvCell).join(',')).join('\r\n'));
  }

  // ---------------------------------------------------------------- azioni
  function find(id) { return B.results.find((r) => String(r.id) === id); }
  function changed() { formErr = ''; save(); renderForm(); }
  // Le suite richiamano gli ID attuali. Non archiviano i testi e non avviano motori.
  function readSuites() {
    const raw=JSON.parse(localStorage.getItem(SUITES)||'[]');
    if(!Array.isArray(raw)||!raw.every(x=>x&&typeof x.name==='string'&&
      ['active','multi'].includes(x.mode)&&Object.entries(LIMITS).every(([k,[min,max,whole]])=>
        Number.isFinite(x[k])&&x[k]>=min&&x[k]<=max&&(!whole||Number.isInteger(x[k])))&&
      ['presets','prompts','skills'].every(k=>
        Array.isArray(x[k])&&x[k].every(v=>typeof v==='string')))) throw Error('Invalid storage');
    return raw;
  }
  function suiteInfo(text,error=false){
    q('suiteInfo').textContent=text;
    q('suiteInfo').classList.toggle('bench-bad',error);
  }
  function syncSuites(name=''){
    let suites=[];
    try{ suites=readSuites(); }
    catch{suiteInfo('Could not access saved configurations. No changes were made.',true);}
    const select=q('suites');
    select.innerHTML='<option value="">Choose a saved configuration ('+suites.length+')</option>'+
      suites.map(x=>'<option value="'+esc(x.name)+'">'+esc(x.name)+'</option>').join('');
    select.value=name;
    for(const action of ['recall','forget'])root.querySelector('[data-bench="'+action+'"]').disabled=!select.value;
  }
  function editSuites(op){
    try{
      const items=readSuites(),name=q('suites').value;
      const item=items.find(x=>x.name===name);
      if(op==='store'){
        const label=q('suiteName').value.trim();
        if(!label||!selPrompts().length)return suiteInfo('Enter a name and choose at least one task.',true);
        if(items.some(x=>x.name.toLowerCase()===label.toLowerCase()))return suiteInfo('Name already in use. Choose another to keep both versions.',true);
        const issue=selectionIssue();
        if(issue)return suiteInfo(issue,true);
        if(cfg.mode==='multi'&&!chosen().length)return suiteInfo('Choose at least one available model.',true);
        items.unshift({name:label,mode:cfg.mode,presets:cfg.mode==='multi'?chosen().map(x=>x.id):[],
          prompts:selPrompts().map(x=>x.id),skills:selSkills().map(x=>x.id),repeats:value('repeats'),
          maxTokens:value('maxTokens'),temperature:value('temperature')});
        localStorage.setItem(SUITES,JSON.stringify(items));
        q('suiteName').value='';syncSuites(label);
        suiteInfo('Configuration saved. Loading it uses the current versions of its tasks and skills.');
        return;
      }
      if(!item){syncSuites();return suiteInfo('Select a saved configuration.',true);}
      if(op==='forget'){
        if(!confirm('Delete the configuration “'+name+'”? Tasks, skills and results will remain available.'))return;
        localStorage.setItem(SUITES,JSON.stringify(items.filter(x=>x!==item)));
        syncSuites();suiteInfo('Configuration deleted.');return;
      }
      const available={presets:presets().filter(usable),prompts:lib.prompts,skills:lib.skills};
      const missing=Object.keys(available).flatMap(k=>item[k].filter(id=>!available[k].some(x=>x.id===id)));
      if(missing.length)return suiteInfo('Configuration not loaded. Missing or unavailable items: '+missing.join(', '),true);
      cfg.mode=item.mode;
      for(const k of Object.keys(available))cfg[k]=new Set(item[k]);
      for(const k of Object.keys(LIMITS))cfg[k]=String(item[k]);
      category=search=evaluation=ack='';root.querySelector('[data-in="search"]').value='';
      changed();
      suiteInfo('Configuration “'+name+'” loaded. Review the summary before starting.');
    }catch{suiteInfo('Could not access saved configurations. Check the available storage space.',true);}
  }
  const act = {
    store(){editSuites('store');},
    recall(){editSuites('recall');},
    forget(){editSuites('forget');},
    pane(d) { switchPane(d.v); },
    mode(d) { cfg.mode = d.v; changed(); },
    industrial() { act.kit({ v: 'industrial' }); },
    kit(d) {
      cfg.prompts = new Set(KITS[d.v].pick(lib.prompts).map((p) => p.id));
      category = search = evaluation = ''; root.querySelector('[data-in="search"]').value = '';
      changed();
    },
    depth(d) { for (const k of Object.keys(LIMITS)) cfg[k] = DEPTH[d.v][k]; changed(); },
    tokens() { cfg.maxTokens = DEPTH.normal.maxTokens; changed(); },
    browse(d) {
      const i = d.v.indexOf('|');
      evaluation = d.v.slice(0, i); category = d.v.slice(i + 1); search = ''; root.querySelector('[data-in="search"]').value = '';
      renderLibrary(); syncChecks();
      const box = q('single'); box.open = true; box.scrollIntoView({ block: 'nearest' }); box.querySelector('summary').focus({ preventScroll: true });
    },
    jump(d) { root.querySelector(`[data-step="${d.v}"]`).scrollIntoView({ block: 'start' }); },
    peek(d) { peeked = peeked === d.id ? '' : d.id; renderResults(); },
    read(d) {
      if (!picked.has(d.id)) { if (picked.size >= MAX_CMP) picked.delete([...picked][0]); picked.add(d.id); }
      renderCompare(); syncChecks();
      const a = [...q('compare').querySelectorAll('article')].find((x) => x.dataset.id === d.id);
      if (a) a.scrollIntoView({ block: 'start' });
    },
    verdict(d) {
      if (verdicts[d.id] === d.v) delete verdicts[d.id]; else verdicts[d.id] = d.v;
      for (const id of Object.keys(verdicts)) if (!find(id)) delete verdicts[id];
      try { localStorage.setItem(VERDICT_STORE, JSON.stringify(verdicts)); } catch { toast('Verdict not saved: browser storage is unavailable', true); }
      syncVerdicts();
      if (pane === 'log') { renderTable(filtered(runRows())); syncChecks(); }
    },
    all() { visiblePrompts().forEach((p) => cfg.prompts.add(p.id)); changed(); },
    none() { cfg.prompts.clear(); changed(); },
    go(d) { if (typeof window.planciaGo === 'function') window.planciaGo(d.v); },
    reload: () => loadLibrary(),
    start, stop,
    metric(d) { metric = d.v; save(); renderResults(); },
    group(d) { group = d.v; save(); renderResults(); },
    more() { shown += PAGE; renderResults(); },
    clear() { picked.clear(); renderResults(); },
    csv: () => exportRows('csv'),
    json: () => exportRows('json'),
    view(d) {
      const r = find(d.id);
      if (!r || !r.text) return;
      if (window.PlanciaViewer && window.PlanciaViewer.open) window.PlanciaViewer.open(String(r.text), `${r.promptName || 'Benchmark'}, ${seriesName(r, 'preset')}`);
      else toast('The viewer is unavailable', true);
    },
    async copy(d) { try { await navigator.clipboard.writeText(String(find(d.id).text)); toast('Answer copied'); } catch { toast('Could not copy the answer', true); } },
    reuse() {
      const rows = runRows();
      if (!rows.length) return;
      const ids = new Set(rows.map((r) => r.presetId).filter(Boolean).map(String));
      const known = presets().filter((p) => ids.has(p.id) && usable(p));
      cfg.mode = known.length && !(known.length === 1 && isLive() && runner().presetId === known[0].id) ? 'multi' : 'active';
      cfg.presets = new Set(known.map((p) => p.id));
      const want = new Set(rows.map((r) => String(r.promptId)));
      cfg.prompts = new Set(lib.prompts.filter((p) => want.has(p.id)).map((p) => p.id));
      const skills = new Set(rows.flatMap((r) => list(r.skillIds).map(String)));
      cfg.skills = new Set(lib.skills.filter((p) => skills.has(p.id)).map((p) => p.id));
      cfg.repeats = String(Math.max(1, ...rows.map((r) => r.iteration || 1)));
      for (const k of ['maxTokens', 'temperature']) if (ok(rows[0][k])) cfg[k] = String(rows[0][k]);
      changed();
      const lost = ids.size - known.length + want.size - cfg.prompts.size + skills.size - cfg.skills.size;
      toast(lost ? `Configuration restored, but ${plural(lost, 'item is no longer available', 'items are no longer available')}.` : 'Configuration restored');
      switchPane('setup');
    },
  };

  function hideTip() { q('tip').hidden = true; }
  function showTip(el, x, y) {
    const t = q('tip');
    t.textContent = '';
    el.dataset.tip.split('\n').forEach((s, i) => { const n = document.createElement(i ? 'span' : 'b'); n.textContent = s; t.append(n); });
    t.hidden = false;
    t.style.left = Math.max(8, Math.min(x + 14, innerWidth - t.offsetWidth - 8)) + 'px';
    t.style.top = Math.max(8, y + 14 + t.offsetHeight > innerHeight ? y - t.offsetHeight - 10 : y + 14) + 'px';
  }

  function mount(el) {
    if (root || !el) return;
    root = el;
    el.classList.add('bench');
    restore(); takeSkills();
    el.innerHTML = SKELETON;
    duel=window.PlanciaDuel.mount(q('duel'), (a,b)=>{
      picked.clear();picked.add(a);picked.add(b);renderCompare();
      q('compare').scrollIntoView({block:'start'});
    },()=>{picked.clear();renderCompare();},(...ids)=>{
      const v=ids.map(find).filter(Boolean).map(viewOf).find(Boolean);
      return v?v.name:'';
    });
    syncSuites();
    el.addEventListener('click', (ev) => {
      held = null; // pulsante rilasciato: da qui si può ridisegnare
      const b = ev.target.closest('[data-bench]');
      if (b && !b.disabled && Object.hasOwn(act, b.dataset.bench)) act[b.dataset.bench](b.dataset);
    });
    el.addEventListener('input', (ev) => {
      const k = ev.target.dataset.in;
      if (k === 'search') { search = ev.target.value; renderLibrary(); syncChecks(); } else if (k && Object.hasOwn(LIMITS, k)) { cfg[k] = ev.target.value; formErr = ''; save(); renderSummary(); }
    });
    el.addEventListener('change', (ev) => {
      held = null;
      const t = ev.target, d = t.dataset;
      if(t===q('suites')){syncSuites(t.value);suiteInfo('');return;}
      if (d.check === 'pick') {
        if (t.checked && picked.size < MAX_CMP) picked.add(t.value); else picked.delete(t.value);
        renderCompare(); syncChecks();
      } else if (d.check === 'category') {
        for (const p of inGroup(t.value)) if (t.checked) cfg.prompts.add(p.id); else cfg.prompts.delete(p.id);
        changed();
      } else if (d.check) {
        const set = { preset: cfg.presets, prompt: cfg.prompts, skill: cfg.skills }[d.check];
        if (t.checked) set.add(t.value); else set.delete(t.value);
        changed();
      } else if ('ack' in d) { ack = t.checked ? ackKey() : ''; renderSummary(); } else if (d.in === 'category' || d.in === 'evaluation') { if (d.in === 'category') category = t.value; else evaluation = t.value; renderLibrary(); syncChecks(); } else if (d.filter) { F[d.filter] = t.value; shown = PAGE; renderResults(); }
    });
    // Un riquadro non si riscrive sotto un pulsante premuto: il clic andrebbe perso.
    el.addEventListener('pointerdown', (ev) => { held = ev.target; });
    for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, () => setTimeout(() => { held = null; }, 0));
    el.addEventListener('pointermove', (ev) => { const t = ev.target.closest('[data-tip]'); if (t) showTip(t, ev.clientX, ev.clientY); else hideTip(); });
    el.addEventListener('pointerleave', hideTip);
    el.addEventListener('focusin', (ev) => { const t = ev.target.closest('[data-tip]'); if (t && t.matches(':focus-visible')) { const r = t.getBoundingClientRect(); showTip(t, r.left + r.width / 2, r.bottom); } else hideTip(); });
    el.addEventListener('focusout', hideTip);
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') hideTip(); });
    document.addEventListener('scroll', hideTip, { passive: true, capture: true });
    document.addEventListener('visibilitychange',()=>{showPreviews(); if(document.hidden) window.PlanciaPlots.suspend(); else if(visible) renderResults();});
    window.addEventListener('plancia:library', () => { takeSkills(); loadLibrary(); });
    renderForm();
    loadLibrary(); poll();
  }

  function update(state, isVisible) {
    if (!root) return;
    const entering = isVisible && !visible;
    st = state || st;
    visible = !!isVisible;
    showPreviews();
    if (entering) { takeSkills(); due = 0; }
    if (!visible || document.hidden) {hideTip(); window.PlanciaPlots.suspend();}
    if (visible && !libOk && Date.now() - libAt > 15000) loadLibrary();
    if (visible) { if(pane==='setup')renderForm(); renderProgress(); if(entering||st?.benchBusy!==lastBusy)renderResults(); }
    // Avvio o arresto deciso altrove (altra finestra, altra scheda): si rilegge subito.
    const busy = st && typeof st.benchBusy === 'boolean' ? st.benchBusy : null;
    if (busy != null && busy !== lastBusy) { lastBusy = busy; if (busy !== B.running) due = 0; }
    if (visible || B.running || busy) poll();
  }

  window.PlanciaBench = { mount, update };
})();
