# Plancia

Desktop Windows per avviare un motore di inferenza locale, collegare gli agenti, confrontare modelli e costruire una Wiki bilingue.

## Avvio

Con Windows 11 e Node.js 24 esegui `npm ci` nella cartella del progetto, poi `npm start` oppure `Plancia.cmd`. Se la shell è ospitata da Electron, prima azzera `ELECTRON_RUN_AS_NODE`. Con `npm run server` l'interfaccia è disponibile su `http://127.0.0.1:8894/`. Il proxy OpenAI è su `http://127.0.0.1:8895/v1`.

Al primo avvio Plancia popola `data/` con esempi basati su `C:\AI`. I motori, i pesi e le librerie CUDA vanno installati separatamente. Personalizza i percorsi in `data/presets.json`. Le impostazioni e i contenuti privati restano nella directory dati o nel profilo locale dell'applicazione. `PLANCIA_DATA` e `PLANCIA_HOME` permettono di usare cartelle alternative. Evita di condividere tali cartelle.

## Programmi e cambio di modello

1. In **Impostazioni** rileva Pi, OpenCode, T3 Code, Orca e DeepSeek Harness. Installazione e aggiornamento richiedono npm per Pi, WinGet per gli altri tre pacchetti. DeepSeek Harness richiede un profilo desktop esistente.
2. Scegli i client, il preset e **Applica**. T3 Code e Orca utilizzano la configurazione dell’agente Pi o OpenCode selezionato al loro interno. Il profilo originale è copiato accanto al file prima della prima modifica del giorno.
3. Attiva il cambio automatico se vuoi che il proxy accenda il modello richiesto. Con un server esterno, Plancia evita di spegnerlo. Le richieste attendono la fine del gruppo precedente. Quando più preset usano lo stesso ID, seleziona la configurazione desiderata in Modelli prima di iniziare. Per l'uso da un'altra macchina via Tailscale, definisci `PLANCIA_SWAP_KEY` nell'ambiente del server e usa il valore come chiave Bearer. Il token è richiesto per cambiare motore da remoto. L'endpoint di generazione sul modello corrente resta disponibile alla rete autorizzata. Evita di esporlo su Internet.
4. La cronologia è quella inviata dal client. Il riepilogo facoltativo aggiunge estratti testuali della stessa conversazione. Per passare a un agente senza cronologia usa un valore casuale privato di almeno 24 caratteri alfanumerici per `X-Plancia-Session` condiviso solo fra le richieste della stessa sessione. Gli estratti restano in memoria per un massimo di sei ore. Con questa intestazione il proxy conserva anche un estratto delle risposte di chat completate in JSON o SSE. Esclude i campi di ragionamento e le chiamate agli strumenti.

## Motori e documenti

In **Impostazioni** consulta i formati e le ricette disponibili per motore. Qwengine carica il checkpoint Qwen4 35B-A3B con DFlash2. Per Muse Glimmer 1.5 usa [Basalt 0.10.0](GLIMMER.md). Il server Flash dedicato si compila con `native/build-flash.ps1` dopo avere compilato il target `infernix_mistral5_run` in Lightning Infer. Configura i parametri Source, BuildDir, Work e Out dello script. I percorsi di esempio presuppongono due GPU NVIDIA e un file di frequenza degli esperti. La capacità effettiva dipende dalla memoria disponibile. Con una cartella di lavoro Lightning Infer in `C:\AI\infernix` (o `PLANCIA_INFERNIX_ROOT`), gli avvii dei motori locali usano la prenotazione `gpu.lock` e i controlli della workstation a due GPU. Il preset Mistral 5 Flash richiede sempre questa cartella.

In **LLM Wiki → Documenti** carica testo UTF-8, Markdown o PDF con testo (fino a 25 MiB). La lettura dei PDF richiede Python 3.11 con `py -3.11 -m pip install pypdf`. La coda usa il modello locale attivo. Verifica gli estratti e le fonti prima di riutilizzare i contenuti. La cartella Markdown condivisibile rimane privata. I 27 glossari di base includono traduzioni inglesi automatiche prodotte con Argos Translate e controlli terminologici parziali. Verifica la terminologia specialistica prima di pubblicarla.

## Area di lavoro

In Panoramica trovi i comandi del motore, i contatori di sessione e i grafici delle risorse. Fai clic sull’indirizzo API per copiarlo. La freccia accanto apre la guida di connessione e le impostazioni Tailscale. Le velocità riassumono le risposte completate con misure nella finestra delle ultime 60 richieste. Il pulsante LLM Wiki apre la rete delle conoscenze.

La pagina Agenti distingue le misure dichiarate dal motore dalle stime ricavate dal flusso.

### LLM Wiki e glossari

La mappa 3D si costruisce dai glossari e dalla libreria di skill. Ogni nodo apre una scheda. Le discipline hanno un anello, le skill un rombo e i termini un punto. Forma, tavolozza e visibilità dei nomi si scelgono separatamente. Plancia conserva le preferenze nel profilo locale. Usa **Aa** per nascondere le etichette e passa sopra un nodo per leggerne il nome.

La vista iniziale usa **Iride** con la tavolozza **Laguna**. Iride dispone le discipline sul bordo e le skill su un’orbita interna. **Isole** avvicina le discipline considerando anche i rimandi tra le relative voci. **Elica**, **Strati** e **Raggiera** distribuiscono le voci su due spirali, tre piani o sei assi. Le distanze e le posizioni sono scelte grafiche. I collegamenti restano gli stessi nelle cinque viste.

I riferimenti di progetto comprendono i fasci di collegamenti di [D3](https://observablehq.com/%40d3/hierarchical-edge-bundling%40423), le aree tematiche di [Open Knowledge Maps](https://openknowledgemaps.org/about) e gli assi degli [Hive Plot](https://mk.bcgsc.ca/embo/).

Nella vista generale compaiono le discipline, le skill e fino a 48 termini per disciplina, scelti per numero di rimandi. Alcuni collegamenti secondari restano nascosti per leggibilità. Apri una disciplina per vedere tutte le voci o usa la ricerca per nome sull’intero indice. La vista di una voce mostra la pagina corrente dei rimandi diretti e fino a sette rimandi ulteriori per vicino. Il contatore riguarda la scena corrente.

Le linee rappresentano appartenenza, citazioni ricavate dai testi o dipendenze dichiarate fra skill. Le corrispondenze lessicali possono includere omonimi. Gli impulsi illustrano i collegamenti. Dal dettaglio puoi precaricare una skill o inviare una voce alla chat.

Trascina per ruotare, usa Maiusc e trascina per spostare la mappa, usa la rotella per lo zoom. Con la mappa selezionata usa le frecce, Spazio per la pausa e Home per centrare. Se il sistema richiede animazioni ridotte, premi **Anima**. Plancia ricorda la scelta e sospende il movimento durante i benchmark, fuori dalla vista e in secondo piano.

I 27 glossari contengono 27.058 voci con definizione ed esempio. I contenuti generati hanno superato controlli automatici di formato e duplicazione. Le singole definizioni, in particolare riferimenti normativi, versioni e date, richiedono verifica su fonti primarie prima dell’uso professionale.

In Glossari puoi cercare anche nelle definizioni e negli esempi. I termini esatti precedono le corrispondenze parziali. Digita un numero di pagina per saltare direttamente al gruppo di voci che ti interessa. «LLM Wiki ↗» su una scheda apre il termine della disciplina esatta. La freccia indietro nella Wiki ripristina la ricerca e la pagina precedente. Scegli una disciplina per restringere i risultati, seleziona le voci utili e premi «Crea skill» o «Esporta .md». Le voci locali sono in `server/glossaries/`. Per ampliare una disciplina, `extra/<id>.json` accetta un array di oggetti con i campi `term`, `definition` ed `example`. Il caricamento segna i duplicati e conserva la prima voce. `npm run test:glossaries` verifica il traguardo di 1.000 voci per ciascuna delle 27 discipline e segnala le carenze.

### Chat e libreria

In Libreria puoi salvare prompt, istruzioni e criteri di verifica separati, importare un file SKILL.md e preselezionare le skill per chat e benchmark. Le istruzioni sono testo. Il percorso in italiano con istruzioni in inglese ispirato ad [AI Hero](https://www.aihero.dev/skills-grill-with-docs) comprende `/grill-with-docs`, `/grilling`, `/domain-modeling`, `/to-spec`, `/to-tickets`, `/implement`, `/tdd`, `/code-review` e `/retro`. Il primo include automaticamente le due skill di intervista e modellazione, una sola volta. Le decisioni approvate si possono esportare in Markdown. Chat e decisioni restano nel profilo locale dell’interfaccia.

### Confrontare i modelli

Benchmark ha quattro sezioni. In **Configura** puoi assegnare un nome a una suite e salvare la selezione di modelli, prompt, skill e parametri nel profilo locale. **Carica** ripristina la selezione senza avviare alcun modello. La suite usa le versioni correnti di prompt e skill e segnala eventuali elementi mancanti. **Grafici** mostra i risultati aggregati. **Storico** elenca le risposte e gli errori.

**Confronto A/B** abbina due preset per esecuzione, prompt e testo, ripetizione, skill e parametri. Scarta coppie ambigue, incomplete o fallite. Per le velocità richiede anche la stessa fonte conosciuta, motore o proxy. Mostra la variazione della mediana di B rispetto ad A, in punti per l’accuratezza. Una latenza o durata inferiore vale una vittoria. Fai clic su una riga per affiancare le due risposte.

1. Apri Benchmark. Scegli il modello attivo oppure più configurazioni. Plancia esegue prima il preset già acceso se è selezionato. Finite le prove di un preset, attende il termine delle richieste, arresta il processo che gestisce e avvia il successivo. Lascia acceso l’ultimo modello. Un processo esterno resta sotto il controllo di chi lo ha avviato.
2. Scegli i prompt o premi «Suite industriale» per sostituire la selezione con gli esercizi numerici. Le 24 prove numeriche includono elettronica, automotive, assemblaggio, robotica e logistica. Il modello riceve solo il testo del problema e le eventuali istruzioni. Il punteggio è la percentuale dei campi corretti con tolleranza assoluta 0,0005. Un JSON errato o con chiavi diverse vale zero. La modifica del testo originale disattiva la verifica automatica. Per confronti equi usa gli stessi esercizi, parametri e ripetizioni e controlla anche gli errori.
3. Per il confronto sono disponibili fino a 300 prove per esecuzione. Il tempo di caricamento viene indicato per ciascun risultato dello stesso avvio e va contato una sola volta. I grafici usano prove riuscite con misure valide. WebGL offre matrice del decode, traiettorie, dispersione, accuratezza, prefill, tempo al primo token e ripetizioni. La vista Ripetizioni calcola per ogni prompt il rapporto tra il decode di ciascuna ripetizione e quello della prima prova della stessa esecuzione, con lo stesso preset e la stessa fonte. Mostra la mediana dei rapporti. Il 100% indica velocità invariata. Il campione può cambiare se mancano misure valide. Trascina per ruotare, usa le frecce o + e − e passa sui punti per i valori. Le viste mostrano fino a otto serie e la matrice fino a dodici prompt. Filtri e tabelle consentono di consultare gli altri. La scena viene rilasciata quando esci dalla scheda o durante un benchmark.
4. Esporta CSV o JSON per archiviare i risultati. In locale `data/benchmark.json` conserva prompt e risposte entro 500 risultati e 16 MiB complessivi, con un limite di 400.000 caratteri per testo. Lo storico delle misure in `data/metrics.json` conserva fino a 2.000 richieste. La libreria è in `data/library.json`.

Dallo storico e dal confronto delle risposte, il visore apre OBJ, STL e geometrie JSON. HTML e JavaScript partono solo su richiesta, in un riquadro isolato con Three.js locale. Controlla il sorgente prima dell’avvio. Uno script impegnativo può bloccare la finestra. I prompt di uso del computer sono simulazioni.

### Verifiche

`npm run test:integrations` verifica router, profili, Wiki e motori. `npm run test:dashboard` verifica dati e API con motori simulati. `npm run test:desktop` apre una finestra Electron nascosta con dati di prova e controlla layout, grafici, navigazione e visore. Il test desktop usa rendering software e un profilo temporaneo.

## Cosa fa

- **Panoramica**: cosa è acceso adesso (spento, in caricamento, pronto, errore) spiegato in parole, come collegare un programma all'indirizzo unico, e i grafici dal vivo degli ultimi 5, 15 o 30 minuti: memoria video e uso di ogni scheda, RAM, token al secondo, richieste in corso, velocità di download. I grafici sono SVG scritti a mano in `ui/app.js`, senza librerie.
- **Modelli**: un preset per ogni combinazione motore + modello + opzioni. Avvia e ferma un server alla volta, mostra caricamento, VRAM e RAM. Un server acceso fuori dall'app (per esempio da `qwen start`) viene riconosciuto e usato, non fermato.
- **Modifica dei preset**: il pulsante «Modifica» di ogni preset apre un editor con nome, descrizione, contesto (con le scorciatoie 32k…1M), risposta massima, porta, livelli di effort e i parametri del motore letti dagli argomenti (cache KV, schede, strati, prefill…), ognuno con il suo flag in vista. Vedi «Editor dei preset» più sotto.
- **Endpoint stabile**: i client parlano sempre con `http://127.0.0.1:8895/v1`; il proxy inoltra al server attivo e, se serve, riscrive il nome del modello.
- **Tailscale**: l'interruttore sotto l'endpoint (o in Impostazioni) fa ascoltare il proxy anche su `http://<IP Tailscale>:8895/v1`, per gli agenti su un altro PC della tailnet. Mai sulla rete locale; l'interfaccia di controllo resta solo su 127.0.0.1. Il proxy non chiede una chiave: chi è nella tailnet può usare il modello.
- **Client**: opencode, pi, DeepSeek Harness, Codex, Claude Code. Al lancio Plancia aggiunge il provider `plancia` alla loro configurazione (backup in `<file>.bak-plancia-<data>`, resto del file intatto) e li apre sul modello attivo.
- **Download**: da Hugging Face con curl, riprendibili, con limite di banda e priorità bassa, verificati con SHA-256. Continuano anche a app chiusa.
- **Attività**: eventi in chiaro (motori accesi, pronti, fermati; download partiti, finiti, falliti), richieste passate dal proxy con tempi e token, messaggi del motore.
- **Piano memoria** (preset Basalt): calcolo a secco di cosa entra nelle schede, senza caricare i pesi.

## File

| Percorso | Contenuto |
| --- | --- |
| `data/presets.json` | I preset. Modificabili dall'app (pulsante Modifica) o a mano. `{port}` negli argomenti diventa la porta. |
| `data/presets.default.json` | I preset originali, copiati una volta sola da `presets.json`: servono a «Ripristina originale» e a distinguere i preset di serie da quelli creati da te. |
| `data/presets.backup-<data>-<ora>-<nn>.json` | Copia di `presets.json` fatta prima di ogni scrittura dall'app; restano le ultime 10. |
| `server/presets.js` | Editor dei preset lato server: validazione, sincronizzazione campi ↔ flag, backup, ripristino. |
| `data/catalog.json` | I modelli scaricabili. |
| `data/settings.json` | Porte (`uiPort`, `proxyPort`) e preferenze. Creato al primo cambio di impostazione. |
| `data/logs/` | Un log per ogni avvio di server, più `eventi.jsonl` (il registro degli eventi mostrato in Attività). |
| `server/` | Piano di controllo (Node, nessuna dipendenza). |
| `ui/` | Interfaccia. |
| `server/history.js` | Storico per i grafici: un punto ogni 2 s, 30 minuti, in memoria; riusa i campioni di `sysinfo.js` (nessun nvidia-smi in più). |
| `server/activity.js` | Registro degli eventi. |
| `main.js` | Guscio Electron. |

## Editor dei preset

Le modifiche valgono dal prossimo avvio del modello. Un preset acceso non si può modificare, ripristinare o eliminare (va fermato prima); si può però salvarne una copia con «Salva come nuovo preset».

- **Campi di base**: nome, descrizione, contesto, risposta massima, porta, livelli di effort (se il preset li ha), attesa massima del caricamento. Programma, cartella, nome del modello e file richiesti non si cambiano da qui: per quelli c'è `presets.json`.
- **Contesto ↔ flag**: se negli argomenti c'è un flag di contesto (`--max-context`, `--ctx`, `-c`), campo e flag restano uguali: cambi l'uno e cambia l'altro. Lo stesso vale per la risposta massima con `--default-max-tokens` / `--predict`. Nei preset Basalt segue anche il «Piano memoria» (`plan.args`). Dove il flag non c'è (Strata: il contesto è nel file `--config`) il numero serve solo a Plancia e ai client, e l'editor lo dice.
- **Parametri del motore**: sono i flag trovati negli argomenti. Un flag seguito da un valore diventa un campo di testo (con i valori già usati da altri preset come suggerimenti), un flag da solo diventa una casella. L'elenco dei flag di un motore è l'unione di quelli usati dai suoi preset (attuali e originali): niente è inventato, e «Aggiungi un parametro» propone solo quelli. `--port` e `--host` li governa Plancia.
- **Avanzate**: gli argomenti grezzi (uno per riga) e le variabili d'ambiente (`NOME=valore`), per tutto il resto. Sotto c'è sempre l'anteprima della riga di comando.
- **Salva come nuovo preset** crea una copia con un nuovo identificativo (`<id>-copia`), subito dopo l'originale. **Elimina** c'è solo per i preset creati da te; quelli di serie hanno **Ripristina originale**.
- **Porta**: tra 1024 e 65535, mai quelle di Plancia (8894, 8895). Più preset possono avere la stessa porta: se ne accende uno alla volta.

API (tutte con l'intestazione `x-plancia-token`; gli errori tornano come `400 { error, field }`):

| Metodo e percorso | Corpo | Cosa fa |
| --- | --- | --- |
| `GET /api/preset?id=<id>` | — | Preset, originale, `user`, `modified`, `running` e i flag del suo motore. |
| `PUT /api/preset` (anche `POST`) | `{ id, preset: { …campi cambiati } }` | Salva. Campi ammessi: `name`, `group`, `summary`, `ctx`, `maxTokens`, `efforts`, `port`, `args`, `env`, `loadTimeoutSec`. |
| `POST /api/preset/duplicate` | `{ id, newId?, preset? }` | Copia (con le eventuali modifiche) sotto un nuovo id. |
| `POST /api/preset/reset` | `{ id }` | Riporta un preset di serie ai valori originali. |
| `POST /api/preset/delete` | `{ id }` | Elimina un preset creato da te. |

## Prove

`npm test` avvia un server finto e verifica API, proxy, wiring dei client su configurazioni simulate e l'editor dei preset (modifica, sincronizzazione contesto ↔ flag, copia, ripristino, eliminazione, backup, rifiuto degli input non validi) su una cartella dati temporanea. Non tocca GPU, modelli, le configurazioni vere né il vero `data/presets.json`.

## Misure

I token al secondo del grafico sono una stima dal vivo: il proxy conta i frammenti `delta` delle risposte in streaming (un frammento ≈ un token). I valori per richiesta nella tabella (token letti e scritti, token/s di scrittura) vengono dal conteggio `usage` dichiarato dal motore e sono esatti; la velocità di lettura del prompt è token letti diviso attesa del primo frammento, quindi approssimata.
