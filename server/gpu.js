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
  let owner='Plancia '+process.pid+' '+label+' '+new Date().toISOString();
  try{fs.mkdirSync(lock);}catch(e){if(e.code==='EEXIST')throw Error('GPUs already reserved · '+lock);throw e;}
  const release=()=>{
    try{if(fs.readFileSync(file,'utf8')===owner){fs.unlinkSync(file);fs.rmdirSync(lock);}}catch(e){if(e.code!=='ENOENT')console.error(e.message);}
  };
  release.track = pid => {
    if(!Number.isSafeInteger(pid) || pid<=0) return;
    try {
      if(fs.readFileSync(file,'utf8')!==owner) return;
      const updated=owner+' engine='+pid;
      fs.writeFileSync(file,updated);
      owner=updated;
    } catch(e) {console.error(e.message);}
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
// Older Plancia owners lack an engine PID. Check the executable, children and
// listener too, including servers intentionally kept alive across app restarts.
function checkOrphanIdle(preset, pid) {
  if(!preset.exe || !Number.isInteger(preset.port) || process.platform!=='win32') return false;
  const script = `
    $ErrorActionPreference='Stop'
    $listeners=[Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if($listeners.Port -contains [int]$env:PLANCIA_CHECK_PORT){exit 1}
    $live=Get-CimInstance Win32_Process | Where-Object {
      $_.Name -eq $env:PLANCIA_CHECK_EXE -or $_.ParentProcessId -eq [int]$env:PLANCIA_CHECK_PID -or
      $_.Name -match '^(basalt|qwengine|llama-server|flash-server|infernix-serve)'
    }
    if($live){exit 1}
    Write-Output 'idle'`;
  const result=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{
    windowsHide:true,encoding:'utf8',timeout:14000,env:{...process.env,
      PLANCIA_CHECK_PORT:String(preset.port),PLANCIA_CHECK_EXE:path.basename(preset.exe),PLANCIA_CHECK_PID:String(pid)}
  });
  if(result.trim()!=='idle') return false;
  probe();
  return true;
}
function recoverOrphan(presets, checkIdle=checkOrphanIdle) {
  try {
    if(!fs.lstatSync(lock).isDirectory() || !fs.lstatSync(file).isFile()) return false;
    const owner=fs.readFileSync(file,'utf8');
    const m=/^Plancia ([1-9]\d*) ([\w.-]+) (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)(?: engine=([1-9]\d*))?$/.exec(owner);
    if(!m || !Number.isFinite(Date.parse(m[3]))) return false;
    const preset=presets.find(p=>p.id===m[2] && managed(p));
    if(!preset) return false;
    for(const pid of [m[1],m[4]].filter(Boolean).map(Number)) {
      try {process.kill(pid,0);return false;} catch(e) {if(e.code!=='ESRCH') return false;}
    }
    if(!checkIdle(preset, m[4] || m[1])) return false;
    if(fs.readdirSync(lock).length!==1 || fs.readFileSync(file,'utf8')!==owner) return false;
    fs.unlinkSync(file);
    fs.rmdirSync(lock);
    return true;
  } catch {return false;}
}
module.exports={recoverOrphan,acquire,probe,foreignLock,managed};