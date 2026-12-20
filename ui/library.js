'use strict';
// Libreria: raccolta di prompt e skill in solo testo. Espone window.PlanciaLibrary = { mount, update, guide }.
// I testi passano sempre da textContent o value: nulla di ciò che contengono viene interpretato.
(() => {
  const SEL_KEY = 'plancia.skillIds', VIEW_KEY = 'plancia.libraryView';
  const MAX_FILE = 250000;    // byte; il limite vero, in caratteri, lo applica il server
  const KIND = {
    prompts: { many: 'Prompts', fresh: 'New prompt', edit: 'Edit prompt', text: 'Prompt text', textHint: 'This is what the model receives.' },
    skills: { many: 'Skills', fresh: 'New skill', edit: 'Edit skill', text: 'Instructions', textHint: 'Working rules added to the conversation. Text only: Plancia does not run commands contained here.' },
  };
  // Le categorie in italiano restano per le voci già salvate.
  const TONE = {
    '3D models': 'azure', '3D': 'azure', Games: 'amber', 'Computer use (simulated)': 'azure', 'Computer use': 'azure', 'Defensive security': 'amber', Writing: 'violet',
    'Modelli 3D': 'azure', 'Three.js': 'violet', Giochi: 'amber', 'Uso del computer (simulato)': 'azure', 'Sicurezza difensiva': 'amber', Scrittura: 'violet',
  };

  // ------------------------------------------------------ percorso guidato
  // Un solo caso attraversa tutte le fasi: la lista d'attesa dei corsi di una palestra.
  // Ogni esempio contiene i dati che servono e si può provare anche da solo.
  // «differs» confronta server/skill-pack.js con le pagine di AI Hero, lette a dicembre 2026.
  const SOURCE = 'https://www.aihero.dev/skills-';
  const GUIDE = [
    {
      id: 'grill-with-docs', step: 1, title: 'Clarify the idea', with: ['grilling', 'domain-modeling'],
      lead: 'The model interviews you, one decision at a time, and suggests terms and choices worth recording.',
      when: 'You know what you want to achieve, but there are still unclear cases, ambiguous words or choices that are costly to change.',
      skip: 'You can already describe the change precisely: go to the specification or, if it is small, straight to implementation.',
      example: `Classes at our gym have limited places. I'd like a waiting list: when someone cancels, the place goes to the first person in line.

Today the front desk phones people one by one. The app has 400 members and each class has 12 places.

I haven't decided how long people should have to confirm, or what happens if a place opens up at night.

Interview me one question at a time, with your recommendation. Reply in English.`,
      expect: 'A single question, with a recommendation and its cost, after which the model stops. If it asks five at once or starts writing code, remind it of the rule.',
      result: 'Agreed behaviour, exclusions and risks. In chat, glossary and adr blocks become proposals you can approve and export.',
      next: 'When the remaining questions would no longer change the design, stay in the same conversation and move on to the specification.',
      agent: 'Open the client in the project folder: it can read the code instead of asking you about it.',
      differs: 'The original asks several things per turn, everything that can already be decided, and writes GLOSSARY.md and the ADRs in docs/adr itself. Here you get one question at a time and the documents are proposals for you to approve.',
    },
    {
      id: 'to-spec', step: 2, title: 'Write the specification',
      lead: 'Turns the decisions made into a document that makes sense even to someone who has not read the conversation.',
      when: 'The decisions have been made and the work will take several sessions or several people.',
      skip: 'Decisions are still missing, in which case go back to the interview, or the change fits in a single session.',
      example: `Write the specification for the waiting list using only these decisions:

- When a place opens up, an offer is created for the first person in line.
- The offer lasts 2 hours. If it expires, it goes to the next person.
- No offers are sent between 22:00 and 08:00: pending ones go out at 08:00.
- Anyone who declines leaves the waiting list for that class.
- Payments and private classes are excluded.

Mark everything I haven't decided as an assumption. Reply in English.`,
      expect: 'The acceptance criteria can be verified, for example “no offer is sent at 23:00”. Anything you have not decided, such as the notification channel, is marked as an assumption.',
      result: 'A Markdown draft with the problem, exclusions, examples, acceptance criteria and checks.',
      next: 'Correct the assumptions, approve the draft and ask for the tickets in the same conversation.',
      differs: 'The original first agrees on the points where the code will be tested and publishes the specification to the issue tracker. Here you receive a draft and decide where to put it.',
    },
    {
      id: 'to-tickets', step: 3, title: 'Split into tickets',
      lead: 'Splits the specification into small parts, each of which can already be demonstrated to the people who will use it.',
      when: 'The specification is approved but does not fit in a single work session.',
      skip: 'One session is enough: implement the specification directly.',
      example: `Split this approved specification into tickets.

Class waiting list:
1. A member joins the list when the class is full.
2. If a place opens up, the first person receives an offer valid for 2 hours.
3. If the offer expires or is declined, it goes to the next person.
4. Between 22:00 and 08:00, offers stay pending.
5. The front desk can see the list and offers for each class.

Each ticket must show a result to a member or the front desk. State the dependencies and the first ticket to pick up. Reply in English.`,
      expect: 'The first ticket already shows something, such as a member joining the list. Tickets like “the whole database” and then “the whole interface” are split by layer: ask for them again.',
      result: 'Numbered tickets with scope, dependencies, tests and criteria. It also says which one is ready first.',
      next: 'Copy the first ready ticket and open a new conversation to implement it. Do the same for each ticket.',
      differs: 'The original asks you to confirm the list and then creates linked tickets, or one file for each. Here they stay in Markdown and a check for circular dependencies is requested.',
    },
    {
      id: 'implement', step: 4, title: 'Implement a ticket', with: ['tdd', 'code-review'],
      lead: 'Takes a ready ticket, starts from the tests and reviews the result before handing it over.',
      when: 'You have a ticket with no open dependencies, or a small change that has already been decided.',
      skip: 'The behaviour is still under discussion, or the ticket contains three others.',
      example: `Implement this ticket in JavaScript, without libraries.

T2 · Place offer
When a place opens up, the first person in line receives an offer valid for 2 hours.

Criteria:
- with an empty list the place stays free and there are no errors
- confirmation after 1 hour and 59 minutes is accepted
- confirmation after exactly 2 hours is rejected
- the same offer cannot be confirmed twice

The current time is passed as a parameter, in milliseconds. Write the tests first with node:assert. Tell me which ones you actually ran. Reply in English.`,
      expect: 'The tests cover all four criteria. The model cannot run them in chat: it must say so, and running them is up to you.',
      result: 'Tests, code and a report of what has been verified and what is missing.',
      next: 'Run the tests. Then open a new conversation and have the diff reviewed by someone who did not write it.',
      chat: 'Plancia Chat can only propose code. To actually change files, use Pi or OpenCode in the project folder.',
      agent: 'Open the client in the project folder: it can edit the files and run the tests.',
      differs: 'The original runs the tests, does the review and commits to the current branch. Here commits are left to you, unless you explicitly ask for them.',
    },
    {
      id: 'code-review', step: 5, title: 'Review the change',
      lead: 'Compares a diff with what was agreed and separates blocking problems from improvements.',
      when: 'A change is ready and you want to check it before merging, even if a person wrote it.',
      skip: 'There is no code yet, or you want to assess a whole project rather than a change.',
      example: `Review this diff. Dates are in milliseconds.

Agreed criteria: offer valid for 2 hours, no errors with an empty list, only one confirmation per offer.

${'```'}diff
+function placeFreed(course, now) {
+  const first = course.waiting.shift();
+  first.expiresAt = now + 2 * 60 * 60;
+  course.offer = first;
+}
+function confirmOffer(course, member, now) {
+  if (course.offer.member !== member) return false;
+  course.enrolled.push(member);
+  return true;
+}
${'```'}

For each problem give the line, consequence, a concrete case and the minimal fix. Reply in English.`,
      expect: 'Four defects have been planted: an error with an empty list, an expiry calculated in seconds, an expiry that is never checked, and a confirmation that can be repeated.',
      result: 'Problems in order of severity, each with a case that demonstrates it, plus the parts that were not verified.',
      next: 'Fix the blocking problems and repeat the review. Once the work is finished, move on to the retrospective.',
      agent: 'In a Git project you do not need to paste the diff: ask it to compare the changes with the main branch.',
      differs: 'The original starts from a fixed point in Git and uses two separate agents: one for the project standards, one for the specification. Here there is a single review, ordered by severity.',
    },
    {
      id: 'retro', step: 6, title: 'Learn from the work done',
      lead: 'Looks at the facts to find what to repeat and which rework could have been avoided.',
      when: 'You have finished and something cost more than expected.',
      skip: 'You want an opinion on the code: that is what the review is for.',
      example: `Run a retrospective on this work.

Plan: 5 tickets in 3 days.
Result: 5 tickets in 5 days.

Facts:
- The expiry tests immediately caught a mix-up between seconds and milliseconds.
- T4 was redone: the 22:00 rule did not say which time zone.
- The review of T2 found a repeatable confirmation, fixed in 20 minutes.

Propose a single change to the project instructions and how to measure it next time. Reply in English.`,
      expect: 'The proposal comes from a cited fact, such as always stating the time zone in time-based rules, and has a measure. “Communicate better” is not enough.',
      result: 'One success to repeat, one cause of rework and one change to try.',
      next: 'Decide whether to adopt the change, then start again from phase 1 with the next idea.',
      agent: 'Ask for it in the session where you did the work: the steps to examine are already there.',
      differs: 'The original rereads the session, lists several remedies by severity and waits for your choice. Here you look for one success and one cause of rework, with a single measurable change.',
    },
    {
      id: 'grilling', title: 'Focused interview', used: 'grill-with-docs',
      lead: 'Just the interview, with no glossary or decisions to file.',
      when: 'You need to resolve a doubt, even outside software.',
      skip: 'You are changing a project and want to keep terms and decisions: use phase 1.',
      example: `I need to decide whether to move evening classes from 19:00 to 18:30.

Today, 19:00 classes average 11 people out of 12 places. Three members out of 40 have asked for an earlier start. At 18:30 the room is free only on Tuesdays and Thursdays.

Help me decide, one question at a time. Reply in English.`,
      expect: 'The first question is about something that could change the choice, not a fact you have already given.',
      result: 'A clearer decision. No documents.',
      next: 'If it leads to a change in the project, take the conclusions to phase 1 or 2.',
      differs: 'The original groups the questions that can already be tackled in each turn and looks up facts with other agents. Here you go one question at a time with the material available.',
    },
    {
      id: 'domain-modeling', title: 'Words and decisions', used: 'grill-with-docs',
      lead: 'Gives terms a precise meaning and records only the decisions that matter.',
      when: 'The same word means different things in the project.',
      skip: 'You only want to look up a term that is already defined: read it in the glossary.',
      example: `In our project “booking” means three things: the confirmed place, the waiting list request and the place offered for 2 hours.

Propose a term for each, explain how one state leads to another and return a glossary block. Write an adr only if the choice deserves it. Reply in English.`,
      expect: 'Three distinct terms, for example booking, request and offer. Naming something is not usually enough to justify an ADR.',
      result: 'Glossary entries and, where needed, reasoned decisions. In chat you approve them from the proposals panel.',
      next: 'Use the same terms in the specification and the tickets.',
      differs: 'The original updates GLOSSARY.md as it works and proposes the most important ADRs. Here you receive blocks to approve.',
    },
    {
      id: 'tdd', title: 'Test-driven development', used: 'implement',
      lead: 'A failing test, the minimum code to pass it, then the clean-up.',
      when: 'You need to build or fix behaviour with precise inputs and results.',
      skip: 'The behaviour has not been decided, or you only need to touch configuration and wiring.',
      example: `Fix this bug starting from a test.

${'```'}js
const isExpired = (offer, now) => now > offer.expiresAt;
${'```'}

At exactly 2 hours the offer should be expired, but it is still valid.

Write the failing test, then the minimal fix. Add a case just before the limit. Separate what you ran from what you expect. Reply in English.`,
      expect: 'The test with now equal to expiresAt fails before the fix. The minimal change is from > to >=.',
      result: 'Tests and minimal code, with the results observed.',
      next: 'Have the diff reviewed in phase 5.',
      differs: 'The original first agrees on the points to test and, since June 2026, leaves code clean-up to the review. Here the clean-up stays in the cycle, and one boundary case and one failure case are requested.',
    },
  ];
  const PHASES = new Set(GUIDE.map((g) => g.id));
  const STARTS = [
    ['I have an idea, but decisions are missing', 'grill-with-docs'],
    ['Everything is decided and the work is long', 'to-spec'],
    ['I have an approved specification to split', 'to-tickets'],
    ['The change is small and already clear', 'implement'],
    ['I have a diff to check', 'code-review'],
    ['I\'ve finished, but it took too long', 'retro'],
  ];
  const TARGET = {
    chat: { name: 'Plancia Chat', call: (id, text) => text },
    pi: { name: 'Pi', call: (id, text) => `/skill:${id} ${text}`, reload: 'If Pi is already open, type /reload.', start: (id) => `Then type /skill:${id} followed by your request.` },
    opencode: { name: 'OpenCode', call: (id, text) => `Use the ${id} skill for this request.\n\n${text}`, reload: 'If OpenCode is already open, restart it.', start: (id) => `Then type “Use the ${id} skill” followed by your request.` },
  };

  let root = null, ui = null;
  let data = { prompts: [], skills: [] };
  let loaded = false, loadError = '', loadSeq = 0, wasVisible = false;
  let kind = 'prompts', query = '', category = '';
  const current = { prompts: null, skills: null };
  let ed = null;              // modifica in corso: { kind, id, orig, inputs }
  let busy = false;
  let guide = true;           // percorso guidato al posto di elenco e dettaglio
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v in KIND) { guide = false; kind = v; }
  } catch { /* si parte dal percorso */ }
  let step = '', sample = 'chat';
  const installs = new Map(); // ultimo esito per skill

  // Crea un elemento. Le stringhe diventano testo, mai HTML.
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  }
  const btn = (label, cls, fn, props) => h('button', { type: 'button', class: 'btn ' + (cls || ''), on: { click: fn }, ...props }, label);
  const guard = (fn) => async (...a) => {
    if (busy) return;
    busy = true;
    try { await fn(...a); } catch (e) { toast(e.message, true); } finally { busy = false; }
  };
  const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const item = () => data[kind].find((x) => x.id === current[kind]) || null;

  // ------------------------------------------------ skill preselezionate
  function selected() {
    try { const v = JSON.parse(localStorage.getItem(SEL_KEY) || '[]'); return Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : []; } catch { return []; }
  }
  // La Chat riprende la scelta solo se il valore salvato cambia. Con «again» cambia sempre (uno spazio
  // in coda, ignorato da JSON), così una fase aggiunta a mano in chat viene tolta davvero.
  function setSelected(ids, again) {
    try {
      const raw = JSON.stringify(ids);
      localStorage.setItem(SEL_KEY, again && raw === localStorage.getItem(SEL_KEY) ? raw + ' ' : raw);
      return true;
    } catch { toast('Your selection cannot be remembered: page storage is not available.', true); return false; }
  }
  const toggle = (id, on) => PHASES.has(id) ? setPhase(id, on) : setSelected(on ? [...new Set([...selected(), id])] : selected().filter((x) => x !== id));

  // ---------------------------------------------------------------- dati
  async function load() {
    const seq = ++loadSeq;
    try {
      const r = await api('/api/library');
      if (seq !== loadSeq) return;
      data = { prompts: r.prompts || [], skills: r.skills || [] };
      loaded = true; loadError = '';
      // Una skill eliminata non deve restare preselezionata.
      const ids = new Set(data.skills.map((x) => x.id)), sel = selected();
      if (sel.some((id) => !ids.has(id))) setSelected(sel.filter((id) => ids.has(id)));
    } catch (e) {
      if (seq !== loadSeq) return;
      if (loaded) toast(e.message, true); else loadError = e.message;
    }
    draw();
  }
  async function changed() {
    await load();
    window.dispatchEvent(new CustomEvent('plancia:library'));
  }

  // --------------------------------------------------------------- elenco
  const matches = (x) => (!category || x.category === category) && fold(query).split(/\s+/).every((w) => fold(`${x.name} ${x.category} ${x.text}`).includes(w));

  function drawBar() {
    ui.kinds.guide.classList.toggle('on', guide);
    ui.kinds.guide.setAttribute('aria-pressed', String(guide));
    for (const el of [ui.search, ui.cat, ui.add, ui.side]) el.hidden = guide;
    ui.rail.hidden = !guide;
    for (const k of Object.keys(KIND)) {
      ui.kinds[k].classList.toggle('on', !guide && k === kind);
      ui.kinds[k].setAttribute('aria-pressed', String(!guide && k === kind));
      ui.kinds[k].textContent = `${KIND[k].many}${loaded ? ` (${data[k].length})` : ''}`;
    }
    ui.add.textContent = KIND[kind].fresh;
    const cats = [...new Set(data[kind].map((x) => x.category))].sort((a, b) => a.localeCompare(b, 'en'));
    if (category && !cats.includes(category)) category = '';
    ui.cat.replaceChildren(h('option', { value: '' }, 'All categories'), ...cats.map((c) => h('option', { value: c }, c)));
    ui.cat.value = category;
    ui.cats.replaceChildren(...cats.map((c) => h('option', { value: c })));
  }

  function drawList() {
    const list = data[kind].filter(matches), sel = selected();
    const focusId = ui.list.contains(document.activeElement) ? document.activeElement.dataset.libId : null;
    ui.count.textContent = !loaded ? '' : list.length === 1 ? '1 item' : `${list.length} items`;
    if (!list.length) {
      const msg = loadError || (!loaded ? 'Loading the library…' : data[kind].length ? 'No items match your search.' : 'Nothing here yet. Create an item or restore the examples.');
      ui.list.replaceChildren(h('li', { class: 'empty' }, msg, loadError && h('div', null, btn('Try again', 'sm', () => load()))));
    } else {
      ui.list.replaceChildren(...list.map((x) => h('li', null,
        h('button', { type: 'button', class: 'lib-item', 'data-lib-id': x.id, 'data-tone': TONE[x.category], 'aria-current': x.id === (ed ? ed.id : current[kind]) ? 'true' : null, on: { click: () => choose(x.id) } },
          h('span', { class: 'lib-item-name' }, x.name),
          h('span', { class: 'lib-item-meta' }, x.category, kind === 'skills' && sel.includes(x.id) && h('b', null, 'Preselected'))))));
      if (focusId) { const b = [...ui.list.querySelectorAll('button')].find((y) => y.dataset.libId === focusId); if (b) b.focus({ preventScroll: true }); }
    }
    const n = data.skills.filter((x) => sel.includes(x.id)).length;
    ui.selInfo.hidden = kind !== 'skills' || !n;
    ui.selText.textContent = n === 1 ? '1 preselected for Chat and Benchmark' : `${n} preselected for Chat and Benchmark`;
  }

  function reveal() {
    const b = ui.list.querySelector('[aria-current]');
    if (b) b.scrollIntoView({ block: 'nearest' });
  }

  function choose(id) {
    if (!leave()) return;
    current[kind] = id;
    draw();
    // Sugli schermi stretti il dettaglio sta sotto l'elenco: ci si sposta lì.
    if (window.matchMedia('(max-width: 900px)').matches) { const t = ui.detail.querySelector('h3'); if (t) t.focus(); }
  }

  function switchKind(k) {
    if (k === (guide ? 'guide' : kind) || !leave()) return;
    guide = k === 'guide';
    if (!guide) kind = k;
    category = ''; query = ''; ui.search.value = '';
    try { localStorage.setItem(VIEW_KEY, k); } catch { /* vale finché la pagina è aperta */ }
    draw();
  }

  // ------------------------------------------------------------- dettaglio
  function drawDetail() {
    if (ed) return;           // mai ridisegnare sopra ciò che si sta scrivendo
    if (!item()) { const first = data[kind].find(matches); current[kind] = first ? first.id : null; }
    const x = item();
    if (!x) {
      delete ui.detail.dataset.shown;
      ui.detail.replaceChildren(h('p', { class: 'empty' }, loaded ? 'Choose an item from the list or create one.' : ''));
      return;
    }
    // Se la voce è la stessa di prima non si perdono fuoco, selezione del testo e scorrimento.
    const shown = JSON.stringify([kind, x, selected().includes(x.id)]);
    if (ui.detail.dataset.shown === shown) return;
    ui.detail.dataset.shown = shown;
    ui.detail.replaceChildren(...[
      h('div', { class: 'lib-head' },
        h('div', null, h('span', { class: 'lib-cat', 'data-tone': TONE[x.category] }, x.category), h('h3', { tabindex: '-1' }, x.name)),
        btn('Use in chat', 'primary', () => useInChat(x))),
      h('div', { class: 'row wrap lib-actions' },
        btn('Edit', 'sm', () => edit(x), { 'data-lib-edit': true }),
        btn('Duplicate', 'sm', guard(() => duplicate(x))),
        btn('Copy text', 'sm', guard(async () => { await navigator.clipboard.writeText(x.text); toast('Text copied'); })),
        kind === 'skills' && PHASES.has(x.id) && btn('View in guide', 'sm', () => { switchKind('guide'); goStep(x.id); }),
        btn('Delete', 'sm danger', guard(() => remove(x)))),
      kind === 'skills' && h('section', { class: 'lib-sec' }, h('h4', null, 'Install in another client'), installBox(x.id, 'Copies the instructions saved here into the client\'s skills, for all your projects. Later edits do not update the copy.')),
      kind === 'skills' && h('label', { class: 'lib-pre' },
        h('input', { type: 'checkbox', class: 'switch', checked: selected().includes(x.id), on: { change: (ev) => { if (!toggle(x.id, ev.target.checked)) ev.target.checked = !ev.target.checked; delete ui.detail.dataset.shown; drawList(); } } }),
        h('span', null, h('b', null, 'Preselect in Chat and Benchmark'), h('small', null, PHASES.has(x.id) ? 'Replaces the other phases in the guide. You can remove it at any time.' : 'It is already selected when you open those tabs; you can remove it at any time.'))),
      h('h4', null, KIND[kind].text),
      h('pre', { class: 'lib-text', tabindex: '0', 'aria-label': KIND[kind].text }, x.text),
      x.check && h('section', { class: 'lib-check' }, h('h4', null, 'How to check the result'), h('p', { class: 'hint' }, 'Helps you judge the reply. It is not sent to the model.'), h('div', { class: 'lib-check-text' }, x.check)),
    ].filter(Boolean));
  }

  function draw() { if (!root) return; drawBar(); if (guide) return drawGuide(); drawDetail(); drawList(); }

  // ------------------------------------------------ vista del percorso
  const stepOf = (id) => GUIDE.find((g) => g.id === id);
  const missing = (g) => (loaded ? [g.id, ...(g.with || [])].filter((id) => !data.skills.some((x) => x.id === id)) : []);
  const link = (url, label) => h('a', { href: url, target: '_blank', rel: 'noopener' }, label);

  // Una fase del percorso sostituisce le altre fasi, ma non le skill di altro tipo.
  const setPhase = (id, on) => setSelected([...selected().filter((x) => !PHASES.has(x)), ...(on ? [id] : [])], true);
  function activate(id, text) {
    if (typeof window.planciaGo !== 'function') return toast('The Chat tab is not available.', true);
    if (!setPhase(id, true)) return;
    draw();
    window.planciaGo('chat');
    if (text) window.dispatchEvent(new CustomEvent('plancia:prompt', { detail: { text } }));
    toast(`“${stepOf(id).title}” is the only active phase in chat`);
  }

  // Installazione in un client esterno. L'esito resta visibile anche se si cambia fase e si torna.
  function installBox(id, note) {
    const out = h('div', { class: 'lib-install-out', role: 'status' });
    const show = () => {
      const r = installs.get(id);
      out.replaceChildren(...(!r ? [] : r.wait ? [h('p', null, `Installing in ${TARGET[r.target].name}…`)] : r.error ? [h('p', { class: 'badline' }, `${TARGET[r.target].name}: ${r.error}`)] : [
        h('p', null, h('b', null, `Ready in ${TARGET[r.target].name}: `), r.installed.join(', ')),
        h('p', null, `${TARGET[r.target].reload} ${TARGET[r.target].start(r.installed[0])}`),
        h('p', { class: 'lib-path' }, r.folder)]));
    };
    const buttons = ['pi', 'opencode'].map((target) => btn(`Install in ${TARGET[target].name}`, '', guard(async () => {
      installs.set(id, { target, wait: true }); show();
      for (const b of buttons) b.disabled = true;
      try { installs.set(id, { target, ...await api('/api/setup/skills', { id, target }) }); } catch (e) { installs.set(id, { target, error: e.message }); }
      for (const b of buttons) b.disabled = false;
      show();
      // Da disabilitato il pulsante perde il fuoco: lo si restituisce se nel frattempo non è andato altrove.
      if (document.activeElement === document.body) buttons[target === 'pi' ? 0 : 1].focus();
    }), { 'data-lib-install': target }));
    show();
    return h('div', { class: 'lib-install' }, h('div', { class: 'row wrap' }, buttons), h('p', { class: 'hint' }, note), out);
  }

  function goStep(id) {
    step = id;
    drawGuide();
    ui.detail.querySelector('h3').focus({ preventScroll: true });
    // Si scorre solo se il dettaglio sta sotto l'elenco o se la sua cima è già fuori vista.
    if (window.matchMedia('(max-width: 900px)').matches || ui.detail.getBoundingClientRect().top < 0) ui.detail.scrollIntoView({ block: 'start' });
  }

  function drawGuide() {
    const sel = selected(), focusId = ui.rail.contains(document.activeElement) ? document.activeElement.dataset.libStep : null;
    const entry = (id, n, title, sub) => h('li', null, h('button', { type: 'button', class: 'lib-item lib-step', 'data-lib-step': id, 'aria-current': step === id ? 'true' : null, on: { click: () => goStep(id) } },
      n && h('span', { class: 'lib-num', 'aria-hidden': 'true' }, String(n)),
      h('span', { class: 'lib-step-text' }, h('span', { class: 'lib-item-name' }, title), h('span', { class: 'lib-item-meta' }, sub, sel.includes(id) && h('b', null, 'Active')))));
    ui.rail.replaceChildren(
      h('ul', null, entry('', null, 'Where to start', 'Choosing, installation and sources')),
      h('h4', null, 'The six phases'), h('ol', null, GUIDE.filter((g) => g.step).map((g) => entry(g.id, g.step, g.title, g.id))),
      h('h4', null, 'Supporting skills'), h('ul', null, GUIDE.filter((g) => !g.step).map((g) => entry(g.id, null, g.title, g.id))));
    if (focusId != null) [...ui.rail.querySelectorAll('button')].find((b) => b.dataset.libStep === focusId).focus({ preventScroll: true });

    const g = stepOf(step), shown = JSON.stringify(['guide', step, sample, g ? [sel.includes(g.id), missing(g)] : 0]);
    if (ui.detail.dataset.shown === shown) return;
    ui.detail.dataset.shown = shown;
    ui.detail.replaceChildren(...(g ? phaseView(g, sel.includes(g.id)) : startView()).filter(Boolean));
  }

  const facts = (rows) => h('dl', { class: 'lib-facts' }, rows.filter((r) => r[1]).map(([k, ...v]) => h('div', null, h('dt', null, k), h('dd', null, v))));

  function startView() {
    return [
      h('h3', { tabindex: '-1' }, 'From idea to finished work'),
      h('p', { class: 'lib-lead' }, 'Each phase prepares the material for the next. You do not always need them all: start from what you already have.'),
      h('ul', { class: 'lib-starts' }, STARTS.map(([label, id]) => h('li', null, h('button', { type: 'button', on: { click: () => goStep(id) } }, h('span', null, label), h('b', null, `${stepOf(id).step}. ${stepOf(id).title}`))))),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Install the full workflow'),
        installBox('@flow', 'Adds the six phases and the three supporting skills, for all your projects. If a different skill with the same name already exists, it stops without overwriting it.')),
      h('section', { class: 'lib-sec' }, h('h4', null, 'How to activate a phase'), facts([
        ['Plancia Chat', 'Open a phase and press “Activate in chat”: it replaces the previous phase. Typing /to-spec in the message instead adds it to those already active.'],
        ['Pi', 'Type ', h('code', null, '/skill:to-spec'), ' followed by your request.'],
        ['OpenCode', 'Ask for it explicitly: ', h('code', null, 'Use the to-spec skill'), ', then your request.'],
      ])),
      h('section', { class: 'lib-sec' }, h('h4', null, 'When to change conversation'), h('p', null, 'The interview, specification and tickets work well in the same one: all three need the context. Open a new one for each ticket and for the review. Before you switch, copy the result you want to take with you.')),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Import your own skill'), h('p', null, 'Choose its SKILL.md: you can review it, edit it and then install it in Pi or OpenCode from the Skills section.'), btn('Import SKILL.md', 'sm', () => ui.file.click())),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Sources and differences'),
        h('p', null, 'The method is by Matt Pocock, AI Hero. These are short versions rewritten for Plancia. They need no initial setup and do not publish tickets. Each phase lists its differences from the original version.'),
        h('p', null, 'The original catalogue also includes tools that are not available here, for example for long projects and for triaging issues.'),
        h('p', { class: 'lib-links' }, link(SOURCE + 'grill-with-docs', 'First phase page'), link('https://github.com/mattpocock/skills', 'Original catalogue'), link('https://opencode.ai/docs/skills/', 'Skills in OpenCode'), link('https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md', 'Skills in Pi'))),
    ];
  }

  function phaseView(g, on) {
    const gone = missing(g), to = g.step ? GUIDE.find((x) => x.step === g.step + 1) : stepOf(g.id === 'tdd' ? 'code-review' : g.used);
    const text = TARGET[sample].call(g.id, g.example), tip = sample === 'chat' ? g.chat : g.agent;
    return [
      h('div', { class: 'lib-head' },
        h('div', null, h('span', { class: 'lib-cat' }, g.step ? `Phase ${g.step} of 6` : `Supports phase ${stepOf(g.used).step}`), h('h3', { tabindex: '-1' }, g.title)),
        h('div', { class: 'row wrap' }, on && btn('Deactivate', '', () => { if (setPhase(g.id, false)) { draw(); ui.detail.querySelector('h3').focus(); } }),
          btn(on ? 'Go to chat' : 'Activate in chat', 'primary', () => activate(g.id), { disabled: gone.length > 0, 'data-lib-activate': g.id }))),
      h('p', { class: 'lib-lead' }, g.lead),
      gone.length > 0 && h('div', { class: 'box lib-gone' }, h('p', null, `Missing from the Library: ${gone.join(', ')}.`), btn('Restore examples', 'sm', restore)),
      facts([['Use it when', g.when], ['Skip it when', g.skip], ['What you get', g.result], ['Includes', g.with && `${g.with.join(' and ')}, activated together with this one.`]]),
      h('section', { class: 'lib-sec' },
        h('div', { class: 'lib-ex-head' }, h('h4', null, 'Try it with a concrete case'),
          h('div', { class: 'seg', role: 'group', 'aria-label': 'Where you want to use the example' }, Object.entries(TARGET).map(([k, t]) => h('button', { type: 'button', class: k === sample ? 'on' : '', 'aria-pressed': String(k === sample), 'data-lib-sample': k, on: { click: () => { sample = k; drawGuide(); ui.detail.querySelector(`[data-lib-sample="${k}"]`).focus({ preventScroll: true }); } } }, t.name)))),
        h('pre', { class: 'lib-text lib-example', tabindex: '0', 'aria-label': 'Example to copy' }, text),
        h('div', { class: 'row wrap lib-ex-actions' },
          btn('Copy example', 'sm', guard(async () => { await navigator.clipboard.writeText(text); toast('Text copied'); })),
          sample === 'chat' && btn('Activate and try in chat', 'sm', () => activate(g.id, g.example), { disabled: gone.length > 0 })),
        h('p', null, h('b', null, 'How to tell if it works. '), g.expect),
        tip && h('p', null, tip)),
      h('section', { class: 'lib-sec' }, h('h4', null, 'What to do next'), h('p', null, g.next),
        to && btn(`Open phase ${to.step}: ${to.title}`, 'sm', () => goStep(to.id))),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Install this skill'),
        installBox(g.id, g.with ? `Also adds ${g.with.join(' and ')}, which this phase needs.` : 'Adds only this skill, for all your projects.')),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Differences from the original'), h('p', null, g.differs),
        h('p', { class: 'lib-links' }, link(SOURCE + g.id, `Read ${g.id} on AI Hero`), !gone.includes(g.id) && btn('View instructions', 'ghost sm', () => openSkill(g.id)))),
    ];
  }

  function openSkill(id) {
    switchKind('skills');
    current.skills = id;
    draw(); reveal();
    const t = ui.detail.querySelector('h3'); if (t) t.focus();
  }

  function useInChat(x) {
    if (kind === 'skills' && PHASES.has(x.id)) return activate(x.id);
    if (typeof window.planciaGo !== 'function') return toast('The Chat tab is not available.', true);
    if (kind === 'skills') {
      if (!toggle(x.id, true)) return;
      draw();
      window.planciaGo('chat');
      toast(`“${x.name}” is preselected for chat`);
    } else {
      window.planciaGo('chat');
      window.dispatchEvent(new CustomEvent('plancia:prompt', { detail: { text: x.text } }));
    }
  }

  // Una voce appena creata deve vedersi anche se i filtri attivi la nasconderebbero.
  function show(x) {
    current[kind] = x.id;
    if (!matches(x)) { query = ''; category = ''; ui.search.value = ''; }
  }
  const focusEdit = () => (ui.detail.querySelector('[data-lib-edit]') || ui.add).focus();

  async function duplicate(x) {
    const r = await api('/api/library/duplicate', { kind, id: x.id });
    show(r.item);
    await changed();
    reveal();
    toast('Copy created');
    focusEdit();
  }

  async function remove(x) {
    if (!confirm(`Delete “${x.name}”? ${x.id.startsWith('es-') ? 'This is an example: you can restore its original version.' : 'This cannot be undone.'}`)) return;
    const vis = data[kind].filter(matches), i = vis.findIndex((y) => y.id === x.id);
    await api('/api/library/delete', { kind, id: x.id });
    const next = vis[i + 1] || vis[i - 1];
    current[kind] = next ? next.id : null;
    await changed();
    toast('Item deleted');
    (ui.list.querySelector('[aria-current]') || ui.add).focus();
  }

  // -------------------------------------------------------------- modifica
  const KEYS = ['name', 'category', 'text', 'check'];
  const dirty = () => !!ed && KEYS.some((k) => ed.inputs[k].value !== ed.orig[k]);
  function leave() {
    if (dirty() && !confirm('Close without saving your changes?')) return false;
    ed = null;
    return true;
  }

  function edit(x, imported) {
    if (!leave()) return;
    const K = KIND[kind], from = x || {}, I = {}, mine = { kind, id: from.id || null, inputs: I, orig: {} };
    ed = mine;
    I.name = h('input', { id: 'lib-f-name', maxlength: 120, 'aria-required': 'true', autocomplete: 'off', value: from.name || '' });
    I.category = h('input', { id: 'lib-f-category', maxlength: 40, list: 'lib-cats', autocomplete: 'off', value: from.category || '' });
    I.text = h('textarea', { id: 'lib-f-text', class: 'lib-ta', spellcheck: 'false', 'aria-required': 'true', value: from.text || '' });
    I.check = h('textarea', { id: 'lib-f-check', class: 'lib-ta short', spellcheck: 'false', value: from.check || '' });
    for (const k of KEYS) mine.orig[k] = imported ? '' : I[k].value;   // un file importato è da salvare anche se non lo si tocca
    const err = h('p', { class: 'badline', role: 'alert', id: 'lib-err', hidden: true });
    const count = h('small', { class: 'lib-chars' });
    const counter = () => { count.textContent = `${int(I.text.value.length)} characters`; };
    const fld = (k, label, hint) => h('div', { class: 'field' }, h('label', { for: 'lib-f-' + k }, label, hint && h('small', null, ' ' + hint)), I[k]);
    const submit = h('button', { type: 'submit', class: 'btn primary' }, 'Save');
    const save = guard(async () => {
      err.hidden = true; submit.disabled = true;
      for (const k of KEYS) { I[k].removeAttribute('aria-invalid'); I[k].removeAttribute('aria-describedby'); }
      try {
        const r = await api('/api/library/save', { kind: mine.kind, item: { id: mine.id || undefined, ...Object.fromEntries(KEYS.map((k) => [k, I[k].value])) } });
        const still = ed === mine;
        if (still) { ed = null; show(r.item); }
        await changed();
        toast(mine.id ? 'Changes saved' : 'Item saved');
        if (still) { reveal(); focusEdit(); }
      } catch (e) {
        err.textContent = e.message; err.hidden = false;
        if (I[e.field]) { I[e.field].setAttribute('aria-invalid', 'true'); I[e.field].setAttribute('aria-describedby', 'lib-err'); I[e.field].focus(); }
      } finally { submit.disabled = false; }
    });
    const form = h('form', {
      novalidate: true, class: 'lib-form', on: {
        input: (ev) => { ev.target.removeAttribute('aria-invalid'); counter(); },
        keydown: (ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); save(); } },
        submit: (ev) => { ev.preventDefault(); save(); },
      },
    },
    h('h3', null, mine.id ? K.edit : K.fresh),
    imported && h('div', { class: 'box lib-import' }, h('b', null, `Read from ${imported.file}`), h('p', null, 'Review the text before saving it: it will become an instruction for the model. Nothing is added until you press Save.'), imported.warnings.length > 0 && h('ul', null, imported.warnings.map((w) => h('li', null, w)))),
    h('div', { class: 'lib-two' }, fld('name', 'Name'), fld('category', 'Category')),
    fld('text', K.text, K.textHint), count,
    fld('check', 'How to check the result', 'Optional. For you only; the model does not receive it.'),
    err,
    h('div', { class: 'row wrap lib-save' }, submit, btn('Cancel', '', () => { if (leave()) { draw(); focusEdit(); } }), h('small', null, 'Ctrl+S to save. Do not enter passwords, keys or personal data.')));
    counter();
    delete ui.detail.dataset.shown;
    ui.detail.replaceChildren(form);
    drawList();
    I.name.focus();
  }

  const importFile = guard(async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    let text;
    try {
      if (f.size > MAX_FILE) throw new Error('The file is too large to be a text-only skill.');
      const bytes = await f.arrayBuffer();
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error('The file is not readable UTF-8 text.'); }
    } finally { ui.file.value = ''; }     // così lo stesso file si può scegliere di nuovo
    const r = await api('/api/library/parse-skill', { text, fileName: f.name });
    if (!leave()) return;
    switchKind('skills');
    edit(r.item, { file: f.name, warnings: r.warnings });
  });

  const restore = guard(async () => {
    const r = await api('/api/library/restore', {});
    if (r.added) await changed();
    toast(r.added ? (r.added === 1 ? '1 example restored' : `${r.added} examples restored`) : 'All the examples are already there');
  });

  // Frecce, Inizio e Fine spostano il fuoco fra le voci dell'elenco.
  function arrows(ev) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) return;
    const all = [...ev.currentTarget.querySelectorAll('.lib-item')], i = all.indexOf(document.activeElement);
    if (i < 0) return;
    ev.preventDefault();
    all[ev.key === 'Home' ? 0 : ev.key === 'End' ? all.length - 1 : Math.max(0, Math.min(all.length - 1, i + (ev.key === 'ArrowDown' ? 1 : -1)))].focus();
  }

  // ----------------------------------------------------------------- avvio
  function mount(el) {
    if (root || !el) return;
    ui = { kinds: {} };
    ui.kinds.guide = h('button', { type: 'button', on: { click: () => switchKind('guide') } }, 'Guided workflow');
    for (const k of Object.keys(KIND)) ui.kinds[k] = h('button', { type: 'button', on: { click: () => switchKind(k) } });
    ui.file = h('input', { type: 'file', accept: '.md,.markdown,.txt,text/markdown,text/plain', hidden: true, 'aria-label': 'SKILL.md file to import', on: { change: importFile } });
    ui.add = btn('', 'primary', () => edit(null));
    ui.search = h('input', { type: 'search', placeholder: 'Search names and text', 'aria-label': 'Search the library', spellcheck: 'false', on: { input: () => { query = ui.search.value.trim(); drawList(); } } });
    ui.cat = h('select', { 'aria-label': 'Category', on: { change: () => { category = ui.cat.value; drawList(); } } });
    ui.cats = h('datalist', { id: 'lib-cats' });
    ui.count = h('span', { class: 'hint', role: 'status' });
    ui.list = h('ul', {
      class: 'lib-list', 'aria-label': 'Library items', on: {
        keydown: arrows,
      },
    });
    ui.selText = h('span', null);
    ui.selInfo = h('div', { class: 'lib-sel', hidden: true }, ui.selText, btn('Clear', 'ghost sm', () => { if (setSelected([])) draw(); }));
    ui.rail = h('nav', { class: 'card lib-side lib-rail', 'aria-label': 'Workflow phases', on: { keydown: arrows } });
    ui.side = h('div', { class: 'card lib-side' }, ui.selInfo, ui.list,
      h('div', { class: 'row between lib-foot' }, ui.count, btn('Restore examples', 'ghost sm', restore, { title: 'Brings back deleted examples without touching edited ones' })));
    ui.detail = h('div', { class: 'card lib-detail' });
    root = h('div', { class: 'lib' },
      h('div', { class: 'sec-head' },
        h('div', null, h('h2', null, 'Library'), h('p', { class: 'hint' }, 'Prompts are requests ready to send. Skills are working instructions that accompany the conversation. The included examples also explain how to check the result.')),
        h('div', { class: 'row wrap lib-top' }, btn('Import SKILL.md', '', () => ui.file.click()), ui.add, ui.file)),
      h('div', { class: 'lib-bar' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Library section' }, ui.kinds.guide, ui.kinds.prompts, ui.kinds.skills), ui.search, ui.cat, ui.cats),
      h('div', { class: 'lib-cols' },
        ui.rail, ui.side,
        ui.detail));
    el.replaceChildren(root);
    draw();
  }

  // Chiamata a ogni stato: si lavora solo quando la scheda diventa visibile.
  function update(state, visible) {
    if (visible && !wasVisible && root) load();
    wasVisible = !!visible;
  }

  window.PlanciaLibrary = { mount, update, guide: GUIDE };
})();
