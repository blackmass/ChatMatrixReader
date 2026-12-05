// The settings that the broadcast page (app/obs.html, docs/HANDOFF.md 4-0dh) gets: only what decides how the text of a translation window looks and which lines it has. A WHITELIST: the config holds keys (API keys, the
// options of plugins ...) that must never leave the program, so nothing is copied that is not named here. No page, no program: tested in node.
import * as winconf from './winconf.js';
import { nameFor } from '../winname.js';

// the keys of the main window (the top level of the config) that the look and the lines go by: the numbers, switches and texts of winconf.js, and the few with names of their own
const MAIN_KEYS = [...Object.keys(winconf.OPT_NUM), ...winconf.OPT_BOOL, ...winconf.OPT_STR, 'font_family', 'font_size', 'head_mode', 'text_align', 'bottom_stick', 'valign', 'shadow_on', 'pending_mark', 'text_opacity', 'bg_opacity'];
// the keys of an extra window: its own settings (winconf.KEYS: no place, no plugin, no bar) and the same options
const CHILD_KEYS = [...new Set([...Object.keys(winconf.KEYS).filter(k => !['geometry', 'owner', 'owner_win', 'page', 'topmost', 'topmost_wow_only', 'click_through', 'hover_clear', 'blur', 'open_mode', 'clear_on_open', 'tab_opacity'].includes(k)),
  ...Object.keys(winconf.OPT_NUM), ...winconf.OPT_BOOL, ...winconf.OPT_STR, 'pending_mark', 'text_opacity'])];

const pick = (obj, keys) => { const out = {}; for (const k of keys) if (obj && Object.hasOwn(obj, k)) out[k] = obj[k]; return out; };
// the windows that have a chat (a window of a plugin shows its page, a web window its page: not chats)
const MAIN = 1;
export const chatWindows = cfg => [MAIN, ...(cfg.child_windows || []).filter(c => c && c.kind !== 'web' && c.kind !== 'page').map(c => c.id)];

// -> the message `config` of the broadcast page: { v, lang, windows: [{ id, name }], cfg, child_windows }
export function obsConfig(cfg, lang = '') {
  const list = chatWindows(cfg);
  return {
    v: 1, lang: String(lang || ''),
    windows: list.map(id => ({ id, name: nameFor(cfg, id) })),
    cfg: pick(cfg, MAIN_KEYS),
    child_windows: (cfg.child_windows || []).filter(c => c && c.kind !== 'web' && c.kind !== 'page').map(c => ({ ...pick(c, CHILD_KEYS), id: c.id, channels: Array.isArray(c.channels) ? c.channels.slice(0, 200) : [], dock_to: c.dock_to || 0 })),
  };
}
export const OBS_KEYS = { main: MAIN_KEYS, child: CHILD_KEYS };
