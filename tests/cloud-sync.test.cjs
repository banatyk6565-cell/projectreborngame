'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {Server,utils}=require('ssh2');
const {config,configured,verifyTrigger,fetchReport,REPORT_PATH,MAX_REPORT_BYTES}=require('../lib/playerhub-sftp');
const {makeHandler}=require('../lib/player-hub');
const NOW=1798236000000;
const ownerId='123456789012345678',userId='234567890123456789';
const token='9'.repeat(64);
const pin='SHA256:'+crypto.createHash('sha256').update('fake').digest('base64').replace(/=+$/,'');
const env={GRAYFALL_SFTP_HOST:'localhost.example',GRAYFALL_SFTP_PORT:'22',GRAYFALL_SFTP_USER:'test',GRAYFALL_SFTP_PASSWORD:'secret',GRAYFALL_SFTP_HOSTKEY:pin,GRAYFALL_CLOUD_TRIGGER:token};
const report=(time=NOW)=>'GRAYFALL-PLAYER-HUB-2\t'+time+'\nFranek\tx-1\tTest Name\tMechanik\t0\t50\t12.5\t84\tFitness=5\tABCD12345678\nEND\t1\n';
test('SFTP config requires trusted fingerprint and a dedicated cron secret',()=>{
 assert.ok(configured(env));assert.ok(config(env).hostVerifier(Buffer.from('fake')));
 assert.equal(config(env).hostVerifier(Buffer.from('different')),false);
 assert.equal(configured({...env,GRAYFALL_SFTP_HOSTKEY:''}),false);
 assert.equal(configured({...env,GRAYFALL_CLOUD_TRIGGER:'short'}),false);
 assert.equal(configured({...env,GRAYFALL_SFTP_PORT:'70000'}),false);
 assert.equal(verifyTrigger('Bearer '+token,env),true);
 assert.equal(verifyTrigger('Bearer '+'a'.repeat(64),env),false);
 assert.equal(verifyTrigger(token,env),false);
});
test('real local SSH/SFTP: pinned key, fixed filename, bounded read, missing file and no auth with wrong key',async()=>{
 // ssh2 accepts OpenSSH private or RSA/EC PEM. Use generated RSA PKCS1 to ensure compatibility.
 const rsa=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const pem=rsa.privateKey.export({format:'pem',type:'pkcs1'});
 const parsed=utils.parseKey(pem);assert.ok(!(parsed instanceof Error));
 const actualPin='SHA256:'+crypto.createHash('sha256').update(parsed.getPublicSSH()).digest('base64').replace(/=+$/,'');
 let bytes=Buffer.from(report()),missing=false, auth=0;
 const active=new Set();const stats=()=>({mode:0o100644,uid:1,gid:1,size:bytes.length,atime:1,mtime:2});
 const sc=utils.sftp.STATUS_CODE;
 const server=new Server({hostKeys:[pem]},c=>{
   active.add(c);c.on('error',()=>{});c.on('close',()=>active.delete(c));
   c.on('authentication',ctx=>{auth++;if(ctx.method==='password'&&ctx.username==='test'&&ctx.password==='secret')ctx.accept();else ctx.reject(['password'])});
   c.on('ready',()=>c.on('session',accept=>{const session=accept();session.on('sftp',accept=>{
     const s=accept();
     const attrs=(req,path)=>{if(path!==REPORT_PATH||missing)s.status(req,sc.NO_SUCH_FILE);else s.attrs(req,stats())};
     s.on('STAT',attrs);s.on('LSTAT',attrs);
     s.on('OPEN',(req,path)=>{if(path!==REPORT_PATH||missing)s.status(req,sc.NO_SUCH_FILE);else s.handle(req,Buffer.from('test'))});
     s.on('FSTAT',(req)=>s.attrs(req,stats()));
     s.on('READ',(req,h,offset,n)=>{if(offset>=bytes.length)s.status(req,sc.EOF);else s.data(req,bytes.subarray(offset,Math.min(offset+n,bytes.length)))});
     s.on('CLOSE',req=>s.status(req,sc.OK));
   })}));
 });
 try{
   await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
   const local={...env,GRAYFALL_SFTP_HOST:'127.0.0.1',GRAYFALL_SFTP_PORT:String(server.address().port),GRAYFALL_SFTP_HOSTKEY:actualPin};
   assert.equal(await fetchReport({env:local,timeoutMs:4000}),report());
   const before=auth;
   await assert.rejects(fetchReport({env:{...local,GRAYFALL_SFTP_HOSTKEY:pin},timeoutMs:4000}),{code:'CLOUD_HOSTKEY_OR_CONNECTION'});
   assert.equal(auth,before);
   bytes=Buffer.alloc(MAX_REPORT_BYTES+1);
   await assert.rejects(fetchReport({env:local,timeoutMs:4000}),{code:'CLOUD_REPORT_SIZE'});
   missing=true;
   await assert.rejects(fetchReport({env:local,timeoutMs:4000}),{code:'CLOUD_REPORT_MISSING'});
 }finally{for(const c of active)c.end();await new Promise(r=>server.close(r))}
});
process.env.SESSION_SECRET='test-only';
const response=()=>({code:200,setHeader(){},status(n){this.code=n;return this},json(x){this.body=x;return this}});
const req=(method,action,id=ownerId,headers={})=>({method,query:{action},body:{report:'fake override',host:'attacker.example'},headers:{cookie:'grayfall_session='+id,host:'grayfall.pl',origin:'https://grayfall.pl','content-type':'application/json','x-grayfall':'playerhub',...headers}});
function harness({raw=report(),state='OK',verified=true,configOk=true,pullError=null}={}){
 const calls=[];let reads=0;
 const handler=makeHandler({clock:()=>NOW,cloudConfigured:()=>configOk,checkTrigger:h=>verifyTrigger(h,env),pull:async()=>{reads++;if(pullError)throw pullError;return raw},db:async cmd=>{
  calls.push(cmd);
  if(cmd[0]==='SET')return cmd[1].endsWith('cloud-rate')?state:'OK';
  if(cmd[0]==='EVAL')return JSON.stringify({ok:true,saved:1,linked:1});
  if(cmd[0]==='GET')return null;
  return null;
 },cookieParser:x=>({grayfall_session:x?.split('=')[1]}),sessionVerifier:id=>id?{id,roles:id===ownerId?['794629074391531521']:[],oauthStateVerified:verified}:null});
 return {calls,handler,get reads(){return reads}};
}
test('cloud trigger and owner check auth; browser cannot override file, host or report',async()=>{
 const h=harness();
 for(const [request,status] of [
  [req('POST','cloud-sync',''),403],
  [req('GET','cloud-sync','',{authorization:'Bearer '+token}),405],
  [req('POST','cloud-check',userId),403],
  [req('POST','cloud-check',ownerId,{origin:'https://evil.example'}),403],
  [req('POST','cloud-check',''),401],
 ]){const r=response();await h.handler(request,r);assert.equal(r.code,status)}
 const unverified=harness({verified:false}),r0=response();await unverified.handler(req('POST','cloud-check'),r0);assert.equal(r0.code,401);assert.equal(unverified.reads,0);
 assert.equal(h.reads,0);assert.equal(h.calls.length,0);
 const r=response();await h.handler(req('POST','cloud-sync','',{authorization:'Bearer '+token}),r);
 assert.equal(r.code,200);assert.equal(r.body.state,'synced');assert.equal(h.reads,1);
 const cmd=h.calls.find(c=>c[0]==='EVAL');assert.equal(cmd.at(-1),'cloud-pull');
 assert.ok(!JSON.stringify(cmd).includes('ABCD12345678'));assert.ok(!JSON.stringify(cmd).includes('attacker.example'));
 assert.ok(!JSON.stringify(r.body).includes('Franek'));assert.equal(r.body.saved,1);
});
test('duplicate throttling, stale, invalid and connection failure do not write game profile',async()=>{
 for(const [options,expected,status,reads] of [
   [{state:null},'throttled',200,0],
   [{raw:report(NOW-901000)},'stale',200,1],
   [{raw:'invalid'},'error',503,1],
   [{pullError:Object.assign(new Error('secret data'),{code:'CLOUD_CONNECTION'})},'error',503,1],
   [{configOk:false},undefined,503,0]
 ]){
  const h=harness(options),r=response();await h.handler(req('POST','cloud-check'),r);assert.equal(r.code,status);assert.equal(r.body.state,expected);assert.equal(h.reads,reads);assert.ok(!h.calls.some(c=>c[0]==='EVAL'));assert.ok(!JSON.stringify(r.body).includes('secret data'));
 }
});

const {configureCron,URL,TITLE}=require('../lib/playerhub-cron');
const fakeApiKey='test_api_key_for_cron_only';
const jobToken='gfcron_'+'aa'.repeat(32);
test('cron configuration creates fixed 3 minute POST job, updates matching job, never sends report or API key in payload',async()=>{
 for(const old of [[],[{jobId:71,title:TITLE,url:URL}]]){
   const requests=[];
   const id=await configureCron(fakeApiKey,jobToken,{request:async(url,opts)=>{
     requests.push({url,...opts});
     return {ok:true,status:200,json:async()=>opts.method==='GET'?{jobs:old}:{jobId:73}};
   }});
   assert.equal(id,old.length?71:73);assert.equal(requests.length,2);
   assert.equal(requests[0].url,'https://api.cron-job.org/jobs');
   const write=requests[1];assert.equal(write.method,old.length?'PATCH':'PUT');
   assert.equal(write.headers.Authorization,'Bearer '+fakeApiKey);
   assert.equal(write.redirect,'error');
   const job=JSON.parse(write.body).job;
   assert.equal(job.url,URL);assert.equal(job.requestMethod,1);assert.equal(job.enabled,true);assert.equal(job.saveResponses,false);
   assert.deepEqual(job.schedule.minutes,Array.from({length:20},(_,i)=>i*3));
   assert.equal(job.extendedData.headers.Authorization,'Bearer '+jobToken);
   assert.ok(!write.body.includes(fakeApiKey));
 }
 await assert.rejects(configureCron('bad\nheader',jobToken,{request:async()=>{throw Error('must not request')}}),{status:400});
 await assert.rejects(configureCron(fakeApiKey,jobToken,{request:async()=>({ok:false,status:403})}),{status:502});
 await assert.rejects(configureCron(fakeApiKey,jobToken,{request:async()=>({ok:true,json:async()=>({jobs:[{jobId:1,title:TITLE,url:URL},{jobId:2,title:TITLE,url:URL}]})})}),{status:502});
});
test('CLOUD2 setup requires verified owner, origin, and stores only narrow credential hash after success',async()=>{
 const calls=[], stored=new Map();let configured=0, reads=0;
 const handler=makeHandler({clock:()=>NOW,random:()=>Buffer.alloc(32,0xaa),cloudConfigured:()=>true,checkTrigger:()=>false,pull:async()=>{reads++;return report()},setupCron:async(key,token)=>{
   configured++;assert.equal(key,fakeApiKey);assert.equal(token,jobToken);return 123;
 },db:async cmd=>{
   calls.push(cmd);
   if(cmd[0]==='SET'){stored.set(cmd[1],cmd[2]);return 'OK'}
   if(cmd[0]==='GET')return stored.get(cmd[1])||null;
   if(cmd[0]==='EVAL')return JSON.stringify({ok:true,saved:1,linked:1});
   return null;
 },cookieParser:x=>({grayfall_session:x?.split('=')[1]}),sessionVerifier:id=>id?{id,roles:id===ownerId?['794629074391531521']:[],oauthStateVerified:true}:null});
 const setup=(id=ownerId,headers={})=>({...req('POST','cloud-schedule',id,headers),body:{apiKey:fakeApiKey}});
 for(const q of [setup(userId),setup(ownerId,{origin:'https://evil.example'}),setup('')]){
   const r=response();await handler(q,r);assert.ok(r.code===403||r.code===401)
 }
 assert.equal(configured,0);
 let r=response();await handler(setup(),r);
 assert.equal(r.code,200);assert.equal(r.body.jobId,123);assert.equal(configured,1);
 assert.ok(!JSON.stringify(calls).includes(fakeApiKey));assert.ok(!JSON.stringify(calls).includes(jobToken));
 assert.ok(calls.some(c=>c[0]==='SET'&&c[1].endsWith('cloud-scheduler-key')&&c[2]===crypto.createHash('sha256').update(jobToken).digest('hex')));
 r=response();await handler(req('POST','cloud-sync','',{authorization:'Bearer '+jobToken}),r);
 assert.equal(r.code,200);assert.equal(r.body.state,'synced');assert.equal(reads,1);
 assert.ok(calls.some(c=>c[0]==='SET'&&c[1].endsWith('cloud-cron-at')));
 r=response();await handler(req('POST','cloud-sync','',{authorization:'Bearer gfcron_'+'b'.repeat(64)}),r);
 assert.equal(r.code,403);assert.equal(reads,1);
});
test('CLOUD2 fallback requires pending or linked verified player, checks freshness, hides aggregates and uses shared limiter',async()=>{
 for(const [bound,pending,age,expected,reads] of [
   [null,null,999999,undefined,0],['hash',null,60000,'recent',0],['hash',null,300000,'synced',1],[null,'codeHash',180000,'synced',1]
 ]){
   let pulls=0;const calls=[];
   const handler=makeHandler({clock:()=>NOW,cloudConfigured:()=>true,pull:async()=>{pulls++;return report()},db:async cmd=>{
     calls.push(cmd);
     if(cmd[0]==='HGET')return bound;
     if(cmd[0]==='GET'&&cmd[1].includes('pending:'))return pending;
     if(cmd[0]==='GET'&&cmd[1].endsWith('cloud-status'))return JSON.stringify({checkedAt:NOW-age});
     if(cmd[0]==='SET')return 'OK';
     if(cmd[0]==='EVAL')return JSON.stringify({ok:true,linked:1,saved:3});
     return null;
   },cookieParser:x=>({grayfall_session:x?.split('=')[1]}),sessionVerifier:id=>id?{id,roles:[],oauthStateVerified:true}:null});
   const r=response();await handler(req('POST','cloud-refresh',userId),r);
   assert.equal(r.code,expected?200:403);assert.equal(r.body.state,expected);assert.equal(pulls,reads);
   assert.equal(r.body.linked,undefined);assert.equal(r.body.saved,undefined);
   if(reads)assert.ok(calls.some(c=>c[0]==='SET'&&c[1].endsWith('cloud-rate')&&c.at(-1)===120));
 }
});

test('CLOUD2 accepts opaque provider key punctuation, optional copied Bearer prefix, and rejects header injection',async()=>{
 const sample='fake.v2/abc+def==:test~';
 for(const key of [sample,'  '+sample+'  ','Bearer '+sample,'Authorization: Bearer '+sample]){
   let calls=0;
   await configureCron(key,jobToken,{request:async(url,opts)=>{
     assert.equal(opts.headers.Authorization,'Bearer '+sample);
     calls++;
     return {ok:true,status:200,json:async()=>opts.method==='GET'?{jobs:[]}:{jobId:9}};
   }});
   assert.equal(calls,2);
 }
 for(const key of ['',null,'fake\r\nX-Injected: test','fake key','x'.repeat(1025)]){
   await assert.rejects(configureCron(key,jobToken,{request:async()=>{throw Error('must not request')}}),{status:400});
 }
});
