# Runs the tooltip block of addon/ChatMatrix/ChatMatrix.lua (the part between "-- ---- tooltips of the game that the reader uses" and the next section) in a Lua with stand-ins for the game (lupa).
# Usage: python3 tests/lua/run_tooltip.py   (needs the python package lupa; the tests of the program do not call it)
import sys, os, lupa
root = os.path.join(os.path.dirname(__file__), '..', '..')
src = open(os.path.join(root, 'addon/ChatMatrix/ChatMatrix.lua'), encoding='utf8').read()
a = src.index('-- ---- tooltips of the game that the reader uses'); b = src.index("-- ---- the game's own chat box translates")
block = src[a:b]
lua = lupa.LuaRuntime(unpack_returned_tuples=True)
lua.execute(r'''
Diag = { add = function() end }; db = { }; floor, max = math.floor, math.max
function issecret() return false end
sent = {}; timers = {}; now = 100
function PushLine(ch, sender, text) sent[#sent + 1] = ch .. "|" .. sender .. "|" .. text end
function GetTime() return now end
C_Timer = { After = function(t, f) timers[#timers + 1] = f end, NewTicker = function() end }
function GetPhysicalScreenSize() return 1920, 1080 end
function MaxDelaySec() return 2 end
function HoldSec() return 0.1 end
pushedTotal, deliveredTotal = 0, 0
function hooksecurefunc() end
local function Frame(name, shown, rect, scale)
    local f = { name = name, shown = shown, rect = rect, scale = scale or 1, hooks = {} }
    function f:IsShown() return self.shown end
    function f:GetRect() return self.rect[1], self.rect[2], self.rect[3], self.rect[4] end
    function f:GetEffectiveScale() return self.scale end
    function f:HookScript(ev, fn) self.hooks[ev] = fn end
    return f
end
root = Frame("root", true, { 0, 0, 1920, 1080 }, 1)
GameTooltip = Frame("GameTooltip", false, { 100, 200, 250, 120 }, 1.5)
ItemRefTooltip = Frame("ItemRefTooltip", false, { 400, 300, 200, 100 }, 1)
GameTooltip.item = nil
function GameTooltip:GetItem() return "Name", self.item end
ItemRefTooltip.item = nil
function ItemRefTooltip:GetItem() return "Name", self.item end
LFGBrowseSearchEntryTooltip = Frame("lfg", false, { 50, 60, 300, 150 }, 1)
LFGBrowseSearchEntryTooltip.Comment = Frame("comment", false, { 60, 70, 280, 40 }, 1)
function LFGBrowseSearchEntryTooltip.Comment:GetText() return "|Kt27|k" end
LFGBrowseSearchEntryTooltip.Leader = { Name = { GetText = function() return "|cffff0000Leader, Name|r" end } }
function runTimers() local t = timers; timers = {}; for _, f in ipairs(t) do f() end end
''')
lua.execute(block.replace('local T = {', 'T = {', 1) if False else block)
lua.execute(r'''
T = Diag.tipTr
res = {}
local function out(k, v) res[#res + 1] = k .. "=" .. tostring(v) end
local LINK = "|cnIQ3:|Hitem:279886::::::::38:1482::11:::::::|h[Sacrificial Sword]|h|r"
-- an item tooltip comes
GameTooltip.item = LINK; GameTooltip.shown = true
T.shown(T.entries.item, true); out("before the stay", #sent); runTimers()
out("item TS", sent[1])
-- the same again: nothing new
now = now + 1; T.shown(T.entries.item); runTimers(); out("same item again", #sent)
-- the tick: alive
T.tick(); out("tick TK", sent[#sent])
-- another item (the mouse went to the next slot)
now = now + 1; GameTooltip.item = "|Hitem:19019::::::::60:::::::|h[x]|h"; T.tick(); runTimers(); out("next item", sent[#sent])
-- hide
GameTooltip.shown = false; T.tick(); out("hide TH", sent[#sent])
-- a tooltip that is not an item
GameTooltip.item = nil; GameTooltip.shown = true; now = now + 1; T.tick(); runTimers(); out("not an item: lines", #sent)
GameTooltip.shown = false
-- the chat link tooltip
ItemRefTooltip.item = LINK; ItemRefTooltip.shown = true; now = now + 1; T.shown(T.entries.itemref, true); runTimers(); out("itemref TS", sent[#sent])
-- lfg with a comment, then without
LFGBrowseSearchEntryTooltip.shown = true; LFGBrowseSearchEntryTooltip.Comment.shown = true; now = now + 1; T.shown(T.entries.lfg, true); runTimers(); out("lfg TS", sent[#sent])
local n = #sent
LFGBrowseSearchEntryTooltip.Comment.shown = false; now = now + 1; T.tick(); local th = false; for i = n + 1, #sent do if sent[i]:sub(1, 4) == "@TH|" then th = sent[i] end end; out("lfg no comment: TH", th)
-- the option off
db.tipSend = false; local before = #sent; ItemRefTooltip.shown = false; GameTooltip.shown = true; GameTooltip.item = LINK; now = now + 1; T.shown(T.entries.item, true); runTimers(); T.tick(); out("option off: new lines", #sent - before)
db.tipSend = nil
-- the queue is full: nothing is told, the next tick tries again
pushedTotal = 50; before = #sent; now = now + 1; T.shown(T.entries.item, true); runTimers(); out("queue full: new lines", #sent - before)
pushedTotal = 0; now = now + 1; T.tick(); runTimers(); out("queue free again: lines", table.concat({ table.unpack(sent, before + 1) }, " ; "):gsub("\29", "^"))
-- a faster one than MIN_GAP is kept back
GameTooltip.item = "|Hitem:1234:::::::::|h[x]|h"; before = #sent; T.shown(T.entries.item, true); runTimers(); out("too soon: new lines", #sent - before)
-- bad item strings
out("bad link", tostring(T.entries.item.read({ GetItem = function() return "n", "item:abc" end })))
''')
res = list(lua.globals().res.values())
for r in res: print(r)
