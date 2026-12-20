'use strict';
// Versioned examples. Local overrides live under PLANCIA_DATA and never enter a checkout.
const fs=require('node:fs');
function seed(cfg){
 const defaults=require('./defaults.json');
 for(const [key,field] of [['presets','presets'],['catalog','items']]){
   const file=cfg.files[key];
   if(fs.existsSync(file))continue;
   const content=JSON.stringify(defaults[field]).replaceAll('%LOCALAPPDATA%',()=>JSON.stringify(process.env.LOCALAPPDATA||'C:\\Programs').slice(1,-1));
   cfg.writeJson(file,{[field]:JSON.parse(content)});
 }
}
module.exports={seed};