import fs from 'node:fs';
import path from 'node:path';
import * as w from '../app/core/winconf.js';
import { HERE, eq } from './helpers.mjs';

for (const [fn, args, want] of JSON.parse(fs.readFileSync(path.join(HERE, 'golden', 'winconf.json'), 'utf8'))) {
  // 3.0 differs from 2.0 here on purpose: "only while the voice recognition is on" can be set for every extra window (2.0 allowed it for window 2 only)
  if (fn === 'normalize' && Array.isArray(args[0]) && args[0].length === 1 && args[0][0] && args[0][0].id === 5 && args[0][0].open_mode === 'voice') want.find(c => c.id === 5).open_mode = 'voice';
  // (the background of a window is at most 99 % now, MAX_BG_OPACITY; the 2.0 answers say 100 %: they are compared as 99 %)
  const cap = v => { if (Array.isArray(v)) v.forEach(cap); else if (v && typeof v === 'object') { if (typeof v.bg_opacity === 'number') v.bg_opacity = Math.min(0.99, v.bg_opacity); } return v; };
  cap(want);
  const got = w[fn](...args);
  const no3 = v => { if (Array.isArray(v)) v.forEach(no3); else if (v && typeof v === 'object') { delete v.clear_on_open; delete v.valign; delete v.dock_to; delete v.tab_opacity; delete v.owner; delete v.owner_win; delete v.kind; delete v.page; } return v; };       // (3.x only: an extra window can start empty)
  eq(no3(got), want, `${fn}(${JSON.stringify(args)})`);
}

// ---- 3.0: what an extra window can leave empty to follow window 1
import { check } from './helpers.mjs';
const main = { font_family: 'Nanum', font_size: 14, trans_color: '#ff0000', text_align: 'center', head_mode: 'detail', blur: 2, show_time: false, line_spacing: 3 };
const ext = (o = {}) => ({ id: 3, ...o });
check(w.opt(ext(), main, 'font_family', '') === 'Nanum' && w.opt(ext({ font_family: '' }), main, 'font_family', '') === 'Nanum' && w.opt(ext({ font_family: 'Arial' }), main, 'font_family', '') === 'Arial', 'font: empty follows window 1, a name is its own');
check(w.opt(ext({ font_size: 0 }), main, 'font_size', 11) === 14 && w.opt(ext({ font_size: 9 }), main, 'font_size', 11) === 9 && w.opt(ext(), main, 'line_spacing', 0) === 3, 'numbers: 0 (size) / no key follows window 1');
check(w.opt(ext({ trans_color: '' }), main, 'trans_color', '') === '#ff0000' && w.opt(ext({ trans_color: '#00ff00' }), main, 'trans_color', '') === '#00ff00', 'colours: empty follows window 1');
check(w.opt(ext({ align: null }), main, 'align', 'left') === 'center' && w.opt(ext({ align: 'right' }), main, 'align', 'left') === 'right' && w.opt(ext({ blur: null }), main, 'blur', 0) === 2, 'choices: null follows window 1 (its name in the main window is text_align)');
check(w.opt(ext(), main, 'show_time', true) === true && w.opt(ext({ show_time: false }), main, 'show_time', true) === false && w.opt(main, main, 'show_time', true) === false, 'on / off switches do not follow: an extra window without a value has the default, the main window its own');
check(w.headMode(ext({ head_mode: null }), main) === 'detail' && w.headMode(ext({ head_mode: 'body' }), main) === 'body' && w.headMode(ext({})) === 'basic', 'line head: null follows window 1');
const kept = w.normalize([{ id: 3, align: null, head_mode: null, blur: null }]).find(c => c.id === 3);
check(kept.align === null && kept.head_mode === null && kept.blur === null, 'normalize keeps the explicit null of a choice (it follows window 1)');
const old = w.normalize([{ id: 3 }]).find(c => c.id === 3);
check(old.align === 'left' && old.head_mode === 'basic' && old.blur === 0, 'a window from an older config keeps its own values (the lists of the 2.0 answers stay as they are)');
const fresh = w.followConf(7);
check(fresh.align === null && fresh.head_mode === null && fresh.blur === null && fresh.font_family === '' && fresh.font_size === 0 && w.normalize([fresh]).find(c => c.id === 7).align === null, 'a window made by the user follows window 1 in everything that can follow, also after it is saved and read again');
check(w.followsMain({ id: 3 }, 'line_spacing') && !w.followsMain({ id: 3, line_spacing: 0 }, 'line_spacing') && !w.followsMain({ id: 3 }, 'show_time') && w.followsMain({ id: 3, font_size: 0 }, 'font_size'), 'followsMain: a number of 0 is a value (except the font size); the switches never follow');
check(w.followsMain({ id: 3 }, 'line_height') && !w.followsMain({ id: 3, line_height: 0 }, 'line_height'), 'line_height: an extra window follows window 1 until it has its own value');
check(w.newConf(3).clear_on_open === false && w.normalize([{ id: 3, clear_on_open: 1 }]).find(c => c.id === 3).clear_on_open === true && w.normalize([{ id: 3 }]).find(c => c.id === 3).clear_on_open === false, 'clear_on_open: off by default, a switch of its own for an extra window');
check(w.followsMain({ id: 3 }, 'max_groups') && !w.followsMain({ id: 3, max_groups: 2 }, 'max_groups') && w.normalize([{ id: 3, max_groups: 99, whole_groups: 1 }]).find(c => c.id === 3).max_groups === 50 && w.normalize([{ id: 3, whole_groups: 1 }]).find(c => c.id === 3).whole_groups === true && !('whole_groups' in w.normalize([{ id: 3 }]).find(c => c.id === 3)), 'max_groups follows window 1 (0..50); whole_groups is the window\'s own switch');

// ---- tabs: "탭으로 합칠 창" (dock_to): one level only, a window cannot be a tab of itself or of a missing window
{
  const L = [{ id: 2, dock_to: 3 }, { id: 3, dock_to: 1 }, { id: 4, dock_to: 2 }, { id: 5, dock_to: 5 }, { id: 6, dock_to: 9 }, { id: 7, dock_to: 1 }, { id: 8 }];
  check(JSON.stringify([2, 3, 4, 5, 6, 7, 8].map(i => w.dockHost(L, i))) === '[0,1,0,0,0,1,0]', 'dockHost: a tab of window 1 is valid; a tab of a tab, of itself, of a missing window or none is not');
  check(JSON.stringify(w.dockedOf(L, 1)) === '[3,7]' && w.dockedOf(L, 3).length === 0, 'dockedOf: the tabs of a window, in the order of the list');
  check(w.normalize([{ id: 3, dock_to: 3 }]).find(c => c.id === 3).dock_to === 0 && w.normalize([{ id: 3, dock_to: '1' }]).find(c => c.id === 3).dock_to === 1 && w.newConf(3).dock_to === 0, 'dock_to: cleaned (itself = none, text numbers read, default none)');
}

// ---- a window of a plugin (kind 'page'): it keeps its plugin, its name and its page; without them it is an ordinary window
{
  const ok = w.normalize([{ id: 5, owner: 'my-plugin-id', owner_win: 'main', kind: 'page', page: 'ui/window.html' }]).find(c => c.id === 5);
  check(ok.kind === 'page' && ok.owner === 'my-plugin-id' && ok.owner_win === 'main' && ok.page === 'ui/window.html', 'winconf: a plugin window keeps owner, name and page');
  for (const bad of [{ page: '../x.html' }, { page: '/x.html' }, { page: 'x.js' }, { owner: 'Bad Owner' }, { owner_win: 'a b' }]) {
    const c = w.normalize([{ id: 5, owner: 'my-plugin-id', owner_win: 'main', kind: 'page', page: 'w.html', ...bad }]).find(x => x.id === 5);
    check(c.kind === '' || (c.owner === 'my-plugin-id' && !bad.owner && !bad.page) || c.owner_win === '', 'winconf: a bad ' + JSON.stringify(bad) + ' is cleaned: ' + JSON.stringify([c.kind, c.owner, c.owner_win, c.page]));
  }
  const plain = w.normalize([{ id: 5, kind: 'page' }]).find(c => c.id === 5);
  check(plain.kind === '' && plain.owner === '' && plain.page === '', 'winconf: kind page without an owner and a page is an ordinary window');
}

// a web window of a plugin: kind 'web' needs its plugin, has no page
{
  const l = w.normalize([{ id: 2, name: 'x', owner: 'p-1', owner_win: 'web', kind: 'web', page: 'a.html', geometry: '360x640' }, { id: 3, name: 'y', kind: 'web' }]);
  eq(l.find(c => c.id === 2).kind === 'web' && l.find(c => c.id === 2).page === '' && l.find(c => c.id === 3).kind === '' && l.find(c => c.id === 3).owner === '', true, 'winconf: a web window keeps its plugin and has no page; without a plugin it is nothing');
}

// a window that is gone: nothing keeps pointing at its number (a new window may get it)
{
  const l = w.normalize([{ id: 3, dock_to: 4 }, { id: 4 }, { id: 5, dock_to: 9 }]);
  eq(l.find(c => c.id === 5).dock_to, 0, 'dock_to: a missing window (9) is dropped when the list is read');
  const rest = w.without(l, [4]);
  eq(rest.map(c => [c.id, c.dock_to]).filter(([i]) => i !== 2), [[3, 0], [5, 0]], 'without: the windows that were tabs of a deleted one are windows of their own again');
  const again = w.normalize([...rest, { ...w.newConf(w.nextId(rest), []) }]);
  eq(again.every(c => c.dock_to === 0), true, 'a window that takes the number of a deleted one starts clean: nothing is its host');
}

// the login of a web window of a plugin (3.2.0): a setting of the window; no other window has it
{
  const l = w.normalize([{ id: 5, owner: 'p', owner_win: 'web', kind: 'web', cookies: true }, { id: 6, owner: 'p', owner_win: 'web', kind: 'web' }, { id: 7, cookies: true }, { id: 8, owner: 'p', owner_win: 'x', kind: 'page', page: 'a.html', cookies: true }]);
  const by = id => l.find(c => c.id === id);
  eq([by(5).cookies, by(6).cookies, 'cookies' in by(7), 'cookies' in by(8)], [true, false, false, false], 'winconf: cookies are a setting of a web window only');
  const k = w.normalize([{ id: 5, owner: 'p', owner_win: 'web', kind: 'web', shift_scroll: true, rclick_close: true }, { id: 6, owner: 'p', owner_win: 'web', kind: 'web' }, { id: 8, owner: 'p', owner_win: 'x', kind: 'page', page: 'a.html', shift_scroll: true, rclick_close: true }]);
  const kk = id => k.find(c => c.id === id);
  eq([kk(5).rclick_copy, kk(6).rclick_copy, 'rclick_copy' in kk(8)], [true, true, false], 'winconf: a web window copies with the right button unless told not to; the others have no such setting');
  eq([kk(5).shift_scroll, kk(5).rclick_close, kk(6).shift_scroll, kk(6).rclick_close, 'shift_scroll' in kk(8), 'rclick_close' in kk(8)], [true, true, false, false, false, false], 'winconf: the sideways wheel and the right button are settings of a web window only');
}

{
  // the background of a window is at most 99 %: more is brought down, less stays, the default is 99 %
  const l = w.normalize([{ id: 2, bg_opacity: 1 }, { id: 3, bg_opacity: 5 }, { id: 4, bg_opacity: 0.5 }, { id: 5 }]);
  eq(l.map(c => c.bg_opacity), [0.99, 0.99, 0.5, 0.99], 'bg_opacity: at most 99 % (a window of 100 % or more is brought down), a lower value stays, the default is 99 %');
  eq(w.MAX_BG_OPACITY, 0.99, 'bg_opacity: the limit is 99 %');
}

// a web window of a plugin may be click-through (3.2.1: it was always off before)
{
  const l = w.normalize([{ id: 2, name: 'x', owner: 'p-1', owner_win: 'web', kind: 'web', click_through: true }, { id: 3, name: 'y', owner: 'p-1', owner_win: 'web2', kind: 'web' }]);
  eq([l.find(c => c.id === 2).click_through, l.find(c => c.id === 3).click_through], [true, false], 'winconf: a web window keeps click_through, off by default');
}

// the kind of order a translation window has: 0 = a window of the system (neither on top nor above the game), 1 = on top, 2 = above the game only (center.js, winmanager.js)
{
  const cfg = { topmost: true, topmost_wow_only: false, child_windows: [{ id: 3, topmost: false, topmost_wow_only: false }, { id: 4, topmost: true, topmost_wow_only: true }, { id: 5, topmost: true, topmost_wow_only: false }, { id: 6, topmost: false, topmost_wow_only: true }] };
  eq([w.windowMode(cfg, 1), w.windowMode(cfg, 3), w.windowMode(cfg, 4), w.windowMode(cfg, 5), w.windowMode(cfg, 6)], [1, 0, 2, 1, 2], 'windowMode: on top, a window of the system, above the game wins over on top');
  eq([w.windowMode({ ...cfg, topmost: false }, 1), w.windowMode({ ...cfg, topmost: false, topmost_wow_only: true }, 1), w.windowMode({}, 1)], [0, 2, 1], 'windowMode: window 1 reads the top level (nothing set: on top)');
  eq(w.windowMode({ topmost: true, child_windows: [] }, 9), 1, 'windowMode: a window that has no entry follows the top level');
  // the kind of window as one word for the options
  eq([{}, { topmost: true }, { topmost: false }, { topmost: true, topmost_wow_only: true }, { topmost: false, topmost_wow_only: true }].map(w.windowKind), ['top', 'top', 'normal', 'wow', 'wow'], 'windowKind: nothing set = on top; above the game wins; neither = a window of the system');
  eq(['normal', 'top', 'wow'].map(k => w.kindPatch(k)), [{ topmost: false, topmost_wow_only: false }, { topmost: true, topmost_wow_only: false }, { topmost: false, topmost_wow_only: true }], 'kindPatch: the two settings of a kind');
  check(['normal', 'top', 'wow'].every(k => w.windowKind(w.kindPatch(k)) === k), 'windowKind and kindPatch are each other\'s way back');
  // a web window of a plugin is never a window of the system: neither flag = on top (also when it follows a window 1 that is a window of the system)
  const web = w.normalize([{ id: 7, owner: 'p', owner_win: 'web', kind: 'web', topmost: false, topmost_wow_only: false }, { id: 8, owner: 'p', owner_win: 'web', kind: 'web', topmost: false, topmost_wow_only: true }, { id: 9, topmost: false }]);
  eq([7, 8, 9].map(id => { const c = web.find(x => x.id === id); return [c.topmost, c.topmost_wow_only]; }), [[true, false], [false, true], [false, false]], 'a web window with neither flag is on top when the settings are read; a translation window is left as it is (a window of the system)');
  eq([w.windowMode({ child_windows: [{ id: 7, kind: 'web', topmost: false, topmost_wow_only: false }, { id: 9, topmost: false, topmost_wow_only: false }] }, 7), w.windowMode({ child_windows: [{ id: 9, topmost: false, topmost_wow_only: false }] }, 9)], [1, 0], 'windowMode: a web window is never 0');
}

// 줄 정렬 (valign): the old switch `bottom` is "bottom", the rest "top"; a stated value wins
{
  const g = id => w.normalize([id]).find(c => c.id === id.id);
  check(g({ id: 3 }).valign === 'top' && g({ id: 3, bottom: true }).valign === 'bottom' && g({ id: 3, bottom: true, valign: 'top' }).valign === 'top', 'valign: from the old switch, a stated value wins');
  check(g({ id: 3, valign: 'middle' }).valign === 'middle' && g({ id: 3, valign: 'x' }).valign === 'top' && g({ id: 3, bottom: 1, valign: 'x' }).valign === 'bottom', 'valign: middle is kept, a wrong value falls back');
  check(g({ id: 3, valign: 'bottom' }).bottom === true && g({ id: 3, valign: 'middle', bottom: true }).bottom === false, 'bottom follows valign (older builds read it)');
}
