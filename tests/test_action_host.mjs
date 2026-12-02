// app/action_host.js with stand-ins: the line from the pipeline -> a window / the voice recognition / a plugin, and the notice when it cannot be done
import { check, eq } from './helpers.mjs';
const { startActions } = await import('../app/action_host.js');

const calls = [], notes = [];
let t = 1_000_000;
const cfg = { main_name: '', child_windows: [{ id: 3, name: '번역창', open_mode: 'always' }, { id: 4, name: '', open_mode: 'always' }, { id: 5, name: '플러그인 창', owner: 'p1', owner_win: 'w' }, { id: 6, name: '탭', dock_to: 3 }] };
const windows = { isOpen: id => id === 3, openWindow: id => calls.push('open ' + id), closeWindow: id => calls.push('close ' + id) };
const voice = { control: { start: () => calls.push('voice start'), stop: () => calls.push('voice stop'), toggle: () => calls.push('voice toggle') } };
const plugins = { runAction: (target, action, value) => { calls.push(`plugin ${target} ${action} ${value}`); return target === 'auction' ? (action === 'open' ? { ok: true, name: 'Auction' } : { error: 'no_action', name: 'Auction' }) : { error: 'no_plugin' }; } };
const a = startActions({ settings: { cfg: () => cfg }, windows, voice, plugins, system: text => notes.push(text), now: () => t });
let n = 0;
const send = (sender, text) => { const line = { channel: '@AC', id: 1, sender, text: `${++n} ${text}` }; a.onLine(line); a.onLine({ ...line }); };       // (every line comes twice)

send('cmr', 'window 번역창 toggle');
send('cmr', 'window 창 4 open');
send('cmr', 'voice on');
send('auction', 'open');
send('auction', 'refresh');
send('nobody', 'open');
eq(calls, ['close 3', 'open 4', 'voice start', 'plugin auction open ', 'plugin auction refresh ', 'plugin nobody open '], 'action host: each action is done once (the line came twice), by the right owner; a window with no name has the default name');
eq(notes.length, 2, 'action host: what could not be done is told (the plugin has no such action, no such plugin)');
check(/refresh/.test(notes[0]) && /nobody/.test(notes[1]), 'action host: the notices name the action and the alias');
calls.length = 0; notes.length = 0; t += 11_000;                                // (the rate limit of the router is for 10 actions in 10 seconds)
send('cmr', 'window 플러그인 창 close'); send('cmr', 'window 탭 open'); send('cmr', 'window 메인 close'); send('cmr', 'window 없음 open'); send('cmr', 'reboot');
eq(calls, [], 'action host: a window of a plugin, a tab, the main window, an unknown name, an unknown action: nothing is done');
eq(notes.length, 5, 'action host: and every one is told');
notes.length = 0; t += 1000;
send('cmr', 'window 없음 open');
eq(notes.length, 0, 'action host: the same notice is not repeated within 5 seconds');
t += 11_000; send('cmr', 'window 없음 open'); eq(notes.length, 1, 'action host: but is told again later');
a.onLine({ channel: '@AC', sender: 'bad target', text: '1 open' }); a.onLine({ channel: 'W', sender: 'a', text: '1 open' }); a.onLine(null);
eq(calls, [], 'action host: wrong lines are nothing');
