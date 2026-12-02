// The windows of the mini browser (app/browser_host.js): the ones whose setting says "when the program starts" open once at the start; a window that the user closes stays closed; the setting switched on opens it
import { check, eq } from './helpers.mjs';
import { startBrowsers } from '../app/browser_host.js';
import * as B from '../app/core/browsers.js';

function world(list) {
  let cfg = { browser_windows: B.normalizeBrowsers(list) };
  const subs = [], opened = [], closed = [], handlers = {}, later = [];
  const settings = { cfg: () => cfg, set: patch => { cfg = { ...cfg, ...patch }; for (const f of subs) f(cfg); }, onChange: f => subs.push(f) };
  const invoke = async (cmd, args) => { if (cmd === 'web_open') { opened.push(args.args.label); return; } if (cmd === 'web_close') { closed.push(args.label); return; } if (cmd === 'web_info') return { exists: true }; return null; };
  const host = startBrowsers({ settings, invoke, emit: () => {}, listen: (n, f) => { handlers[n] = f; }, setTimer: () => 0, clearTimer: () => {}, setLater: f => { later.push(f); }, startDelayMs: 3000 });
  const flush = () => new Promise(r => setTimeout(r, 5));
  return { host, settings, opened, closed, later, handlers, flush, set: patch => settings.set(patch), list: () => cfg.browser_windows };
}

{ const w = world([{ id: 1 }, { id: 2, open_mode: 'always' }, { id: 3, open_mode: 'never' }]);
  await w.flush(); eq(w.opened, [], 'nothing opens before the program has started (the start timer)');
  for (const f of w.later) f(); await w.flush();
  eq(w.opened, ['web_b2'], 'at the start the window whose setting is "always" opens; the others do not');
  w.host.close(2); await w.flush();
  w.set({ browser_windows: w.list().map(b => ({ ...b })) }); await w.flush();
  eq(w.opened, ['web_b2'], 'a window the user closed stays closed (a change of the settings does not open it again)');
  w.set({ browser_windows: w.list().map(b => (b.id === 2 ? { ...b, open_mode: 'never' } : b)) });
  w.set({ browser_windows: w.list().map(b => (b.id === 2 ? { ...b, open_mode: 'always' } : b)) }); await w.flush();
  eq(w.opened, ['web_b2', 'web_b2'], 'the setting switched off and on: it opens again');
  w.set({ browser_windows: w.list().map(b => (b.id === 3 ? { ...b, open_mode: 'always' } : b)) }); await w.flush();
  eq(w.opened.slice(2), ['web_b3'], 'a window whose setting is switched to "always" while the program runs opens at once');
  w.set({ browser_windows: w.list().map(b => (b.id === 3 ? { ...b, open_mode: 'never' } : b)) }); await w.flush();
  check(w.host.isOpen(3), 'switching it back to "only by hand" does not close an open window');
}
{ const w = world([{ id: 1, open_mode: 'always' }]);
  w.set({ browser_windows: w.list().map(b => ({ ...b })) }); await w.flush();
  eq(w.opened, [], 'a change of the settings before the start does not open anything (the start timer does)');
  for (const f of w.later) f(); await w.flush();
  eq(w.opened, ['web_b1'], 'window 1 can open at the start too'); }
