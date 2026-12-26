'use strict';
const crypto = require('node:crypto');
const { verify } = require('./session');
const { parseCookies } = require('./cookies');
const { getAdminAccess } = require('./admin');
const { redis } = require('./admin-store');
const {fetchReport,configured,verifyTrigger}=require('./playerhub-sftp');
const {configureCron}=require('./playerhub-cron');

const PREFIX = process.env.VERCEL_ENV === 'preview' ? 'gf:preview:player:1:' : 'gf:player:1:';
const names = ['token','byGame','byDiscord','profiles','rank','rankData','meta'];
const keys = names.map(k => PREFIX + k);
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const err = (status, message) => Object.assign(new Error(message), { status });
const validId = x => typeof x === 'string' && /^\d{15,22}$/.test(x);
const accountId = x => digest(x.normalize('NFC'));
const text = (x, max, fallback = '') => typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0,max) || fallback : fallback;
const num = (x, max, integer = true) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max ? (integer ? Math.floor(x) : Math.round(x*10)/10) : null;
const SKILLS = ['Fitness','Strength','Sprinting','Lightfoot','Nimble','Sneak','Axe','Blunt','SmallBlunt','LongBlade','SmallBlade','Spear','Maintenance','Aiming','Reloading','Woodwork','Cooking','Farming','Doctor','Electricity','MetalWelding','Mechanics','Tailoring','Fishing','Trapping','PlantScavenging','Blacksmith','Carving','Masonry','Pottery','Glassmaking','Butchering','Husbandry','Tracking','FlintKnapping'];

function normalizeSnapshot(body, now = Date.now()) {
  if (!body || typeof body !== 'object' || !Number.isSafeInteger(body.capturedAt) || body.capturedAt < now-900000 || body.capturedAt > now+120000 || !Array.isArray(body.players) || body.players.length > 200) throw err(400,'Nieprawidłowy lub nieaktualny raport gry.');
  const seen = new Set();
  return {capturedAt:body.capturedAt, players:body.players.map(p=>{
    if (!p || typeof p.account !== 'string' || p.account.length < 1 || p.account.length > 128 || /[\x00-\x1f\x7f]/.test(p.account) || typeof p.characterId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(p.characterId)) throw err(400,'Nieprawidłowy identyfikator postaci.');
    const account = accountId(p.account);
    const id = account + ':' + p.characterId;
    if (seen.has(id)) throw err(400,'Powtórzona postać w raporcie.');
    seen.add(id);
    const skills = {};
    for (const k of SKILLS) {
      const n = num(p.skills?.[k],10);
      if (n !== null) skills[k]=n;
    }
    const code = typeof p.code === 'string' ? p.code.replace(/-/g,'').trim().toUpperCase() : '';
    return {account, id, name:text(p.name,100,'Nieznana postać'), profession:text(p.profession,70), dead:p.dead===true, kills:num(p.kills,100000000), hours:num(p.hours,10000000,false), health:num(p.health,100,false), skills, codeHash:/^[A-F0-9]{12}$/.test(code)?digest(code):''};
  })};
}

// Raw reports are accepted only in the authenticated owner-only import route.
function parseReport(raw) {
  const fail=()=>{throw err(400,'Niepełny lub nieprawidłowy raport RC3. Pobierz świeży plik z serwera gry.')};
  if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>250000)fail();
  const lines=raw.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
  const header=/^GRAYFALL-PLAYER-HUB-2\t(\d{13})$/.exec(lines[0]);
  if(!header||lines.length<2||lines.length>202||lines.at(-1)!=='END\t'+(lines.length-2))fail();
  const number=(s,max)=>{if(s==='')return null;if(!/^\d+(?:\.\d+)?$/.test(s)||!Number.isFinite(+s)||+s>max)fail();return +s};
  return {capturedAt:Number(header[1]),players:lines.slice(1,-1).map(line=>{
    const f=line.split('\t');
    if(f.length!==10||/[\x00-\x08\x0a-\x1f\x7f]/.test(line)||!['0','1'].includes(f[4])||(f[9]&&!/^[A-F0-9]{12}$/.test(f[9])))fail();
    const [account,characterId,name,profession,dead,kills,hours,health,rawSkills,code]=f;
    const skills={};
    for(const entry of rawSkills?rawSkills.split(','):[]){
      const m=/^([A-Za-z]+)=(\d{1,2})$/.exec(entry);
      if(!m||!SKILLS.includes(m[1])||Object.hasOwn(skills,m[1])||+m[2]>10)fail();
      skills[m[1]]=+m[2];
    }
    return {account,characterId,name,profession,dead:dead==='1',kills:number(kills,100000000),hours:number(hours,10000000),health:number(health,100),skills,code};
  })};
}

// Jedna atomowa operacja: unikalność parowania, jednorazowe kody, kolejność raportów
// i zapis wyłącznie powiązanych postaci. Brak danych nie jest równoważny zeru.
const SYNC_LUA = `
local token=redis.call('GET',KEYS[1])
if ARGV[5]~='owner-import' and ARGV[5]~='cloud-pull' and (not token or token~=ARGV[1]) then return cjson.encode({error='unauthorized'}) end
local input=cjson.decode(ARGV[2])
local previous=tonumber(redis.call('HGET',KEYS[7],'capturedAt') or '0')
if input.capturedAt<=previous then return cjson.encode({ok=true,duplicate=true,linked=0,saved=0}) end
local linked=0
local saved=0
for _,p in ipairs(input.players) do
  local uid=redis.call('HGET',KEYS[2],p.account)
  if p.codeHash~='' then
    local ckey=ARGV[3]..'code:'..p.codeHash
    local candidate=redis.call('GET',ckey)
    if candidate and redis.call('GET',ARGV[3]..'pending:'..candidate)==p.codeHash then
      local oldGame=redis.call('HGET',KEYS[3],candidate)
      if not uid and not oldGame then
        uid=candidate
        redis.call('HSET',KEYS[2],p.account,uid)
        redis.call('HSET',KEYS[3],uid,p.account)
        redis.call('DEL',ckey,ARGV[3]..'pending:'..uid)
        linked=linked+1
      end
    end
  end
  if uid then
    local raw=redis.call('HGET',KEYS[4],uid)
    local profile=raw and cjson.decode(raw) or {characters={},optIn=false}
    local chars=profile.characters or {}
    local filtered={}
    local prior=nil
    for _,c in ipairs(chars) do
      if c.id==p.id then prior=c else table.insert(filtered,c) end
    end
    if prior and prior.dead then p.dead=true end
    p.account=nil
    p.codeHash=nil
    p.updatedAt=input.capturedAt
    if next(p.skills)==nil then p.skills=cjson.decode('{}') end
    table.insert(filtered,1,p)
    while #filtered>20 do table.remove(filtered) end
    profile.characters=filtered
    if not p.dead or not profile.activeId or profile.activeId==p.id then profile.activeId=p.id end
    profile.updatedAt=input.capturedAt
    redis.call('HSET',KEYS[4],uid,cjson.encode(profile))
    if profile.optIn then
      local active=nil
      for _,c in ipairs(filtered) do if c.id==profile.activeId then active=c end end
      if active and not active.dead and type(active.kills)=='number' then
        redis.call('ZADD',KEYS[5],active.kills,uid)
        redis.call('HSET',KEYS[6],uid,cjson.encode({name=active.name,kills=active.kills,hours=active.hours}))
      else
        redis.call('ZREM',KEYS[5],uid)
        redis.call('HDEL',KEYS[6],uid)
      end
    end
    saved=saved+1
  end
end
redis.call('HSET',KEYS[7],'capturedAt',tostring(input.capturedAt),'receivedAt',ARGV[4])
return cjson.encode({ok=true,linked=linked,saved=saved})
`;
const PAIR_LUA = `
if redis.call('HGET',KEYS[1],ARGV[1]) then return 0 end
if not redis.call('SET',KEYS[2],'1','NX','EX',30) then return -1 end
local old=redis.call('GET',KEYS[3])
if old then redis.call('DEL',ARGV[4]..'code:'..old) end
redis.call('SET',KEYS[4],ARGV[1],'EX',600)
redis.call('SET',KEYS[3],ARGV[2],'EX',600)
return 1
`;
const OPT_LUA = `
local raw=redis.call('HGET',KEYS[1],ARGV[1])
if not raw then return 0 end
local p=cjson.decode(raw)
p.optIn=ARGV[2]=='1'
redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(p))
local active=nil
for _,c in ipairs(p.characters or {}) do if c.id==p.activeId then active=c end end
if p.optIn and active and not active.dead and type(active.kills)=='number' then
  redis.call('ZADD',KEYS[2],active.kills,ARGV[1])
  redis.call('HSET',KEYS[3],ARGV[1],cjson.encode({name=active.name,kills=active.kills,hours=active.hours}))
else
  redis.call('ZREM',KEYS[2],ARGV[1])
  redis.call('HDEL',KEYS[3],ARGV[1])
end
return 1
`;
const evalScript=(db,script,ks,args)=>db(['EVAL',script,ks.length,...ks,...args]);
const parse = x => x ? JSON.parse(x) : null;

const cloudErrorMessages={
  CLOUD_CONFIG:'Brak konfiguracji SFTP lub sekretu wyzwalacza w Vercel.',
  CLOUD_HOSTKEY_OR_CONNECTION:'Brak połączenia SFTP lub niezgodny odcisk klucza serwera.',
  CLOUD_CONNECTION:'Błąd połączenia lub uwierzytelnienia SFTP.',
  CLOUD_TIMEOUT:'Przekroczono czas połączenia SFTP.',
  CLOUD_SFTP:'Serwer nie udostępnił sesji SFTP.',
  CLOUD_REPORT_MISSING:'Brak raportu RC3 pod oczekiwaną ścieżką.',
  CLOUD_REPORT_SIZE:'Raport przekracza dozwolony rozmiar.',
  CLOUD_REPORT_READ:'Nie udało się odczytać raportu.',
  CLOUD_REPORT_CHANGED:'Raport zmienił się w czasie odczytu. Ponów próbę później.',
  CLOUD_REPORT_INVALID:'Niepoprawny format raportu.',
  CLOUD_STORE:'Nie udało się zapisać danych.'
};

function makeHandler({db=redis,sessionVerifier=verify,cookieParser=parseCookies,clock=Date.now,random=crypto.randomBytes,pull=fetchReport,cloudConfigured=configured,checkTrigger=verifyTrigger,setupCron=configureCron}={}) {
  const statusKey=PREFIX+'cloud-status';
  const schedulerKey=PREFIX+'cloud-scheduler-key';
  const cronHeartbeat=PREFIX+'cloud-cron-at';
  async function cloudSync(res,source='schedule'){
    const owner=source==='manual';
    if(!cloudConfigured())throw err(503,cloudErrorMessages.CLOUD_CONFIG);
    // Each run is time-bounded; a short shared lock prevents concurrent connections and abuse.
    if(source==='schedule')await db(['SET',cronHeartbeat,String(clock())]);
    if(await db(['SET',PREFIX+'cloud-rate','1','NX','EX',120])!=='OK')
      return res.status(200).json({ok:true,state:'throttled'});
    const finish=async (state,counts={})=>{
      const result={state,source,checkedAt:clock(),...counts};
      await db(['SET',statusKey,JSON.stringify(result)]);
      return res.status(200).json(source==='player'?{ok:true,state}:{ok:true,...result});
    };
    try{
      let parsed;
      try{parsed=parseReport(await pull())}catch(e){if(e.status===400)throw Object.assign(new Error('Invalid report'),{code:'CLOUD_REPORT_INVALID'});throw e}
      const now=clock();
      if(parsed.capturedAt<now-900000)return await finish('stale');
      let report;
      try{report=normalizeSnapshot(parsed,now)}catch{throw Object.assign(new Error('Invalid report'),{code:'CLOUD_REPORT_INVALID'})}
      const answer=parse(await evalScript(db,SYNC_LUA,keys,['',JSON.stringify(report),PREFIX,String(now),'cloud-pull']));
      if(!answer?.ok)throw Object.assign(new Error('Sync failed'),{code:'CLOUD_STORE'});
      return await finish(answer.duplicate?'duplicate':'synced',{linked:Number(answer.linked)||0,saved:Number(answer.saved)||0});
    }catch(e){
      const code=Object.hasOwn(cloudErrorMessages,e?.code)?e.code:'CLOUD_STORE';
      await db(['SET',statusKey,JSON.stringify({state:'error',source,checkedAt:clock(),code})]);
      return res.status(503).json({ok:false,state:'error',...(source==='player'?{}:{code}),error:owner?cloudErrorMessages[code]:'Synchronizacja SFTP nie powiodła się.'});
    }
  }
  return async function handler(req,res) {
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    try {
      const action=String(req.query?.action || 'profile');
      if (!['GET','POST'].includes(req.method)) throw err(405,'Metoda niedozwolona.');
      if(action==='cloud-sync'){
        if(req.method!=='POST')throw err(405,'Metoda niedozwolona.');
        if(process.env.VERCEL_ENV==='preview')throw err(403,'Synchronizacja chmurowa jest wyłączona w podglądzie.');
        const auth=req.headers.authorization;
        const scheduler=/^Bearer (gfcron_[a-f0-9]{64})$/.exec(auth||'');
        let allowed=checkTrigger(auth);
        if(!allowed&&scheduler){
          const stored=await db(['GET',schedulerKey]);
          if(typeof stored==='string'&&/^[a-f0-9]{64}$/.test(stored))
            allowed=crypto.timingSafeEqual(Buffer.from(stored,'hex'),Buffer.from(digest(scheduler[1]),'hex'));
        }
        if(!allowed)throw err(403,'Nieprawidłowy klucz wyzwalacza.');
        return await cloudSync(res);
      }
      if (action==='sync') {
        if(req.method!=='POST') throw err(405,'Metoda niedozwolona.');
        const m=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'');
        if(!m) throw err(403,'Brak klucza synchronizacji.');
        if ((await db(['GET',keys[0]]))!==digest(m[1])) throw err(403,'Nieprawidłowy klucz synchronizacji.');
        if (!req.headers['content-type']?.startsWith('application/json') || JSON.stringify(req.body||{}).length>250000) throw err(400,'Nieprawidłowy format raportu.');
        const report=normalizeSnapshot(req.body,clock());
        const answer=parse(await evalScript(db,SYNC_LUA,keys,[digest(m[1]),JSON.stringify(report),PREFIX,String(clock())]));
        if(answer?.error) throw err(403,'Nieprawidłowy klucz synchronizacji.');
        return res.status(200).json(answer);
      }
      const secret=process.env.SESSION_SECRET;
      if (!secret) throw err(503,'Logowanie chwilowo niedostępne.');
      const session=sessionVerifier(cookieParser(req.headers.cookie).grayfall_session,secret);
      if(!session || !validId(session.id)) throw err(401,'Zaloguj się przez Discord.');
      const uid=session.id;
      const isOwner=getAdminAccess(session.roles||[]).isOwner;
      if(req.method==='POST' && (req.headers.origin!=='https://'+req.headers.host || req.headers['x-grayfall']!=='playerhub' || !req.headers['content-type']?.startsWith('application/json'))) throw err(403,'Nieprawidłowe źródło żądania.');
      if (req.method==='POST' && !session.oauthStateVerified) throw err(401,'Zaloguj się ponownie przez Discord, aby potwierdzić sesję.');
      if(req.method==='POST' && action==='cloud-check'){
        if(!isOwner)throw err(403,'Tylko właściciel może uruchomić test SFTP.');
        if(process.env.VERCEL_ENV==='preview')throw err(403,'Synchronizacja chmurowa jest wyłączona w podglądzie.');
        return await cloudSync(res,'manual');
      }
      if(req.method==='POST' && action==='cloud-refresh'){
        if(process.env.VERCEL_ENV==='preview'||!cloudConfigured())return res.status(200).json({ok:true,state:'disabled'});
        const [bound,pending,last]=await Promise.all([
          db(['HGET',keys[2],uid]),db(['GET',PREFIX+'pending:'+uid]),db(['GET',statusKey])
        ]);
        if(!bound&&!pending)return res.status(403).json({error:'Najpierw połącz konto lub wygeneruj kod.'});
        // Active pairing can trigger a read sooner; ordinary players only backstop a delayed cron.
        if(clock()-(parse(last)?.checkedAt||0)<(pending?120000:240000))
          return res.status(200).json({ok:true,state:'recent'});
        return await cloudSync(res,'player');
      }
      if(req.method==='POST' && action==='cloud-schedule'){
        if(!isOwner)throw err(403,'Tylko właściciel może skonfigurować harmonogram.');
        if(process.env.VERCEL_ENV==='preview'||!cloudConfigured())throw err(503,'Najpierw skonfiguruj SFTP w produkcji.');
        if(await db(['SET',PREFIX+'cloud-setup-rate','1','NX','EX',60])!=='OK')throw err(429,'Odczekaj minutę przed ponowną konfiguracją.');
        const token='gfcron_'+random(32).toString('hex');
        const jobId=await setupCron(req.body?.apiKey,token);
        // Keep prior credential valid until external configuration succeeds.
        await db(['SET',schedulerKey,digest(token)]);
        await db(['SET',PREFIX+'cloud-job-id',String(jobId)]);
        return res.status(200).json({ok:true,jobId});
      }
      if (req.method==='POST' && action==='import-report') {
        if(!isOwner) throw err(403,'Tylko właściciel może importować raport serwera.');
        const report=normalizeSnapshot(parseReport(req.body?.report),clock());
        const answer=parse(await evalScript(db,SYNC_LUA,keys,['',JSON.stringify(report),PREFIX,String(clock()),'owner-import']));
        if(!answer?.ok) throw err(503,'Nie udało się zapisać raportu.');
        return res.status(200).json(answer);
      }
      if (req.method==='POST' && action==='bridge-key') {
        if(!isOwner) throw err(403,'Tylko właściciel może zarządzać połączeniem.');
        const token=random(32).toString('hex');
        await db(['SET',keys[0],digest(token)]);
        return res.status(200).json({token});
      }
      if (req.method==='POST' && action==='pair') {
        const code=random(6).toString('hex').toUpperCase();
        const hash=digest(code);
        const result=await evalScript(db,PAIR_LUA,[keys[2],PREFIX+'rate:'+uid,PREFIX+'pending:'+uid,PREFIX+'code:'+hash],[uid,hash,'',PREFIX]);
        if(result===0) throw err(409,'Konto jest już połączone.');
        if(result===-1) throw err(429,'Odczekaj 30 sekund przed wygenerowaniem kolejnego kodu.');
        return res.status(200).json({code:code.match(/.{4}/g).join('-'),expiresAt:clock()+600000});
      }
      if(req.method==='POST' && action==='ranking') {
        if(typeof req.body?.enabled!=='boolean') throw err(400,'Nieprawidłowe ustawienie.');
        const changed=await evalScript(db,OPT_LUA,[keys[3],keys[4],keys[5]],[uid,req.body.enabled?'1':'0']);
        if(!changed) throw err(409,'Najpierw połącz konto z postacią.');
        return res.status(200).json({ok:true});
      }
      if(req.method==='GET' && action==='ranking') {
        const ids=await db(['ZREVRANGE',keys[4],0,49])||[];
        const rows=ids.length?await db(['HMGET',keys[5],...ids]):[];
        return res.status(200).json({items:(rows||[]).map(parse).filter(Boolean)});
      }
      if(req.method==='GET' && action==='profile') {
        const [bound,raw,meta]=await Promise.all([
          db(['HGET',keys[2],uid]),db(['HGET',keys[3],uid]),db(['HMGET',keys[6],'capturedAt','receivedAt'])
        ]);
        const p=parse(raw);
        const pending=!bound&&session.oauthStateVerified?!!(await db(['GET',PREFIX+'pending:'+uid])):false;
        let cloud;
        if(isOwner){
          const [last,heartbeat,jobId]=await Promise.all([db(['GET',statusKey]),db(['GET',cronHeartbeat]),db(['GET',PREFIX+'cloud-job-id'])]);
          cloud={configured:process.env.VERCEL_ENV!=='preview'&&cloudConfigured(),last:parse(last),cronAt:Number(heartbeat)||null,jobId:Number(jobId)||null};
        }
        // Zwracamy wyłącznie profil sesji, bez ID konta gry i sekretów.
        const characters=Array.isArray(p?.characters)?p.characters.map(({id,...c})=>({...c, id:id.split(':').pop()})):[];
        return res.status(200).json({linked:!!bound,pending,owner:isOwner,reauth:!session.oauthStateVerified,characterId:p?.activeId?.split(':').pop()||null,characters,optIn:!!p?.optIn,updatedAt:p?.updatedAt||null,bridgeAt:Number(meta?.[1])||null,...(isOwner?{cloud}:{})});
      }
      throw err(404,'Nieznana operacja.');
    } catch(e) {
      if(e.status) return res.status(e.status).json({error:e.message});
      console.error('Player Hub:',e.code||e.name||'error');
      return res.status(503).json({error:'Magazyn Player Hub chwilowo niedostępny.'});
    }
  };
}
module.exports=makeHandler();
module.exports.makeHandler=makeHandler;
module.exports.normalizeSnapshot=normalizeSnapshot;
module.exports.parseReport=parseReport;
module.exports.scripts={SYNC_LUA,PAIR_LUA,OPT_LUA};
