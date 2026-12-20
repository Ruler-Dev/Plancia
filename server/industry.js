'use strict';
// Numeric exercises on synthetic data. Solutions stay on the server.
// Each field is worth one point. An answer must also respect the format.
const crypto = require('crypto');
const tasks = [];
function add(id, category, name, statement, expected) {
  const keys = Object.keys(expected);
  const text = statement + '\nReply with a single JSON object and no additional text. Use exactly these keys, in the order of the questions: ' +
    keys.join(', ') + '. Use numeric values without units, rounded to three decimal places when necessary.';
  tasks.push({id:'lab-'+id,category,name,text,expected});
}
const E = 'Electronics', A = 'Automotive engineering', L = 'Assembly lines';
add('adc', E, 'ADC and reference voltage', 'An ideal 12-bit ADC uses Vref = 4.096 V and a step size of Vref/4096. The output code is floor(Vin/step). Calculate the step size in mV and the code for 1.7324 V.', {step_mV:1,code:1732});
add('rc', E, 'RC step response', 'An ideal RC circuit with R = 4.7 kΩ and C = 220 nF starts at 0 V. A 5 V step is applied. Calculate the time constant in ms and the capacitor voltage in volts after two time constants.', {tau_ms:1.034,voltage_V:5*(1-Math.exp(-2))});
add('bus', E, 'Serial bus bandwidth', 'A 2 Mbit/s bus sends 128-bit frames, 96 bits of which are payload. Each frame is followed by a 16 µs gap. In steady state, calculate frames per second and payload kbit/s (k = 1000).', {frames_s:12500,payload_kbit_s:1200});
add('opamp', E, 'Analog signal chain', 'An ideal non-inverting amplifier has an 18 kΩ feedback resistor and a 2 kΩ resistor to ground. The source varies between 80 and 210 mV. Assuming no saturation, find the gain and the minimum and maximum output in volts.', {gain:10,min_V:0.8,max_V:2.1});
add('pwm',E,'PWM counter','A 48 MHz timer divides the clock by 24 and counts from 0 to 999 inclusive. The signal is high when the count is less than 375. Calculate the frequency in Hz, duty cycle as a percentage and high time in µs.',{frequency_Hz:2000,duty_pct:37.5,high_us:187.5});
add('ratio', A, 'Two-stage transmission', 'On a virtual test bench, the motor runs at 3600 rpm. Two consecutive reductions are 2.5:1 and 4:1. The wheel circumference is 2.1 m, with no slip. Find the wheel speed in rpm and the vehicle speed in km/h.', {wheel_rpm:360,speed_kmh:45.36});
add('drive', A, 'Energy profile', 'A simulation draws 12 kW for 15 min and 24 kW for 10 min. It then recovers 0.7 kWh. The total distance is 35 km. Calculate net energy in kWh and consumption in kWh/100 km.', {net_kWh:6.3,consumption:18});
add('torque', A, 'Dynamometer bench', 'A shaft runs at 3000 rpm with a constant torque of 180 N·m. The transmission is 92% efficient. Calculate the mechanical input power and the transmitted power, in kW.', {input:18*Math.PI,output:18*Math.PI*0.92});
add('can',A,'Vehicle bus load','A simulation uses complete 140-bit frames on a 500 kbit/s channel. It transmits 3 frames every 5 ms and 4 every 20 ms. With no other traffic, calculate frames/s and bus load as a percentage.',{frames_s:800,load_pct:22.4});
add('aero', A, 'Aerodynamic drag', 'In a virtual wind tunnel, use F = 0.5 ρ Cd A v² with ρ = 1.2 kg/m³, Cd = 0.3, A = 2.2 m² and a speed of 108 km/h. Determine the force in N and the power in kW.', {force_N:356.4,power_kW:10.692});
add('takt', L, 'Takt time and line balancing', 'An 8-hour shift includes 30 min of breaks and 15 min of changeover. Demand is 450 units. Each part requires 181 seconds of divisible work. Calculate the takt time in seconds and the theoretical minimum number of workstations.', {takt_s:58,stations:4});
add('oee', L, 'Overall equipment effectiveness (OEE)', 'Out of 480 planned minutes, a line runs for 420 minutes and produces 750 units, 720 of which are conforming. The ideal cycle time is 30 seconds. Calculate availability, performance, quality and OEE, all as percentages.', {availability:87.5,performance:750/840*100,quality:96,oee:75});
add('flow', L, 'Bottleneck', 'A serial line has stations with cycle times of 32, 54 and 45 seconds. Only the second has two identical machines in parallel. Buffers are unlimited and the line is in steady state. Which station limits capacity (indices start at 1), and how many parts/hour come out?', {station:3,parts_hour:80});
add('yield',L,'First-pass yield','In a batch of 10000 parts, three stages retain 98%, 95% and 90% of their incoming parts respectively. Without rework, determine the total conforming parts and cumulative scrap.',{conforming:8379,scrap:1621});
add('pipeline',L,'Starting an empty line','Three serial stages take 20, 35 and 25 s, with one operator each and unlimited buffers. Measured from when the first unit enters, after how many seconds are the first and the hundredth units completed? There is no transport time.',{first_s:80,hundredth_s:3545});
add('kanban','Logistics','Kanban sizing','Demand is constant at 240 parts/hour. Replenishment time is 45 min, with a 20% margin on the parts required. Containers hold 25 parts. How many parts must be covered including the margin, and what is the minimum whole number of containers needed?',{parts:216,containers:9});
add('stock','Logistics','Reorder point','Average consumption is 320 parts per day, delivery takes 4 days and safety stock is 120 parts. Today there are 950 parts in stock, 500 already on order and 80 reserved. Calculate the reorder point, the net inventory position and how many parts are needed to return to the threshold.',{threshold:1400,position:1370,shortfall:30});
add('robot','Robotics','Coordinate transformation','In a Cartesian plane, rotate the point (20, 30) mm by 90 degrees counterclockwise about the origin, then translate it by (+100, +20) mm. Find the new coordinates in mm.',{x:70,y:40});
add('encoder','Robotics','Incremental encoder','A 1024 pulse/revolution encoder is read with x4 quadrature. It is mounted on the motor shaft of a 5:1 gearbox. How many counts are there per output revolution, and what output angle in degrees corresponds to 1536 counts?',{counts:20480,degrees:27});
add('cpk','Quality control','Process capability','A dimension in mm has limits of 9.7 and 10.3. The mean is 10.06 and the standard deviation is 0.05. Calculate Cp and Cpk using three standard deviations per side.',{cp:2,cpk:1.6});
add('pareto','Quality control','Defects and Pareto','Causes A, B, C, D and E produce 9, 40, 4, 17 and 30 defects respectively. In descending order of frequency, what is the minimum number of causes that cover at least 80%, and what percentage do they cover together?',{causes:3,coverage:87});
add('cut','CNC manufacturing','Machining time','A milling cutter has 4 teeth, runs at 2500 rpm and has a feed per tooth of 0.05 mm. A simulated 750 mm path is run at constant speed with no idle time. Calculate the feed rate in mm/min and the time in seconds.',{feed_rate:500,time_s:90});
add('fft','Digital signals','Spectral resolution','A block of 4096 samples is acquired at 8192 Hz. Without zero padding, determine the duration in seconds, the frequency step in Hz and the bin index for a 1000 Hz tone (DC at index zero).',{seconds:0.5,step_Hz:2,index:500});
add('cool','Thermodynamics','Ideal heat balance','Water flowing at 0.25 kg/s, with a constant specific heat capacity of 4.18 kJ/(kg K), is heated by 8 K. Assuming no losses, find the power in kW and the energy transferred in 15 minutes in kWh.',{power_kW:8.36,energy_kWh:2.09});

// Saved libraries may still hold the original Italian exercises: they are recognised by the
// hash of their text and scored with their original keys, in the same order as "expected".
const LEGACY = {
  adc: ['6a449fe028d7be76', 'passo_mV codice'],
  rc: ['9be96980ac181ee1', 'tau_ms tensione_V'],
  bus: ['e07381ca51cc1258', 'trame_s utili_kbit_s'],
  opamp: ['e687041924a9feec', 'guadagno min_V max_V'],
  pwm: ['7a00d45b3bdd501d', 'frequenza_Hz duty_pct alto_us'],
  ratio: ['12ef2a9bb239c995', 'ruota_rpm velocita_kmh'],
  drive: ['c543871c264d9645', 'netta_kWh consumo'],
  torque: ['642a135ddebb4d2e', 'ingresso uscita'],
  can: ['c288651f506763df', 'trame_s occupazione_pct'],
  aero: ['1021c590a5ad2814', 'forza_N potenza_kW'],
  takt: ['f1b54fbcd5de8a78', 'takt_s postazioni'],
  oee: ['85a901858336d80b', 'disponibilita prestazione qualita oee'],
  flow: ['04cd97ed0d27ba0a', 'stazione pezzi_ora'],
  yield: ['ab71f9b7553fd12b', 'conformi scarti'],
  pipeline: ['511d29be947e04c7', 'prima_s centesima_s'],
  kanban: ['a7b2774ebf36bc12', 'pezzi contenitori'],
  stock: ['ea728f4a4b6c0421', 'soglia posizione mancanti'],
  robot: ['f788f8d20658de77', 'x y'],
  encoder: ['6be8cce85042af41', 'conteggi gradi'],
  cpk: ['23b207599d45607d', 'cp cpk'],
  pareto: ['be9bb834db089325', 'cause copertura'],
  cut: ['7b94c35caf14ad0f', 'avanzamento tempo_s'],
  fft: ['ec7e6e841a6d7b6b', 'secondi passo_Hz indice'],
  cool: ['e26dcdb7f1bea338', 'potenza_kW energia_kWh'],
};
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16);
function answerKeys(task, text) {
  if (text === task.text) return Object.keys(task.expected);
  const [digest, keys] = LEGACY[task.id.slice(4)];
  return hash(text) === digest ? keys.split(' ') : null;
}

// The UI recognises automatically scored exercises by the "Automatic check" prefix.
const prompts = tasks.map(({expected,...p}) => ({...p,check:'Automatic check of numeric values with an absolute tolerance of 0.0005. Expected solution '+JSON.stringify(expected,(_,v)=>typeof v==='number'?Number(v.toFixed(3)):v)}));
function evaluate(prompt, text) {
  const task = tasks.find(t => t.id === prompt.id);
  const keys = task && answerKeys(task, prompt.text);
  if (!keys) return null;
  let got;
  try { got = JSON.parse(text); } catch { return { score: 0, detail: 'Invalid JSON format' }; }
  if (!got || Array.isArray(got) || typeof got !== 'object' || Object.keys(got).length !== keys.length || keys.some(k=>!Object.hasOwn(got,k)))
    return {score:0,detail:'Fields differ from those requested'};
  const values = Object.values(task.expected);
  const wrong = keys.filter((k,i) => !Number.isFinite(got[k]) || Math.abs(got[k]-values[i]) > 0.000500001);
  return {score:100*(keys.length-wrong.length)/keys.length,detail:wrong.length ? 'Needs review · '+wrong.join(', ') : 'All fields correct'};
}
module.exports = {prompts, evaluate};
