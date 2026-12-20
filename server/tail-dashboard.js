'use strict';
// Optional private dashboard. Keep the existing loopback UI and its API token check.
const http = require('node:http');
const { execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { promisify } = require('node:util');
const run = promisify(execFile);

function access(status) {
  const self = status.Self;
  if (status.BackendState !== 'Running' || !Number.isSafeInteger(self?.UserID) ||
      self.UserID <= 0 || self.Tags?.length) return null;
  const ip = self.TailscaleIPs?.find(ip => /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(ip));
  if (!ip) return null;
  const peers = Object.values(status.Peer || {}).filter(p =>
    p.UserID === self.UserID && !p.Tags?.length && !p.Expired && !p.ShareeNode);
  return {ip, allowed:new Set([ip,...peers.flatMap(p=>p.TailscaleIPs || [])])};
}

function permitted(req, policy) {
  if (!policy || !policy.allowed.has(req.socket.remoteAddress) || req.socket.localAddress !== policy.ip) return false;
  const suffix = req.socket.localPort === 80 ? '' : ':' + req.socket.localPort;
  const host = req.headers.host;
  if (host !== policy.ip + suffix && host !== 'plancia.local' + suffix) return false;
  if (!/^\/(?![\/\\])/.test(req.url)) return false;
  if (req.headers.origin && req.headers.origin !== 'http://' + host) return false;
  if (req.headers['sec-fetch-site'] === 'cross-site' && req.url !== '/') return false;
  return req.method === 'GET' || (req.method === 'POST' && req.headers.origin === 'http://' + host);
}

function forward(req,res,port) {
  const headers = {host:'127.0.0.1:'+port,connection:'close'};
  for (const k of ['accept','content-type','content-length','x-plancia-token','user-agent','range']) {
    if (req.headers[k] !== undefined) headers[k]=req.headers[k];
  }
  const up = http.request({host:'127.0.0.1',port,path:req.url,method:req.method,headers}, response=>{
    res.writeHead(response.statusCode,{...response.headers,'x-frame-options':'DENY','referrer-policy':'no-referrer'});
    response.on('error',()=>res.destroy()).pipe(res);
  });
  up.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
  res.on('close',()=>up.destroy());
  req.on('error',()=>up.destroy()).pipe(up);
}

function start(settingsFile,parent) {
  const servers = new Map(), sockets = new Set();
  let policy, updating=false;
  function close() {
    policy=null;
    for(const srv of servers.values()) srv.close();
    servers.clear();
    for(const s of sockets) s.destroy();
  }
  function settings() {
    const s=JSON.parse(fs.readFileSync(settingsFile,'utf8'));
    return s.tailscale===true && s.tailDashboard===true ? s.uiPort || 8894 : null;
  }
  async function sync() {
    if (updating) return;
    updating=true;
    try {
      const port=settings();
      if(!port){close();return;}
      const exe=path.join(process.env.ProgramFiles || 'C:\\Program Files','Tailscale','tailscale.exe');
      const {stdout}=await run(exe,['status','--json'],{windowsHide:true,timeout:5000,maxBuffer:4194304});
      const next=access(JSON.parse(stdout));
      if (!next || settings() !== port){close();return;}
      if(policy?.ip!==next.ip || policy.port!==port) close();
      policy={...next,port};
      for(const s of sockets) if(!policy.allowed.has(s.remoteAddress))s.destroy();
      for(const listenPort of new Set([80,port])) {
        if(servers.has(listenPort))continue;
        const srv=http.createServer((req,res)=>{
          if(!permitted(req,policy)){res.writeHead(403);res.end();return;}
          forward(req,res,port);
        });
        srv.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s));});
        srv.on('error',e=>{servers.delete(listenPort);console.error(e.message);});
        servers.set(listenPort,srv);
        srv.listen(listenPort,next.ip);
      }
    } catch {close();} finally {updating=false;}
  }
  setInterval(()=>{
    try {process.kill(parent,0);} catch {close();process.exit(0);}
    try {if(!settings())close();} catch {close();}
  },1000);
  setInterval(sync,10000);
  sync();
}
if(require.main===module)start(process.argv[2],Number(process.argv[3]));
module.exports={access,permitted,forward};
