const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {normalizeSnapshot,makeHandler}=require('../lib/player-hub');
const {sign}=require('../lib/session');
const auth=require('../api/auth/[action]');
process.env.SESSION_SECRET='test-only-not-production';
const NOW=1798236000000;
const uid='123456789012345678';
const other='234567890123456789';
const ownerRole='794629074391531521';
const token='a'.repeat(64);
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const response=()=>({code:200,headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(x){this.body=x;return this},send(x){this.body=x;return this},writeHead(n,h){this.code=n;Object.assign(this.headers,h)},end(){}});
const req=(method,action,id=uid,body={},headers={})=>({method,query:{action},body,headers:{cookie:'grayfall_session='+id,host:'grayfall.pl',origin:'https://grayfall.pl','content-type':'application/json','x-grayfall':'playerhub',...headers}});
const record={account:'Franek',characterId:'x-1',name:'Żaneta Test',profession:'Mechanik',kills:50,hours:24,health:87.4,skills:{Strength:5,Aiming:3,Fake:99},dead:false,code:'ACED-1234-BEEF'};
test('normalizacja: poprawne UTF-8, ukryty login, znane umiejętności, kod skrócony do hash',()=>{const r=normalizeSnapshot({capturedAt:NOW,players:[record]},NOW).players[0];assert.equal(r.account,hash('Franek'));assert.equal(r.name,'Żaneta Test');assert.equal(r.codeHash,hash('ACED1234BEEF'));assert.deepEqual(r.skills,{Strength:5,Aiming:3});assert.equal(r.health,87.4)});
test('odrzucone powtórki, złe ID i stare raporty',()=>{for(const r of [{capturedAt:NOW-999999,players:[record]},{capturedAt:NOW,players:[record,record]},{capturedAt:NOW,players:[{...record,characterId:'../../x'}]}])assert.throws(()=>normalizeSnapshot(r,NOW))});
test('brak statystyk to null, nie zero',()=>{const r=normalizeSnapshot({capturedAt:NOW,players:[{...record,kills:'17',health:101,hours:undefined,skills:{Strength:12}}]},NOW).players[0];assert.equal(r.kills,null);assert.equal(r.health,null);assert.equal(r.hours,null);assert.deepEqual(r.skills,{})});
function client(db,verified=true){return makeHandler({db,clock:()=>NOW,random:n=>Buffer.alloc(n,0xab),cookieParser:x=>({grayfall_session:x?.split('=')[1]}),sessionVerifier:id=>id?{id,roles:id===uid?[ownerRole]:[],oauthStateVerified:verified}:null})}
test('odczyt prywatny po Discord ID; klient nie może wskazać innego profilu',async()=>{const profile={activeId:'secret:x-1',characters:[{id:'secret:x-1',name:'Test',kills:5}],optIn:false};let reads=[];const handler=client(async cmd=>{reads.push(cmd);if(cmd[0]==='HGET'&&cmd[1].endsWith('profiles'))return JSON.stringify(profile);if(cmd[0]==='HGET')return 'hash';if(cmd[0]==='GET')return null;return [String(NOW),String(NOW)]});const q=req('GET','profile');q.query.userId=other;const res=response();await handler(q,res);assert.equal(res.code,200);assert.equal(res.body.characters[0].id,'x-1');assert.equal(res.body.owner,true);assert.ok(reads.filter(x=>x[0]==='HGET').every(x=>x[2]===uid));assert.ok(!JSON.stringify(res.body).includes('secret'))});
test('brak sesji oraz CSRF blokują operacje zapisu',async()=>{let calls=0;const h=client(async()=>{calls++});let r=response();await h(req('GET','profile',''),r);assert.equal(r.code,401);r=response();await h(req('POST','pair',uid,{}, {origin:'https://evil.example'}),r);assert.equal(r.code,403);assert.equal(calls,0)});
test('starsza sesja wymaga ponownego logowania przed parowaniem',async()=>{const h=client(async()=>assert.fail('write'),false);const r=response();await h(req('POST','pair'),r);assert.equal(r.code,401)});
test('tylko owner może wymieniać sekret mostu',async()=>{const h=client(async cmd=>{assert.equal(cmd[0],'SET');assert.equal(cmd[2],hash('ab'.repeat(32)));return 'OK'});let r=response();await h(req('POST','bridge-key',other),r);assert.equal(r.code,403);r=response();await h(req('POST','bridge-key'),r);assert.equal(r.code,200);assert.equal(r.body.token,'ab'.repeat(32))});
test('parowanie: limit i jednorazowa ważność kontrolowana przez skrypt',async()=>{for(const [result,status] of [[1,200],[0,409],[-1,429]]){const h=client(async cmd=>{assert.equal(cmd[0],'EVAL');assert.ok(cmd[1].includes("'EX',600"));assert.ok(cmd[1].includes("'NX','EX',30"));return result});const r=response();await h(req('POST','pair'),r);assert.equal(r.code,status);if(status===200)assert.equal(r.body.code,'ABAB-ABAB-ABAB')}});
test('most bez tokenu nie zapisuje danych; poprawny token wysyła zatwierdzone dane do atomowej operacji',async()=>{let seen=[];const h=client(async cmd=>{seen.push(cmd);return cmd[0]==='GET'?hash(token):JSON.stringify({ok:true,saved:1,linked:1})});let r=response();await h(req('POST','sync','',{capturedAt:NOW,players:[record]}),r);assert.equal(r.code,403);assert.equal(seen.length,0);r=response();await h(req('POST','sync','',{capturedAt:NOW,players:[record]},{authorization:'Bearer '+token}),r);assert.equal(r.code,200);assert.equal(r.body.saved,1);const encoded=seen[1].find(v=>typeof v==='string'&&v.startsWith('{"capturedAt"'));assert.ok(!encoded.includes('Franek'));assert.ok(!encoded.includes('ACED-1234-BEEF'))});
test('OAuth: generuje stan, odrzuca zły callback przed wymianą tokenu',async()=>{process.env.DISCORD_CLIENT_ID='test-id';process.env.DISCORD_REDIRECT_URI='https://grayfall.pl/api/auth/callback';const r=response();await auth({query:{action:'login',next:'player'},headers:{host:'grayfall.pl'}},r);assert.equal(r.code,302);const url=new URL(r.headers.Location);assert.equal(url.hostname,'discord.com');assert.match(url.searchParams.get('state'),/^[a-f0-9]{64}$/);assert.match(r.headers['Set-Cookie'],/HttpOnly/);const bad=response();await auth({query:{action:'callback',code:'test',state:'wrong'},headers:{cookie:r.headers['Set-Cookie'].split(';')[0]}},bad);assert.equal(bad.code,302);assert.equal(bad.headers.Location,'/?login=error')});
test('OAuth: poprawny stan, powrót do Player Hub i podpisana sesja',async()=>{
  process.env.DISCORD_CLIENT_SECRET='test-secret';process.env.DISCORD_GUILD_ID='test-guild';
  const original=global.fetch;
  try{
    global.fetch=async url=>({ok:true,json:async()=>url.endsWith('/token')?{access_token:'test-access'}:url.endsWith('/member')?{roles:[ownerRole]}:{id:uid,username:'Test',global_name:'Test',avatar:null,discriminator:'0'}});
    const login=response();await auth({query:{action:'login',next:'player'},headers:{host:'grayfall.pl'}},login);
    const state=new URL(login.headers.Location).searchParams.get('state');
    const callback=response();await auth({query:{action:'callback',code:'test',state},headers:{cookie:login.headers['Set-Cookie'].split(';')[0]}},callback);
    assert.equal(callback.code,302);assert.equal(callback.headers.Location,'/player.html');
    const sessionCookie=callback.headers['Set-Cookie'].find(x=>x.startsWith('grayfall_session='));
    const {parseCookies}=require('../lib/cookies');const {verify}=require('../lib/session');
    const session=verify(parseCookies(sessionCookie).grayfall_session,process.env.SESSION_SECRET);
    assert.equal(session.id,uid);assert.equal(session.oauthStateVerified,true);assert.ok(session.roles.includes(ownerRole));
  }finally{global.fetch=original}
});
const {parseReport}=require('../lib/player-hub');
const file=(stamp=NOW)=>'GRAYFALL-PLAYER-HUB-2\t'+stamp+'\nFranek\tx-1\tŻaneta Test\tMechanik\t0\t50\t12.5\t84\tFitness=5,Strength=6\tABCD12345678\nEND\t1\n';
test('RC3 report: exact footer, timestamp, UTF8, fields, missing values',()=>{
  const parsed=parseReport(file());
  assert.equal(parsed.capturedAt,NOW);
  assert.equal(parsed.players[0].name,'Żaneta Test');
  assert.equal(parsed.players[0].hours,12.5);
  assert.equal(parsed.players[0].skills.Strength,6);
  assert.equal(parseReport('GRAYFALL-PLAYER-HUB-2\t'+NOW+'\nEND\t0\n').players.length,0);
  for(const raw of [file().replace('END\t1','END\t2'),file().replace('Fitness=5','Fitness=99'),file().replace('Fitness=5','Fitness=5,Fitness=6'),file().replace('50\t12.5','-1\t12.5'),file().replace('ABCD12345678','ABC'),file().replace('HUB-2','HUB-1')])assert.throws(()=>parseReport(raw));
});
test('RC3 import: owner only, verified session, origin protection, fresh reports, no client override', async()=>{
  const calls=[];
  const h=client(async cmd=>{calls.push(cmd);assert.equal(cmd[0],'EVAL');assert.equal(cmd.at(-1),'owner-import');return JSON.stringify({ok:true,linked:1,saved:1})});
  for(const [request,status] of [[req('POST','import-report',other,{report:file()}),403],[req('POST','import-report','',{report:file()}),401],[req('POST','import-report',uid,{report:file()},{origin:'https://evil.example'}),403],[req('POST','import-report',uid,{report:file(NOW-901000)}),400],[req('POST','import-report',uid,{report:'partial'}),400],[req('POST','sync','',{owner:true,mode:'owner-import',report:file()}),403]]) {
    const r=response();await h(request,r);assert.equal(r.code,status);
  }
  const old=client(async()=>assert.fail('write'),false), denied=response();await old(req('POST','import-report',uid,{report:file()}),denied);assert.equal(denied.code,401);
  assert.equal(calls.length,0);
  const r=response();await h(req('POST','import-report',uid,{report:file()}),r);assert.equal(r.code,200);assert.equal(r.body.linked,1);
  assert.equal(calls.length,1);const encoded=calls[0].find(x=>typeof x==='string'&&x.startsWith('{"capturedAt"'));
  assert.ok(!encoded.includes('Franek'));assert.ok(!encoded.includes('ABCD12345678'));
});
