'use strict';
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=process.env.PLANCIA_INFERNIX_ROOT||'C:\\AI\\infernix';
const lock=path.join(root,'gpu.lock'), file=path.join(lock,'owner.txt');
function probe(){
  const run=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',windowsHide:true,timeout:14000}).trim();
  const blocked=run('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(strata|llama|infernix-serve|flash-server|RocketLeague)' -or ($_.Name -match '-Shipping' -and $_.Name -notmatch '^EOSOverlayRenderer-Win64-Shipping') -or $_.ExecutablePath -match 'steamapps' -or ($_.ExecutablePath -match 'Epic Games' -and $_.ExecutablePath -notmatch 'Launcher|Online Services') -or ($_.Name -match '^python' -and $_.CommandLine -match 'strata') } | Select-Object -ExpandProperty Name"]);
  if(blocked)throw Error('GPU busy · '+blocked);
  const plan=run('powercfg.exe',['/getactivescheme']);
  if(!plan||/a1841308-3541-4fab-bc81-f71556f20b4a|risparmio di energia|power saver/i.test(plan))throw Error('Unsuitable power plan.');
  const used=run('nvidia-smi.exe',['--query-gpu=memory.used','--format=csv,noheader,nounits']).split(/\r?\n/).map(Number);
  if(used.length<2||used.some(n=>!Number.isFinite(n)||n>=2560))throw Error('Two GPUs with less than 2560 MiB in use each are required. Current usage in MiB · '+used.join(', '));
  return used;
}
function acquire(label){
  const owner='Plancia '+process.pid+' '+label+' '+new Date().toISOString();
  try{fs.mkdirSync(lock);}catch(e){if(e.code==='EEXIST')throw Error('GPUs already reserved · '+lock);throw e;}
  const release=()=>{
    try{if(fs.readFileSync(file,'utf8')===owner){fs.unlinkSync(file);fs.rmdirSync(lock);}}catch(e){if(e.code!=='ENOENT')console.error(e.message);}
  };
  try{fs.writeFileSync(file,owner,{flag:'wx'});probe();return release;}catch(e){release();throw e;}
}
// Only a model running in this process can hold a compatible reservation.
function foreignLock(presetId) {
  const dir=path.join(process.env.PLANCIA_INFERNIX_ROOT||root,'gpu.lock');
  try { fs.lstatSync(dir); } catch (e) { return e.code!=='ENOENT'; }
  if(!presetId) return true;
  try { return !fs.readFileSync(path.join(dir,'owner.txt'),'utf8').startsWith(`Plancia ${process.pid} ${presetId} `); }
  catch { return true; }
}
function managed(preset) {
  return preset.modelId==='mistral-5-flash' || (fs.existsSync(root) &&
    ['infernix','lightning-infer','basalt','strata','qwengine','llama.cpp'].includes(preset.engine));
}
module.exports={acquire,probe,foreignLock,managed};