# Runs two pieces of addon/ChatMatrix/ChatMatrix.lua in a Lua with stand-ins for the game (lupa): B.mode (the last field of the state line "@CS") and Diag.restrict.finish (the end line "@RS").
# Usage: python3 tests/lua/run_restrict.py   (needs the python package lupa). Prints "ok: restrict" or the failures (exit 1).
import os, re, sys, lupa
root = os.path.join(os.path.dirname(__file__), '..', '..')
src = open(os.path.join(root, 'addon/ChatMatrix/ChatMatrix.lua'), encoding='utf8').read()
mode = re.search(r'^function B\.mode\(\).*$', src, re.M).group(0)
a = src.index('function Diag.restrict.finish()'); b = src.index('\nend\n', a) + 5
finish = src[a:b]
lua = lupa.LuaRuntime(unpack_returned_tuples=True)
lua.execute(r'''
Diag = { restrict = { on = false, count = 0, pre = {} }, bars = { rt = 0 }, disc = { act = false } }
function Diag.disc.active() return Diag.disc.act end
B = { api = false }
function B.restricted() return B.api end
L = setmetatable({}, { __index = function(_, k) return k end })
sent = {}; notes = {}
function PushLine(ch, sender, text) sent[#sent + 1] = ch end
function Diag.restrict.note(m) notes[#notes + 1] = m end
sawRestricted = false
''')
lua.execute(mode.replace('function B.mode()', 'function B.mode()', 1))
lua.execute('local B = B\n' + finish.replace('local R = Diag.restrict', 'local R = Diag.restrict'))
lua.execute(r'''
fails = {}
local function check(c, msg) if not c then fails[#fails + 1] = msg end end
B.api = true; check(B.mode() == 1, "restricted: mode 1")
B.api = false; Diag.disc.act = true; check(B.mode() == 2, "a quiet reading: mode 2")
Diag.disc.act = false; check(B.mode() == 3, "neither (a test): mode 3")
B.api = true; Diag.disc.act = true; check(B.mode() == 1, "both: the restriction wins")
-- the end of a restriction that began (R.on): the end line comes even when no censored message was seen
Diag.restrict.on = true; sent = {}; Diag.restrict.finish()
check(#sent == 1 and sent[1] == "@RS" and Diag.restrict.on == false, "a restriction that was told begins and ends with no censored message: @RS")
-- an end that no beginning was told of (a /reload in the middle) and no censored message: nothing (the heartbeat of the state lines stopping ends the reader's reading)
sent = {}; Diag.restrict.finish(); check(#sent == 0, "no beginning told and nothing seen: no @RS (the heartbeat ends it)")
-- a censored message was seen: @RS as before
sawRestricted = true; sent = {}; Diag.restrict.finish(); check(#sent == 1, "a censored message was seen: @RS")
Diag.bars.rt = 5; sent = {}; Diag.restrict.finish(); check(#sent == 1, "a censored line of the chat window was seen: @RS")
sent = {}; Diag.restrict.finish(); check(#sent == 0, "and not twice")
''')
fails = list(lua.globals().fails.values())
if fails:
    for f in fails: print('FAIL:', f)
    sys.exit(1)
print('ok: restrict')
