// chatmodel.js / windowfeed.js / theme.js / fade.js against the 2.0 Python answers (tests/golden/feed.json)
import fs from 'node:fs';
import path from 'node:path';
import { WindowFeed } from '../app/core/windowfeed.js';
import * as theme from '../app/core/theme.js';
import * as fade from '../app/core/fade.js';
import { log } from '../app/core/log.js';
import { HERE, check, eq, canon } from './helpers.mjs';

log.quiet = true;
const FILE = path.join(HERE, 'golden', 'feed.json');
// feed.json is 27 MB: it is not kept in git (tests/golden/.gitignore). `python tools/make_golden.py <ChatMatrixReader2/app>` makes it again.
const G = JSON.parse(fs.readFileSync(FILE, 'utf8'));

// 3.x writes the mark of a channel in square brackets ("[1] [Name]: text", as the game does), 2.0 wrote round ones ("(1) [Name]: text"): the same answers with that one
// difference. (Only the beginning of a piece of text, after the time: "12:00:00 (1) " -> "12:00:00 [1] ", "(음성) " -> "[음성] ".)
const MARK = /^((?:\d\d:\d\d:\d\d )?)\(([^()\s]{1,6})\) /;
const brackets = v => (Array.isArray(v) ? v.map(brackets) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'text' && typeof x === 'string' ? x.replace(MARK, '$1[$2] ') : brackets(x)])) : v);
// 3.x marks the sender piece that can be clicked (`name: true`, the option name_click): 2.0 knew nothing of it, so the key is left out of the comparison
const noName = v => (Array.isArray(v) ? v.map(noName) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'name').map(([k, x]) => [k, noName(x)])) : v);
const sameAs2 = (got, want) => { got = noName(got); return canon(got) === canon(want) || canon(got) === canon(brackets(want)); };

for (const f of G.feeds) {
  const feed = new WindowFeed(f.wid, () => ({ ...f.cfg, pending_mark: false }), () => f.conf);       // (the 2.0 answer key has no "…" line)
  let bad = 0, ops = 0;
  f.log.forEach(([ev, want], i) => {
    const got = feed.handle(ev);
    ops += got.length;
    if (!sameAs2(got, want) && bad++ < 2) eq(noName(got), brackets(want), `${f.name} wid ${f.wid} swap ${f.swap} max ${f.max_lines}: event ${i} (${ev.type})`);
  });
  check(bad === 0, `${f.name} wid ${f.wid}: ${bad} events gave other operations`);
  check(sameAs2(feed.model.blocks, f.blocks), `${f.name} wid ${f.wid}: the final blocks are the same`);
  check(canon(feed.model.blocks.map(b => feed.model.color(b))) === canon(f.colors), `${f.name} wid ${f.wid}: the block colours are the same`);
  check(canon(feed.model.typeColors) === canon(f.type_colors), `${f.name} wid ${f.wid}: the chat type colours are the same`);
  console.log(`  ${f.name} wid ${f.wid} swap ${f.swap} max ${f.max_lines}: ${f.log.length} events, ${ops} operations, ${feed.model.blocks.length} blocks left`);
}

const camel = s => s.replace(/_(\w)/g, (_, c) => c.toUpperCase());
let bad = 0;
for (const [fn, args, want] of G.theme) {
  const mod = fn === 'alpha' ? fade : theme;
  const got = mod[camel(fn)](...args);
  if (JSON.stringify(got) !== JSON.stringify(want) && bad++ < 8) eq(got, want, `${fn}(${JSON.stringify(args)})`);
  else check(true, '');
}
check(bad === 0, `theme/fade: ${bad} of ${G.theme.length} differ`);
{
  // the 3.x form: a line with no right-hand text is one cell over both columns (the golden form above has an empty second cell)
  const w = theme.tipHtml(['plain', 'Head\fPlate'], true);
  check(w.includes('<tr><td colspan=2><span style="color:#ffffff">plain</span></td></tr>') && w.includes('<td align="right">'), 'theme/tipHtml wide: a line of its own spans both columns, a two-sided line keeps its two cells');
  // the colour goes on after the right-hand separator (the addon writes a marker only where the colour changes): the sell price whose label is gold has its gold coin gold too
  const money = theme.tipHtml(['\x0b<Sell Price\x0c1g\x0b1 \x0b>47s\x0b1 \x0b?43c'], true);
  check(money.includes('<td><span style="color:#ffd100">Sell Price</span></td>') && money.includes('<td align="right"><span style="color:#ffd100">1g</span><span style="color:#ffffff"> </span><span style="color:#c7c7cf">47s</span><span style="color:#ffffff"> </span><span style="color:#eda55f">43c</span></td>'), 'theme/tipHtml: the colour of the left text goes on into the right text (1g is gold)');
  check(theme.tipHtml(['Head\x0c\x0b>Plate'], true).includes('<td align="right"><span style="color:#c7c7cf">Plate</span></td>'), 'theme/tipHtml: a colour set at the start of the right text is its own');
  check(theme.tipHtml(['plain']) === theme.tipHtml(['plain'], false) && theme.tipHtml(['plain']).includes('<td></td>'), 'theme/tipHtml: the golden form is the default');
}
