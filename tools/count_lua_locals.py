#!/usr/bin/env python3
"""Counts the local variables a Lua file has at its top level (the "main function" of the chunk).

World of Warcraft runs Lua 5.1: a function may have at most 200 local variables at the same time, and a file is one function. One too many and the addon does not load ("too many local
variables"). The file addon/ChatMatrix/ChatMatrix.lua is close to it, so new constants and helpers go into the table CMK (CMK.NAME), not into a new top-level `local`.

    python3 tools/count_lua_locals.py addon/ChatMatrix/ChatMatrix.lua [--list]

Exit code 1 when the count is 190 or more (a few are kept free on purpose). Only the top level is counted: locals inside a function, `if`, `for` ... are not (they end with their block).
A rough scan (comments and strings are skipped), good enough for this file's style; the real check is that the game loads the addon.
"""
import re, sys

LIMIT, WARN = 200, 190

def blank(m): return re.sub(r'[^\n]', ' ', m.group(0))

def top_level_locals(src):
    t = re.sub(r'--\[(=*)\[.*?\]\1\]', blank, src, flags=re.S)
    t = re.sub(r'--[^\n]*', blank, t)
    t = re.sub(r'\[(=*)\[.*?\]\1\]', blank, t, flags=re.S)
    t = re.sub(r'"(\\.|[^"\\\n])*"', blank, t)
    t = re.sub(r"'(\\.|[^'\\\n])*'", blank, t)
    toks = [(m.group(0), m.start()) for m in re.finditer(r'[A-Za-z_]\w*|\S', t)]
    line_of = lambda pos: t.count('\n', 0, pos) + 1
    depth, loop_do, found, i = 0, False, [], 0
    while i < len(toks):
        w, pos = toks[i]
        if w in ('function', 'if', 'for', 'while', 'repeat'): depth += 1
        elif w == 'do' and not loop_do: depth += 1
        if w in ('for', 'while'): loop_do = True
        elif w == 'do': loop_do = False
        if w in ('end', 'until'): depth -= 1
        if w == 'local' and depth == 0:
            if toks[i + 1][0] == 'function':
                found.append((toks[i + 2][0], line_of(pos)))
            else:
                j = i + 1
                while j < len(toks):
                    found.append((toks[j][0], line_of(pos))); j += 1
                    if j < len(toks) and toks[j][0] == ',': j += 1; continue
                    break
        i += 1
    return found

if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    names = top_level_locals(open(sys.argv[1], encoding='utf-8').read())
    if '--list' in sys.argv:
        for n, l in names: print(f'{l:6d}  {n}')
    print(f'{len(names)} top-level locals (the limit is {LIMIT}; keep it below {WARN})')
    sys.exit(1 if len(names) >= WARN else 0)
