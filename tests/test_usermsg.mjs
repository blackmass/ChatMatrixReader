// The user message of the AI (core/usermsg.js): the template {{ori_msg}} / {{prev_chat:N}}, the buffer of the last lines, the request that goes out, and the key of the cache.
import { check, eq } from './helpers.mjs';
import { memoryFiles } from './memoryfiles.mjs';
import { log } from '../app/core/log.js';
import { Glossary } from '../app/core/glossary.js';
import { Usage } from '../app/core/usage.js';
import { Translator } from '../app/core/translate.js';
import { TranslationService } from '../app/core/translation_service.js';
import { render, prevCounts, usesContext, maxPrev, isDefault, formatLine, channelLabel, ChatContext } from '../app/core/usermsg.js';
import { cleanByMethod, withMethod } from '../app/core/translate_rules.js';
import { Pipeline } from '../app/core/pipeline.js';
import { DEFAULTS } from '../app/core/config.js';

log.quiet = true;

// ---- the template
eq([isDefault(''), isDefault('  {{ori_msg}}\n'), isDefault('x {{ori_msg}}'), isDefault(undefined)], [true, true, false, true], 'the default template is {{ori_msg}} (or nothing)');
eq(render('{{ori_msg}}', 'hello', ['a']), 'hello', 'default: the line as it is');
eq(render('', 'hello', ['a']), 'hello', 'empty: the line as it is');
eq(prevCounts('{{prev_chat:3}} x {{ prev_chat : 50 }} {{prev_chat}} {{prev_chat:0}}'), [3, 20, 5, 1], 'the numbers of {{prev_chat:N}}: 1..20, the default 5');
eq([usesContext('{{ori_msg}}'), usesContext('a {{prev_chat:2}}'), maxPrev('{{prev_chat:2}} {{prev_chat:7}}'), maxPrev('x')], [false, true, 7, 0], 'usesContext / maxPrev');
const T = 'Earlier:\n{{prev_chat:2}}\n\nTranslate:\n{{ori_msg}}';
eq(render(T, 'LINE', ['l1', 'l2', 'l3']), 'Earlier:\nl2\nl3\n\nTranslate:\nLINE', '{{prev_chat:2}}: the last two, the oldest first');
eq(render(T, 'LINE', ['l1']), 'Earlier:\nl1\n\nTranslate:\nLINE', 'fewer lines than asked: the ones there are');
eq(render(T, 'LINE', []), 'Translate:\nLINE', 'no lines: the paragraph with {{prev_chat}} goes (no heading left alone)');
eq(render('Context: {{prev_chat:3}} / {{ori_msg}}', 'LINE', []), 'Context:  / LINE', 'a paragraph that has the line in it stays, even when there is no context');
eq(render('Only context: {{prev_chat:2}}', 'LINE', ['a']), 'Only context: a\n\nLINE', 'no {{ori_msg}} in the template: the line is added at the end (never a request without it)');
eq(render('Only context: {{prev_chat:2}}', 'LINE', []), 'LINE', 'and with no lines: just the line');
eq(render('A {{ori_msg}} B {{ori_msg}}', 'X', []), 'A X B X', '{{ori_msg}} twice');
eq(render('{{prev_chat:2}}\n\n{{ori_msg}}', 'say {{prev_chat:2}} please', ['p']), 'p\n\nsay {{prev_chat:2}} please', 'what the chat says is never taken for a placeholder');
eq(render('{{ori_msg}} $& $1', 'a$&b', []), 'a$&b $& $1', 'no replacement patterns of the language');

// ---- the lines
eq([channelLabel('G'), channelLabel('W'), channelLabel('C3'), channelLabel('!OCR'), channelLabel('ZZ')], ['Guild', 'Whisper', 'Channel 3', 'OCR', 'ZZ'], 'channel names for the AI');
eq(formatLine({ channel: 'P', sender: 'Bob', text: ' hi\n there\x00 ' }), '[Party] Bob: hi there', 'a line: [channel] name: words (one line, no control characters)');
eq(formatLine({ channel: 'S', sender: '', text: 'x' }), '[Say] x', 'no name');

// ---- the buffer
{
  let now = 1_000_000; const c = new ChatContext({ keep: 4, clock: () => now });
  c.add('S', 'a', 'one'); now += 60_000; c.add('G', 'b', 'two'); now += 60_000; c.add('S', 'c', 'three'); c.add('S', 'd', '   '); now += 60_000; c.add('S', 'e', 'four');
  eq(c.recent(10, { channel: 'S', same: true, minutes: 5 }).map(l => l.text), ['one', 'three', 'four'], 'the same channel only, the oldest first, an empty line is not kept');
  eq(c.recent(10, { channel: 'S', same: false, minutes: 5 }).map(l => l.text), ['one', 'two', 'three', 'four'], 'every channel');
  eq(c.recent(2, { channel: 'S', same: true, minutes: 5 }).map(l => l.text), ['three', 'four'], 'the last n');
  now += 210_000;
  eq(c.recent(10, { channel: 'S', same: false, minutes: 5 }).map(l => l.text), ['three', 'four'], 'older than the minutes: not context ("one" and "two" are 6.5 and 5.5 minutes old)');
  c.add('S', 'f', 'five'); c.add('S', 'g', 'six');
  eq(c.lines.length, 4, 'the buffer keeps only so many lines');
}

// ---- what goes out: the request of the AI server
const mkFiles = () => memoryFiles({ 'Glossary.txt': 'LFM = 구인\nDPS = 딜러\n' });
async function sent(cfg, text) {
  const calls = [];
  const http = { json: async (url, body) => { calls.push(body); return { choices: [{ message: { content: 'T' } }] }; } };
  const t = new Translator({ http, glossary: new Glossary(mkFiles(), { now: () => 0 }), usage: new Usage(mkFiles()), now: () => 0, sleep: async () => {} });
  await t.translate({ translator: 'openai', api_url: 'http://x/v1', api_model: 'm', target_lang: '한국어', ...cfg }, text);
  return calls[0];
}
{
  const base = await sent({}, 'hello');
  eq(base.messages[1], { role: 'user', content: 'hello' }, 'the default: the user message is the line, as always');
  const same = await sent({ user_prompt: '{{ori_msg}}', prev_lines: ['[Say] x: y'] }, 'hello');
  eq(same.messages, base.messages, 'the default template with lines given: the same request');
  const ctx = await sent({ user_prompt: T, prev_lines: ['[Say] a: one', '[Say] b: two'] }, 'hello');
  eq(ctx.messages[1].content, 'Earlier:\n[Say] a: one\n[Say] b: two\n\nTranslate:\nhello', 'the template: the lines and the line');
  eq(ctx.messages[0], base.messages[0], 'the system prompt does not change (so its cache stays)');
  // the entries of the glossary ("list" / "mixed") are in front of everything, then "Message:", then what the template makes of the line
  const GL = 'Glossary for this message:\nLFM = 구인\nDPS = 딜러\n\nMessage:\n';
  const dflt = await sent({ glossary_mode: 'list' }, 'LFM DPS now');
  eq(dflt.messages[1].content, GL + 'LFM DPS now', 'list mode, the default template: what it always was (entries, "Message:", the line)');
  const gl = await sent({ user_prompt: T, glossary_mode: 'list', prev_lines: ['[Say] a: one'] }, 'LFM DPS now');
  eq(gl.messages[1].content, GL + 'Earlier:\n[Say] a: one\n\nTranslate:\nLFM DPS now', 'list mode with a template: the entries first, then "Message:", then the template (the line alone after "Translate:")');
  const none = await sent({ user_prompt: T, glossary_mode: 'list', prev_lines: ['[Say] a: one'] }, 'nothing here');
  eq(none.messages[1].content, 'Earlier:\n[Say] a: one\n\nTranslate:\nnothing here', 'list mode, no entry for the line: no heading at all');
  const mx = await sent({ user_prompt: T, glossary_mode: 'mixed', prev_lines: ['[Say] a: LFM'] }, 'LFM DPS now');
  eq(mx.messages[1].content, 'Earlier:\n[Say] a: LFM\n\nTranslate:\nLFM(구인) DPS(딜러) now', 'mixed mode: the parentheses are in the line only (the earlier lines are as they were said)');
  const mxd = await sent({ glossary_mode: 'mixed' }, 'LFM DPS now');
  eq(mxd.messages[1].content, 'LFM(구인) DPS(딜러) now', 'mixed mode, the default template: what it always was');
  const calls = [];
  const t = new Translator({ http: { json: async (u, body) => { calls.push(body); return { choices: [{ message: { content: 'T' } }] }; } }, glossary: new Glossary(mkFiles(), { now: () => 0 }), usage: new Usage(mkFiles()), now: () => 0, sleep: async () => {} });
  await t.translateOutgoing({ translator: 'openai', api_url: 'http://x/v1', api_model: 'm', send_lang: 'English', user_prompt: T, prev_lines: ['[Say] x: y'] }, 'my words');
  eq(calls[0].messages[1], { role: 'user', content: 'my words' }, 'what the player sends goes as it is (the template is for the received lines)');
}

// ---- the service: the lines it asks for, and the key of the cache
function rig(cfg) {
  const calls = [], results = [];
  const translator = { translate: async (c, text) => { calls.push({ text, lines: c.prev_lines }); return 'T:' + text; } };
  const svc = new TranslationService({ translator, glossary: new Glossary(mkFiles(), { now: () => 0 }), getCfg: () => ({ translator: 'openai', target_lang: '한국어', max_pending: 20, ...cfg }),
    onResult: (tok, r, e) => results.push([tok, r, e]), schedule: (fn) => ({ fn }), cancel: () => {}, random: () => 0 });
  return { svc, calls, results };
}
const tick = () => new Promise(r => setTimeout(r, 0));
{
  const asked = [];
  const ctxOf = lines => ({ recent: (n, o) => { asked.push([n, o]); return lines; } });
  const r = rig({ user_prompt: T, context_same_channel: false, context_minutes: 3 });
  r.svc.submit(1, 'same line', null, ctxOf([{ channel: 'S', sender: 'a', text: 'one' }]));
  await tick(); await tick();
  eq([asked[0], r.calls[0].lines], [[2, { same: false, minutes: 3 }], ['[Say] a: one']], 'the service asks for the lines the template wants (N, the options) and hands them to the translator');
  r.svc.submit(2, 'same line', null, ctxOf([{ channel: 'S', sender: 'a', text: 'one' }]));
  r.svc.submit(3, 'same line', null, ctxOf([{ channel: 'S', sender: 'a', text: 'two' }]));
  await tick(); await tick();
  eq(r.calls.length, 2, 'the same line in the same talk comes from the memory; in another talk it is translated again');
  const d = rig({});
  let asks = 0;
  d.svc.submit(1, 'x', null, { recent: () => { asks++; return []; } });
  await tick(); await tick();
  d.svc.submit(2, 'x', null, { recent: () => { asks++; return []; } });
  eq([asks, d.calls.length, d.calls[0].lines], [0, 1, []], 'the default template: no lines are asked for, and the key is the one it always was');
  const g = rig({ translator: 'google', user_prompt: T });
  g.svc.submit(1, 'x', null, { recent: () => { asks++; return [{ channel: 'S', sender: 'a', text: 'q' }]; } });
  g.svc.submit(2, 'x', null, { recent: () => [{ channel: 'S', sender: 'a', text: 'other' }] });
  await tick(); await tick();
  eq(g.calls.length, 1, 'google has no user message: the lines are not part of its key');
}

// ---- the settings of a method
eq(cleanByMethod({ openai: { user_prompt: T }, custom: { user_prompt: '   ' }, google: { user_prompt: 5 } }), { openai: { user_prompt: T } }, 'by_method keeps a user_prompt that is text and not empty');
eq(withMethod({ translator: 'openai', user_prompt: '{{ori_msg}}', by_method: { openai: { user_prompt: T } } }).user_prompt, T, 'a method with its own settings uses its own user message');
eq(withMethod({ translator: 'google', user_prompt: '{{ori_msg}}', by_method: { openai: { user_prompt: T } } }).user_prompt, '{{ori_msg}}', 'another method follows the shared one');

// ---- the pipeline: a line has the lines BEFORE it as its context (in the order they came), never itself; notices of the program, protected messages and lines of a channel that is not collected are not in it
{
  const seen = [];
  const svc = { submit(token, text, route, ctx) { seen.push([text, ctx ? ctx.recent(5, { same: true, minutes: 5 }).map(l => l.text) : null]); return true; } };
  const cfg = { ...DEFAULTS, translator: 'openai' };
  const p = new Pipeline({ getCfg: () => cfg, translations: svc, getWindows: () => [], clock: () => '12:00:00' });
  const say = (id, channel, sender, text) => p.onLine({ channel, id, sender, text, cls: '', base: -1 });
  say(1, 'S', 'Ann', 'hello there my friend');
  say(2, 'G', 'Bob', 'guild talk is another channel');
  say(3, 'S', 'Cat', 'anyone want to run a dungeon');
  say(4, '!SY', '', 'a notice of the program');
  say(5, 'S', 'Dan', 'sure why not');
  eq(seen.map(x => x[0]), ['hello there my friend', 'guild talk is another channel', 'anyone want to run a dungeon', 'sure why not'], 'the lines were given to the translation');
  eq(seen.map(x => x[1]), [[], [], ['hello there my friend'], ['hello there my friend', 'anyone want to run a dungeon']], 'each line has the lines before it of its own channel (not itself, not a notice)');
}
