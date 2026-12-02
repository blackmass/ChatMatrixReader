// The actions that the addon asks for with "@AC" lines (app/core/actions.js): the line, the double line, the rate, the plugins, the windows by name, the voice recognition.
import { check, eq } from './helpers.mjs';
import { parseAction, ActionRouter, routePlugin, coreAction, splitWindowValue, verbOf, RATE_MAX, RECENT_MS } from '../app/core/actions.js';
import { parseManifest } from '../app/core/plugins.js';

const line = (sender, text) => ({ channel: '@AC', id: 1, sender, text });
eq(parseAction(line('auction', '1605 open')), { target: 'auction', n: 1605, action: 'open', value: '' }, 'action: a line without a value');
eq(parseAction(line('Auction', '7 Refresh now  and then ')), { target: 'auction', n: 7, action: 'refresh', value: 'now  and then' }, 'action: target and action are lower case, the value is the rest');
eq(parseAction(line('cmr', '12 window 번역창 toggle')), { target: 'cmr', n: 12, action: 'window', value: '번역창 toggle' }, 'action: a value with a name that has words in other letters');
eq(parseAction(line('cmr', '5 voice on\x01\x0b')), { target: 'cmr', n: 5, action: 'voice', value: 'on' }, 'action: control characters are not kept');
eq(parseAction(line('x', 'x'.repeat(10) + ' open')), null, 'action: no number: nothing');
for (const bad of [line('bad target', '1 open'), line('a', '1 Open!'), line('a', 'open'), line('', '1 open'), { channel: 'W', sender: 'a', text: '1 open' }, null, line('a', 5)]) eq(parseAction(bad), null, 'action: a wrong line is nothing: ' + JSON.stringify(bad));
eq(parseAction(line('a', '1 open ' + 'v'.repeat(500))).value.length, 200, 'action: the value is at most 200 characters');

{ let t = 1000; const r = new ActionRouter({ now: () => t });
  const a = { target: 'auction', n: 1, action: 'open', value: '' };
  eq([r.accept(a), r.accept(a), r.accept({ ...a, n: 2 }), r.accept({ ...a, target: 'cmr' })], [true, false, true, true], 'router: the line that comes twice is done once (per target and number)');
  t += RECENT_MS + 1; eq(r.accept(a), true, 'router: after a while the same number is new again (the addon starts at another number after a /reload)');
  const q = new ActionRouter({ now: () => t }); let ok = 0;
  for (let i = 0; i < RATE_MAX + 5; i++) if (q.accept({ target: 'a', n: i, action: 'x', value: '' })) ok++;
  eq(ok, RATE_MAX, 'router: at most so many actions in a short time (a held down macro)');
  t += 11_000; eq(q.accept({ target: 'a', n: 99, action: 'x', value: '' }), true, 'router: and it goes on later'); }

{ const P = (o = {}) => ({ id: 'p1', name: 'Auction', alias: 'auction', actions: ['open'], enabled: true, running: true, allowed: true, ...o });
  eq(routePlugin([P()], 'auction', 'open'), { id: 'p1', name: 'Auction' }, 'plugin: found');
  eq([routePlugin([P()], 'nobody', 'open'), routePlugin([P(), P({ id: 'p2' })], 'auction', 'open'), routePlugin([P({ enabled: false })], 'auction', 'open'), routePlugin([P({ running: false })], 'auction', 'open'),
    routePlugin([P({ allowed: false })], 'auction', 'open'), routePlugin([P()], 'auction', 'refresh')],
    [{ error: 'no_plugin' }, { error: 'ambiguous' }, { error: 'off', name: 'Auction' }, { error: 'off', name: 'Auction' }, { error: 'not_allowed', name: 'Auction' }, { error: 'no_action', name: 'Auction' }], 'plugin: no such plugin, two of them, off, not allowed, no such action'); }

{ eq([verbOf('open'), verbOf('show'), verbOf('on'), verbOf('close'), verbOf('hide'), verbOf('off'), verbOf('toggle'), verbOf('x')], ['open', 'open', 'open', 'close', 'close', 'close', 'toggle', null], 'core: the words for open, close and toggle');
  eq([splitWindowValue('번역창 toggle'), splitWindowValue('My chat window  Close'), splitWindowValue('toggle'), splitWindowValue('창 x'), splitWindowValue('')], [{ name: '번역창', verb: 'toggle' }, { name: 'My chat window', verb: 'close' }, null, null, null], 'core: the verb is the last word, the name may have words');
  const log = [];
  const ctx = (o = {}) => ({ windows: [{ id: 3, owned: false, docked: false, names: ['번역창', 'ChatMatrix - 번역창'] }, { id: 4, owned: false, docked: true, names: ['탭 창'] }, { id: 5, owned: true, docked: false, names: ['플러그인 창'] }], mainNames: ['메인', 'main'],
    isOpen: id => id === 3, open: id => log.push('open ' + id), close: id => log.push('close ' + id), voice: { start: () => log.push('v start'), stop: () => log.push('v stop'), toggle: () => log.push('v toggle') }, ...o });
  const A = (action, value) => ({ target: 'cmr', n: 1, action, value });
  eq([coreAction(A('window', '번역창 open'), ctx()).ok, coreAction(A('window', '  번역창 CLOSE'), ctx()).ok, coreAction(A('window', 'chatmatrix - 번역창 toggle'), ctx()).ok], [true, true, true], 'core: a window by its name (any case, also the title of the window)');
  eq(log, ['open 3', 'close 3', 'close 3'], 'core: open, close, and toggle of an open window closes it');
  log.length = 0;
  eq([coreAction(A('window', '없는창 open'), ctx()), coreAction(A('window', '탭 창 open'), ctx()), coreAction(A('window', '메인 close'), ctx()), coreAction(A('window', '플러그인 창 close'), ctx()), coreAction(A('window', '번역창'), ctx())],
    [{ error: 'no_window', name: '없는창' }, { error: 'docked', name: '탭 창' }, { error: 'main', name: '메인' }, { error: 'no_window', name: '플러그인 창' }, { error: 'usage_window' }], 'core: no such window, a tab, the main window and the window of a plugin are not touched, a line without a verb is told');
  eq(log, [], 'core: nothing was done for those');
  eq([coreAction(A('voice', 'on'), ctx()).ok, coreAction(A('voice', 'off'), ctx()).ok, coreAction(A('voice', 'toggle'), ctx()).ok, coreAction(A('voice', 'start'), ctx()).ok, coreAction(A('voice', 'stop'), ctx()).ok], [true, true, true, true, true], 'core: the voice recognition');
  eq(log, ['v start', 'v stop', 'v toggle', 'v start', 'v stop'], 'core: on, off, toggle, start, stop');
  eq([coreAction(A('voice', ''), ctx()), coreAction(A('voice', 'on'), ctx({ voice: null })), coreAction(A('reboot', ''), ctx())], [{ error: 'usage_voice' }, { error: 'no_voice' }, { error: 'no_core_action', name: 'reboot' }], 'core: usage, no voice recognition, an action that does not exist'); }

{ const base = { id: 'p-abcdef123456789012345', name: 'N', version: '1.0.0', api: 1, permissions: { actions: true }, reasons: { actions: 'r' } };
  const ok = parseManifest(JSON.stringify({ ...base, alias: 'auction', actions: [{ id: 'open', label: '열기' }, 'refresh', 'open'] }), base.id);
  eq([ok.errors, ok.warnings, ok.manifest.alias, ok.manifest.actions], [[], [], 'auction', [{ id: 'open', label: '열기' }, { id: 'refresh', label: '' }]], 'manifest: an alias and actions (a name twice is once)');
  eq(parseManifest(JSON.stringify(base), base.id).manifest.alias, '', 'manifest: no alias is fine');
  for (const [bad, why] of [[{ alias: 'run' }, 'a word of the addon'], [{ alias: 'cmr' }, 'the word of the program'], [{ alias: 'Bad Alias' }, 'a wrong alias'], [{ alias: 'a', actions: ['Open!'] }, 'a wrong action'], [{ actions: ['open'] }, 'actions without an alias'], [{ alias: 'a', actions: new Array(11).fill(0).map((_, i) => 'a' + i) }, 'too many actions']])
    check(!parseManifest(JSON.stringify({ ...base, ...bad }), base.id).ok, 'manifest: refused: ' + why);
  check(parseManifest(JSON.stringify({ ...base, permissions: {}, reasons: {}, alias: 'a', actions: ['x'] }), base.id).warnings.some(w => /actions/.test(w)), 'manifest: actions without the permission: a warning'); }
