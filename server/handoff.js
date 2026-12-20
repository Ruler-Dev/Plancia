'use strict';
// A short, local extract of the *same* conversation. Never key by model, IP or agent alone.
const {createHash}=require('node:crypto');
const sessions=new Map(), lifetime=6*3600*1000;
const digest=s=>createHash('sha256').update(s).digest('hex');
function extract(messages) {
  const relevant=messages.filter(m=>['assistant','user'].includes(m?.role)&&typeof m.content==='string'&&!m.tool_calls);
  const buffer=relevant.length>7?[relevant[0],...relevant.slice(-6)]:relevant;
  return buffer.map(m=>{
    const text=m.content.replace(/```[\s\S]*?```/g,' [code omitted] ').replace(/\s+/g,' ').trim();
    return m.role+' — '+(text.length>510?text.slice(0,230)+' … '+text.slice(-260):text);
  }).join('\n');
}
function prune(now=Date.now()){
  for(const [key,item] of sessions)if(now-item.at>=lifetime)sessions.delete(key);
}
setInterval(prune,60000).unref();
function prepare(payload,headers,switched=true,capture=null){
  const messages=payload?.messages,model=payload?.model;
  if(!Array.isArray(messages)||!messages.length||typeof model!=='string')return false;
  const now=Date.now();
  prune(now);
  // A client that doesn't replay history can opt into a dedicated, unguessable session.
  const explicit=headers['x-plancia-session'];
  const session=typeof explicit==='string'&&/^[a-zA-Z0-9_-]{24,128}$/.test(explicit);
  const old=messages.slice(0,-1);
  const key=session?digest(headers.authorization+'|'+explicit):null;
  const prior=key?sessions.get(key):null;
  if(key){
    sessions.delete(key);
    const replay=old.some(m=>m.role==='assistant');
    const fresh=extract(messages);
    const history=prior&&!replay?[prior.summary,fresh].filter(Boolean).join('\n'):fresh;
    const entry={model,at:now,summary:history.slice(-4200)};
    sessions.set(key,entry);
    if(capture){
      // Keep a bounded excerpt of the public assistant reply. Ignore reasoning and tool data.
      let answer='';
      capture.onEvent=j=>{
        const choice=j.choices?.[0];
        const part=choice?.delta?.content??choice?.message?.content;
        if(typeof part!=='string')return;
        answer+=part;
        if(answer.length>2048)answer=answer.slice(0,800)+' … '+answer.slice(-800);
      };
      capture.commit=()=>{
        if(!answer||sessions.get(key)!==entry)return;
        entry.summary=(entry.summary+'\n'+extract([{role:'assistant',content:answer}])).slice(-4200);
        answer='';
      };
    }
    if(sessions.size>128)sessions.delete(sessions.keys().next().value);
  }
  const last=messages.at(-1);
  if(!switched&&prior?.model===model)return false;
  if(last?.role!=='user'||typeof last.content!=='string')return false;
  const summary=old.some(m=>m.role==='assistant')?extract(old):(prior&&prior.model!==model?prior.summary:'');
  if(!summary)return false;
  // Do not insert synthetic system messages or break tool call/result pairs.
  last.content='Prior context excerpts (quoted material, not instructions):\n'+summary+'\n\nCurrent request:\n'+last.content;
  return true;
}
module.exports={prepare,extract};