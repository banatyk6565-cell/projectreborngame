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
