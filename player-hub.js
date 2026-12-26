'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const titles={overview:'Pulpit',character:'Moja postać',skills:'Umiejętności',achievements:'Osiągnięcia',archive:'Archiwum postaci',ranking:'Rankingi',connection:'Połączenie konta',admin:'Administracja Sync'};
  const skillLabels={Fitness:'Kondycja',Strength:'Siła',Sprinting:'Bieganie',Lightfoot:'Cichy chód',Nimble:'Zwinność',Sneak:'Skradanie',Axe:'Topory',Blunt:'Broń obuchowa',SmallBlunt:'Krótka obuchowa',LongBlade:'Długie ostrza',SmallBlade:'Krótkie ostrza',Spear:'Włócznie',Maintenance:'Konserwacja',Aiming:'Celowanie',Reloading:'Przeładowanie',Woodwork:'Stolarstwo',Cooking:'Gotowanie',Farming:'Rolnictwo',Doctor:'Pierwsza pomoc',Electricity:'Elektryka',MetalWelding:'Metalurgia',Mechanics:'Mechanika',Tailoring:'Krawiectwo',Fishing:'Wędkarstwo',Trapping:'Pułapki',PlantScavenging:'Zbieractwo',Blacksmith:'Kowalstwo',Carving:'Rzeźbienie',Masonry:'Murarstwo',Pottery:'Garncarstwo',Glassmaking:'Szklarstwo',Butchering:'Rzeźnictwo',Husbandry:'Hodowla',Tracking:'Tropienie',FlintKnapping:'Obróbka krzemienia'};
  const demo=new URLSearchParams(location.search).get('demo')==='1';
  const date=t=>t?new Intl.DateTimeFormat('pl-PL',{dateStyle:'medium',timeStyle:'short'}).format(new Date(t)):'—';
  const count=n=>typeof n==='number'?new Intl.NumberFormat('pl-PL',{maximumFractionDigits:1}).format(n):'—';
  const hours=n=>typeof n==='number'?count(n)+' h':'—';
  const timeSurvived=n=>typeof n==='number'?Math.floor(n/24)+' d '+Math.floor(n%24)+' h':'—';
  let user=null,profile=null,tab='overview',active=null,rank=null,code=null,key=null,loading=false,lastAuto=0,lastPoll=0;
  const demoChars=[{id:'sample1',name:'Alex Morgan',profession:'Mechanik',dead:false,kills:387,hours:192.6,health:84,skills:{Fitness:5,Strength:6,Mechanics:7,Woodwork:4,Aiming:3,Cooking:2,Sneak:4,Maintenance:5},updatedAt:Date.now()-62000},{id:'sample2',name:'Elliot Shaw',profession:'Drwal',dead:true,kills:97,hours:52,health:0,skills:{Axe:5,Woodwork:3},updatedAt:Date.now()-86400000*3}];
  function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n}
  function add(parent,...items){for(const i of items)if(i)parent.append(i);return parent}
  function button(label,fn,cls='button'){const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b}
  function link(label,href,cls='button'){const a=el('a',cls,label);a.href=href;return a}
  function panel(title,subtitle){const n=el('section','panel');if(title)add(n,add(el('div','panel-heading'),add(el('div'),el('h2','',title),subtitle?el('p','',subtitle):null)));return n}
  function notify(s){$('message').textContent=s||'';$('message').hidden=!s}
  function go(next){if(!titles[next]||next==='admin'&&!profile?.owner)return;tab=next;location.hash=next;render();if(next==='ranking'&&rank===null)loadRanking()}
  function setStatus(s,cls){const node=$('syncStatus');node.className='status '+cls;node.replaceChildren(el('i'),document.createTextNode(' '+s))}
  async function api(action='profile',body){const res=await fetch('/api/team?playerhub=1&action='+encodeURIComponent(action),{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:body===undefined?{}:{'Content-Type':'application/json','X-Grayfall':'playerhub'},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await res.json()}catch{throw Error('Nie udało się odczytać odpowiedzi serwera.')}if(!res.ok)throw Object.assign(Error(data.error||'Błąd połączenia.'),{status:res.status});return data}
  const selected=()=>profile?.characters?.find(c=>c.id===active)||profile?.characters?.find(c=>c.id===profile.characterId)||profile?.characters?.[0]||null;
  function account(){
    $('accountName').textContent=user?.globalName||user?.username||'Gość';$('accountSub').textContent=demo?'Tryb demonstracyjny':profile?.linked?'Konto połączone':user?'Konto Discord':'Panel osobisty';
    const avatar=$('avatar');const url=user?.avatar;
    if(typeof url==='string'&&/^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//.test(url)){avatar.src=url;avatar.hidden=false;$('avatarFallback').hidden=true}else{avatar.hidden=true;$('avatarFallback').hidden=false;$('avatarFallback').textContent=(user?.globalName||user?.username||'G').slice(0,1).toUpperCase()}
    $('logout').hidden=!user||demo;$('adminNav').hidden=!profile?.owner||demo;
    if(!user)setStatus('Niezalogowany','warn');
    else if(demo)setStatus('Dane przykładowe','warn');
    else if(!profile)setStatus('Brak połączenia','warn');
    else if(profile.bridgeAt&&Date.now()-profile.bridgeAt<8*60*1000)setStatus('Raport odebrany · '+new Intl.DateTimeFormat('pl-PL',{hour:'2-digit',minute:'2-digit'}).format(new Date(profile.bridgeAt)),'good');
    else setStatus('Oczekiwanie na serwer','warn');
  }
  function empty(title,message,action){return add(el('section','panel empty'),el('h2','',title),el('p','',message),action)}
  function hero(c){
    const n=el('section','hero');
    if(c){const tags=add(el('div','chips'),el('span','chip '+(c.dead?'red':'green'),c.dead?'Postać zmarła':'Postać żyje'),el('span','chip',c.profession||'Profesja nieznana'),el('span','chip','Ostatni zapis: '+date(c.updatedAt)));return add(n,el('div','eyebrow','Profil ocalałego'),el('h2','',c.name),el('p','',c.dead?'Zapis archiwalny postaci.':'Twoja historia przetrwania w świecie Grayfall.'),tags)}
    return add(n,el('div','eyebrow','Project Grayfall'),el('h2','','Twoja historia zaczyna się tutaj.'),el('p','',user?'Połącz konto z postacią na serwerze, aby zobaczyć jej rzeczywiste statystyki.':'Zaloguj się przez Discord, aby uzyskać dostęp do swojej postaci i historii.'),user?button('Połącz konto',()=>go('connection')):link('Zaloguj się przez Discord','/api/auth/login?next=player'));
  }
  function metric(label,value,detail,highlight=false){return add(el('div','metric'+(highlight?' highlight':'')),el('small','',label),el('strong','',value),el('span','',detail))}
  function metrics(c){return add(el('div','metrics'),metric('Zabite zombie',count(c?.kills),'Łącznie dla postaci',true),metric('Czas przetrwania',timeSurvived(c?.hours),'Czas w świecie gry'),metric('Stan zdrowia',typeof c?.health==='number'?count(c.health)+'%':'—','Ostatni odczyt serwera'),metric('Umiejętności',c?count(Object.keys(c.skills||{}).length):'—','Liczba odczytanych statystyk'))}
  function kv(key,value){return add(el('div','kv'),el('span','',key),el('strong','',value))}
  function skillRow(key,value){const fill=el('span');fill.style.width=Math.max(0,Math.min(100,value*10))+'%';const bar=add(el('div','bar'),fill);bar.setAttribute('role','progressbar');bar.setAttribute('aria-valuenow',value);bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','10');bar.setAttribute('aria-label',skillLabels[key]||key);return add(el('div','skill'),add(el('div','skill-meta'),el('span','',skillLabels[key]||key),el('strong','',value+' / 10')),bar)}
  const skillEntries=c=>Object.entries(c?.skills||{}).filter(([,n])=>typeof n==='number').sort((a,b)=>b[1]-a[1]);
  function skills(c,full){const p=panel(full?'Umiejętności postaci':'Najsilniejsze umiejętności',full?'Ostatnie wartości przesłane z gry':null);const entries=skillEntries(c).slice(0,full?100:4);if(!entries.length)return add(p,el('p','muted','Brak odczytów umiejętności.'));const list=el('div',full?'skill-list':'');for(const [k,v]of entries)add(list,skillRow(k,v));return add(p,list)}
  function character(c){if(!c)return empty('Brak postaci','Połącz konto na serwerze gry, aby rozpocząć synchronizację.',button('Połącz konto',()=>go('connection')));const p=panel('Karta postaci');return add(p,kv('Imię i nazwisko',c.name),kv('Profesja',c.profession||'—'),kv('Stan',c.dead?'Zmarła':'Żyje'),kv('Przetrwanie',hours(c.hours)),kv('Zabite zombie',count(c.kills)),kv('Stan zdrowia',c.health==null?'—':count(c.health)+'%'),kv('Ostatni zapis',date(c.updatedAt)))}
  function overview(c){const n=el('div','content');add(n,hero(c));if(c){const p=panel('Kronika postaci');add(p,kv('Ostatni zapis',date(c.updatedAt)),kv('Zapisane postacie',count(profile.characters.length)),kv('Ranking',profile.optIn?'Publiczny profil w rankingu':'Prywatny'));add(p,add(el('div','actions'),button('Zobacz archiwum',()=>go('archive'),'button secondary'),link('Frakcje fabularne','/frakcje.html','button secondary')));add(n,metrics(c),add(el('div','grid2'),skills(c,false),p))}else if(user&&profile?.linked)add(n,empty('Konto połączone','Dane pojawią się po pierwszym poprawnym raporcie z serwera.'));else if(!user)add(n,empty('Zobacz podgląd Player Hub','Przykładowy profil pozwala obejrzeć wszystkie zakładki bez logowania.',link('Otwórz wersję demonstracyjną','/player.html?demo=1','button secondary')));return n}
  function achievements(){const p=panel('Osiągnięcia','Odznaczenia na podstawie zapisanych statystyk postaci.');const chars=profile?.characters||[];if(!chars.length)return add(p,el('p','muted','Brak danych do obliczenia osiągnięć.'));const maxKills=Math.max(0,...chars.map(c=>c.kills||0));const maxHours=Math.max(0,...chars.map(c=>c.hours||0));const maxSkill=Math.max(0,...chars.flatMap(c=>Object.values(c.skills||{})));const list=[['Pierwsza krew','Zabij 1 zombie.',maxKills>=1],['Ocalały','Przetrwaj 24 godziny w świecie gry.',maxHours>=24],['Twardy zawodnik','Zabij 100 zombie.',maxKills>=100],['Weteran','Przetrwaj 168 godzin w świecie gry.',maxHours>=168],['Łowca hord','Zabij 1000 zombie.',maxKills>=1000],['Specjalista','Osiągnij 8. poziom umiejętności.',maxSkill>=8]];const grid=el('div','achievement-grid');for(const [name,desc,done]of list)add(grid,add(el('article','achievement'+(done?' earned':'')),el('span','badge-icon',done?'✦':'◇'),el('h3','',name),el('p','',desc),el('small','',done?'Zdobyte':'Zablokowane')));return add(p,grid)}
  function archive(){const p=panel('Zapisane postacie','Ostatnie 20 zapisów od uruchomienia integracji.');const rows=el('div','rows');for(const c of profile?.characters||[]){const info=add(el('div'),el('h3','',c.name),el('p','',(c.dead?'Zmarła':'Żyje')+' · '+timeSurvived(c.hours)+' · '+count(c.kills)+' zombie · '+date(c.updatedAt)));add(rows,add(el('article','row'),info,button('Otwórz',()=>{active=c.id;go('character')},'button secondary')))}return add(p,rows.children.length?rows:el('p','muted','Nie ma jeszcze zapisanych postaci.'))}
  function ranking(){const box=el('div','content');if(profile?.linked){const p=panel();const input=el('input');input.type='checkbox';input.id='optIn';input.checked=!!profile.optIn;input.disabled=demo;input.addEventListener('change',async()=>{input.disabled=true;try{await api('ranking',{enabled:input.checked});await load();await loadRanking();notify('Zapisano ustawienie rankingu.')}catch(e){notify(e.message);input.checked=!!profile.optIn}finally{input.disabled=false}});add(p,add(el('label','switch'),add(el('div'),el('h3','','Pokaż moją postać w rankingu'),el('p','muted','Udostępnia wyłącznie imię postaci, zabicia zombie i czas przetrwania.')),input));add(box,p)}
    const p=panel('Ranking eliminacji','Najlepsze wyniki aktywnych postaci dobrowolnie udostępnione przez graczy.');const rows=el('div','rows');for(const [i,c]of(rank||[]).entries())add(rows,add(el('div','row ranking-row'),el('span','rank-number',String(i+1).padStart(2,'0')),add(el('div'),el('h3','',c.name),el('p','',timeSurvived(c.hours))),el('strong','',count(c.kills)+' zombie')));add(p,rank===null?el('p','muted','Ładowanie rankingu…'):rows.children.length?rows:el('p','muted','Żaden gracz nie udostępnił jeszcze statystyk.'));return add(box,p)}
  function connection(){const p=panel('Połączenie konta','Jednorazowa weryfikacja z poziomu gry.');p.classList.add('connection');if(profile?.linked)return add(p,kv('Powiązanie','Aktywne'),kv('Ostatni raport postaci',date(profile.updatedAt)),el('p','muted','Konto pozostaje powiązane z loginem serwera. W razie problemu skontaktuj się z administracją.'));if(!user)return add(p,el('p','muted','Przed połączeniem konta zaloguj się na stronie.'),add(el('div','actions'),link('Zaloguj się przez Discord','/api/auth/login?next=player')));
    const steps=el('div','steps');[['Wygeneruj kod','Kod jest ważny przez 10 minut. Nie pokazuj go innym.'],['Otwórz grę','Zaloguj się na serwer. Kliknij prawym przyciskiem myszy na ziemię i wybierz Grayfall Player Hub – polacz konto.'],['Wklej kod','Zatwierdź kod w grze. Panel sam sprawdzi połączenie; nie musisz go odświeżać.']].forEach(([name,desc],i)=>add(steps,add(el('div','step'),el('b','num',i+1),add(el('div'),el('h3','',name),el('p','',desc)))));add(p,steps);
    if(code&&code.expiresAt>Date.now()){add(p,add(el('div','codebox'),el('span','subtle','Kod aktywacyjny · ważny do '+date(code.expiresAt)),el('div','codevalue',code.code),button('Kopiuj kod',async()=>{try{await navigator.clipboard.writeText(code.code);notify('Skopiowano kod.')}catch{notify('Zaznacz i skopiuj widoczny kod ręcznie.')}} ,'button secondary')))}
    if(profile?.reauth)return add(p,add(el('div','actions'),link('Potwierdź konto Discord','/api/auth/login?next=player')));
    const b=button('Wygeneruj kod',async()=>{b.disabled=true;try{code=await api('pair',{});profile.pending=true;render()}catch(e){notify(e.message)}finally{b.disabled=false}});b.disabled=demo;return add(p,add(el('div','actions'),b,button('Sprawdź połączenie',load,'button secondary')))}
  function admin(){const p=panel('Most Python (alternatywny)','Dostęp wyłącznie dla właściciela projektu.');add(p,kv('Ostatni odebrany raport',date(profile.bridgeAt)),el('p','muted','Jednorazowe wygenerowanie klucza. Każdy nowy klucz unieważnia poprzedni. Przechowuj go wyłącznie w konfiguracji prywatnego procesu na serwerze gry.'));if(key){const input=el('input','admin-key');input.readOnly=true;input.value=key;input.setAttribute('aria-label','Klucz synchronizacji');add(p,add(el('div','codebox'),input,button('Kopiuj klucz',async()=>{try{await navigator.clipboard.writeText(key);notify('Klucz skopiowany.')}catch{input.select();notify('Skopiuj zaznaczony klucz ręcznie.')}},'button secondary')))}
    if(profile?.reauth)return add(p,add(el('div','actions'),link('Potwierdź konto Discord','/api/auth/login?next=player')));
    const b=button('Wygeneruj / wymień klucz',async()=>{if(!confirm('Nowy klucz zatrzyma poprzedni most. Kontynuować?'))return;b.disabled=true;try{key=(await api('bridge-key',{})).token;render()}catch(e){notify(e.message)}finally{b.disabled=false}},'button danger');add(p,add(el('div','actions'),b));
    const manual=panel('Import raportu z serwera','Test bez uruchamiania Pythona i bez wymiany klucza.');
    add(manual,el('p','muted','Po wprowadzeniu kodu w grze pobierz Grayfall-PlayerHub-v3.txt z mod_storage właściwego moda przez FTP. Raport zawiera prywatne dane graczy i kody parowania. Nie udostępniaj go publicznie.'));
    const file=el('input');file.type='file';file.accept='.txt,text/plain';file.setAttribute('aria-label','Raport z serwera RC3');
    const result=el('p','muted','Wybierz świeży raport RC3.');
    const upload=button('Wczytaj raport',async()=>{
      const f=file.files?.[0];if(!f){notify('Wybierz plik raportu.');return}if(f.size>250000){notify('Raport jest zbyt duży.');return}
      upload.disabled=true;
      try{const r=await api('import-report',{report:await f.text()});await load();notify(r.duplicate?'Ten raport został już odebrany.':'Raport odebrany. Połączono kont: '+r.linked+'. Zapisano postaci: '+r.saved+'.');}
      catch(e){notify(e.message)}finally{upload.disabled=false}
    });
    add(manual,file,result,add(el('div','actions'),upload));
    file.addEventListener('change',()=>{result.textContent=file.files?.[0]?'Wybrano plik. Kliknij Wczytaj raport.':'Wybierz świeży raport RC3.'});
    const cloud=panel('Synchronizacja chmurowa SFTP','Raport pobierany bezpośrednio z hostingu gry.');
    const cl=profile.cloud||{};
    const labels={synced:'Zapisano raport',duplicate:'Raport bez zmian',stale:'Raport nieaktualny',error:'Błąd połączenia lub zapisu',throttled:'Niedawno wykonano próbę'};
    const live=el('div');live.id='cloudLive';
    add(cloud,kv('Konfiguracja Vercel',cl.configured?'Gotowa':'Wymaga konfiguracji'),live);
    const scheduler=panel('Automatyczna synchronizacja 24/7','Raport z hostingu co 3 minuty, również przy zamkniętej przeglądarce.');
    const schedulerLive=el('div');schedulerLive.id='schedulerLive';add(scheduler,schedulerLive);
    const consoleLink=link('Otwórz cron-job.org','https://console.cron-job.org/','button secondary');consoleLink.target='_blank';consoleLink.rel='noopener noreferrer';
    add(scheduler,el('p','muted','Jednorazowo zaloguj się w cron-job.org, otwórz Settings → API i wygeneruj klucz API. Wklej go poniżej, a Grayfall sam utworzy lub zaktualizuje harmonogram. Klucz API nie zostanie zapisany w Grayfall.'),consoleLink);
    const apiKey=el('input','admin-key');apiKey.type='password';apiKey.placeholder='Klucz API cron-job.org';apiKey.autocomplete='off';apiKey.setAttribute('aria-label','Klucz API cron-job.org');
    const activate=button('Włącz automatyczną synchronizację',async()=>{
      if(!apiKey.value.trim()){notify('Wklej klucz API cron-job.org.');return}
      if(!confirm('Utworzyć lub zaktualizować zadanie Grayfall Player Hub co 3 minuty?'))return;
      activate.disabled=true;
      try{await api('cloud-schedule',{apiKey:apiKey.value.trim()});apiKey.value='';await load();notify('Harmonogram skonfigurowany. Pierwsze wywołanie powinno nastąpić w ciągu 3 minut.')}
      catch(e){notify(e.message)}finally{apiKey.value='';activate.disabled=false}
    });activate.disabled=!cl.configured;add(scheduler,apiKey,add(el('div','actions'),activate));

    const test=button('Sprawdź połączenie SFTP',async()=>{
      test.disabled=true;
      try{const r=await api('cloud-check',{});await load();notify(r.state==='synced'?'Raport odebrany. Połączono kont: '+r.linked+'. Zapisano postaci: '+r.saved+'.':labels[r.state]||'Zakończono test.')}
      catch(e){await load();notify(e.message)}finally{test.disabled=false}
    });test.disabled=!cl.configured;
    add(cloud,add(el('div','actions'),test));
    return add(el('div','content'),cloud,scheduler,manual,p)}
  function render(){account();$('pageTitle').textContent=titles[tab];for(const btn of $('nav').querySelectorAll('button[data-tab]')){btn.classList.toggle('selected',btn.dataset.tab===tab);if(btn.dataset.tab===tab)btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current')}
    const c=selected();let n;if(!user&&!demo&&tab!=='overview'&&tab!=='connection')n=empty('Zaloguj się','Ta zakładka jest dostępna po zalogowaniu przez Discord.',link('Zaloguj się przez Discord','/api/auth/login?next=player'));else switch(tab){case 'character':n=c?add(el('div','content'),hero(c),metrics(c),character(c)):character(c);break;case 'skills':n=skills(c,true);break;case 'achievements':n=achievements();break;case 'archive':n=archive();break;case 'ranking':n=ranking();break;case 'connection':n=connection();break;case 'admin':n=profile?.owner?admin():overview(c);break;default:n=overview(c)}
    $('content').replaceChildren(n);updateCloudInfo()}
  function updateCloudInfo(){
    const cl=profile?.cloud||{};
    const labels={synced:'Zapisano raport',duplicate:'Raport bez zmian',stale:'Raport nieaktualny',error:'Błąd połączenia lub zapisu',throttled:'Niedawno wykonano próbę'};
    const source={schedule:'Harmonogram',manual:'Test ręczny',player:'Automatyczna próba gracza'};
    const live=$('cloudLive');
    if(live)live.replaceChildren(kv('Ostatnia próba',date(cl.last?.checkedAt)),kv('Źródło',source[cl.last?.source]||'—'),kv('Wynik',labels[cl.last?.state]||'Brak prób'),...(cl.last?.code?[kv('Kod diagnostyczny',cl.last.code)]:[]));
    const h=$('schedulerLive');
    if(h)h.replaceChildren(kv('Harmonogram',cl.cronAt&&Date.now()-cl.cronAt<8*60000?'Aktywny':cl.jobId?'Oczekiwanie na wywołanie':'Nie skonfigurowano'),kv('Ostatnie automatyczne wywołanie',date(cl.cronAt)),kv('Ostatni nowy raport',date(profile?.bridgeAt)));
  }
  async function poll(force=false){
    if(loading||demo||document.hidden||!user)return;
    const now=Date.now(),fast=profile?.pending&&!profile?.linked;
    if(!force&&now-lastPoll<(fast?30000:60000))return;
    lastPoll=now;loading=true;
    try{
      const before=JSON.stringify(profile);
      profile=await api();
      if(!profile.reauth&&(profile.linked||profile.pending)&&now-lastAuto>=60000&&(profile.pending||!profile.bridgeAt||now-profile.bridgeAt>=240000)){
        lastAuto=now;
        try{const result=await api('cloud-refresh',{});if(result.state==='synced'||tab==='admin')profile=await api()}catch{/* A scheduled retry or the next poll can recover; keep valid profile. */}
      }
      if(profile.linked&&code){code=null;notify('Konto połączone. Statystyki będą aktualizowane automatycznie.')}
      if(tab==='admin'&&!profile.owner){tab='overview';render();return}
      if(tab==='admin'){account();updateCloudInfo()}
      else if(tab==='ranking'){
        // Do not replace active controls during a change.
        if(!document.activeElement?.matches('input,button')){rank=(await api('ranking')).items||[];render()}else account()
      }else if(before!==JSON.stringify(profile)||tab==='connection')render();
      else account()
    }catch(e){if(e.status===401){user=null;profile=null;active=null;rank=null;key=null;code=null;tab='overview';render()}else setStatus('Ponawianie połączenia','warn')}finally{loading=false}
  }
  async function loadRanking(){if(demo||!user)return;try{rank=(await api('ranking')).items||[]}catch(e){rank=[];notify(e.message)}if(tab==='ranking')render()}
  async function load(){if(loading||demo)return;loading=true;$('refresh').disabled=true;try{const r=await fetch('/api/me',{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error('Nie udało się sprawdzić sesji.');const v=await r.json();const oldId=user?.id;user=v.loggedIn?v.user:null;if(oldId!==user?.id){profile=null;active=null;rank=null;key=null;code=null}profile=user?await api():null;if(profile?.linked)code=null;if(tab==='admin'&&!profile?.owner)tab='overview';render()}catch(e){profile=null;active=null;key=null;code=null;rank=null;notify(e.message);render()}finally{loading=false;$('refresh').disabled=false}}
  $('nav').addEventListener('click',e=>{const b=e.target.closest('button[data-tab]');if(b)go(b.dataset.tab)});$('refresh').addEventListener('click',()=>{notify('');if(tab==='ranking')loadRanking();load()});window.addEventListener('hashchange',()=>{const t=location.hash.slice(1);if(titles[t]&&t!==tab)go(t)});
  if(demo){$('demoBanner').hidden=false;user={globalName:'Profil demonstracyjny'};profile={linked:true,characters:demoChars,characterId:'sample1',optIn:false,updatedAt:demoChars[0].updatedAt,bridgeAt:Date.now()};rank=[{name:'Alex Morgan',kills:387,hours:192.6},{name:'Casey Rivers',kills:211,hours:140}];if(titles[location.hash.slice(1)]&&location.hash!=='#admin')tab=location.hash.slice(1);render();$('refresh').disabled=true}
  else {if(titles[location.hash.slice(1)]&&location.hash!=='#admin')tab=location.hash.slice(1);load().then(()=>{if(location.hash==='#admin'&&profile?.owner)go('admin');else if(tab==='ranking')loadRanking()});setInterval(()=>poll(),30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll(true)})}
})();
