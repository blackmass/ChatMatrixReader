// core/tipfeed.js: the lines "@TS" / "@TK" / "@TH" read once (the form of now and the older form of a party finder listing), the tooltips that are up, the consumers of a kind
import { check, eq } from './helpers.mjs';
const { parseTip, TipFeed, TIP_CODES, ALIVE_S, GS } = await import('../app/core/tipfeed.js');
const { lfgOf } = await import('../app/core/tip_translate.js');
const { startTips } = await import('../app/tip_host.js');
const { DEFAULTS } = await import('../app/core/config.js');

const ITEM = 'item:279886::::::::38:1482::11:::::::';
const itemLine = (serial, frame = 'g', item = ITEM, rect = '150,300,375,180,1920,1080') => ({ channel: '@TS', sender: `item,${serial},${rect}`, text: item + GS + frame });
const lfgLine = (serial, leader = 'Alice', c = '110,210,280,40', rect = '100,200,300,150,1920,1080') => ({ channel: '@TS', sender: `lfg,${serial},${rect}`, text: [leader, ...c.split(',')].join(GS) });

eq(TIP_CODES, ['@TS', '@TK', '@TH'], 'the three lines');
{
  const p = parseTip(itemLine(4));
  eq([p.op, p.kind, p.serial, p.rect, p.pw, p.ph, p.fields], ['show', 'item', 4, { left: 150, bottom: 300, width: 375, height: 180 }, 1920, 1080, [ITEM, 'g']], 'the form of now: an item');
  const q = lfgOf(parseTip(lfgLine(5, 'Backk Stabzz')));
  eq([q.kind, q.serial, q.leader, q.capture, q.text, q.rect.width], ['lfg', 5, 'Backk Stabzz', { left: 110, bottom: 210, width: 280, height: 40 }, '', 300], 'the form of now: a party finder listing (the place of the words)');
  eq(lfgOf(parseTip({ channel: '@TS', sender: 'lfg,5,100,200,300,150,1920,1080', text: 'Alice' })).capture, null, 'a listing with no place of words has none');
  // the older form
  const o = lfgOf(parseTip({ channel: '@TS', sender: 'lfg,6,Old Leader,100,200,300,150,1920,1080,110,210,280,40', text: '6' }));
  eq([o.leader, o.capture, o.rect.left], ['Old Leader', { left: 110, bottom: 210, width: 280, height: 40 }, 100], 'the older form with the place of the words is read too');
  const w = lfgOf(parseTip({ channel: '@TS', sender: 'lfg,7,Old Leader,100,200,300,150,1920,1080', text: '  the words  ' }));
  eq([w.capture, w.text], [null, 'the words'], 'the older form that gives the words themselves');
  eq([parseTip({ channel: '@TK', sender: '9', text: '9' }), parseTip({ channel: '@TH', sender: '', text: '12' }), parseTip({ channel: '@TH', sender: 'x', text: '' })], [{ op: 'keep', serial: 9 }, { op: 'hide', serial: 12 }, null], 'keep and hide: the serial is in the sender or in the text');
  for (const bad of [null, { channel: 'W', sender: 'a', text: 'b' }, { channel: '@TS', sender: 'item,1,1,2,3', text: '' }, { channel: '@TS', sender: 'item,x,1,2,3,4,1920,1080', text: '' }, { channel: '@TS', sender: 'item,1,1,2,0,4,1920,1080', text: '' },
    { channel: '@TS', sender: 'item,1,1,2,3,4,0,1080', text: '' }, { channel: '@TS', sender: 'Bad Kind,1,1,2,3,4,1920,1080', text: '' }, { channel: '@TS', sender: ',1,1,2,3,4,1920,1080', text: '' }])
    eq(parseTip(bad), null, 'a wrong line is nothing: ' + JSON.stringify(bad));
}
{
  let t = 100; const log = [];
  const feed = new TipFeed({ now: () => t });
  feed.on('item', { show: tip => log.push(['item show', tip.slot, tip.serial, tip.fields[0]]), hide: (tip, why) => log.push(['item hide', tip.slot, tip.serial, why]) });
  feed.on('lfg', { show: tip => log.push(['lfg show', tip.slot, tip.serial]), hide: (tip, why) => log.push(['lfg hide', tip.serial, why]) });
  feed.onLine(itemLine(1)); feed.onLine(lfgLine(2));
  eq(log.splice(0), [['item show', 'item:g', 1, ITEM], ['lfg show', 'lfg', 2]], 'every kind goes to its own consumers');
  feed.onLine(itemLine(3, 'r', 'item:19019::::::::60:::::::'));
  eq([log.splice(0), feed.current('item').map(x => x.slot)], [[['item show', 'item:r', 3, 'item:19019::::::::60:::::::']], ['item:g', 'item:r']], 'the tooltip of a chat link is its own place: both are up');
  feed.onLine(itemLine(4, 'g', 'item:2589:::::::::::::'));
  eq(log.splice(0), [['item hide', 'item:g', 1, 'replaced'], ['item show', 'item:g', 4, 'item:2589:::::::::::::']], 'the same place shows another item: the old one is hidden (replaced), the new one is shown');
  t += 1; feed.onLine({ channel: '@TK', sender: '4', text: '4' });            // (the others were told to be alive at 100: nothing more since)
  t += 2; feed.tick();                                                        // 103: the others are 3 seconds old, this one 2
  const timeouts = log.splice(0);
  eq(timeouts.map(x => x.slice(0, 2).concat(x.at(-1))).sort().join('|'), 'item hide,item:r,timeout|lfg hide,2,timeout', 'no "@TK" for a while: closed (timeout), for each one that was not told to be alive');
  eq(feed.current('item').map(x => x.serial), [4], 'and the one that was told to be alive is still up');
  feed.onLine({ channel: '@TH', sender: '4', text: '4' });
  eq([log.splice(0), feed.current('item').length], [[['item hide', 'item:g', 4, 'hide']], 0], 'the line "@TH": hidden');
  feed.onLine({ channel: '@TH', sender: '999', text: '999' }); feed.onLine({ channel: '@TK', sender: '999', text: '999' });
  eq(log.length, 0, 'a serial that is not up is nothing');
  // a consumer that throws does not disturb the others; a consumer can be taken away
  const seen = [];
  feed.on('item', { show: () => { throw new Error('bad consumer'); } });
  const off = feed.on('item', { show: tip => seen.push(tip.serial) });
  feed.onLine(itemLine(10));
  eq(seen, [10], 'a consumer that throws: the others still get it');
  off(); feed.onLine(itemLine(11, 'r'));
  eq(seen, [10], 'a consumer that was taken away gets nothing more');
  eq(ALIVE_S, 2.5, 'the time of life of a tooltip');
}
{
  // the host: a party finder listing in the form of now: the picture of the place of the words is read and translated
  const events = [], grabs = [], asked = [];
  const cfg = { ...structuredClone(DEFAULTS), translator: 'google', target_lang: '한국어', ocr_enabled: true };
  let observer = null;
  const pic = { px: new Uint8Array(40 * 20 * 4).fill(30), width: 40, height: 20 };
  const host = startTips({ pipeline: { observe: fn => { observer = fn; } }, service: { submit: (token, text) => { asked.push([token, text]); return true; } }, settings: { cfg: () => cfg },
    capture: { game: { found: true, front: true, rect: [0, 0, 1920, 1080] }, clientSize: () => ({ width: 1920, height: 1080 }), grabClient: async (x, y, w, h) => { grabs.push([x, y, w, h]); return pic; } },
    ocr: { canRead: () => true, readFree: async () => 'LFM UBRS full' }, emit: (n, p) => events.push([n, p]), tickMs: 0 });
  observer({ channel: '@TS', sender: 'lfg,1,964,381,208,228,1920,1080', text: ['Alice', 960, 500, 216, 60].join(GS) });
  await new Promise(r => setTimeout(r, 20));
  eq(grabs[0], [956, 1080 - 564, 224, 68], 'the form of now: the picture is taken of the place of the words');
  check(asked.length === 1 && asked[0][1] === 'LFM UBRS full', 'and its words are translated');
  host.take(asked[0][0], '구인 UBRS 풀', null);
  check(/구인 UBRS 풀/.test(events.at(-1)[1].html), 'and shown');
  // an item tooltip is not a thing for the translation: nothing is shown, but the feed has it (the plugins are its consumers)
  const before = events.length;
  observer(itemLine(2));
  check(events.length === before && host.feed.current('item').length === 1, 'an item tooltip: the translation shows nothing; the feed holds it for its consumers');
  observer({ channel: '@TH', sender: '1', text: '1' });
  check(events.at(-1)[0] === 'tip-hide', 'the line "@TH" closes the translation');
}
