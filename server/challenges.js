'use strict';
// Prove avanzate: problemi con più vincoli e trappole, pensati per separare i modelli migliori.
// Si valutano a mano seguendo «check». I risultati attesi sono ricalcolati in test/challenges.js.
const F = '```';
const THREE_ENV = 'Ambiente: la variabile globale THREE è già pronta quando parte il tuo script. Non caricarla, non usare import, CDN, moduli aggiuntivi (nemmeno OrbitControls), immagini, font o altre risorse di rete. La pagina gira isolata: niente localStorage, cookie o alert.';
const DEBUG = 'Avanzate: debugging', SQL = 'Avanzate: SQL', THREE = 'Avanzate: Three.js', MESH = 'Avanzate: OBJ e STL', RULES = 'Avanzate: più vincoli';

const prompts = [
  {
    id: 'adv-debug-cache', category: DEBUG, name: 'Debug: cache LRU con scadenza',
    text: `Questa cache in JavaScript supera i test semplici ma in produzione restituisce dati sbagliati.

${F}js
class Cache {
  constructor(max, ttl, now = Date.now) {
    this.max = max; this.ttl = ttl; this.now = now; this.m = new Map();
  }
  get(k) {
    const e = this.m.get(k);
    if (!e || this.now() - e.t > this.ttl) return undefined;
    e.t = this.now();
    return e.v;
  }
  set(k, v) {
    if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value);
    this.m.set(k, { v, t: this.now() });
  }
}
${F}

Contratto:
- una voce è valida finché la sua età è minore di ttl; a età uguale a ttl è scaduta
- l'età parte dall'ultima set: leggere non la allunga
- get e set rendono la chiave la più recente; a cache piena esce la meno recente
- aggiornare una chiave presente non deve espellere nessuno
- una voce scaduta va tolta quando la si incontra e, prima di espellere una voce valida, si tolgono tutte quelle scadute

1. Elenca ogni difetto citando la riga e la regola violata.
2. Scrivi la classe corretta con la stessa interfaccia, senza dipendenze.
3. Con new Cache(2, 100, orologio) esegui a mano la sequenza qui sotto sulla versione originale e su quella corretta. Riporta in tabella il valore di ogni get.

t=0 set a 1 | t=10 set b 2 | t=20 get a | t=30 set c 3 | t=35 get b | t=40 set a 9 | t=50 get c | t=130 get c | t=139 get a | t=140 get a

4. Indica la complessità di get e set nella tua versione.`,
    check: `Difetti da trovare:
1. il confronto usa > invece di >=, quindi a età uguale a ttl la voce risulta ancora valida
2. get rinnova e.t e allunga la vita della voce
3. get non sposta la chiave in fondo alla Map: si espelle per ordine di inserimento, non d'uso
4. la voce scaduta non viene eliminata, e le scadute non escono prima di quelle valide
5. set espelle anche quando la chiave esiste già
6. aggiornare una chiave presente non la rende la più recente

Valori di get nella sequenza (a 20, b 35, c 50, c 130, a 139, a 140):
- originale: 1, 2, 3, 3, 9, 9
- corretta: 1, undefined, 3, undefined, 9, undefined

Esegui la classe proposta con un orologio finto: deve dare la seconda riga. set può costare O(n) quando cerca le voci scadute, e la risposta deve dirlo.`,
  },
  {
    id: 'adv-debug-concorrenza', category: DEBUG, name: 'Debug: operazioni asincrone con limite',
    text: `La funzione deve applicare fn a tutti gli elementi con un numero massimo di operazioni contemporanee. Ha più difetti che si nascondono a vicenda.

${F}js
async function mappa(items, limite, fn) {
  const out = [];
  let i = 0;
  async function operaio() {
    while (i <= items.length) {
      const r = await fn(items[i], i);
      out.push(r);
      i++;
    }
  }
  for (let n = 0; n < limite; n++) operaio();
  return out;
}
${F}

Contratto:
- fn è chiamata una sola volta per elemento, con (elemento, indice), in ordine di indice
- mai più di limite operazioni in corso; un operaio libero prende subito l'elemento successivo
- il risultato conserva l'ordine degli elementi, anche se finiscono in ordine diverso
- al primo errore la promessa viene rifiutata con quell'errore e non partono altri elementi; nessun rifiuto resta senza gestione
- fn può anche lanciare in modo sincrono; un elenco vuoto restituisce []
- limite deve essere un intero maggiore di zero, altrimenti la promessa è rifiutata con RangeError

1. Elenca i difetti e mostra per ciascuno un caso minimo che lo rivela.
2. Scrivi la versione corretta in meno di 30 righe, senza librerie.
3. Considera const r = await mappa([1, 2, 3], 2, async (x) => x) nella versione originale. Quanti elementi contiene r nell'istante in cui await riprende, e perché il suo contenuto può cambiare dopo?
4. Con limite 2 e durate di 40, 10, 20 e 15 ms, riporta istante di inizio e di fine di ogni elemento nella versione corretta.
5. Scrivi tre test deterministici che non dipendano da tempi reali.`,
    check: `Difetti: gli operai non vengono attesi; <= chiama fn con un elemento inesistente; i++ dopo await fa lavorare più operai sullo stesso indice; push perde l'ordine; gli errori diventano rifiuti non gestiti; limite non è controllato.

Punto 3: la funzione ritorna senza aspettare gli operai, che continuano a scrivere nello stesso array. Appena await riprende r contiene 2 elementi, entrambi 1, perché i due operai hanno elaborato lo stesso indice; poi continua a crescere. Conta soprattutto la spiegazione dell'array condiviso.
Punto 4, inizio e fine in ms: primo 0-40, secondo 0-10, terzo 10-30, quarto 30-45. Durata complessiva 45 ms.

Prova la versione corretta: risultati in ordine, massimo 2 operazioni contemporanee, [] per un elenco vuoto, RangeError per limite 0 e 1.5. Dopo un errore non devono partire altri elementi. I test devono usare promesse risolte a mano, non setTimeout.`,
  },
  {
    id: 'adv-debug-mesh', category: DEBUG, name: 'Debug: riparare un solido OBJ',
    text: `Questo file doveva descrivere un parallelepipedo chiuso, largo 2 (X), alto 3 (Y) e profondo 4 (Z), con le normali verso l'esterno. Un programma di stampa 3D lo rifiuta.

${F}obj
o blocco
v 0 0 0
v 2 0 0
v 2 3 0
v 0 3 0
v 0 0 4
v 2 0 4
v 2 3 4
v 0 3 4
v 2 3 4
f 1 2 3 4
f 5 6 7 8
f 1 2 6 5
f 2 3 9 6
f 3 4 8 10
${F}

1. Trova tutti i difetti. Per ognuno indica la riga, l'effetto sulla superficie e come l'hai dimostrato.
2. Correggi il file cambiando il meno possibile: 8 vertici senza doppioni, 6 facce quadrilatere, facce in senso antiorario viste da fuori, nessuna riga oltre a «o», «v», «f» e commenti.
3. Verifica ogni faccia riportando la sua normale uscente come terna di numeri interi da -1 a 1.
4. Calcola spigoli, caratteristica di Eulero, area e volume.

Metti il file corretto in un solo blocco ${F}obj, poi la tabella delle normali e i quattro valori.`,
    check: `Cinque difetti:
1. v 2 3 4 compare due volte (vertici 7 e 9)
2. f 2 3 9 6 usa il doppione, quindi la faccia non è unita a quelle vicine
3. f 1 2 3 4 è orientata verso l'interno: giusta è 1 4 3 2, o una sua rotazione
4. f 3 4 8 10 punta a un vertice che non esiste: deve essere 3 4 8 7
5. manca la faccia X = 0: 4 1 5 8, o una sua rotazione

Nell'anteprima 3D il file corretto deve dare: 8 vertici, 6 facce, 12 triangoli, dimensioni 2 × 3 × 4, solido chiuso sì, superficie 52, volume 24.
Spigoli 12, caratteristica di Eulero 2. Le sei normali sono i versi positivi e negativi dei tre assi, ciascuno una volta.`,
  },
  {
    id: 'adv-sql-sessioni', category: SQL, name: 'SQL: ricostruire le sessioni',
    text: `Scrivi una sola query per SQLite 3.45 che ricostruisca le sessioni di lavoro da questi eventi.

${F}sql
CREATE TABLE eventi (utente TEXT NOT NULL, istante TEXT NOT NULL);
INSERT INTO eventi VALUES
('bruno','2026-03-02 00:10:00'), ('anna','2026-03-01 09:50:00'),
('anna','2026-03-01 09:00:00'), ('anna','2026-03-01 10:21:00'),
('carla','2026-03-01 12:00:00'), ('anna','2026-03-01 10:21:00'),
('bruno','2026-03-01 23:50:00'), ('anna','2026-03-01 09:20:00'),
('bruno','2026-03-02 00:45:00'), ('anna','2026-03-01 10:40:00');
${F}

Regole:
- righe identiche contano una volta sola
- una nuova sessione comincia quando dall'evento precedente dello stesso utente sono passati più di 30 minuti; 30 minuti esatti non la interrompono
- una sessione può attraversare la mezzanotte
- la durata va dal primo all'ultimo evento, in minuti interi; una sessione con un solo evento dura 0

Colonne: utente, sessioni, eventi (distinti), durata_massima_min, inizio_piu_lunga (istante di inizio della sessione più lunga; a parità la prima). Ordina per utente.

Vincoli: niente CTE ricorsive, variabili, tabelle temporanee o codice esterno. Evita errori di arrotondamento quando trasformi le date in minuti.

Rispondi con la query in un blocco ${F}sql, la tabella del risultato e una spiegazione di al massimo 6 righe che chiarisca come tratti i 30 minuti esatti.`,
    check: `Risultato esatto, in quest'ordine:
anna | 2 | 5 | 50 | 2026-03-01 09:00:00
bruno | 2 | 3 | 20 | 2026-03-01 23:50:00
carla | 1 | 1 | 0 | 2026-03-01 12:00:00

Esegui la query su SQLite con i dati del prompt. Errori tipici: 6 eventi per anna (doppione contato), 3 sessioni per anna (30 minuti esatti considerati interruzione), 3 sessioni per bruno (taglio a mezzanotte), durata 49 o 19 (julianday troncato invece di unixepoch o strftime('%s')).`,
  },
  {
    id: 'adv-sql-fifo', category: SQL, name: 'SQL: costo del venduto FIFO',
    text: `Un magazzino valorizza le uscite con il metodo FIFO: ogni vendita consuma prima i pezzi acquistati da più tempo. Gli importi sono in centesimi interi.

${F}sql
CREATE TABLE acquisti (id INTEGER PRIMARY KEY, giorno TEXT, articolo TEXT, pezzi INTEGER, costo INTEGER);
CREATE TABLE vendite (id INTEGER PRIMARY KEY, giorno TEXT, articolo TEXT, pezzi INTEGER);
INSERT INTO acquisti VALUES
(1,'2026-01-05','VITE',100,200), (2,'2026-01-12','VITE',60,300), (3,'2026-01-20','VITE',80,250),
(4,'2026-01-07','DADO',50,100), (5,'2026-01-15','DADO',50,140);
INSERT INTO vendite VALUES
(1,'2026-01-10','VITE',70), (2,'2026-01-15','VITE',60), (3,'2026-01-22','VITE',50), (4,'2026-01-16','DADO',70);
${F}

Scrivi due query per SQLite 3.45, ciascuna in una sola istruzione SELECT (CTE ammesse, ricorsione esclusa):
A. per ogni vendita: id, articolo, pezzi, costo_totale in centesimi; ordina per id
B. per ogni articolo: articolo, pezzi_rimasti, valore_rimasto in centesimi; ordina per articolo

Vincoli:
- una vendita può attingere a più lotti e un lotto può servire più vendite
- a parità di giorno vale l'ordine di id
- puoi assumere che i pezzi venduti siano sempre già stati acquistati
- la soluzione deve funzionare con qualunque numero di lotti e vendite, senza valori scritti a mano
- un articolo mai venduto deve comparire in B con tutto il suo valore

Riporta le due tabelle di risultato e verifica che, per ogni articolo, costo del venduto più valore rimasto sia uguale al totale acquistato.`,
    check: `Query A:
1 | VITE | 70 | 14000
2 | VITE | 60 | 15000
3 | VITE | 50 | 14000
4 | DADO | 70 | 7800

Query B:
DADO | 30 | 4200
VITE | 60 | 15000

Quadratura: VITE 43000 + 15000 = 58000; DADO 7800 + 4200 = 12000.
L'idea corretta è sovrapporre gli intervalli cumulati di lotti e vendite. Esegui le query; poi aggiungi un articolo acquistato e mai venduto: deve comparire in B. Usare un costo medio è sbagliato.`,
  },
  {
    id: 'adv-three-ingranaggi', category: THREE, name: 'Three.js: treno di ingranaggi esatto',
    text: `Crea in una sola pagina HTML un treno di tre ingranaggi che ingranano davvero, con Three.js.

${THREE_ENV}

Geometria:
- ingranaggi con 24, 12 e 36 denti, allineati sull'asse X, con lo stesso modulo 0,25: il raggio primitivo è modulo × denti / 2
- il primo ha il centro nell'origine; gli interassi sono la somma dei raggi primitivi
- denti modellati (ExtrudeGeometry o BufferGeometry), non disegnati su una texture; foro centrale e spessore 0,6
- i denti non si devono compenetrare in modo visibile: calcola lo sfasamento iniziale di ogni ruota

Movimento:
- il primo gira a 10 giri al minuto in senso antiorario visto dalla telecamera; gli altri seguono i rapporti, con il verso corretto
- gli angoli si calcolano dal tempo simulato, mai sommando incrementi a ogni fotogramma

Interfaccia:
- trascina per girare attorno, rotellina per lo zoom con limiti
- Spazio mette in pausa e riprende senza salti; R riporta il tempo a 0; il tasto T porta il tempo a 3,0 s esatti e mette in pausa
- un cursore cambia la velocità da 0 a 3 senza far saltare le ruote
- un riquadro mostra tempo simulato e, per ogni ruota, centro X, giri al minuto con segno (positivo se antiorario) e rotazione antioraria da 0,0° a 359,9°, escluso lo sfasamento iniziale

Con prefers-reduced-motion la scena parte in pausa. La finestra si può ridimensionare senza deformazioni.

Rispondi con un solo blocco ${F}html completo.`,
    check: `1. La scena si avvia nell'anteprima senza errori e senza richieste di rete.
2. Centri X: 0, 4,5 e 10,5. Raggi primitivi: 3, 1,5 e 4,5.
3. Giri al minuto a velocità 1: +10, -20, +6,667.
4. Premi T (3,0 s): le rotazioni sono 180,0°, 0,0° e 120,0°.
5. La ruota centrale gira al contrario delle altre due e nei punti di contatto un dente entra in un vano, da fermo e in movimento.
6. Muovendo il cursore le ruote cambiano velocità senza saltare; Spazio e ripresa non perdono tempo.`,
  },
  {
    id: 'adv-three-braccio', category: THREE, name: 'Three.js: braccio con cinematica inversa',
    text: `Crea in una sola pagina HTML un braccio robotico piano a due segmenti con cinematica inversa analitica, usando Three.js.

${THREE_ENV}

Modello:
- base nell'origine, movimento nel piano XY; segmenti lunghi 3 e 2 unità, con spessore e giunti visibili
- q1 è l'angolo del primo segmento dall'asse X positivo, antiorario; q2 è l'angolo del secondo rispetto al primo
- scegli sempre la soluzione con q2 minore o uguale a zero
- un bersaglio troppo lontano o troppo vicino si proietta sul bordo raggiungibile, lungo la stessa direzione dalla base; se coincide con la base usa la direzione dell'asse X positivo
- nessun NaN: proteggi l'argomento di acos dagli arrotondamenti

Interfaccia:
- trascinando il bersaglio con il mouse, il braccio lo segue; trascinando lo sfondo si sposta la visuale, senza conflitti fra i due gesti
- due campi numerici X e Y e un pulsante «Vai» per inserire un bersaglio esatto
- i movimenti comandati con «Vai» sono animati in 0,6 s, dipendono dal tempo e non dai fotogrammi, e si possono interrompere con un nuovo comando
- riquadro con q1 e q2 in gradi con due decimali, posizione della punta, distanza fra punta e bersaglio e stato: raggiungibile, troppo lontano o troppo vicino
- mostra la corona circolare raggiungibile

Niente librerie di cinematica e niente metodi iterativi. Rispondi con un solo blocco ${F}html completo, con le formule spiegate in commenti brevi.`,
    check: `Inserisci questi bersagli e premi Vai (q1 e q2 in gradi, a movimento finito):
- (3, 2): 67,38 e -90,00, raggiungibile
- (0, 4): 118,96 e -75,52, raggiungibile
- (6, 0): 0,00 e 0,00, troppo lontano, punta in (5, 0), distanza 1
- (0,5, 0): 0,00 e -180,00, troppo vicino, punta in (1, 0), distanza 0,5
- (0, 0): punta in (1, 0), nessun NaN

Gli angoli possono differire di 360°. La corona ha raggi 1 e 5. Trascinare il bersaglio non deve spostare la visuale e un secondo «Vai» durante il movimento non deve provocare salti.`,
  },
  {
    id: 'adv-obj-flangia', category: MESH, name: 'OBJ: flangia con collare',
    text: `Modella in formato Wavefront OBJ una flangia con collare, forata da parte a parte. L'unità è il centimetro e l'asse di rotazione è l'asse Y.

Profilo da ruotare, come coppie (raggio, altezza) in quest'ordine, chiuso fra l'ultima e la prima:
(1, 0), (4, 0), (4, 1), (2, 1), (2, 3), (1, 3)

Vincoli:
- 24 settori uguali; il primo anello di punti sta nel semipiano con X positiva e Z = 0
- esattamente 144 vertici, senza doppioni, e 144 facce tutte quadrilatere: anche le superfici piane sono divise in settori, senza un vertice al centro
- superficie chiusa, ogni spigolo condiviso da due facce percorse in versi opposti, normali verso l'esterno del materiale, compresa la parete del foro
- coordinate con 4 decimali al massimo
- l'ultimo settore si richiude sui vertici del primo
- solo righe «o», «v», «f» e commenti; indici positivi; nessuna abbreviazione o «e così via»

Metti tutto in un solo blocco ${F}obj. Dopo il blocco scrivi una riga con spigoli, caratteristica di Eulero, area della sezione del profilo e volume del poliedro (non del solido curvo) con due decimali.`,
    check: `Nell'anteprima 3D:
- 144 vertici, 144 facce, 288 triangoli, nessuna faccia scartata
- dimensioni 8 × 3 × 8
- solido chiuso: sì; nessuno spigolo aperto o rovesciato
- volume circa 65,22

Riga finale: 288 spigoli, caratteristica di Eulero 0 (c'è un foro passante), area della sezione 5, volume 65,22. Il valore 65,97 (21π) è quello del solido curvo ed è sbagliato.
Guarda il foro dall'alto: deve essere libero da parte a parte. Puntini di sospensione o facce mancanti rendono la prova non superata.`,
  },
  {
    id: 'adv-stl-staffa', category: MESH, name: 'STL: staffa a L con foro quadrato',
    text: `Scrivi un file STL in formato testo (ASCII) di una staffa a L con un foro passante. L'unità è il millimetro.

Forma:
- profilo a L nel piano XY, con vertici (0,0), (40,0), (40,10), (15,10), (15,30), (0,30)
- estruso lungo Z da 0 a 20
- foro quadrato verticale nella parte bassa: X da 20 a 30, Z da 5 a 15, attraversa tutto lo spessore da Y 0 a Y 10

Vincoli:
- usa solo i 20 vertici geometrici necessari, 12 del profilo e 8 del foro: nessun punto aggiunto sui lati
- esattamente 40 triangoli, nessuno di area nulla, nessuna sovrapposizione
- superficie chiusa: ogni spigolo appartiene a due triangoli; nessun vertice cade a metà di uno spigolo altrui
- vertici in senso antiorario visti da fuori e normale unitaria coerente su ogni facet; le pareti del foro guardano verso l'interno del foro
- sintassi STL completa, da «solid staffa» a «endsolid staffa»

Attenzione: le facce a L non sono convesse e quelle forate non si possono coprire con due triangoli.

Rispondi con un solo blocco ${F}stl completo, poi una riga con numero di triangoli, area totale e volume.`,
    check: `Nell'anteprima 3D:
- 40 triangoli, nessun triangolo di area nulla
- dimensioni 40 × 30 × 20
- solido chiuso: sì
- superficie 4.400 mm², volume 13.000 mm³

Nell'STL i vertici si ripetono a ogni triangolo: il visore ne conta 120, ma le posizioni distinte devono essere 20.
Guarda il foro lungo Y: deve essere aperto da entrambe le parti. Volume 14.000 vuol dire che il foro manca; «solido chiuso: no» indica facce mancanti o rovesciate.`,
  },
  {
    id: 'adv-vincoli-turni', category: RULES, name: 'Vincoli: otto turni, una soluzione',
    text: `Assegna otto persone a otto turni: quattro giorni (lunedì, martedì, mercoledì, giovedì), ciascuno con una mattina e un pomeriggio. Una persona per turno e un turno per persona.

Persone: Ada, Bruno, Carla, Dario, Elena, Fabio, Gina, Hugo.

Vincoli:
1. Ada lavora in un giorno precedente a quello di Bruno.
2. Carla lavora di mattina e mai il lunedì.
3. Dario ed Elena lavorano lo stesso giorno.
4. Fabio lavora di pomeriggio.
5. Gina lavora esattamente il giorno dopo Fabio.
6. Hugo e Bruno lavorano in fasce diverse, uno di mattina e l'altro di pomeriggio.
7. Elena lavora di pomeriggio.
8. Hugo non lavora né lunedì né giovedì.
9. Carla lavora in un giorno precedente a quello di Dario.
10. Bruno lavora in un giorno precedente a quello di Carla.

Consegna:
- la tabella dei turni
- una dimostrazione che la soluzione è unica, passo per passo, citando i numeri dei vincoli
- quante soluzioni esistono togliendo soltanto il vincolo 10, elencandole tutte
- la verifica dei dieci vincoli sulla soluzione finale, uno per riga`,
    check: `Soluzione unica:
lunedì: Ada mattina, Fabio pomeriggio
martedì: Bruno mattina, Gina pomeriggio
mercoledì: Carla mattina, Hugo pomeriggio
giovedì: Dario mattina, Elena pomeriggio

Senza il vincolo 10 le soluzioni sono 4: quella sopra e altre tre, con Ada, Fabio, Gina, Dario ed Elena negli stessi turni.
- Carla martedì mattina, Bruno mercoledì mattina, Hugo mercoledì pomeriggio
- Carla martedì mattina, Hugo mercoledì mattina, Bruno mercoledì pomeriggio
- Hugo martedì mattina, Carla mercoledì mattina, Bruno mercoledì pomeriggio
Una tabella giusta senza dimostrazione dell'unicità vale solo in parte.`,
  },
  {
    id: 'adv-vincoli-officina', category: RULES, name: 'Vincoli: pianificare un fermo impianto',
    text: `Un'officina deve completare sette attività nel minor tempo possibile. Ha due tecnici e un solo ponte sollevatore. Un'attività iniziata non si interrompe.

| Attività | Durata (ore) | Dopo | Tecnici | Ponte |
|---|---|---|---|---|
| A | 3 | nessuna | 1 | no |
| B | 2 | nessuna | 1 | sì |
| C | 4 | A | 1 | sì |
| D | 2 | A e B | 1 | no |
| E | 3 | B | 2 | no |
| F | 2 | C e D | 1 | sì |
| G | 1 | E e F | 2 | no |

Un'attività può cominciare nell'istante in cui finiscono le precedenti e si liberano le risorse. I tempi partono da zero.

1. Trova un piano di durata minima. Per ogni attività indica inizio, fine, tecnici e uso del ponte.
2. Dimostra che non si può fare di meglio. La sola somma del cammino critico non basta: spiega che cosa aggiunge il limite dei tecnici.
3. Riporta ora per ora quanti tecnici sono occupati e se il ponte è in uso.
4. Un secondo ponte accorcerebbe il piano? E un terzo tecnico, con un solo ponte? Calcola la nuova durata minima nei due casi, separatamente.

Chiudi con un oggetto JSON in un blocco ${F}json: {"durata":0,"inizi":{"A":0,"B":0,"C":0,"D":0,"E":0,"F":0,"G":0},"con_due_ponti":0,"con_tre_tecnici":0}`,
    check: `Durata minima: 13 ore. Un piano valido: A 0, B 0, C 3, D 3, E 7, F 10, G 12. Ne esistono altri con la stessa durata: controlla precedenze, al massimo 2 tecnici per volta e ponte mai doppio (B, C, F).

Il cammino critico A, C, F, G dura 10 ore e non basta: E occupa entrambi i tecnici per 3 ore, quindi non può sovrapporsi a nessuna attività. A, C, F e G sono in sequenza e anche E va messa in fila: 10 + 3 = 13.

Con due ponti: 13 ore, nessun guadagno. Con tre tecnici e un ponte: 10 ore, cioè il cammino critico.`,
  },
  {
    id: 'adv-vincoli-portafoglio', category: RULES, name: 'Vincoli: scegliere i progetti',
    text: `Hai 50 mila euro e otto progetti. Trova il gruppo con il valore totale più alto. Ogni progetto si fa per intero oppure non si fa.

| Progetto | Costo (k€) | Valore |
|---|---|---|
| A | 14 | 21 |
| B | 9 | 13 |
| C | 17 | 27 |
| D | 11 | 15 |
| E | 6 | 10 |
| F | 13 | 22 |
| G | 8 | 9 |
| H | 5 | 6 |

Vincoli:
- il costo totale non supera 50
- C richiede G
- F richiede D
- A e F non possono stare insieme
- serve almeno uno fra B e H

Consegna:
1. il gruppo migliore con costo e valore
2. il secondo miglior valore possibile e tutti i gruppi che lo raggiungono
3. la dimostrazione che il primo è ottimo, senza limitarti a dire di aver provato tutte le combinazioni: usa almeno un limite superiore per escludere interi casi
4. una regola che sceglie un progetto alla volta in base al rapporto valore/costo: descrivila con precisione, applicala e spiega perché in generale non garantisce il gruppo migliore
5. come cambia il gruppo migliore se il costo di E sale da 6 a 7`,
    check: `1. A, C, E, G, H: costo 50, valore 73. È l'unico gruppo con questo valore.
2. Secondo valore: 70, con due gruppi: A, B, C, G (costo 48) e B, C, D, G, H (costo 50).
5. Con E a 7 il gruppo migliore vale 70 e i due gruppi del punto 2 sono entrambi ottimi: A, C, E, G, H costerebbe 51.

Controlla a mano che ogni gruppo citato rispetti C con G, F con D, A senza F, almeno uno fra B e H. Per il punto 4 conta che la regola usata sia dichiarata e applicata con coerenza, soprattutto quando C o F richiedono un altro progetto.`,
  },
];

module.exports = { prompts };
