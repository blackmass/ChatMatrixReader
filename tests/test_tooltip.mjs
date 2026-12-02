// What plugins add next to a tooltip of the game: the lines (core/tooltip.js), the state of the tooltips and the blocks (TooltipHub), the host (tooltip_host.js), and the calls of a plugin (the bridge)
import { check, eq } from './helpers.mjs';
const { cleanLines, moneyHtml, blocksHtml, parseItemString, TooltipHub, COLORS, MAX_LINES } = await import('../app/core/tooltip.js');
const { startTooltips } = await import('../app/tooltip_host.js');
const { TipFeed, placeOnScreen, GS } = await import('../app/core/tipfeed.js');
const { PluginBridge, PluginError, LIMITS } = await import('../app/core/pluginbridge.js');
const { parseManifest } = await import('../app/core/plugins.js');

// ---- the lines a plugin sends
eq(cleanLines([{ left: '경매장', right: '3분 전' }, { left: '최저가', money: 10234, color: 'gold' }, { left: 'x', color: '#AABBCC' }]).lines,
  [{ left: '경매장', right: '3분 전', money: null, color: '' }, { left: '최저가', right: '', money: 10234, color: COLORS.gold }, { left: 'x', right: '', money: null, color: '#aabbcc' }], 'lines: a line has left, right or money, and a colour that is a name or #rrggbb');
for (const [bad, why] of [[[], 'no line'], [new Array(MAX_LINES + 1).fill({ left: 'a' }), 'too many'], [[{}], 'an empty line'], [[{ left: 'a', color: 'pink' }], 'a colour that is not one'], [[{ left: 'a', color: '#12345' }], 'a short colour'],
  [[{ left: 5 }], 'left is not a text'], [[{ left: 'a', money: -1 }], 'money below 0'], [[{ left: 'a', money: 'x' }], 'money that is not a number'], [[{ left: 'a', money: 1, right: 'b' }], 'money and right'], [['text'], 'a line that is not an object'], ['x', 'not a list'], [[{ left: 'a', money: 2e12 }], 'money too big']])
  check(!!cleanLines(bad).error, 'lines: refused: ' + why);
check(cleanLines([{ left: 'a\x01b\x0bc' + 'x'.repeat(300) }]).lines[0].left.length === 120 && !/[\x00-\x1f]/.test(cleanLines([{ left: 'a\x01b' }]).lines[0].left), 'lines: control characters are made spaces, the text is cut at 120');
check(cleanLines([{ right: 'only right' }]).lines.length === 1 && cleanLines([{ money: 5 }]).lines.length === 1, 'lines: a line may have only a right text or only money');

// ---- the html
eq([moneyHtml(10000), moneyHtml(102316), moneyHtml(2305), moneyHtml(5)].map(h => h.replace(/<[^>]+>/g, '')), ['1g 00s 00c', '10g 23s 16c', '23s 05c', '5c'], 'money: the zeros of a smaller part are written when a bigger one is there');
check(moneyHtml(102316).includes(COLORS.gold) && moneyHtml(102316).includes(COLORS.silver) && moneyHtml(102316).includes(COLORS.copper), 'money: gold, silver and copper in the colours of the coins');
{ const h = blocksHtml([{ title: '경매장 <b>', lines: [{ left: '<img src=x onerror=1>', right: '', money: null, color: '' }, { left: '최저가', right: '', money: 100, color: '' }] }, { title: 'B', lines: [{ left: 'x', right: 'y', money: null, color: '#ff0000' }] }]);
  check(!/<img|<b>/.test(h) && /&lt;img/.test(h), 'html: what a plugin sends is text: it cannot make a tag');
  check(h.includes('경매장 &lt;b&gt;') && h.includes('border-top') && h.includes('color:#ff0000'), 'html: more than one block: a title for every block, the blocks apart, the colour of a line');
  const one = blocksHtml([{ title: '경매장', lines: [{ left: '최저가', right: '', money: 100, color: '' }] }]);
  check(!one.includes('경매장') && one.includes('최저가'), 'html: a single block has no title (it would say nothing): only its lines'); }

// ---- the item string
eq(parseItemString('item:279886::::::::38:1482::11:::::::'), { id: 279886, level: 38, bonus: [], string: 'item:279886::::::::38:1482::11:::::::' }, 'item string: the item id and the level');
eq(parseItemString('item:19019::::::::60::::2:1234:5678').bonus, [1234, 5678], 'item string: the bonus ids (their number is at the 13th place)');
eq(parseItemString('item:19019::::::::60::::5:1234').bonus, [1234], 'item string: a number that is more than there are');
eq([parseItemString('item:abc'), parseItemString('spell:5'), parseItemString('item:0'), parseItemString(5), parseItemString('item:12|x')], [null, null, null, null, null], 'item string: what is not one is nothing');

// ---- the hub
const ITEM = 'item:279886::::::::38:1482::11:::::::';
const tipOf = (serial, frame = 'g', item = ITEM) => ({ op: 'show', kind: 'item', serial, slot: 'item:' + frame, rect: { left: 150, bottom: 300, width: 375, height: 180 }, pw: 1920, ph: 1080, fields: [item, frame], alive: 0 });
{
  const told = [], shown = [], hidden = []; let front = true;
  const hub = new TooltipHub({ notify: (k, v) => told.push([k, v]), show: p => shown.push(p), hide: p => hidden.push(p.key), front: () => front });
  hub.onShow(tipOf(1));
  eq(told[0], ['show', { id: 1, kind: 'item', frame: 'game', item: { id: 279886, level: 38, bonus: [], string: ITEM }, rect: { left: 150, top: 1080 - 480, width: 375, height: 180, screenWidth: 1920, screenHeight: 1080 } }], 'hub: a plugin is told the tooltip (the item, the place with y from the top)');
  hub.onShow({ ...tipOf(2), fields: ['item:abc', 'g'] }); check(told.length === 1, 'hub: a tooltip whose item is not right is not told');
  eq(hub.setBlock('p1', 'Auction', 99, [{ left: 'x', right: '', money: null, color: '' }]), false, 'hub: a block for a tooltip that is not up is nothing');
  const lines = [{ left: '최저가', right: '', money: 100, color: '' }];
  eq(hub.setBlock('p1', 'Auction', 1, lines), true, 'hub: a block for a tooltip that is up');
  eq([shown.length, shown[0].key, /Auction/.test(shown[0].html)], [1, 'item:g', false], 'hub: it is drawn (a single block: no title)');
  hub.setBlock('p0', 'Other', 1, lines);
  check(shown.length === 2 && shown[1].html.indexOf('Other') < shown[1].html.indexOf('Auction'), 'hub: the blocks of all plugins are in one drawing (in the order of the plugins), each with its title');
  hub.forget('p0'); check(!/Other/.test(shown.at(-1).html) && /최저가/.test(shown.at(-1).html), 'hub: a plugin that stops: its block goes');
  front = false; hub.tick(); eq(hidden, ['item:g'], 'hub: the game is not in front: the drawing goes');
  front = true; hub.tick(); check(shown.length > 3 && /최저가/.test(shown.at(-1).html), 'hub: the game is in front again: it comes back');
  hub.clearBlock('p1', 1); eq(hidden.length, 2, 'hub: a plugin takes its block away: nothing is left to draw');
  hub.setBlock('p1', 'Auction', 1, lines);
  hub.onHide(tipOf(1)); eq([hidden.length, told.at(-1)], [3, ['hide', { id: 1 }]], 'hub: the tooltip goes: the drawing goes and the plugins are told');
  eq(hub.setBlock('p1', 'Auction', 1, lines), false, 'hub: and nothing can be added to it');
  // the same place shows another item: the old one goes
  hub.onShow(tipOf(5)); hub.setBlock('p1', 'Auction', 5, lines);
  hub.onShow(tipOf(6, 'g', 'item:19019::::::::60:::::::'));
  eq([hidden.at(-1), told.filter(t => t[0] === 'hide').at(-1)[1].id, told.at(-1)[1].id], ['item:g', 5, 6], 'hub: the same place shows another item: the first is hidden (and told), the second is told');
  // the tooltip of a chat link is a place of its own
  hub.setBlock('p1', 'Auction', 6, lines); hub.onShow(tipOf(7, 'r')); hub.setBlock('p1', 'Auction', 7, lines);
  eq(shown.at(-1).key, 'item:r', 'hub: the tooltip of a chat link is drawn by itself (its own key)');
}

// ---- the host: from the feed to the drawing next to the tooltip of the game
{
  const events = [], told = []; let front = true;
  const feed = new TipFeed({ now: () => 0 });
  const host = startTooltips({ feed, capture: { game: { found: true, get front() { return front; }, rect: [1000, 50, 1920, 1080] } }, emit: (n, p) => events.push([n, p]), notify: (k, v) => told.push([k, v]), tickMs: 0 });
  feed.onLine({ channel: '@TS', sender: 'item,1,150,300,375,180,1920,1080', text: ITEM + GS + 'g' });
  eq(told[0][0], 'show', 'host: an item tooltip of the feed is told to the plugins');
  host.hub.setBlock('p', 'Auction', 1, [{ left: '최저가', right: '', money: 12345, color: '' }]);
  eq([events[0][0], events[0][1].key, events[0][1].rect, events[0][1].dx], ['ptip-show', 'item:g', [1150, 50 + (1080 - 480), 375, 180], undefined], 'host: drawn under the tooltip of the game (its place, so the width is the same): the place counted into the pixels of the screen');
  feed.onLine({ channel: '@TH', sender: '1', text: '1' });
  eq(events.at(-1), ['ptip-hide', { mode: 2, key: 'item:g' }], 'host: the tooltip goes: the drawing goes');
  const e2 = []; const feed2 = new TipFeed({ now: () => 0 });
  const h2 = startTooltips({ feed: feed2, capture: { game: { found: false } }, emit: (n) => e2.push(n), tickMs: 0 });
  feed2.onLine({ channel: '@TS', sender: 'item,1,150,300,375,180,1920,1080', text: ITEM + GS + 'g' }); h2.hub.setBlock('p', 'A', 1, [{ left: 'x', right: '', money: null, color: '' }]);
  eq(e2, [], 'host: the window of the game is not known: nothing is drawn');
  eq(placeOnScreen({ left: 10, bottom: 20, width: 30, height: 40 }, 1920, 1080, [100, 50, 960, 540]).rect, [105, 50 + Math.round((1080 - 60) * 0.5), 15, 20], 'place: counted into the pixels of the screen (a window half the size)');
  eq(placeOnScreen({ left: 1, bottom: 1, width: 1, height: 1 }, 0, 1080, [0, 0, 1, 1]), null, 'place: a screen of no size is nothing');
}

// ---- the calls of a plugin
{
  const ID = 'tooltip-test-plugin-0123456789';
  const manifest = parseManifest(JSON.stringify({ id: ID, name: 'T', version: '1.0.0', api: 1, permissions: { tooltip: true }, reasons: { tooltip: 'x' } }), ID).manifest;
  let clock = 0; const shown = [], hidden = [];
  const mk = granted => new PluginBridge({ manifest, granted, hooks: { tooltipShow: (id, lines) => { shown.push([id, lines]); return id === 1; }, tooltipHide: id => hidden.push(id) }, now: () => clock });
  const code = async p => { try { await p; return 'ok'; } catch (e) { return e instanceof PluginError ? e.code : 'other:' + e; } };
  eq(await code(mk({}).call('tooltip.show', { id: 1, lines: [{ left: 'a' }] })), 'denied', 'bridge: tooltip.show is denied without the permission');
  eq(await code(mk({}).call('tooltip.hide', { id: 1 })), 'denied', 'bridge: tooltip.hide too');
  const b = mk({ tooltip: true });
  eq(await b.call('tooltip.show', { id: 1, lines: [{ left: 'a', money: 5 }] }), { shown: true }, 'bridge: the lines go to the host, checked');
  eq(shown[0], [1, [{ left: 'a', right: '', money: 5, color: '' }]], 'bridge: what the host gets is the cleaned form');
  eq(await b.call('tooltip.show', { id: 2, lines: [{ left: 'a' }] }), { shown: false }, 'bridge: a tooltip that is not up: not shown');
  eq([await code(b.call('tooltip.show', { id: 'x', lines: [{ left: 'a' }] })), await code(b.call('tooltip.show', { id: 1, lines: [] })), await code(b.call('tooltip.show', { id: 1, lines: [{ left: 'a', color: 'bad' }] })), await code(b.call('tooltip.show', 'x'))], ['args', 'args', 'args', 'args'], 'bridge: a wrong id or lines are refused');
  await b.call('tooltip.hide', { id: 1 }); eq(hidden, [1], 'bridge: hide');
  clock = 5000; const c = mk({ tooltip: true }); let ok = 0, limited = 0;
  for (let i = 0; i < LIMITS.tooltipPerSec + 5; i++) { const r = await code(c.call('tooltip.show', { id: 1, lines: [{ left: 'a' }] })); if (r === 'ok') ok++; else if (r === 'limit') limited++; }
  eq([ok, limited], [LIMITS.tooltipPerSec, 5], 'bridge: at most so many calls a second');
}

// ---- what the plugin gets: the message of the host, read by the SDK of the page (the SDK file is run here with a stand-in for the page)
{
  const { tooltipMessage } = await import('../app/core/tooltip.js');
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../app/plugin_sdk.js', import.meta.url), 'utf8');
  let onMessage = null; const toHost = [];
  const parent = { postMessage: m => toHost.push(m) }, win = {};
  new Function('window', 'addEventListener', 'parent', 'document', 'ResizeObserver', 'console', src)(win, (n, f) => { if (n === 'message') onMessage = f; }, parent, { readyState: 'complete', documentElement: { scrollHeight: 10 } }, class { observe() {} }, console);
  const got = [];
  win.cmr.tooltip.onShow(e => got.push(['show', e])); win.cmr.tooltip.onHide(e => got.push(['hide', e]));
  const value = { id: 7, kind: 'item', frame: 'game', item: { id: 2589, level: 0, bonus: [], string: 'item:2589' }, rect: { left: 1, top: 2, width: 3, height: 4, screenWidth: 1920, screenHeight: 1080 } };
  const msg = tooltipMessage('show', value);
  eq([msg.cmr, msg.event, msg.value.type, msg.value.kind], [1, 'tooltip', 'show', 'item'], 'message: the type says show, the kind of the tooltip stays "item"');
  onMessage({ source: parent, data: msg });
  eq(got, [['show', value]], 'sdk: a plugin gets the tooltip as it was (with its own kind: item), without the type of the message');
  onMessage({ source: parent, data: tooltipMessage('hide', { id: 7 }) });
  eq(got.at(-1), ['hide', { id: 7 }], 'sdk: and the end of it');
  onMessage({ source: {}, data: msg }); eq(got.length, 2, 'sdk: a message that is not from the program is nothing');
  const acts = []; win.cmr.actions.onAction(e => acts.push(e)); onMessage({ source: parent, data: { cmr: 1, event: 'action', value: { action: 'open', value: 'v' } } });
  eq(acts, [{ action: 'open', value: 'v' }], 'sdk: an action');
  const items = []; win.cmr.gamedata.onItems(e => items.push(e)); onMessage({ source: parent, data: { cmr: 1, event: 'gamedata', value: { kind: 'items', req: 'a', rows: [] } } });
  eq(items, [{ req: 'a', rows: [] }], 'sdk: item data');
}

{ // the tooltip of an item link in the translation window: a name, plugins answer, the html goes back through reply
  const told = [], replies = []; let n = 1;
  const hub = new TooltipHub({ notify: (k, v) => { told.push([k, v]); return n; }, show() {}, hide() {}, front: () => false });
  const id = hub.askLink('쌍둥이 검', h => replies.push(h));
  eq(told[0], ['show', { id, kind: 'link', name: '쌍둥이 검' }], 'link tip: the plugins are told the name (a number of their own)');
  check(Number.isInteger(id) && id >= 1_000_000_000, 'link tip: its number is apart from the numbers of the tooltips of the game');
  eq(hub.setBlock('p', 'Auction', id, [{ left: '최저가', right: '', money: 100, color: '' }]), true, 'link tip: a plugin answers');
  check(replies.length === 1 && /최저가/.test(replies[0]), 'link tip: the html goes back (even when the game is not in front)');
  hub.tick(); eq(replies.length, 1, 'link tip: the tick of the game tooltips leaves it alone');
  n = 0; const r2 = []; hub.askLink('x', h => r2.push(h)); eq(r2, [''], 'link tip: no plugin may see tooltips: an empty answer at once');
  hub.forget('p'); check(replies.at(-1) === '', 'link tip: a plugin that stops: its lines go');
  const ind = blocksHtml([{ title: 'a', lines: [{ left: '수량', right: '3개', money: null, color: '', indent: true }] }]); check(/padding-left:14px/.test(ind), 'html: an indented line');
  eq(cleanLines([{ left: 'a', indent: true }]).lines[0].indent, true, 'lines: indent is kept'); check(!!cleanLines([{ left: 'a', indent: 1 }]).error, 'lines: indent is true or false');
}

// ---- the cursor told to the page of a plugin (a Mac gives no mouse-over events to a window that is not the active one): the SDK makes the events, the page view tells the cursor
{
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../app/plugin_sdk.js', import.meta.url), 'utf8');
  let onMessage = null; const parent = { postMessage: () => {} }, log = [];
  class Ev { constructor(type, init) { this.type = type; Object.assign(this, init); } }
  const mkEl = name => ({ name, dispatchEvent(e) { log.push([name, e.type, e.clientX, e.clientY, e.relatedTarget && e.relatedTarget.name]); } });
  const a = mkEl('a'), b = mkEl('b'); let at = a;
  const win = { MouseEvent: Ev };
  new Function('window', 'addEventListener', 'parent', 'document', 'ResizeObserver', 'console', src)(win, (n, f) => { if (n === 'message') onMessage = f; }, parent, { readyState: 'complete', documentElement: { scrollHeight: 10 }, elementFromPoint: () => at }, undefined, console);
  const point = (x, y) => onMessage({ source: parent, data: { cmr: 1, event: 'pointer', x, y } });
  point(10, 20);
  eq(log, [['a', 'mouseover', 10, 20, undefined], ['a', 'mousemove', 10, 20, undefined]], 'pointer: the cursor comes over an element: mouseover and mousemove');
  log.length = 0; point(11, 21); eq(log.map(x => x[1]), ['mousemove'], 'pointer: it moves on the same element: only mousemove');
  log.length = 0; at = b; point(30, 40);
  eq(log.map(x => [x[0], x[1], x[4]]), [['a', 'mouseout', 'b'], ['b', 'mouseover', undefined], ['b', 'mousemove', undefined]], 'pointer: another element: mouseout of the old one (with the new one as related target), mouseover of the new one');
  log.length = 0; point(null, null); eq(log.map(x => [x[0], x[1]]), [['b', 'mouseout']], 'pointer: the cursor leaves the page: mouseout');
  log.length = 0; point(null, null); eq(log, [], 'pointer: and nothing more');
}
{
  const { PageView } = await import('../app/pageview.js');
  globalThis.document = globalThis.document || { createElement: () => ({}) };
  const posted = [];
  const v = new PageView({});
  v.frame = { contentWindow: { postMessage: m => posted.push(m) }, getBoundingClientRect: () => ({ left: 100, top: 50, width: 300, height: 200 }) };
  v.tipAtPoint(150, 80); eq(posted.at(-1), { cmr: 1, event: 'pointer', x: 50, y: 30 }, 'page view: the cursor is told in the coordinates of the page');
  const n = posted.length; v.tipAtPoint(150, 80); eq(posted.length, n, 'page view: the same place again: nothing is sent');
  v.tipAtPoint(500, 80); eq(posted.at(-1), { cmr: 1, event: 'pointer', x: null, y: null }, 'page view: the cursor outside the page: it left');
  const m = posted.length; v.hideTip(); eq(posted.length, m, 'page view: already left: nothing more');
  const w = new PageView({}); w.tipAtPoint(1, 1); w.hideTip(); check(true, 'page view: no page yet: nothing happens');
}
