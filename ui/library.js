'use strict';
// Libreria: raccolta di prompt e skill in solo testo. Espone window.PlanciaLibrary = { mount, update, guide }.
// I testi passano sempre da textContent o value: nulla di ciò che contengono viene interpretato.
(() => {
  const SEL_KEY = 'plancia.skillIds', VIEW_KEY = 'plancia.libraryView';
  const MAX_FILE = 250000;    // byte; il limite vero, in caratteri, lo applica il server
  const KIND = {
    prompts: { many: 'Prompt', fresh: 'Nuovo prompt', edit: 'Modifica prompt', text: 'Testo del prompt', textHint: 'È ciò che il modello riceve.' },
    skills: { many: 'Skill', fresh: 'Nuova skill', edit: 'Modifica skill', text: 'Istruzioni', textHint: 'Regole di lavoro aggiunte alla conversazione. Solo testo: Plancia non esegue comandi contenuti qui.' },
  };
  const TONE = { 'Modelli 3D': 'azure', 'Three.js': 'violet', Giochi: 'amber', 'Uso del computer (simulato)': 'azure', 'Sicurezza difensiva': 'amber', Scrittura: 'violet' };

  // ------------------------------------------------------ percorso guidato
  // Un solo caso attraversa tutte le fasi: la lista d'attesa dei corsi di una palestra.
  // Ogni esempio contiene i dati che servono e si può provare anche da solo.
  // «differs» confronta server/skill-pack.js con le pagine di AI Hero, lette a dicembre 2026.
  const SOURCE = 'https://www.aihero.dev/skills-';
  const GUIDE = [
    {
      id: 'grill-with-docs', step: 1, title: 'Chiarisci l\'idea', with: ['grilling', 'domain-modeling'],
      lead: 'Il modello ti intervista, una decisione alla volta, e propone termini e scelte da conservare.',
      when: 'Sai cosa vuoi ottenere ma restano casi dubbi, parole ambigue o scelte costose da cambiare.',
      skip: 'Sai già descrivere la modifica con precisione: passa alla specifica o, se è piccola, alla realizzazione.',
      example: `Nella nostra palestra i corsi hanno posti limitati. Vorrei una lista d'attesa: quando qualcuno disdice, il posto va alla prima persona in lista.

Oggi la segreteria telefona alle persone una per una. Usano l'app 400 soci e i corsi hanno 12 posti.

Non ho deciso quanto tempo dare per confermare, né cosa succede se il posto si libera di notte.

Intervistami una domanda alla volta, con la tua raccomandazione. Rispondi in italiano.`,
      expect: 'Una sola domanda, con una raccomandazione e il suo costo, poi il modello si ferma. Se ne fa cinque insieme o comincia a scrivere codice, ricordagli la regola.',
      result: 'Comportamento concordato, esclusioni e rischi. In chat i blocchi glossary e adr diventano proposte che puoi approvare ed esportare.',
      next: 'Quando le domande rimaste non cambierebbero più il progetto, resta nella stessa conversazione e passa alla specifica.',
      agent: 'Apri il client nella cartella del progetto: può leggere il codice invece di chiedertelo.',
      differs: 'L\'originale chiede più cose per turno, tutte quelle già decidibili, e scrive da sé GLOSSARY.md e le ADR in docs/adr. Qui arriva una domanda per volta e i documenti sono proposte da approvare.',
    },
    {
      id: 'to-spec', step: 2, title: 'Scrivi la specifica',
      lead: 'Trasforma le decisioni prese in un documento che si capisce anche senza aver letto la conversazione.',
      when: 'Le decisioni sono prese e il lavoro richiederà più sessioni o più persone.',
      skip: 'Mancano ancora decisioni, e allora torna all\'intervista, oppure la modifica sta in una sola sessione.',
      example: `Scrivi la specifica della lista d'attesa usando solo queste decisioni:

- Quando un posto si libera, nasce un'offerta per la prima persona in lista.
- L'offerta dura 2 ore. Se scade, passa alla persona successiva.
- Fra le 22 e le 8 non si inviano offerte: quelle in sospeso partono alle 8.
- Chi rifiuta esce dalla lista di quel corso.
- Pagamenti e corsi privati sono esclusi.

Segna come ipotesi tutto ciò che non ho deciso. Rispondi in italiano.`,
      expect: 'I criteri di accettazione si possono verificare, per esempio «alle 23 non parte alcuna offerta». Ciò che non hai deciso, come il canale di notifica, è segnato come ipotesi.',
      result: 'Una bozza in Markdown con problema, esclusioni, esempi, criteri di accettazione e verifiche.',
      next: 'Correggi le ipotesi, approva la bozza e chiedi i ticket nella stessa conversazione.',
      differs: 'L\'originale concorda prima i punti in cui provare il codice e pubblica la specifica nel gestore dei ticket. Qui ricevi una bozza e decidi tu dove metterla.',
    },
    {
      id: 'to-tickets', step: 3, title: 'Dividi in ticket',
      lead: 'Divide la specifica in parti piccole, ciascuna già dimostrabile a chi la userà.',
      when: 'La specifica è approvata ma non entra in una sola sessione di lavoro.',
      skip: 'Basta una sessione: realizza direttamente la specifica.',
      example: `Dividi in ticket questa specifica approvata.

Lista d'attesa dei corsi:
1. Un socio si mette in lista quando il corso è pieno.
2. Se un posto si libera, la prima persona riceve un'offerta valida 2 ore.
3. Se l'offerta scade o viene rifiutata, passa alla persona successiva.
4. Fra le 22 e le 8 le offerte restano in sospeso.
5. La segreteria vede lista e offerte di ogni corso.

Ogni ticket deve mostrare un risultato a un socio o alla segreteria. Indica dipendenze e primo ticket da prendere. Rispondi in italiano.`,
      expect: 'Il primo ticket mostra già qualcosa, per esempio un socio che entra in lista. Ticket come «tutto il database» e poi «tutta l\'interfaccia» sono divisi per strati: falli rifare.',
      result: 'Ticket numerati con ambito, dipendenze, prove e criteri. Indica anche quale è pronto per primo.',
      next: 'Copia il primo ticket pronto e apri una conversazione nuova per realizzarlo. Fai lo stesso per ogni ticket.',
      differs: 'L\'originale chiede conferma dell\'elenco e poi crea i ticket con i collegamenti fra loro, oppure un file per ciascuno. Qui restano in Markdown e viene chiesto un controllo delle dipendenze circolari.',
    },
    {
      id: 'implement', step: 4, title: 'Realizza un ticket', with: ['tdd', 'code-review'],
      lead: 'Prende un ticket pronto, parte dalle prove e rivede il risultato prima di consegnarlo.',
      when: 'Hai un ticket senza dipendenze aperte, oppure una modifica piccola e già decisa.',
      skip: 'Il comportamento è ancora in discussione o il ticket ne contiene altri tre.',
      example: `Realizza questo ticket in JavaScript, senza librerie.

T2 · Offerta del posto
Quando un posto si libera, la prima persona in lista riceve un'offerta valida 2 ore.

Criteri:
- con la lista vuota il posto resta libero e non ci sono errori
- la conferma dopo 1 ora e 59 minuti è accettata
- la conferma dopo 2 ore esatte è rifiutata
- la stessa offerta non si può confermare due volte

L'ora corrente arriva come parametro, in millisecondi. Scrivi prima le prove con node:assert. Dimmi quali hai eseguito davvero. Rispondi in italiano.`,
      expect: 'Le prove coprono i quattro criteri. In chat il modello non può eseguirle: deve dirlo, e tocca a te lanciarle.',
      result: 'Prove, codice e un resoconto di ciò che è stato verificato e di ciò che manca.',
      next: 'Esegui le prove. Poi apri una conversazione nuova e fai rivedere il diff a chi non l\'ha scritto.',
      chat: 'La chat di Plancia può solo proporre il codice. Per modificare davvero i file usa Pi o OpenCode nella cartella del progetto.',
      agent: 'Apri il client nella cartella del progetto: può modificare i file ed eseguire le prove.',
      differs: 'L\'originale esegue le prove, fa la revisione e registra un commit sul ramo corrente. Qui i commit restano a te, salvo richiesta esplicita.',
    },
    {
      id: 'code-review', step: 5, title: 'Rivedi la modifica',
      lead: 'Confronta un diff con ciò che era stato concordato e separa i problemi bloccanti dai miglioramenti.',
      when: 'Una modifica è pronta e vuoi controllarla prima di unirla, anche se l\'ha scritta una persona.',
      skip: 'Non c\'è ancora codice, oppure vuoi valutare un intero progetto e non una modifica.',
      example: `Rivedi questo diff. Le date sono in millisecondi.

Criteri concordati: offerta valida 2 ore, nessun errore con la lista vuota, una sola conferma per offerta.

${'```'}diff
+function postoLiberato(corso, adesso) {
+  const prima = corso.attesa.shift();
+  prima.scadenza = adesso + 2 * 60 * 60;
+  corso.offerta = prima;
+}
+function conferma(corso, socio, adesso) {
+  if (corso.offerta.socio !== socio) return false;
+  corso.iscritti.push(socio);
+  return true;
+}
${'```'}

Per ogni problema indica riga, conseguenza, caso concreto e correzione minima. Rispondi in italiano.`,
      expect: 'I difetti inseriti sono quattro: errore con la lista vuota, scadenza calcolata in secondi, scadenza mai controllata, conferma ripetibile.',
      result: 'Problemi in ordine di gravità, ciascuno con un caso che lo dimostra, più le parti non verificate.',
      next: 'Correggi i problemi bloccanti e ripeti la revisione. Finito il lavoro, passa alla retrospettiva.',
      agent: 'In un progetto Git non serve incollare il diff: chiedi di confrontare le modifiche con il ramo main.',
      differs: 'L\'originale parte da un punto fisso di Git e usa due agenti separati: uno per gli standard del progetto, uno per la specifica. Qui la revisione è una sola, ordinata per gravità.',
    },
    {
      id: 'retro', step: 6, title: 'Impara dal lavoro fatto',
      lead: 'Cerca nei fatti cosa ripetere e quale lavoro rifatto si poteva evitare.',
      when: 'Hai finito e qualcosa è costato più del previsto.',
      skip: 'Vuoi un giudizio sul codice: per quello c\'è la revisione.',
      example: `Fai la retrospettiva di questo lavoro.

Piano: 5 ticket in 3 giorni.
Risultato: 5 ticket in 5 giorni.

Fatti:
- Le prove sulla scadenza hanno trovato subito un errore fra secondi e millisecondi.
- T4 è stato rifatto: la regola delle 22 non diceva in quale fuso orario.
- La revisione di T2 ha trovato una conferma ripetibile, corretta in 20 minuti.

Proponi una sola modifica alle istruzioni del progetto e come misurarla la prossima volta. Rispondi in italiano.`,
      expect: 'La proposta nasce da un fatto citato, come indicare sempre il fuso nelle regole orarie, e ha una misura. «Comunicare meglio» non basta.',
      result: 'Un successo da ripetere, una causa di lavoro rifatto e una modifica da provare.',
      next: 'Scegli se adottare la modifica, poi ricomincia dalla fase 1 con la prossima idea.',
      agent: 'Chiedila nella sessione in cui hai lavorato: lì ci sono già i passaggi da esaminare.',
      differs: 'L\'originale rilegge la sessione, elenca più rimedi per gravità e aspetta la tua scelta. Qui cerchi un successo e una causa di rifacimento, con una sola modifica misurabile.',
    },
    {
      id: 'grilling', title: 'Intervista mirata', used: 'grill-with-docs',
      lead: 'Solo l\'intervista, senza glossario né decisioni da archiviare.',
      when: 'Devi sciogliere un dubbio, anche fuori dal software.',
      skip: 'Stai cambiando un progetto e vuoi conservare termini e decisioni: usa la fase 1.',
      example: `Devo scegliere se spostare i corsi serali dalle 19 alle 18:30.

Oggi alle 19 ci sono in media 11 iscritti su 12. Tre soci su 40 hanno chiesto di anticipare. Alle 18:30 la sala è libera solo il martedì e il giovedì.

Aiutami a decidere con una domanda alla volta. Rispondi in italiano.`,
      expect: 'La prima domanda riguarda ciò che può cambiare la scelta, non un dato che hai già scritto.',
      result: 'Una decisione più chiara. Nessun documento.',
      next: 'Se ne nasce una modifica al progetto, porta le conclusioni nella fase 1 o 2.',
      differs: 'L\'originale raggruppa in ogni turno le domande già affrontabili e cerca i fatti con altri agenti. Qui si procede una domanda alla volta con il materiale disponibile.',
    },
    {
      id: 'domain-modeling', title: 'Parole e decisioni', used: 'grill-with-docs',
      lead: 'Dà un significato preciso ai termini e registra solo le decisioni che contano.',
      when: 'Nel progetto la stessa parola indica cose diverse.',
      skip: 'Vuoi solo conoscere un termine già definito: leggilo nel glossario.',
      example: `Nel nostro progetto «prenotazione» indica tre cose: il posto confermato, la richiesta in lista d'attesa e il posto offerto per 2 ore.

Proponi un termine per ciascuna, spiega da quale stato si passa all'altro e restituisci un blocco glossary. Scrivi una adr solo se la scelta lo merita. Rispondi in italiano.`,
      expect: 'Tre termini distinti, per esempio prenotazione, richiesta e offerta. Dare un nome di solito non basta a giustificare una ADR.',
      result: 'Voci di glossario e, se servono, decisioni motivate. In chat le approvi dal pannello delle proposte.',
      next: 'Usa gli stessi termini nella specifica e nei ticket.',
      differs: 'L\'originale aggiorna GLOSSARY.md mentre lavora e propone le ADR più importanti. Qui ricevi blocchi da approvare.',
    },
    {
      id: 'tdd', title: 'Sviluppo guidato dalle prove', used: 'implement',
      lead: 'Una prova che fallisce, il codice minimo per superarla, poi la pulizia.',
      when: 'Devi realizzare o correggere un comportamento con ingressi e risultati precisi.',
      skip: 'Il comportamento non è deciso, oppure devi toccare solo configurazione e collegamenti.',
      example: `Correggi questo errore partendo da una prova.

${'```'}js
const scaduta = (offerta, adesso) => adesso > offerta.scadenza;
${'```'}

A 2 ore esatte l'offerta deve risultare scaduta, invece è ancora valida.

Scrivi la prova che fallisce, poi la correzione minima. Aggiungi un caso appena prima del limite. Distingui ciò che hai eseguito da ciò che prevedi. Rispondi in italiano.`,
      expect: 'La prova con adesso uguale a scadenza fallisce prima della correzione. Il cambiamento minimo è da > a >=.',
      result: 'Prove e codice minimo, con i risultati osservati.',
      next: 'Fai rivedere il diff con la fase 5.',
      differs: 'L\'originale concorda prima i punti da provare e, da giugno 2026, lascia la pulizia del codice alla revisione. Qui la pulizia resta nel ciclo e si chiedono un caso limite e uno di errore.',
    },
  ];
  const PHASES = new Set(GUIDE.map((g) => g.id));
  const STARTS = [
    ['Ho un\'idea, ma mancano decisioni', 'grill-with-docs'],
    ['È tutto deciso e il lavoro è lungo', 'to-spec'],
    ['Ho una specifica approvata da dividere', 'to-tickets'],
    ['La modifica è piccola e già chiara', 'implement'],
    ['Ho un diff da controllare', 'code-review'],
    ['Ho finito, ma è costato troppo tempo', 'retro'],
  ];
  const TARGET = {
    chat: { name: 'Chat di Plancia', call: (id, text) => text },
    pi: { name: 'Pi', call: (id, text) => `/skill:${id} ${text}`, reload: 'Se Pi è già aperto, scrivi /reload.', start: (id) => `Poi scrivi /skill:${id} seguito dalla richiesta.` },
    opencode: { name: 'OpenCode', call: (id, text) => `Usa la skill ${id} per questa richiesta.\n\n${text}`, reload: 'Se OpenCode è già aperto, riavvialo.', start: (id) => `Poi scrivi «Usa la skill ${id}» seguito dalla richiesta.` },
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
    } catch { toast('Non riesco a ricordare la scelta: l\'archivio della pagina non è disponibile.', true); return false; }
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
    const cats = [...new Set(data[kind].map((x) => x.category))].sort((a, b) => a.localeCompare(b, 'it'));
    if (category && !cats.includes(category)) category = '';
    ui.cat.replaceChildren(h('option', { value: '' }, 'Tutte le categorie'), ...cats.map((c) => h('option', { value: c }, c)));
    ui.cat.value = category;
    ui.cats.replaceChildren(...cats.map((c) => h('option', { value: c })));
  }

  function drawList() {
    const list = data[kind].filter(matches), sel = selected();
    const focusId = ui.list.contains(document.activeElement) ? document.activeElement.dataset.libId : null;
    ui.count.textContent = !loaded ? '' : list.length === 1 ? '1 voce' : `${list.length} voci`;
    if (!list.length) {
      const msg = loadError || (!loaded ? 'Carico la libreria…' : data[kind].length ? 'Nessuna voce corrisponde alla ricerca.' : 'Qui non c\'è ancora nulla. Crea una voce o ripristina gli esempi.');
      ui.list.replaceChildren(h('li', { class: 'empty' }, msg, loadError && h('div', null, btn('Riprova', 'sm', () => load()))));
    } else {
      ui.list.replaceChildren(...list.map((x) => h('li', null,
        h('button', { type: 'button', class: 'lib-item', 'data-lib-id': x.id, 'data-tone': TONE[x.category], 'aria-current': x.id === (ed ? ed.id : current[kind]) ? 'true' : null, on: { click: () => choose(x.id) } },
          h('span', { class: 'lib-item-name' }, x.name),
          h('span', { class: 'lib-item-meta' }, x.category, kind === 'skills' && sel.includes(x.id) && h('b', null, 'Preselezionata'))))));
      if (focusId) { const b = [...ui.list.querySelectorAll('button')].find((y) => y.dataset.libId === focusId); if (b) b.focus({ preventScroll: true }); }
    }
    const n = data.skills.filter((x) => sel.includes(x.id)).length;
    ui.selInfo.hidden = kind !== 'skills' || !n;
    ui.selText.textContent = n === 1 ? '1 preselezionata per Chat e Benchmark' : `${n} preselezionate per Chat e Benchmark`;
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
      ui.detail.replaceChildren(h('p', { class: 'empty' }, loaded ? 'Scegli una voce dall\'elenco oppure creane una.' : ''));
      return;
    }
    // Se la voce è la stessa di prima non si perdono fuoco, selezione del testo e scorrimento.
    const shown = JSON.stringify([kind, x, selected().includes(x.id)]);
    if (ui.detail.dataset.shown === shown) return;
    ui.detail.dataset.shown = shown;
    ui.detail.replaceChildren(...[
      h('div', { class: 'lib-head' },
        h('div', null, h('span', { class: 'lib-cat', 'data-tone': TONE[x.category] }, x.category), h('h3', { tabindex: '-1' }, x.name)),
        btn('Usa in chat', 'primary', () => useInChat(x))),
      h('div', { class: 'row wrap lib-actions' },
        btn('Modifica', 'sm', () => edit(x), { 'data-lib-edit': true }),
        btn('Duplica', 'sm', guard(() => duplicate(x))),
        btn('Copia il testo', 'sm', guard(async () => { await navigator.clipboard.writeText(x.text); toast('Testo copiato'); })),
        kind === 'skills' && PHASES.has(x.id) && btn('Vedi nel percorso', 'sm', () => { switchKind('guide'); goStep(x.id); }),
        btn('Elimina', 'sm danger', guard(() => remove(x)))),
      kind === 'skills' && h('section', { class: 'lib-sec' }, h('h4', null, 'Installa in un altro client'), installBox(x.id, 'Copia le istruzioni salvate qui fra le skill del client, per tutti i tuoi progetti. Le modifiche successive non lo aggiornano.')),
      kind === 'skills' && h('label', { class: 'lib-pre' },
        h('input', { type: 'checkbox', class: 'switch', checked: selected().includes(x.id), on: { change: (ev) => { if (!toggle(x.id, ev.target.checked)) ev.target.checked = !ev.target.checked; delete ui.detail.dataset.shown; drawList(); } } }),
        h('span', null, h('b', null, 'Preseleziona in Chat e Benchmark'), h('small', null, PHASES.has(x.id) ? 'Sostituisce le altre fasi del percorso. Puoi toglierla ogni volta.' : 'La trovi già scelta quando apri quelle schede; puoi toglierla ogni volta.'))),
      h('h4', null, KIND[kind].text),
      h('pre', { class: 'lib-text', tabindex: '0', 'aria-label': KIND[kind].text }, x.text),
      x.check && h('section', { class: 'lib-check' }, h('h4', null, 'Come controllare l\'esito'), h('p', { class: 'hint' }, 'Serve a te per giudicare la risposta. Non viene inviato al modello.'), h('div', { class: 'lib-check-text' }, x.check)),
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
    if (typeof window.planciaGo !== 'function') return toast('La scheda Chat non è disponibile.', true);
    if (!setPhase(id, true)) return;
    draw();
    window.planciaGo('chat');
    if (text) window.dispatchEvent(new CustomEvent('plancia:prompt', { detail: { text } }));
    toast(`«${stepOf(id).title}» è l'unica fase attiva in chat`);
  }

  // Installazione in un client esterno. L'esito resta visibile anche se si cambia fase e si torna.
  function installBox(id, note) {
    const out = h('div', { class: 'lib-install-out', role: 'status' });
    const show = () => {
      const r = installs.get(id);
      out.replaceChildren(...(!r ? [] : r.wait ? [h('p', null, `Installo in ${TARGET[r.target].name}…`)] : r.error ? [h('p', { class: 'badline' }, `${TARGET[r.target].name}: ${r.error}`)] : [
        h('p', null, h('b', null, `Pronte in ${TARGET[r.target].name}: `), r.installed.join(', ')),
        h('p', null, `${TARGET[r.target].reload} ${TARGET[r.target].start(r.installed[0])}`),
        h('p', { class: 'lib-path' }, r.folder)]));
    };
    const buttons = ['pi', 'opencode'].map((target) => btn(`Installa in ${TARGET[target].name}`, '', guard(async () => {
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
      h('span', { class: 'lib-step-text' }, h('span', { class: 'lib-item-name' }, title), h('span', { class: 'lib-item-meta' }, sub, sel.includes(id) && h('b', null, 'Attiva')))));
    ui.rail.replaceChildren(
      h('ul', null, entry('', null, 'Da dove parto', 'Scelta, installazione e fonti')),
      h('h4', null, 'Le sei fasi'), h('ol', null, GUIDE.filter((g) => g.step).map((g) => entry(g.id, g.step, g.title, g.id))),
      h('h4', null, 'Skill di supporto'), h('ul', null, GUIDE.filter((g) => !g.step).map((g) => entry(g.id, null, g.title, g.id))));
    if (focusId != null) [...ui.rail.querySelectorAll('button')].find((b) => b.dataset.libStep === focusId).focus({ preventScroll: true });

    const g = stepOf(step), shown = JSON.stringify(['guide', step, sample, g ? [sel.includes(g.id), missing(g)] : 0]);
    if (ui.detail.dataset.shown === shown) return;
    ui.detail.dataset.shown = shown;
    ui.detail.replaceChildren(...(g ? phaseView(g, sel.includes(g.id)) : startView()).filter(Boolean));
  }

  const facts = (rows) => h('dl', { class: 'lib-facts' }, rows.filter((r) => r[1]).map(([k, ...v]) => h('div', null, h('dt', null, k), h('dd', null, v))));

  function startView() {
    return [
      h('h3', { tabindex: '-1' }, 'Dall\'idea al lavoro finito'),
      h('p', { class: 'lib-lead' }, 'Ogni fase prepara il materiale per la successiva. Non servono sempre tutte: parti da ciò che hai già.'),
      h('ul', { class: 'lib-starts' }, STARTS.map(([label, id]) => h('li', null, h('button', { type: 'button', on: { click: () => goStep(id) } }, h('span', null, label), h('b', null, `${stepOf(id).step}. ${stepOf(id).title}`))))),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Installa tutto il percorso'),
        installBox('@flow', 'Aggiunge le sei fasi e le tre skill di supporto, per tutti i tuoi progetti. Se esiste già una skill diversa con lo stesso nome, si ferma senza sovrascriverla.')),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Come si attiva una fase'), facts([
        ['Chat di Plancia', 'Apri una fase e premi «Attiva in chat»: sostituisce la fase precedente. Scrivere /to-spec nel messaggio, invece, la aggiunge a quelle già attive.'],
        ['Pi', 'Scrivi ', h('code', null, '/skill:to-spec'), ' seguito dalla richiesta.'],
        ['OpenCode', 'Chiedilo in modo esplicito: ', h('code', null, 'Usa la skill to-spec'), ', poi la richiesta.'],
      ])),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Quando cambiare conversazione'), h('p', null, 'Intervista, specifica e ticket stanno bene nella stessa: il contesto serve a tutte e tre. Aprine una nuova per ogni ticket e per la revisione. Prima di cambiare, copia il risultato da portare con te.')),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Importa una skill tua'), h('p', null, 'Scegli il suo SKILL.md: puoi rileggerlo, modificarlo e poi installarlo in Pi o OpenCode dalla sezione Skill.'), btn('Importa SKILL.md', 'sm', () => ui.file.click())),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Fonti e differenze'),
        h('p', null, 'Il metodo è di Matt Pocock, AI Hero. Queste sono versioni brevi riscritte per Plancia, con istruzioni in inglese. Non richiedono la configurazione iniziale e non pubblicano ticket. In ogni fase trovi le differenze dalla versione originale.'),
        h('p', null, 'Il catalogo originale comprende anche strumenti che qui non ci sono, per esempio per i progetti lunghi e per smistare le segnalazioni.'),
        h('p', { class: 'lib-links' }, link(SOURCE + 'grill-with-docs', 'Pagina della prima fase'), link('https://github.com/mattpocock/skills', 'Catalogo originale'), link('https://opencode.ai/docs/skills/', 'Skill in OpenCode'), link('https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md', 'Skill in Pi'))),
    ];
  }

  function phaseView(g, on) {
    const gone = missing(g), to = g.step ? GUIDE.find((x) => x.step === g.step + 1) : stepOf(g.id === 'tdd' ? 'code-review' : g.used);
    const text = TARGET[sample].call(g.id, g.example), tip = sample === 'chat' ? g.chat : g.agent;
    return [
      h('div', { class: 'lib-head' },
        h('div', null, h('span', { class: 'lib-cat' }, g.step ? `Fase ${g.step} di 6` : `Di supporto alla fase ${stepOf(g.used).step}`), h('h3', { tabindex: '-1' }, g.title)),
        h('div', { class: 'row wrap' }, on && btn('Disattiva', '', () => { if (setPhase(g.id, false)) { draw(); ui.detail.querySelector('h3').focus(); } }),
          btn(on ? 'Vai alla chat' : 'Attiva in chat', 'primary', () => activate(g.id), { disabled: gone.length > 0, 'data-lib-activate': g.id }))),
      h('p', { class: 'lib-lead' }, g.lead),
      gone.length > 0 && h('div', { class: 'box lib-gone' }, h('p', null, `Nella Libreria manca: ${gone.join(', ')}.`), btn('Ripristina esempi', 'sm', restore)),
      facts([['Usala quando', g.when], ['Saltala quando', g.skip], ['Cosa ottieni', g.result], ['Include', g.with && `${g.with.join(' e ')}, attivate insieme a questa.`]]),
      h('section', { class: 'lib-sec' },
        h('div', { class: 'lib-ex-head' }, h('h4', null, 'Prova con un caso concreto'),
          h('div', { class: 'seg', role: 'group', 'aria-label': 'Dove vuoi usare l\'esempio' }, Object.entries(TARGET).map(([k, t]) => h('button', { type: 'button', class: k === sample ? 'on' : '', 'aria-pressed': String(k === sample), 'data-lib-sample': k, on: { click: () => { sample = k; drawGuide(); ui.detail.querySelector(`[data-lib-sample="${k}"]`).focus({ preventScroll: true }); } } }, t.name)))),
        h('pre', { class: 'lib-text lib-example', tabindex: '0', 'aria-label': 'Esempio da copiare' }, text),
        h('div', { class: 'row wrap lib-ex-actions' },
          btn('Copia l\'esempio', 'sm', guard(async () => { await navigator.clipboard.writeText(text); toast('Testo copiato'); })),
          sample === 'chat' && btn('Attiva e prova in chat', 'sm', () => activate(g.id, g.example), { disabled: gone.length > 0 })),
        h('p', null, h('b', null, 'Come capire se funziona. '), g.expect),
        tip && h('p', null, tip)),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Cosa fare dopo'), h('p', null, g.next),
        to && btn(`Apri la fase ${to.step}: ${to.title}`, 'sm', () => goStep(to.id))),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Installa questa skill'),
        installBox(g.id, g.with ? `Aggiunge anche ${g.with.join(' e ')}, che servono a questa fase.` : 'Aggiunge solo questa skill, per tutti i tuoi progetti.')),
      h('section', { class: 'lib-sec' }, h('h4', null, 'Differenze dall\'originale'), h('p', null, g.differs),
        h('p', { class: 'lib-links' }, link(SOURCE + g.id, `Leggi ${g.id} su AI Hero`), !gone.includes(g.id) && btn('Vedi le istruzioni', 'ghost sm', () => openSkill(g.id)))),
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
    if (typeof window.planciaGo !== 'function') return toast('La scheda Chat non è disponibile.', true);
    if (kind === 'skills') {
      if (!toggle(x.id, true)) return;
      draw();
      window.planciaGo('chat');
      toast(`«${x.name}» è preselezionata per la chat`);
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
    toast('Copia creata');
    focusEdit();
  }

  async function remove(x) {
    if (!confirm(`Eliminare «${x.name}»? ${x.id.startsWith('es-') ? 'È un esempio: potrai ripristinarlo nella versione originale.' : 'Non si può annullare.'}`)) return;
    const vis = data[kind].filter(matches), i = vis.findIndex((y) => y.id === x.id);
    await api('/api/library/delete', { kind, id: x.id });
    const next = vis[i + 1] || vis[i - 1];
    current[kind] = next ? next.id : null;
    await changed();
    toast('Voce eliminata');
    (ui.list.querySelector('[aria-current]') || ui.add).focus();
  }

  // -------------------------------------------------------------- modifica
  const KEYS = ['name', 'category', 'text', 'check'];
  const dirty = () => !!ed && KEYS.some((k) => ed.inputs[k].value !== ed.orig[k]);
  function leave() {
    if (dirty() && !confirm('Chiudere senza salvare le modifiche?')) return false;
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
    const counter = () => { count.textContent = `${int(I.text.value.length)} caratteri`; };
    const fld = (k, label, hint) => h('div', { class: 'field' }, h('label', { for: 'lib-f-' + k }, label, hint && h('small', null, ' ' + hint)), I[k]);
    const submit = h('button', { type: 'submit', class: 'btn primary' }, 'Salva');
    const save = guard(async () => {
      err.hidden = true; submit.disabled = true;
      for (const k of KEYS) { I[k].removeAttribute('aria-invalid'); I[k].removeAttribute('aria-describedby'); }
      try {
        const r = await api('/api/library/save', { kind: mine.kind, item: { id: mine.id || undefined, ...Object.fromEntries(KEYS.map((k) => [k, I[k].value])) } });
        const still = ed === mine;
        if (still) { ed = null; show(r.item); }
        await changed();
        toast(mine.id ? 'Modifiche salvate' : 'Voce salvata');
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
    imported && h('div', { class: 'box lib-import' }, h('b', null, `Letto da ${imported.file}`), h('p', null, 'Rileggi il testo prima di salvarlo: diventerà un\'istruzione per il modello. Finché non premi Salva non viene aggiunto nulla.'), imported.warnings.length > 0 && h('ul', null, imported.warnings.map((w) => h('li', null, w)))),
    h('div', { class: 'lib-two' }, fld('name', 'Nome'), fld('category', 'Categoria')),
    fld('text', K.text, K.textHint), count,
    fld('check', 'Come controllare l\'esito', 'Facoltativo. Resta a te, il modello non lo riceve.'),
    err,
    h('div', { class: 'row wrap lib-save' }, submit, btn('Annulla', '', () => { if (leave()) { draw(); focusEdit(); } }), h('small', null, 'Ctrl+S per salvare. Non inserire password, chiavi o dati personali.')));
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
      if (f.size > MAX_FILE) throw new Error('Il file è troppo grande per essere una skill di solo testo.');
      const bytes = await f.arrayBuffer();
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error('Il file non è un testo UTF-8 leggibile.'); }
    } finally { ui.file.value = ''; }     // così lo stesso file si può scegliere di nuovo
    const r = await api('/api/library/parse-skill', { text, fileName: f.name });
    if (!leave()) return;
    switchKind('skills');
    edit(r.item, { file: f.name, warnings: r.warnings });
  });

  const restore = guard(async () => {
    const r = await api('/api/library/restore', {});
    if (r.added) await changed();
    toast(r.added ? (r.added === 1 ? '1 esempio ripristinato' : `${r.added} esempi ripristinati`) : 'Gli esempi ci sono già tutti');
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
    ui.kinds.guide = h('button', { type: 'button', on: { click: () => switchKind('guide') } }, 'Percorso guidato');
    for (const k of Object.keys(KIND)) ui.kinds[k] = h('button', { type: 'button', on: { click: () => switchKind(k) } });
    ui.file = h('input', { type: 'file', accept: '.md,.markdown,.txt,text/markdown,text/plain', hidden: true, 'aria-label': 'File SKILL.md da importare', on: { change: importFile } });
    ui.add = btn('', 'primary', () => edit(null));
    ui.search = h('input', { type: 'search', placeholder: 'Cerca nel nome e nel testo', 'aria-label': 'Cerca nella libreria', spellcheck: 'false', on: { input: () => { query = ui.search.value.trim(); drawList(); } } });
    ui.cat = h('select', { 'aria-label': 'Categoria', on: { change: () => { category = ui.cat.value; drawList(); } } });
    ui.cats = h('datalist', { id: 'lib-cats' });
    ui.count = h('span', { class: 'hint', role: 'status' });
    ui.list = h('ul', {
      class: 'lib-list', 'aria-label': 'Voci della libreria', on: {
        keydown: arrows,
      },
    });
    ui.selText = h('span', null);
    ui.selInfo = h('div', { class: 'lib-sel', hidden: true }, ui.selText, btn('Azzera', 'ghost sm', () => { if (setSelected([])) draw(); }));
    ui.rail = h('nav', { class: 'card lib-side lib-rail', 'aria-label': 'Fasi del percorso', on: { keydown: arrows } });
    ui.side = h('div', { class: 'card lib-side' }, ui.selInfo, ui.list,
      h('div', { class: 'row between lib-foot' }, ui.count, btn('Ripristina esempi', 'ghost sm', restore, { title: 'Rimette gli esempi eliminati, senza toccare quelli modificati' })));
    ui.detail = h('div', { class: 'card lib-detail' });
    root = h('div', { class: 'lib' },
      h('div', { class: 'sec-head' },
        h('div', null, h('h2', null, 'Libreria'), h('p', { class: 'hint' }, 'I prompt sono richieste pronte da inviare. Le skill sono istruzioni di lavoro che accompagnano la conversazione. Gli esempi inclusi spiegano anche come controllare il risultato.')),
        h('div', { class: 'row wrap lib-top' }, btn('Importa SKILL.md', '', () => ui.file.click()), ui.add, ui.file)),
      h('div', { class: 'lib-bar' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Sezione della libreria' }, ui.kinds.guide, ui.kinds.prompts, ui.kinds.skills), ui.search, ui.cat, ui.cats),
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
