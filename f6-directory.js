function patch(path,s){
 const sub=(a,b)=>{if(!s.includes(a)){
 const flexible=new RegExp(a.split(/ +/).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join(' +'));
 if(flexible.test(s)){s=s.replace(flexible,()=>b);return}
 throw Error('Sprawdź wersję RC9: '+path+' / '+String(a).slice(0,42))}s=s.replace(a,()=>b)};
 if(path.endsWith('F6Settings.lua')){
  sub("F.scenes={'Wieza','Huta','Most','Farma'}","F.scenes={'Wieza','Huta','Most','Farma','Wlasna','Autostrada','Jezioro','Bocznica','Lotnisko'}");
  sub("if list[i] and not (logo and i==10) then","if list[i] and i~=(logo and 10 or 5) then");
  sub('logo and 10 or #list+1','logo and 10 or 5');
 }
 if(path.endsWith('F6Server.lua')){
  sub('local sky=int(y,1,5)','local sky=int(y,1,#F.scenes)');
  sub('local function execute(d,p,cmd,a,admin,u,f)',"local GFfixed={Wicelider='LRWK',Skarbnik='W',Dowodca='K',Rekruter='R',Czlonek=''}\nlocal function GFsetup(f)\n if not f then return end\n if not f.gf10 then\n  for name,code in pairs(GFfixed) do\n   if name~='Czlonek' then\n    local old=f.roles[name]\n    if old~=nil then\n     local tag=name..' (RC9)'\n     local i=1\n     while f.roles[tag]~=nil do i=i+1;tag=name..' '..i end\n     f.roles[tag]=old\n     for user,r in pairs(f.users) do if r==name then f.users[user]=tag end end\n    end\n   end\n  end\n  f.gf10=true\n end\n for name,code in pairs(GFfixed) do f.roles[name]=code end\nend\nlocal function GFrights(f,u)\n if not f then return '' end\n GFsetup(f)\n if f.leader==u then return 'LRWK' end\n local r=f.users[u]\n if not r then return '' end\n if r=='Wicelider' then return 'LRWK' end\n return (f.personal and f.personal[u]) or GFfixed[r] or f.roles[r] or ''\nend\nlocal function GFwrite(d)\n local rows={}\n local function clean(v) return (tostring(v or ''):gsub('%c',' ')) end\n for k,f in pairs(d.factions) do\n  local logo=F.asset(k,'logo',f.logo) and f.logo or 1\n  local bg=F.asset(k,'banner',f.banner) and f.banner or 1\n  local t={k,f.name,f.motto or '',f.publicText or '',logo,bg,f.color or 2,f.ip or 0,F.count(f.npcs)}\n  for i=1,9 do t[i]=clean(t[i]) end\n  table.insert(rows,table.concat(t,'\\t'))\n end\n table.sort(rows)\n local out=getFileWriter('Grayfall-F6-public.txt',true,false)\n if not out then error('Brak pliku') end\n out:write('GRAYFALL-F6-10\\n')\n for _,r in ipairs(rows) do out:write(r..'\\n') end\n out:write('END\\t'..#rows..'\\n')\n out:close()\nend\nlocal function GFexport(d)\n local ok,err=pcall(GFwrite,d)\n if not ok then print('[GF F6] export '..tostring(err)) end\n return ok\nend\nif Events.OnServerStarted then Events.OnServerStarted.Add(function() GFexport(db()) end) end\nlocal function execute(d,p,cmd,a,admin,u,f)");
  if(!s.includes("local perm=rights(f,u)")||!s.includes("t.perm=rights(f,u)"))throw Error("Niezgodne prawa RC9");
  s=s.replaceAll('=rights(f,u)','=GFrights(f,u)');
  sub("elseif cmd=='leader' and admin then","elseif cmd=='personal' then\n  if not can('L') or x==f.leader or not f.users[x] or f.users[x]=='Wicelider' or y:find('[^RWK]') or #y>3 then return 'Sprawdz uprawnienia, osobe i kody.' end\n  f.personal=f.personal or {};f.personal[x]=y~='' and y or nil;msg='Zmieniono prawa: '..x\n elseif cmd=='kick' and (x==f.leader or (not can('L') and f.users[x]~='Czlonek')) then return 'Brak uprawnien.'\n elseif cmd=='publish' and can('L') then\n  if type(a.x)~='string' or #a.x>320 or a.x:find('%c') then return 'Opis do 320 znakow.' end\n  f.publicText=a.x;msg='Profil zapisany do synchronizacji.'\n elseif (cmd=='role' or cmd=='assign' or cmd=='unrole' or cmd=='publish') and not can('L') then return 'Brak uprawnien.'\n elseif cmd=='role' and can('L') then\n  if x=='' or F.display(x)=='Czlonek' or #x>40 or x=='Lider' or GFfixed[x]~=nil or y:find('[^RWK]') or #y>3 then return 'Wybierz wlasna nazwe i kody RWK.' end\n  if f.roles[x]==nil and F.count(f.roles)>=35 then return 'Limit stanowisk.' end\n  f.roles[x]=y;msg='Zapisano stanowisko '..x\n elseif cmd=='assign' and can('L') then\n  if x==f.leader or not f.users[x] or f.roles[y]==nil then return 'Sprawdz gracza i stanowisko.' end\n  if f.personal then f.personal[x]=nil end;f.users[x]=y;msg='Stanowisko: '..x..' / '..y\n elseif cmd=='unrole' then\n  if GFfixed[x]~=nil or not f.roles[x] then return 'Stale lub nieznane stanowisko.' end\n  for _,role in pairs(f.users) do if role==x then return 'Najpierw zmien role czlonkow.' end end\n  f.roles[x]=nil;msg='Usunieto stanowisko'\n elseif cmd=='leader' and admin then");
  sub("f.users[u]='Czlonek'","if f.personal then f.personal[u]=nil end;f.users[u]='Czlonek'");
  sub("add('members',n..'   /   '..(n==f.leader and 'Lider' or r))","add('members',n..'   /   '..(n==f.leader and 'Lider' or r)..(f.personal and f.personal[n] and '   /   '..f.personal[n] or ''))");
  sub('t.role=u==f.leader','t.publicText=f.publicText or \'\';t.role=u==f.leader');
  sub("d.rev=d.rev+1;msg=s;k=new or k","d.rev=d.rev+1;msg=s;k=new or k\n    if not GFexport(d) and cmd=='publish' then msg='Zapisano opis. Blad eksportu na serwerze.' end");
  sub("for r,b in pairs(f.roles) do", "add('roles','Lider  /  pelny dostep')\n  for r,b in pairs(f.roles) do");
  sub("r..'    '..b:gsub('M','')","r..'   /   '..(b=='LRWK' and 'Pelny dostep' or b=='' and 'Podstawowe' or b:gsub('M',''))");
 }
 if(path.endsWith('F6Panel.lua')){
  sub("{'assign','Nadaj role'","{'personal','Prawa gracza','L','Login','RWK zamiast roli, puste = z roli'},{'assign','Nadaj role'");
  sub("elseif a[1]=='assign' then choices=d.people","elseif a[1]=='assign' or a[1]=='personal' then choices=d.people");
  sub("row==2 and 5 or 6","row==2 and #F.scenes or 6");
  sub("else tex(p,art(p,k,i),x+3,y+3,w-6,h-6,white) end","else tex(p,art(p,k,i),x+3,y+(h-(w-6)/4)/2,w-6,(w-6)/4,white) end");
  sub("R kadry   W wyplaty   K kontrakty. Lacz kody, np. WK.","Wicelider ma prawa lidera. R kadry / W wyplaty / K kontrakty. Role przypiszesz w Czlonkowie.");
  sub("{'dispatch','Komunikat'", "{'publish','Opublikuj','L','Opis publiczny (do 320 znakow, bez polskich liter)'},\n {'dispatch','Komunikat'");
  sub("Wiadomosci, zmiany personalne i punkty wplywow.","Opublikuj zapisuje opis do synchronizacji z grayfall.pl. Nazwa, motto i herb sa publiczne.");
  sub("else e=ISTextEntryBox:new('',226+","else e=ISTextEntryBox:new(a[1]=='publish' and (d.publicText or '') or '',226+");
 }
 return s.replaceAll('RC9','RC10').replaceAll('RD6','RD7');
}
const enc=new TextEncoder(),dec=new TextDecoder();
function crc(data){let a=-1;for(const b of data){a^=b;for(let i=0;i<8;i++)a=(a>>>1)^((a&1)?0xedb88320:0)}return (a^-1)>>>0}
async function unpack(file){
 if(!file||file.size>40000000)throw Error('Wybierz oryginalny ZIP RC9.');
 const b=new Uint8Array(await file.arrayBuffer()),v=new DataView(b.buffer),u=i=>v.getUint16(i,true),d=i=>v.getUint32(i,true);
 let e=b.length-22;if(e<0||d(e)!==0x06054b50)throw Error('Niepoprawne archiwum');
 const out=new Map();let total=0;
 for(let j=0,p=d(e+16);j<u(e+10);j++){
  if(d(p)!==0x02014b50)throw Error('Niepoprawny katalog');
  const name=dec.decode(b.slice(p+46,p+46+u(p+28))),off=d(p+42),start=off+30+u(off+26)+u(off+28),type=u(p+10),size=d(p+24),checksum=d(p+16),raw=b.slice(start,start+d(p+20));
  p+=46+u(p+28)+u(p+30)+u(p+32);
  if(!name.startsWith('LakeIvySheriffTablet/')||name.endsWith('/'))continue;
  if(!/^[a-zA-Z0-9_/. -]+$/.test(name)||name.includes('..')||out.has(name)||(total+=size)>50000000)throw Error('Sprawdź strukturę paczki.');
  const bytes=type===8?new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()):raw;
  if(bytes.length!==size||crc(bytes)!==checksum)throw Error('Uszkodzony plik '+name);
  out.set(name,bytes)
 }
 return out
}
function zip(files){
 const data=[],dir=[];let off=0,len=0;
 function header(...values){const a=[];for(let [n,k] of values)while(k--){a.push(n&255);n>>>=8}return new Uint8Array(a)}
 for(const [name,b] of files){
  const n=enc.encode(name),common=[[20,2],[2048,2],[0,2],[0,2],[33,2],[crc(b),4],[b.length,4],[b.length,4],[n.length,2],[0,2]];
  const h=header([0x04034b50,4],...common),c=header([0x02014b50,4],[20,2],...common,[0,10],[off,4]);
  data.push(h,n,b);dir.push(c,n);off+=h.length+n.length+b.length;len+=c.length+n.length
 }
 return new Blob([...data,...dir,header([0x06054b50,4],[0,4],[files.size,2],[files.size,2],[len,4],[off,4],[0,2])],{type:'application/zip'})
}
async function build(file){
 const f=await unpack(file),base='LakeIvySheriffTablet/Contents/mods/LakeIvySheriffTablet/42/media/',art=base+'ui/GFRaid/Factions/';
 for(const path of ['client/GFRaid/F6Panel.lua','shared/GFRaid/F6Settings.lua','server/GFRaid/F6Server.lua']){
  const k=base+'lua/'+path,s=dec.decode(f.get(k));if(!s.includes('RC9'))throw Error('Potrzebna pełna wersja RC9: '+path);
  f.set(k,enc.encode(patch(path,s)))
 }
 const img=new Image();img.src='/f6-landscapes.png';await img.decode();
 const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=256;
 for(let i=0;i<4;i++){
  const h=img.naturalHeight/4;
  canvas.getContext('2d').drawImage(img,0,i*h+3,img.naturalWidth,h-6,0,0,1024,256);
  const png=await new Promise(r=>canvas.toBlob(r));
  f.set(art+'sky'+(6+i)+'.png',new Uint8Array(await png.arrayBuffer()))
 }
 if(!f.has(art+'sigil19.png'))throw Error('Brak kompletu grafik RC9');
 f.set('START.txt',enc.encode('Grayfall F6 6.2 RC10 | wersja testowa\r\nZatrzymaj serwer. Zachowaj kopie swiata, F.custom i plikow unit_. Scal LakeIvySheriffTablet z modem. Przywroc swoje wpisy w F.custom. Wgraj jednakowa wersje klienta i serwera.\\r\\nF6 > Stanowiska: R kadry, W wyplaty, K kontrakty. Czlonkowie > Nadaj role. Kronika > Opublikuj. Opis, motto i nazwa sa publiczne.\\r\\nSerwer eksportuje Grayfall-F6-public.txt do Zomboid/Lua. Na /frakcje.html wlasciciel wybiera ten plik do synchronizacji. Sprawdz dane na kopii przed startem.'.replaceAll('\\r\\n','\r\n')));
 return f
}
const $=id=>document.getElementById(id),api='/api/team?factions=1';
let data={items:[]};
function el(parent,tag,text,cls){const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;parent.append(node);return node}
function render(){
 const list=$('list');list.replaceChildren();
 const filtered=data.items.filter(x=>(!$('openOnly').checked||(x.recruiting&&x.players<10))&&x.name.toLowerCase().includes($('q').value.trim().toLowerCase()));
 if($('sort').selectedIndex)filtered.sort((a,b)=>a.name.localeCompare(b.name,'pl'));
 $('status').textContent=data.updated?'Frakcje: '+filtered.length+' / '+data.items.length+' • '+new Date(data.updated).toLocaleString('pl-PL'):'Oczekiwanie na pierwszy raport z serwera';
 if(!filtered.length&&data.updated)el(list,'p',data.items.length?'Brak wyników dla tej nazwy.':'Rejestr jest pusty.');
 for(const f of filtered){
  const card=el(list,'article'),cover=el(card,'div','','cover');
  card.style.setProperty('--tone',['#51d4c2','#ffba52','#73baff','#ff7970','#cc96ff','#d3deeb'][f.color-1]);
  const level=[1000,2500,5000,10000,20000].filter(n=>f.ip>=n).length;
  const slots=[1,2,3,5,7,10][level],next=[1000,2500,5000,10000,20000][level],prev=[0,1000,2500,5000,10000,20000][level];
  const full=f.players>=10,open=f.recruiting&&!full;
  const fmt=n=>n.toLocaleString('pl-PL');
  function art(target,k){
   const img=el(target,'img');img.alt='';img.loading='lazy';
   const builtin=!k.startsWith('unit_');
   img.onerror=()=>{img.remove();if(target!==cover)target.textContent=f.name[0]};
   img.src=builtin?'/f6-art/'+k+'.webp':api+'&art='+k;
   if(target!==cover&&builtin){
    img.onload=()=>{
     target.style.mask='url("'+img.src+'") center / contain no-repeat';
     target.style.webkitMask=target.style.mask;
     if(target.style.mask) {target.style.backgroundColor='var(--tone)';img.style.opacity='0'}
    }
   }
  }
  art(cover,f.banner===5?'unit_'+f.id+'_banner':'sky'+f.banner);
  el(cover,'div','','shade');
  art(el(cover,'div','','crest'),f.logo===10?'unit_'+f.id+'_logo':'sigil'+f.logo);
  const title=el(cover,'div');
  el(title,'small','POZIOM 0'+(level+1)+'   /   '+f.rank.toUpperCase());
  el(title,'h2',f.name);
  if(f.motto)el(title,'p','„'+f.motto+'”');
  if(f.players!=null)el(cover,'div',full?'Komplet':open?'●  Trwa rekrutacja':'Nabór zamknięty',open?'badge open':'badge');
  const metrics=el(card,'div','','metrics');
  function metric(label,value){
   const box=el(metrics,'div','','metric');el(box,'span',label);el(box,'b',value)
  }
  metric('WPŁYWY',fmt(f.ip)+' IP');
  metric('GRACZE',(f.players??'—')+' / 10');
  metric('PERSONEL NPC',f.npc+' / '+slots);
  const bar=el(card,'div','','advance');
  el(bar,'div').style.width=(next?100*(f.ip-prev)/(next-prev):100)+'%';
  el(card,'div',next?'Do awansu na poziom '+(level+2)+' brakuje '+fmt(next-f.ip)+' IP · kolejny limit NPC: '+[1,2,3,5,7,10][level+1]:'Osiągnięto najwyższy poziom wpływów','goal');
  const body=el(card,'div','','body');
  function block(label,copy){const sec=el(body,'section');el(sec,'small',label);el(sec,'p',copy)}
  block('O FRAKCJI',f.description||'Frakcja nie dodała jeszcze opisu.');
  block('REKRUTACJA',full?'Wszystkie miejsca są zajęte.':f.recruitment||(open?'Wolne miejsca: '+(10-f.players):f.players==null?'Brak informacji o naborze.':'Nabór jest zamknięty.'));
  if(f.announcement)block('OGŁOSZENIE',f.announcement);
 }
}
async function loadList(){
 try{const r=await fetch(api,{cache:'no-store'});if(!r.ok)throw Error();const v=await r.json();if(!Array.isArray(v.items))throw Error();if(v.updated!==data.updated){data=v;render()}else if(!v.updated)render()}
 catch{$('status').textContent='Nie udało się odświeżyć rejestru.'}
}
$('openOnly').onchange=render;$('q').oninput=render;$('sort').onchange=render;loadList();setInterval(()=>{if(!document.hidden)loadList()},60000);
fetch('/api/me',{cache:'no-store'}).then(r=>r.json()).then(d=>{if(d.user?.adminAccess?.isOwner)$('owner').hidden=false}).catch(()=>{});
async function post(body,extra=''){
 const r=await fetch(api+extra,{method:'POST',headers:{'Content-Type':'application/json','X-Grayfall':'f6'},body:JSON.stringify(body)});
 if(!r.ok)throw Error('Zapis odrzucony ('+r.status+'). Sprawdź sesję właściciela i plik.');
 return r.json()
}
let files;
$('mod').onchange=async()=>{
 const file=$('mod').files[0];
 files=null;$('arts').disabled=true;$('result').textContent='';
 if(!file)return;
 try{
  const map=await unpack(file);
  if(file!==$('mod').files[0])return;
  const root='LakeIvySheriffTablet/Contents/mods/LakeIvySheriffTablet/42/media/';
  if(map.has(root+'ui/GFRaid/Factions/sky9.png')&&dec.decode(map.get(root+'lua/shared/GFRaid/F6Settings.lua')).match(/RC1[012]/)){
   files=map;$('arts').disabled=false;
   $('result').textContent='Gotowa paczka. Kliknij Opublikuj galerię. Nie musisz ponownie pobierać aktualizacji.';
  }
 }catch(e){$('result').textContent=e.message}
};
$('build').onclick=async()=>{
 $('arts').disabled=true;$('build').disabled=true;
 try{
  $('result').textContent='Przygotowywanie aktualizacji…';
  files=await build($('mod').files[0]);
  const blob=zip(files),check=await unpack(blob);
  if(check.size!==files.size-1)throw Error('Błąd kontroli ZIP');
  const a=document.createElement('a');a.download='Grayfall_F6_6.2_RC10.zip';a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  $('result').textContent='Paczka gotowa. Zobacz START.txt.';$('arts').disabled=false
 }catch(e){$('result').textContent=e.message}finally{$('build').disabled=false}
};
$('arts').onclick=async()=>{
 $('arts').disabled=true;
 try{
  let n=0;
  for(const [path,bytes] of files){
   const m=path.match(/\/ui\/GFRaid\/Factions\/(sky[1-46-9]|sigil(?:[1-9]|1[1-9])|unit_[1-9]\d{0,8}_(?:banner|logo))\.png$/);
   if(!m||!m[1].startsWith('unit_'))continue;
   const png=await new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=no;reader.readAsDataURL(new Blob([bytes]))});
   await post({png},'&art='+m[1]);$('result').textContent='Opublikowano grafik: '+(++n)
  }
  if(!n)$('result').textContent='Standardowe grafiki są już dostępne. W tej paczce nie ma własnych plików unit_.';render()
 }catch(e){$('result').textContent=e.message}finally{$('arts').disabled=false}
};
let timer,active=false,busy=false;
$('stop').onclick=()=>{clearInterval(timer);active=false;$('stop').disabled=true;$('connect').disabled=false;$('report').textContent='Zatrzymano odczyt.'};
$('connect').onclick=async()=>{
 try{
  const [handle]=await window.showOpenFilePicker({multiple:false});
  if(handle.name!=='Grayfall-F6-public.txt')throw Error('Wybierz Grayfall-F6-public.txt');
  let previous='',approved=false;
  async function poll(){
   if(!active||busy)return;busy=true;
   try{
    const snapshot=await (await handle.getFile()).text();
    if(!active||snapshot===previous)return;
    const rows=snapshot.trim().split(/\r?\n/);
    if(rows[0]!=='GRAYFALL-F6-10'||rows.at(-1)!=='END\t'+(rows.length-2))throw Error('Czekam na kompletny raport.');
    if(!approved||rows.length===2){
     const names=rows.slice(1,-1).map(l=>l.split('\t')[1]).join(', ');
     if(!confirm('Zastąpić publiczny rejestr i synchronizować zmiany? Frakcje: '+(names||'brak — wyczyszczenie listy'))){$('stop').click();return}
     approved=true
    }
    const result=await post({snapshot});previous=snapshot;
    $('report').textContent='Synchronizacja aktywna • '+result.count+' frakcji • '+new Date().toLocaleTimeString();await loadList()
   }catch(e){$('report').textContent=e.message}finally{busy=false}
  }
  active=true;$('connect').disabled=true;$('stop').disabled=false;timer=setInterval(poll,15000);await poll()
 }catch(e){$('report').textContent=e.message}
};
$('sender').onclick=async()=>{
 if(!confirm('Utworzyć nowy klucz publikacji? Poprzedni skrypt przestanie działać. Nowy skrypt wysyła wyłącznie raport publiczny.'))return;
 try{
 const {token}=await post({},'&sender=1');
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Brak klucza');
 const a=document.createElement('a');a.download='Grayfall-Sync-PRIVATE.py';a.href=URL.createObjectURL(new Blob(["# Grayfall F6, Python 3. Uruchom tylko na serwerze. Nie umieszczaj w Workshop.\nfrom pathlib import Path\nimport json,time,sys,urllib.request,urllib.error\nsource=Path(sys.argv[1]) if len(sys.argv)>1 else Path.home()/'Zomboid'/'Lua'/'Grayfall-F6-public.txt'\nendpoint=\"https://grayfall.pl/api/team?factions=1\"\nsecret='REPLACE_TOKEN'\nprevious=None\nclass Direct(urllib.request.HTTPRedirectHandler):\n    def redirect_request(self,*args): return None\nclient=urllib.request.build_opener(Direct())\nprint('Grayfall /',source)\nwhile True:\n    try:\n        data=source.read_text(encoding=\"utf-8-sig\")\n        lines=data.splitlines()\n        if data!=previous and len(lines)>=2 and lines[0]=='GRAYFALL-F6-10' and lines[-1]=='END\\t'+str(len(lines)-2):\n            if len(lines)==2:\n                print(\"Pusta lista. Uzyj panelu WWW do potwierdzenia usuniecia wszystkich frakcji.\")\n                previous=data\n            else:\n                req=urllib.request.Request(endpoint,json.dumps({'snapshot':data}).encode(),{'Authorization':'Bearer '+secret,'Content-Type':'application/json'})\n                with client.open(req,timeout=12) as res:\n                    print('Synchronizacja OK:',json.load(res)['count'],flush=True)\n                previous=data\n    except urllib.error.HTTPError as ex:\n        print(\"HTTP\",ex.code,flush=True)\n        if ex.code==403: break\n    except (OSError,ValueError,KeyError) as ex: print(type(ex).__name__,flush=True)\n    time.sleep(20)\n".replace('REPLACE_TOKEN',token)]));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }catch(e){$('report').textContent=e.message}
};
function decodeF6(input){
 const fields=input.trim().split('|');
 const version=fields.shift();if(!['GF11','GF12'].includes(version)||fields.pop()!=='END'+fields.length||!fields.length||fields.length>500)throw Error('Skopiuj pełny kod od GF12 do END z liczbą frakcji.');
 const seen=new Set(),preview=[],lines=[];
 for(const raw of fields){
  const row=raw.split('~').map(s=>s.replace(/%7C/g,'|').replace(/%7E/g,'~').replace(/%25/g,'%'));
  const [id,name,motto,desc,logo,banner,color,ip,npc]=row;
  if(row.length!==(version==='GF12'?13:9)||/[\x00-\x1f]/.test(raw)||seen.has(id)||!name.trim()||![id,logo,banner,color,ip,npc].every(n=>/^\d{1,9}$/.test(n)))throw Error('Raport uszkodzony. Ponownie zaznacz cały kod w grze.');
  seen.add(id);lines.push(row.join('\t'));
  preview.push('#'+id+' • '+name+' · '+ip+' IP · NPC: '+npc+'\n'+[motto,desc,...(version==='GF12'?['Gracze: '+row[9]+'/10',row[10]==='1'?'Nabór otwarty':'Nabór zamknięty',row[11],row[12]]:[])].filter(Boolean).join('\n'))
 }
 return {snapshot:'GRAYFALL-F6-10\n'+lines.join('\n')+'\nEND\t'+lines.length+'\n',text:preview.join('\n\n'),count:lines.length}
}
let currentReport=null;
$('code').oninput=()=>{currentReport=null;$('publish').disabled=true;$('publicPreview').textContent='';$('feedback').textContent=''};
$('preview').onclick=()=>{
 $('code').oninput();
 try{
  currentReport=decodeF6($('code').value);
  $('publicPreview').textContent=currentReport.text;
  $('feedback').textContent='Liczba frakcji: '+currentReport.count+'. Publikacja zastąpi cały rejestr. Sprawdź treść poniżej.';
  $('publish').disabled=false
 }catch(e){$('feedback').textContent=e.message}
};
$('publish').onclick=async()=>{
 if(!currentReport||active){$('feedback').textContent='Zatrzymaj synchronizację w karcie i sprawdź raport.';return}
 $('publish').disabled=true;
 try{
  const result=await post({snapshot:currentReport.snapshot});
  $('feedback').textContent='Opublikowano frakcje: '+result.count+'. Rejestr jest dostępny publicznie.';
  $('q').value='';await loadList()
 }catch(e){$('feedback').textContent=e.message;$('publish').disabled=false}
};
