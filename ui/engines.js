'use strict';
// Motori e modelli nelle Impostazioni (server/engines.js). Si monta in #engine-setup.
// La pagina manda solo identificativi. Download, conversioni e aggiornamenti partono
// esclusivamente da un clic, dopo una conferma.
(() => {
  let root, D = null, engine = 'basalt', timer = null, loading = false, pending = false, shown = false;
  let found = null, detail = null;         // risultati della ricerca e repository aperto
  const checks = {};                       // esito dell'ultimo controllo, per motore
  const drawn = {};
  const el = (s) => root.querySelector(s);
  const size = (b) => (b >= 1e8 ? gb(b) : num(b / 1e6, 1) + ' MB');
  const current = () => D && D.engines.find((e) => e.id === engine);

  function mount() {
    root = document.querySelector('#engine-setup');
    if (!root) return false;
    root.classList.add('card');
    root.innerHTML = `<div class="en-head"><h2>Engines and models</h2><button class="btn sm" data-en="reload">Detect again</button></div>
      <div class="en-job" data-part="job" hidden></div>
      <div class="en-tabs" role="group" aria-label="Engine" data-part="tabs"></div>
      <div data-part="engine"></div>
      <h3>Models on disk</h3><div data-part="models"></div>
      <div data-part="downloads"></div>
      <h3>Download from Hugging Face</h3>
      <form class="en-search"><input type="search" maxlength="200" aria-label="Search for a model or enter author/name" placeholder="Search, or author/name"><button class="btn">Search</button></form>
      <div data-part="repos"></div><div data-part="detail"></div>
      <p class="en-report" role="status" data-part="report"></p>`;
    root.addEventListener('click', click);
    el('form').addEventListener('submit', (ev) => { ev.preventDefault(); lookup(el('input').value.trim()); });
    return true;
  }

  // Si riscrive solo ciò che è cambiato: un pulsante sotto il dito o il fuoco della tastiera non spariscono.
  function part(name, html) {
    if (drawn[name] === html) return;
    const box = el(`[data-part=${name}]`), focus = box.contains(document.activeElement) && document.activeElement.dataset.key;
    drawn[name] = html; box.innerHTML = html;
    if (focus) box.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
  }
  const report = (text, bad) => { const r = el('[data-part=report]'); r.textContent = text || ''; r.classList.toggle('badline', !!bad); };
  const btn = (action, label, data = {}, o = {}) => `<button type="button" class="btn sm${o.primary ? ' primary' : ''}" data-en="${action}" data-key="${esc([action, ...Object.values(data)].join(':'))}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}${o.off || pending ? ' disabled' : ''}${o.title ? ` title="${esc(o.title)}"` : ''}>${esc(label)}</button>`;

  function draw() {
    const e = current();
    if (!e) return;
    const c = checks[engine], off = D.busy, j = D.job;
    const jobBox = el('[data-part=job]');
    jobBox.hidden = !j;
    part('job', !j ? '' : `<div class="row between wrap"><b>${esc(j.title)}</b>${j.status === 'running' ? btn('cancel', 'Stop', { job: j.id }) : `<span class="${j.status === 'done' ? 'muted' : 'badline'}">${j.status === 'done' ? 'Completed' : j.status === 'cancelled' ? 'Stopped' : 'Failed'}</span>`}</div>
      <p class="hint">${esc(j.status === 'running' ? j.step : j.error || j.result?.text || '')}</p>
      ${j.progress != null && j.status === 'running' ? `<div class="bar"><i style="width:${Math.round(j.progress * 100)}%"></i></div>` : ''}
      ${j.log.length ? `<pre tabindex="0" aria-label="Job messages">${esc(j.log.slice(-12).join('\n'))}</pre>` : ''}`);

    part('tabs', D.engines.map((x) => `<button type="button" class="btn" data-en="engine" data-key="engine:${x.id}" data-id="${x.id}" aria-pressed="${x.id === engine}">${esc(x.name)}</button>`).join(''));

    part('engine', `<div class="en-versions">${e.versions.map((v) => `<span class="chip" title="${esc(v.path)}">${esc(v.version)}${v.local ? ' · local branch' : ''}${v.ready ? '' : ' · incomplete'}</span>`).join('') || '<span class="chip">Not installed</span>'}</div>
      <p class="hint">${esc(e.formats)}</p>
      <div class="row wrap">${btn('check', 'Check for updates')}
        ${c && c.available ? btn('update', `${c.action} · ${c.latest}`, { target: c.target }, { primary: true, off, title: 'Does not replace the current version' }) : ''}
        ${e.converter && !e.converter.ready && e.converter.version ? btn('converter', 'Download converter', {}, { off, title: `Official source code for version ${e.converter.version}` }) : ''}</div>
      ${c ? `<p class="hint">Latest version: ${esc(c.latest)}. ${esc(c.note || '')}</p>` : ''}
      <ul class="en-notes">${e.limits.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`);

    const models = D.models.filter((m) => m.engine === engine || m.recipes.some((r) => r.engine === engine));
    part('models', models.map((m) => {
      const recipes = m.recipes.filter((r) => r.engine === engine);
      const actions = [
        m.launch && !m.preset && m.engine === engine ? btn('preset', 'Create configuration', { model: m.id }, { primary: true, off }) : '',
        m.upgrade && m.engine === engine ? btn('preset', `Create configuration with ${m.upgrade}`, { model: m.id }, { off }) : '',
        ...recipes.map((r) => btn('convert', `Convert · ${r.name}`, { model: m.id, recipe: r.id }, { off: off || !r.ready, title: r.why || r.note })),
        m.repo ? btn('model-check', 'Check for new version', { model: m.id }) : '',
      ].join('');
      const why = recipes.find((r) => !r.ready);
      return `<div class="en-row"><div><b>${esc(m.name)}</b><small>${esc([size(m.size), m.arch, m.complete ? (m.preset ? `used by “${m.preset}”` : '') : 'incomplete'].filter(Boolean).join(' · '))}</small><small title="${esc(m.path)}">${esc(m.path)}</small>${why ? `<small>${esc(why.why)}</small>` : ''}</div><div class="en-actions">${actions}</div></div>`;
    }).join('') || `<p class="hint">No models for ${esc(e.name)} on disk.</p>`);

    const label = { running: 'downloading', verifying: 'verifying SHA-256', queued: 'queued', paused: 'paused', error: 'interrupted' };
    part('downloads', D.downloads.filter((d) => d.status !== 'done').map((d) => `<div class="en-row"><div><b>${esc(d.name)}</b><small>${esc(`${d.repo} · ${size(d.bytes)} of ${size(d.size)} · ${label[d.status] || d.status}${d.speed ? ` · ${size(d.speed)}/s` : ''}`)}</small>${d.error ? `<small class="badline">${esc(d.error)}</small>` : ''}</div>
      <div class="en-actions">${['running', 'queued', 'verifying'].includes(d.status) ? btn('pause', 'Pause', { set: d.id }, { off: d.status === 'verifying' }) : btn('resume', 'Resume', { set: d.id }, { primary: true })}</div><div class="bar"><i style="width:${d.size ? Math.floor(d.bytes / d.size * 100) : 0}%"></i></div></div>`).join(''));

    const list = found || e.sources.map((repo) => ({ repo }));
    part('repos', `<p class="hint">${found ? `${found.length || 'No'} ${found.length === 1 ? 'result' : 'results'}. ${btn('clear', 'Back to recommended')}` : 'Documented repositories for this engine'}</p><div class="en-repos">${list.map((r) => btn('repo', r.repo, { repo: r.repo }, { title: r.downloads ? `${int(r.downloads)} ${r.downloads === 1 ? 'download' : 'downloads'}` : '' })).join('')}</div>`);
    el('input').placeholder = e.search ? 'Search, or author/name' : 'author/name';

    part('detail', !detail ? '' : `<div class="en-detail"><p><b>${esc(detail.repo)}</b> · revision ${esc(detail.revision.slice(0, 8))}${detail.license ? ` · license ${esc(detail.license)}` : ''}</p>${detail.note ? `<p class="hint">${esc(detail.note)}</p>` : ''}
      ${detail.gated ? '' : detail.groups.map((g) => `<div class="en-row"><div><b>${esc(g.name)}</b><small>${esc(`${size(g.size)} · ${g.count === 1 ? '1 file' : `${g.count} files`} · ${g.note}`)}</small></div><div class="en-actions">${g.present ? `<span class="chip">Already downloaded</span>` : btn('download', 'Download', { group: g.id }, { primary: true, off })}</div></div>`).join('')}</div>`);
  }

  async function load() {
    if (loading || !root) return;
    loading = true;
    try { const data=await api('/api/engines');if(!data.engines?.length||!Array.isArray(data.downloads))throw Error('Engine inventory unavailable.');D=data; if (!D.engines.some((e) => e.id === engine)) engine = D.engines[0].id; draw(); }
    catch (e) { report(e.message, true); }
    finally { loading = false; schedule(); }
  }
  // Mentre qualcosa è in corso si rilegge spesso, altrimenti non si interroga il disco.
  function schedule() {
    clearTimeout(timer); timer = null;
    if (shown && D && (D.busy || D.downloads.some((d) => ['running', 'verifying', 'queued'].includes(d.status)))) timer = setTimeout(load, 2000);
  }
  async function act(text, fn) {
    if (pending) return;
    pending = true; report(text); if (D) draw();
    try { report(await fn() || ''); } catch (e) { report(e.message, true); }
    finally { pending = false; if (D) draw(); await load(); }
  }
  async function open(repo) {
    const id = engine;
    await act(`Reading ${repo}…`, async () => { const r = await api('/api/engines/repo', { engine: id, repo }); if (id === engine) detail = r; });
  }
  function lookup(q) {
    if (!q || !D) return;
    const repo = q.replace(/^https:\/\/huggingface\.co\//, '').split('/').slice(0, 2).join('/');
    if (/^[\w.-]+\/[\w.-]+$/.test(repo)) return open(repo);
    const id = engine;
    act('Searching Hugging Face…', async () => { const r = await api('/api/engines/search', { engine: id, q }); if (id === engine) { found = r.results; detail = null; } });
  }

  function click(ev) {
    const b = ev.target.closest('button[data-en]');
    if (!b || b.disabled) return;
    const d = b.dataset, e = current();
    if (d.en === 'reload') return load();
    if (!D) return;
    const m = d.model && D.models.find((x) => x.id === d.model);
    switch (d.en) {
      case 'engine': engine = d.id; found = null; detail = null; el('input').value = ''; report(''); return draw();
      case 'clear': found = null; el('input').value = ''; return draw();
      case 'repo': return open(d.repo);
      case 'check': { const id = engine; return act('Checking for updates…', async () => { checks[id] = await api('/api/engines/check', { engine: id }); }); }
      case 'model-check': return act('Checking the version…', async () => (await api('/api/engines/model/check', { model: d.model })).text);
      case 'cancel': if (!confirm('Stop this job? Partially completed files will be deleted.')) return; return act('', () => api('/api/engines/cancel', { job: +d.job }).then(() => 'Stop requested'));
      case 'pause': return act('', () => api('/api/engines/download/pause', { set: d.set }).then(() => ''));
      case 'resume': return act('', () => api('/api/engines/download/resume', { set: d.set, confirm: true }).then(() => ''));
      case 'download': {
        const g = detail.groups.find((x) => x.id === d.group), r = detail;
        if (!confirm(`Download “${g.name}” from ${r.repo}?\n${size(g.size)} in a new folder.`)) return;
        return act('Preparing the download…', async () => { const x = await api('/api/engines/download', { engine, repo: r.repo, revision: r.revision, group: g.id, confirm: true }); return `Download started: ${x.files === 1 ? '1 file' : `${x.files} files`}`; });
      }
      case 'convert': {
        const r = m.recipes.find((x) => x.id === d.recipe);
        if (!confirm(`Convert “${m.name}” to “${r.name}”?\n${r.note}\nThis job uses CPU, RAM, and disk space. The original remains unchanged.`)) return;
        return act('Starting the conversion…', async () => { await api('/api/engines/convert', { model: m.id, recipe: r.id, confirm: true }); });
      }
      case 'converter': if (!confirm(`Download the Basalt ${e.converter.version} source code from GitHub? It includes the converter.`)) return; return act('Starting the download…', async () => { await api('/api/engines/converter', { confirm: true }); });
      case 'update': if (!confirm(`${checks[engine].action}: ${e.name} ${checks[engine].latest}?\n${checks[engine].note}\nExisting configurations will not change.`)) return; { const id = engine; return act('Starting the update…', async () => { await api('/api/engines/update', { engine: id, target: d.target, confirm: true }); delete checks[id]; }); }
      case 'preset': if (!confirm(`Create a configuration for “${m.name}”? The model will not be started.`)) return; return act('Creating the configuration…', async () => { const r = await api('/api/engines/preset', { model: m.id, confirm: true }); return `Configuration “${r.name}” created. You can find it in Models.`; });
    }
  }

  window.PlanciaEngines = {
    update(state, visible) {
      const first = visible && !shown;
      shown = !!visible;
      if (!visible) { clearTimeout(timer); timer = null; return; }
      if (!root && !mount()) return;
      if (first) load();
    },
  };
})();
