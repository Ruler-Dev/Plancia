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
    root.innerHTML = `<div class="en-head"><h2>Motori e modelli</h2><button class="btn sm" data-en="reload">Rileva di nuovo</button></div>
      <div class="en-job" data-part="job" hidden></div>
      <div class="en-tabs" role="group" aria-label="Motore" data-part="tabs"></div>
      <div data-part="engine"></div>
      <h3>Modelli sul disco</h3><div data-part="models"></div>
      <div data-part="downloads"></div>
      <h3>Scarica da Hugging Face</h3>
      <form class="en-search"><input type="search" maxlength="200" aria-label="Cerca un modello o scrivi autore/nome" placeholder="Cerca, oppure autore/nome"><button class="btn">Cerca</button></form>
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
    part('job', !j ? '' : `<div class="row between wrap"><b>${esc(j.title)}</b>${j.status === 'running' ? btn('cancel', 'Interrompi', { job: j.id }) : `<span class="${j.status === 'done' ? 'muted' : 'badline'}">${j.status === 'done' ? 'Completato' : j.status === 'cancelled' ? 'Interrotto' : 'Non riuscito'}</span>`}</div>
      <p class="hint">${esc(j.status === 'running' ? j.step : j.error || j.result?.text || '')}</p>
      ${j.progress != null && j.status === 'running' ? `<div class="bar"><i style="width:${Math.round(j.progress * 100)}%"></i></div>` : ''}
      ${j.log.length ? `<pre tabindex="0" aria-label="Messaggi del lavoro">${esc(j.log.slice(-12).join('\n'))}</pre>` : ''}`);

    part('tabs', D.engines.map((x) => `<button type="button" class="btn" data-en="engine" data-key="engine:${x.id}" data-id="${x.id}" aria-pressed="${x.id === engine}">${esc(x.name)}</button>`).join(''));

    part('engine', `<div class="en-versions">${e.versions.map((v) => `<span class="chip" title="${esc(v.path)}">${esc(v.version)}${v.local ? ' · ramo locale' : ''}${v.ready ? '' : ' · da completare'}</span>`).join('') || '<span class="chip">Non installato</span>'}</div>
      <p class="hint">${esc(e.formats)}</p>
      <div class="row wrap">${btn('check', 'Controlla aggiornamenti')}
        ${c && c.available ? btn('update', `${c.action} · ${c.latest}`, { target: c.target }, { primary: true, off, title: 'Non sostituisce la versione attuale' }) : ''}
        ${e.converter && !e.converter.ready && e.converter.version ? btn('converter', 'Scarica il convertitore', {}, { off, title: `Sorgenti ufficiali della versione ${e.converter.version}` }) : ''}</div>
      ${c ? `<p class="hint">Ultima versione: ${esc(c.latest)}. ${esc(c.note || '')}</p>` : ''}
      <ul class="en-notes">${e.limits.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`);

    const models = D.models.filter((m) => m.engine === engine || m.recipes.some((r) => r.engine === engine));
    part('models', models.map((m) => {
      const recipes = m.recipes.filter((r) => r.engine === engine);
      const actions = [
        m.launch && !m.preset && m.engine === engine ? btn('preset', 'Crea configurazione', { model: m.id }, { primary: true, off }) : '',
        m.upgrade && m.engine === engine ? btn('preset', `Crea configurazione con ${m.upgrade}`, { model: m.id }, { off }) : '',
        ...recipes.map((r) => btn('convert', `Converti · ${r.name}`, { model: m.id, recipe: r.id }, { off: off || !r.ready, title: r.why || r.note })),
        m.repo ? btn('model-check', 'Cerca versione nuova', { model: m.id }) : '',
      ].join('');
      const why = recipes.find((r) => !r.ready);
      return `<div class="en-row"><div><b>${esc(m.name)}</b><small>${esc([size(m.size), m.arch, m.complete ? (m.preset ? `usato da «${m.preset}»` : '') : 'incompleto'].filter(Boolean).join(' · '))}</small><small title="${esc(m.path)}">${esc(m.path)}</small>${why ? `<small>${esc(why.why)}</small>` : ''}</div><div class="en-actions">${actions}</div></div>`;
    }).join('') || `<p class="hint">Nessun modello per ${esc(e.name)} sul disco.</p>`);

    const label = { running: 'in corso', verifying: 'verifica SHA-256', queued: 'in coda', paused: 'in pausa', error: 'interrotto' };
    part('downloads', D.downloads.filter((d) => d.status !== 'done').map((d) => `<div class="en-row"><div><b>${esc(d.name)}</b><small>${esc(`${d.repo} · ${size(d.bytes)} di ${size(d.size)} · ${label[d.status] || d.status}${d.speed ? ` · ${size(d.speed)}/s` : ''}`)}</small>${d.error ? `<small class="badline">${esc(d.error)}</small>` : ''}</div>
      <div class="en-actions">${['running', 'queued', 'verifying'].includes(d.status) ? btn('pause', 'Pausa', { set: d.id }, { off: d.status === 'verifying' }) : btn('resume', 'Riprendi', { set: d.id }, { primary: true })}</div><div class="bar"><i style="width:${d.size ? Math.floor(d.bytes / d.size * 100) : 0}%"></i></div></div>`).join(''));

    const list = found || e.sources.map((repo) => ({ repo }));
    part('repos', `<p class="hint">${found ? `${found.length || 'Nessun'} ${found.length === 1 ? 'risultato' : 'risultati'}. ${btn('clear', 'Torna ai consigliati')}` : 'Repository documentati per questo motore'}</p><div class="en-repos">${list.map((r) => btn('repo', r.repo, { repo: r.repo }, { title: r.downloads ? `${int(r.downloads)} download` : '' })).join('')}</div>`);
    el('input').placeholder = e.search ? 'Cerca, oppure autore/nome' : 'autore/nome';

    part('detail', !detail ? '' : `<div class="en-detail"><p><b>${esc(detail.repo)}</b> · revisione ${esc(detail.revision.slice(0, 8))}${detail.license ? ` · licenza ${esc(detail.license)}` : ''}</p>${detail.note ? `<p class="hint">${esc(detail.note)}</p>` : ''}
      ${detail.gated ? '' : detail.groups.map((g) => `<div class="en-row"><div><b>${esc(g.name)}</b><small>${esc(`${size(g.size)} · ${g.count === 1 ? '1 file' : `${g.count} file`} · ${g.note}`)}</small></div><div class="en-actions">${g.present ? `<span class="chip">Già presente</span>` : btn('download', 'Scarica', { group: g.id }, { primary: true, off })}</div></div>`).join('')}</div>`);
  }

  async function load() {
    if (loading || !root) return;
    loading = true;
    try { const data=await api('/api/engines');if(!data.engines?.length||!Array.isArray(data.downloads))throw Error('Inventario motori non disponibile.');D=data; if (!D.engines.some((e) => e.id === engine)) engine = D.engines[0].id; draw(); }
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
    await act(`Leggo ${repo}`, async () => { const r = await api('/api/engines/repo', { engine: id, repo }); if (id === engine) detail = r; });
  }
  function lookup(q) {
    if (!q || !D) return;
    const repo = q.replace(/^https:\/\/huggingface\.co\//, '').split('/').slice(0, 2).join('/');
    if (/^[\w.-]+\/[\w.-]+$/.test(repo)) return open(repo);
    const id = engine;
    act('Cerco su Hugging Face', async () => { const r = await api('/api/engines/search', { engine: id, q }); if (id === engine) { found = r.results; detail = null; } });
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
      case 'check': { const id = engine; return act('Controllo gli aggiornamenti', async () => { checks[id] = await api('/api/engines/check', { engine: id }); }); }
      case 'model-check': return act('Controllo la versione', async () => (await api('/api/engines/model/check', { model: d.model })).text);
      case 'cancel': if (!confirm('Interrompere il lavoro? I file a metà vengono eliminati.')) return; return act('', () => api('/api/engines/cancel', { job: +d.job }).then(() => 'Interruzione richiesta'));
      case 'pause': return act('', () => api('/api/engines/download/pause', { set: d.set }).then(() => ''));
      case 'resume': return act('', () => api('/api/engines/download/resume', { set: d.set, confirm: true }).then(() => ''));
      case 'download': {
        const g = detail.groups.find((x) => x.id === d.group), r = detail;
        if (!confirm(`Scaricare «${g.name}» da ${r.repo}?\n${size(g.size)} in una cartella nuova.`)) return;
        return act('Preparo il download', async () => { const x = await api('/api/engines/download', { engine, repo: r.repo, revision: r.revision, group: g.id, confirm: true }); return `Download avviato: ${x.files === 1 ? '1 file' : `${x.files} file`}`; });
      }
      case 'convert': {
        const r = m.recipes.find((x) => x.id === d.recipe);
        if (!confirm(`Convertire «${m.name}» in «${r.name}»?\n${r.note}\nIl lavoro usa CPU, RAM e disco. L'originale resta intatto.`)) return;
        return act('Avvio la conversione', async () => { await api('/api/engines/convert', { model: m.id, recipe: r.id, confirm: true }); });
      }
      case 'converter': if (!confirm(`Scaricare da GitHub i sorgenti di Basalt ${e.converter.version}? Contengono il convertitore.`)) return; return act('Avvio il download', async () => { await api('/api/engines/converter', { confirm: true }); });
      case 'update': if (!confirm(`${checks[engine].action}: ${e.name} ${checks[engine].latest}?\n${checks[engine].note}\nLe configurazioni esistenti non cambiano.`)) return; { const id = engine; return act('Avvio l’aggiornamento', async () => { await api('/api/engines/update', { engine: id, target: d.target, confirm: true }); delete checks[id]; }); }
      case 'preset': if (!confirm(`Creare una configurazione per «${m.name}»? Il modello non viene avviato.`)) return; return act('Creo la configurazione', async () => { const r = await api('/api/engines/preset', { model: m.id, confirm: true }); return `Configurazione «${r.name}» creata. La trovi in Modelli.`; });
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
