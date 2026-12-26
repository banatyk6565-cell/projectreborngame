-- Grayfall Player Sync RC3 / B42.23 ModStorage. Server only.
if not isServer() then return end
local MODULE = 'GrayfallPlayerSync'
local FILE = 'Grayfall-PlayerHub-v3.txt'
local SKILLS = {'Fitness','Strength','Sprinting','Lightfoot','Nimble','Sneak','Axe','Blunt','SmallBlunt','LongBlade','SmallBlade','Spear','Maintenance','Aiming','Reloading','Woodwork','Cooking','Farming','Doctor','Electricity','MetalWelding','Mechanics','Tailoring','Fishing','Trapping','PlantScavenging','Blacksmith','Carving','Masonry','Pottery','Glassmaking','Butchering','Husbandry','Tracking','FlintKnapping'}
local pending, dead, lastPair = {}, {}, {}
local lastWrite, lastAttempt, lastStamp = 0, 0, 0
local function log(s) print('[Grayfall Player Sync RC3] '..s) end
local function safe(fn)
    local ok,v=pcall(fn)
    if ok then return v end
end
local function call(o,k,arg)
    if not o then return nil end
    return safe(function()
        local f=o[k]
        if f then
            if arg~=nil then return f(o,arg) end
            return f(o)
        end
    end)
end
local function ms()
    local t=safe(function() if getTimestampMs then return tonumber(getTimestampMs()) end end)
    if not t or t<1000000000000 then
        local sec=safe(function() if getTimestamp then return tonumber(getTimestamp()) end end)
        if not sec or sec<1000000000 then sec=safe(function() if os and os.time then return os.time() end end) end
        t=sec and sec*1000 or 0
    end
    return math.floor(t)
end
local function clock() return math.floor(ms()/1000) end
local function field(v,max)
    local s=tostring(v or ''):gsub('%c',' ')
    if #s>max then return '' end
    return s
end
local function n(v,max)
    v=tonumber(v)
    if not v or v~=v or v<0 or v>max then return '' end
    return string.format('%.1f',math.floor(v*10+0.5)/10)
end
local function characterId(p)
    local md=call(p,'getModData')
    if not md then return nil end
    local id=md.GrayfallPlayerHubId
    if type(id)~='string' or #id<1 or #id>100 or id:find('[^%w_%-]') then
        id=string.format('%.0f',clock())..'-'..string.format('%.0f',ZombRand(1000000000))..'-'..string.format('%.0f',ZombRand(1000000000))
        md.GrayfallPlayerHubId=id
    end
    return id
end
local function capture(p,forcedDead)
    local account=field(call(p,'getUsername'),128)
    if account=='' then return nil end
    local id=characterId(p)
    if not id then return nil end
    local desc=call(p,'getDescriptor')
    local name=field(tostring(call(desc,'getForename') or '')..' '..tostring(call(desc,'getSurname') or ''),300)
    -- B42.23 removed the old profession method. Never call getProfession().
    local job=call(desc,'getCharacterProfession')
    local profession=type(job)=='string' and job or call(job,'getName') or ''
    local isDead=forcedDead or call(p,'isDead')==true
    local kills=n(call(p,'getZombieKills'),100000000)
    local hours=n(call(p,'getHoursSurvived'),10000000)
    local health=n(call(call(p,'getBodyDamage'),'getHealth'),100)
    if isDead then health='0' end
    local skills={}
    for i=1,#SKILLS do
        local k=SKILLS[i]
        local perk=safe(function() if Perks then return Perks[k] end end)
        if perk then
            local level=tonumber(call(p,'getPerkLevel',perk))
            if level and level>=0 and level<=10 then
                skills[#skills+1]=k..'='..string.format('%.0f',math.floor(level))
            end
        end
    end
    local code=''
    local request=pending[account]
    if request and request.expires>=clock() then code=request.code end
    local row=table.concat({account,id,name,field(profession,210),isDead and '1' or '0',kills,hours,health,table.concat(skills,','),code},'\t')
    return {account=account,id=id,row=row,at=clock(),dead=isDead,code=code}
end
-- Write and read back exact lines (without printing private data).
local function writeVerified(lines,openWriter,openReader)
    local w,r,stage
    local ok=pcall(function()
        stage='open writer'; w=openWriter()
        if not w then error('writer nil') end
        stage='write'
        for i=1,#lines do w:write(lines[i]..'\n') end
        stage='close writer'; w:close();w=nil
        stage='open reader';r=openReader()
        if not r then error('reader nil') end
        stage='verify'
        for i=1,#lines do if r:readLine()~=lines[i] then error('readback mismatch') end end
        if r:readLine()~=nil then error('unexpected trailing content') end
        stage='close reader';r:close();r=nil
    end)
    if w then pcall(function() w:close() end) end
    if r then pcall(function() r:close() end) end
    return ok,stage
end
local function save(lines)
    local storage=safe(function() if getModStorage then return getModStorage() end end)
    if storage then
        local ok,stage=writeVerified(lines,function() return storage:writer(FILE) end,function() return storage:reader(FILE) end)
        if ok then return true,'mod_storage/<ModID>/'..FILE end
        log('ModStorage failed at '..tostring(stage)..'; trying legacy writer')
    else
        log('ModStorage unavailable; trying legacy writer')
    end
    -- Same legacy functions as working F6. B42 may redirect these into mod_storage.
    if getFileWriter and getFileReader then
        local ok,stage=writeVerified(lines,function() return getFileWriter(FILE,true,false) end,function() return getFileReader(FILE,false) end)
        if ok then return true,'legacy Lua or mod_storage/<ModID>/'..FILE end
        log('Legacy writer failed at '..tostring(stage))
    else log('Legacy writer/reader unavailable') end
    return false
end
local function export(target)
    local now=clock()
    lastAttempt=now
    if now<1000000000 then log('Invalid server clock');return false end
    local current,seen,archived,rows={},{},{},{}
    local targetRecord=nil
    -- The authenticated player from OnClientCommand is the priority, even if not yet in the list.
    if target then
        targetRecord=safe(function() return capture(target,false) end)
        if not targetRecord or targetRecord.code=='' then
            log('Pairing capture failed: account or character ID unavailable')
            return false
        end
        current[1]=targetRecord
        seen[targetRecord.account..'/'..targetRecord.id]=true
    end
    local players=safe(function() return getOnlinePlayers() end)
    local size=tonumber(call(players,'size')) or 0
    local skipped=0
    for i=0,size-1 do
        local p=call(players,'get',i)
        if p~=target then
            local record=safe(function() return capture(p,false) end)
            if record then
                local k=record.account..'/'..record.id
                if not seen[k] then current[#current+1]=record;seen[k]=true end
            else skipped=skipped+1 end
        end
    end
    for k,record in pairs(dead) do
        if now-record.at>1800 then dead[k]=nil
        elseif not seen[k] then archived[#archived+1]=record end
    end
    table.sort(archived,function(a,b) return a.at>b.at end)
    for i=1,math.min(math.max(0,200-#current),50,#archived) do rows[#rows+1]=archived[i].row end
    for i=1,math.min(200,#current) do rows[#rows+1]=current[i].row end
    for k,v in pairs(pending) do if v.expires<now then pending[k]=nil end end
    for k,t in pairs(lastPair) do if now-t>600 then lastPair[k]=nil end end
    local stamp=math.max(ms(),lastStamp+1)
    local lines={'GRAYFALL-PLAYER-HUB-2\t'..string.format('%.0f',stamp)}
    for i=1,#rows do lines[#lines+1]=rows[i] end
    lines[#lines+1]='END\t'..tostring(#rows)
    local ok,where=save(lines)
    if not ok then log('EXPORT FAILED: no verified file');return false end
    lastStamp=stamp;lastWrite=now
    log('EXPORT OK: '..tostring(#rows)..' records, '..tostring(skipped)..' skipped; '..where)
    return true
end
local function runExport(target)
    local ok,result=pcall(export,target)
    if not ok then log('Export aborted before verified save') end
    return ok and result==true
end
local function scheduled()
    local now=clock()
    if now<1000000000 or now-lastAttempt<30 or now-lastWrite<300 then return end
    runExport()
end
if Events.OnServerStarted then Events.OnServerStarted.Add(function() runExport() end) end
if Events.EveryOneMinute then Events.EveryOneMinute.Add(scheduled) end
if Events.OnTick then
    local tick=0
    Events.OnTick.Add(function()
        tick=tick+1
        if tick>=300 then tick=0;scheduled() end
    end)
end
if Events.OnPlayerDeath then Events.OnPlayerDeath.Add(function(p)
    if not p then return end
    local record=safe(function() return capture(p,true) end)
    if record then dead[record.account..'/'..record.id]=record;runExport() end
end) end
Events.OnClientCommand.Add(function(module,cmd,player,args)
    if module~=MODULE or cmd~='pair' or not player or type(args)~='table' then return end
    local account=call(player,'getUsername')
    if type(account)~='string' or account=='' or #account>128 then return end
    local now=clock()
    if now<1000000000 then return end
    if lastPair[account] and now-lastPair[account]<10 then
        sendServerCommand(player,MODULE,'notice',{text='Odczekaj 10 sekund.'});return
    end
    lastPair[account]=now
    local raw=args.code
    if type(raw)~='string' or #raw>32 then return end
    local code=raw:gsub('[%s%-]',''):upper()
    if #code~=12 or code:find('[^0123456789ABCDEF]') then
        sendServerCommand(player,MODULE,'notice',{text='Niepoprawny format kodu.'});return
    end
    pending[account]={code=code,expires=now+600}
    local ok=runExport(player)
    sendServerCommand(player,MODULE,'notice',{text=ok and 'Raport RC3 zapisany i odczytany. Czeka na synchronizacje WWW.' or 'RC3: blad eksportu. Zglos administracji; sprawdz log serwera.'})
end)
log('ready; report '..FILE..' via ModStorage')
