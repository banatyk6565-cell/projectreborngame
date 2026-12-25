-- Grayfall Player Sync RC1 / Build 42 MP. No client-supplied stats or HTTP secrets.
if not isServer() then return end
local MODULE = 'GrayfallPlayerSync'
local FILE = 'Grayfall-PlayerHub-v1.tsv'
local SKILLS = {'Fitness','Strength','Sprinting','Lightfoot','Nimble','Sneak','Axe','Blunt','SmallBlunt','LongBlade','SmallBlade','Spear','Maintenance','Aiming','Reloading','Woodwork','Cooking','Farming','Doctor','Electricity','MetalWelding','Mechanics','Tailoring','Fishing','Trapping','PlantScavenging','Blacksmith','Carving','Masonry','Pottery','Glassmaking','Butchering','Husbandry','Tracking','FlintKnapping'}
local pending, dead, lastPair = {}, {}, {}
local lastWrite = 0
local function clock()
    if getTimestampMs then return math.floor(getTimestampMs()/1000) end
    if getTimestamp then return tonumber(getTimestamp()) or 0 end
    if os and os.time then return os.time() end
    return 0
end
local function safe(fn)
    local ok, value = pcall(fn)
    if ok then return value end
end
local function field(v, max)
    local s=tostring(v or ''):gsub('%c',' ')
    -- Avoid truncating a multibyte name in the middle of a character.
    if #s>max then return '' end
    return s
end
local function n(v, max)
    v=tonumber(v)
    if not v or v~=v or v<0 or v>max then return '' end
    return tostring(math.floor(v*10+0.5)/10)
end
local function characterId(p)
    local md = p:getModData()
    local id = md.GrayfallPlayerHubId
    if type(id)~='string' or #id<1 or #id>100 or id:find('[^%w_%-]') then
        local stamp = clock()
        id = tostring(stamp)..'-'..tostring(ZombRand(1000000000))..'-'..tostring(ZombRand(1000000000))
        md.GrayfallPlayerHubId = id
    end
    return id
end
local function capture(p, forcedDead)
    local account = field(p:getUsername(),128)
    if account=='' then return nil end
    local id=characterId(p)
    local desc=safe(function() return p:getDescriptor() end)
    local first=desc and safe(function() return desc:getForename() end) or ''
    local last=desc and safe(function() return desc:getSurname() end) or ''
    local name=field(tostring(first or '')..' '..tostring(last or ''),300)
    local profession=desc and safe(function() return desc:getProfession() end) or ''
    -- Build 42 may expose a profession object rather than a legacy string.
    if profession and type(profession)~='string' then
        profession=safe(function() return profession:getName() end) or ''
    end
    if not profession or profession=='' then
        profession=safe(function() return p:getDescriptor():getCharacterProfession():getName() end) or ''
    end
    local isDead=forcedDead or safe(function() return p:isDead() end)==true
    local kills=n(safe(function() return p:getZombieKills() end),100000000)
    local hours=n(safe(function() return p:getHoursSurvived() end),10000000)
    local health=n(safe(function() return p:getBodyDamage():getHealth() end),100)
    if isDead then health='0' end
    local skills={}
    for i=1,#SKILLS do
        local k=SKILLS[i]
        local level=safe(function() return p:getPerkLevel(Perks[k]) end)
        if level~=nil and tonumber(level) and tonumber(level)>=0 and tonumber(level)<=10 then
            table.insert(skills,k..'='..tostring(math.floor(tonumber(level))))
        end
    end
    local code=''
    local request=pending[account]
    if request and request.expires>=clock() then code=request.code end
    local row=table.concat({account,id,name,field(profession,210),isDead and '1' or '0',kills,hours,health,table.concat(skills,','),code},'\t')
    return {account=account,id=id,row=row,at=clock(),dead=isDead}
end
local function export()
    local rows, seen = {}, {}
    local now=clock()
    local players=getOnlinePlayers()
    local current={}
    for i=0,players:size()-1 do
        local p=players:get(i)
        local record=safe(function() return capture(p,false) end)
        if record then
            current[#current+1]=record
            seen[record.account..'/'..record.id]=true
        end
    end
    -- Send recent death records first, then current characters. A complete report is
    -- bounded; never infer death from a disconnected player.
    local archived={}
    for key,record in pairs(dead) do
        if now>0 and now-record.at>1800 then dead[key]=nil
        elseif not seen[key] then archived[#archived+1]=record end
    end
    table.sort(archived,function(a,b) return a.at>b.at end)
    local available=math.max(0,200-#current)
    for i=1,math.min(available,50,#archived) do rows[#rows+1]=archived[i].row end
    for i=1,math.min(200,#current) do rows[#rows+1]=current[i].row end
    for account,request in pairs(pending) do if request.expires<now then pending[account]=nil end end
    for account,t in pairs(lastPair) do if now-t>600 then lastPair[account]=nil end end
    local writer
    local ok=pcall(function()
        writer=getFileWriter(FILE,true,false)
        if not writer then error('writer unavailable') end
        writer:write('GRAYFALL-PLAYER-HUB-1\n')
        for i=1,#rows do writer:write(rows[i]..'\n') end
        writer:write('END\t'..tostring(#rows)..'\n')
        writer:close()
        writer=nil
    end)
    if writer then pcall(function() writer:close() end) end
    if not ok then print('[Grayfall Player Sync] Report write failed') end
    if ok then lastWrite=now end
    return ok
end
local function scheduled()
    local now=clock()
    if now>0 and now-lastWrite<300 then return end
    if now==0 then return end
    pcall(export)
end
if Events.OnServerStarted then Events.OnServerStarted.Add(function() pcall(export) end) end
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
    if not record then return end
    dead[record.account..'/'..record.id]=record
    pcall(export)
end) end
Events.OnClientCommand.Add(function(module,cmd,player,args)
    if module~=MODULE or cmd~='pair' or not player or type(args)~='table' then return end
    local account=safe(function() return player:getUsername() end)
    if type(account)~='string' or account=='' or #account>128 then return end
    local now=clock()
    if now<=0 then return end
    if lastPair[account] and now-lastPair[account]<10 then
        sendServerCommand(player,MODULE,'notice',{text='Odczekaj 10 sekund.'})
        return
    end
    lastPair[account]=now
    local raw=args.code
    if type(raw)~='string' or #raw>32 then return end
    local code=raw:gsub('[%s%-]',''):upper()
    if #code~=12 or code:find('[^0123456789ABCDEF]') then
        sendServerCommand(player,MODULE,'notice',{text='Niepoprawny format kodu.'})
        return
    end
    pending[account]={code=code,expires=now+600}
    local ok,result=pcall(export)
    sendServerCommand(player,MODULE,'notice',{text=(ok and result) and 'Kod przekazany. Sprawdz Player Hub na grayfall.pl za chwile.' or 'Blad raportu serwera. Zglos administracji.'})
end)
print('[Grayfall Player Sync] RC1 ready')
