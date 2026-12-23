const {readJson,writeJson}=require('./admin-store');
const {requireAdmin}=require('./admin-auth');
const key='grayfall:factions:v1';
function parse(raw){
 if(typeof raw!=='string'||raw.length>650000)throw Error();
 const lines=raw.trim().split(/\r?\n/);
 if(lines.shift()!=='GRAYFALL-F6-10'||lines.pop()!=='END\t'+(lines.length)||lines.length>500)throw Error();
 const seen=new Set();
 return lines.map(line=>{
  const parts=line.split('\t');
  if(![9,13].includes(parts.length))throw Error();
  const [id,name,motto,description,logo,banner,color,ip,npc,players,open,recruitment,announcement]=parts;
  const number=(x,max,min=1)=>{if(!/^\d{1,9}$/.test(x)||+x<min||+x>max)throw Error();return +x};
  number(id,999999999);
  if(seen.has(id)||!name.trim()||name.length>80||motto.length>80||description.length>320)throw Error();
  seen.add(id);
  const extra={};
  if(parts.length===13){
   if(!['0','1'].includes(open)||recruitment.length>320||announcement.length>320||/[\x00-\x08\x0a-\x1f]/.test(line))throw Error();
   extra.players=number(players,10000,0);extra.recruiting=open==='1';extra.recruitment=recruitment;extra.announcement=announcement;
  }
  const points=number(ip,10000000,0);
  const levels=['Grupa ocalałych','Ugrupowanie','Organizacja','Siła lokalna','Potęga regionalna','Hegemonia'];
  return {...extra,id,name,motto,description,logo:number(logo,19),banner:number(banner,9),color:number(color,6),ip:points,npc:number(npc,10000,0),rank:levels[[1000,2500,5000,10000,20000].filter(n=>points>=n).length]};
 }).sort((a,b)=>b.ip-a.ip||a.name.localeCompare(b.name,'pl'));
}
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');
 const art=String(req.query.art||'');
 if(art&&!/^(sigil([1-9]|1[1-9])|sky[1-46-9]|unit_[1-9]\d{0,8}_(banner|logo))$/.test(art))return res.status(400).end();
 try{
  if(req.method==='GET'){
   if(!art)return res.json(await readJson(key,{items:[],updated:null}));
   const png=await readJson(key+':'+art,null);
   if(!png)return res.status(404).end();
   res.setHeader('Content-Type','image/png');res.setHeader('X-Content-Type-Options','nosniff');
   res.setHeader('Cache-Control','public,max-age=600');return res.end(Buffer.from(png,'base64'));
  }
  if(req.method!=='POST')return res.status(405).end();
  if(!art&&req.headers.authorization?.startsWith('Bearer ')){
   const digest=require('crypto').createHash('sha256').update(req.headers.authorization.slice(7)).digest('hex');
   if(digest!==await readJson(key+':sender',null))return res.status(403).end();
   if(req.query.sender)return res.status(403).end();
  }else{
  if(req.headers.origin!=='https://'+req.headers.host||req.headers['x-grayfall']!=='f6'||!req.headers['content-type']?.startsWith('application/json'))return res.status(403).end();
  if(!requireAdmin(req,res,'isOwner'))return;
  if(req.query.sender==='1'){
   const crypto=require('crypto'),token=crypto.randomBytes(32).toString('hex');
   await writeJson(key+':sender',crypto.createHash('sha256').update(token).digest('hex'));return res.json({token})
  }
  }
  if(art){
   const png=req.body?.png;
   if(typeof png!=='string'||png.length>1100000||!png.startsWith('iVBORw0KGgo')||!/^[a-zA-Z0-9+/=]+$/.test(png))return res.status(400).end();
   await writeJson(key+':'+art,png);return res.json({ok:true});
  }
  let items;
  try{items=parse(req.body?.snapshot)}catch{return res.status(400).json({error:'Niepełny lub błędny eksport F6.'})}
  const out={items,updated:new Date().toISOString()};
  await writeJson(key,out);return res.json({count:items.length});
 }catch{return res.status(503).json({error:'Magazyn frakcji jest niedostępny.'})}
};