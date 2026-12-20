/* Plancia: glossario e decisioni (ADR) di una conversazione.
   Legge dai messaggi del modello i blocchi ```glossary e ```adr e li propone: entra nel
   glossario o nell'elenco delle decisioni solo ciò che la persona approva.
   Tutto resta in localStorage, una chiave per conversazione. I file si ottengono solo con
   «Export»: qui non si scrive in nessun progetto e il testo del modello è sempre testo semplice.

   window.PlanciaDecisions = { mount(el), update(conversationId, messages, skillIds), forget(conversationId) } */
(() => {
  'use strict';

  const PREFIX = 'plancia.decisions.';
  const SKILLS = ['grill-with-docs', 'domain-modeling'];
  const MAX = { items: 400, decided: 1000, proposals: 100, name: 160, avoid: 400, definition: 4000, body: 30000 };
  const GATES = 'An ADR is only worthwhile if the decision is hard to reverse, would surprise someone without the context, and involves a real trade-off. If any of the three is missing, dismiss it.';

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

  const nameKey = (it) => clean(it.name).toLocaleLowerCase('en');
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
      say('Storage is full: the change was not saved. Export the files or delete some chats.', true);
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
    if (!it.name) return ['name', adr ? 'Enter a title for the decision.' : 'Enter the term.'];
    if (it.name.length > MAX.name) return ['name', `Too long: maximum ${MAX.name.toLocaleString('en-US')} characters.`];
    if (adr) {
      if (!it.body) return ['body', 'Describe what was decided and why.'];
      if (it.body.length > MAX.body) return ['body', `Text too long: maximum ${MAX.body.toLocaleString('en-US')} characters.`];
      return null;
    }
    if (!it.definition) return ['definition', 'Enter the definition.'];
    if (it.definition.length > MAX.definition) return ['definition', `Definition too long: maximum ${MAX.definition.toLocaleString('en-US')} characters.`];
    if (it.avoid.length > MAX.avoid) return ['avoid', `Too long: maximum ${MAX.avoid.toLocaleString('en-US')} characters.`];
    return null;
  }

  // Aggiunge o sostituisce una voce approvata. La voce sostituita conserva id e numero.
  function store(id, it, { itemId, sig } = {}) {
    const before = load(id);
    if (!twin(it, before) && !before.items.some((x) => x.id === itemId) && before.items.length >= MAX.items) {
      say(`This chat already has ${MAX.items} entries. Delete some first.`, true);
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
    .replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '') || 'decision';
  const adrFile = (it) => `${String(it.number).padStart(4, '0')}-${slug(it.name)}.md`;
  const byKind = (kind) => state.items.filter((x) => x.kind === kind)
    .sort((a, b) => (kind === 'adr' ? a.number - b.number : a.name.localeCompare(b.name, 'en')));

  const glossaryMd = () => '# Glossary\n\n' + byKind('glossary')
    .map((t) => `**${t.name}**:\n${t.definition}\n${t.avoid ? `_Avoid_: ${t.avoid}\n` : ''}`).join('\n');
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
    const toggle = h('button', 'pdec-toggle', h('span', 'pdec-chev'), h('span', 'pdec-title', 'Glossary and decisions'), total, count);
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', 'pdec-body');
    toggle.addEventListener('click', () => { expanded = !expanded; showBody(); });
    const live = h('span', 'pdec-sr');
    live.setAttribute('role', 'status');
    const add = h('div', 'pdec-add',
      btn('Add term', '', () => openForm({ kind: 'glossary' }), 'add-glossary'),
      btn('Add decision', '', () => openForm({ kind: 'adr' }), 'add-adr'));
    const slot = h('div', 'pdec-slot');
    const list = h('div', 'pdec-lists');
    const body = h('div', 'pdec-body', add, slot, list);
    body.id = 'pdec-body';
    root = h('section', 'pdec', toggle, live, body);
    root.setAttribute('aria-label', 'Conversation glossary and decisions');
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
    const what = p.name || (adr ? 'untitled decision' : 'incomplete term');
    const named = (label) => `${label}: ${what}`;
    const review = () => openForm(p, { sig: p.sig });
    const yes = t ? 'Approve and replace' : 'Approve';
    const approve = bad
      ? btn('Complete and approve', 'primary', review, 'ok-' + p.sig, named('Complete and approve'))
      : btn(yes, 'primary', () => {
        const { sig, ...it } = p;
        if (store(conv, it, { sig })) { dropForm('sig', sig); focusNext(i); }
      }, 'ok-' + p.sig, named(yes));
    const no = btn('Dismiss', 'ghost', () => {
      if (commit(conv, (st) => { delete st.decided[p.sig]; st.decided[p.sig] = 'no'; })) { dropForm('sig', p.sig); focusNext(i); }
    }, 'no-' + p.sig, named('Dismiss'));
    return h('li', 'pdec-item pdec-new',
      h('div', 'pdec-head', h('span', 'pdec-kind pdec-' + p.kind, adr ? 'Decision' : 'Term'), h('b', 'pdec-name', p.name || 'Untitled')),
      h('div', 'pdec-text', adr ? p.body : p.definition),
      p.avoid && h('div', 'pdec-note', 'Avoid: ' + p.avoid),
      t && h('div', 'pdec-was', h('b', '', 'Currently approved: '), adr ? t.body : t.definition + (t.avoid ? `\nAvoid: ${t.avoid}` : '')),
      bad && h('div', 'pdec-note', bad[1]),
      h('div', 'pdec-acts', approve, !bad && btn('Edit', '', review, 'edit-' + p.sig, named('Edit')), no));
  }

  function itemRow(it) {
    const adr = it.kind === 'adr';
    const acts = h('div', 'pdec-acts',
      adr && btn('Export', 'ghost', () => download(adrFile(it), adrMd(it)), 'exp-' + it.id, `Export ${adrFile(it)}`),
      btn('Edit', 'ghost', () => openForm(it, { itemId: it.id }), 'edit-' + it.id, `Edit: ${it.name}`),
      btn('Delete', 'ghost', () => {
        if (!confirm(`Delete “${it.name}” from this conversation?`)) return;
        const ok = commit(conv, (st) => {
          st.items = st.items.filter((x) => x.id !== it.id);
          if (it.sig) st.decided[it.sig] = 'no';
        });
        if (ok) { dropForm('itemId', it.id); ui.toggle.focus(); }
      }, 'del-' + it.id, `Delete: ${it.name}`));
    if (!adr) {
      return h('li', 'pdec-item', h('div', 'pdec-head', h('b', 'pdec-name', it.name), acts),
        h('div', 'pdec-text', it.definition), it.avoid && h('div', 'pdec-note', 'Avoid: ' + it.avoid));
    }
    const sum = h('summary', '', 'Read the decision');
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
    ui.count.textContent = props.length ? `${props.length} to review` : '';
    ui.count.hidden = !props.length;
    ui.total.textContent = [terms.length && plural(terms.length, 'term', 'terms'), adrs.length && plural(adrs.length, 'decision', 'decisions')].filter(Boolean).join(', ');
    // Si annuncia solo l'arrivo di proposte nella chat aperta.
    if (!sameChat) ui.live.textContent = '';
    else if (props.length > lastCount) ui.live.textContent = `Glossary and decisions: ${plural(props.length, 'proposal', 'proposals')} to review.`;
    lastCount = props.length;

    const active = ui.list.contains(document.activeElement) ? document.activeElement.dataset.pdecKey : null;
    const groups = [];
    if (props.length) groups.push(group('To review', props.map(proposalCard), null, props.some((p) => p.kind === 'adr') && GATES));
    if (terms.length) groups.push(group('Glossary', terms.map(itemRow), btn('Export GLOSSARY.md', '', () => download('GLOSSARY.md', glossaryMd()), 'exp-glossary')));
    if (adrs.length) groups.push(group('Decisions (ADR)', adrs.map(itemRow)));
    if (!groups.length) groups.push(h('p', 'pdec-hint', 'When the model proposes a term or decision, it appears here for you to approve, edit, or dismiss. You can also add them manually.'));
    if (back.length) {
      groups.push(btn(`Restore dismissed proposals (${back.length})`, 'ghost', () => {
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
    if (current && current.dirty() && !confirm('A form with unsaved changes is already open. Discard those changes?')) { current.focus(); return; }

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
    const rows = [field('name', adr ? 'Title' : 'Term', values.name || '')];
    if (adr) {
      rows.push(field('number', 'Number', String(values.number || (t ? t.number : Math.min(nextNumber(state), 9999))), { type: 'number', hint: 'Change it if the project already has other ADRs.' }));
      rows.push(field('body', 'Context, choice, and rationale', values.body || '', { rows: 6, hint: GATES }));
    } else {
      rows.push(field('definition', 'Definition', values.definition || '', { rows: 3, hint: 'One or two sentences on what it is, without technical details.' }));
      rows.push(field('avoid', 'Words to avoid (optional)', values.avoid || '', { hint: 'Synonyms not to use, separated by commas.' }));
    }
    const snapshot = () => JSON.stringify(Object.values(fields).map((f) => f.value));

    const verb = ctx.sig ? 'Approve' : ctx.itemId ? 'Save' : 'Add';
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
        if (!isNum(it.number)) return fail('number', 'The number must be a whole number from 1 to 9,999.');
        const clash = st.items.find((x) => x.kind === 'adr' && x.number === it.number && x.id !== ctx.itemId && x !== same);
        if (clash) return fail('number', `Number ${it.number} is already used by “${clash.name}”.`);
      }
      if (same && replacing !== nameKey(it)) {
        replacing = nameKey(it);
        ok.textContent = verb + ' and replace';
        return fail(null, `“${same.name}” is already an approved entry. Press again to replace it, or change the name.`);
      }
      if (store(id, it, ctx)) close();
    };

    const ok = btn(verb, 'primary', submit);
    const title = (ctx.sig ? 'Review ' : ctx.itemId ? 'Edit ' : 'Add ') + (adr ? 'decision' : 'term');
    const el = h('div', 'pdec-form', h('h3', '', title), ...rows, error, h('div', 'pdec-acts', ok, btn('Cancel', 'ghost', close)));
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
