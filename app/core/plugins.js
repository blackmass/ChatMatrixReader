// Plugins (no window code): reading the manifest (plugin.json) of a plugin folder, the permissions it asks for, and what the user has allowed.
// A folder of `plugins/` holds the plugin (its name is its own; the id of the plugin is in its manifest, not in the name of the folder); its manifest says who it is and what it needs. Nothing is allowed that the manifest does not ask for,
// and nothing that the user has not approved (the approvals are kept in the settings, never in the plugin folder).
//
//   const r = parseManifest(text, folderName)      -> { ok, errors: [], warnings: [], manifest }   (manifest = the clean version of it)
//   missing(manifest, granted)                     -> what is asked for and not yet allowed (to show for approval)
//   effective(manifest, granted)                   -> what the plugin may really do now (the asked for AND allowed)

export const API_VERSION = 1;                         // the version of the plugin interface this program speaks
export const MAX_OPTIONS = 50;
export const MAX_WINDOWS = 3;
// capture: pictures of the game window (a part of it, by the plugin's ask); chat.read: the chat lines the program reads and the notices that some lines could not be read (to follow the chat, not to put lines in it: that is chat.inject)
// external: the pages of the plugin may run SCRIPTS of these exact hosts and load their pictures and make requests to them (the pages' policy is widened for them, see src-tauri pluginlib.rs csp: never styles). It is code of
// another site running inside the plugin: the user sees the hosts and allows each of them; if the site changes its code, the changed code runs.
export const PERMISSIONS = ['net', 'netAny', 'chat.inject', 'chat.read', 'gamedata', 'actions', 'tooltip', 'capture', 'storage', 'files', 'widgets', 'windows', 'openUrl', 'web', 'external'];
export const ALIAS = /^[a-z0-9][a-z0-9-]{0,31}$/, ACTION_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/, MAX_ACTIONS = 10;
export const RESERVED_ALIASES = ['cmr', 'items', 'stop', 'run', 'status', 'request'];       // (words of the addon and the program: /cm request items ..., /cm request cmr window ...)
export const MAX_RATE = 10;                                 // requests a second to one host a plugin may ask for in "rates" (without it: one a second)
export const MAX_EXTERNAL = 8;                              // the hosts a plugin may run code from (the same number in pluginlib.rs)
export const MAX_USER_HOSTS = 30;                    // the hosts the user may allow for one plugin (netAny)
export const MAX_REQUESTS = 10;                      // requests of hosts that wait for the user's answer      // (a timer is not a permission: a plugin has its own setInterval; what costs is limited where it is called)
export const OPTION_TYPES = ['text', 'number', 'check', 'select'];
export const MIN_ID_LENGTH = 20;                      // an id this long is not easy to clash with (a shorter one is an error: the user keeps the ids apart, the program only asks for a long one)
export const validDir = dir => typeof dir === 'string' && dir.length > 0 && dir.length <= 200 && !dir.startsWith('.') && !/[\x00-\x1f/\\:]/.test(dir) && !dir.includes('..') && !/[. ]$/.test(dir);          // (the name of a folder of plugins/: the same rule as the exe's pluginlib::valid_dir)

const ID = /^[a-z0-9_-]{1,100}$/;
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const VERSION = /^\d{1,4}(\.\d{1,4}){0,3}(-[0-9A-Za-z.]{1,20})?$/;
// an exact host name: labels of letters, digits and '-', at least one dot. No wildcard, no port, no path, no user name; not an address of a network (IPv4 / IPv6) and not a local name
const HOST = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/;
const LOCAL_END = ['.local', '.localhost', '.internal', '.lan', '.home', '.corp', '.intranet'];

export const validId = id => typeof id === 'string' && ID.test(id);

export function validHost(h) {
  if (typeof h !== 'string') return false;
  const x = h.trim().toLowerCase();
  if (x !== h || !HOST.test(x)) return false;                         // (the TLD begins with a letter: a number like 10.0.0.1 is not a host name)
  return !LOCAL_END.some(e => x.endsWith(e)) && x !== 'localhost';
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function cleanOptions(list, errors) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) { errors.push('options: must be a list'); return []; }
  if (list.length > MAX_OPTIONS) errors.push(`options: at most ${MAX_OPTIONS}`);
  const out = [], seen = new Set();
  for (const [i, o] of list.slice(0, MAX_OPTIONS).entries()) {
    const at = `options[${i}]`;
    if (!isObj(o) || !KEY.test(o.key || '') || seen.has(o.key)) { errors.push(`${at}: a key of letters, digits and '_' (no repeat) is needed`); continue; }
    if (!OPTION_TYPES.includes(o.type)) { errors.push(`${at}: type must be one of ${OPTION_TYPES.join(', ')}`); continue; }
    seen.add(o.key);
    const c = { key: o.key, type: o.type, label: str(o.label, 80) || o.key };
    if (o.note !== undefined) c.note = str(o.note, 400);
    if (o.type === 'check') c.default = !!o.default;
    else if (o.type === 'number') {
      const n = Number(o.default); c.default = Number.isFinite(n) ? n : 0;
      if (Number.isFinite(Number(o.min))) c.min = Number(o.min);
      if (Number.isFinite(Number(o.max))) c.max = Number(o.max);
    } else if (o.type === 'select') {
      const choices = Array.isArray(o.choices) ? o.choices.filter(x => isObj(x) && typeof x.value === 'string').slice(0, 50).map(x => ({ value: x.value.slice(0, 80), label: str(x.label, 80) || x.value.slice(0, 80) })) : [];
      if (!choices.length) { errors.push(`${at}: a select needs choices [{ value, label }]`); continue; }
      c.choices = choices;
      c.default = choices.some(x => x.value === o.default) ? o.default : choices[0].value;
    } else c.default = str(o.default, 500);
    out.push(c);
  }
  return out;
}

// the windows a plugin may have: [{ id, title, page, width, height }] (the user sees them in the list of windows; the plugin opens and closes them)
const WIN_ID = /^[a-z0-9_-]{1,24}$/;
const PAGE = /^[A-Za-z0-9_\-./]{1,200}\.html$/;
const validPage = f => typeof f === 'string' && PAGE.test(f) && !f.includes('..') && !f.startsWith('/') && !f.includes('//');
function cleanWindows(list, errors) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) { errors.push('windows: must be a list'); return []; }
  if (list.length > MAX_WINDOWS) errors.push(`windows: at most ${MAX_WINDOWS}`);
  const out = [], seen = new Set();
  for (const [i, w] of list.slice(0, MAX_WINDOWS).entries()) {
    const at = `windows[${i}]`;
    if (!isObj(w) || !WIN_ID.test(w.id || '') || seen.has(w.id)) { errors.push(`${at}: an id of letters, digits, '-' and '_' (no repeat) is needed`); continue; }
    if (!validPage(w.page)) { errors.push(`${at}: page must be a .html file inside the folder`); continue; }
    seen.add(w.id);
    const size = (v, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(2000, Math.max(120, n)) : d; };
    out.push({ id: w.id, title: str(w.title, 40) || w.id, page: w.page, width: size(w.width, 420), height: size(w.height, 300) });
  }
  return out;
}
export const windowsOf = manifest => manifest.windows || [];

export function parseManifest(text, folder) {
  const errors = [], warnings = [];
  let m;
  try { m = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { return { ok: false, errors: ['plugin.json is not valid JSON: ' + (e && e.message)], warnings, manifest: null }; }
  if (!isObj(m)) return { ok: false, errors: ['plugin.json must be an object'], warnings, manifest: null };
  if (!validId(m.id)) errors.push("id: lower case letters, digits, '-' and '_' (at most 100)");
  else if (m.id.length < MIN_ID_LENGTH) errors.push(`id is too short (${m.id.length}): at least ${MIN_ID_LENGTH} characters, so that it does not clash with the id of another plugin`);
  const name = str(m.name, 60);
  if (!name) errors.push('name is needed');
  const version = str(m.version, 30);
  if (!VERSION.test(version)) errors.push('version: like 1.0.0');
  if (!Number.isInteger(m.api) || m.api < 1) errors.push('api: the number of the plugin interface (now 1)');
  else if (m.api > API_VERSION) errors.push(`api ${m.api} is newer than this program speaks (${API_VERSION}): update the program`);
  const main = m.main === undefined ? 'background.html' : String(m.main);
  if (!/^[A-Za-z0-9_\-./]+\.html$/.test(main) || main.includes('..') || main.startsWith('/') || main.includes('//')) errors.push('main: a .html file inside the folder');
  let optionsPage = '';
  if (m.optionsPage !== undefined) {
    optionsPage = String(m.optionsPage);
    if (!/^[A-Za-z0-9_\-./]+\.html$/.test(optionsPage) || optionsPage.includes('..') || optionsPage.startsWith('/') || optionsPage.includes('//')) { errors.push('optionsPage: a .html file inside the folder'); optionsPage = ''; }
  }

  // permissions: only the known ones, in the exact shape
  const perms = { net: [], external: [], netAny: false, 'chat.inject': false, 'chat.read': false, gamedata: false, actions: false, tooltip: false, capture: false, storage: false, files: false, widgets: false, windows: false, openUrl: false, web: '' };
  const p = m.permissions === undefined ? {} : m.permissions;
  if (!isObj(p)) errors.push('permissions: must be an object');
  else {
    for (const k of Object.keys(p)) if (!PERMISSIONS.includes(k)) errors.push(`permissions: "${k}" is not a permission of this program`);
    if (p.net !== undefined) {
      if (!Array.isArray(p.net) || p.net.length > 20) errors.push('permissions.net: a list of host names (at most 20)');
      else for (const h of p.net) {
        if (!validHost(h)) errors.push(`permissions.net: "${h}" is not an exact host name (no *, port, path, address or local name)`);
        else if (!perms.net.includes(h)) perms.net.push(h);
      }
    }
    if (p.external !== undefined) {
      if (!Array.isArray(p.external) || p.external.length > MAX_EXTERNAL) errors.push(`permissions.external: a list of host names (at most ${MAX_EXTERNAL}) whose scripts the plugin may run`);
      else for (const h of p.external) {
        if (!validHost(h)) errors.push(`permissions.external: "${h}" is not an exact host name (no *, port, path, address or local name)`);
        else if (!perms.external.includes(h)) perms.external.push(h);
      }
    }
    if (p.web !== undefined) { if (p.web === 'host' || p.web === 'domain') perms.web = p.web; else if (p.web !== false) errors.push('permissions.web: "host" (only the hosts the plugin may use) or "domain" (those hosts and all hosts under their domains)'); }
    if (p.openUrl !== undefined) { if (typeof p.openUrl === 'boolean' || p.openUrl === 'any') perms.openUrl = p.openUrl; else errors.push('permissions.openUrl: true (only the sites the plugin may use), "any" (any https address) or false'); }
    for (const k of ['netAny', 'chat.inject', 'chat.read', 'gamedata', 'actions', 'tooltip', 'capture', 'storage', 'files', 'widgets', 'windows']) if (p[k] !== undefined) { if (typeof p[k] !== 'boolean') errors.push(`permissions.${k}: true or false`); else perms[k] = p[k]; }
  }
  const reasons = {};
  if (m.reasons !== undefined) {
    if (!isObj(m.reasons)) errors.push('reasons: must be an object');
    else for (const [k, v] of Object.entries(m.reasons)) if (PERMISSIONS.includes(k) && typeof v === 'string') reasons[k] = v.trim().slice(0, 300);
  }
  for (const k of asked(perms)) if (!reasons[k]) warnings.push(`reasons.${k}: tell the user why "${k}" is needed (it is shown when they decide)`);
  // rates: { host: requests a second } for the hosts of permissions.net (the bridge spaces the requests to a host by 1000 / rate ms; the default is one a second): for a plugin that asks an API many times
  const rates = {};
  if (m.rates !== undefined) {
    if (!isObj(m.rates)) errors.push('rates: an object { host: requests a second }');
    else for (const [h, n] of Object.entries(m.rates)) {
      if (!perms.net.includes(h)) errors.push(`rates: "${h}" is not a host of permissions.net`);
      else if (typeof n !== 'number' || !Number.isFinite(n) || n < 1 || n > MAX_RATE) errors.push(`rates.${h}: a number from 1 to ${MAX_RATE}`);
      else rates[h] = n;
    }
  }
  // alias + actions: the word the user types (/cm request <alias> <action> [value], also in a game macro) and the actions that the plugin answers to; they only reach the plugin when the user allowed the permission "actions"
  let alias = '';
  if (m.alias !== undefined) {
    if (typeof m.alias === 'string' && ALIAS.test(m.alias) && !RESERVED_ALIASES.includes(m.alias)) alias = m.alias;
    else errors.push(`alias: 1-32 of a-z 0-9 - (not one of ${RESERVED_ALIASES.join(', ')}): the word that is typed after /cm request`);
  }
  const actions = [];
  if (m.actions !== undefined) {
    if (!Array.isArray(m.actions) || m.actions.length > MAX_ACTIONS) errors.push(`actions: a list of at most ${MAX_ACTIONS} actions ({ "id": "open", "label": "…" })`);
    else for (const a of m.actions) {
      const id = typeof a === 'string' ? a : isObj(a) && typeof a.id === 'string' ? a.id : '';
      if (!ACTION_ID.test(id)) errors.push(`actions: "${id}" is not an action name (1-32 of a-z 0-9 - _)`);
      else if (!actions.some(x => x.id === id)) actions.push({ id, label: isObj(a) ? str(a.label, 80) : '' });
    }
  }
  if (actions.length && !alias) errors.push('actions: an "alias" is needed (the word that is typed before the action)');
  if (actions.length && !perms.actions) warnings.push('actions are declared but the permission "actions" is not asked for: they are not used');
  const options = cleanOptions(m.options, errors);
  const windows = cleanWindows(m.windows, errors);
  if (windows.length && !perms.windows) warnings.push('windows are declared but the permission "windows" is not asked for: they are not used');
  for (const k of Object.keys(m)) if (!['id', 'name', 'version', 'api', 'author', 'description', 'main', 'optionsPage', 'permissions', 'reasons', 'options', 'windows', 'rates', 'alias', 'actions'].includes(k)) warnings.push(`"${k}" is not known to this program (ignored)`);
  const manifest = { id: m.id, name, version, api: m.api, author: str(m.author, 80), description: str(m.description, 1000), main, optionsPage, permissions: perms, reasons, options, windows, rates, alias, actions };
  return { ok: errors.length === 0, errors, warnings, manifest: errors.length ? null : manifest };
}

// the permissions a manifest asks for, by name (net counts when it names a host)
export const asked = perms => PERMISSIONS.filter(k => (k === 'net' ? perms.net.length > 0 : k === 'external' ? perms.external.length > 0 : !!perms[k]));

// the scope of the web window the user allowed ('' none, 'host', 'domain'): never wider than the manifest asked for
const webOf = (asked, g) => (asked && (g === 'host' || g === 'domain') ? (asked === 'host' ? 'host' : g) : '');

// granted: what the user allowed, kept in the settings: { net: [host...], 'chat.inject': bool, storage: bool }
const grantedOf = g => ({ net: Array.isArray(g && g.net) ? g.net.filter(validHost).slice(0, MAX_USER_HOSTS + 20) : [], external: Array.isArray(g && g.external) ? g.external.filter(validHost).slice(0, MAX_EXTERNAL) : [], netAny: !!(g && g.netAny), 'chat.inject': !!(g && g['chat.inject']), 'chat.read': !!(g && g['chat.read']), gamedata: !!(g && g.gamedata), actions: !!(g && g.actions), tooltip: !!(g && g.tooltip), capture: !!(g && g.capture), storage: !!(g && g.storage), files: !!(g && g.files), widgets: !!(g && g.widgets), windows: !!(g && g.windows), openUrl: g && g.openUrl === 'any' ? 'any' : !!(g && g.openUrl), web: g && (g.web === 'host' || g.web === 'domain') ? g.web : '' });

// what is asked for and not yet allowed: [{ perm, host? }]
export function missing(manifest, granted) {
  const g = grantedOf(granted), out = [], p = manifest.permissions;
  for (const h of p.net) if (!g.net.includes(h)) out.push({ perm: 'net', host: h });
  for (const h of p.external) if (!g.external.includes(h)) out.push({ perm: 'external', host: h });
  if (p.netAny && !g.netAny) out.push({ perm: 'netAny' });
  if (p['chat.inject'] && !g['chat.inject']) out.push({ perm: 'chat.inject' });
  if (p['chat.read'] && !g['chat.read']) out.push({ perm: 'chat.read' });
  if (p.gamedata && !g.gamedata) out.push({ perm: 'gamedata' });
  if (p.actions && !g.actions) out.push({ perm: 'actions' });
  if (p.tooltip && !g.tooltip) out.push({ perm: 'tooltip' });
  if (p.capture && !g.capture) out.push({ perm: 'capture' });
  if (p.storage && !g.storage) out.push({ perm: 'storage' });
  if (p.files && !g.files) out.push({ perm: 'files' });
  if (p.widgets && !g.widgets) out.push({ perm: 'widgets' });
  if (p.windows && !g.windows) out.push({ perm: 'windows' });
  if (p.openUrl && !g.openUrl) out.push({ perm: 'openUrl' });
  if (p.web && !g.web) out.push({ perm: 'web' });
  return out;
}

// what the plugin may do now: only what the manifest asks for AND the user allowed (a permission that was removed from the manifest is not used any more)
export function effective(manifest, granted) {
  const g = grantedOf(granted), p = manifest.permissions;
  // netAny: besides the hosts of the manifest, the hosts the user allowed one by one (they are in granted.net)
  const netAny = !!(p.netAny && g.netAny);
  return { external: p.external.filter(h => g.external.includes(h)), net: netAny ? g.net.slice(0, MAX_USER_HOSTS + p.net.length) : p.net.filter(h => g.net.includes(h)), netAny, 'chat.inject': p['chat.inject'] && g['chat.inject'], 'chat.read': p['chat.read'] && g['chat.read'], gamedata: p.gamedata && g.gamedata, actions: p.actions && g.actions, tooltip: p.tooltip && g.tooltip, capture: p.capture && g.capture, storage: p.storage && g.storage, files: p.files && g.files, widgets: p.widgets && g.widgets, windows: p.windows && g.windows, openUrl: p.openUrl ? (p.openUrl === 'any' && g.openUrl === 'any' ? 'any' : !!g.openUrl) : false, web: webOf(p.web, g.web) };
}

// is this address one the plugin may fetch? (https only; the host must be one of the allowed ones, exactly)
export function netAllowed(eff, url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && eff.net.includes(u.hostname.toLowerCase());
}

// what a plugin asks for, as one text: when it changes (a new permission, a new host), the user is asked again
export const permsKey = manifest => JSON.stringify([manifest.id, [...manifest.permissions.net].sort(), [...manifest.permissions.external].sort(), !!manifest.permissions['chat.inject'], !!manifest.permissions['chat.read'], !!manifest.permissions.gamedata, !!manifest.permissions.actions, !!manifest.permissions.tooltip, !!manifest.permissions.capture, !!manifest.permissions.files, !!manifest.permissions.netAny, !!manifest.permissions.storage, !!manifest.permissions.widgets, !!manifest.permissions.windows, manifest.permissions.openUrl || false, manifest.permissions.web || '', (manifest.windows || []).map(w => w.id).sort()]);

// a value of an option, made right for its declaration (a wrong one becomes the default)
export function cleanOptionValue(def, v) {
  if (def.type === 'check') return typeof v === 'boolean' ? v : !!def.default;
  if (def.type === 'number') {
    let n = Number(v);
    if (!Number.isFinite(n)) return def.default;
    if (def.min !== undefined) n = Math.max(def.min, n);
    if (def.max !== undefined) n = Math.min(def.max, n);
    return n;
  }
  if (def.type === 'select') return def.choices.some(c => c.value === v) ? v : def.default;
  return typeof v === 'string' ? v.slice(0, 500) : def.default;
}
// The values of all the options: what was set (cleaned for the declared ones) over the defaults. A plugin that draws its own options page (optionsPage) keeps its own settings here
// too (any key of letters, digits and '_' with a value JSON can hold; 100 keys, 100 KB in all): they are not shown by the program, they are only kept and given back.
export const FREE_KEYS = 100;
export const FREE_BYTES = 100_000;
export function optionValues(manifest, saved) {
  const out = Object.fromEntries(manifest.options.map(d => [d.key, saved && d.key in saved ? cleanOptionValue(d, saved[d.key]) : d.default]));
  if (!isObj(saved)) return out;
  const declared = new Set(manifest.options.map(d => d.key));
  let n = 0, bytes = 0;
  for (const [k, v] of Object.entries(saved)) {
    if (declared.has(k) || !KEY.test(k) || n >= FREE_KEYS) continue;
    let t; try { t = JSON.stringify(v); } catch { t = undefined; }
    if (t === undefined || bytes + t.length > FREE_BYTES) continue;
    out[k] = JSON.parse(t); n++; bytes += t.length;
  }
  return out;
}

// The registrable domain of a host (example.co.kr for a.b.example.co.kr): the last two labels, three when the last two are a known second level (co.kr ...).
const SECOND_LEVEL = new Set(['co.kr', 'or.kr', 'ne.kr', 'go.kr', 'ac.kr', 're.kr', 'pe.kr', 'co.jp', 'or.jp', 'ne.jp', 'ac.jp', 'go.jp', 'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'com.tw', 'com.hk', 'com.sg', 'com.br', 'co.nz', 'co.in', 'com.mx']);
export function registrableDomain(host) {
  const parts = String(host).toLowerCase().replace(/\.$/, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(SECOND_LEVEL.has(parts.slice(-2).join('.')) ? -3 : -2).join('.');
}

// The addresses a web window may go to: the hosts the plugin may use; with 'domain' also every host under their domains ("*.example.com" = the domain itself and all below).
export function webPatterns(hosts, scope) {
  const out = [];
  for (const h of hosts || []) {
    const p = scope === 'domain' ? '*.' + registrableDomain(h) : String(h).toLowerCase();
    if (scope && !out.includes(p)) out.push(p);
  }
  return out;
}

// The same test the program does in Rust (weblib::host_allowed): a pattern is a host, or "*.domain".
export function hostMatches(host, patterns) {
  const h = String(host).toLowerCase().replace(/\.$/, '');
  return (patterns || []).some(p => p === '*' || (p.startsWith('*.') ? h === p.slice(2) || h.endsWith(p.slice(1)) : h === p));
}

// Where the user's browser may be sent to, as patterns (see hostMatches; "*" = any host, only here): the sites the plugin may use (and their domains when the web permission says so),
// or any https address when the user allowed that. Nothing without the permission.
export function openPatterns(eff) {
  if (!eff.openUrl) return [];
  if (eff.openUrl === 'any') return ['*'];
  return [...eff.net, ...webPatterns(eff.net, eff.web)];
}

// What the folders of plugins/ hold -> the registry: a Map id -> { id, dir, ok, errors, warnings, manifest }. `read` = [{ dir, text }] (text null: no plugin.json). The id of a plugin is the one in its plugin.json; the name of
// the folder is the user's own. The same id in two folders: neither runs (one could take over what the user allowed for the other), ONE entry under that id says which folders. A folder that cannot be read as a plugin
// is shown under its folder name.
export function buildRegistry(read) {
  const parsed = read.map(({ dir, text }) => ({ dir, ...(!validDir(dir) ? { ok: false, errors: ['the name of this folder cannot be used'], warnings: [], manifest: null }
    : text === null || text === undefined ? { ok: false, errors: ['plugin.json is not there'], warnings: [], manifest: null } : parseManifest(text, dir)) }));
  const byId = new Map();
  for (const r of parsed) if (r.ok) byId.set(r.manifest.id, [...(byId.get(r.manifest.id) || []), r]);
  const out = new Map();
  for (const [id, list] of byId) {
    if (list.length === 1) { out.set(id, { id, ...list[0] }); continue; }
    const dirs = list.map(r => r.dir).sort();
    out.set(id, { id, dir: dirs[0], dirs, ok: false, errors: [`the id "${id}" is in more than one folder (${dirs.join(', ')}): keep one and remove the others`], warnings: [], manifest: null });
  }
  for (const r of parsed) {
    if (r.ok) continue;
    let key = r.dir; while (out.has(key)) key += '#';
    out.set(key, { id: key, ...r });
  }
  return out;
}
