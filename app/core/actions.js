// The actions that the addon asks for with the line "@AC" (the user typed /cm request <target> <action> [value], or a macro did: addon/ChatMatrix/PROTOCOL.md "Actions"): sender = the target, text = "<n> <action> [value]".
// The line says WHAT is wanted; what may be done is decided here, from lists: the program's own actions (target "cmr": windows by their name, the voice recognition) and the actions that a plugin declared (alias +
// actions in plugin.json) and the user allowed (permission "actions"). Anything else is ignored. The value is only text. No page, no program: tested in node.
export const TARGET = /^[a-z0-9][a-z0-9_-]{0,31}$/, ACTION = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const RECENT_MS = 10_000, RATE_MAX = 10, RATE_MS = 10_000;

// a line of the pipeline -> { target, n, action, value } or null
export function parseAction(line) {
  if (!line || line.channel !== '@AC' || typeof line.sender !== 'string' || typeof line.text !== 'string') return null;
  const target = line.sender.trim().toLowerCase();
  const m = /^(\d{1,9}) ([^ ]+)(?: (.*))?$/s.exec(line.text);
  if (!m || !TARGET.test(target)) return null;
  const action = m[2].toLowerCase();
  if (!ACTION.test(action)) return null;
  const value = (m[3] || '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200);
  return { target, n: Number(m[1]), action, value };
}

// A line that comes twice (the addon sends every action twice) is done once; at most RATE_MAX actions in RATE_MS (a macro that is held down must not do a thing ten times a second).
export class ActionRouter {
  constructor({ now = () => Date.now() } = {}) { this.now = now; this.seen = new Map(); this.times = []; }
  accept(a) {
    const t = this.now();
    for (const [k, at] of this.seen) if (t - at > RECENT_MS) this.seen.delete(k);
    const key = `${a.target}|${a.n}`;
    if (this.seen.has(key)) return false;
    this.seen.set(key, t);
    this.times = this.times.filter(x => t - x < RATE_MS);
    if (this.times.length >= RATE_MAX) return false;
    this.times.push(t);
    return true;
  }
}

// ---- the actions of a plugin
// plugins = [{ id, name, alias, actions: [ids], enabled, running, allowed }] -> { id, name } | { error: 'no_plugin' | 'ambiguous' | 'off' | 'not_allowed' | 'no_action', name? }
export function routePlugin(plugins, target, action) {
  const list = plugins.filter(p => p.alias === target);
  if (!list.length) return { error: 'no_plugin' };
  if (list.length > 1) return { error: 'ambiguous' };
  const p = list[0];
  if (!p.enabled || !p.running) return { error: 'off', name: p.name };
  if (!p.allowed) return { error: 'not_allowed', name: p.name };
  if (!p.actions.includes(action)) return { error: 'no_action', name: p.name };
  return { id: p.id, name: p.name };
}

// ---- the actions of the program (target "cmr")
const OPEN = new Set(['open', 'show', 'on']), CLOSE = new Set(['close', 'hide', 'off']);
export const verbOf = word => (OPEN.has(word) ? 'open' : CLOSE.has(word) ? 'close' : word === 'toggle' ? 'toggle' : null);
const norm = s => String(s ?? '').normalize('NFC').trim().toLowerCase();

// "<name of a window> <verb>" (the name may have spaces: the verb is the last word) -> { name, verb } | null
export function splitWindowValue(value) {
  const m = /^(.*\S)\s+(\S+)$/.exec(String(value || '').trim());
  if (!m) return null;
  const verb = verbOf(m[2].toLowerCase());
  return verb ? { name: m[1], verb } : null;
}

// ctx = { windows: [{ id, names: [text], docked, owned }] (the windows the user made: not the main one, not the ones of a plugin), mainNames: [text], isOpen(id), open(id), close(id), voice: { start(), stop(), toggle() } | null }
// -> { ok: true, text } | { error: code, name? }
export function coreAction(a, ctx) {
  if (a.action === 'window') {
    const w = splitWindowValue(a.value);
    if (!w) return { error: 'usage_window' };
    const want = norm(w.name);
    if ((ctx.mainNames || []).some(n => norm(n) === want)) return { error: 'main', name: w.name };
    const hit = ctx.windows.find(c => !c.owned && c.names.some(n => norm(n) === want));
    if (!hit) return { error: 'no_window', name: w.name };
    if (hit.docked) return { error: 'docked', name: w.name };
    const verb = w.verb === 'toggle' ? (ctx.isOpen(hit.id) ? 'close' : 'open') : w.verb;
    if (verb === 'open') ctx.open(hit.id); else ctx.close(hit.id);
    return { ok: true, text: `window ${hit.id} ${verb}` };
  }
  if (a.action === 'voice') {
    const verb = verbOf(a.value.toLowerCase()) || (['start'].includes(a.value.toLowerCase()) ? 'open' : a.value.toLowerCase() === 'stop' ? 'close' : null);
    if (!verb) return { error: 'usage_voice' };
    if (!ctx.voice) return { error: 'no_voice' };
    if (verb === 'open') ctx.voice.start(); else if (verb === 'close') ctx.voice.stop(); else ctx.voice.toggle();
    return { ok: true, text: `voice ${verb}` };
  }
  return { error: 'no_core_action', name: a.action };
}
