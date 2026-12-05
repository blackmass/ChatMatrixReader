// "Structured output" of the AI server (response_format json_schema) and the own server that opens a text with JSON in it (dig with json).
import { check, eq } from './helpers.mjs';
import { memoryFiles } from './memoryfiles.mjs';
import { log } from '../app/core/log.js';
import { Glossary } from '../app/core/glossary.js';
import { Usage } from '../app/core/usage.js';
import { Translator, STRUCTURED_FORMAT, dig } from '../app/core/translate.js';
import { TranslateError } from '../app/core/translate_rules.js';
import { normalize } from '../app/core/config.js';

log.quiet = true;
const mkFiles = () => memoryFiles({ 'Glossary.txt': 'LFM = 구인\n' });
// a server: `answers` = what it answers one after the other (a string = the content of the message, [content, finish] or an Error)
function rig(answers) {
  const bodies = [];
  const http = { json: async (url, body) => { bodies.push(body); const a = answers.length > 1 ? answers.shift() : answers[0]; if (a instanceof Error) throw a; const [content, finish = 'stop'] = Array.isArray(a) ? a : [a]; return { choices: [{ message: { content }, finish_reason: finish }] }; } };
  const t = new Translator({ http, glossary: new Glossary(mkFiles(), { now: () => 0 }), usage: new Usage(mkFiles()), now: () => 0, sleep: async () => {} });
  return { t, bodies };
}
const base = { translator: 'openai', api_url: 'http://x/v1', api_model: 'm', target_lang: '한국어', max_tokens: 300 };
const fails = async (p) => { try { await p; return ''; } catch (e) { return e instanceof TranslateError ? e.message : 'OTHER ' + e; } };

// ---- off (the default): as always
{
  const { t, bodies } = rig(['plain answer']);
  eq(await t.translate(base, 'hello'), 'plain answer', 'off: the text as it comes');
  check(!('response_format' in bodies[0]), 'off: no response_format in the request');
  eq(normalize({}).ai_structured, false, 'the option is off by default');
  eq(normalize({}).custom_parse_json, false, 'the own server option is off by default');
}
// ---- on
{
  const { t, bodies } = rig(['{"translation": " 안녕하세요 "}']);
  eq(await t.translate({ ...base, ai_structured: true }, 'hello'), '안녕하세요', 'on: the translation is taken out of the JSON');
  eq(bodies[0].response_format, STRUCTURED_FORMAT, 'on: the request asks for the shape');
  eq([STRUCTURED_FORMAT.type, STRUCTURED_FORMAT.json_schema.strict, STRUCTURED_FORMAT.json_schema.schema.required], ['json_schema', true, ['translation']], 'the shape: one text called translation');
  eq(await rig(['<think>hm</think>```json\n{"translation": "가"}\n```']).t.translate({ ...base, ai_structured: true }, 'x'), '가', 'on: thinking and a code fence around the JSON are taken off');
}
// ---- on, and what goes wrong: the message says what to do
{
  let m = await fails(rig(['Sure! Here you go: 안녕']).t.translate({ ...base, ai_structured: true }, 'x'));
  check(m.includes('구조화된 출력') && m.includes('끄세요') && m.includes('Sure!'), 'not JSON: the message says it, what to do, and shows what came: ' + m);
  m = await fails(rig(['{"text": "안녕"}']).t.translate({ ...base, ai_structured: true }, 'x'));
  check(m.includes('translation') && m.includes('끄세요'), 'JSON without the translation: the message says it: ' + m);
  m = await fails(rig(['{"translation": 5}']).t.translate({ ...base, ai_structured: true }, 'x'));
  check(m.includes('translation'), 'a translation that is no text: the message');
  // cut off: one more try with the bigger budget, then the message of the cut
  const a = rig([['{"translation": "안', 'length'], '{"translation": "안녕"}']);
  eq(await a.t.translate({ ...base, ai_structured: true }, 'x'), '안녕', 'cut off: the one retry with a bigger budget gets the answer');
  check(a.bodies.length === 2 && a.bodies[1].max_tokens > a.bodies[0].max_tokens, 'cut off: the second request has a bigger budget');
  m = await fails(rig([['{"translation": "안', 'length']]).t.translate({ ...base, ai_structured: true }, 'x'));
  check(m.includes('잘렸') && m.includes('구조화된 출력'), 'cut off twice: the message of the cut: ' + m);
  // the server refuses the request: the message tells to switch the option off; without the option the message is as it was
  const err = new TranslateError('HTTP 400 response_format is not supported');
  m = await fails(rig([err]).t.translate({ ...base, ai_structured: true }, 'x'));
  check(m.startsWith('HTTP 400') && m.includes('구조화된 출력 때문일 수 있습니다'), 'refused: the hint to switch it off: ' + m);
  m = await fails(rig([err]).t.translate(base, 'x'));
  eq(m, 'HTTP 400 response_format is not supported', 'refused with the option off: the message as it was');
  const other = await fails(rig([new TranslateError('HTTP 500 oops')]).t.translate({ ...base, ai_structured: true }, 'x'));
  check(!other.includes('구조화된 출력'), 'another error: no hint');
  // the refusal of the field must not make the program forget the reasoning switch for good (it had been marked as refused by the first 400)
  const r = rig([err]);
  await fails(r.t.translate({ ...base, ai_structured: true }, 'x'));
  check(r.t.extrasRejected.size === 0, 'a 400 that stays when the extra fields are left out is not their fault: they are not marked as refused');
}
// ---- the own server: a text with JSON in it
{
  const data = { choices: [{ message: { content: '{"translation": "안녕", "list": [{"t": "둘"}]}' } }] };
  eq(dig(data, 'choices.0.message.content.translation', { json: true }), '안녕', 'dig: the path goes on inside a text with JSON');
  eq(dig(data, 'choices.0.message.content.list.0.t', { json: true }), '둘', 'dig: and through lists inside it');
  eq(dig(data, 'choices.0.message.content', { json: true }), data.choices[0].message.content, 'dig: a path that ends at the text gives the text');
  let m = ''; try { dig(data, 'choices.0.message.content.translation'); } catch (e) { m = e.message; }
  check(m.includes('찾지 못했습니다'), 'dig: without the option the path cannot go inside a text (as it was)');
  eq(dig({ a: '```json\n{"b": "c"}\n```' }, 'a.b', { json: true }), 'c', 'dig: a code fence around the JSON');
  m = ''; try { dig({ a: 'plain' }, 'a.b', { json: true }); } catch (e) { m = e.message; }
  check(m.includes('찾지 못했습니다'), 'dig: a text that is no JSON: not found');
  const { t } = (() => { const http = { json: async () => data, form: async () => data }; return { t: new Translator({ http, glossary: new Glossary(mkFiles(), { now: () => 0 }), usage: new Usage(mkFiles()), now: () => 0, sleep: async () => {} }) }; })();
  const custom = { translator: 'custom', custom_url: 'http://x/y', custom_headers: '{}', custom_body_type: 'json', custom_body: '{"q": "{text}"}', target_lang: '한국어' };
  eq(await t.translate({ ...custom, custom_path: 'choices.0.message.content.translation', custom_parse_json: true }, 'hello'), '안녕', 'the own server with the option: the translation inside the text');
  m = await fails(t.translate({ ...custom, custom_path: 'choices.0.message.content.translation' }, 'hello'));
  check(m.includes('찾지 못했습니다'), 'the own server without the option: the message as it was');
}
