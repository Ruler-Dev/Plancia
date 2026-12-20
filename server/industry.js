'use strict';
// Esercizi numerici su dati sintetici. Le soluzioni restano sul server.
// Ogni campo vale un punto. Una risposta deve rispettare anche il formato.
const tasks = [];
function add(id, category, name, statement, expected) {
  const keys = Object.keys(expected);
  const text = statement + '\nRispondi con un solo oggetto JSON, senza testo aggiuntivo. Usa esattamente queste chiavi, in ordine di domanda: ' +
    keys.join(', ') + '. Usa valori numerici senza unità, arrotondati a tre decimali quando necessario.';
  tasks.push({id:'lab-'+id,category,name,text,expected});
}
const E = 'Elettronica', A = 'Ingegneria automotive', L = 'Catene di montaggio';
add('adc', E, 'ADC e riferimento', 'Un ADC ideale a 12 bit usa Vref = 4,096 V e un passo pari a Vref/4096. Il codice in uscita è floor(Vin/passo). Calcola il passo in mV e il codice per 1,7324 V.', {passo_mV:1,codice:1732});
add('rc', E, 'Risposta al gradino RC', 'Un circuito RC ideale con R = 4,7 kΩ e C = 220 nF parte da 0 V. Applica un gradino di 5 V. Calcola la costante di tempo in ms e la tensione sul condensatore dopo due costanti di tempo.', {tau_ms:1.034,tensione_V:5*(1-Math.exp(-2))});
add('bus', E, 'Banda di un bus seriale', 'Un bus a 2 Mbit/s invia trame da 128 bit di cui 96 utili. Ogni trama è seguita da una pausa di 16 µs. A regime, calcola trame al secondo e kbit/s utili (k = 1000).', {trame_s:12500,utili_kbit_s:1200});
add('opamp', E, 'Catena analogica', 'Un amplificatore ideale non invertente ha resistenza di retroazione di 18 kΩ e resistenza verso massa di 2 kΩ. La sorgente varia fra 80 e 210 mV. Senza saturazione, trova guadagno, minimo e massimo in uscita in volt.', {guadagno:10,min_V:0.8,max_V:2.1});
add('pwm',E,'Contatore PWM','Un timer da 48 MHz divide il clock per 24 e conta da 0 a 999 inclusi. Il segnale è alto quando il conteggio è minore di 375. Calcola frequenza in Hz, duty cycle in percentuale e durata alta in µs.',{frequenza_Hz:2000,duty_pct:37.5,alto_us:187.5});
add('ratio', A, 'Trasmissione a due stadi', 'In un banco virtuale il motore gira a 3600 giri/min. Due riduzioni consecutive sono 2,5:1 e 4:1. Circonferenza ruota 2,1 m, slittamento nullo. Trova giri/min della ruota e velocità in km/h.', {ruota_rpm:360,velocita_kmh:45.36});
add('drive', A, 'Profilo energetico', 'In una simulazione si assorbono 12 kW per 15 min e 24 kW per 10 min. Si recuperano poi 0,7 kWh. La percorrenza totale è 35 km. Calcola energia netta in kWh e consumo in kWh/100 km.', {netta_kWh:6.3,consumo:18});
add('torque', A, 'Banco dinamometrico', 'Albero a 3000 giri/min e coppia costante di 180 N·m. La trasmissione rende il 92%. Calcola la potenza meccanica in ingresso e quella trasmessa, in kW.', {ingresso:18*Math.PI,uscita:18*Math.PI*0.92});
add('can',A,'Occupazione del bus di bordo','Una simulazione usa trame complete da 140 bit su un canale da 500 kbit/s. Trasmette 3 trame ogni 5 ms e 4 ogni 20 ms. Senza altro traffico calcola trame/s e occupazione percentuale.',{trame_s:800,occupazione_pct:22.4});
add('aero', A, 'Resistenza aerodinamica', 'Galleria virtuale. Usa F = 0,5 ρ Cd A v² con ρ = 1,2 kg/m³, Cd = 0,3, A = 2,2 m² e velocità 108 km/h. Determina forza in N e potenza in kW.', {forza_N:356.4,potenza_kW:10.692});
add('takt', L, 'Takt time e bilanciamento', 'Turno da 8 ore, 30 min di pause, 15 min di riattrezzaggio. Domanda di 450 unità. Ogni pezzo richiede 181 secondi di lavoro frazionabile. Calcola il takt in secondi e il numero minimo teorico di postazioni.', {takt_s:58,postazioni:4});
add('oee', L, 'Efficienza globale OEE', 'Su 480 minuti pianificati una linea lavora 420 minuti, produce 750 unità di cui 720 conformi. Ciclo ideale di 30 secondi. Calcola disponibilità, prestazione, qualità e OEE, tutti in percentuale.', {disponibilita:87.5,prestazione:750/840*100,qualita:96,oee:75});
add('flow', L, 'Collo di bottiglia', 'Una linea seriale ha stazioni con cicli di 32, 54 e 45 secondi. Solo la seconda ha due macchine identiche in parallelo. Buffer illimitati, regime stazionario. Quale stazione limita la capacità (indici da 1) e quanti pezzi/ora escono?', {stazione:3,pezzi_ora:80});
add('yield',L,'Resa al primo passaggio','In un lotto di 10000 pezzi, tre fasi trattengono rispettivamente il 98%, il 95% e il 90% dei pezzi in ingresso. Senza rilavorazioni, determina pezzi conformi totali e scarti cumulati.',{conformi:8379,scarti:1621});
add('pipeline',L,'Avvio di una linea vuota','Tre fasi seriali da 20, 35, 25 s con un operatore ciascuna e buffer illimitati. Dal momento di ingresso della prima unità, in quanti secondi terminano la prima e la centesima? Nessun tempo di trasporto.',{prima_s:80,centesima_s:3545});
add('kanban','Logistica','Dimensionamento Kanban','Domanda costante 240 pezzi/ora. Tempo di reintegro 45 min, margine del 20% sui pezzi necessari. Contenitori da 25 pezzi. Quanti pezzi coprire includendo il margine e quanti contenitori interi minimi servono?',{pezzi:216,contenitori:9});
add('stock','Logistica','Punto di riordino','Consumo medio 320 pezzi al giorno, consegna in 4 giorni, scorta di sicurezza di 120 pezzi. Oggi ci sono 950 pezzi a magazzino, 500 già ordinati e 80 prenotati. Calcola punto di riordino, posizione netta e quanti pezzi mancano per tornare alla soglia.',{soglia:1400,posizione:1370,mancanti:30});
add('robot','Robotica','Trasformazione di coordinate','In un piano cartesiano ruota il punto (20, 30) mm di 90 gradi in senso antiorario attorno all’origine, poi traslalo di (+100, +20) mm. Trova le nuove coordinate in mm.',{x:70,y:40});
add('encoder','Robotica','Encoder incrementale','Un encoder da 1024 impulsi/giro è letto in quadratura x4. È sull’albero motore di un riduttore 5:1. Quanti conteggi per giro in uscita e quale angolo in gradi in uscita corrisponde a 1536 conteggi?',{conteggi:20480,gradi:27});
add('cpk','Controllo qualità','Capacità di processo','Una quota in mm ha limiti 9,7 e 10,3. La media è 10,06 e la deviazione standard è 0,05. Calcola Cp e Cpk usando tre deviazioni standard per semilato.',{cp:2,cpk:1.6});
add('pareto','Controllo qualità','Difetti e Pareto','Le cause A, B, C, D, E producono rispettivamente 9, 40, 4, 17 e 30 difetti. In ordine decrescente di frequenza, quante cause coprono almeno l’80% e quale percentuale coprono insieme?',{cause:3,copertura:87});
add('cut','Produzione CNC','Tempo di lavorazione','Fresa con 4 denti, 2500 giri/min e avanzamento per dente 0,05 mm. Un percorso simulato di 750 mm è eseguito a velocità costante senza tempi morti. Calcola avanzamento in mm/min e tempo in secondi.',{avanzamento:500,tempo_s:90});
add('fft','Segnali digitali','Risoluzione spettrale','Un blocco di 4096 campioni è acquisito a 8192 Hz. Senza zero padding, determina durata in secondi, passo in frequenza in Hz e indice del bin per un tono da 1000 Hz (DC a indice zero).',{secondi:0.5,passo_Hz:2,indice:500});
add('cool','Termodinamica','Bilancio termico ideale','Acqua a portata di 0,25 kg/s con capacità termica specifica costante 4,18 kJ/(kg K) si scalda di 8 K. Senza perdite trova la potenza in kW e l’energia in kWh trasferita in 15 minuti.',{potenza_kW:8.36,energia_kWh:2.09});

const prompts = tasks.map(({expected,...p}) => ({...p,check:'Verifica automatica sui valori numerici con tolleranza assoluta 0,0005. Soluzione attesa '+JSON.stringify(expected,(_,v)=>typeof v==='number'?Number(v.toFixed(3)):v)}));
function evaluate(prompt, text) {
  const task = tasks.find(t => t.id === prompt.id && t.text === prompt.text);
  if (!task) return null;
  let got;
  try { got = JSON.parse(text); } catch { return { score: 0, detail: 'Formato JSON non valido' }; }
  const keys = Object.keys(task.expected);
  if (!got || Array.isArray(got) || typeof got !== 'object' || Object.keys(got).length !== keys.length || keys.some(k=>!Object.hasOwn(got,k)))
    return {score:0,detail:'Campi diversi da quelli richiesti'};
  const wrong = keys.filter(k => !Number.isFinite(got[k]) || Math.abs(got[k]-task.expected[k]) > 0.000500001);
  return {score:100*(keys.length-wrong.length)/keys.length,detail:wrong.length ? 'Da rivedere · '+wrong.join(', ') : 'Tutti i campi corretti'};
}
module.exports = {prompts, evaluate};
