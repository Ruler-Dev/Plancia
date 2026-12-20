/* Plancia: glossario e decisioni (ADR) di una conversazione.
   Legge dai messaggi del modello i blocchi ```glossary e ```adr e li propone: entra nel
   glossario o nell'elenco delle decisioni solo ciò che la persona approva.
   Tutto resta in localStorage, una chiave per conversazione. I file si ottengono solo con
   «Esporta»: qui non si scrive in nessun progetto e il testo del modello è sempre testo semplice.

   window.PlanciaDecisions = { mount(el), update(conversationId, messages, skillIds), forget(conversationId) } */
(() => {
  'use strict';

  const PREFIX = 'plancia.decisions.';
  const SKILLS = ['grill-with-docs', 'domain-modeling'];
  const MAX = { items: 400, decided: 1000, proposals: 100, name: 160, avoid: 400, definition: 4000, body: 30000 };
  const GATES = 'Una ADR serve solo se la decisione è difficile da annullare, sorprende chi non conosce il contesto e nasce da un vero compromesso. Se manca una delle tre, scartala.';

  /* ------------------------------------------------------------ lettura dei blocchi */

  const langOf = (info) => info.trim().split(/\s+/)[0].toLowerCase();
  const kindOf = (lang) => (lang === 'glossary' || lang === 'adr' ? lang : null);
  const start = (m) => ({ indent: m[1].length, ticks: m[2].length, kind: kindOf(langOf(m[3])), lines: [], nested: 0 });
  const dedent = (lines, n) => (n ? lines.map((l) => l.replace(new RegExp(`^[ \\t]{0,${n}}`), '')) : lines).join('\n').trim();

  // Solo blocchi già chiusi: durante lo streaming una proposta a metà non compare.
  // Un blocco di codice annidato (```js … ```) dentro una ADR non la interrompe.
  function readBlocks(text) {
    const out = [];
    if (!text.includes('```')) return out;
    let open = null;
    for (const line of text.split(/\r?\n/)) {
      const m = /^([ \t]*)(`{3,})[ \t]*([^`]*)$/.exec(line);
      if (!open) {
        if (m) open = start(m);
        continue;
      }
      if (m) {
        const lang = langOf(m[3]);
        if (!lang && open.nested && m[2].length >= open.nested) { open.nested = 0; open.lines.push(line); continue; }
        if (!lang && !open.nested && m[2].length >= open.ticks) {
          if (open.kind) out.push({ kind: open.kind, text: dedent(open.lines, open.indent) });
          open = null;
          continue;
        }
        if (open.kind && !open.nested && lang && m[2].length >= open.ticks) {
          // Un nuovo blocco nostro vuol dire che il precedente non è mai stato chiuso.
          if (kindOf(lang)) { open = start(m); continue; }
          open.nested = m[2].length;
        }
      }
      open.lines.push(line);
    }
    return out;
  }

  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const cleanName = (s) => clean(String(s ?? '').replace(/[*`#]/g, '')).replace(/\s*:$/, '');

  const AVOID = /^(?:[-*+]\s+)?[_*]*(?:avoid|evitare|evita|da evitare)[_*]*\s*:[_*]*\s*(.*)$/i;
  const BOLD = /^(?:[-*+]\s+)?\*\*(.+?)\*\*\s*([:—–-]?)\s*(.*)$/;
  const PLAIN = /^(?:[-*+]\s+)?([^:|]{1,80}):\s+(\S.*)$/;

  // Formati accettati: **Termine**: definizione (anche a capo), ## Termine, Termine: definizione.
  function parseGlossary(text) {
    const lines = text.split('\n').map((l) => l.trim());
    const bold = (l) => {
      const m = AVOID.test(l) ? null : BOLD.exec(l);
      return m && (m[2] || !m[3] || /:\s*$/.test(m[1])) ? [m[1], m[3]] : null;
    };
    const heading = (l) => { const m = /^#{2,6}\s+(.+)$/.exec(l); return m ? [m[1], ''] : null; };
    const plain = (l) => { const m = AVOID.test(l) ? null : PLAIN.exec(l); return m ? [m[1], m[2]] : null; };
    const read = [bold, heading, plain].find((f) => lines.some(f));
    const terms = [];
    let cur = null;
    for (const l of read ? lines : []) {
      const hit = read(l);
      if (hit) { cur = { kind: 'glossary', name: cleanName(hit[0]), definition: hit[1], avoid: '' }; terms.push(cur); continue; }
      if (/^#{1,6}\s/.test(l)) { cur = null; continue; }
      if (!cur) continue;
      const av = AVOID.exec(l);
      if (av) cur.avoid = clean(av[1]);
      else cur.definition += '\n' + l;
    }
    for (const t of terms) t.definition = t.definition.replace(/\n{3,}/g, '\n\n').trim();
    const good = terms.filter((t) => t.name && t.definition);
    if (good.length) return good;
    // Non riconosciuto: si propone il testo così com'è, da completare a mano.
    return text ? [{ kind: 'glossary', name: '', definition: text, avoid: '' }] : [];
  }

  function parseAdr(text) {
    // L'approvazione la dà la persona: lo stato dichiarato dal modello non conta.
    const body = text.replace(/^---\n\s*status:[^\n]*\n---\n/i, '').trim();
    if (!body) return [];
    const lines = body.split('\n');
    const h1 = /^#{1,3}\s+(.+)$/.exec(lines[0].trim());
    if (!h1) return [{ kind: 'adr', name: '', body }];
    const name = cleanName(h1[1]).replace(/^(?:ADR[\s-]*\d*|\d{1,4})\s*[:.—–-]\s*/i, '');
    return [{ kind: 'adr', name, body: lines.slice(1).join('\n').trim() }];
  }

  function hash(s) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (b >>> 0).toString(36) + (a >>> 0).toString(36);
  }

  const nameKey = (it) => clean(it.name).toLocaleLowerCase('it');
  const sameName = (a, b) => a.kind === b.kind && nameKey(a) === nameKey(b);
  const contentOf = (it) => JSON.stringify(it.kind === 'adr' ? [it.kind, it.name, it.body] : [it.kind, it.name, it.definition, it.avoid]);

  /* -------------------------------------------------------------------- archivio */

  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const isNum = (n) => Number.isInteger(n) && n >= 1 && n <= 9999;

  function load(id) {
    const st = { items: [], decided: {} };
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(PREFIX + id)); } catch { /* illeggibile: si parte da vuoto */ }
    if (!raw || typeof raw !== 'object') return st;
    for (const x of Array.isArray(raw.items) ? raw.items.slice(0, MAX.items) : []) {
      if (!x || typeof x.id !== 'string' || !str(x.name, 1)) continue;
      const base = { id: x.id, kind: x.kind, name: str(x.name, MAX.name), sig: str(x.sig, 40) };
      if (x.kind === 'glossary') st.items.push({ ...base, definition: str(x.definition, MAX.definition), avoid: str(x.avoid, MAX.avoid) });
      else if (x.kind === 'adr' && isNum(x.number)) st.items.push({ ...base, number: x.number, body: str(x.body, MAX.body) });
    }
    for (const [k, v] of Object.entries(raw.decided || {})) if (v === 'ok' || v === 'no') st.decided[k] = v;
    return st;
  }

  // Rilegge, modifica e salva. Se il salvataggio non riesce non cambia nulla.
  function commit(id, change) {
    const st = load(id);
    change(st);
    const keys = Object.keys(st.decided);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX.decided))) delete st.decided[k];
    try { localStorage.setItem(PREFIX + id, JSON.stringify(st)); } catch {
      say('Spazio di archiviazione esaurito: la modifica non è stata salvata. Esporta i file o elimina qualche chat.', true);
      return false;
    }
    if (id === conv) { state = st; render(); }
    return true;
  }

  /* ----------------------------------------------------------------------- stato */

  let root = null, ui = null;
  let conv = null, state = { items: [], decided: {} };
  let found = [];            // proposte lette dai messaggi, la più recente per ogni nome
  let cache = [];            // [{ content, list }] per indice di messaggio
  let wanted = false;        // competenza selezionata
  let expanded = false;
  let drawn = '', drawnConv = null, lastCount = 0, uid = 0;
  const forms = new Map();   // conversazione -> modulo aperto: il testo digitato sopravvive al cambio di chat
  const openAdr = new Set();

  function collect(messages) {
    const list = Array.isArray(messages) ? messages : [];
    cache.length = Math.min(cache.length, list.length);
    const latest = new Map();
    list.forEach((m, i) => {
      const content = m && m.role === 'assistant' && typeof m.content === 'string' ? m.content : '';
      if (!cache[i] || cache[i].content !== content) {
        const parsed = readBlocks(content).flatMap((b) => (b.kind === 'adr' ? parseAdr(b.text) : parseGlossary(b.text)));
        for (const p of parsed) p.sig = hash(contentOf(p));
        cache[i] = { content, list: parsed };
      }
      for (const p of cache[i].list) {
        const k = p.kind + '|' + (p.name ? nameKey(p) : p.sig);
        latest.delete(k); latest.set(k, p);      // una versione nuova prende il posto della precedente
      }
    });
    return [...latest.values()].slice(-MAX.proposals);
  }

  const twin = (it, st = state) => (it.name ? st.items.find((x) => sameName(x, it)) : undefined);
  const pending = () => found.filter((p) => {
    if (state.decided[p.sig]) return false;
    const t = twin(p);
    return !t || contentOf(t) !== contentOf(p);
  });
  const dismissed = () => found.filter((p) => state.decided[p.sig] === 'no');
  const nextNumber = (st) => st.items.reduce((n, x) => (x.kind === 'adr' ? Math.max(n, x.number) : n), 0) + 1;

  function check(it) {
    const adr = it.kind === 'adr';
    if (!it.name) return ['name', adr ? 'Scrivi il titolo della decisione.' : 'Scrivi il termine.'];
    if (it.name.length > MAX.name) return ['name', `Troppo lungo: al massimo ${MAX.name} caratteri.`];
    if (adr) {
      if (!it.body) return ['body', 'Scrivi che cosa è stato deciso e perché.'];
      if (it.body.length > MAX.body) return ['body', `Testo troppo lungo: al massimo ${MAX.body} caratteri.`];
      return null;
    }
    if (!it.definition) return ['definition', 'Scrivi la definizione.'];
    if (it.definition.length > MAX.definition) return ['definition', `Definizione troppo lunga: al massimo ${MAX.definition} caratteri.`];
    if (it.avoid.length > MAX.avoid) return ['avoid', `Troppo lungo: al massimo ${MAX.avoid} caratteri.`];
    return null;
  }

  // Aggiunge o sostituisce una voce approvata. La voce sostituita conserva id e numero.
  function store(id, it, { itemId, sig } = {}) {
    const before = load(id);
    if (!twin(it, before) && !before.items.some((x) => x.id === itemId) && before.items.length >= MAX.items) {
      say(`Questa chat ha già ${MAX.items} voci: eliminane qualcuna.`, true);
      return false;
    }
    return commit(id, (st) => {
      const same = twin(it, st);
      const old = st.items.find((x) => x.id === itemId) || same;
      const next = { ...it, id: old ? old.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 8), sig: sig || (old && old.sig) || '' };
      if (it.kind === 'adr') next.number = isNum(it.number) ? it.number : old ? old.number : Math.min(nextNumber(st), 9999);
      if (old) {
        st.items[st.items.indexOf(old)] = next;
        if (same && same !== old) st.items.splice(st.items.indexOf(same), 1);
      } else st.items.push(next);
      if (sig) { delete st.decided[sig]; st.decided[sig] = 'ok'; }
    });
  }

  /* ------------------------------------------------------------------- esportazione */

  const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '') || 'decisione';
  const adrFile = (it) => `${String(it.number).padStart(4, '0')}-${slug(it.name)}.md`;
  const byKind = (kind) => state.items.filter((x) => x.kind === kind)
    .sort((a, b) => (kind === 'adr' ? a.number - b.number : a.name.localeCompare(b.name, 'it')));

  const glossaryMd = () => '# Glossario\n\n' + byKind('glossary')
    .map((t) => `**${t.name}**:\n${t.definition}\n${t.avoid ? `_Evitare_: ${t.avoid}\n` : ''}`).join('\n');
  const adrMd = (it) => `# ${it.name}\n\n${it.body}\n`;

  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /* --------------------------------------------------------------------- interfaccia */

  function say(text, bad) { if (typeof toast === 'function') toast(text, bad); }
  function h(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...kids.filter((k) => k != null && k !== false && k !== ''));
    return e;
  }
  function btn(label, cls, onclick, key, aria) {
    const b = h('button', 'btn sm ' + cls, label);
    b.type = 'button';
    if (key) b.dataset.pdecKey = key;
    if (aria) b.setAttribute('aria-label', aria);
    b.addEventListener('click', onclick);
    return b;
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function build() {
    const count = h('span', 'pdec-count');
    const total = h('span', 'pdec-total');
    const toggle = h('button', 'pdec-toggle', h('span', 'pdec-chev'), h('span', 'pdec-title', 'Glossario e decisioni'), total, count);
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', 'pdec-body');
    toggle.addEventListener('click', () => { expanded = !expanded; showBody(); });
    const live = h('span', 'pdec-sr');
    live.setAttribute('role', 'status');
    const add = h('div', 'pdec-add',
      btn('Aggiungi termine', '', () => openForm({ kind: 'glossary' }), 'add-glossary'),
      btn('Aggiungi decisione', '', () => openForm({ kind: 'adr' }), 'add-adr'));
    const slot = h('div', 'pdec-slot');
    const list = h('div', 'pdec-lists');
    const body = h('div', 'pdec-body', add, slot, list);
    body.id = 'pdec-body';
    root = h('section', 'pdec', toggle, live, body);
    root.setAttribute('aria-label', 'Glossario e decisioni della conversazione');
    ui = { toggle, count, total, live, slot, list, body };
    showBody();
  }

  function showBody() {
    ui.toggle.setAttribute('aria-expanded', String(expanded));
    ui.body.hidden = !expanded;
  }

  function focusKey(key) {
    const b = [...root.querySelectorAll('[data-pdec-key]')].find((x) => x.dataset.pdecKey === key);
    if (b) b.focus();
    return Boolean(b);
  }

  // Dopo una scelta il fuoco passa alla proposta successiva, altrimenti all'intestazione.
  function focusNext(i = 0) {
    const p = pending();
    if (!p.length || !focusKey('ok-' + p[Math.min(i, p.length - 1)].sig)) ui.toggle.focus();
  }

  function proposalCard(p, i) {
    const t = twin(p);
    const adr = p.kind === 'adr';
    const bad = check(p);
    const what = p.name || (adr ? 'decisione senza titolo' : 'termine da completare');
    const named = (label) => `${label}: ${what}`;
    const review = () => openForm(p, { sig: p.sig });
    const yes = t ? 'Approva e sostituisci' : 'Approva';
    const approve = bad
      ? btn('Completa e approva', 'primary', review, 'ok-' + p.sig, named('Completa e approva'))
      : btn(yes, 'primary', () => {
        const { sig, ...it } = p;
        if (store(conv, it, { sig })) { dropForm('sig', sig); focusNext(i); }
      }, 'ok-' + p.sig, named(yes));
    const no = btn('Scarta', 'ghost', () => {
      if (commit(conv, (st) => { delete st.decided[p.sig]; st.decided[p.sig] = 'no'; })) { dropForm('sig', p.sig); focusNext(i); }
    }, 'no-' + p.sig, named('Scarta'));
    return h('li', 'pdec-item pdec-new',
      h('div', 'pdec-head', h('span', 'pdec-kind pdec-' + p.kind, adr ? 'Decisione' : 'Termine'), h('b', 'pdec-name', p.name || 'Senza nome')),
      h('div', 'pdec-text', adr ? p.body : p.definition),
      p.avoid && h('div', 'pdec-note', 'Da evitare: ' + p.avoid),
      t && h('div', 'pdec-was', h('b', '', 'Ora approvato: '), adr ? t.body : t.definition + (t.avoid ? `\nDa evitare: ${t.avoid}` : '')),
      bad && h('div', 'pdec-note', bad[1]),
      h('div', 'pdec-acts', approve, !bad && btn('Modifica', '', review, 'edit-' + p.sig, named('Modifica')), no));
  }

  function itemRow(it) {
    const adr = it.kind === 'adr';
    const acts = h('div', 'pdec-acts',
      adr && btn('Esporta', 'ghost', () => download(adrFile(it), adrMd(it)), 'exp-' + it.id, `Esporta ${adrFile(it)}`),
      btn('Modifica', 'ghost', () => openForm(it, { itemId: it.id }), 'edit-' + it.id, `Modifica: ${it.name}`),
      btn('Elimina', 'ghost', () => {
        if (!confirm(`Eliminare «${it.name}» da questa conversazione?`)) return;
        const ok = commit(conv, (st) => {
          st.items = st.items.filter((x) => x.id !== it.id);
          if (it.sig) st.decided[it.sig] = 'no';
        });
        if (ok) { dropForm('itemId', it.id); ui.toggle.focus(); }
      }, 'del-' + it.id, `Elimina: ${it.name}`));
    if (!adr) {
      return h('li', 'pdec-item', h('div', 'pdec-head', h('b', 'pdec-name', it.name), acts),
        h('div', 'pdec-text', it.definition), it.avoid && h('div', 'pdec-note', 'Da evitare: ' + it.avoid));
    }
    const sum = h('summary', '', 'Leggi la decisione');
    sum.dataset.pdecKey = 'sum-' + it.id;
    const det = h('details', '', sum, h('div', 'pdec-text', it.body));
    det.open = openAdr.has(it.id);
    det.addEventListener('toggle', () => { if (det.open) openAdr.add(it.id); else openAdr.delete(it.id); });
    return h('li', 'pdec-item', h('div', 'pdec-head', h('b', 'pdec-name', it.name), acts), h('code', 'pdec-file', adrFile(it)), det);
  }

  function group(title, rows, extra, hint) {
    const ul = h('ul', 'pdec-list', ...rows);
    ul.setAttribute('role', 'list');
    return h('div', 'pdec-group', h('div', 'pdec-ghead', h('h3', '', title), extra), hint && h('p', 'pdec-hint', hint), ul);
  }

  function render() {
    if (!root) return;
    const props = conv == null ? [] : pending();
    const form = forms.get(conv);
    root.hidden = conv == null || !(wanted || found.length || state.items.length || form);
    if (ui.slot.firstChild !== (form ? form.el : null)) ui.slot.replaceChildren(...(form ? [form.el] : []));

    const back = dismissed();
    const now = JSON.stringify([conv, props.map((p) => p.sig), back.map((p) => p.sig), state.items]);
    if (now === drawn) return;
    const sameChat = drawnConv === conv;
    drawn = now; drawnConv = conv;

    const terms = byKind('glossary'), adrs = byKind('adr');
    ui.count.textContent = props.length ? `${props.length} da rivedere` : '';
    ui.count.hidden = !props.length;
    ui.total.textContent = [terms.length && plural(terms.length, 'termine', 'termini'), adrs.length && plural(adrs.length, 'decisione', 'decisioni')].filter(Boolean).join(', ');
    // Si annuncia solo l'arrivo di proposte nella chat aperta.
    if (!sameChat) ui.live.textContent = '';
    else if (props.length > lastCount) ui.live.textContent = `Glossario e decisioni: ${plural(props.length, 'proposta', 'proposte')} da rivedere.`;
    lastCount = props.length;

    const active = ui.list.contains(document.activeElement) ? document.activeElement.dataset.pdecKey : null;
    const groups = [];
    if (props.length) groups.push(group('Da rivedere', props.map(proposalCard), null, props.some((p) => p.kind === 'adr') && GATES));
    if (terms.length) groups.push(group('Glossario', terms.map(itemRow), btn('Esporta GLOSSARY.md', '', () => download('GLOSSARY.md', glossaryMd()), 'exp-glossary')));
    if (adrs.length) groups.push(group('Decisioni (ADR)', adrs.map(itemRow)));
    if (!groups.length) groups.push(h('p', 'pdec-hint', 'Quando il modello propone un termine o una decisione, lo trovi qui da approvare, correggere o scartare. Puoi anche aggiungerli a mano.'));
    if (back.length) {
      groups.push(btn(`Ripristina le proposte scartate (${back.length})`, 'ghost', () => {
        if (commit(conv, (st) => { for (const p of back) delete st.decided[p.sig]; })) focusNext();
      }, 'restore'));
    }
    const top = ui.body.scrollTop;
    ui.list.replaceChildren(...groups);
    ui.body.scrollTop = sameChat ? top : 0;
    if (active && sameChat) focusKey(active);
  }

  /* ---------------------------------------------------------------------- modulo */

  function dropForm(prop, value) {
    const f = forms.get(conv);
    if (f && f[prop] === value) { forms.delete(conv); render(); }
  }

  // values: voce da cui partire. ctx.sig = proposta da approvare, ctx.itemId = voce da correggere.
  function openForm(values, ctx = {}) {
    const id = conv;
    if (id == null) return;
    const current = forms.get(id);
    if (current && current.dirty() && !confirm('C\'è già un modulo aperto con modifiche non salvate. Vuoi abbandonarle?')) { current.focus(); return; }

    const adr = values.kind === 'adr';
    const fields = {};
    const n = ++uid;
    const error = h('p', 'pdec-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;

    const field = (key, label, value, opts = {}) => {
      const input = h(opts.rows ? 'textarea' : 'input', '');
      if (opts.rows) input.rows = opts.rows; else input.type = opts.type || 'text';
      if (opts.type === 'number') { input.min = 1; input.max = 9999; input.step = 1; }
      input.value = value;
      input.id = `pdec-${key}-${n}`;
      const hint = opts.hint && h('small', '', opts.hint);
      if (hint) { hint.id = input.id + '-h'; input.setAttribute('aria-describedby', hint.id); }
      const lab = h('label', '', label);
      lab.htmlFor = input.id;
      fields[key] = input;
      return h('div', 'pdec-field pdec-f-' + key, lab, input, hint);
    };

    const t = !ctx.itemId && twin(values);
    const rows = [field('name', adr ? 'Titolo' : 'Termine', values.name || '')];
    if (adr) {
      rows.push(field('number', 'Numero', String(values.number || (t ? t.number : Math.min(nextNumber(state), 9999))), { type: 'number', hint: 'Cambialo se nel progetto ci sono già altre ADR.' }));
      rows.push(field('body', 'Contesto, scelta e motivo', values.body || '', { rows: 6, hint: GATES }));
    } else {
      rows.push(field('definition', 'Definizione', values.definition || '', { rows: 3, hint: 'Una o due frasi su che cosa è, senza dettagli tecnici.' }));
      rows.push(field('avoid', 'Parole da evitare (facoltativo)', values.avoid || '', { hint: 'Sinonimi da non usare, separati da virgole.' }));
    }
    const snapshot = () => JSON.stringify(Object.values(fields).map((f) => f.value));

    const verb = ctx.sig ? 'Approva' : ctx.itemId ? 'Salva' : 'Aggiungi';
    let replacing = null;
    const fail = (key, text) => {
      for (const f of Object.values(fields)) f.removeAttribute('aria-invalid');
      error.textContent = text; error.hidden = false;
      if (key) { fields[key].setAttribute('aria-invalid', 'true'); fields[key].focus(); }
    };
    const close = () => {
      forms.delete(id); render();
      const back = ctx.itemId ? 'edit-' + ctx.itemId : ctx.sig ? 'ok-' + ctx.sig : 'add-' + values.kind;
      if (!focusKey(back)) focusNext();
    };
    const submit = () => {
      const it = adr
        ? { kind: 'adr', name: cleanName(fields.name.value), number: Number(fields.number.value), body: fields.body.value.trim() }
        : { kind: 'glossary', name: cleanName(fields.name.value), definition: fields.definition.value.trim(), avoid: clean(fields.avoid.value) };
      const bad = check(it);
      if (bad) return fail(...bad);
      const st = load(id);
      const same = st.items.find((x) => x.id !== ctx.itemId && sameName(x, it));
      if (adr) {
        if (!isNum(it.number)) return fail('number', 'Il numero va da 1 a 9999.');
        const clash = st.items.find((x) => x.kind === 'adr' && x.number === it.number && x.id !== ctx.itemId && x !== same);
        if (clash) return fail('number', `Il numero ${it.number} è già usato da «${clash.name}».`);
      }
      if (same && replacing !== nameKey(it)) {
        replacing = nameKey(it);
        ok.textContent = verb + ' e sostituisci';
        return fail(null, `«${same.name}» è già tra le voci approvate. Premi di nuovo per sostituirla, oppure cambia nome.`);
      }
      if (store(id, it, ctx)) close();
    };

    const ok = btn(verb, 'primary', submit);
    const title = (ctx.sig ? 'Rivedi ' : ctx.itemId ? 'Modifica ' : 'Aggiungi ') + (adr ? 'decisione' : 'termine');
    const el = h('div', 'pdec-form', h('h3', '', title), ...rows, error, h('div', 'pdec-acts', ok, btn('Annulla', 'ghost', close)));
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', title);
    const initial = snapshot();
    const form = { el, sig: ctx.sig, itemId: ctx.itemId, dirty: () => snapshot() !== initial, focus: () => fields.name.focus() };
    // Non è un <form>: può stare anche dentro quello della chat senza inviarlo.
    el.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const tag = e.target.tagName;
      if (e.key === 'Enter' && (tag === 'INPUT' || (tag === 'TEXTAREA' && (e.ctrlKey || e.metaKey)))) { e.preventDefault(); e.stopPropagation(); submit(); }
      else if (e.key === 'Escape') { e.stopPropagation(); if (!form.dirty()) close(); }
    });
    fields.name.addEventListener('input', () => { replacing = null; ok.textContent = verb; });
    forms.set(id, form);
    render();
    form.focus();
  }

  /* ------------------------------------------------------------------------- API */

  const idOf = (v) => (v == null || v === '' ? null : String(v));

  function mount(el) {
    if (!root) build();
    if (root.parentNode !== el) el.append(root);
    render();
  }

  function update(conversationId, messages, skillIds) {
    const id = idOf(conversationId);
    if (id !== conv) { conv = id; cache = []; state = id == null ? { items: [], decided: {} } : load(id); }
    found = id == null ? [] : collect(messages);
    wanted = (Array.isArray(skillIds) ? skillIds : []).some((s) => {
      const k = String(s).toLowerCase().replace(/[\s_]+/g, '-');
      return SKILLS.some((name) => k.includes(name));
    });
    render();
  }

  function forget(conversationId) {
    const id = idOf(conversationId);
    if (id == null) return;
    try { localStorage.removeItem(PREFIX + id); } catch { /* archivio non disponibile: niente da togliere */ }
    forms.delete(id);
    if (id === conv) update(null);
  }

  window.addEventListener('storage', (e) => {
    if (conv != null && (e.key === null || e.key === PREFIX + conv)) { state = load(conv); render(); }
  });

  window.PlanciaDecisions = { mount, update, forget };
})();
