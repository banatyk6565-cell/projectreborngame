"""Lua 5.4 syntax + mocked PZ and Redis command checks (no running game needed)."""
import ctypes
import pathlib
import subprocess
import json
base=pathlib.Path(__file__).resolve().parents[1]
lib=ctypes.CDLL("liblua5.4.so.0")
lib.luaL_newstate.restype=ctypes.c_void_p
L=lib.luaL_newstate()
lib.luaL_openlibs.argtypes=[ctypes.c_void_p]
lib.luaL_openlibs(L)
lib.luaL_loadstring.argtypes=[ctypes.c_void_p,ctypes.c_char_p]
lib.lua_pcallk.argtypes=[ctypes.c_void_p,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_longlong,ctypes.c_void_p]
lib.lua_tolstring.argtypes=[ctypes.c_void_p,ctypes.c_int,ctypes.c_void_p];lib.lua_tolstring.restype=ctypes.c_char_p
lib.lua_close.argtypes=[ctypes.c_void_p]
def run(s):
    if lib.luaL_loadstring(L,s.encode()) or lib.lua_pcallk(L,0,0,0,0,None):
        raise RuntimeError(lib.lua_tolstring(L,-1,None).decode())
try:
    mod=base/'playerhub/mod/GrayfallPlayerSync/42/media/lua'
    for f in mod.rglob('*.lua'):
        run("assert(loadfile("+json.dumps(str(f))+"))")
    run('''
local callbacks={}
Events=setmetatable({}, {__index=function(t,k) local v={Add=function(f)callbacks[k]=f end};rawset(t,k,v);return v end})
local now=1798236000
function isServer() return true end
function getTimestampMs() return now*1000 end
function ZombRand(n) return 17 end
local md={}
local player={getUsername=function()return 'Franek' end,getModData=function()return md end,getDescriptor=function()return {getForename=function()return 'Anna' end,getSurname=function()return 'Test' end,getProfession=function()error('obsolete method called') end,getCharacterProfession=function()return 'Mechanic' end}end,getZombieKills=function()return 25 end,getHoursSurvived=function()return 12.5 end,getBodyDamage=function()return {getHealth=function()return 84 end}end,getPerkLevel=function()return 4 end,isDead=function()return false end}
Perks=setmetatable({}, {__index=function(t,k)return k end})
local online=0
function getOnlinePlayers()return {size=function()return online end,get=function()return player end}end
local report=''
local mode='native'
local notice=''
local function writer()report='';return {write=function(self,s)report=report..s end,close=function()end}end
local function reader()
  local lines={};for l in report:gmatch('([^\\n]*)\\n') do lines[#lines+1]=l end
  local i=0
  return {readLine=function()i=i+1;if mode=='failure' then return 'corrupt' end;return lines[i] end,close=function()end}
end
function getModStorage()
 if mode=='legacy' then return nil end
 return {writer=function(self,name)assert(name=='Grayfall-PlayerHub-v3.txt');return writer() end,reader=function(self,name)return reader()end}
end
function getFileWriter()assert(mode~='native');return writer()end
function getFileReader()return reader()end
function sendServerCommand(p,m,c,a) assert(p==player);assert(m=='GrayfallPlayerSync');notice=a.text end
dofile(''' + json.dumps(str(mod/'server/GrayfallPlayerSyncServer.lua')) + ''')
callbacks.OnServerStarted()
assert(report:find('GRAYFALL%-PLAYER%-HUB%-2'))
assert(report:find('END\t0'))
callbacks.OnClientCommand('GrayfallPlayerSync','pair',player,{code='AAAB-BBCC-CDDD',account='Imposter',kills=999999})
assert(notice:find('zapisany'))
assert(report:find('Anna Test'))
assert(report:find('Mechanic'))
assert(report:find('AAABBBCCCDDD'))
assert(not report:find('Imposter'))
assert(not report:find('999999'))
local id=md.GrayfallPlayerHubId
online=1;now=now+301;callbacks.EveryOneMinute()
assert(report:find('AAABBBCCCDDD'))
assert(md.GrayfallPlayerHubId==id)
mode='legacy';now=now+301;callbacks.EveryOneMinute()
assert(report:find('END\t1'))
assert(not report:find('AAABBBCCCDDD'))
mode='failure';now=now+11;callbacks.OnClientCommand('GrayfallPlayerSync','pair',player,{code='AAAB-BBCC-CDDD'})
assert(notice:find('blad eksportu'))
print('PZ mocked ModStorage, boot, direct pair, legacy fallback and readback failure: OK')
''')
    source=json.loads(subprocess.check_output(['node','-e',"console.log(JSON.stringify(require('./lib/player-hub').scripts))"],cwd=base))
    def lua_str(s):return '[==['+s+']==]'
    run('''
local kv,h,z={},{},{}
redis={call=function(cmd,k,a,b,c,d)
 if cmd=='GET' then return kv[k] end
 if cmd=='SET' then if b=='NX' and kv[k] then return false end;kv[k]=a;return 'OK' end
 if cmd=='DEL' then kv[k]=nil;if a then kv[a]=nil end;return 1 end
 if cmd=='HGET' then return h[k] and h[k][a] end
 if cmd=='HSET' then h[k]=h[k] or {};h[k][a]=b;if c then h[k][c]=d end;return 1 end
 if cmd=='HDEL' then if h[k] then h[k][a]=nil end;return 1 end
 if cmd=='ZADD' then z[k]=z[k] or {};z[k][b]=a;return 1 end
 if cmd=='ZREM' then if z[k] then z[k][a]=nil end;return 1 end
 error(cmd)
end}
local function copy(t) if type(t)~='table' then return t end;local o={};for k,v in pairs(t) do o[k]=copy(v)end;return o end
cjson={decode=function(v) if v=='{}' then return {} end;return copy(v) end,encode=copy}
local pair=assert(load('''+lua_str(source['PAIR_LUA'])+'''))
local sync=assert(load('''+lua_str(source['SYNC_LUA'])+'''))
local opt=assert(load('''+lua_str(source['OPT_LUA'])+'''))
KEYS={'byDiscord','rate:1','p:pending:1','p:code:abc'}
ARGV={'1','abc','','p:'}
assert(pair()==1)
assert(pair()==-1)
kv.token='valid'
KEYS={'token','byGame','byDiscord','profiles','rank','rankData','meta'}
local function report(capture,rows,token,mode)
 ARGV={token or 'valid',{capturedAt=capture,players=rows},'p:',tostring(capture),mode}
 return sync()
end
local function row(account,id,code,dead,kills)
 return {account=account,id=id,name='Test',skills={Fitness=5},codeHash=code,dead=dead,kills=kills,hours=24}
end
assert(report(1,{row('game1','game1:one','abc',false,2)},'bad').error=='unauthorized')
local r=report(1,{row('game1','game1:one','abc',false,2)})
assert(r.linked==1 and h.byGame.game1=='1' and h.byDiscord['1']=='game1')
assert(not kv['p:code:abc'])
assert(report(1,{row('game1','game1:one','',false,500)}).duplicate)
assert(h.profiles['1'].characters[1].kills==2)
assert(report(2,{row('game2','game2:other','abc',false,90)}).saved==0)
KEYS={'profiles','rank','rankData'};ARGV={'1','1'};assert(opt()==1 and z.rank['1']==2)
KEYS={'token','byGame','byDiscord','profiles','rank','rankData','meta'}
assert(report(3,{row('game1','game1:one','',true,3)}).saved==1)
assert(not z.rank['1'])
assert(report(4,{row('game1','game1:two','',false,1)}).saved==1)
assert(#h.profiles['1'].characters==2 and h.profiles['1'].activeId=='game1:two')
assert(h.profiles['1'].characters[2].dead==true and z.rank['1']==1)
KEYS={'profiles','rank','rankData'};ARGV={'1','0'};assert(opt()==1 and not z.rank['1'])
KEYS={'token','byGame','byDiscord','profiles','rank','rankData','meta'}
kv.token=nil
assert(report(5,{row('game1','game1:two','',false,2)},'bad').error=='unauthorized')
assert(report(5,{row('game1','game1:two','',false,2)},'','owner-import').saved==1)
assert(report(6,{row('game1','game1:two','',false,3)},'','cloud-pull').saved==1)
print('Redis Lua mocked atomic pairing, duplicate, privacy, death/archive and rankings: OK')
''')
finally:lib.lua_close(L)
