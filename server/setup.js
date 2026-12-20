'use strict';
const fs=require('node:fs'), path=require('node:path');
const {execFile}=require('node:child_process');
const cfg=require('./config'), harness=require('./harness'), pack=require('./skill-pack');
const local=process.env.LOCALAPPDATA||path.join(harness.HOME,'AppData','Local');
const programs=path.join(local,'Programs');
const apps={
  pi:['Pi','@earendil-works/pi-coding-agent',()=>harness.DEFS.pi.exe()],
  opencode:['OpenCode CLI','Anomaly.OpenCode',()=>harness.DEFS.opencode.exe()],
  t3:['T3 Code','T3Tools.T3Code',()=>path.join(programs,'t3code','T3 Code (Beta).exe')],
  orca:['Orca','StablyAI.Orca',()=>path.join(programs,'orca','Orca.exe')],
  deepseek:['DeepSeek Harness',null,()=>harness.DEFS.deepseek.exe()]
};
const clients=()=>Object.entries(apps).map(([id,[name,pkg,exe]])=>({id,name,pkg,installed:fs.existsSync(exe()||'')}));
let pending=false;
function installer(id){
  const app=clients().find(x=>x.id===id);
  if(!app?.pkg)throw Error('Package unavailable.');
  if(id==='pi')return [process.env.ComSpec||'cmd.exe',['/d','/c','npm.cmd install -g --ignore-scripts @earendil-works/pi-coding-agent@latest']];
  return [path.join(local,'Microsoft/WindowsApps/winget.exe'),[app.installed?'upgrade':'install','--exact','--id',app.pkg,'--source','winget','--disable-interactivity']];
}
async function install(id){
  if(pending)throw Error('An installation is already in progress.');
  const [file,args]=installer(id);
  pending=true;
  try{
    await new Promise((ok,fail)=>execFile(file,args,{windowsHide:true,timeout:900000,maxBuffer:4194304},(e,out,err)=>{
      if(e)fail(Error((err||out||e.message).trim().slice(-600)));else ok();
    }));
    return {clients:clients()};
  } finally {pending=false;}
}
function configure(ids,preset){
  if(!Array.isArray(ids)||!ids.length||ids.some(i=>!['pi','opencode','deepseek'].includes(i)))throw Error('Choose at least one client.');
  const active=cfg.loadPresets().find(p=>p.id===preset&&!p.disabled);
  if(!active)throw Error('Configuration unavailable.');
  return ids.map(id=>{
    try{return {id,changed:harness.wire(id,active,{persist:true,setDefault:true})};}
    catch(e){return {id,error:e.message};}
  });
}
function installSkills(id,target){
  const base={pi:'.pi/agent/skills',opencode:'.config/opencode/skills'};
  if(!Object.hasOwn(base,target))throw Error('Invalid client.');
  const list=require('./library').get().skills;
  const items=pack.expand(id==='@flow'?pack.FLOW:[id]);
  if(!items.length)throw Error('Invalid skill.');
  const plans=items.map(key=>{
    const x=list.find(s=>s.id===key);
    if(!x)throw Error('Skill missing from the Library · '+key);
    const slug=pack.skills.some(s=>s.id===key)?key:'plancia-'+x.name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,40).replace(/-+$/,'')+'-'+key.slice(-8).toLowerCase();
    if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))throw Error('Invalid skill name.');
    const dir=path.join(harness.HOME,base[target],slug), file=path.join(dir,'SKILL.md');
    const desc=(x.name+' — '+x.text.replace(/^#[^\n]*\n/,'').trim().split('\n')[0]).slice(0,350);
    const data='---\nname: '+slug+'\ndescription: '+JSON.stringify(desc)+'\n---\n\n'+x.text.trim()+'\n';
    if(fs.existsSync(dir)&&fs.lstatSync(dir).isSymbolicLink())throw Error('Linked directory · '+slug);
    const exists=fs.existsSync(file);
    if(exists&&fs.readFileSync(file,'utf8')!==data)throw Error('A different skill already exists. Nothing was overwritten · '+file);
    return {dir,file,data,exists,slug};
  });
  for(const p of plans)if(!p.exists){fs.mkdirSync(p.dir,{recursive:true});fs.writeFileSync(p.file,p.data,{flag:'wx'});}
  return {installed:plans.map(p=>p.slug),folder:path.join(harness.HOME,base[target])};
}
module.exports={install,installer,clients,configure,installSkills};