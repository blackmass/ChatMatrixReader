# Runs the Diag.disc block of addon/ChatMatrix/ChatMatrix.lua (the protected messages - the guild Discord lines and any other line whose words are a protected text - read by the OCR quietly) in a Lua with stand-ins for the game (lupa).
# Usage: python3 tests/lua/run_disc.py   (needs the python package lupa; the tests of the program do not call it). Prints "ok" lines and exits 1 on a failure.
import os, sys, lupa
root = os.path.join(os.path.dirname(__file__), '..', '..')
src = open(os.path.join(root, 'addon/ChatMatrix/ChatMatrix.lua'), encoding='utf8').read()
a = src.index('-- Protected messages (the guild Discord chat of the game'); b = src.index('local function OnChatNow(')
block = src[a:b]
lua = lupa.LuaRuntime(unpack_returned_tuples=True)
lua.execute(r'''
Diag = {}; db = {}; now = 100; refreshed = 0; timers = {}
function issecret(v) return v == "SECRET" end
function GetTime() return now end
C_Timer = { After = function(t, f) timers[#timers + 1] = { t, f } end }
Diag.bars = { refresh = function() refreshed = refreshed + 1 end }
wantedNow = true; Diag.catchWanted = function(slot) return wantedNow and slot == 1 end
''')
lua.execute(block)
lua.execute(r'''
local D = Diag.disc
local LINE = "|Hchannel:GUILD_DISCORD|h[길드 디스코드]|h |A:UI-ChatIcon-Discord:0:0:0:0|a  |Hdiscorduser:1:1:2573:GUILD_DISCORD:|h[|cff3fc7ebJjam Bap|r]|h: |Kx2|k"
fails = {}
local function check(c, msg) if not c then fails[#fails + 1] = msg end end
check(D.has(LINE), "the discord line with a protected text is found")
check(D.has("|Hchannel:GUILD|h[길드]|h |Hplayer:A|h[A]|h: |Kx2|k"), "another channel is found too (no distinction)")
check(D.has("|Hplayer:A|h[A]|h says: |Kx2|k") and D.has("|Hplayer:A|h[A]|h whispers: |Kx2|k"), "a verb before the colon is fine")
check(not D.has("You have invited |Kx1|k") and not D.has("|Hplayer:A|h[A]|h invited |Kx1|k"), "a line that only ends with a protected name is not")
check(not D.has("|Hchannel:GUILD_DISCORD|h[길드 디스코드]|h |Hdiscorduser:1:1:2573:GUILD_DISCORD:|h[Jjam]|h: hello there"), "a discord line with readable words is not")
check(not D.has("|Hchannel:GUILD_DISCORD|h[x]|h |Hdiscorduser:1:1:2573:GUILD_DISCORD:|h[|Kx1|k]|h: hello"), "a protected NAME with readable words is not")
check(not D.has("|Hchannel:GUILD_DISCORD|h[x]|h |Hdiscorduser:1:1:2573:GUILD_DISCORD:|h[|Kx1|k]|h: hello |Kx2|k"), "words with one protected piece at the end are not (only a line whose words are all protected)")
check(D.has(LINE .. "  ") and D.has(LINE .. "|r") and D.has("|cff112233" .. LINE .. "|r |r"), "trailing spaces and the end of a colour are fine")
check(not D.has("SECRET") and not D.has(nil) and not D.has(5) and not D.has(""), "a secret value, nil, a number, empty: not")
check(not D.enabled() and not D.mark(LINE), "the option is off: nothing is marked")
db.protectedRead = true
check(D.enabled() and D.mark(LINE) and not D.mark("hello"), "the option is on: the line is marked")
wantedNow = false; check(not D.mark(LINE) and D.has(LINE), "a line that is not collected (the filter) is not marked")
wantedNow = true; check(D.mark(LINE), "collected again: marked")
check(not D.active(), "not active before a line")
now = 100; D.seen()
check(D.active() and refreshed == 1 and D.n == 1, "a line: active, the bars are refreshed")
now = 104.9; check(D.active(), "still active before the hold is over")
now = 105.1; check(not D.active(), "over after the hold (5 s)")
now = 110; D.seen(); now = 113; D.seen(); now = 117.9
check(D.active(), "another line extends the time")
check(#timers >= 3, "a timer for every line to turn the bars off")
now = 119; for _, t in ipairs(timers) do t[2]() end
check(not D.active() and refreshed >= 4, "when the time is over the timer refreshes the bars (off)")
db.protectedRead = false; check(not D.mark(LINE), "the option off again")
''')
fails = list(lua.globals().fails.values())
if fails:
    for f in fails: print('FAIL:', f)
    sys.exit(1)
print('ok: disc')
