'use strict';
// Scheda Chat: conversazioni con il modello acceso, via POST /api/chat (NDJSON).
// Il testo del modello non diventa mai HTML: ogni nodo nasce da createElement e
// textContent. Il codice si copia o si apre nel Viewer solo su richiesta.
(() => {
  const KEY = 'plancia.chats.v1', OPT_KEY = 'plancia.chat.opts', SKILL_KEY = 'plancia.skillIds', SIDE_KEY = 'plancia.chat.side';
  const MAX_CHATS = 60;            // conversazioni conservate
  const MAX_STORE = 2500000;       // caratteri totali in archivio (il browser ne regge circa 5 milioni)
  const MAX_CHAT = 600000;         // caratteri per conversazione: oltre, se ne apre una nuova
  const MAX_REASONING = 40000;     // caratteri di ragionamento conservati per risposta
  const MAX_TOKENS = 131072;
  // Comandi: /nome all'inizio del messaggio attiva la skill con lo stesso identificativo.
  const COMMANDS = {
    'grill-with-docs': 'Intervista di progetto con glossario e decisioni',
    grilling: 'Intervista mirata per chiarire un\'idea',
    'domain-modeling': 'Termini e regole del dominio',
    'to-spec': 'Scrive la specifica',
    'to-tickets': 'Divide il lavoro in attività',
    implement: 'Realizza un\'attività',
    tdd: 'Sviluppo guidato dai test',
    'code-review': 'Revisione di una modifica',
    retro: 'Retrospettiva del progetto',
  };

  let root = null;                 // radice della scheda
  const R = {};                    // riferimenti ai nodi fissi
  let st = null, shown = false;    // ultimo stato di Plancia e visibilità della scheda
  let chats = [], chat = null;     // cronologia e conversazione aperta
  let run = null;                  // risposta in corso: una sola alla volta
  let lib = null, libError = null, libSeq = 0;
  let skillIds = [], lastPre = null;
  let panel = null;                // model | skill | prompt | param | slash
  let saveFailed = false, engineSig = null, modelSig = null;
  let slash = [], slashAt = 0;     // comandi proposti mentre si scrive «/…» e quello evidenziato
  const pendingPrompt = [];
  const views = new Map();         // messaggio -> nodi disegnati
  const opts = { maxTokens: 4096, temperature: 0.7 };

  // ---------------------------------------------------------------- utilità
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c);
    return el;
  }
  const btn = (label, cls, fn, props) => h('button', { type: 'button', class: 'btn ' + cls, on: fn ? { click: fn } : null, ...props }, label);
  const clear = (el) => el.replaceChildren();
  const ICON = {
    plus: 'M12 5v14M5 12h14',
    side: 'M4 5h16v14H4zM9.5 5v14',
    trash: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.9 12.5h9.2L17.5 7M10.2 10.5v5.5M13.8 10.5v5.5',
    copy: 'M9 9h10.5v10.5H9zM6 15H4.5V4.5H15V6',
    redo: 'M19.5 5v5h-5M19 10a7.5 7.5 0 1 0 .3 4',
    send: 'M12 19V5.5M6 11.5l6-6 6 6',
    down: 'M12 5v13.5M6 12.5l6 6 6-6',
    chev: 'm7.5 10 4.5 4.5 4.5-4.5',
    skill: 'm12 3.5 2.3 6.2 6.2 2.3-6.2 2.3L12 20.5l-2.3-6.2L3.5 12l6.2-2.3z',
    prompt: 'M6 4.5h12v15H6zM9 9h6M9 12.5h6M9 16h3',
    param: 'M4 8h8M17 8h3M4 16h3M12 16h8M14.5 5.5v5M9.5 13.5v5',
    view: 'M14 4.5h5.5V10M19.5 4.5 11 13M17.5 13.5v6h-13v-13h6',
  };
  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: 'pc-ic', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
    p.setAttribute('d', ICON[name]);
    svg.append(p);
    return svg;
  }
  const face = (name, label) => [icon(name), h('span', { class: 'pc-lbl' }, label)];
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const secs = (ms) => (ms < 1000 ? Math.round(ms) + ' ms' : ms < 60000 ? num(ms / 1000, 1) + ' s' : Math.floor(ms / 60000) + ' min ' + Math.floor((ms % 60000) / 1000) + ' s');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const plural = (n, one, many) => `${int(n)} ${n === 1 ? one : many}`;
  const go = (tab) => { if (typeof window.planciaGo === 'function') window.planciaGo(tab); };

  function dateLabel(t) {
    const d = new Date(t);
    const time = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? 'oggi, ' + time : d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + time;
  }

  async function copy(text, button) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      // Appunti moderni negati (finestra senza fuoco, permesso): si prova la via classica.
      const t = h('textarea', { class: 'pc-offscreen', 'aria-hidden': 'true' });
      t.value = text;
      document.body.append(t);
      t.select();
      try { ok = document.execCommand('copy'); } catch { /* sotto si avvisa */ }
      t.remove();
      button.focus();
    }
    if (!ok) { toast('Copia non riuscita: seleziona il testo e usa Ctrl+C.', true); return; }
    const el = button.querySelector('.pc-lbl') || button;
    const label = button.dataset.label || (button.dataset.label = el.textContent);
    el.textContent = 'Copiato';
    clearTimeout(button.copyTimer);
    button.copyTimer = setTimeout(() => { el.textContent = label; }, 1600);
  }

  // -------------------------------------------------------------- archivio
  const str = (v) => (typeof v === 'string' ? v : '');
  const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  const METRICS = ['ms', 'firstTokMs', 'promptTokens', 'outputTokens', 'tokS', 'prefillTokS'];
  function pickMetrics(o) {
    const m = {};
    for (const k of METRICS) if (o && isNum(o[k])) m[k] = o[k];
    return m;
  }

  function cleanMessage(m) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return null;
    const out = { role: m.role, content: m.content, at: isNum(m.at) ? m.at : Date.now() };
    if (m.role === 'user') { out.skills = strings(m.skills); return out; }
    // "streaming" in archivio vuol dire che la pagina è stata chiusa a metà risposta.
    out.state = ['done', 'stopped', 'error', 'interrupted'].includes(m.state) ? m.state : 'interrupted';
    out.error = str(m.error); out.model = str(m.model); out.reasoning = str(m.reasoning);
    out.metrics = pickMetrics(m.metrics);
    if (isNum(m.limit)) out.limit = m.limit;
    return out;
  }

  function readStore() {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    const seen = new Set();
    return (Array.isArray(raw.chats) ? raw.chats : []).map((c) => {
      if (!c || typeof c.id !== 'string' || seen.has(c.id) || !Array.isArray(c.messages)) return null;
      seen.add(c.id);
      const messages = c.messages.map(cleanMessage).filter(Boolean);
      return messages.length ? { id: c.id, title: str(c.title) || 'Conversazione', updated: isNum(c.updated) ? c.updated : 0, skillIds: strings(c.skillIds), messages } : null;
    }).filter(Boolean).sort((a, b) => b.updated - a.updated);
  }

  // Plancia può essere aperta in due finestre: prima di scrivere si rilegge l'archivio
  // e si cambia solo ciò che riguarda questa, tenendo vivi gli oggetti in uso.
  function currentList() {
    if (saveFailed) return chats.slice();
    let list;
    try { list = readStore(); } catch { return chats.slice(); }
    const live = [chat, run && run.chat].filter(Boolean);
    return list.map((c) => live.find((x) => x.id === c.id) || c);
  }

  function writeList(list, keepId) {
    const keep = new Set([keepId, run && !run.discarded && run.chat.id]);
    const packed = list.sort((a, b) => b.updated - a.updated).map((c) => ({ c, s: JSON.stringify(c) }));
    let size = packed.reduce((a, p) => a + p.s.length, 0);
    const dropped = [];
    for (let i = packed.length - 1; i >= 0 && (packed.length > MAX_CHATS || size > MAX_STORE); i--) {
      if (keep.has(packed[i].c.id)) continue;
      size -= packed[i].s.length;
      dropped.push(packed[i].c.title);
      packed.splice(i, 1);
    }
    chats = packed.map((p) => p.c);
    try {
      localStorage.setItem(KEY, `{"v":1,"chats":[${packed.map((p) => p.s).join(',')}]}`);
      saveFailed = false;
    } catch {
      if (!saveFailed) toast('La cronologia non si può salvare: le modifiche restano solo finché la pagina è aperta.', true);
      saveFailed = true;
    }
    if (dropped.length) toast(`Cronologia piena: ${dropped.length === 1 ? `eliminata la conversazione più vecchia, «${dropped[0]}»` : `eliminate le ${dropped.length} conversazioni più vecchie`}.`);
  }

  function persist(c) {
    const list = currentList().filter((x) => x.id !== c.id);
    list.push(c);
    writeList(list, c.id);
  }

  // ------------------------------------------------------------ conversazioni
  const blank = () => ({ id: uid(), title: 'Nuova conversazione', updated: Date.now(), skillIds: [], messages: [] });
  const readPre = () => { try { return localStorage.getItem(SKILL_KEY) || '[]'; } catch { return '[]'; } };
  const parseIds = (raw) => { try { return [...new Set(strings(JSON.parse(raw)))]; } catch { return []; } };

  function openChat(c) {
    chat = c;
    if (c.messages.length) skillIds = c.skillIds.slice();
    else { lastPre = readPre(); skillIds = parseIds(lastPre); }
    setHistory(false);
    drawAll();
    R.thread.scrollTop = R.thread.scrollHeight;
    R.down.hidden = true;
  }

  function newChat() {
    openChat(chat && !chat.messages.length ? chat : blank());
    R.input.focus();
  }

  function removeChats(ids) {
    const gone = new Set(ids);
    for (const id of gone) window.PlanciaDecisions?.forget(id);
    if (run && gone.has(run.chat.id)) { run.discarded = true; stop(); }
    writeList(currentList().filter((c) => !gone.has(c.id)));
    if (gone.has(chat.id)) openChat(blank()); else drawHistory();
    R.newBtn.focus();
  }

  // Eliminare chiede un secondo clic sullo stesso pulsante, entro pochi secondi.
  function armed(label, confirmLabel, cls, fn, props) {
    let timer = null;
    const name = props && props['aria-label'];
    const rest = () => { b.replaceChildren(typeof label === 'function' ? label() : label); if (name) b.setAttribute('aria-label', name); };
    const reset = () => { clearTimeout(timer); timer = null; rest(); b.classList.remove('armed'); };
    const b = btn('', cls, () => {
      if (timer) { reset(); fn(); return; }
      b.textContent = confirmLabel;
      b.removeAttribute('aria-label');
      b.classList.add('armed');
      timer = setTimeout(reset, 4000);
    }, props);
    b.addEventListener('blur', () => { if (timer) reset(); });
    rest();
    return b;
  }

  function dayGroup(t) {
    const n = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
    return n <= 0 ? 'Oggi' : n === 1 ? 'Ieri' : n < 7 ? 'Ultimi 7 giorni' : n < 30 ? 'Ultimi 30 giorni' : 'Meno recenti';
  }
  function shortDate(t) {
    const d = new Date(t), now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('it-IT', d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { month: 'short', year: 'numeric' });
  }

  function drawHistory() {
    clear(R.list);
    const q = R.find.value.trim().toLowerCase();
    const found = q ? chats.filter((c) => c.title.toLowerCase().includes(q) || c.messages.some((m) => m.content.toLowerCase().includes(q))) : chats;
    if (!found.length) R.list.append(h('li', { class: 'pc-none' }, q ? 'Nessuna conversazione contiene questo testo.' : 'Le conversazioni compaiono qui dopo il primo messaggio.'));
    let group = null;
    for (const c of found) {
      const on = c.id === chat.id;
      const live = run && run.chat === c;
      const g = dayGroup(c.updated);
      if (g !== group) R.list.append(h('li', { class: 'pc-day' }, group = g));
      R.list.append(h('li', { class: 'pc-item' + (on ? ' on' : '') },
        h('button', { type: 'button', class: 'pc-open', title: `${c.title}\n${dateLabel(c.updated)} · ${plural(c.messages.length, 'messaggio', 'messaggi')}`, 'aria-current': on ? 'true' : null, on: { click: () => { if (c.id !== chat.id) openChat(c); else setHistory(false); } } },
          h('span', { class: 'pc-title' }, c.title),
          live ? h('span', { class: 'pc-live' }, h('span', { class: 'pc-pulse', 'aria-hidden': 'true' }), 'in corso') : h('span', { class: 'pc-when' }, shortDate(c.updated))),
        armed(() => icon('trash'), 'Elimina?', 'ghost sm', () => removeChats([c.id]), { title: 'Elimina la conversazione (chiede conferma)', 'aria-label': `Elimina «${c.title}»` })));
    }
    R.wipe.hidden = !chats.length;
    R.find.hidden = !chats.length && !q;
  }

  // In una scheda stretta la cronologia è un cassetto; in una larga è una colonna che si può chiudere.
  const narrow = () => root.clientWidth <= 820;
  function setHistory(open) {
    root.classList.toggle('hist-open', open);
    R.histBtn.setAttribute('aria-expanded', String(narrow() ? open : !root.classList.contains('side-off')));
  }
  function toggleHistory() {
    if (narrow()) { setHistory(!root.classList.contains('hist-open')); return; }
    const off = root.classList.toggle('side-off');
    try { localStorage.setItem(SIDE_KEY, off ? 'off' : 'on'); } catch { /* vale solo per questa sessione */ }
    setHistory(false);
  }

  // ------------------------------------------------------- testo del modello
  // Markdown essenziale in blocchi: codice, titoli, elenchi, citazioni, tabelle, paragrafi.
  const FENCE = /^([ \t]*)(`{3,}|~{3,})[ \t]*([^`]*)$/;
  const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
  const HEAD = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
  const QUOTE = /^\s*>/;
  const isRule = (l) => l.length < 200 && /^([-*_])\1{2,}$/.test(l.replace(/\s/g, ''));
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const isSep = (l) => l !== undefined && l.includes('-') && l.includes('|') && cells(l).every((c) => /^:?-+:?$/.test(c));

  function parseBlocks(text) {
    // Una pagina HTML o SVG data senza recinto è comunque codice, non prosa.
    if (/^\s*(<!doctype html|<html[\s>]|<svg[\s>])/i.test(text)) return [{ type: 'code', lang: /^\s*<svg/i.test(text) ? 'svg' : 'html', text, open: true }];
    const L = text.split(/\r?\n/), out = [];
    const isTable = (i) => L[i].includes('|') && isSep(L[i + 1]);
    const starts = (i) => FENCE.test(L[i]) || HEAD.test(L[i]) || ITEM.test(L[i]) || QUOTE.test(L[i]) || isRule(L[i]) || isTable(i);
    let i = 0;
    while (i < L.length) {
      const line = L[i];
      let m;
      if (!line.trim()) { i++; continue; }
      if ((m = FENCE.exec(line))) {
        const indent = m[1].length, mark = m[2], body = [];
        let open = true;
        for (i++; i < L.length; i++) {
          const t = L[i].trim();
          if (t.length >= mark.length && t[0] === mark[0] && [...t].every((c) => c === mark[0])) { open = false; i++; break; }
          let k = 0;
          while (k < indent && (L[i][k] === ' ' || L[i][k] === '\t')) k++;
          body.push(L[i].slice(k));
        }
        out.push({ type: 'code', lang: m[3].trim().split(/\s+/)[0].toLowerCase().slice(0, 30), text: body.join('\n'), open });
      } else if ((m = HEAD.exec(line))) {
        out.push({ type: 'head', level: m[1].length, text: m[2].replace(/ #+ *$/, '') });
        i++;
      } else if (isRule(line)) {
        out.push({ type: 'rule', text: '' });
        i++;
      } else if (QUOTE.test(line)) {
        const q = [];
        while (i < L.length && QUOTE.test(L[i])) q.push(L[i++].replace(/^\s*> ?/, ''));
        out.push({ type: 'quote', text: q.join('\n') });
      } else if (isTable(i)) {
        const rows = [cells(line)];
        for (i += 2; i < L.length && L[i].includes('|') && L[i].trim(); i++) rows.push(cells(L[i]));
        out.push({ type: 'table', rows, text: JSON.stringify(rows) });
      } else if (ITEM.test(line)) {
        const items = [];
        while (i < L.length) {
          if ((m = ITEM.exec(L[i])) && !isRule(L[i])) {
            items.push({ level: Math.min(4, Math.floor(m[1].replace(/\t/g, '    ').length / 2)), mark: /\d/.test(m[2]) ? m[2] : '•', text: m[3] });
            i++;
          } else if (L[i].trim() && !starts(i)) items[items.length - 1].text += '\n' + L[i++].trim();
          else if (!L[i].trim() && L[i + 1] !== undefined && ITEM.test(L[i + 1]) && !isRule(L[i + 1])) i++;
          else break;
        }
        out.push({ type: 'list', items, text: JSON.stringify(items) });
      } else {
        const p = [line];
        for (i++; i < L.length && L[i].trim() && !starts(i); i++) p.push(L[i]);
        out.push({ type: 'p', text: p.join('\n') });
      }
    }
    return out;
  }

  function inline(el, text, depth = 0) {
    if (text.length > 20000 || depth > 3) { el.append(text); return el; }
    const re = /(?<!`)(`+)(?!`)([\s\S]+?)(?<!`)\1(?!`)|\*\*(?=\S)([\s\S]+?)\*\*|(?<![\w*])\*(?![\s*])([^*\n]+)\*(?![\w*])/g;
    let at = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > at) el.append(text.slice(at, m.index));
      if (m[1]) el.append(h('code', {}, m[2]));
      else if (m[3] !== undefined) el.append(inline(h('strong'), m[3], depth + 1));
      else el.append(inline(h('em'), m[4], depth + 1));
      at = re.lastIndex;
    }
    if (at < text.length) el.append(text.slice(at));
    return el;
  }

  const VIEWABLE = new Set(['html', 'htm', 'xhtml', 'svg', 'js', 'javascript', 'mjs', 'three', 'threejs', 'three.js', 'json', 'obj', 'wavefront']);
  const looksViewable = (b) => VIEWABLE.has(b.lang) || (!b.lang && /^\s*(<!doctype|<html|<svg|<script|\{\s*"|v\s+-?\d)/i.test(b.text));

  function codeNode(b, live) {
    let cur = b;
    const code = h('code', {}, b.text);
    const view = btn(face('view', 'Apri nel Visore'), 'ghost sm', () => {
      if (!window.PlanciaViewer || typeof window.PlanciaViewer.open !== 'function') { toast('Il Visore non è disponibile.', true); return; }
      try { window.PlanciaViewer.open(cur.text, `${chat.title} (${cur.lang || 'codice'})`); } catch (e) { toast('Il Visore non ha aperto il codice: ' + e.message, true); }
    });
    const cp = btn(face('copy', 'Copia'), 'ghost sm', () => copy(cur.text, cp), { title: 'Copia il codice' });
    const el = h('div', { class: 'pc-code' },
      h('div', { class: 'pc-codebar' }, h('span', { class: 'pc-lang' }, b.lang || 'codice'), view, cp),
      h('pre', { tabindex: '0' }, code));
    const set = (nb, isLive) => {
      if (nb.text !== cur.text) code.textContent = nb.text;
      cur = nb;
      view.hidden = !looksViewable(nb) || (isLive && nb.open);   // un blocco a metà non si apre
    };
    set(b, live);
    return { el, set };
  }

  function blockNode(b) {
    if (b.type === 'head') return inline(h('h' + Math.min(6, b.level + 2), { class: 'pc-h' + Math.min(3, b.level) }), b.text);
    if (b.type === 'rule') return h('hr');
    if (b.type === 'quote') return inline(h('blockquote'), b.text);
    if (b.type === 'list') return h('ul', { class: 'pc-ul' }, b.items.map((it) => h('li', { class: 'lv' + it.level }, h('span', { class: 'pc-mark' }, it.mark), inline(h('span'), it.text))));
    if (b.type === 'table') {
      const [head, ...rows] = b.rows;
      return h('div', { class: 'pc-table', tabindex: '0' }, h('table', {},
        h('thead', {}, h('tr', {}, head.map((c) => inline(h('th', { scope: 'col' }), c)))),
        h('tbody', {}, rows.map((r) => h('tr', {}, head.map((_, k) => inline(h('td'), r[k] || '')))))));
    }
    return inline(h('p'), b.text);
  }

  // Ridisegna solo i blocchi cambiati: durante lo streaming selezione e pulsanti già scritti restano al loro posto.
  function paintText(v, text, live) {
    const blocks = parseBlocks(text);
    blocks.forEach((b, i) => {
      const old = v.blocks[i];
      const sig = [b.type, b.level || '', b.lang || '', b.open ? 1 : 0, b.text].join('\n');
      if (old && old.sig === sig) return;
      if (old && old.code && b.type === 'code' && old.lang === b.lang) { old.code.set(b, live); old.sig = sig; return; }
      const code = b.type === 'code' ? codeNode(b, live) : null;
      const el = code ? code.el : blockNode(b);
      if (old) old.el.replaceWith(el); else v.text.append(el);
      v.blocks[i] = { sig, el, code, lang: b.lang };
    });
    for (const x of v.blocks.splice(blocks.length)) x.el.remove();
  }

  // ---------------------------------------------------------------- messaggi
  function metricList(m) {
    const x = m.metrics || {}, out = [];
    const add = (label, value, title) => out.push(h('div', { title }, h('dt', {}, label), h('dd', {}, value)));
    if (isNum(x.tokS)) add('Velocità', num(x.tokS, 1) + ' token/s', 'Velocità di scrittura misurata');
    if (isNum(x.firstTokMs)) add('Primo token', secs(x.firstTokMs), 'Attesa prima che il modello iniziasse a scrivere');
    if (isNum(x.ms)) add('Durata', secs(x.ms), 'Tempo totale della risposta');
    if (isNum(x.outputTokens)) add('Scritti', int(x.outputTokens) + ' token', 'Token generati');
    if (isNum(x.promptTokens)) add('Letti', int(x.promptTokens) + ' token', 'Token della conversazione letti dal modello');
    if (isNum(x.prefillTokS)) add('Lettura', num(x.prefillTokS, 0) + ' token/s', 'Velocità di lettura della conversazione');
    return out.length ? h('dl', { class: 'pc-metrics' }, out) : null;
  }

  const models = () => window.PlanciaModels;
  // Più configurazioni hanno lo stesso modelId: in quel caso vale il nome del modello, non quello di una a caso.
  const modelName = (id) => {
    const list = (st && st.presets) || [], exact = list.find((x) => x.id === id || x.name === id);
    if (exact) return exact.name;
    const p = list.find((x) => x.modelId === id);
    return (p && models() ? models().title(p) : p && p.name) || id || 'Modello';
  };

  function messageNode(m, last) {
    const v = { blocks: [] };
    if (m.role === 'user') {
      const cp = btn(face('copy', 'Copia'), 'ghost sm', () => copy(m.content, cp), { title: 'Copia il messaggio' });
      v.el = h('article', { class: 'pc-msg user', 'aria-label': 'Il tuo messaggio' },
        h('div', { class: 'pc-bubble' }, m.content),
        h('div', { class: 'pc-foot' }, m.skills && m.skills.length ? h('span', { class: 'pc-note' }, 'Skill: ' + m.skills.join(', ')) : null, cp));
      return v;
    }
    const live = m.state === 'streaming';
    v.text = h('div', { class: 'pc-text' });
    v.statusText = live ? h('span') : null;
    v.el = h('article', { class: 'pc-msg bot', 'aria-label': 'Risposta di ' + modelName(m.model) },
      m.reasoning ? h('details', { class: 'pc-reason' }, h('summary', {}, 'Ragionamento del modello'), h('div', {}, m.reasoning)) : null,
      v.text,
      live ? h('div', { class: 'pc-wait' }, h('span', { class: 'pc-pulse', 'aria-hidden': 'true' }), v.statusText) : null);
    paintText(v, m.content, live);
    if (live) return v;

    const x = m.metrics || {};
    const cut = m.limit && isNum(x.outputTokens) && x.outputTokens >= m.limit;
    const note = (text, cls) => v.el.append(h('div', { class: 'pc-note' + (cls || '') }, text));
    if (m.state === 'error') v.el.append(h('div', { class: 'pc-error' }, h('b', {}, m.content ? 'Risposta interrotta da un errore' : 'Risposta non riuscita'), h('span', {}, m.error || 'Errore sconosciuto.')));
    else if (m.state === 'stopped') note(m.content ? 'Interrotta da te: il testo qui sopra è parziale.' : 'Interrotta prima che il modello scrivesse qualcosa.');
    else if (m.state === 'interrupted') note('La pagina è stata chiusa prima della fine: la risposta è parziale.');
    else if (cut) note(`Raggiunto il limite di ${int(m.limit)} token: la risposta può essere tronca. Puoi alzarlo in Parametri.`, ' warn');
    else if (!m.content) note('Il modello ha chiuso la risposta senza scrivere testo.');
    const foot = h('div', { class: 'pc-foot' });
    if (m.content) { const b = btn(face('copy', 'Copia'), 'ghost sm', () => copy(m.content, b), { title: 'Copia la risposta' }); foot.append(b); }
    if (last) foot.append(btn(face('redo', m.state === 'done' ? 'Rigenera' : 'Riprova'), 'ghost sm', regenerate));
    const brief = [modelName(m.model), isNum(x.tokS) && num(x.tokS, 1) + ' token/s', isNum(x.ms) && secs(x.ms)].filter(Boolean).join(' · ');
    const ml = metricList(m);
    foot.append(ml ? h('details', { class: 'pc-more' }, h('summary', { title: 'Mostra tutte le misure' }, brief), ml) : h('span', { class: 'pc-brief' }, brief));
    v.el.append(foot);
    return v;
  }

  const atBottom = () => R.thread.scrollHeight - R.thread.scrollTop - R.thread.clientHeight < 90;
  function follow(stick) {
    if (stick) R.thread.scrollTop = R.thread.scrollHeight;
    R.down.hidden = atBottom();
  }

  function decisions() {
    window.PlanciaDecisions?.update(chat.messages.length ? chat.id : null, chat.messages.filter(m => !m.state || m.state === 'done'), skillIds);
  }
  function drawThread() {
    decisions();
    views.clear();
    clear(R.msgs);
    chat.messages.forEach((m, i) => {
      const v = messageNode(m, i === chat.messages.length - 1);
      views.set(m, v);
      R.msgs.append(v.el);
    });
    if (!chat.messages.length) {
      R.msgs.append(h('div', { class: 'pc-empty' },
        h('h3', {}, 'Su cosa lavoriamo?'),
        h('p', {}, 'Scrivi qui sotto, oppure digita / per iniziare da un comando.'),
        h('div', { class: 'row wrap' },
          btn(face('prompt', 'Usa un prompt salvato'), '', () => setPanel('prompt', true)),
          btn(face('skill', 'Scegli le skill'), '', () => setPanel('skill', true)))));
    }
    drawSummary();
  }

  function drawSummary() {
    R.title.textContent = chat.title;
    const done = chat.messages.filter((m) => m.role === 'assistant' && m.metrics);
    const out = done.map((m) => m.metrics.outputTokens).filter(isNum), sp = done.map((m) => m.metrics.tokS).filter(isNum);
    const parts = [];
    if (out.length) parts.push(int(out.reduce((a, b) => a + b, 0)) + ' token scritti');
    if (sp.length) parts.push('media ' + num(sp.reduce((a, b) => a + b, 0) / sp.length, 1) + ' token/s');
    const p = st && (st.presets || []).find((x) => x.id === st.runner.presetId), end = done.length && done[done.length - 1].metrics;
    if (p && p.ctx && end && isNum(end.promptTokens) && isNum(end.outputTokens)) parts.push(`contesto ${num(100 * (end.promptTokens + end.outputTokens) / p.ctx, 1)} %`);
    R.summary.textContent = parts.join(' · ');
    R.summary.title = parts.length ? 'Token scritti in questa conversazione, velocità media e contesto occupato dopo l\'ultima risposta' : '';
  }

  // ------------------------------------------------------------------ motore
  function engine() {
    const r = st && st.runner;
    if (!r) return { ok: false, cls: 'stopped', name: 'Modello', word: 'In attesa', why: 'Attendo lo stato di Plancia.' };
    const p = (st.presets || []).find((x) => x.id === r.presetId);
    const name = (p && p.name) || r.modelId || 'Modello';
    if (r.status === 'ready') return { ok: true, cls: 'ready', name, word: 'Pronto' };
    // Acceso da altri: il modello è certo, la configurazione no.
    if (r.status === 'external') return { ok: true, cls: 'external', name: p && models() ? models().title(p) : name, word: 'Acceso fuori da Plancia' };
    if (r.status === 'starting') return { ok: false, cls: 'starting', name, word: 'In caricamento', pct: isNum(r.progress) ? Math.round(r.progress * 100) : null, why: `«${name}» si sta caricando. Puoi già scrivere: invierai appena è pronto.` };
    if (r.status === 'stopping') return { ok: false, cls: 'stopping', name, word: 'In arresto', why: 'Il modello si sta spegnendo.' };
    if (r.status === 'failed') return { ok: false, cls: 'failed', name, word: 'Errore', why: `«${name}» non è partito.${r.error ? ' ' + r.error : ''}`, go: true, log: true };
    return { ok: false, cls: 'stopped', name: 'Scegli un modello', word: 'Spento', why: 'Nessun modello acceso. Scegline uno per iniziare.', go: true };
  }

  function drawEngine() {
    if (panel === 'model') drawModels();
    const e = engine();
    const other = !!run && run.chat !== chat;
    const sig = JSON.stringify([e, !!run, other]);
    if (sig === engineSig) return;
    engineSig = sig;
    R.model.textContent = e.name;
    R.state.className = 'pc-state ' + e.cls;
    R.word.textContent = e.ok || e.cls === 'stopped' ? '' : e.word + (e.pct != null ? ` ${e.pct} %` : '');
    R.modelBtn.title = `${e.name} · ${e.word}\nCambia modello`;
    R.modelBtn.setAttribute('aria-label', `Modello: ${e.name}, ${e.word}. Cambia modello`);
    R.send.disabled = !!run || !e.ok;
    R.send.hidden = !!run;
    R.send.title = e.why || 'Invia il messaggio (Invio)';
    R.stop.hidden = !run;
    R.why.hidden = !other && (!!run || e.ok);
    R.why.className = 'pc-why' + (!other && e.cls === 'failed' ? ' bad' : '');
    clear(R.why);
    if (other) R.why.append(h('span', {}, 'C\'è una risposta in corso in un\'altra conversazione.'), btn('Vai a quella conversazione', 'sm', () => { if (run) openChat(run.chat); }));
    else if (!run && !e.ok) {
      R.why.append(h('span', {}, e.why));
      if (e.log) R.why.append(btn('Messaggi del motore', 'ghost sm', () => go('attivita')));
      if (e.go) R.why.append(btn('Scegli un modello', 'sm', () => setPanel('model', true)));
      if (e.cls === 'starting') {
        const bar = h('i');
        if (e.pct != null) bar.style.width = e.pct + '%';
        R.why.append(h('div', { class: 'pc-load' + (e.pct == null ? ' indet' : ''), role: 'progressbar', 'aria-label': 'Caricamento del modello', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': e.pct }, bar));
      }
    }
    drawSummary();
  }

  // Selettore del modello: stessi nomi, stati e azioni della pagina Modelli.
  // I clic passano da data-action, gestito in app.js (start, stop, model-switch).
  function drawModels(force) {
    const src = models();
    if (!st || !src) { R.models.replaceChildren(h('div', { class: 'pc-none' }, 'Attendo lo stato di Plancia.')); return; }
    const words = R.modelFind.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = src.families().map((f) => ({ name: f.name, items: f.items
      .filter((p) => words.every((w) => `${p.name} ${f.name} ${f.group} ${p.engine} ${p.modelId}`.toLowerCase().includes(w)))
      .map((p) => ({ id: p.id, label: src.config(p), engine: p.engine, ctx: p.ctx, s: src.state(p), a: src.action(p) })) })).filter((f) => f.items.length);
    const sig = JSON.stringify(list);
    if (!force && sig === modelSig) return;
    modelSig = sig;
    const had = R.models.contains(document.activeElement) && document.activeElement.dataset.id;
    clear(R.models);
    if (!list.length) R.models.append(h('div', { class: 'pc-none' }, words.length ? 'Nessun modello corrisponde alla ricerca.' : 'Non ci sono ancora configurazioni.'));
    for (const f of list) {
      R.models.append(h('div', { class: 'pc-fam' }, f.name));
      for (const x of f.items) {
        const on = x.s.k === 'active', act = on ? '' : x.a.action;
        const about = [x.engine, x.ctx ? ctxLabel(x.ctx) + ' di contesto' : ''].filter(Boolean).join(' · ');
        const row = h('button', { type: 'button', class: 'pc-pick' + (on ? ' on' : ''), disabled: !act, title: x.s.why || x.a.why, 'data-action': act || null, 'data-id': x.id, 'aria-current': on ? 'true' : null, on: { click: () => setTimeout(() => { setPanel(null); R.input.focus(); }, 0) } },
          h('span', { class: 'pc-state ' + x.s.cls, 'aria-hidden': 'true' }), h('b', {}, x.label), h('small', {}, about),
          h('span', { class: 'pc-do' }, act ? x.a.label : x.s.word));
        R.models.append(on && x.a.action === 'stop' ? h('div', { class: 'pc-pickrow' }, row, btn('Ferma', 'danger sm', null, { 'data-action': 'stop', 'data-id': x.id })) : row);
      }
    }
    if (had) R.models.querySelector(`[data-id="${CSS.escape(had)}"]:not(:disabled)`)?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------- invio
  // I pezzi di rete possono spezzarsi ovunque, anche a metà di un carattere UTF-8 o
  // di un escape JSON: si decodifica in modo continuo e si interpreta solo a riga chiusa.
  async function readLines(body, onLine) {
    const reader = body.getReader(), dec = new TextDecoder();
    let parts = [];
    const take = (s) => {
      let from = 0, nl;
      while ((nl = s.indexOf('\n', from)) >= 0) {
        parts.push(s.slice(from, nl));
        const line = parts.join('');
        parts = []; from = nl + 1;
        if (line.trim() && onLine(line, false) === false) return false;
      }
      if (from < s.length) parts.push(s.slice(from));
      return true;
    };
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (!take(done ? dec.decode() : dec.decode(value, { stream: true }))) return;
        if (done) break;
      }
      const tail = parts.join('');       // l'ultima riga può arrivare senza a capo
      if (tail.trim()) onLine(tail, true);
    } finally { reader.cancel().catch(() => {}); }
  }

  // Due messaggi dell'utente di fila (dopo una risposta fallita) si uniscono:
  // molti modelli accettano solo turni alternati.
  function payload(messages) {
    const out = [];
    for (const m of messages) {
      if (!m.content.trim()) continue;
      const prev = out[out.length - 1];
      if (prev && prev.role === m.role) prev.content += '\n\n' + m.content;
      else out.push({ role: m.role, content: m.content });
    }
    return out;
  }

  const activeSkills = () => (lib ? lib.skills.filter((s) => skillIds.includes(s.id)) : []);
  const chars = (c) => c.messages.reduce((a, m) => a + m.content.length, 0);

  // Motivo per cui non si può inviare adesso, oppure null.
  function blocked(extra) {
    const e = engine();
    if (run) return 'C\'è già una risposta in corso.';
    if (!e.ok) return e.why;
    if (chars(chat) + extra > MAX_CHAT) return 'Testo troppo lungo per una sola conversazione: accorcialo o aprine una nuova.';
    return readOpts();
  }

  function send() {
    const text = R.input.value;
    if (!text.trim()) { R.input.focus(); return; }
    const command = /^\/([a-z-]+)(?:\s|$)/.exec(text.trim());
    if (command && Object.hasOwn(COMMANDS, command[1])) {
      if (!lib?.skills.some(s => s.id === command[1])) return toast('Skill non disponibile. Controlla la Libreria.', true);
      skillIds = [...new Set([...skillIds, command[1]])];
      drawSkills();
    }
    const why = blocked(text.length);
    if (why) { toast(why, true); return; }
    if (!chat.messages.length) {
      const t = [...text.trim().replace(/\s+/g, ' ').slice(0, 200)];
      chat.title = t.length > 60 ? t.slice(0, 58).join('') + '…' : t.join('');
    }
    chat.messages.push({ role: 'user', content: text, at: Date.now(), skills: activeSkills().map((s) => s.name) });
    R.input.value = '';
    onInput();
    setPanel(null);
    R.input.focus();
    ask(null);
  }

  function regenerate() {
    const why = blocked(0);
    if (why) { toast(why, true); return; }
    const prev = chat.messages[chat.messages.length - 1];
    if (!prev || prev.role !== 'assistant') return;
    chat.messages.pop();
    R.input.focus();
    ask(prev);
  }

  function ask(prev) {
    const body = { messages: payload(chat.messages), skillIds: activeSkills().map((s) => s.id), maxTokens: opts.maxTokens, temperature: opts.temperature };
    const msg = { role: 'assistant', content: '', at: Date.now(), state: 'streaming', model: engine().name, error: '', reasoning: '', metrics: {}, limit: opts.maxTokens };
    chat.messages.push(msg);
    chat.updated = Date.now();
    chat.skillIds = skillIds.slice();
    run = { chat, msg, prev, ctl: new AbortController(), t0: Date.now(), saved: Date.now(), stopped: false, discarded: false, paint: null, tick: setInterval(tick, 500) };
    // Rigenerando, in archivio resta la risposta precedente finché la nuova non ha del testo.
    if (!prev || !prev.content) persist(chat);
    drawAll();
    follow(true);
    R.live.textContent = 'Il modello sta preparando la risposta.';
    stream(run, body);
  }

  async function stream(r, body) {
    const m = r.msg;
    let result = null, error = null;
    try {
      const res = await fetch('/api/chat', {
        method: 'POST', signal: r.ctl.signal, cache: 'no-store',
        headers: { 'x-plancia-token': window.PLANCIA_TOKEN, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => null);
        throw new Error(str(j && j.error) || `Plancia ha risposto con l'errore ${res.status}.`);
      }
      await readLines(res.body, (line, tail) => {
        if (r.stopped) return false;
        let o;
        try { o = JSON.parse(line); } catch {
          if (!tail) error = 'Plancia ha inviato dati non leggibili.';
          return false;
        }
        if (o && o.error != null) { error = str(o.error) || str(o.error.message) || 'Errore del motore.'; return false; }
        if (o && typeof o.delta === 'string') { m.content += o.delta; schedule(r); }
        if (o && o.result) { result = o.result; return false; }
        return true;
      });
      if (!result && !error) error = 'Il collegamento si è chiuso prima della fine della risposta.';
    } catch (e) {
      error = e instanceof TypeError ? 'Collegamento con Plancia interrotto. Controlla che sia ancora aperta e riprova.' : e.message;
    }
    finish(r, result, error);
  }

  function finish(r, result, error) {
    const m = r.msg;
    const stick = atBottom();
    clearInterval(r.tick); clearTimeout(r.paint);
    run = null;
    if (result) {
      m.state = 'done';
      if (str(result.text)) m.content = result.text;
      m.reasoning = str(result.reasoning);
      if (m.reasoning.length > MAX_REASONING) m.reasoning = m.reasoning.slice(0, MAX_REASONING) + '\n[ragionamento accorciato]';
      m.metrics = pickMetrics(result);
      // Il motore dichiara solo il modello: se è quello acceso si tiene il nome della configurazione, più preciso.
      const p = st && (st.presets || []).find((x) => x.name === m.model);
      if (str(result.model) && !(p && p.modelId === result.model)) m.model = result.model;
    } else if (r.stopped) m.state = 'stopped';
    else { m.state = 'error'; m.error = error; }

    if (!r.discarded) {
      const failed = m.state === 'error';
      if (!m.content && m.state !== 'done' && r.prev && r.prev.content) {
        // La nuova versione non ha prodotto nulla: si tiene la risposta che c'era.
        r.chat.messages[r.chat.messages.length - 1] = r.prev;
        toast(failed ? `Rigenerazione non riuscita: ${m.error}\nHo tenuto la risposta precedente.` : 'Rigenerazione interrotta: ho tenuto la risposta precedente.', failed);
      } else if (r.chat !== chat || !shown) {
        toast(failed ? `Errore nella chat «${r.chat.title}»: ${m.error}` : `Risposta ${m.state === 'done' ? 'pronta' : 'interrotta'} in «${r.chat.title}»`, failed);
      }
      r.chat.updated = Date.now();
      persist(r.chat);
      R.live.textContent = m.state === 'done' ? 'Risposta completata.' : failed ? 'Risposta non riuscita. ' + m.error : 'Risposta interrotta.';
    }
    if (r.chat === chat) { drawThread(); follow(stick); }
    drawHistory();
    drawEngine();
  }

  function stop() {
    if (!run) return;
    run.stopped = true;
    run.ctl.abort();
    R.input.focus();
  }

  function schedule(r) {
    if (r.paint) return;
    r.paint = setTimeout(() => {
      r.paint = null;
      if (run !== r) return;
      const v = r.chat === chat && views.get(r.msg);
      if (v) { const stick = atBottom(); paintText(v, r.msg.content, true); follow(stick); }
      // Salvataggio periodico: se la finestra si chiude, il testo già scritto non va perso.
      if (Date.now() - r.saved > 4000 && !r.discarded) { r.saved = Date.now(); persist(r.chat); }
    }, 70);
  }

  function tick() {
    const v = run && views.get(run.msg);
    if (v && v.statusText) v.statusText.textContent = `${run.msg.content ? 'Sta scrivendo' : 'Legge la richiesta e prepara la risposta'} · ${Math.floor((Date.now() - run.t0) / 1000)} s`;
  }

  // ---------------------------------------------- skill, prompt e parametri
  async function loadLib() {
    const seq = ++libSeq;
    try {
      const r = await api('/api/library');
      if (seq !== libSeq) return;
      const ok = (a) => (Array.isArray(a) ? a : []).filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string').map((x) => ({ id: x.id, name: str(x.name) || 'Senza nome', text: x.text, category: str(x.category) }));
      lib = { prompts: ok(r.prompts), skills: ok(r.skills) };
      libError = null;
    } catch (e) {
      if (seq !== libSeq) return;
      libError = e.message;
    }
    drawSkills(); drawPrompts();
  }

  function libNotice(empty) {
    if (lib) return h('div', { class: 'pc-none' }, empty + ' ', btn('Apri la Libreria', 'sm', () => go('libreria')));
    if (libError) return h('div', { class: 'pc-none' }, `Libreria non disponibile: ${libError} `, btn('Riprova', 'sm', loadLib));
    return h('div', { class: 'pc-none' }, 'Carico la libreria…');
  }

  function drawSkills() {
    clear(R.skills);
    if (!lib || !lib.skills.length) R.skills.append(libNotice('Non ci sono ancora skill.'));
    else for (const s of lib.skills) {
      const box = h('input', { type: 'checkbox', on: { change: () => {
        skillIds = box.checked ? [...new Set([...skillIds, s.id])] : skillIds.filter((x) => x !== s.id);
        skillCount();
      } } });
      box.checked = skillIds.includes(s.id);
      R.skills.append(h('label', { class: 'pc-skill', title: s.text.slice(0, 600) }, box, h('span', {}, h('b', {}, s.name), h('small', {}, s.category || 'Senza categoria'))));
    }
    skillCount();
  }
  function skillCount() {
    decisions();
    const a = activeSkills();
    R.skillBtn.querySelector('.pc-lbl').textContent = a.length ? `Skill ${a.length}` : 'Skill';
    R.skillBtn.setAttribute('aria-label', a.length ? `Skill, ${a.length} attive` : 'Skill');
    R.skillBtn.title = a.length ? 'Attive: ' + a.map((s) => s.name).join(', ') : 'Istruzioni aggiuntive per il modello';
    R.skillBtn.classList.toggle('has', a.length > 0);
  }

  function drawPrompts() {
    clear(R.prompts);
    R.search.hidden = !lib || !lib.prompts.length;
    if (R.search.hidden) { R.prompts.append(libNotice('Non ci sono ancora prompt salvati.')); return; }
    const q = R.search.value.trim().toLowerCase();
    const found = lib.prompts.filter((p) => !q || `${p.name} ${p.category} ${p.text}`.toLowerCase().includes(q));
    if (!found.length) R.prompts.append(h('div', { class: 'pc-none' }, 'Nessun prompt corrisponde alla ricerca.'));
    for (const p of found) {
      R.prompts.append(h('button', { type: 'button', class: 'pc-prompt', title: 'Inserisci nel messaggio', on: { click: () => { setPanel(null); insert(p.text); } } },
        h('b', {}, p.name), p.category ? h('small', {}, p.category) : null, h('span', {}, p.text.slice(0, 400).replace(/\s+/g, ' '))));
    }
  }

  // Un testo in arrivo non cancella mai la bozza: si accoda.
  function insert(text) {
    if (typeof text !== 'string' || !text) return;
    if (!root) { pendingPrompt.push(text); return; }
    R.input.value = R.input.value.trim() ? R.input.value.trimEnd() + '\n\n' + text : text;
    R.input.focus();
    R.input.setSelectionRange(R.input.value.length, R.input.value.length);
    R.input.scrollTop = R.input.scrollHeight;
    onInput();
  }

  // ---------------------------------------------------------------- comandi
  function onInput() {
    R.send.classList.toggle('idle', !R.input.value.trim());
    const m = /^\/([\w-]*)$/.exec(R.input.value), q = m ? m[1].toLowerCase() : '';
    slash = m && lib && !Object.hasOwn(COMMANDS, q) ? Object.keys(COMMANDS).filter((id) => id.includes(q) && lib.skills.some((s) => s.id === id)) : [];
    slashAt = 0;
    if (slash.length) { if (panel !== 'slash') setPanel('slash'); drawSlash(); } else if (panel === 'slash') setPanel(null);
  }
  function drawSlash() {
    R.slash.replaceChildren(...slash.map((id, i) => h('div', { class: 'pc-cmd' + (i === slashAt ? ' on' : ''), id: 'pc-cmd-' + i, role: 'option', 'aria-selected': String(i === slashAt),
      on: { mousedown: (ev) => ev.preventDefault(), click: () => pickSlash(i) } }, h('b', {}, '/' + id), h('span', {}, COMMANDS[id]))));
    R.input.setAttribute('aria-activedescendant', 'pc-cmd-' + slashAt);
    R.slash.children[slashAt]?.scrollIntoView({ block: 'nearest' });
  }
  function pickSlash(i) {
    R.input.value = `/${slash[i]} `;
    onInput();
    R.input.focus();
  }
  function onKey(ev) {
    if (ev.isComposing) return;
    if (panel === 'slash' && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
      if (step) { ev.preventDefault(); slashAt = (slashAt + step + slash.length) % slash.length; drawSlash(); return; }
      if (ev.key === 'Enter' || ev.key === 'Tab') { ev.preventDefault(); pickSlash(slashAt); return; }
    }
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); send(); }
  }

  const PANELS = { model: ['modelBtn', 'modelPanel'], skill: ['skillBtn', 'skillPanel'], prompt: ['promptBtn', 'promptPanel'], param: ['paramBtn', 'paramPanel'], slash: ['input', 'slashPanel'] };
  function setPanel(name, focus) {
    panel = name;
    if (name === 'model') { R.modelFind.value = ''; drawModels(true); }
    for (const [k, [b, p]] of Object.entries(PANELS)) {
      const el = R[p];
      el.hidden = k !== name;
      R[b].setAttribute('aria-expanded', String(k === name));
      if (k === name && focus) { const f = el.querySelector('input:not([hidden]), button'); if (f) f.focus(); }
    }
    if (name !== 'slash') R.input.removeAttribute('aria-activedescendant');
    if (name === 'model') R.models.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    if ((name === 'skill' || name === 'prompt') && libError) loadLib();
  }
  const toggle = (name) => () => setPanel(panel === name ? null : name, true);

  // Torna il motivo se un valore non va bene, altrimenti null.
  function readOpts() {
    const mt = Number(R.maxTokens.value), te = Number(R.temp.value);
    if (!R.maxTokens.value || !Number.isInteger(mt) || mt < 1 || mt > MAX_TOKENS) return `Parametri: il limite di token deve essere un numero intero tra 1 e ${int(MAX_TOKENS)}.`;
    if (R.temp.value === '' || !Number.isFinite(te) || te < 0 || te > 2) return 'Parametri: la temperatura deve essere tra 0 e 2.';
    opts.maxTokens = mt; opts.temperature = te;
    try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch { /* vale solo per questa sessione */ }
    return null;
  }
  function checkOpts() {
    const why = readOpts();
    R.paramErr.textContent = why || '';
    R.paramErr.hidden = !why;
  }

  // ------------------------------------------------------------------ pagina
  function drawAll() { drawHistory(); drawThread(); drawSkills(); drawEngine(); tick(); }

  function build(el) {
    const ref = (k, node) => (R[k] = node);
    const panelBtn = (k, id, label, title) => ref(k, btn(face(id, label), 'ghost sm pc-tool', toggle(id), { title, 'aria-label': label, 'aria-expanded': 'false', 'aria-controls': 'pc-panel-' + id }));
    const pane = (k, id, label, ...kids) => ref(k, h('div', { class: 'pc-panel ' + id, id: 'pc-panel-' + id, role: 'group', 'aria-label': label, hidden: true }, kids));
    const only = (name, label, cls, fn, props) => btn(icon(name), cls, fn, { 'aria-label': label, title: label, ...props });   // solo icona
    root = h('div', { class: 'pchat' },
      h('aside', { class: 'pc-side', id: 'pc-history', 'aria-label': 'Cronologia delle conversazioni' },
        h('div', { class: 'pc-sidehead' },
          ref('newBtn', btn(face('plus', 'Nuova conversazione'), 'pc-new', newChat)),
          ref('find', h('input', { type: 'search', placeholder: 'Cerca nelle conversazioni', 'aria-label': 'Cerca nelle conversazioni', on: { input: drawHistory } }))),
        ref('list', h('ul', { class: 'pc-list' })),
        h('div', { class: 'pc-sidefoot' },
          h('span', { title: `Le conversazioni restano su questo PC, fino a ${MAX_CHATS}.` }, 'Salvate su questo PC'),
          ref('wipe', armed('Elimina tutte', 'Confermi?', 'ghost sm', () => removeChats(currentList().concat(chat, run ? run.chat : []).map((c) => c.id)), { title: 'Elimina tutte le conversazioni (chiede conferma)' })))),
      h('button', { type: 'button', class: 'pc-scrim', tabindex: '-1', 'aria-label': 'Chiudi la cronologia', on: { click: () => setHistory(false) } }),
      h('section', { class: 'pc-main', 'aria-label': 'Conversazione' },
        h('header', { class: 'pc-head' },
          ref('histBtn', only('side', 'Mostra o nascondi la cronologia', 'ghost sm', toggleHistory, { 'aria-expanded': 'false', 'aria-controls': 'pc-history' })),
          ref('title', h('h3')), ref('summary', h('span', { class: 'pc-sub' })),
          only('plus', 'Nuova conversazione', 'ghost sm pc-newtop', newChat)),
        h('div', { class: 'pc-body' },
          ref('thread', h('div', { class: 'pc-thread', tabindex: '0', role: 'region', 'aria-label': 'Messaggi', on: { scroll: () => { R.down.hidden = atBottom(); } } }, ref('msgs', h('div', { class: 'pc-msgs' })))),
          ref('down', btn(face('down', 'Vai in fondo'), 'sm pc-down', () => { follow(true); R.thread.focus(); }, { hidden: true }))),
        ref('composer', h('div', { class: 'pc-composer' },
          ref('docs', h('div', { class: 'pc-docs' })),
          ref('why', h('div', { class: 'pc-why', hidden: true })),
          h('div', { class: 'pc-card' },
            pane('modelPanel', 'model', 'Scelta del modello',
              h('div', { class: 'pc-panehead' }, ref('modelFind', h('input', { type: 'search', placeholder: 'Cerca un modello', 'aria-label': 'Cerca un modello', on: { input: () => drawModels() } })), btn('Pagina Modelli', 'ghost sm', () => { setPanel(null); go('modelli'); })),
              ref('models', h('div', { class: 'pc-models' }))),
            pane('skillPanel', 'skill', 'Skill per questa conversazione', h('p', { class: 'hint' }, 'Le skill scelte si aggiungono alle istruzioni dal prossimo invio.'), ref('skills', h('div', { class: 'pc-skills' }))),
            pane('promptPanel', 'prompt', 'Prompt salvati', ref('search', h('input', { type: 'search', placeholder: 'Cerca tra i prompt', 'aria-label': 'Cerca tra i prompt', on: { input: drawPrompts } })), ref('prompts', h('div', { class: 'pc-prompts' }))),
            pane('paramPanel', 'param', 'Parametri della risposta',
              h('div', { class: 'pc-params' },
                h('label', {}, h('b', {}, 'Limite di token'), ref('maxTokens', h('input', { type: 'number', min: 1, max: MAX_TOKENS, step: 1, on: { input: checkOpts } })), h('small', {}, 'Lunghezza massima della risposta.')),
                h('label', {}, h('b', {}, 'Temperatura'), ref('temp', h('input', { type: 'number', min: 0, max: 2, step: 0.1, on: { input: checkOpts } })), h('small', {}, 'Bassa per risposte più prevedibili, alta per risposte più varie.'))),
              ref('paramErr', h('div', { class: 'badline', role: 'alert', hidden: true }))),
            pane('slashPanel', 'slash', 'Comandi', ref('slash', h('div', { role: 'listbox', id: 'pc-slash', 'aria-label': 'Comandi' }))),
            ref('input', h('textarea', { rows: 1, class: 'pc-input', placeholder: 'Scrivi un messaggio, oppure / per i comandi', 'aria-label': 'Messaggio', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': 'pc-slash', on: { keydown: onKey, input: onInput } })),
            h('div', { class: 'pc-bar' },
              ref('modelBtn', h('button', { type: 'button', class: 'btn ghost sm pc-tool pc-modelbtn', 'aria-expanded': 'false', 'aria-controls': 'pc-panel-model', on: { click: toggle('model') } },
                ref('state', h('span', { class: 'pc-state', 'aria-hidden': 'true' })), ref('model', h('span', { class: 'pc-model' })), ref('word', h('span', { class: 'pc-word' })), icon('chev'))),
              h('span', { class: 'pc-sep', 'aria-hidden': 'true' }),
              panelBtn('skillBtn', 'skill', 'Skill', 'Istruzioni aggiuntive per il modello'), panelBtn('promptBtn', 'prompt', 'Prompt', 'Inserisci un prompt salvato'), panelBtn('paramBtn', 'param', 'Parametri', 'Lunghezza e temperatura della risposta'),
              ref('stop', btn(h('i', { 'aria-hidden': 'true' }), 'pc-stop', stop, { hidden: true, title: 'Interrompi la risposta', 'aria-label': 'Interrompi la risposta' })),
              ref('send', only('send', 'Invia', 'primary pc-send idle', send)))),
          h('p', { class: 'pc-keys' }, h('kbd', {}, 'Invio'), ' invia, ', h('kbd', {}, 'Maiusc+Invio'), ' va a capo'))),
        ref('live', h('div', { class: 'pc-offscreen', role: 'status', 'aria-live': 'polite' }))));
    root.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      if (panel) { const b = R[PANELS[panel][0]]; setPanel(null); b.focus(); }
      else if (root.classList.contains('hist-open')) { setHistory(false); R.histBtn.focus(); }
    });
    // Un clic fuori dal riquadro di scrittura chiude il pannello aperto.
    document.addEventListener('mousedown', (ev) => { if (panel && !R.composer.contains(ev.target)) setPanel(null); });
    try { root.classList.toggle('side-off', localStorage.getItem(SIDE_KEY) === 'off'); } catch { /* colonna aperta */ }
    el.replaceChildren(root);
  }

  function mount(el) {
    if (root || !el) return;
    try {
      const o = JSON.parse(localStorage.getItem(OPT_KEY) || '{}');
      if (Number.isInteger(o.maxTokens) && o.maxTokens > 0 && o.maxTokens <= MAX_TOKENS) opts.maxTokens = o.maxTokens;
      if (isNum(o.temperature) && o.temperature >= 0 && o.temperature <= 2) opts.temperature = o.temperature;
    } catch { /* valori predefiniti */ }
    try { chats = readStore(); } catch { chats = []; }
    build(el);
    window.PlanciaDecisions?.mount(R.docs);
    R.maxTokens.value = String(opts.maxTokens);
    R.temp.value = String(opts.temperature);
    lastPre = readPre();
    openChat(chats[0] || blank());
    drawPrompts();
    loadLib();
    for (const t of pendingPrompt.splice(0)) insert(t);
  }

  function update(state, visible) {
    if (!root) return;
    st = state || st;
    const entering = visible && !shown;
    shown = !!visible;
    drawEngine();
    if (!entering) return;
    // Una preselezione cambiata in Libreria vale anche per la conversazione aperta.
    const pre = readPre();
    if (pre !== lastPre) { lastPre = pre; skillIds = parseIds(pre); drawSkills(); }
    if (!lib && libError) loadLib();
    // Da nascosta la lista non ha altezza: la posizione si rimette qui, in fondo.
    follow(true);
  }

  window.addEventListener('plancia:prompt', (ev) => insert(ev.detail && ev.detail.text));
  window.addEventListener('plancia:library', () => { if (root) loadLib(); });
  window.addEventListener('pagehide', () => { if (run && !run.discarded && (run.msg.content || !run.prev)) persist(run.chat); });
  window.addEventListener('storage', (ev) => {
    if (!root || (ev.key !== KEY && ev.key !== null)) return;
    let list;
    try { list = readStore(); } catch { return; }
    if (run) list = list.map((c) => (c.id === run.chat.id ? run.chat : c));
    const i = list.findIndex((c) => c.id === chat.id);
    if (i >= 0 && list[i] !== chat) {
      if (list[i].updated > chat.updated) { chat = list[i]; drawThread(); follow(false); } else list[i] = chat;
    }
    chats = list;
    drawHistory();
    drawEngine();
  });

  window.PlanciaChat = { mount, update };
})();
