-- No stats, IDs or secrets supplied by the client: only a one-time pairing code.
if not isClient() then return end
require 'ISUI/ISTextBox'
require 'ISUI/ISModalDialog'
local MODULE='GrayfallPlayerSync'
local function notice(text)
    local modal=ISModalDialog:new(0,0,380,150,text,false,nil,nil,0)
    modal:initialise()
    modal:addToUIManager()
end
local function prompt(playerNum)
    local player=getSpecificPlayer(playerNum)
    if not player then return end
    local dialog=ISTextBox:new(0,0,400,165,'Kod z grayfall.pl/player.html','',nil,function(_,button)
        if button.internal~='OK' then return end
        local code=button.parent.entry:getText()
        if type(code)=='string' then sendClientCommand(player,MODULE,'pair',{code=code}) end
    end,playerNum)
    dialog:initialise()
    dialog:addToUIManager()
end
Events.OnFillWorldObjectContextMenu.Add(function(playerNum,context,worldObjects,test)
    if test then return end
    context:addOption('Grayfall Player Hub - polacz konto',playerNum,prompt)
end)
Events.OnServerCommand.Add(function(module,command,args)
    if module==MODULE and command=='notice' and args and type(args.text)=='string' then notice(args.text) end
end)
