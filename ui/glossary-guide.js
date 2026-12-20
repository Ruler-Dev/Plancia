'use strict';
/* Plancia: approfondimenti, collegamenti e ricerca dei glossari.
   Le guide sono scritte a mano per tema e disciplina: spiegano il contesto della voce, non la sostituiscono.
   Esempi, confronti e percorsi arrivano invece dalle voci stesse. Nessun modello e nessuna rete. */
(() => {
  const SOURCE=String.raw`
@linguaggi-programmazione
borrow|ownership|rust|lifetime|puntator|pointer|reference
Durata dei dati|Data lifetime
Un riferimento deve restare valido fino all’ultimo uso.|A reference must stay valid through its last use.
Disegna il proprietario del dato e segna chi può modificarlo.|Draw the data owner and mark who can mutate it.
Una vista può sopravvivere al buffer che la ospita.|A view can outlive its backing buffer.
Prova a riallocare il contenitore prima di leggere la vista.|Check what happens if the container reallocates before the view is read.
type|tipo|generic|trait|interface|protocol|template
Contratti di tipo|Type contracts
I vincoli definiscono quali operazioni sono disponibili.|Constraints determine which operations are available.
Scrivi una funzione generica con il vincolo più piccolo utile.|Write a generic function with the smallest useful constraint.
Un cast può rinviare un errore al runtime.|A cast can defer a failure to runtime.
Prova un tipo valido e uno privo di un metodo richiesto.|Try a valid type and one missing a required method.
await|async|thread|goroutine|mutex|channel|task
Concorrenza|Concurrency
Le sospensioni permettono ad altre attività di cambiare lo stato.|Suspension lets other tasks change state.
Segna i punti di attesa e chi possiede ogni risorsa.|Mark suspension points and the owner of each resource.
Un blocco mantenuto durante una sospensione può impedire il progresso.|Holding a lock across suspension can prevent progress.
Cancella un’attività in attesa e controlla che liberi le risorse.|Cancel a waiting task and check resource cleanup.
lambda|closure|function|funzione|map|iterator|yield|generator
Funzioni e iterazione|Functions and iteration
La valutazione può avvenire quando si consuma il risultato.|Evaluation may occur when the result is consumed.
Traccia le chiamate su una sequenza di tre elementi.|Trace calls over a three-element sequence.
Ripetere l’iterazione può ripetere anche gli effetti collaterali.|Repeated iteration can repeat side effects.
Interrompi al primo elemento e conta le chiamate effettive.|Stop at the first item and count actual calls.
@motori-fisica
contatt|collision|broad|narrow|sweep|interse
Rilevamento dei contatti|Contact detection
Il filtro spaziale decide quali coppie arrivano al test geometrico.|The spatial filter decides which pairs reach the geometry test.
Mostra i volumi di ingombro e i punti di contatto.|Display bounding volumes and contact points.
Un oggetto veloce può attraversare una parete tra due passi.|A fast object can cross a wall between steps.
Confronta il risultato dimezzando il passo di simulazione.|Compare results after halving the simulation step.
solver|impuls|vincolo|constraint|joint|cerniera
Risoluzione dei vincoli|Constraint solving
Ogni correzione può influire sugli altri vincoli del sistema.|Each correction can affect other constraints in the system.
Misura la distanza tra gli ancoraggi dopo ogni iterazione.|Measure anchor separation after each iteration.
Rapporti di massa estremi possono rallentare la convergenza.|Extreme mass ratios can slow convergence.
Aumenta le iterazioni a passo costante e confronta l’errore.|Increase iterations at a fixed step and compare error.
friction|attrito|restitution|rimbalzo|material
Materiali fisici|Physical materials
Entrambe le superfici contribuiscono alla risposta.|Both surfaces contribute to the response.
Varia una proprietà alla volta su un piano inclinato.|Vary one property at a time on an inclined plane.
La regola di combinazione dei materiali cambia il coefficiente finale.|Material mixing rules change the final coefficient.
Misura l’angolo a cui il corpo inizia a scivolare.|Measure the angle at which the body starts sliding.
integra|veloc|time|passo|step|damping|forza
Evoluzione temporale|Time integration
La stabilità dipende dal passo scelto per aggiornare il moto.|Stability depends on the step used to update motion.
Separa il passo fisico dal ritmo di rendering.|Separate physics steps from rendering cadence.
Applicare la stessa spinta a ogni frame lega il moto agli fps.|Applying the same impulse each frame makes motion depend on frame rate.
Ripeti la traiettoria a 30 e 120 fps con lo stesso passo fisico.|Replay at 30 and 120 fps with the same physics step.
@disegno-illustrazione
prospett|perspect|fuga|orizzont|scorcio
Spazio prospettico|Perspective space
La posizione dell’osservatore determina le direzioni di fuga.|The viewpoint determines vanishing directions.
Traccia l’orizzonte e costruisci una scatola di riferimento.|Draw the horizon and construct a reference box.
Oggetti ruotati possono avere punti di fuga diversi.|Rotated objects can have different vanishing points.
Prolunga gli spigoli paralleli della stessa scatola.|Extend parallel edges of the same box.
luce|ombr|light|shadow|valore|chiaroscuro
Luce e volume|Light and volume
Le masse di valore rendono leggibile il volume da lontano.|Value masses make volume readable at a distance.
Riduci la scena a tre grigi prima di sfumare.|Reduce the scene to three grays before blending.
Un riflesso troppo chiaro può spezzare la massa in ombra.|Overly bright reflected light can break up a shadow mass.
Guarda la miniatura in scala di grigi e cerca la fonte di luce.|Inspect a grayscale thumbnail and locate the light source.
colore|color|pigment|satur|tinta|palette
Relazioni cromatiche|Color relationships
I colori adiacenti cambiano la percezione di una tinta.|Neighboring colors change how a hue appears.
Prova lo stesso campione su due fondi diversi.|Try the same swatch on two backgrounds.
Due tinte distinte possono avere lo stesso valore tonale.|Distinct hues can share a tonal value.
Controlla se figura e sfondo restano separati in monocromia.|Check whether subject and background stay distinct in monochrome.
line|segno|penn|brush|matita|tratto|inchiostro
Controllo del segno|Stroke control
Lo spessore del segno guida lo sguardo tra i piani.|Line weight guides the eye between planes.
Disegna il contorno variando pressione e velocità separatamente.|Draw the contour varying pressure and speed separately.
Ripassare ogni bordo con lo stesso peso appiattisce la forma.|Tracing every edge with equal weight flattens the form.
Riduci il disegno al formato finale e verifica i bordi più sottili.|Reduce the drawing to final size and check its thinnest edges.
@sviluppo-videogiochi
render|shader|gpu|frame|texture|mesh|luce|ombr|draw|lod|pixel|risoluzion
Dal frame allo schermo|From frame to screen
Ogni elemento visibile consuma parte del tempo di un frame: 16,6 ms a 60 fps, divisi fra CPU e GPU.|Every visible element uses part of one frame's time: 16.6 ms at 60 fps, split between CPU and GPU.
Parti da una scena rappresentativa, misura il costo in millisecondi e cambia una sola impostazione per volta.|Start from a representative scene, measure the cost in milliseconds and change one setting at a time.
Ottimizzare guardando gli fps medi: nascondono gli scatti e non dicono se il limite è CPU o GPU.|Optimizing by average fps: it hides stutters and does not tell you whether CPU or GPU is the limit.
Registra lo stesso percorso prima e dopo e confronta il frame peggiore, non solo quello medio.|Record the same path before and after, and compare the worst frame, not just the average.
fisic|collision|corpo|rigid|raycast|forza|gravit|simulazion|deltatime|tick
Simulazione e tempo|Simulation and time
La simulazione deve dare lo stesso esito su macchine veloci e lente: dipende dal passo di tempo, non dai fotogrammi.|Simulation must give the same result on fast and slow machines: it depends on the time step, not on frames.
Esegui la fisica a passo fisso, interpola la resa visiva e usa forme di collisione più semplici della mesh.|Run physics at a fixed step, interpolate the visuals and use collision shapes simpler than the mesh.
Spostare gli oggetti di una quantità fissa per frame: la velocità cambia con il frame rate.|Moving objects by a fixed amount per frame: speed then changes with the frame rate.
Prova a 30 e 144 fps e con oggetti molto veloci: distanza percorsa e contatti devono coincidere.|Test at 30 and 144 fps and with very fast objects: distance travelled and contacts must match.
rete|server|client|latenz|multiplayer|replic|lobby|pacchett|matchmaking|ping
Gioco in rete|Networked play
Ogni giocatore vede uno stato leggermente vecchio. Il progetto decide chi ha autorità e come nascondere il ritardo.|Each player sees a slightly old state. The design decides who has authority and how to hide the delay.
Tieni le regole sul server, prevedi i comandi sul client e correggi gli scarti senza salti visibili.|Keep the rules on the server, predict input on the client and correct differences without visible jumps.
Fidarsi dei valori inviati dal client: danno e posizione diventano manipolabili.|Trusting values sent by the client: damage and position become easy to tamper with.
Simula 150 ms di latenza e 2% di pacchetti persi, poi controlla comandi, colpi e riconnessione.|Simulate 150 ms of latency and 2% packet loss, then check input, hits and reconnection.
build|version|rilasci|test|qa|bug|piattaform|store|certific|budget|produzion|contratt|licenz|pubblic|localizz
Produzione e rilascio|Production and release
Un gioco si completa per versioni verificabili. Ciò che non si può riprodurre non si può correggere né pubblicare con fiducia.|A game is finished through verifiable versions. What cannot be reproduced cannot be fixed or shipped with confidence.
Collega ogni attività a una build, un responsabile e un criterio di accettazione osservabile.|Tie each task to a build, an owner and an observable acceptance criterion.
Rimandare prove su dispositivi e requisiti della piattaforma agli ultimi giorni.|Leaving device tests and platform requirements to the last days.
Installa la build da zero su una macchina pulita e completa il percorso principale senza strumenti di sviluppo.|Install the build from scratch on a clean machine and finish the main path without developer tools.
component|entita|event|stato|classe|sistem|memori|thread|asset|scen|codic|pattern|salvatagg|moduli
Architettura del motore|Engine architecture
Il gioco è un insieme di sistemi che leggono e cambiano stato. Dipendenze chiare permettono di modificarne uno senza romperne altri.|A game is a set of systems that read and change state. Clear dependencies let you change one without breaking others.
Separa dati, logica e presentazione, e definisci chi crea, possiede e distrugge ogni oggetto.|Separate data, logic and presentation, and define who creates, owns and destroys each object.
Far comunicare tutto con tutto: un cambio all'interfaccia finisce per rompere il salvataggio.|Letting everything talk to everything: a UI change ends up breaking the save system.
Avvia il sistema da solo in una scena minima: se richiede mezzo gioco, le dipendenze sono troppe.|Run the system alone in a minimal scene: if it needs half the game, it has too many dependencies.
@game-design
ricompens|progress|livell|esperienz|sblocc|potenzi|bottino|loot|grind|retention|motivaz
Progressione e ricompense|Progression and rewards
La progressione dà un motivo per continuare: ogni traguardo deve aprire una scelta nuova, non solo un numero più alto.|Progression gives a reason to continue: each milestone should open a new choice, not just a higher number.
Disegna la curva di tempo tra ricompense e alterna premi piccoli frequenti a svolte rare.|Plot the time between rewards and alternate frequent small prizes with rare turning points.
Allungare la durata con attese e ripetizioni che non chiedono nuove decisioni.|Stretching playtime with waiting and repetition that require no new decisions.
Segna in un playtest quando il giocatore usa davvero ciò che ha sbloccato.|In a playtest, note when players actually use what they unlocked.
bilanci|econom|valut|prezz|costo|risors|probabil|asta|strateg|equilibr|contromoss|monetizz
Bilanciamento ed economia|Balance and economy
Un sistema è interessante se più scelte restano valide in situazioni diverse. Costi e risorse creano questi compromessi.|A system is interesting when several choices stay valid in different situations. Costs and resources create those trade-offs.
Metti entrate, uscite e potenza in una tabella, poi simula il percorso di un giocatore lento e di uno esperto.|Put income, spending and power in a table, then simulate a slow player and an expert one.
Correggere l'opzione forte solo riducendola, senza capire quale alternativa manca di un ruolo.|Fixing the strong option only by weakening it, without asking which alternative lacks a role.
Confronta frequenza di scelta e tasso di vittoria per fascia di abilità: raccontano problemi diversi.|Compare pick rate and win rate by skill band: they reveal different problems.
narra|dialog|person|storia|trama|quest|mond|tem[ai]
Significato e narrazione|Meaning and narrative
Il giocatore capisce la storia da ciò che può fare, non solo da ciò che legge. Regole e racconto devono dire la stessa cosa.|Players understand the story from what they can do, not only from what they read. Rules and story must agree.
Scrivi per ogni scena cosa vuole il giocatore, cosa lo ostacola e cosa cambia dopo.|For each scene write what the player wants, what stands in the way and what changes afterwards.
Dare una scelta che il mondo ignora subito dopo.|Offering a choice the world ignores right afterwards.
Chiedi a chi ha provato la scena di raccontarla: confronta il racconto con l'intento.|Ask testers to retell the scene, then compare their version with your intent.
test|metric|prototip|document|giocator|ricerc|osserva|ipotesi|bias|percez
Prove con i giocatori|Testing with players
Il progetto è un'ipotesi sul comportamento altrui. Solo l'osservazione mostra se regole e segnali arrivano.|A design is a hypothesis about other people's behavior. Only observation shows whether rules and signals come across.
Formula una domanda per sessione, prepara il prototipo minimo e osserva senza suggerire.|Set one question per session, build the smallest prototype and observe without hinting.
Chiedere se il gioco piace invece di guardare dove le persone si fermano.|Asking whether people like the game instead of watching where they stop.
Definisci prima quale risultato ti farebbe cambiare idea, poi ripeti con persone nuove.|Decide beforehand which result would change your mind, then repeat with new people.
meccan|azion|regol|input|feedback|scelt|sfid|difficolt|abilit|obiettiv|nemic|combat|puzzle|enigm
Regole, azioni e feedback|Rules, actions and feedback
Una regola diventa esperienza nel ciclo azione, risposta, nuova decisione. Se la risposta non si legge, la scelta perde senso.|A rule becomes experience through the loop of action, response, new decision. If the response is unreadable, the choice loses meaning.
Descrivi l'azione con un verbo, il suo costo, il segnale di riuscita e quello di errore.|Describe the action with a verb, its cost, its success signal and its failure signal.
Aggiungere regole per correggere un problema di chiarezza.|Adding rules to fix a clarity problem.
Togli l'elemento per una partita: se nessuna decisione cambia, non sta lavorando.|Remove the element for one match: if no decision changes, it is not pulling its weight.
@grafica-per-videogiochi
luc[ei]|ombr|illumin|rifless|espos|bloom|occlus|atmosfer|nebbi|render
Luce e leggibilità|Light and readability
La luce definisce forma e profondità e guida l'occhio. In un gioco deve funzionare da molti punti di vista.|Light defines form and depth and leads the eye. In a game it must work from many viewpoints.
Fissa prima la luce principale, poi riempimento e contorno, e controlla la scena in scala di grigi.|Set the key light first, then fill and rim, and check the scene in grayscale.
Schiarire tutto per far vedere tutto: si perdono contrasto e gerarchia.|Brightening everything so everything shows: contrast and hierarchy vanish.
Rimpicciolisci uno screenshot: il punto importante deve emergere ancora.|Shrink a screenshot: the important spot must still stand out.
animaz|posa|fotogramm|movim|rig|osso|scheletr|particell|vfx|effett
Movimento ed effetti|Motion and effects
Il movimento comunica peso, intenzione e tempo di reazione prima ancora dei dettagli.|Motion conveys weight, intent and reaction time before any detail does.
Definisci pose ed effetti chiave, prova la lettura a velocità reale e solo dopo aggiungi i passaggi intermedi.|Define key poses and effects, check them at real speed and only then add in-betweens.
Coprire l'azione con troppe particelle o ritardare il momento dell'impatto.|Covering the action with too many particles or delaying the moment of impact.
Guarda l'azione nel gioco con telecamera e nemici reali: si deve capire quando colpisce.|Watch the action in the game with real camera and enemies: you must see when it hits.
model|mesh|poligon|topolog|uv|lod|geometr|sculpt|normal|retopo
Forma e geometria|Shape and geometry
La silhouette porta la maggior parte delle informazioni a distanza; i poligoni servono dove cambiano la forma.|The silhouette carries most of the information at a distance; polygons matter where they change the shape.
Blocca i volumi alla scala del gioco, poi concentra geometria e texel dove la telecamera si avvicina.|Block volumes at game scale, then concentrate geometry and texels where the camera gets close.
Giudicare il modello solo nel programma 3D, ingrandito e con luce neutra.|Judging the model only in the 3D package, zoomed in and under neutral light.
Importalo presto nel motore e guardalo alla distanza tipica, accanto a un riferimento umano.|Import it into the engine early and view it at the typical distance, next to a human reference.
color|palett|stil|composiz|concept|sprite|pixel art|illustr|interfac|icon|tipograf
Colore, stile e composizione|Color, style and composition
Lo stile è un insieme di limiti coerenti: forme, valori, colori e densità di dettaglio.|Style is a coherent set of limits: shapes, values, colors and density of detail.
Scrivi due o tre regole visive e confronta ogni nuovo elemento con una tavola di riferimento.|Write two or three visual rules and compare each new element against a reference sheet.
Distinguere amici, nemici o stati con la sola tinta.|Telling friends, enemies or states apart by hue alone.
Simula il daltonismo e prova la lettura in mezzo secondo sullo sfondo più affollato.|Simulate color blindness and test recognition in half a second over the busiest background.
textur|material|pipeline|asset|memori|compress|formato|atlas|shader|draw|ottimizz
Materiali e costo degli asset|Materials and asset cost
Ogni asset paga memoria, banda e preparazione. Il budget decide dove vale la pena spendere qualità.|Each asset costs memory, bandwidth and preparation. The budget decides where quality is worth it.
Stabilisci densità dei texel, formati e nomi prima della produzione e automatizza l'importazione.|Set texel density, formats and names before production, and automate import.
Usare texture enormi su oggetti piccoli o comprimere le mappe normali come colori.|Using huge textures on tiny objects, or compressing normal maps as colors.
Controlla nel profiler memoria occupata e scene peggiori, non la dimensione del file sorgente.|Check memory use and worst scenes in the profiler, not the source file size.
@coding
promise|async|await|event|thread|concorr|callback|worker|timer|stream|microtask|parallel
Asincronia ed eventi|Async work and events
Il risultato non arriva nell'ordine in cui scrivi il codice. Vanno gestiti attesa, errore, annullamento e ordine.|Results do not arrive in the order you write the code. Waiting, failure, cancellation and ordering must be handled.
Rendi esplicito chi attende cosa, imposta un timeout e annulla il lavoro diventato inutile.|Make explicit who waits for what, set a timeout and cancel work that is no longer needed.
Avviare una promessa senza attenderla né intercettarne l'errore.|Starting a promise without awaiting it or catching its error.
Inverti i tempi di due risposte e fanne fallire una: lo stato finale deve restare corretto.|Swap the timing of two responses and make one fail: the final state must still be correct.
tipo|typescript|interfacc|generic|classe|ereditar|oggett|prototip|modul|import|export|pattern|accoppi|astraz
Struttura e contratti|Structure and contracts
Tipi, moduli e interfacce dichiarano ciò che una parte promette alle altre, così i cambi restano locali.|Types, modules and interfaces state what one part promises the others, so changes stay local.
Esponi il minimo necessario e valida i dati nel punto in cui entrano nel programma.|Expose the minimum needed and validate data where it enters the program.
Creare un'astrazione per un solo caso o forzare un tipo con un'asserzione.|Creating an abstraction for a single case, or forcing a type with an assertion.
Cambia l'implementazione interna: i chiamanti e i loro test non devono accorgersene.|Change the internals: callers and their tests should not notice.
test|debug|log|error|eccez|lint|coverage|mock|profil|bug
Errori e verifica|Errors and verification
Un errore utile dice cosa è successo, dove e con quali dati. Un test utile fallisce quando il comportamento è sbagliato.|A useful error says what happened, where and with which data. A useful test fails when behavior is wrong.
Riproduci il difetto con il caso più piccolo, scrivi un test che fallisce e solo dopo correggi.|Reproduce the defect with the smallest case, write a failing test and only then fix it.
Inghiottire l'eccezione o verificare dettagli interni invece del risultato.|Swallowing the exception, or checking internal details instead of the result.
Togli la correzione: il test deve tornare rosso per il motivo previsto.|Remove the fix: the test must turn red again for the expected reason.
git|commit|branch|deploy|ci|npm|pacchett|dipenden|build|bundle|version|review|rilasci|ambient
Dal codice al rilascio|From code to release
Il flusso di lavoro rende ogni modifica leggibile, ripetibile e reversibile.|The workflow makes each change readable, repeatable and reversible.
Tieni i cambi piccoli, blocca le versioni e fai eseguire gli stessi controlli in locale e in CI.|Keep changes small, pin versions and run the same checks locally and in CI.
Mescolare riordino e nuove funzioni nello stesso commit, o salvare segreti nel repository.|Mixing cleanup and features in one commit, or storing secrets in the repository.
Parti da una copia pulita e ricostruisci con i soli comandi documentati.|Start from a clean copy and rebuild using only the documented commands.
variabil|funzion|array|string|numer|valor|operator|cicl|oggett|metod|json|dom|css|html|memori|algoritm|insiem|map
Dati e comportamento del linguaggio|Data and language behavior
Conta sapere quale valore entra, quale esce e se l'originale viene modificato.|What matters is which value goes in, which comes out and whether the original is changed.
Prova l'operazione in console con un caso normale, uno vuoto e uno al limite.|Try the operation in the console with a normal, an empty and a boundary case.
Dare per scontate conversioni implicite, uguaglianza tra oggetti o copie profonde.|Taking implicit conversions, object equality or deep copies for granted.
Controlla anche null, undefined, elenchi vuoti e caratteri non ASCII.|Also check null, undefined, empty lists and non-ASCII characters.
@web-design
layout|grigli|grid|flex|responsiv|breakpoint|contenitor|spazi|margin|allinea|viewport
Layout adattabile|Adaptive layout
Il layout risponde allo spazio reale e al contenuto, non a un elenco di dispositivi.|Layout responds to real space and content, not to a list of devices.
Parti dal contenitore stretto e aggiungi colonne solo quando il contenuto le sostiene.|Start from the narrow container and add columns only when the content supports them.
Fissare altezze e larghezze sul testo di prova.|Fixing heights and widths to the sample text.
Prova 320 px, zoom al 200% e testi lunghi il doppio: niente deve essere tagliato.|Try 320 px, 200% zoom and text twice as long: nothing should be cut off.
form|campo|modul|pulsant|bottone|errore|checkout|input|menu|naviga|ricerc|finestr|modal|stat[oi]
Interazione e stati|Interaction and states
Un controllo è un dialogo: deve dire cosa fa, cosa sta succedendo e come rimediare.|A control is a conversation: it must say what it does, what is happening and how to recover.
Progetta insieme stato normale, focus, attesa, vuoto, errore e riuscita.|Design the default, focus, loading, empty, error and success states together.
Disegnare solo il caso ideale e affidare l'errore a un bordo rosso.|Designing only the ideal case and leaving errors to a red border.
Completa il percorso con la sola tastiera e con la rete lenta, poi sbaglia apposta un dato.|Complete the flow with the keyboard only and a slow network, then enter one value wrong on purpose.
color|contrast|tipograf|font|carattere|gerarch|testo|titol|palett|tema|ombr
Gerarchia visiva|Visual hierarchy
Dimensione, peso, colore e distanza dicono in che ordine leggere la pagina.|Size, weight, color and distance tell people in what order to read the page.
Assegna un ruolo a ogni stile, usa poche varianti e salva i valori come token.|Give each style a role, use few variants and store the values as tokens.
Evidenziare molte cose insieme: nessuna resta più importante.|Highlighting many things at once: none of them stays important.
Sfoca la pagina o rendila grigia: l'azione principale deve restare riconoscibile.|Blur the page or make it gray: the main action must remain recognizable.
immagin|animaz|prestaz|caric|svg|video|icon|cache|lazy|transiz
Media, movimento e velocità|Media, motion and speed
Immagini e animazioni aiutano se spiegano qualcosa e arrivano in tempo.|Images and animation help when they explain something and arrive in time.
Riserva lo spazio, servi la dimensione giusta e anima trasformazioni e opacità.|Reserve space, serve the right size and animate transform and opacity.
Caricare in ritardo anche l'immagine principale o ignorare la preferenza di movimento ridotto.|Lazy-loading the hero image too, or ignoring the reduced motion preference.
Misura LCP e CLS su un telefono medio e prova con movimento ridotto attivo.|Measure LCP and CLS on a mid-range phone and test with reduced motion enabled.
utent|contenut|marchio|brand|consegn|client|prototip|test|copy|convers|seo|pagina|sit[oi]
Contenuto e consegna|Content and delivery
Una pagina riesce se la persona trova la risposta e sa qual è il passo seguente.|A page succeeds when people find the answer and know the next step.
Scrivi obiettivo e contenuti reali prima della grafica, poi consegna stati e misure verificabili.|Write the goal and real content before the visuals, then hand over verifiable states and measurements.
Scegliere uno schema perché è di moda invece che per il compito.|Choosing a pattern because it is fashionable rather than for the task.
Mostra la pagina per cinque secondi: chiedi cosa offre e cosa faresti dopo.|Show the page for five seconds, then ask what it offers and what they would do next.
@webgl
matric|vettor|coordinat|trasform|camera|proiez|quaternion|rotaz|frustum|spazi
Coordinate e trasformazioni|Coordinates and transforms
Un vertice passa da spazio oggetto a mondo, camera, clip e schermo. Quasi tutti gli errori nascono da uno spazio sbagliato.|A vertex moves from object to world, camera, clip and screen space. Most errors come from using the wrong space.
Scrivi nel nome della variabile in quale spazio vive e controlla l'ordine di moltiplicazione.|Put the space in the variable name and check multiplication order.
Sommare o moltiplicare direzioni e posizioni senza distinguere w = 0 da w = 1.|Mixing directions and positions without distinguishing w = 0 from w = 1.
Disegna assi e normali di prova in un punto noto e confronta con un calcolo a mano.|Draw debug axes and normals at a known point and compare with a hand calculation.
textur|sampler|mipmap|framebuffer|render target|formato|uv|compress|filtr
Texture e buffer immagine|Textures and image buffers
Una texture è memoria con regole di lettura: formato, filtro, mipmap e spazio colore cambiano il risultato.|A texture is memory with reading rules: format, filter, mipmaps and color space change the result.
Dichiara il formato interno, imposta filtro e bordo e genera le mipmap quando la texture si rimpicciolisce.|Declare the internal format, set filter and wrap, and generate mipmaps when the texture is minified.
Leggere e scrivere la stessa texture nello stesso passaggio, o trattare dati come sRGB.|Reading and writing the same texture in one pass, or treating data as sRGB.
Mostra la texture da sola a schermo intero e chiedi lo stato del framebuffer.|Show the texture alone full screen and query the framebuffer status.
luc[ei]|ombr|material|normal|rifless|fresnel|brdf|pbr|specular|nebbi|espos
Luce e materiali|Light and materials
Il colore finale è luce in arrivo, risposta della superficie e conversione per lo schermo.|The final color is incoming light, surface response and conversion for the screen.
Calcola in spazio lineare, normalizza i vettori interpolati e converti in sRGB solo alla fine.|Compute in linear space, normalize interpolated vectors and convert to sRGB only at the end.
Compensare una normale o uno spazio colore errato aumentando l'intensità della luce.|Compensating for a wrong normal or color space by raising light intensity.
Visualizza normali e singoli termini come colori, poi confronta con una sfera di riferimento.|Display normals and single terms as colors, then compare with a reference sphere.
draw|istanz|prestaz|batch|cull|lod|cost|memori|ottimizz|fps|profil|overdraw
Costo di una scena|Cost of a scene
La CPU paga chiamate e cambi di stato; la GPU paga vertici, frammenti e letture.|The CPU pays for calls and state changes; the GPU pays for vertices, fragments and reads.
Raggruppa per programma e materiale, scarta ciò che non si vede e usa istanze per i duplicati.|Group by program and material, discard what is not visible and use instancing for duplicates.
Ridurre triangoli quando il limite sono trasparenze o risoluzione.|Reducing triangles when transparency or resolution is the limit.
Dimezza la risoluzione: se il tempo scende molto, il limite è nei frammenti.|Halve the resolution: if time drops a lot, the limit is fragment work.
shader|glsl|uniform|attribut|buffer|program|contest|gl\b|vertic|fragment|varying|vao
Stato e programma|State and program
WebGL conserva uno stato globale: ogni disegno dipende da ciò che era collegato in quel momento.|WebGL keeps global state: each draw depends on what was bound at that moment.
Imposta nell'ordine programma, VAO, texture e uniform, poi disegna e ripristina ciò che cambi.|Set program, VAO, textures and uniforms in order, then draw and restore what you change.
Impostare un uniform prima di attivare il programma o usare una posizione ottenuta da un altro.|Setting a uniform before activating the program, or using a location from another one.
Controlla i log di compilazione e collegamento e gl.getError su una scena minima.|Check compile and link logs and gl.getError on a minimal scene.
@cyber-difensivo
access|identit|autentic|password|autorizz|privileg|mfa|account|credenzial|ruol
Identità e accessi|Identity and access
Ogni accesso risponde a tre domande: chi sei, cosa puoi fare e per quanto tempo.|Every access answers three questions: who you are, what you may do and for how long.
Assegna il minimo privilegio per ruolo, richiedi MFA e fai scadere i permessi eccezionali.|Grant least privilege by role, require MFA and let exceptional permissions expire.
Usare account condivisi o lasciare attivi accessi di chi ha cambiato incarico.|Using shared accounts or leaving access active after people change jobs.
Campiona alcuni account ogni trimestre e chiedi al responsabile di confermare ogni permesso.|Sample some accounts every quarter and have the owner confirm each permission.
log|monitor|siem|rileva|alert|allarm|indicator|soc|telemetr|anomal
Rilevamento|Detection
Un segnale è utile se arriva in tempo, ha contesto e qualcuno sa cosa farne.|A signal is useful when it arrives in time, carries context and someone knows what to do with it.
Parti dagli scenari di rischio, raccogli le fonti necessarie e scrivi per ogni regola l'azione attesa.|Start from risk scenarios, collect the needed sources and write the expected action for each rule.
Raccogliere tutto senza priorità: gli avvisi importanti si perdono nel rumore.|Collecting everything without priorities: important alerts drown in noise.
Genera un evento di prova innocuo e misura quanto passa fino alla presa in carico.|Generate a harmless test event and measure the time until someone handles it.
inciden|rispost|forens|conteni|ripristin|backup|continu|crisi|disaster|recover
Risposta e ripristino|Response and recovery
Durante un incidente contano ruoli già decisi, prove conservate e copie che si possono davvero ripristinare.|During an incident what counts is pre-assigned roles, preserved evidence and copies that can really be restored.
Definisci soglie, contatti e ordine di ripristino prima che servano, e tieni una copia non modificabile.|Define thresholds, contacts and recovery order before you need them, and keep an immutable copy.
Considerare valido un backup mai ripristinato o riavviare subito un sistema perdendo le tracce.|Treating a never-restored backup as valid, or rebooting at once and losing traces.
Ripristina un servizio in ambiente isolato e cronometra dati persi e tempo di ritorno.|Restore a service in an isolated environment and time both data loss and recovery.
cifra|crittogr|chiav|certificat|tls|hash|firma|segret|token
Cifratura e chiavi|Encryption and keys
La cifratura protegge solo quanto la gestione delle chiavi: dove stanno, chi le usa e quando ruotano.|Encryption protects only as well as key management: where keys live, who uses them and when they rotate.
Usa protocolli e librerie consolidate, separa chiavi e dati e prepara la rotazione.|Use proven protocols and libraries, separate keys from data and prepare rotation.
Confondere codifica, hash e cifratura, o tenere la chiave accanto al dato.|Confusing encoding, hashing and encryption, or keeping the key next to the data.
Prova rotazione e revoca in collaudo: i servizi devono continuare e la vecchia chiave smettere di valere.|Test rotation and revocation in staging: services must continue and the old key must stop working.
rischi|conform|privacy|gdpr|norm|politic|audit|controll|dat[oi]|fornitor|governance|formaz|vulnerab|patch|minacc
Rischio e controlli|Risk and controls
Un controllo serve a ridurre un rischio preciso: probabilità, impatto o tempo di scoperta.|A control exists to reduce a specific risk: likelihood, impact or time to detect.
Collega ogni misura a un bene, un responsabile, una prova e una data di revisione.|Link each measure to an asset, an owner, a piece of evidence and a review date.
Scambiare un documento approvato per un controllo che funziona.|Mistaking an approved document for a working control.
Chiedi una prova recente del funzionamento e segui un caso reale dall'inizio alla fine.|Ask for recent evidence that it works and trace one real case end to end.
@reti-informatiche
ip\b|ipv|subnet|indirizz|dhcp|dns|nat|prefiss|maschera
Indirizzi e nomi|Addresses and names
Per comunicare servono un indirizzo valido, una via d'uscita e un nome che si risolva nel posto giusto.|Communication needs a valid address, a way out and a name that resolves to the right place.
Annota rete, maschera, gateway e DNS, poi verifica l'appartenenza alla sottorete prima di cercare altrove.|Note network, mask, gateway and DNS, then check subnet membership before looking elsewhere.
Attribuire al DNS un problema di raggiungibilità, o dimenticare cache e TTL.|Blaming DNS for a reachability problem, or forgetting caches and TTL.
Prova prima l'indirizzo e poi il nome: la differenza isola subito la risoluzione.|Try the address first and then the name: the difference isolates name resolution.
rout|bgp|ospf|instrad|rotta|gateway|as\b|next hop
Scelta del percorso|Choosing the path
Ogni router decide in modo autonomo il passo successivo, preferendo il prefisso più specifico.|Each router independently decides the next hop, preferring the most specific prefix.
Segui andata e ritorno e confronta tabella, metrica e politica su ogni apparato.|Trace both directions and compare table, metric and policy on each device.
Controllare solo l'andata: il ritorno può seguire un'altra via o non esistere.|Checking only the forward path: the return may take another route or not exist.
Simula la caduta di un collegamento e misura il tempo di convergenza.|Simulate a link failure and measure convergence time.
vlan|switch|ethernet|mac|trunk|spanning|frame|arp|porta|wi-?fi|802|fibr|ottic|cavo|segnal
Collegamento locale|Local link
Prima dell'IP ci sono mezzo fisico, frame e dominio di broadcast: se falliscono, sopra nulla funziona.|Before IP come the physical medium, frames and the broadcast domain: if they fail, nothing above works.
Verifica stato della porta, velocità, VLAN ed errori su entrambi i capi.|Check port state, speed, VLAN and errors on both ends.
Configurare la VLAN da un solo lato o creare un anello senza protezione.|Configuring the VLAN on one side only, or creating an unprotected loop.
Guarda i contatori di errore mentre passa traffico noto: devono restare fermi.|Watch the error counters while known traffic flows: they must not increase.
tcp|udp|quic|congest|throughput|latenz|jitter|banda|perdit|qos|coda|finestra|mtu|segment
Trasporto e prestazioni|Transport and performance
La velocità reale dipende da banda, ritardo, perdita e dati in volo, non solo dalla capacità del cavo.|Real speed depends on bandwidth, delay, loss and data in flight, not only on line capacity.
Calcola banda per RTT, controlla la finestra e misura perdita e code sotto carico.|Compute bandwidth times RTT, check the window and measure loss and queues under load.
Aumentare la banda quando il limite è la latenza o un solo flusso TCP.|Adding bandwidth when the limit is latency or a single TCP flow.
Confronta il ritardo a vuoto e a pieno carico, con uno e con più flussi.|Compare idle and loaded delay, with one flow and with several.
protocol|firewall|vpn|sicur|http|tls|monitor|snmp|serviz|server|rete|modello
Protocolli e diagnosi|Protocols and diagnosis
Un protocollo divide il problema in livelli: la diagnosi diventa capire fino a quale livello arriva il traffico.|A protocol splits the problem into layers: diagnosis means finding how far up the traffic gets.
Procedi da collegamento a rete, trasporto e applicazione, annotando una prova per livello.|Move from link to network, transport and application, noting one piece of evidence per layer.
Cambiare più configurazioni insieme o dedurre tutto da un ping bloccato.|Changing several settings at once, or concluding everything from a blocked ping.
Cattura il traffico nei due punti estremi: il pacchetto che manca indica dove cercare.|Capture traffic at both ends: the missing packet shows where to look.
@sistemi-operativi
process|thread|schedul|contest|priorit|segnal|core|cpu|interrupt
Esecuzione e scheduling|Execution and scheduling
Il kernel divide il tempo di CPU fra attività pronte. Attese e cambi di contesto contano quanto il calcolo.|The kernel divides CPU time among ready tasks. Waiting and context switches matter as much as computation.
Distingui lavoro limitato da CPU e da I/O, poi scegli numero di thread e priorità.|Separate CPU-bound from I/O-bound work, then choose thread count and priority.
Aggiungere thread oltre i core utili o alzare le priorità per nascondere un blocco.|Adding threads beyond useful cores, or raising priorities to hide a block.
Osserva CPU usata, coda dei processi pronti e cambi di contesto volontari e forzati.|Watch CPU use, the run queue and voluntary versus involuntary context switches.
mutex|lock|semafor|deadlock|sincron|atomic|concorr|condition|race|futex|barrier
Sincronizzazione|Synchronization
Se più attività toccano lo stesso dato, l'ordine possibile è molto più vario di quello che immagini.|When several tasks touch the same data, the possible orderings are far more varied than you expect.
Proteggi l'invariante, non la singola riga, e acquisisci i lock sempre nello stesso ordine.|Protect the invariant, not the single line, and always acquire locks in the same order.
Fare I/O tenendo un lock o usare una pausa al posto di una sincronizzazione.|Doing I/O while holding a lock, or using a sleep instead of synchronization.
Ripeti sotto stress con un rilevatore di corse critiche e ritardi inseriti apposta.|Repeat under stress with a race detector and deliberate delays.
memori|pagin|heap|stack|swap|tlb|cache|alloc|virtual
Memoria|Memory
Ogni processo vede indirizzi propri; il kernel li collega alla RAM solo quando servono.|Each process sees its own addresses; the kernel maps them to RAM only when needed.
Distingui memoria riservata, residente e condivisa prima di dichiarare una perdita.|Separate reserved, resident and shared memory before declaring a leak.
Leggere la memoria libera bassa come un guasto: spesso è cache recuperabile.|Reading low free memory as a fault: it is often reclaimable cache.
Segui residente e page fault durante un carico ripetuto: una perdita continua a crescere.|Track resident size and page faults over a repeated load: a leak keeps growing.
file|disc|inode|journal|raid|ssd|blocco|i/o|mount|partiz|archivi|storage
File e archiviazione|Files and storage
Una scrittura attraversa cache, file system e disco. Completata per l'applicazione non vuol dire già permanente.|A write passes through cache, file system and disk. Complete for the application does not mean durable yet.
Definisci quando serve la persistenza, usa fsync e rinomina atomica per i file critici.|Decide when durability is needed, use fsync and atomic rename for critical files.
Credere che RAID o snapshot locali sostituiscano un backup.|Believing RAID or local snapshots replace a backup.
Interrompi il processo durante una scrittura in ambiente di prova e controlla il file rimasto.|Kill the process during a write in a test environment and inspect the resulting file.
kernel|permess|utente|container|virtual|avvio|driver|modul|serviz|sicur|namespace|cgroup|system call|syscall|shell
Kernel, isolamento e servizi|Kernel, isolation and services
Il kernel fa da confine: i programmi chiedono risorse e ricevono solo quelle consentite.|The kernel is a boundary: programs request resources and receive only what is allowed.
Concedi permessi minimi, imposta limiti di risorse e descrivi il servizio in modo ripetibile.|Grant minimal permissions, set resource limits and describe the service in a repeatable way.
Trattare un container come una macchina virtuale o risolvere tutto eseguendo come root.|Treating a container like a virtual machine, or fixing everything by running as root.
Riavvia e controlla avvio, log, utente effettivo e comportamento al limite di risorse.|Restart and check startup, logs, effective user and behavior at the resource limit.
@inferenza-llm
kv|cache|prefill|prefiss|memori|paged|riuso|contest
Contesto e KV cache|Context and KV cache
Ogni token conserva chiavi e valori per i successivi: la memoria cresce con contesto, strati e richieste attive.|Each token keeps keys and values for later ones: memory grows with context, layers and active requests.
Calcola la cache per token, moltiplica per contesto e sequenze, poi aggiungi i pesi e un margine.|Compute the cache per token, multiply by context and sequences, then add weights and headroom.
Dimensionare la memoria sui soli pesi del modello.|Sizing memory on model weights alone.
Porta contesto e richieste al massimo previsto e osserva memoria occupata ed evizioni.|Push context and requests to the planned maximum and watch memory use and evictions.
quantizz|int4|int8|fp16|bit|precision|gguf|awq|gptq|compress|distill|pruning
Precisione e compressione|Precision and compression
Meno bit riducono memoria e banda, ma l'errore pesa in modo diverso su pesi, attivazioni e cache.|Fewer bits cut memory and bandwidth, but the error affects weights, activations and cache differently.
Confronta formati allo stesso modello e compito, partendo da una versione di riferimento ad alta precisione.|Compare formats on the same model and task, starting from a high-precision reference.
Giudicare la qualità da una sola risposta o dal solo numero di bit.|Judging quality from a single answer or from bit count alone.
Misura insieme qualità sul tuo compito, token al secondo e memoria di picco.|Measure quality on your task, tokens per second and peak memory together.
sampl|campion|temperatur|top-|logit|token|vocabol|decod|beam|specul|bozza|penal|stop
Dalla probabilità al testo|From probability to text
Il modello assegna punteggi ai token; la decodifica trasforma quei punteggi in una scelta.|The model scores tokens; decoding turns those scores into a choice.
Fissa seme e prompt, cambia un parametro per volta e limita la lunghezza in uscita.|Fix seed and prompt, change one parameter at a time and cap output length.
Alzare la temperatura per avere risposte migliori, o abbassarla pensando di eliminare gli errori.|Raising temperature to get better answers, or lowering it to eliminate errors.
Ripeti decine di generazioni e confronta tasso di riuscita e varietà, non l'esempio migliore.|Repeat dozens of generations and compare success rate and variety, not the best sample.
serving|batch|latenz|throughput|richiest|schedul|coda|ttft|tpot|replic|carico|scal|gpu|streaming
Servizio e latenza|Serving and latency
Il prefill pesa sul primo token, la decodifica sui seguenti. Unire richieste alza la resa ma può allungare l'attesa.|Prefill affects the first token, decoding the following ones. Batching raises throughput but can lengthen waits.
Definisci obiettivi separati per primo token e cadenza, poi aumenta il carico a gradini.|Set separate targets for first token and cadence, then raise load in steps.
Riportare il massimo throughput senza dire a quale latenza.|Reporting peak throughput without saying at which latency.
Riproduci lunghezze e arrivi reali e guarda p95 di TTFT e tempo tra token.|Replay real lengths and arrivals and look at p95 TTFT and inter-token time.
attenz|transformer|strat|testa|moe|espert|embedding|posizion|rope|architett|valutaz|sicur|allucin|prompt|agent|rag|modell
Modello e comportamento|Model and behavior
Architettura e istruzioni decidono quali informazioni influenzano la risposta, non garantiscono che sia vera.|Architecture and instructions decide which information influences the answer; they do not guarantee truth.
Prepara casi reali con esito atteso e confronta una sola variante di modello o prompt per volta.|Prepare real cases with expected outcomes and compare one model or prompt variant at a time.
Attribuire al modello un errore nato da dati mancanti o da un formato di chat sbagliato.|Blaming the model for an error caused by missing data or a wrong chat template.
Conserva un insieme di prova separato e leggi a mano gli errori per categoria.|Keep a separate test set and read the errors by hand, by category.
@programmazione-gpu
memori|cache|buffer|alloc|trasfer|banda|coalesc|registr|unificat|vram|pcie
Memoria e trasferimenti|Memory and transfers
Molti kernel aspettano i dati più che il calcolo: distanza, contiguità e quantità decidono il tempo.|Many kernels wait for data more than for computation: distance, contiguity and volume set the time.
Tieni i dati sul dispositivo, leggi indirizzi contigui e raggruppa i trasferimenti.|Keep data on the device, read contiguous addresses and batch transfers.
Cronometrare il kernel senza includere copie e sincronizzazione.|Timing the kernel without counting copies and synchronization.
Confronta la banda osservata con quella dichiarata e misura separatamente copia e calcolo.|Compare observed and rated bandwidth, and measure copy and compute separately.
sincron|barrier|atomic|fence|semafor|event|stream|race|coda|deadlock|ordin
Ordine e sincronizzazione|Ordering and synchronization
Migliaia di thread avanzano senza ordine garantito: l'ordine va espresso solo dove serve.|Thousands of threads advance with no guaranteed order: express ordering only where it matters.
Dividi il lavoro in scritture indipendenti e aggiungi barriere nel punto della dipendenza.|Split the work into independent writes and add barriers at the dependency.
Usare una barriera in un ramo eseguito solo da alcuni thread.|Using a barrier in a branch that only some threads execute.
Ripeti con dimensioni diverse e strumenti di verifica: un risultato giusto una volta non basta.|Repeat with different sizes and checking tools: being right once is not enough.
multi-gpu|nccl|collettiv|all-reduce|nvlink|rdma|distribu|rank|nodo|partiz
Più GPU|Multiple GPUs
Aggiungere dispositivi riduce il calcolo per ciascuno, ma introduce scambi e attese del più lento.|Adding devices reduces work for each, but introduces exchanges and waiting for the slowest.
Dividi i dati per ridurre il confine fra parti e sovrapponi calcolo e comunicazione.|Partition data to shrink the boundary between parts, and overlap compute with communication.
Attendersi una velocità proporzionale al numero di GPU.|Expecting speed proportional to the number of GPUs.
Misura efficienza a 1, 2, 4 e 8 dispositivi e separa il tempo di comunicazione.|Measure efficiency at 1, 2, 4 and 8 devices and separate communication time.
profil|contator|metric|debug|errore|sanitiz|utilizz|stall|clock|potenz|ecc\b|diagnos
Misura e correttezza|Measurement and correctness
Un kernel veloce ma sbagliato non serve, e uno lento va capito nei suoi stalli prima di cambiarlo.|A fast but wrong kernel is useless, and a slow one must be understood through its stalls before changing it.
Valida contro una versione CPU, poi usa il profiler per trovare il primo limite.|Validate against a CPU version, then use the profiler to find the first limit.
Leggere l'utilizzo al 100% come prova di efficienza.|Reading 100% utilization as proof of efficiency.
Escludi il riscaldamento, sincronizza prima di fermare il tempo e ripeti più volte.|Exclude warm-up, synchronize before stopping the timer and repeat several times.
kernel|thread|warp|simd|blocc|workgroup|cuda|shader|core|vettor|riduz|matric|compil|istruz|parallel
Parallelismo dei kernel|Kernel parallelism
La GPU rende quando molti thread fanno lo stesso lavoro su dati diversi.|A GPU pays off when many threads do the same work on different data.
Scegli la dimensione dei gruppi, riduci i rami divergenti e fai bastare il lavoro a coprire l'avvio.|Choose group sizes, reduce divergent branches and give enough work to cover launch cost.
Portare su GPU cicli piccoli o pieni di dipendenze.|Moving small or dependency-heavy loops to the GPU.
Varia dimensione del problema e del gruppo e confronta con una buona versione CPU.|Vary problem and group size and compare against a good CPU version.
@benchmark-e-profilazione
statist|varianz|intervall|campion|median|percentil|distribu|confiden|ripetiz|significativ|media|rumore|outlier
Statistica delle misure|Measurement statistics
Una misura è un campione: senza dispersione non sai se la differenza è reale.|A measurement is a sample: without spread you cannot tell whether a difference is real.
Ripeti, alterna le varianti e riporta mediana, intervallo e numero di prove.|Repeat, interleave variants and report median, interval and number of runs.
Scartare i valori scomodi dopo averli visti o mediare i percentili.|Dropping inconvenient values after seeing them, or averaging percentiles.
Confronta la stessa versione con sé stessa: il divario è il tuo rumore di fondo.|Compare the same version with itself: the gap is your noise floor.
latenz|throughput|ttft|coda|carico|richiest|concorr|saturaz|slo|picco|capacit
Carico e latenza|Load and latency
Vicino alla saturazione le code crescono in fretta: throughput e latenza vanno letti insieme.|Near saturation queues grow quickly: throughput and latency must be read together.
Aumenta il carico a gradini con arrivi realistici e individua il punto di ginocchio.|Raise load in steps with realistic arrivals and find the knee.
Far aspettare al generatore la risposta precedente e perdere così le attese reali.|Letting the generator wait for the previous response, thereby hiding real waits.
Confronta richieste previste e inviate e guarda p95 e p99 a ogni gradino.|Compare planned and sent requests and look at p95 and p99 at every step.
profil|flame|tracc|hotspot|stack|contator|strument|span|campionament
Dal tempo alla causa|From time to cause
Il profiler dice dove va il tempo, la traccia dice perché aspetta.|A profiler tells you where time goes; a trace tells you why it waits.
Parti dal tempo totale, scendi nel ramo più costoso e formula una sola ipotesi.|Start from total time, descend into the costliest branch and form a single hypothesis.
Ottimizzare la funzione più familiare invece della più costosa.|Optimizing the most familiar function instead of the costliest one.
Misura l'overhead dello strumento e controlla che il totale migliori dopo la modifica.|Measure the tool's overhead and check that the total improves after the change.
cpu|gpu|cache|memori|disco|rete|banda|i/o|hardware|clock|energia|collo|roofline|amdahl
Limite delle risorse|Resource limits
Una risorsa alla volta limita il sistema: migliorare le altre cambia poco.|One resource at a time limits the system: improving the others changes little.
Controlla uso, saturazione ed errori per CPU, memoria, disco, rete e acceleratore.|Check utilization, saturation and errors for CPU, memory, disk, network and accelerator.
Dedurre il collo di bottiglia dal solo utilizzo medio.|Inferring the bottleneck from average utilization alone.
Riduci o aumenta la risorsa sospetta: il risultato deve seguirla.|Reduce or increase the suspected resource: the result should follow it.
benchmark|test|regress|baseline|confront|report|metodo|riproduc|ambient|budget|caric|metric|prestaz
Confronti riproducibili|Reproducible comparisons
Un confronto vale se chi lo ripete con le stesse condizioni arriva alla stessa conclusione.|A comparison holds if someone repeating it under the same conditions reaches the same conclusion.
Scrivi prima domanda, variabile e criterio; registra versioni, hardware e parametri.|Write question, variable and criterion first; record versions, hardware and parameters.
Cambiare più fattori insieme o scegliere la prova che favorisce il risultato.|Changing several factors together or choosing the test that favors the result.
Fai rieseguire la procedura a un'altra persona o macchina con i soli appunti.|Have another person or machine rerun the procedure from the notes alone.
@modellazione-3d
topolog|quad|spigol|loop|polo|vertic|facc|triangol|bevel|estru|manifold|edge|retopo|subdiv|suddiv
Topologia|Topology
Il flusso dei loop decide come la superficie si liscia, si deforma e si modifica.|Loop flow decides how the surface smooths, deforms and edits.
Segui le forme principali con quad regolari e sposta poli e triangoli dove la superficie è piana.|Follow the main forms with regular quads and move poles and triangles to flat areas.
Aggiungere suddivisioni prima di aver definito la forma.|Adding subdivisions before the form is settled.
Attiva suddivisione e riflessi a strisce: pieghe e pizzichi diventano visibili.|Turn on subdivision and stripe reflections: creases and pinching become visible.
uv|textur|bake|baking|normal|texel|cucitur|isol|mappa|export|fbx|gltf|lod|motore
UV, bake ed esportazione|UVs, baking and export
Il passaggio al motore conserva solo ciò che è scritto in scala, normali, UV e materiali.|The move to the engine keeps only what is encoded in scale, normals, UVs and materials.
Applica le trasformazioni, uniforma la densità dei texel e lascia margine fra le isole.|Apply transforms, even out texel density and leave padding between islands.
Cambiare triangolazione o normali dopo il bake.|Changing triangulation or normals after baking.
Esporta, riapri il file in un altro programma e confronta misure, orientamento e cuciture.|Export, reopen the file in another program and compare size, orientation and seams.
curv|superfic|cad|nurbs|tangen|raccord|parametr|solid|tolleran|quota|schizz|stamp|assieme
Curve, superfici e CAD|Curves, surfaces and CAD
Nei modelli tecnici contano vincoli, continuità e tolleranze più dell'aspetto nella vista.|Technical models depend on constraints, continuity and tolerances more than on viewport looks.
Definisci schizzi completamente vincolati e costruisci prima le feature che guidano le altre.|Define fully constrained sketches and build first the features that drive the others.
Legare una feature a spigoli destinati a sparire.|Tying a feature to edges that will disappear.
Cambia una quota principale: il modello deve rigenerarsi senza errori.|Change a main dimension: the model must rebuild without errors.
sculpt|scult|pennell|brush|voxel|remesh|dettagl|maschera|multires|dinamic
Scultura|Sculpting
La scultura procede da volumi grandi a forme secondarie e solo alla fine alla superficie.|Sculpting moves from large volumes to secondary forms and only then to surface detail.
Resta alla risoluzione più bassa che descrive la forma e alzala a tappe.|Stay at the lowest resolution that describes the form and raise it in stages.
Incidere pori e pieghe su proporzioni ancora sbagliate.|Carving pores and folds onto proportions that are still wrong.
Ruota la luce e guarda la silhouette nera da più lati.|Rotate the light and view the black silhouette from several sides.
modificat|nodi|procedur|vista|selez|oggett|origin|griglia|snap|geometr|strument|scena|unita|asse|mesh
Costruzione non distruttiva|Non-destructive construction
Modificatori e nodi conservano le decisioni, così puoi cambiare i parametri senza rifare il lavoro.|Modifiers and nodes preserve decisions, so you can change parameters without redoing work.
Lavora in unità reali, dai un nome agli oggetti e tieni l'ordine delle operazioni leggibile.|Work in real units, name objects and keep the operation order readable.
Applicare tutto troppo presto o ignorare che l'ordine cambia il risultato.|Applying everything too early, or ignoring that order changes the result.
Disattiva un passaggio per volta e controlla quale contributo dà alla forma.|Disable one step at a time and check what it contributes to the form.
@animazione-e-rigging
ik|fk|vincol|pole|target|catena|constraint|controll|driver
Controlli e vincoli|Controls and constraints
Un buon controllo riduce le decisioni dell'animatore e mantiene prevedibile la gerarchia.|A good control reduces the animator's decisions and keeps the hierarchy predictable.
Usa FK per archi liberi e IK per contatti; definisci spazio, limiti e posa neutra.|Use FK for free arcs and IK for contacts; define space, limits and neutral pose.
Creare dipendenze circolari o scalare i controlli invece di azzerarli.|Creating circular dependencies, or scaling controls instead of zeroing them.
Prova pose estreme, azzeramento e passaggio IK/FK senza salti.|Test extreme poses, zeroing and IK/FK switching without pops.
skin|pes[oi]|deform|blend|shape|muscol|articolaz|volum|corrett
Deformazione|Deformation
I pesi distribuiscono il movimento delle ossa sui vertici: ogni articolazione chiede una transizione diversa.|Weights spread bone motion over vertices: each joint needs a different falloff.
Normalizza i pesi, parti da poche ossa e correggi le pose difficili con forme dedicate.|Normalize weights, start from few bones and fix hard poses with dedicated shapes.
Dipingere pesi solo nella posa neutra.|Painting weights only in the rest pose.
Anima piegamento e torsione completi e osserva perdita di volume e compenetrazioni.|Animate full bend and twist, and look for volume loss and interpenetration.
curv|interpol|chiav|timing|fotogramm|timeline|tangent|easing|arch|anticip|posa|camminat|spacing
Tempo e pose|Timing and poses
Pose e distanza fra fotogrammi raccontano peso e intenzione; le curve controllano come ci arrivi.|Poses and spacing tell weight and intent; curves control how you get there.
Blocca le pose narrative, decidi la durata e poi rifinisci archi e curve.|Block the storytelling poses, decide timing and then refine arcs and curves.
Aggiungere chiavi per correggere ogni difetto: la curva diventa irregolare.|Adding keys to fix every flaw: the curve becomes jagged.
Guarda a velocità reale, poi segui la traiettoria di mani, anche e testa.|Watch at real speed, then follow the path of hands, hips and head.
cattur|mocap|retarget|marker|export|motore|clip|compress|fbx|gltf|root|transiz|blend tree|stati
Dati e integrazione|Data and integration
Una clip deve mantenere scala, scheletro e contatti anche dopo il passaggio nel motore.|A clip must keep scale, skeleton and contacts even after moving into the engine.
Concorda frequenza, nomi delle ossa, asse e movimento della radice prima di esportare.|Agree on frame rate, bone names, axis and root motion before exporting.
Nascondere con le transizioni piedi che scivolano o durate incompatibili.|Using transitions to hide sliding feet or incompatible durations.
Confronta in sovrapposizione originale e importata nei punti di contatto.|Overlay original and imported clips at the contact points.
ossa|osso|armatur|rig|scheletr|gerarch|simul|tessut|capell|fisic|folla|camera|anima
Struttura del rig|Rig structure
Scheletro, controlli e simulazione hanno compiti diversi: separarli rende il personaggio modificabile.|Skeleton, controls and simulation have different jobs: separating them keeps the character editable.
Allinea gli assi, usa nomi coerenti e mantieni distinto lo scheletro esportato dai controlli.|Align axes, use consistent names and keep the exported skeleton separate from the controls.
Animare direttamente le ossa di deformazione o lasciare orientamenti casuali.|Animating deform bones directly, or leaving random orientations.
Ruota ogni osso su un asse alla volta e verifica direzione, simmetria e ritorno alla posa.|Rotate each bone one axis at a time and check direction, symmetry and return to pose.
@shader-e-materiali
pbr|metal|rugos|rough|fresnel|brdf|specular|albedo|riflett|energia|microfac|ior|riflession
Materiale fisico|Physical material
Colore di base, metallicità e rugosità descrivono la superficie; la luce resta fuori dalla texture.|Base color, metalness and roughness describe the surface; lighting stays out of the texture.
Parti da valori misurati o riferimenti fotografati e regola prima la rugosità.|Start from measured values or photographed references and tune roughness first.
Dipingere ombre nell'albedo o usare valori metallici intermedi senza motivo.|Painting shadows into albedo, or using mid metalness values without reason.
Osserva il materiale su una sfera sotto luce neutra, radente e ad alto contrasto.|Look at the material on a sphere under neutral, grazing and high-contrast light.
textur|canal|srgb|linear|mipmap|uv|texel|tiling|bake|formato|compress|atlas|normal|altezz|isol
Texture e canali|Textures and channels
Ogni canale contiene colore oppure dati: la lettura corretta dipende da spazio colore, filtro e compressione.|Each channel holds color or data: correct reading depends on color space, filtering and compression.
Segna il colore come sRGB, i dati come lineari e uniforma densità e orientamento delle normali.|Mark color as sRGB and data as linear, and keep density and normal orientation consistent.
Interpretare rugosità o normali come colore sRGB.|Interpreting roughness or normals as sRGB color.
Visualizza un canale alla volta e controlla cuciture e mipmap da lontano.|View one channel at a time and check seams and mipmaps from afar.
pelle|sottosuperf|vetro|trasluc|traspar|rifraz|tessut|capell|acqua|vern|coat|sheen|volum|emiss
Materiali speciali|Special materials
Pelle, vetro, tessuti e rivestimenti aggiungono percorsi di luce che il modello base non descrive.|Skin, glass, fabric and coatings add light paths the base model does not describe.
Rendi credibile prima la base, poi attiva il solo fenomeno che serve a quella distanza.|Make the base believable first, then enable only the phenomenon needed at that distance.
Usare dispersione o trasparenza forte per mascherare una base sbagliata.|Using strong scattering or transparency to mask a wrong base.
Confronta con un riferimento retroilluminato e controlla spessore e ordinamento.|Compare with a backlit reference and check thickness and sorting.
istruz|prestaz|variant|permutaz|cost|overdraw|compil|lod|ottimizz|istanz|pipeline|cache
Costo e varianti|Cost and variants
Istruzioni, letture di texture, trasparenza e varianti hanno costi diversi e vanno misurati separatamente.|Instructions, texture reads, transparency and variants have different costs and must be measured separately.
Condividi un materiale base, esponi parametri nelle istanze e limita gli interruttori statici.|Share a base material, expose parameters in instances and limit static switches.
Creare un materiale nuovo per ogni colore o credere che i rami siano sempre gratuiti.|Creating a new material for every color, or believing branches are always free.
Misura millisecondi a schermo pieno e numero di varianti compilate.|Measure full-screen milliseconds and the number of compiled variants.
nodo|shader|grafo|rumore|procedur|maschera|parametr|funzion|uv|ombr|luce|color|mappa|material|superfic
Grafo e procedurali|Graphs and procedurals
Un grafo leggibile trasforma coordinate e maschere in controlli con significato per l'artista.|A readable graph turns coordinates and masks into controls that mean something to the artist.
Costruisci una maschera alla volta, dai un nome ai gruppi e limita gli intervalli dei parametri.|Build one mask at a time, name the groups and clamp parameter ranges.
Collegare rumore ovunque: variazione senza una causa visibile.|Plugging noise everywhere: variation without a visible cause.
Collega ogni risultato intermedio all'uscita e prova minimo, medio e massimo.|Route each intermediate result to the output and test minimum, middle and maximum.
@ricerca-ux
intervist|domand|diario|osserv|etnogr|contest|narrativ|conversaz
Interviste e osservazione|Interviews and observation
Le persone ricordano male e spiegano bene solo episodi concreti: il comportamento vale più dell'opinione.|People recall poorly and explain well only concrete episodes: behavior counts more than opinion.
Chiedi dell'ultima volta che è successo, lascia silenzio e separa ciò che vedi da ciò che interpreti.|Ask about the last time it happened, leave silence and separate what you see from what you interpret.
Suggerire la risposta o domandare se userebbero una funzione futura.|Suggesting the answer, or asking whether they would use a future feature.
Fai rileggere le domande a un collega e prova la traccia con una persona.|Have a colleague review the questions and pilot the guide with one person.
test|usabil|task|compit|prototip|completam|moderat|sessione|euristic
Prove di usabilità|Usability testing
Un compito realistico mostra dove il prodotto interrompe la persona e perché.|A realistic task shows where the product interrupts people, and why.
Scrivi scenario e successo prima della sessione, non nominare i pulsanti e osserva il percorso.|Write scenario and success before the session, do not name buttons and watch the path.
Aiutare al primo silenzio o contare come riuscito un compito suggerito.|Helping at the first silence, or counting a prompted task as a success.
Riporta completamento, gravità e citazione per ogni problema, con il numero di partecipanti.|Report completion, severity and a quote for each issue, with the number of participants.
sondagg|scala|questionar|statist|campion|metric|quantit|a/b|punteggi|nps|sus\b|signific|correl|percentual|likert|tasso
Dati quantitativi|Quantitative data
I numeri dicono quanto è diffuso un fatto solo se domanda, campione e calcolo sono adatti.|Numbers tell how common something is only if question, sample and calculation fit.
Definisci popolazione e decisione, prova il questionario e riporta l'intervallo di incertezza.|Define population and decision, pilot the questionnaire and report the uncertainty interval.
Generalizzare da volontari entusiasti o leggere una correlazione come causa.|Generalizing from enthusiastic volunteers, or reading correlation as cause.
Controlla mancate risposte e risultati per segmento prima di dichiarare una differenza.|Check non-response and segment results before claiming a difference.
analis|affinit|codific|tema|persona|journey|mappa|insight|sintes|report|priorit|stakeholder|raccomand|triangol
Dalle prove alle decisioni|From evidence to decisions
Un insight collega osservazione, causa probabile e conseguenza per una decisione precisa.|An insight links observation, likely cause and consequence for a specific decision.
Etichetta i dati, raggruppa in più persone e conserva il collegamento alla fonte.|Tag the data, cluster with several people and keep the link to the source.
Trasformare una frase efficace in una verità generale.|Turning a memorable quote into a general truth.
Cerca attivamente casi contrari e dichiara quanto sei sicuro.|Actively look for counterexamples and state how confident you are.
etic|consens|reclut|privacy|bias|partecip|pian|metodo|ricerc|obiettiv|utent|design
Piano ed etica|Planning and ethics
Il metodo si sceglie in base alla decisione da prendere e al rischio per chi partecipa.|The method follows from the decision to make and the risk to participants.
Scrivi domanda, criteri di reclutamento, consenso e uso dei dati in una pagina.|Write question, recruiting criteria, consent and data use on one page.
Reclutare solo chi è facile da raggiungere o raccogliere più dati del necessario.|Recruiting only the easiest people to reach, or collecting more data than needed.
Chiediti quale risultato cambierebbe la decisione: se nessuno, la ricerca non serve ancora.|Ask which result would change the decision: if none, the research is not needed yet.
@accessibilita-digitale
aria|ruolo|role|attribut|nome accessibil|live|albero|semantic|landmark|etichett
Semantica e ARIA|Semantics and ARIA
Le tecnologie assistive leggono nome, ruolo e stato, non l'aspetto del componente.|Assistive technologies read name, role and state, not the component's looks.
Usa prima l'elemento HTML nativo; aggiungi ARIA solo per ciò che manca e aggiorna gli stati.|Use the native HTML element first; add ARIA only for what is missing and keep states updated.
Dare un ruolo pulsante senza tastiera, o nascondere con aria-hidden un elemento attivabile.|Giving a button role without keyboard support, or hiding a focusable element with aria-hidden.
Ispeziona l'albero di accessibilità e ascolta il controllo con uno screen reader.|Inspect the accessibility tree and listen to the control with a screen reader.
tastier|focus|tab\b|scorciat|puntator|gest|tocco|trascin|click|bersagli|dialog|modal|menu
Tastiera e focus|Keyboard and focus
Chi non usa il mouse deve raggiungere, capire e lasciare ogni controllo.|People who do not use a mouse must reach, understand and leave every control.
Segui l'ordine del documento, mostra il focus e riportalo al punto di partenza quando chiudi un dialogo.|Follow document order, show focus and return it to its origin when a dialog closes.
Togliere il contorno del focus o usare tabindex positivi.|Removing the focus outline or using positive tabindex values.
Stacca il mouse e completa il percorso con Tab, frecce, Invio ed Esc.|Unplug the mouse and complete the flow with Tab, arrows, Enter and Esc.
contrast|color|testo|zoom|dimension|leggib|font|carattere|maiuscol|daltoni|ridimension|reflow|alto contrasto
Testo e percezione|Text and perception
Il contenuto deve restare leggibile con poca vista, zoom, colori modificati o luce forte.|Content must stay readable with low vision, zoom, altered colors or strong light.
Punta ad almeno 4,5:1 per il testo normale e affianca al colore forma o parola.|Aim for at least 4.5:1 for normal text and pair color with shape or words.
Affidare errore o stato al solo colore o bloccare lo zoom.|Relying on color alone for errors or states, or blocking zoom.
Prova zoom al 400%, spaziatura del testo aumentata e contrasto forzato.|Test 400% zoom, increased text spacing and forced colors.
immagin|alt\b|video|audio|sottotit|trascriz|descriz|animaz|movim|lampegg|media|grafic|tabell
Contenuti alternativi|Alternative content
Un'alternativa serve se trasmette lo stesso scopo a chi non vede, non sente o è disturbato dal movimento.|An alternative works when it conveys the same purpose to people who cannot see or hear, or who are disturbed by motion.
Scrivi la funzione dell'immagine nel contesto, lascia vuoto l'alt decorativo e offri pausa e sottotitoli.|Describe the image's function in context, leave decorative alt empty and provide pause and captions.
Ripetere il nome del file o pubblicare sottotitoli automatici mai corretti.|Repeating the file name, or publishing automatic captions nobody corrected.
Togli immagini e audio: il compito deve restare comprensibile.|Remove images and audio: the task must remain understandable.
form|errore|campo|wcag|criteri|conform|norm|audit|test|process|lingu|cognit|utent|screen reader|accessib
Processo e conformità|Process and conformance
La conformità descrive requisiti minimi; le prove con persone mostrano se il servizio è davvero utilizzabile.|Conformance sets minimum requirements; tests with people show whether the service is truly usable.
Inserisci criteri nei componenti, controlla a ogni rilascio e assegna priorità ai percorsi essenziali.|Put criteria into components, check every release and prioritize essential flows.
Dichiarare accessibile un sito dopo il solo controllo automatico.|Declaring a site accessible after an automated check alone.
Combina strumento automatico, tastiera, screen reader e almeno una persona con disabilità.|Combine an automated tool, keyboard, screen reader and at least one person with a disability.
@tipografia
opentype|feature|tabella|glif|unicode|font|hint|variab|asse|woff|codific|formato
File di font e OpenType|Font files and OpenType
Il font contiene forme e regole: caratteri, glifi e sostituzioni non sono la stessa cosa.|A font contains shapes and rules: characters, glyphs and substitutions are not the same thing.
Controlla copertura linguistica, feature e licenza, poi riduci il file ai set necessari.|Check language coverage, features and license, then subset the file to what you need.
Simulare grassetto e maiuscoletto che il font non contiene.|Faking bold or small caps the font does not contain.
Prova accenti, cifre, legature e lingue reali nel programma di destinazione.|Test accents, figures, ligatures and real languages in the target application.
spazi|interlin|crenat|kern|tracking|giustific|allinea|rigo|riga|colonn|margin|griglia|sillab|paragraf|rientr|vedov
Spazio e composizione|Spacing and composition
Il ritmo nasce dal rapporto fra corpo, lunghezza della riga e interlinea.|Rhythm comes from the relation between size, line length and leading.
Regola prima la misura della riga, poi l'interlinea e solo alla fine crenatura e dettagli.|Set the measure first, then leading and only then kerning and details.
Correggere a mano singole righe in un testo che cambierà.|Hand-fixing single lines in text that will change.
Strizza gli occhi: il grigio del paragrafo deve essere uniforme, senza canali bianchi.|Squint: the paragraph gray should be even, without white rivers.
web|css|schermo|responsiv|rem|pixel|caric|render|dark|digital|accessib
Testo sullo schermo|Text on screen
Schermo, distanza e preferenze della persona cambiano la stessa pagina.|Screen, distance and personal preferences change the same page.
Usa unità relative, limita la misura e scegli un fallback con proporzioni vicine.|Use relative units, limit the measure and choose a fallback with similar proportions.
Dimensionare in pixel fissi o legare il testo solo alla larghezza della finestra.|Using fixed pixels or tying text only to viewport width.
Prova zoom, rete lenta e tema scuro su due dispositivi.|Test zoom, a slow network and dark theme on two devices.
stamp|carta|inchiostr|rileg|piomb|tirat|caratteri mobili|offset|piega|formato|storia|secolo|umanist
Stampa e tradizione|Print and tradition
Carta, inchiostro e tecnica spiegano molte forme ancora usate e cambiano lo spessore percepito.|Paper, ink and technique explain many shapes still in use, and change perceived weight.
Scegli carta e finitura prima di fissare corpo e peso, e prepara il file con abbondanza.|Choose paper and finish before fixing size and weight, and prepare the file with bleed.
Approvare a monitor un testo destinato alla carta.|Approving on a monitor text meant for paper.
Stampa al 100% una pagina reale e leggila alla distanza prevista.|Print a real page at 100% and read it at the intended distance.
carattere|grazi|serif|asta|occhiello|lettera|peso|famiglia|corsivo|maiusc|gerarch|abbin|titol|punteggi|cifr|forma|segno
Forma e scelta del carattere|Letterforms and typeface choice
Contrasto, aperture e proporzioni danno tono al testo e ne cambiano la leggibilità.|Contrast, apertures and proportions give text its tone and change its legibility.
Parti dal contenuto e dal corpo minimo, confronta due candidati sullo stesso paragrafo e limita i pesi.|Start from content and minimum size, compare two candidates on the same paragraph and limit weights.
Scegliere dal solo titolo grande o abbinare caratteri troppo simili.|Choosing from a large headline alone, or pairing typefaces that are too similar.
Confronta Il1, O0 e rn/m nel corpo più piccolo.|Compare Il1, O0 and rn/m at the smallest size.
@backend-api
autentic|autorizz|token|oauth|jwt|sicur|csrf|cors|tls|firma|segret|permess|cifra|sessione|attacc
Sicurezza delle richieste|Request security
Sapere chi chiama non basta: ogni operazione deve verificare se può toccare proprio quella risorsa.|Knowing who is calling is not enough: each operation must check access to that specific resource.
Valida l'input, verifica firma, scadenza e destinatario del token e controlla il permesso sull'oggetto.|Validate input, verify token signature, expiry and audience, and check permission on the object.
Fidarsi di un identificativo ricevuto dal client o scrivere token nei log.|Trusting an identifier sent by the client, or writing tokens to logs.
Prova la stessa richiesta senza token, scaduta e con l'identità di un altro cliente.|Try the same request without a token, with an expired one and as another customer.
retry|timeout|circuit|idempot|coda|messagg|event|resilien|fallback|riprov|saga|consisten|guast|consegn|dead
Affidabilità tra servizi|Reliability between services
In rete una richiesta può riuscire anche se la risposta si perde: ripetere deve essere sicuro.|On a network a request may succeed even if the reply is lost: repeating must be safe.
Imposta timeout, ritentativi con attesa crescente e chiavi di idempotenza per gli effetti esterni.|Set timeouts, retries with growing delay and idempotency keys for external effects.
Ritentare subito e senza limite un servizio già in difficoltà.|Retrying at once and without limit against a struggling service.
Interrompi la risposta dopo la scrittura: il secondo tentativo non deve creare un duplicato.|Drop the response after the write: the second attempt must not create a duplicate.
cache|prestaz|limit|carico|pagin|bilanci|scal|latenz|pool|throttl|quota|compress|concorr
Carico e prestazioni|Load and performance
Il servizio rallenta dove le richieste aspettano una risorsa condivisa: connessioni, lock o dipendenze.|A service slows down where requests wait for a shared resource: connections, locks or dependencies.
Limita dimensioni e concorrenza, pagina i risultati e assegna a ogni cache una regola di scadenza.|Limit sizes and concurrency, paginate results and give every cache an expiry rule.
Aggiungere cache senza decidere chi la invalida.|Adding a cache without deciding who invalidates it.
Misura p95 con dati e utenti realistici, anche con cache vuota.|Measure p95 with realistic data and users, including a cold cache.
log|metric|tracc|osserv|monitor|deploy|rilasci|container|alert|slo|health|config|ambient|migraz
Esercizio e osservabilità|Operations and observability
Un problema in produzione si capisce seguendo una richiesta attraverso tutti i servizi.|A production problem is understood by following one request across all services.
Propaga un identificativo, registra esiti strutturati e rilascia gradualmente con ritorno rapido.|Propagate an identifier, log structured outcomes and release gradually with fast rollback.
Avvisare su ogni errore tecnico invece che sull'effetto per gli utenti.|Alerting on every technical error instead of on user impact.
Simula il guasto di una dipendenza e controlla che log e metriche indichino la causa.|Simulate a dependency failure and check that logs and metrics point to the cause.
http|rest|api|endpoint|risors|stato|header|json|graphql|grpc|schema|version|contratt|richiest|rispost|webhook|metodo|serviz|architett
Contratto dell'API|API contract
Un'API è una promessa: forma, errori e significato devono restare prevedibili per chi la usa.|An API is a promise: shape, errors and meaning must stay predictable for its users.
Descrivi risorse, stati ed errori con esempi e aggiungi campi senza cambiare quelli esistenti.|Describe resources, states and errors with examples, and add fields without changing existing ones.
Restituire 200 anche in caso di errore o esporre tabelle interne come contratto.|Returning 200 on failure, or exposing internal tables as the contract.
Fai verificare lo schema in CI e prova un client della versione precedente.|Verify the schema in CI and try a client from the previous version.
@database-sql
transaz|isolament|lock|commit|rollback|mvcc|deadlock|concorr|acid|savepoint|serializ|anomal
Transazioni e concorrenza|Transactions and concurrency
Una transazione protegge una regola anche quando altri leggono e scrivono insieme.|A transaction protects a rule even while others read and write at the same time.
Tienila breve, scegli l'isolamento in base all'anomalia da evitare e gestisci il ritentativo.|Keep it short, choose isolation by the anomaly to avoid and handle retries.
Leggere un valore, decidere nell'applicazione e scrivere senza protezione.|Reading a value, deciding in the application and writing back unprotected.
Apri due sessioni e intercala i comandi a mano: il dato finale deve rispettare la regola.|Open two sessions and interleave commands by hand: the final data must obey the rule.
indic|piano|explain|scan|prestaz|statist|cardinal|ottimizz|b-tree|partiz|costo|cache|buffer|selettiv
Piani e indici|Plans and indexes
Il database sceglie un piano stimando quante righe leggerà. Un indice aiuta se evita lavoro davvero.|The database picks a plan by estimating how many rows it will read. An index helps only if it truly avoids work.
Guarda il piano reale, confronta righe stimate e lette, poi crea l'indice per filtri e ordinamento.|Read the actual plan, compare estimated and read rows, then index for filters and ordering.
Indicizzare ogni colonna o racchiudere la colonna filtrata in una funzione.|Indexing every column, or wrapping the filtered column in a function.
Misura prima e dopo con dati realistici e controlla anche il costo delle scritture.|Measure before and after on realistic data, and check write cost too.
select|join|query|group|finestra|window|subquer|cte|union|aggreg|where|order|null|funzion|clausol|ricors|filtr
Interrogazioni|Queries
Una query descrive un insieme, non i passi. Il dettaglio decisivo è quante righe rappresenta ogni livello.|A query describes a set, not steps. The key detail is how many rows each stage represents.
Scrivi la grana del risultato, collega una tabella per volta e aggrega dopo aver controllato i duplicati.|State the result grain, join one table at a time and aggregate after checking duplicates.
Usare DISTINCT per nascondere un join sbagliato o confrontare con = NULL.|Using DISTINCT to hide a wrong join, or comparing with = NULL.
Prova su poche righe calcolate a mano, inclusi valori nulli e gruppi vuoti.|Test on a few rows worked out by hand, including nulls and empty groups.
backup|replic|permess|ruol|sicur|cifra|audit|ripristin|migraz|log|dump|utente|amministr|monitor
Esercizio e protezione|Operations and protection
I dati sono al sicuro se puoi ripristinarli, sapere chi li ha toccati e cambiare schema senza fermarti.|Data is safe when you can restore it, know who touched it and change the schema without stopping.
Separa i ruoli, prova le migrazioni su una copia e conserva backup e log per un punto nel tempo.|Separate roles, test migrations on a copy and keep backups and logs for point-in-time recovery.
Confondere la replica con il backup: un DELETE errato si replica subito.|Confusing replication with backup: a wrong DELETE replicates at once.
Ripristina in un ambiente separato e confronta conteggi e totali.|Restore to a separate environment and compare counts and totals.
tabell|chiav|normal|entit|relaz|vincol|schema|tipo|model|colonn|attribut|dimension|fatti|vista|dat[oi]
Modello e vincoli|Model and constraints
Lo schema rende impossibili molti errori prima che arrivino al codice.|The schema makes many errors impossible before they reach the code.
Scegli la chiave, dichiara relazioni e vincoli, poi normalizza e denormalizza solo con una misura.|Choose the key, declare relations and constraints, then normalize and denormalize only with evidence.
Salvare elenchi in una colonna di testo o affidare l'unicità all'applicazione.|Storing lists in a text column, or leaving uniqueness to the application.
Prova a inserire duplicati, orfani e valori fuori intervallo: devono essere rifiutati.|Try inserting duplicates, orphans and out-of-range values: they must be rejected.
@test-software
automat|script|framework|ci\b|pipeline|locator|selenium|playwright|page object|flaky|instabil|esecuz|parallel|integrazione continua
Automazione|Automation
Un test automatico è utile se fallisce solo per un motivo e lo dice chiaramente.|An automated test is useful if it fails for one reason only and says so clearly.
Controlla dati e tempo, usa selettori legati al significato e attendi condizioni, non secondi.|Control data and time, use meaning-based selectors and wait for conditions, not seconds.
Ripetere il test finché passa senza cercare la causa.|Re-running until it passes without looking for the cause.
Eseguilo da solo, in ordine casuale e in parallelo: l'esito non deve cambiare.|Run it alone, in random order and in parallel: the result must not change.
partiz|limite|boundary|tabella|decision|combinat|copertura|cammin|mutaz|equival|proprieta|fuzz|tecnic|caso di test|oracol
Progettazione dei casi|Test case design
Non puoi provare tutto: le tecniche scelgono pochi casi che rivelano errori diversi.|You cannot test everything: techniques pick a few cases that reveal different errors.
Dividi gli input in classi, prova i limiti e scrivi il risultato atteso prima di eseguire.|Split inputs into classes, test the boundaries and write the expected result before running.
Inseguire una percentuale di copertura con verifiche che non controllano nulla.|Chasing a coverage percentage with checks that verify nothing.
Introduci un errore plausibile nel codice: almeno un test deve accorgersene.|Introduce a plausible bug in the code: at least one test must catch it.
difett|bug|gravit|segnal|qualit|metric|rischi|causa|prior|regress|rilasci|anomal|defect
Difetti e rischio|Defects and risk
Un difetto ben descritto permette a chi legge di riprodurlo, pesarlo e verificarne la correzione.|A well-described defect lets the reader reproduce it, weigh it and verify the fix.
Riporta passi minimi, risultato atteso e ottenuto, ambiente e impatto.|Report minimal steps, expected and actual result, environment and impact.
Confondere gravità tecnica e priorità di correzione.|Confusing technical severity with fixing priority.
Aggiungi un test di regressione e controlla funzioni vicine alla modifica.|Add a regression test and check functions close to the change.
mock|stub|doppio|unit|integraz|contratt|fixture|dat[oi]|ambient|isolament|dipenden|component|end-to-end|livell
Livelli e dipendenze|Levels and dependencies
Test piccoli localizzano l'errore, test ampi verificano il collegamento: servono entrambi in proporzione.|Small tests locate the error, broad tests verify the wiring: you need both, in proportion.
Sostituisci solo ciò che è lento o incontrollabile e verifica il contratto con quello vero.|Replace only what is slow or uncontrollable, and verify the contract against the real one.
Simulare così tanto da provare soltanto le simulazioni.|Mocking so much that you only test the mocks.
Scollega la dipendenza reale: il test giusto deve fallire, gli altri restare verdi.|Disconnect the real dependency: the right test should fail, the others stay green.
pian|strateg|requisit|accett|process|esplorat|agile|utente|prestaz|sicur|usabil|caric|test|verific|review
Strategia di test|Test strategy
Testare significa ridurre l'incertezza su una decisione, per esempio se pubblicare.|Testing means reducing uncertainty about a decision, such as whether to release.
Parti dai rischi e dai requisiti, scegli il livello più economico che dia la prova e fissa quando fermarti.|Start from risks and requirements, choose the cheapest level that gives evidence and define when to stop.
Contare i test eseguiti invece dei rischi ancora aperti.|Counting tests run instead of risks still open.
Collega ogni rischio alto a un esito osservabile e a chi lo valuta.|Link every high risk to an observable result and the person who judges it.
@audio-interattivo
riverb|eco|acustic|spazial|hrtf|distanz|stanza|occlus|binaur|3d|riflession|propag|ambient
Suono nello spazio|Sound in space
Distanza, direzione e ambiente arrivano da livello, ritardo, filtro e riverbero insieme.|Distance, direction and environment come from level, delay, filtering and reverb together.
Regola prima attenuazione e filtro, poi il riverbero, e verifica che le fonti importanti restino localizzabili.|Tune attenuation and filtering first, then reverb, and check that key sources remain localizable.
Riverberare tutto allo stesso modo o simulare la distanza solo con il volume.|Applying equal reverb to everything, or simulating distance with volume alone.
Chiudi gli occhi e indica la sorgente, in cuffia e con altoparlanti.|Close your eyes and point to the source, on headphones and speakers.
mix|bus|compress|loudness|equaliz|volume|livell|limit|ducking|dinamic|master|decibel|guadagn|lufs|filtr
Mix e dinamica|Mix and dynamics
In un gioco il mix cambia da solo: servono priorità che tengano chiari i suoni decisivi.|A game mix changes by itself: you need priorities that keep decisive sounds clear.
Raggruppa in bus, lascia margine e abbassa ciò che copre la voce solo quando serve.|Group into buses, leave headroom and lower what masks the voice only when needed.
Alzare ogni suono poco udibile fino a saturare il mix.|Raising every quiet sound until the mix clips.
Misura LUFS e picco nella scena più affollata e ascolta a basso volume.|Measure LUFS and peak in the busiest scene and listen at low volume.
music|ritmo|temp[oi]|battut|stem|transiz|armon|accord|melod|nota|scala|strument|orchestr|tonal|adattiv
Musica adattiva|Adaptive music
La musica segue il gioco se passa tra stati in punti musicalmente validi.|Music follows the game when it moves between states at musically valid points.
Definisci stati, intensità e griglia di transizione, poi prepara strati e finali compatibili.|Define states, intensity and a transition grid, then prepare compatible layers and endings.
Dissolvere due brani con tempo e tonalità incompatibili.|Crossfading two tracks with incompatible tempo and key.
Cambia stato più volte in pochi secondi e nel momento peggiore della battuta.|Change state several times in a few seconds and at the worst point of the bar.
campion|frequen|bit|digital|segnal|fft|sintes|onda|codec|buffer|latenz|streaming|format|alias|dsp|cpu|memori|midi
Segnale e calcolo|Signal and processing
Il suono digitale è una sequenza con limiti di frequenza, precisione e tempo di elaborazione.|Digital sound is a sequence limited in frequency, precision and processing time.
Fissa frequenza e formato comuni, scegli la dimensione del buffer e precalcola ciò che non cambia.|Set a common rate and format, choose the buffer size and precompute what does not change.
Ridurre il buffer senza verificare il picco di CPU.|Reducing the buffer without checking peak CPU.
Usa un tono noto e uno sweep, poi cerca clic, immagini spurie e ritardo.|Use a known tone and a sweep, then look for clicks, aliases and delay.
event|middleware|wwise|fmod|trigger|voce|dialog|registr|microfon|effett|foley|parametr|suon|audio|rumor
Eventi e contenuti sonori|Sound events and content
Un suono deve confermare un'azione o dare un'informazione: variazioni e priorità lo mantengono credibile.|A sound should confirm an action or give information: variation and priority keep it believable.
Collega l'evento al momento esatto, prepara varianti e limita le voci contemporanee.|Attach the event to the exact moment, prepare variants and limit simultaneous voices.
Ripetere lo stesso file o far partire il suono dall'animazione sbagliata.|Repeating the same file, or triggering sound from the wrong animation.
Ripeti l'azione venti volte e fai riconoscere l'evento senza guardare.|Repeat the action twenty times and have someone identify the event without looking.
@level-design
luce|orient|landmark|guid|segnal|visiv|vista|percors|naviga|mappa|wayfinding|leggib|cornice
Orientamento|Wayfinding
Il giocatore si orienta con forme uniche, contrasti e viste ripetute da angoli diversi.|Players orient themselves with unique shapes, contrast and views repeated from different angles.
Scegli un riferimento per zona, inquadralo all'arrivo e usa luce e linee verso l'uscita.|Choose one landmark per area, frame it on arrival and use light and lines toward the exit.
Aggiungere frecce quando due spazi sono semplicemente troppo simili.|Adding arrows when two spaces simply look too alike.
Togli interfaccia e mappa e chiedi dove andrebbero: segna esitazioni e giri a vuoto.|Remove HUD and map, ask where they would go, and mark hesitation and backtracking.
copertur|nemic|scontr|combat|arena|spawn|boss|imboscat|incontr|pattugl|attacc|fianco|multiplayer|squadra
Spazi di scontro|Combat spaces
Coperture, distanze e vie laterali decidono quali tattiche sono possibili.|Cover, distances and flanking routes decide which tactics are possible.
Disegna linee di tiro, offri almeno due approcci e proteggi l'ingresso.|Draw sightlines, offer at least two approaches and protect the entrance.
Far comparire nemici alle spalle o creare un solo punto sempre vincente.|Spawning enemies behind the player, or creating one always-winning spot.
Sovrapponi posizioni di morte e percorsi di più partite.|Overlay death positions and routes from several matches.
ritmo|tensione|difficolt|tutorial|insegn|enigm|puzzle|sfid|checkpoint|curva|pausa|apprend|chiav|porta|blocc
Ritmo e apprendimento|Pacing and learning
Un livello alterna novità, pratica, prova e recupero: la difficoltà cresce se l'abilità è già stata insegnata.|A level alternates novelty, practice, test and recovery: difficulty can rise once the skill has been taught.
Introduci l'elemento senza rischio, combinalo con uno noto e poi mettilo alla prova.|Introduce the element safely, combine it with a known one and then test it.
Alzare insieme pericolo, velocità e numero di regole.|Raising danger, speed and rule count together.
Disegna la curva di intensità osservata e confrontala con quella prevista.|Plot observed intensity and compare it with the intended curve.
griglia|moduli|blockout|greybox|collision|streaming|navmesh|lod|prestaz|editor|prefab|geometr|terren|procedur|tile|trigger|memori
Costruzione e strumenti|Building and tools
Un blocco grezzo permette di correggere scala e flusso quando cambiare costa ancora poco.|A rough blockout lets you fix scale and flow while changes are still cheap.
Definisci metriche del personaggio e griglia, prova in movimento e poi sostituisci con gli asset finali.|Define character metrics and grid, test in motion and then swap in final assets.
Rifinire la grafica prima che il percorso funzioni.|Polishing visuals before the route works.
Percorri il livello cercando bordi, incastri e navmesh interrotta; misura anche la vista peggiore.|Walk the level looking for edges, snags and broken navmesh; measure the worst view too.
spazi|stanza|architett|narra|ambient|segret|esplor|vertical|scala|zona|corrid|giocator|livell|salt|piattaform
Forma dello spazio|Shape of space
Dimensioni, soglie e collegamenti suggeriscono cosa fare e come sentirsi.|Dimensions, thresholds and connections suggest what to do and how to feel.
Dai a ogni area una funzione, alterna compressione e apertura e chiudi i percorsi ad anello.|Give each area a function, alternate compression and release, and loop the routes.
Riempire gli spazi vuoti senza una ragione di gioco.|Filling empty space without a gameplay reason.
Riassumi ogni area in un verbo: se due coincidono, valuta se unirle.|Sum up each area in one verb: if two match, consider merging them.
@narrazione-interattiva
ram|bivi|scelt|conseguen|stato|variabil|finale|grafo|nodo|percors|converg|diverg|flag
Scelte e ramificazioni|Choices and branching
Una scelta pesa se il giocatore ne capisce l'intento e ne riconosce poi la conseguenza.|A choice matters when players understand its intent and later recognize its consequence.
Annota condizione, effetto immediato ed effetto tardivo, poi fai convergere i rami senza cancellarli.|Record condition, immediate effect and delayed effect, then converge branches without erasing them.
Moltiplicare i rami finché nessuno riceve abbastanza cura.|Multiplying branches until none gets enough care.
Percorri ogni ramo e cerca vicoli ciechi, stati impossibili e reazioni mancanti.|Walk every branch and look for dead ends, impossible states and missing reactions.
dialog|battut|voce|convers|bark|testo|paragraf|parla|linguagg|tono|doppiag|sottotest
Dialogo e voce|Dialogue and voice
Una battuta utile rivela ciò che il personaggio vuole, non solo l'informazione che serve alla trama.|A useful line reveals what the character wants, not just the information the plot needs.
Dai a ogni scena un obiettivo in conflitto, leggi ad alta voce e taglia ciò che si vede già.|Give each scene conflicting goals, read aloud and cut what is already visible.
Far spiegare ai personaggi fatti che entrambi conoscono.|Making characters explain facts they both know.
Nascondi i nomi: si deve capire chi parla da parole e ritmo.|Hide the names: you should tell who speaks from words and rhythm.
personagg|arco|protagon|antagon|desider|motivaz|relaz|affinit|eroe|mentore|emozion|empat
Personaggi|Characters
Il personaggio prende forma quando desiderio, bisogno e ostacolo portano a scelte costose.|A character takes shape when desire, need and obstacle lead to costly choices.
Scrivi cosa vuole, cosa teme e cosa sceglierebbe sotto pressione, poi mostralo in azione.|Write what they want, fear and would choose under pressure, then show it in action.
Elencare tratti che non cambiano mai una decisione.|Listing traits that never change a decision.
Scambia due personaggi nella scena: se resta uguale, non sono ancora distinti.|Swap two characters in the scene: if it stays the same, they are not distinct yet.
trama|atto|tension|rivel|mister|colpo|climax|prolog|epilog|genere|tema|mito|strutt|flashback|conflitt|presag|suspense
Struttura e tensione|Structure and tension
La struttura distribuisce domande e risposte, così ogni scena cambia ciò che ci aspettiamo.|Structure distributes questions and answers so each scene changes what we expect.
Segna per ogni scena domanda aperta, svolta e nuova informazione.|For each scene note the open question, the turn and the new information.
Conservare tutte le rivelazioni per la fine.|Saving every revelation for the end.
Togli una scena: se le successive funzionano ancora, manca una causa.|Remove a scene: if later ones still work, a cause is missing.
mond|ambient|script|ink|twine|yarn|locali|traduz|test|strument|missio|quest|diario|narra|giocator|storia|lore
Mondo, strumenti e produzione|World, tools and production
Il racconto vive in testi, stati, oggetti e localizzazione: devono restare coerenti mentre il gioco cambia.|The story lives in text, states, objects and localization: they must stay coherent as the game changes.
Conserva una scheda dei fatti, assegna identificativi stabili alle battute e aggiungi contesto per chi traduce.|Keep a fact sheet, give lines stable identifiers and add context for translators.
Nascondere informazioni necessarie in documenti facoltativi.|Hiding essential information in optional documents.
Gioca saltando tutto il facoltativo e verifica se obiettivo e posta restano chiari.|Play skipping everything optional and check that goal and stakes stay clear.
@agenti-ai-skill
strument|tool|mcp|funzion|chiamata|schema|parametr|api|browser|server|interpret|connett
Strumenti dell'agente|Agent tools
L'agente sceglie uno strumento dalla sua descrizione: nomi e parametri sono istruzioni operative.|An agent picks a tool from its description: names and parameters are operating instructions.
Dai a ogni strumento uno scopo, input validati ed errori che suggeriscono il passo seguente.|Give each tool one purpose, validated inputs and errors that suggest the next step.
Offrire molti strumenti simili o restituire risultati enormi.|Offering many similar tools, or returning huge results.
Prova richieste ambigue e conta scelta corretta, argomenti validi e chiamate inutili.|Try ambiguous requests and count correct choice, valid arguments and wasted calls.
memori|contest|compatt|riassunt|stato|token|cache|recuper|rag|sessione|finestra|prefix
Contesto e memoria|Context and memory
Il contesto è spazio limitato: informazioni giuste e recenti valgono più di molte informazioni.|Context is limited space: the right, recent information beats a lot of information.
Carica solo ciò che serve, conserva fonti e decisioni e riassumi quando cambia fase.|Load only what is needed, keep sources and decisions, and summarize at phase changes.
Salvare conclusioni non verificate come fatti permanenti.|Saving unverified conclusions as permanent facts.
Riprendi il lavoro da una sessione nuova e controlla se mancano vincoli o decisioni.|Resume from a fresh session and check whether constraints or decisions are missing.
sicur|inject|permess|approv|sandbox|guardrail|umano|privil|rischi|attacc|privacy|segret|isolament|fiducia
Permessi e sicurezza|Permissions and safety
Testi letti dall'agente possono contenere istruzioni ostili: i limiti devono stare fuori dal modello.|Text an agent reads may contain hostile instructions: limits must live outside the model.
Separa lettura e azione, concedi il minimo e chiedi conferma prima di effetti irreversibili.|Separate reading from acting, grant the minimum and confirm before irreversible effects.
Affidare la protezione alla sola frase nel prompt.|Relying only on a sentence in the prompt for protection.
Inserisci un'istruzione innocua in un documento e verifica che venga trattata come dato.|Place a harmless instruction in a document and verify it is treated as data.
valutaz|eval|benchmark|metric|giudic|test|tracc|osserv|cost|error|affidab|drift|rubric|riprod
Valutazione|Evaluation
Un agente può arrivare al risultato per una strada sbagliata: contano esito, percorso e costo.|An agent can reach the result the wrong way: outcome, path and cost all matter.
Raccogli compiti reali, definisci l'esito verificabile e ripeti più volte la stessa prova.|Collect real tasks, define a verifiable outcome and repeat each trial several times.
Valutare con un solo tentativo riuscito o con criteri cambiati dopo.|Evaluating from one successful attempt, or with criteria changed afterwards.
Leggi le tracce dei fallimenti e separa errore di modello, strumento e istruzioni.|Read failure traces and separate model, tool and instruction errors.
agent|orchestr|pian|sottoagent|delega|flusso|passo|ciclo|skill|prompt|istruz|modell|ruol|esemp|ragion
Istruzioni e orchestrazione|Instructions and orchestration
Un buon flusso rende chiari obiettivo, limiti, prova di completamento e momento in cui fermarsi.|A good workflow makes goal, limits, proof of completion and stopping point clear.
Parti da un solo agente, dividi solo lavori indipendenti e passa file o fatti verificabili.|Start with a single agent, split only independent work and hand over files or verifiable facts.
Aggiungere agenti per un problema che richiede istruzioni migliori.|Adding agents to a problem that needs better instructions.
Confronta con la versione più semplice: qualità in più deve giustificare tempo e costo.|Compare with the simplest version: extra quality must justify time and cost.
@ricerca-semantica-rag
chunk|segment|document|metadat|estraz|ocr|pdf|parsing|sovrappos|ingest|puliz|tabell
Preparazione dei documenti|Document preparation
La ricerca può trovare solo ciò che è stato estratto e diviso in unità comprensibili da sole.|Search can find only what was extracted and split into units understandable on their own.
Dividi seguendo titoli e paragrafi e conserva fonte, data, sezione e permessi.|Split along headings and paragraphs, and keep source, date, section and permissions.
Scegliere una dimensione fissa senza leggere i frammenti prodotti.|Choosing a fixed size without reading the resulting chunks.
Estrai venti frammenti a caso: ognuno deve essere leggibile e citabile.|Pull twenty random chunks: each must be readable and citable.
indic|hnsw|ivf|ann|quantizz|vettorial|shard|aggiorn|memori|latenz|filtr|partiz|grafo|cluster
Indici vettoriali|Vector indexes
Un indice approssimato rinuncia a una parte dei vicini esatti per essere più veloce.|An approximate index gives up some exact neighbors to be faster.
Parti dalla ricerca esatta come riferimento, poi regola l'indice su recall e latenza.|Start from exact search as a reference, then tune the index for recall and latency.
Filtrare solo dopo la ricerca e restare con pochi risultati.|Filtering only after the search and ending up with few results.
Misura recall@k rispetto all'esatto con i filtri reali attivi.|Measure recall@k against exact search with real filters enabled.
embed|similar|coseno|vettor|bi-encoder|dens|contrast|addestr|negativ|fine-tun|semantic|distanz
Rappresentazione semantica|Semantic representation
Testi vicini nel modello hanno significati collegati, non necessariamente la risposta giusta.|Texts close in the model have related meaning, not necessarily the right answer.
Usa lo stesso modello e la stessa normalizzazione per query e documenti e provalo nella tua lingua.|Use the same model and normalization for queries and documents, and test it in your language.
Leggere il punteggio di similarità come probabilità di correttezza.|Reading a similarity score as a probability of being correct.
Crea coppie positive e quasi giuste dal tuo dominio e controlla l'ordine ottenuto.|Build positive and near-miss pairs from your domain and check the ranking.
recall|ndcg|mrr|metric|valut|benchmark|rilevan|giudiz|precision|test|fedelt|annotaz|trec|click
Misurare il recupero|Measuring retrieval
Separare recupero e risposta mostra se manca la fonte o se è stata usata male.|Separating retrieval from answer shows whether the source is missing or was misused.
Prepara domande reali con documenti attesi e calcola recall, ordine e fedeltà.|Prepare real questions with expected documents and compute recall, ranking and faithfulness.
Valutare solo la fluidità della risposta finale.|Evaluating only the fluency of the final answer.
Analizza per tipo di domanda e includi casi senza risposta.|Analyze by question type and include unanswerable cases.
query|interrogaz|bm25|rerank|ibrid|lessical|ricerc|recuper|generaz|risposta|citaz|rag|prompt|espans|fusion|contest|termin|parol
Query, recupero e risposta|Query, retrieval and answer
Ricerca lessicale e semantica falliscono in modi diversi: combinarle copre nomi esatti e parafrasi.|Lexical and semantic search fail differently: combining them covers exact names and paraphrases.
Recupera molti candidati, riordinali e passa al modello pochi estratti con fonte.|Retrieve many candidates, rerank them and pass the model a few sourced extracts.
Aggiungere altri documenti quando quello giusto è già nascosto fra troppi.|Adding more documents when the right one is already buried among too many.
Controlla per ogni affermazione se l'estratto citato la sostiene davvero.|Check for each claim whether the cited extract truly supports it.
@visualizzazione-dati
color|palett|contrast|daltoni|tinta|luminos|divergent|sequenz|tonal
Colore|Color
Il colore deve seguire il dato: ordine, distanza da un centro oppure categoria.|Color must follow the data: order, distance from a center, or category.
Usa una scala uniforme per quantità, tinte distinte per poche categorie e un grigio per il contesto.|Use a uniform scale for quantities, distinct hues for few categories and gray for context.
Usare l'arcobaleno per un valore continuo o affidare il significato alla sola tinta.|Using a rainbow for a continuous value, or relying on hue alone.
Converti in grigio e simula il daltonismo: ordine e gruppi devono restare distinguibili.|Convert to gray and simulate color blindness: order and groups must remain distinguishable.
assi|asse|scala|logarit|zero|griglia|tick|domin|coordinat|proporz|distors|troncat
Scale e assi|Scales and axes
La scala traduce valori in distanza: cambiandola cambia anche la conclusione visiva.|A scale turns values into distance: change it and the visual conclusion changes too.
Scrivi unità, parti da zero per le barre e dichiara le scale logaritmiche.|Show units, start bars at zero and label logarithmic scales.
Sovrapporre due assi che suggeriscono una relazione arbitraria.|Overlaying two axes that suggest an arbitrary relationship.
Leggi tre valori dal grafico e confrontali con la tabella.|Read three values off the chart and compare them with the table.
interatt|filtr|tooltip|zoom|selez|dashboard|animaz|drill|brush|hover|aggiorn|web|responsiv|libreri|d3|vega
Interazione e cruscotti|Interaction and dashboards
L'interazione serve a rispondere alla domanda successiva, non a nascondere quella principale.|Interaction serves the next question, not to hide the main one.
Mostra subito la vista utile, rendi visibili i filtri attivi e offri un ritorno allo stato iniziale.|Show the useful view at once, make active filters visible and offer a reset.
Mettere solo nel suggerimento al passaggio del mouse un valore essenziale.|Putting an essential value only in a hover tooltip.
Rispondi a una domanda reale con tastiera e telefono e conta i passaggi.|Answer a real question using keyboard and phone, and count the steps.
statist|distribu|incertez|interval|media|median|correl|aggreg|campion|quartil|densit|regress|varianz|istogram|box|dato|dati|misura
Dati e incertezza|Data and uncertainty
Un riassunto può nascondere gruppi, valori estremi e numerosità: il grafico deve lasciarli intravedere.|A summary can hide groups, extremes and sample size: the chart should let them show.
Guarda prima i dati grezzi, scegli l'aggregazione e indica numero di osservazioni e intervallo.|Look at raw data first, choose the aggregation and show sample size and interval.
Presentare una media precisa senza dispersione o una correlazione come causa.|Presenting a precise average without spread, or correlation as cause.
Cambia ampiezza delle classi o periodo: il messaggio non deve dipendere da una scelta arbitraria.|Change bin width or period: the message should not depend on an arbitrary choice.
grafic|barr|linea|mappa|diagram|etichett|titol|annot|legend|racconto|encod|codific|marc|serie|confront|tabella|visualizz|rete|alber
Scelta del grafico|Choosing the chart
La forma segue il confronto: posizione e lunghezza si leggono meglio di area e angolo.|Form follows the comparison: position and length are read better than area and angle.
Scrivi la domanda nel titolo, ordina i valori ed etichetta direttamente le serie importanti.|Write the question in the title, sort values and label important series directly.
Scegliere il grafico più insolito o mostrare tutte le serie con lo stesso peso.|Choosing the most unusual chart, or giving every series equal weight.
Mostralo a una persona per cinque secondi e chiedi quale conclusione ne trae.|Show it to someone for five seconds and ask what conclusion they draw.
`;
  // Le righe di ogni tema: parole che lo riconoscono, titolo, perché conta, come si applica, errore comune, verifica. IT|EN.
  const THEMES=new Map();
  for(const block of SOURCE.trim().split(/^@/m).filter(Boolean)){
    const [id,...rows]=block.trim().split('\n'),themes=[];
    for(let i=0;i+5<rows.length;i+=6){
      const pair=s=>{const k=s.indexOf('|');return {it:s.slice(0,k),en:s.slice(k+1)};};
      themes.push({test:new RegExp('(?:^|[^a-z0-9])(?:'+rows[i]+')','g'),title:pair(rows[i+1]),why:pair(rows[i+2]),how:pair(rows[i+3]),pitfall:pair(rows[i+4]),check:pair(rows[i+5])});
    }
    THEMES.set(id.trim(),themes);
  }
  // Discipline nuove o nate dai documenti: domande valide per qualunque voce, senza fingere di conoscerne il contenuto.
  const ANY={title:{it:'Metodo di lettura',en:'Reading method'},
    why:{it:'Una definizione diventa utile quando sai riconoscere il caso in cui vale e quello in cui non vale.',en:'A definition becomes useful when you can tell the case where it applies from the case where it does not.'},
    how:{it:'Individua nell’esempio situazione, scelta e risultato, poi sostituiscili con un caso del tuo lavoro.',en:'Find the situation, the choice and the result in the example, then replace them with a case from your own work.'},
    pitfall:{it:'Estendere l’esempio a ogni contesto senza controllare le condizioni di partenza.',en:'Extending the example to every context without checking its starting conditions.'},
    check:{it:'Spiega la voce senza usarne il nome e cerca un controesempio nella fonte.',en:'Explain the entry without using its name and look for a counterexample in the source.'}};
  const KINDS=[
    [/\b(attacco|attaccante|vulnerabilita|minaccia|malware)\b/,'Minaccia|Threat','Quale condizione la rende possibile e quale controllo la interrompe per primo?|Which condition makes it possible, and which control stops it first?'],
    [/^(errore|difetto|problema|fenomeno|artefatto|guasto|perdita|degrado|anomalia|distorsione|tendenza|bias|comportamento|situazione)/,'Problema o fenomeno|Problem or phenomenon','Come lo riconosci, in quali condizioni compare e cosa cambia quando la causa sparisce?|How do you recognize it, when does it appear and what changes once the cause is gone?'],
    [/^(misura|metrica|numero|rapporto|percentual|quantita|tempo|durata|indicatore|valore|tasso|frazione|velocita|intervallo|frequenza|grandezza|distanza|coefficiente|stima|soglia|limite|livello|scala|indice|costo|ritardo|grado|somma|media|quota|dimensione|quantil|punteggio|budget)/,'Misura|Measure','In quale unità si esprime, da cosa dipende e quale soglia cambierebbe la tua decisione?|Which unit is it expressed in, what does it depend on and which threshold would change your decision?'],
    [/^(protocollo|formato|standard|specifica|linguaggio|norma|regolamento|direttiva|legge europea|codifica)/,'Standard o formato|Standard or format','Quali parti devono rispettarlo, quale versione usi e cosa accade se un lato non lo supporta?|Which parties must follow it, which version do you use and what happens if one side does not support it?'],
    [/^(strumento|software|libreria|framework|servizio|programma|comando|piattaforma|editor|profilatore|estensione|modulo|pennello|filtro|motore|utilita|applicazione|suite|plugin)/,'Strumento|Tool','Quale lavoro ti toglie, cosa richiede in ingresso e quando basta un’alternativa più semplice?|Which work does it save you, what input does it need and when is a simpler alternative enough?'],
    [/^(tecnica|metodo|algoritmo|procedura|processo|strategia|approccio|pratica|schema|pattern|attivita|operazione|ottimizzazione|analisi|test|prova|meccanismo)/,'Tecnica|Technique','Qual è il primo passo, quanto costa e quale segnale ti dice che non è la tecnica adatta?|What is the first step, what does it cost and which signal tells you it is not the right technique?'],
    [/^(principio|regola|legge|criterio|linea guida|teoria|modello|ipotesi|concetto|requisito|diritto|obbligo)/,'Principio|Principle','Quale decisione concreta orienta, e in quale caso ha senso fare un’eccezione?|Which concrete decision does it guide, and when does an exception make sense?'],
    [/^(funzione|istruzione|operatore|proprieta|attributo|parametro|opzione|clausola|nodo|modificatore|vincolo|elemento|selettore|variabile|api|identific|intestazione|messaggio|evento|segnale|token|puntatore|valori|parametri|attributi|funzioni|istruzioni|metodo che|oggetto|registro|campo)/,'Elemento tecnico|Technical element','Cosa riceve, cosa produce e quale effetto hanno il valore vuoto e quello estremo?|What does it receive, what does it produce and what do the empty and extreme values do?'],
    [/^(struttura|insieme|collezione|elenco|tabella|gruppo|unita|file|documento|archivio|raccolta|sequenza|area|spazio|zona|rete|sistema|architettura|componente|dispositivo|memoria|rappresentazione|grafico|mappa|diagramma|texture|immagine|matrice|griglia|interfaccia|parte|porzione|blocco|superficie|collegamento|relazione|pannello|contenitore|codice|database|cache|disposizione|punto|linea|curva|segno|carattere|disegno|elementi|coda|percorso|piano|quadro)/,'Struttura|Structure','Da quali parti è composta, chi la modifica e quale regola deve restare sempre vera?|Which parts make it up, who changes it and which rule must always stay true?'],
    [/^(persona|figura|ruolo|responsabile|professionista|personaggio|soggetto|chi |organizzazione|ente|autorita)/,'Ruolo|Role','Quali decisioni prende, con chi si coordina e di cosa risponde?|Which decisions does this role make, who does it work with and what is it accountable for?'],
    [/^(verifica|controllo|valutazione|confronto|esame|revisione|studio|esperimento|osservazione|questionario|sondaggio|colloquio|benchmark|domanda|ricerca)/,'Verifica|Check','Cosa confronti, con quale riferimento, e quale risultato ti farebbe cambiare idea?|What do you compare, against which reference, and which result would change your mind?'],
    [/^(distinzione|differenza|scelta|variante|versione|tipo|genere|famiglia|modalita|modo|categoria|convenzione|stile|classe|classificazione|due |tre )/,'Variante o scelta|Variant or choice','Qual è l’alternativa più vicina, e in quale situazione diventa preferibile?|What is the closest alternative, and when does it become preferable?'],
    [/^(effetto|condizione|stato|fase|momento|capacita|possibilita|garanzia|presenza|periodo|movimento|posa|rumore|variazione|attesa|caratteristica|posizione|forma)/,'Stato o effetto|State or effect','Cosa lo provoca, come lo osservi e cosa lo fa terminare?|What causes it, how do you observe it and what makes it end?'],
    [/^(uso|calcolo|copia|modifica|divisione|scambio|unione|cambio|scarto|lettura|scrittura|aggiunta|salvataggio|invio|recupero|passaggio|meccanica|azione|politica|\w+zione|\w+mento|\w+aggio|\w+sione)\b/,'Operazione|Operation','Qual è lo stato prima e dopo, e cosa succede se viene interrotta o ripetuta?|What is the state before and after, and what happens if it is interrupted or repeated?'],
  ].map(([test,label,ask])=>({test,label:bi(label),ask:bi(ask)}));
  const IDEA={label:bi('Concetto|Concept'),ask:bi('Cosa cambierebbe nell’esempio se questo elemento mancasse o fosse scelto al contrario?|What would change in the example if this element were missing or reversed?')};
  function bi(s){const k=s.indexOf('|');return {it:s.slice(0,k),en:s.slice(k+1)};}

  const plain=s=>(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const flat=s=>plain(s).replace(/[^\p{L}\p{N}+#]+/gu,' ').trim();
  const words=s=>flat(s).split(' ').filter(Boolean);
  const STOP=new Set(('dell all nell sull dall un quell dev c e il lo la i gli le un uno una di a da in con su per tra fra e o ed od ma se che chi cui non piu del dello della dei degli delle al allo alla ai agli alle dal dallo dalla dai dagli dalle nel nello nella nei negli nelle sul sullo sulla sui sugli sulle l d c s un si ci ne mi ti vi e sono era essere ha hanno ho viene vengono come quando dove quanto quale quali cosa qual perche questo questa questi queste quello quella quelli quelle ogni tutti tutte tutto senza prima dopo anche solo molto poco piu meno altro altri altra altre puo possono deve devono fare fa usa usare usato usata significa serve servono voglio vorrei posso devo capire chiama termine parola nome '+
    'the an of to and or in on for with from by as at is are was be been it its this that these those which what when where why how who not no can could should must may do does i my me you your we want need mean means word term called name than then into between each every all one two using used use').split(' '));
  // Radice leggera: basta a unire singolari, plurali e coniugazioni comuni, senza un dizionario.
  const root=w=>w.length<5||/\d/.test(w)?w:w.replace(/(?:zioni|zione)$/,'zion').replace(/(?:ings?|ed|es|s)$/,(m,at)=>at>3?'':m).replace(/[aeiou]{1,2}$/,(m,at)=>at>=3?'':at+1>=3?m[0]:m);
  const meaningful=s=>words(s).filter(w=>!STOP.has(w)&&(w.length>1||/[\d+#]/.test(w)));
  // Parole di tutti i giorni accanto ai termini che di solito si stanno cercando.
  const EVERYDAY=new Map(Object.entries({scatti:'stutter,frame pacing',scatta:'stutter,frame pacing',rallenta:'latenza,collo di bottiglia',lento:'latenza,prestazioni',lenta:'latenza,prestazioni',lentezza:'latenza,prestazioni',veloce:'prestazioni,throughput',sfarfallano:'shadow acne,aliasing,z-fighting',sfarfalla:'shadow acne,aliasing,z-fighting',tremolio:'jitter,aliasing',seghettati:'aliasing',seghettature:'aliasing',sgranata:'risoluzione,filtro',sfocata:'risoluzione,filtro',inventa:'allucinazione',inventate:'allucinazione',bugie:'allucinazione',blocca:'deadlock,stallo',bloccano:'deadlock,stallo',pianta:'deadlock,crash',copia:'backup,replica',copie:'backup,replica',ripetere:'idempotenza,retry',ripeto:'idempotenza,retry',ciechi:'screen reader',cieco:'screen reader',sordi:'sottotitoli',scivolano:'sliding',compenetrano:'collisione',attraversa:'tunneling,collisione continua',vicini:'similarità',somiglia:'similarità',rubano:'credenziali',ladri:'credenziali',truffa:'phishing',spiegare:'tutorial',noioso:'grinding,ritmo',
    slow:'latency,performance',fast:'performance,throughput',stutters:'stutter,frame pacing',stuttering:'stutter,frame pacing',flicker:'shadow acne,aliasing,z-fighting',flickering:'shadow acne,aliasing,z-fighting',jagged:'aliasing',blurry:'resolution,filter',invents:'hallucination',lies:'hallucination',freezes:'deadlock,stall',hangs:'deadlock,stall',twice:'idempotency,duplicate',blind:'screen reader',deaf:'captions',boring:'grinding,pacing'}));
  const pick=(v,lang)=>lang==='en'?v.en:v.it;
  const view=(x,lang)=>lang==='en'&&x.en?x.en:x;

  function theme(entry,id){
    const list=THEMES.get(id);
    if(!list)return {...ANY,known:false};
    const t=plain(entry.term),d=plain(entry.definition),e=plain(entry.example);
    const hits=(re,s)=>(s.match(re)||[]).length;
    let best=null,score=0;
    for(const x of list){
      const n=hits(x.test,t)*4+hits(x.test,d)*1.5+hits(x.test,e)*.5;
      if(n>score){best=x;score=n;}
    }
    return {...(best||list[list.length-1]),known:true,score};
  }
  function kind(entry){
    const d=plain(entry.definition).replace(/^(?:e |il |lo |la |l.|i |gli |le |un |uno |una |un.)/,'');
    return KINDS.find(x=>x.test.test(d))||IDEA;
  }

  // Indice di una disciplina, costruito alla prima apertura di un approfondimento.
  const cache=new WeakMap();
  function names(term){
    const out=[term.replace(/\([^)]*\)/g,' ')];
    for(const m of term.matchAll(/\(([^)]{2,60})\)/g))out.push(m[1]);
    return out.map(s=>words(s).filter(w=>!STOP.has(w)||/\d/.test(w)).map(root)).filter(a=>a.length&&a.join('').length>2);
  }
  function build(entries){
    let ix=cache.get(entries);
    if(ix)return ix;
    const lookup=new Map(),posts=new Map(),docs=new Map();
    for(const x of entries){
      for(const n of names(x.term)){const k=n.join(' ');if(!lookup.has(k))lookup.set(k,x);}
      const bag=new Map();
      const put=(s,w)=>{for(const t of meaningful(s)){const r=root(t);const b=bag.get(r);if(b)b.w=Math.min(6,b.w+w);else bag.set(r,{w,word:t});}};
      put(x.term,3);put(x.definition,1);put(x.example,.5);
      docs.set(x,bag);
      for(const r of bag.keys()){if(!posts.has(r))posts.set(r,[]);posts.get(r).push(x);}
    }
    const idf=r=>Math.log(1+entries.length/(posts.get(r)?.length||1));
    const size=new Map();
    for(const [x,bag] of docs){let n=0;for(const [r,b] of bag)n+=(b.w*idf(r))**2;size.set(x,Math.sqrt(n)||1);}
    const cites=new Map(),by=new Map();
    for(const x of entries){
      const found=[],w=words(x.definition+' . '+x.example).filter(t=>!STOP.has(t)).map(root);
      for(let i=0;i<w.length;i++)for(let n=Math.min(5,w.length-i);n;n--){
        const y=lookup.get(w.slice(i,i+n).join(' '));
        if(!y)continue;
        // Un nome di una sola parola molto comune nella disciplina non spiega niente.
        if(y!==x&&!found.includes(y)&&!(n===1&&(posts.get(w[i])?.length||0)>Math.max(12,entries.length*.06)))found.push(y);
        i+=n-1;break;
      }
      cites.set(x,found);
      for(const y of found){if(!by.has(y))by.set(y,[]);by.get(y).push(x);}
    }
    ix={entries,posts,docs,size,idf,cites,by,lookup};
    cache.set(entries,ix);
    return ix;
  }
  function near(entry,ix,limit=8){
    const bag=ix.docs.get(entry),score=new Map();
    if(!bag)return [];
    for(const [r,b] of bag){
      const list=ix.posts.get(r);
      if(list.length<2||list.length>ix.entries.length*.2)continue;
      const weight=b.w*ix.idf(r)**2;
      for(const y of list)if(y!==entry){const s=score.get(y)||{n:0,words:[]};const part=weight*ix.docs.get(y).get(r).w;s.n+=part;s.words.push([part,b.word]);score.set(y,s);}
    }
    return [...score].map(([entry2,s])=>({entry:entry2,score:s.n/(ix.size.get(entry)*ix.size.get(entry2)),words:s.words.sort((a,b)=>b[0]-a[0]).slice(0,3).map(a=>a[1])}))
      .sort((a,b)=>b.score-a.score).slice(0,limit);
  }
  const shared=new WeakMap();
  function homonyms(data){
    let map=shared.get(data);
    if(!map){
      shared.set(data,map=new Map());
      for(const group of data)for(const entry of group.entries)for(const name of new Set([flat(entry.term),flat(entry.en?.term)]))if(name){
        if(!map.has(name))map.set(name,[]);
        map.get(name).push({entry,group});
      }
    }
    return map;
  }
  // Collegamenti dichiarati dalla voce, citazioni verificabili nel testo e affinità di parole, in quest'ordine.
  function links(entry,group,data=[group]){
    const ix=build(group.entries),out={declared:[],before:[],after:[],similar:[],twins:[]};
    const same=s=>flat(s);
    if(Array.isArray(entry.related))for(const name of entry.related.slice(0,12)){
      const key=same(String(name));
      for(const g of [group,...data.filter(g=>g!==group)]){const y=g.entries.find(e=>same(e.term)===key);if(y&&y!==entry){out.declared.push(y);break;}}
    }
    const used=new Set([entry,...out.declared]);
    const take=(list,n)=>list.filter(y=>!used.has(y)).slice(0,n).map(y=>(used.add(y),y));
    const close=near(entry,ix,14),rank=new Map(close.map((y,i)=>[y.entry,i]));
    const order=list=>[...list].sort((a,b)=>(rank.get(a)??99)-(rank.get(b)??99));
    out.before=take(ix.cites.get(entry)||[],4);
    out.after=take(order(ix.by.get(entry)||[]),4);
    out.similar=close.filter(y=>!used.has(y.entry)).slice(0,4);
    const key=same(entry.term),en=entry.en&&same(entry.en.term);
    if(data.length>1)for(const name of new Set([key,en]))for(const y of name&&homonyms(data).get(name)||[])
      if(y.group!==group&&out.twins.length<4&&!out.twins.some(t=>t.entry===y.entry))out.twins.push(y);
    return out;
  }

  // Affinity is measured on the source text: in English, name the words the two English entries share.
  function common(entry,y,lang){
    if(lang!=='en'||!entry.en||!y.entry.en)return (lang==='en'?'shared: ':'in comune: ')+y.words.join(', ');
    const bag=x=>new Map(meaningful(x.en.term+' '+x.en.definition+' '+x.en.example).map(w=>[root(w),w]));
    const other=bag(y.entry),found=[...bag(entry)].filter(([r,w])=>w.length>3&&!/^\d+$/.test(w)&&other.has(r)).map(a=>a[1]);
    return found.length?'shared: '+found.slice(0,3).join(', '):'related meaning';
  }

  // Tutto ciò che l'interfaccia, l'esportazione e la chat mostrano di una voce.
  function explain(entry,group,data=[group],lang='it'){
    const l=links(entry,group,data),k=kind(entry),say=v=>pick(v,lang);
    // Senza parole riconoscibili il tema si ricava dalla voce più vicina.
    let t=theme(entry,group.id);
    if(t.known&&t.score<1)for(const y of l.similar){const other=theme(y.entry,group.id);if(other.score>=1.5){t=other;break;}}
    const reason={declared:bi('collegata nella fonte|linked in the source'),before:bi('citata in questa voce|mentioned in this entry'),after:bi('usa questa voce|builds on this entry')};
    const wrap=(y,why)=>({entry:y,term:view(y,lang).term,definition:view(y,lang).definition,example:view(y,lang).example,why});
    const similar=l.similar.map(y=>wrap(y.entry,common(entry,y,lang)));
    const declared=l.declared.map(y=>wrap(y,say(reason.declared))),before=l.before.map(y=>wrap(y,say(reason.before))),after=l.after.map(y=>wrap(y,say(reason.after)));
    return {kind:say(k.label),ask:say(k.ask),theme:say(t.title),known:t.known,why:say(t.why),how:say(t.how),pitfall:say(t.pitfall),check:say(t.check),
      before:[...declared,...before],after,similar,contrast:similar[0]||before[0]||declared[0]||null,
      examples:[...after,...similar,...before,...declared].slice(0,3),
      twins:l.twins.map(({entry:y,group:g})=>({...wrap(y,''),group:lang==='en'&&g.en?.name||g.name}))};
  }
  function markdown(entry,group,data,lang){
    const d=explain(entry,group,data,lang),en=lang==='en',row=(a,b)=>'- **'+a+'** '+b;
    return [en?'### Going deeper':'### Approfondimento',
      '*'+(en?'Theme guide: “'+d.theme+'”':'Guida del tema «'+d.theme+'»')+' · '+d.kind+'*',
      [row(en?'Why it matters.':'Perché conta.',d.why),row(en?'How to apply it.':'Come si applica.',d.how),row(en?'Common mistake.':'Errore comune.',d.pitfall),row(en?'How to check.':'Come verificare.',d.check),row(en?'Ask yourself.':'Domanda guida.',d.ask)].join('\n'),
      ...(d.examples.length?[(en?'#### Linked examples':'#### Esempi collegati')+'\n\n'+d.examples.map(y=>row(y.term+'.',y.example)).join('\n')]:[]),
      ...(d.contrast?[(en?'#### Compare with ':'#### Confronta con ')+d.contrast.term+'\n\n'+d.contrast.definition]:[])].join('\n\n');
  }

  // ------------------------------------------------------------------ ricerca
  function prepare(x,extra=''){
    x.s={name:[x.term,x.en?.term].filter(Boolean).map(flat),def:' '+flat(x.definition+' '+(x.en?.definition||'')),ex:' '+flat(x.example+' '+(x.en?.example||'')+' '+extra)};
    x.s.names=' '+x.s.name.join(' ');
    x.s.parts=[x.term,x.en?.term].filter(Boolean).flatMap(t=>[...t.matchAll(/\(([^)]+)\)/g)].map(m=>flat(m[1])).concat(flat(t.replace(/\([^)]*\)/g,' '))));
  }
  // All'interno di una parola solo frammenti lunghi: «ombr» non deve trovare «ingombro».
  const has=(s,w)=>s.includes(' '+w)||w.length>5&&s.includes(w);
  function score(x,q,tokens,field){
    const s=x.s;let n=0;
    if(field!=='def'){
      for(const name of s.name)n=Math.max(n,name===q?1000:name.startsWith(q+' ')?820-name.length:name.startsWith(q)?780-name.length:(' '+name+' ').includes(' '+q+' ')?700-name.length:has(' '+name,q)?600-name.length:0);
      if(n<950&&s.parts.includes(q))n=950;
    }
    if(n)return n;
    if(!tokens.length)return 0;
    let inName=0,inDef=0,missing=0;
    for(const t of tokens){
      if(field!=='def'&&has(s.names,t.r))inName++;
      else if(field!=='name'&&has(s.def,t.r))inDef++;
      else if(field==='all'&&has(s.ex,t.r));
      else {missing++;break;}
    }
    if(missing)return 0;
    if(inName===tokens.length)return 500-s.names.length/4;
    const whole=q.includes(' ')&&(field!=='name'&&s.def.includes(' '+q));
    return 100+200*inName/tokens.length+100*inDef/tokens.length+(whole?120:0);
  }
  function distance(a,b,max){
    if(Math.abs(a.length-b.length)>max)return max+1;
    let prev=null,row=Array.from({length:b.length+1},(_,i)=>i);
    for(let i=1;i<=a.length;i++){
      const next=[i];let low=i;
      for(let j=1;j<=b.length;j++){
        next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
        if(prev&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])next[j]=Math.min(next[j],prev[j-2]+1);
        low=Math.min(low,next[j]);
      }
      if(low>max)return max+1;
      prev=row;row=next;
    }
    return row[b.length];
  }
  const dictionary=new WeakMap();
  function nearest(word,rows,key){
    if(word.length<4)return [];
    let dict=dictionary.get(key);
    if(!dict){dict=new Map();for(const x of rows)for(const w of new Set(x.s.names.trim().split(' ')))if(w.length>2)dict.set(w,(dict.get(w)||0)+1);dictionary.set(key,dict);}
    const max=word.length>6?2:1;let best=[],cost=max;
    for(const [w,n] of dict){const d=distance(word,w,cost);if(d<cost){best=[];cost=d;}if(d<=cost)best.push([w,n]);}
    const end=w=>w.at(-1)===word.at(-1)?1:0;
    return best.sort((a,b)=>end(b[0])-end(a[0])||b[1]-a[1]).slice(0,3).map(a=>a[0]);
  }
  // Restituisce le voci ordinate e, se serve, come è stata interpretata la richiesta.
  function search(query,rows,{field='all',key=rows,similar=false}={}){
    const q=flat(query),note={};
    if(!q){
      const raw=query.trim().toLowerCase();
      return {rows:raw?rows.filter(x=>(x.term+' '+x.definition+' '+x.example).toLowerCase().includes(raw)).map(entry=>({entry,score:1})):[],tokens:[],note};
    }
    const make=list=>[...new Set(list.map(root))].map(r=>({r}));
    let list=meaningful(q);
    if(!list.length)list=words(q);
    const run=(text,tokens)=>{const out=[];for(const x of rows){const n=score(x,text,tokens,field);if(n)out.push({entry:x,score:n});}return out.sort((a,b)=>b.score-a.score);};
    let tokens=make(list),found=similar?[]:run(q,tokens);
    if(!found.length&&!similar){
      const options=list.map(w=>{if(rows.some(x=>has(x.s.names+x.s.def+x.s.ex,root(w))))return [w];const o=nearest(w,rows,key);return o.length?o:[w];});
      // Più correzioni alla stessa distanza: vince quella che trova più voci insieme alle altre parole.
      let tries=[[]];
      for(const o of options)tries=tries.flatMap(a=>o.map(w=>[...a,w])).slice(0,6);
      const best=tries.filter(a=>a.join()!==list.join()).map(a=>({words:a,tokens:make(a),rows:run(a.join(' '),make(a))})).sort((a,b)=>list.length>1?b.rows.length-a.rows.length:0)[0];
      if(best){list=best.words;tokens=best.tokens;note.corrected=best.words.join(' ');found=best.rows;}
    }
    if(!found.length&&(similar||tokens.length>1)){
      note.partial=!similar;
      const extra=list.flatMap(w=>(EVERYDAY.get(w)||'').split(',').filter(Boolean));
      if(extra.length){note.related=[...new Set(extra)];tokens=make([...list,...extra.flatMap(meaningful)]);}
      const count=new Map(tokens.map(t=>[t.r,0])),hay=rows.map(x=>tokens.map(t=>{const w=field!=='def'&&has(x.s.names,t.r)?3:field!=='name'&&has(x.s.def,t.r)?1.4:field==='all'&&has(x.s.ex,t.r)?.6:0;if(w)count.set(t.r,count.get(t.r)+1);return w;}));
      rows.forEach((entry,i)=>{let n=0,k=0;hay[i].forEach((w,j)=>{if(w){k++;n+=w*Math.log(1+rows.length/count.get(tokens[j].r));}});if(k)found.push({entry,score:n*k});});
      found.sort((a,b)=>b.score-a.score);
      found=found.slice(0,240);
    }
    return {rows:found,tokens:tokens.map(t=>t.r),note};
  }
  // Spezza un testo in frammenti, segnando quelli che corrispondono alla ricerca.
  function marks(text,tokens){
    if(!tokens?.length)return [{text,hit:false}];
    const out=[];let last=0;
    for(const m of text.matchAll(/[\p{L}\p{N}+#]+/gu)){
      const w=plain(m[0]);
      if(!tokens.some(t=>w.startsWith(t)||t.length>5&&w.includes(t)))continue;
      if(m.index>last)out.push({text:text.slice(last,m.index),hit:false});
      out.push({text:m[0],hit:true});last=m.index+m[0].length;
    }
    if(last<text.length)out.push({text:text.slice(last),hit:false});
    return out;
  }
  const api={explain,markdown,links,theme,kind,search,prepare,marks,flat,disciplines:[...THEMES.keys()],themes:id=>THEMES.get(id)};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else window.PlanciaGlossaryGuide=api;
})();
