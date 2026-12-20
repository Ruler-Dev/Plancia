'use strict';
const assert=require('node:assert/strict');
const {access,permitted}=require('../server/tail-dashboard');
const own={TailscaleIPs:['100.64.0.1'],UserID:10};
const status={BackendState:'Running',Self:own,Peer:{
  remote:{UserID:10,TailscaleIPs:['100.64.0.2']},
  foreign:{UserID:11,TailscaleIPs:['100.64.0.3']},
  tagged:{UserID:10,Tags:['tag:server'],TailscaleIPs:['100.64.0.4']},
  expired:{UserID:10,Expired:true,TailscaleIPs:['100.64.0.5']}
}};
const policy=access(status);
assert.deepEqual([...policy.allowed],['100.64.0.1','100.64.0.2']);
assert.equal(access({...status,BackendState:'Stopped'}),null);
const req={url:'/api/state',method:'GET',headers:{host:'plancia.local'},
  socket:{remoteAddress:'100.64.0.2',localAddress:'100.64.0.1',localPort:80}};
assert(permitted(req,policy));
assert(!permitted({...req,socket:{...req.socket,remoteAddress:'100.64.0.3'}},policy));
assert(!permitted({...req,headers:{host:'example.test'}},policy));
assert(!permitted({...req,method:'POST'},policy));
assert(!permitted({...req,headers:{...req.headers,origin:'http://example.test'}},policy));
assert(permitted({...req,method:'POST',headers:{...req.headers,origin:'http://plancia.local'}},policy));
console.log('Private dashboard access checks passed.');
