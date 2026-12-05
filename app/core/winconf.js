// Settings of the chat windows (no window code): which channels a window shows, how its lines are headed and aligned, and the
// clean-up of the saved list. Port of winconf.py. Window 1 is the main window (top level of the config); the extra windows are
// a list. Window 2 (voice recognition) always exists. A setting an extra window does not have of its own is taken from window 1.

import { normalizeWidgets } from '../widgets/registry.js';
import { clean as cleanTools } from './toolbar.js';

export const SPEECH_CODES = ['!MS', '!MY', '!ME', '!MW', '!MP', '!BE', '!BW'];
export const ETC = '!ETC';
export const KNOWN = ['S', 'Y', 'E', 'P', 'PL', 'R', 'RL', 'RW', 'I', 'IL', 'G', 'O', 'W', 'B', 'WT', 'BT', 'CM',
  ...Array.from({ length: 10 }, (_, i) => `C${i + 1}`), '!NPC', '!VC', '!OCR', '!PLG', '!SND'];
export const VOICE_ID = 2;
export const ALIGNS = ['left', 'center', 'right'];
export const VALIGNS = ['top', 'middle', 'bottom'];          // where the lines sit in the window when there are few (3.2.x; before: the switch `bottom`)
export const HEADS = ['detail', 'basic', 'nochan', 'body'];
export const MODES = ['always', 'voice', 'ocr', 'never'];
export const KEYS = {
  id: 0, name: '', open_mode: 'never', channels: [], geometry: '', font_family: '', font_size: 0, bg_opacity: 0.99, text_opacity: 1.0, tab_opacity: 1.0,
  topmost: true, topmost_wow_only: false, click_through: false, hover_clear: false, blur: 0, shadow: false, head_mode: 'basic', align: 'left', bottom: false, valign: 'top',
  owner: '', owner_win: '', kind: '', page: '',     // a window of a PLUGIN: the plugin's id, the name the plugin gave it, kind 'page' (the page of the plugin is shown instead of the chat), the page (core/plugins.js)
  dock_to: 0,                          // an extra window: the id of the window it is a TAB of (0 = a window of its own); see dockHost
  clear_on_open: false,                // an extra window: starts empty when it is opened (the hub's earlier lines are not given to it)
};
export const OPT_NUM = {
  max_lines: [50, 5000], font_weight: [100, 900], trans_font_size: [0, 32], line_spacing: [-20, 40], line_height: [-10, 40], group_spacing: [-20, 60], max_groups: [0, 50], indent: [0, 16],
  shadow_dx: [-8, 8], shadow_dy: [-8, 8], fade_sec: [0, 86400], outline: [0, 30], bold_fix: [-10, 10], letter_spacing: [-10, 20],
};
export const OPT_BOOL = ['show_time', 'class_colors', 'swap_trans', 'plain_text', 'whole_groups', 'hide_tools', 'hide_tabs', 'hide_frame', 'tab_alert', 'lock_window'];
export const OPT_STR = ['trans_color', 'shadow_color', 'outline_color'];
// What an extra window can leave EMPTY to follow window 1 (shown as "창 1을 따름"): numbers and text that can be typed, and the choices (a list has
// "창 1을 따름" on top). Not on / off switches and sliders: those are the window's own value with a "기본값" button.
//   empty = no key, null, '' (text), 0 (font_size).  The main window has no "follow": its empty text / 0 is the default.
export const FOLLOW = new Set([...Object.keys(OPT_NUM), ...OPT_STR, 'font_family', 'font_size', 'align', 'head_mode', 'blur']);
const EMPTY_TEXT = new Set([...OPT_STR, 'font_family']);       // '' is "empty" for these (an extra window follows window 1, the main window uses the default)
// The settings that belong to the WINDOW (its place, its background, how it takes the mouse, its bar): a window that is a tab of another one has the other's
// (the window is one). The rest (font, lines, channels ...) is the tab's own.
// The background of a window is at most 99 %: at 100 % the web view (the engine) draws the text of the window now with sub-pixel smoothing (thicker, brighter) and now with grey smoothing (thinner, dimmer),
// switching by itself as the layers of the page change (its layer is whole, so it may use the sub-pixel one). Under 100 % it is always grey. 99 % cannot be told from 100 % by the eye.
export const MAX_BG_OPACITY = 0.99;
export const HOST_KEYS = new Set(['geometry', 'topmost', 'topmost_wow_only', 'click_through', 'hover_clear', 'blur', 'bg_opacity', 'text_opacity', 'tab_opacity', 'hide_tools', 'hide_tabs',
  'hide_frame', 'lock_window', 'widgets', 'tools', 'open_mode', 'wheel_through', 'through_tips', 'interact_keys', 'auto_copy']);
export const MAIN_KEY = { align: 'text_align', bottom: 'bottom_stick', shadow: 'shadow_on', name: 'main_name' };       // (names that differ in the main window's top level)

export const chanKey = code => (SPEECH_CODES.includes(code) ? '!NPC' : KNOWN.includes(code) ? code : ETC);

export function newConf(wid, channels = []) {
  return { ...structuredClone(KEYS), id: Math.trunc(wid), channels: [...channels] };
}
// a window made by the user: everything that can follow window 1 does (the choices are null = follow; text '' and size 0 already are)
export const followConf = (wid, channels = []) => ({ ...newConf(wid, channels), align: null, head_mode: null, blur: null, tools: [] });          // (a new window has only the close button)

// Python's int(): numbers truncate, numeric strings parse, everything else is an error
export function pyInt(v) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  throw new TypeError('int');
}
function pyFloat(v) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  throw new TypeError('float');
}
export const truthy = v => !(v === null || v === undefined || v === false || v === 0 || v === '' || (Array.isArray(v) && !v.length));

export function cleanColor(text) {
  const t = typeof text === 'string' ? text.trim() : '';
  return /^#[0-9a-fA-F]{6}$/.test(t) ? t.toLowerCase() : '';
}

// the saved list -> a clean list: objects with every key, unique ids, window 2 present
export function normalize(items) {
  const out = [], seen = new Set();
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
    let wid;
    try { wid = pyInt(it.id); } catch { continue; }
    if (wid < 2 || seen.has(wid)) continue;
    seen.add(wid);
    const d = newConf(wid);
    for (const k of Object.keys(KEYS)) if (k in it && k !== 'id') d[k] = it[k];
    const follows = ['align', 'head_mode', 'blur'].filter(k => it[k] === null);       // (3.0: an explicit null = follows window 1)
    if (!('open_mode' in it) && truthy(it.enabled)) d.open_mode = 'always';
    if (!MODES.includes(d.open_mode)) d.open_mode = 'never';          // ('voice' = only while the voice recognition is on: any extra window can have it; in 2.0 only window 2 could; 'ocr' = only while the OCR assist is on)
    d.channels = Array.isArray(d.channels) ? d.channels.filter(c => typeof c === 'string') : [];
    if ('opacity' in it && !('bg_opacity' in it) && !('text_opacity' in it)) d.bg_opacity = d.text_opacity = it.opacity;
    try {
      d.bg_opacity = Math.min(MAX_BG_OPACITY, Math.max(0.03, pyFloat(d.bg_opacity)));
      d.text_opacity = Math.min(1.0, Math.max(0.2, pyFloat(d.text_opacity)));
      d.font_size = pyInt(d.font_size);
    } catch { d.bg_opacity = MAX_BG_OPACITY; d.text_opacity = 1.0; d.font_size = 0; }
    try { d.tab_opacity = Math.min(1.0, Math.max(0.05, pyFloat(d.tab_opacity))); } catch { d.tab_opacity = 1.0; }
    try { d.blur = Math.min(3, Math.max(0, pyInt(d.blur))); } catch { d.blur = 0; }
    for (const k of ['topmost', 'topmost_wow_only', 'click_through', 'hover_clear', 'bottom', 'shadow', 'clear_on_open']) d[k] = truthy(d[k]);
    if (!ALIGNS.includes(d.align)) d.align = 'left';
    if (!VALIGNS.includes(it.valign)) d.valign = d.bottom ? 'bottom' : 'top';          // (a file from before: the switch "아래쪽에 붙이기" is "아래")
    d.bottom = d.valign === 'bottom';
    if (!HEADS.includes(d.head_mode)) d.head_mode = 'basic';
    for (const k of follows) d[k] = null;
    for (const [k, [lo, hi]] of Object.entries(OPT_NUM)) {
      if (k in it) { try { d[k] = Math.max(lo, Math.min(hi, pyInt(it[k]))); } catch { /* keeps following window 1 */ } }
    }
    for (const k of OPT_BOOL) if (k in it) d[k] = truthy(it[k]);
    for (const k of OPT_STR) if (k in it) d[k] = cleanColor(it[k]);
    if (Array.isArray(it.tools)) d.tools = cleanTools(it.tools);                  // (the function buttons of the bar: only when the window chose; without it the window has the three it always had)
    if ('widgets' in it) d.widgets = normalizeWidgets(it.widgets);               // (3.0: the widgets of this window, only when it has some)
    if (d.topmost_wow_only) d.topmost = false;
    if (typeof d.name !== 'string') d.name = '';
    try { d.dock_to = Math.max(0, pyInt(d.dock_to)); } catch { d.dock_to = 0; }
    d.owner = typeof d.owner === 'string' && /^[a-z0-9_-]{1,100}$/.test(d.owner) ? d.owner : '';
    d.owner_win = typeof d.owner_win === 'string' && /^[a-z0-9_-]{1,24}$/.test(d.owner_win) ? d.owner_win : '';
    d.page = typeof d.page === 'string' && /^[A-Za-z0-9_\-./]{1,200}\.html$/.test(d.page) && !d.page.includes('..') && !d.page.startsWith('/') && !d.page.includes('//') ? d.page : '';
    d.kind = d.kind === 'page' && d.owner && d.page ? 'page' : d.kind === 'web' && d.owner ? 'web' : '';          // (a page window needs its plugin and its page; a web window its plugin: the page is the plugin's to open)
    if (d.kind === 'web') { d.page = ''; d.click_through = truthy(it.click_through); d.cookies = truthy(it.cookies); d.hide_ui = truthy(it.hide_ui); d.shift_scroll = truthy(it.shift_scroll); d.rclick_close = truthy(it.rclick_close); d.rclick_copy = 'rclick_copy' in it ? truthy(it.rclick_copy) : true; }          // (a web window is used with the mouse: it is not click-through; `cookies`: the login of the window is kept)
    else { delete d.cookies; delete d.hide_ui; delete d.shift_scroll; delete d.rclick_close; delete d.rclick_copy; }
    if (d.kind === 'web' && !d.topmost && !d.topmost_wow_only) d.topmost = true;          // (earlier versions let a web window be neither: it is always on top now)
    if (!d.kind) { d.owner = ''; d.owner_win = ''; d.page = ''; }
    if (d.dock_to === d.id) d.dock_to = 0;
    out.push(d);
  }
  if (!seen.has(VOICE_ID)) out.push(newConf(VOICE_ID, ['!VC']));
  out.sort((a, b) => a.id - b.id);
  // a window that is a tab of a window that is not there (it was deleted): a window made later with that number must not get it as a tab
  const ids = new Set(out.map(d => d.id));
  for (const d of out) if (d.dock_to > 1 && !ids.has(d.dock_to)) d.dock_to = 0;
  return out;
}

// The window that window `id` is a tab of: its `dock_to`, when that window exists (1 = the main window) and is not a tab itself (one level only: a window with tabs
// of its own cannot be a tab, and a tab cannot be the window of tabs). 0 = a window of its own.
const rawDock = (items, id) => { const c = items.find(x => x.id === id), h = c ? Number(c.dock_to) || 0 : 0; return h >= 1 && h !== id && (h === 1 || items.some(x => x.id === h)) ? h : 0; };
export const dockHost = (items, id) => { items = items || []; const h = rawDock(items, id); return h && (h === 1 || !rawDock(items, h)) ? h : 0; };
// the ids of the windows that are tabs of window `host`, in the order of the list
export const dockedOf = (items, host) => (items || []).filter(c => dockHost(items, c.id) === host).map(c => c.id);

// the list without the windows `ids`: a window is only known by its number, and a new window may get the number of one that is gone, so nothing may keep pointing at it
// (the tabs of it become windows of their own). The settings of the windows that go are in their own entries: they go with them.
export const without = (items, ids) => (items || []).filter(c => !ids.includes(c.id)).map(c => (ids.includes(Number(c.dock_to)) ? { ...c, dock_to: 0 } : c));
export const nextId = items => Math.max(VOICE_ID, ...items.map(d => d.id)) + 1;

// is this setting of an extra window empty (it follows window 1)? Only for the settings in FOLLOW
export function followsMain(conf, key) {
  if (!FOLLOW.has(key)) return false;
  const v = conf[key];
  return v === undefined || v === null || (key === 'font_size' && !v) || (v === '' && EMPTY_TEXT.has(key));
}
// what "follow window 1" is written as in the entry of an extra window ('delete' = no key)
export const followValue = key => (key === 'font_size' ? 0 : EMPTY_TEXT.has(key) ? '' : key in OPT_NUM ? 'delete' : null);

// the value of a setting for the window `conf`: its own when it has one, else the main window's (`cfg`) - the settings in FOLLOW; the on / off ones (OPT_BOOL)
// are the window's own and fall back to the default `dflt`, not to window 1
export function opt(conf, cfg, key, dflt = null) {
  const v = conf[key];
  const empty = v === undefined || v === null || (key === 'font_size' && !v) || (v === '' && EMPTY_TEXT.has(key));
  if (!empty) return v;
  if (OPT_BOOL.includes(key) && conf !== cfg) return dflt;
  const m = cfg[MAIN_KEY[key] || key];
  return m === undefined ? dflt : m;
}

// The kind of order a translation window has (window 1: the settings of the top level; an extra window: its entry): 0 neither on top nor above the game = a window of the system (its own frame, the task bar, the
// snapping: center.js `native`), 1 always on top, 2 above the game only (the two kinds the controls centers draw; a web window of a plugin is never 0). The same rule is used by the hub (winmanager.js: which windows the system has) and the centers.
export function windowMode(cfg, id) {
  const conf = id === 1 ? null : (cfg.child_windows || []).find(c => c.id === id) || {};
  const get = (key, d) => (id === 1 ? (cfg[MAIN_KEY[key] || key] ?? d) : opt(conf, cfg, key, d));
  const m = get('topmost_wow_only', false) ? 2 : get('topmost', true) ? 1 : 0;
  return m === 0 && conf && conf.kind === 'web' ? 1 : m;                           // (a web window is never a window of the system: it is always on top or above the game)
}

// The kind of window as one word for the options (a window of the system | on top | above the game only) and back: the two settings it is made of (`o` has `topmost`, `topmost_wow_only`). A web window is never
// 'normal' (windowMode above).
export const windowKind = o => (o && o.topmost_wow_only ? 'wow' : o && o.topmost !== false ? 'top' : 'normal');
export const kindPatch = k => ({ topmost: k === 'top', topmost_wow_only: k === 'wow' });

export function headMode(conf, cfg = null) {
  const m = conf.head_mode;
  if (HEADS.includes(m)) return m;
  if (cfg && conf !== cfg && m === null) return headMode(cfg);                        // an extra window that follows window 1
  return truthy(conf.channel_detail) ? 'detail' : 'basic';
}

export const accepts = (conf, code) => (conf.channels || []).includes(chanKey(code));
export const parentShows = (cfg, code) => !(cfg.win1_off || []).includes(chanKey(code));
export const validGeometry = g => /^\d+x\d+([+-]-?\d+[+-]-?\d+)?$/.test(g || '');
