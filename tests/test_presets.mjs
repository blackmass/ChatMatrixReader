// the presets of a server connection (core/presets.js) and how the settings keep them
import { check, eq } from './helpers.mjs';
import * as P from '../app/core/presets.js';
import { DEFAULTS, normalize } from '../app/core/config.js';

eq(DEFAULTS.ai_presets, [], 'no AI presets by default'); eq(DEFAULTS.custom_presets, [], 'no own presets by default'); eq(DEFAULTS.ai_preset, '', 'none selected');
eq(normalize({}).ai_presets, [], 'normalize: none'); eq(normalize({ ai_presets: 'x', custom_presets: 5 }).custom_presets, [], 'normalize: not a list');
eq(normalize({ ai_presets: [{ name: 'Mine' }], ai_preset: 'mine' }).ai_preset, 'Mine', 'the selected one is spelled as the list has it');
eq(normalize({ ai_presets: [{ name: 'Mine' }], ai_preset: 'gone' }).ai_preset, '', 'a name that is not in the list: none');

// what the settings file may hold
const messy = [{ name: '  Local  LM ', values: { api_url: 'http://a', api_model: 5, api_key: 'k', temperature: '0.3', max_tokens: '', ai_structured: 'yes', other: 'x' } }, { name: 'local lm', values: {} }, { name: '' }, null, { name: 'B' }];
const n = P.normalizePresets(messy, P.AI_KEYS);
eq(n.map(p => p.name), ['Local LM', 'B'], 'names are trimmed, the same name (any case) once, empty ones go');
eq(n[0].values, { api_url: 'http://a', api_key: 'k', temperature: 0.3, ai_structured: false }, 'only the keys of the card, each of its own kind; what is not there (or not a number) stays out');
eq(n[1].values, {}, 'a preset with no values has none');
eq(P.normalizePresets(new Array(80).fill(0).map((_, i) => ({ name: 'p' + i })), P.AI_KEYS).length, P.MAX_PRESETS, 'at most MAX_PRESETS');
eq(P.cleanName('a'.repeat(100)).length, P.MAX_NAME, 'a name is cut');

// the values of the boxes now, and what differs from a preset
const cfg = { api_url: 'http://a', api_model: 'm', api_key: 'k', temperature: 0.7, max_tokens: 400, disable_reasoning: true, ai_structured: false, prompt: 'x' };
const values = P.pick(cfg, P.AI_KEYS);
eq(Object.keys(values), P.AI_KEYS, 'every box of the card is in a preset');
let list = P.create([], 'Mine', values, P.AI_KEYS).list;
const mine = P.find(list, ' MINE ');
check(mine && mine.name === 'Mine', 'find: any case');
eq(P.changes(mine, cfg, P.AI_KEYS), [], 'nothing differs');
eq(P.changes(mine, { ...cfg, temperature: 0.2, api_model: 'other', prompt: 'y' }, P.AI_KEYS), ['api_model', 'temperature'], 'what differs, in the order of the card; what is not in the card does not count');
eq(P.changes(null, cfg, P.AI_KEYS), [], 'no preset: nothing');
eq(P.changes({ name: 'Old', values: { api_url: 'http://a' } }, { ...cfg, temperature: 1.5 }, P.AI_KEYS), [], 'a preset of an older version: only what it has is compared');
eq(P.selected(list, 'mine'), 'Mine', 'selected'); eq(P.selected(list, ''), '', 'selected: none');

// update (save, rename) / create / remove
const up = P.update(P.create(list, 'Two', values, P.AI_KEYS).list, 'Mine', 'Mine 2', { ...values, api_model: 'z' }, P.AI_KEYS);
eq(up.list.map(p => p.name), ['Mine 2', 'Two'], 'the place in the list stays when it is renamed');
eq(up.list[0].values.api_model, 'z', 'the values are the new ones');
eq(up.name, 'Mine 2', 'the new name is given back');
eq(P.create(list, '  New  one ', values, P.AI_KEYS).name, 'New one', 'a new one is spelled clean');
eq(P.remove(list, 'MINE'), [], 'remove (any case)');

// names
eq(P.nameProblem('', list), '이름을 적어 주세요', 'empty name');
check(P.nameProblem('DeepL', list, ['DeepL', '직접 입력']) !== '', 'the name of a preset of the program');
check(P.nameProblem('deepl', list, ['DeepL']) !== '', 'any case');
eq(P.nameProblem('mine', list), '이미 있는 이름입니다', 'a new one never takes the name of another (no silent overwrite)');
eq(P.nameProblem('MINE', list, [], 'Mine'), '', 'the preset that is renamed may keep its name (in any case)');
check(P.nameProblem('Two', P.create(list, 'Two', values, P.AI_KEYS).list, [], 'Mine') !== '', 'a rename may not take the name of another preset');
eq(P.nameProblem('Fresh', list, ['DeepL']), '', 'a free name');
const full = new Array(P.MAX_PRESETS).fill(0).map((_, i) => ({ name: 'p' + i, values: {} }));
check(P.nameProblem('new', full) !== '' && P.nameProblem('p3x', full, [], 'p3') === '', 'full: a new one is refused, a rename is not');

// the server of the user's own
const cv = P.pick({ custom_url: 'u', custom_key: 'k', custom_headers: '{}', custom_body_type: 'json', custom_body: 'b', custom_path: 'p', custom_parse_json: true, api_url: 'no' }, P.CUSTOM_KEYS);
eq(Object.keys(cv), P.CUSTOM_KEYS, 'every box of the card of the own server'); eq(cv.custom_parse_json, true, 'a flag');
console.log('  presets done');
