// Presets of a server connection (the AI server and the server of the user's own): a name and the values of the boxes of the server's card, kept in the settings (`ai_presets`, `custom_presets`).
// For the AI server that is the address, model, key AND what depends on the model (creativity, answer length, reasoning, structured output); for the server of the user's own the whole request.
// What is not in the card stays where it is (the prompt, the glossary: the method's own; the waiting time and the number of requests at once: shared). One preset can be selected (`ai_preset`,
// `custom_preset`): the boxes below it are changed by the user, a preset is changed only when the user saves it. Pure: no program, tested in node.
export const AI_KEYS = ['api_url', 'api_model', 'api_key', 'temperature', 'max_tokens', 'disable_reasoning', 'ai_structured'];
export const CUSTOM_KEYS = ['custom_url', 'custom_key', 'custom_headers', 'custom_body_type', 'custom_body', 'custom_path', 'custom_parse_json'];
export const MAX_PRESETS = 50, MAX_NAME = 40;

const BOOL_KEYS = new Set(['disable_reasoning', 'ai_structured', 'custom_parse_json']);
const NUM_KEYS = new Set(['temperature', 'max_tokens']);
// what a box is called (the list of what differs from the preset)
export const LABELS = {
  api_url: '서버 주소', api_model: '모델 이름', api_key: 'API 키', temperature: '창의성', max_tokens: '답변 최대 길이', disable_reasoning: '추론 끄기', ai_structured: '구조화된 출력',
  custom_url: '주소', custom_key: '키', custom_headers: '헤더', custom_body_type: '본문 형식', custom_body: '본문', custom_path: '번역문 위치', custom_parse_json: '글자 속의 JSON 풀기',
};

// the values of a preset: only the keys that are really there (a preset of an older version has fewer: what it does not have is not touched), each of its own kind
const clean = (keys, values) => {
  const out = {}, src = values && typeof values === 'object' ? values : {};
  for (const k of keys) {
    if (!Object.hasOwn(src, k)) continue;
    const v = src[k];
    if (BOOL_KEYS.has(k)) out[k] = v === true;
    else if (NUM_KEYS.has(k)) { if (Number.isFinite(Number(v)) && v !== '' && v !== null) out[k] = Number(v); }
    else if (typeof v === 'string') out[k] = v.slice(0, 20000);
  }
  return out;
};
export const cleanName = n => String(n ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
const same = (a, b) => cleanName(a).toLowerCase() === cleanName(b).toLowerCase();

// anything (the settings file may hold anything) -> [{ name, values }] without the same name twice (letters of any case count as the same), at most MAX_PRESETS
export function normalizePresets(list, keys) {
  const out = [];
  for (const p of Array.isArray(list) ? list : []) {
    const name = cleanName(p && p.name);
    if (!name || out.some(x => same(x.name, name))) continue;
    out.push({ name, values: clean(keys, p.values) });
    if (out.length >= MAX_PRESETS) break;
  }
  return out;
}
// the name of the selected preset as the list spells it ('' = none: the name is not in the list)
export const selected = (list, name) => { const p = find(list, name); return p ? p.name : ''; };

export const pick = (cfg, keys) => clean(keys, Object.fromEntries(keys.filter(k => cfg[k] !== undefined).map(k => [k, cfg[k]])));          // the boxes as the settings have them now
export const find = (list, name) => (name ? (list || []).find(p => same(p.name, name)) || null : null);
// the keys whose box differs from what the preset has saved (only the ones the preset has)
export const changes = (preset, cfg, keys) => {
  if (!preset) return [];
  const now = pick(cfg, keys);
  return keys.filter(k => Object.hasOwn(preset.values, k) && now[k] !== undefined && now[k] !== preset.values[k]);
};
// a new preset at the end: -> { list, name } (name = how it is spelled)
export function create(list, name, values, keys) {
  const n = cleanName(name), cur = list || [];
  return { list: [...cur, { name: n, values: clean(keys, values) }].slice(0, MAX_PRESETS), name: n };
}
// the preset `oldName` gets the values (and the new name): -> { list, name }
export function update(list, oldName, name, values, keys) {
  const n = cleanName(name);
  return { list: (list || []).map(p => (same(p.name, oldName) ? { name: n, values: clean(keys, values) } : p)), name: n };
}
export const remove = (list, name) => (list || []).filter(p => !same(p.name, name));
// '' = the name can be used; else what is wrong. `except`: the preset that is being renamed (its own name is free); `reserved`: names that are not free (the presets of the program)
export function nameProblem(name, list, reserved = [], except = '') {
  const n = cleanName(name);
  if (!n) return '이름을 적어 주세요';
  if (reserved.some(r => same(r, n))) return '프로그램에 있는 서비스 이름입니다. 다른 이름을 쓰세요';
  if ((list || []).some(p => same(p.name, n) && !(except && same(p.name, except)))) return '이미 있는 이름입니다';
  if (!except && (list || []).length >= MAX_PRESETS) return '프리셋이 너무 많습니다. 안 쓰는 것을 지우세요';
  return '';
}
