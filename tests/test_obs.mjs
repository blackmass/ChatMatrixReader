// The broadcast output on the program's side (app/core/obsconfig.js, app/obs_host.js, docs/HANDOFF.md 4-0dh): only the whitelisted settings leave the program; the server is started and stopped as the options say
import { check, eq } from './helpers.mjs';
import { obsConfig, chatWindows, OBS_KEYS } from '../app/core/obsconfig.js';
import { startObs, DEFAULT_PORT } from '../app/obs_host.js';
import { DEFAULTS, normalize } from '../app/core/config.js';
import * as winconf from '../app/core/winconf.js';

const SECRETS = { api_key: 'SECRET1', google_api_key: 'SECRET2', custom_key: 'SECRET3', ocr_ai_key: 'SECRET4', ocr_custom_key: 'SECRET5', plugins: { x: { options: { client_secret: 'SECRET6' } } }, custom_headers: '{"k":"SECRET7"}', bookmarks: [{ url: 'https://private.example/SECRET8' }] };
const cfg0 = () => ({ ...structuredClone(DEFAULTS), ...structuredClone(SECRETS), font_family: 'Nanum Gothic', font_size: 14, shadow_on: true, outline: 8,
  child_windows: [{ ...winconf.newConf(2, ['S']), name: 'Voice', font_size: 18, api_key: 'SECRET9' }, { ...winconf.newConf(3, ['G']), name: '길드', owner: 'p', kind: 'page', page: 'x.html' }, { ...winconf.newConf(4, []), kind: 'web' }, { ...winconf.newConf(5, ['P']), dock_to: 2 }] });

{ // what is given: the look and the lines, nothing else
  const c = obsConfig(cfg0(), 'en-US');
  const text = JSON.stringify(c);
  check(!/SECRET/.test(text), 'obs config: no key, no option of a plugin, no bookmark, no header leaves the program');
  eq([c.v, c.lang, c.cfg.font_family, c.cfg.font_size, c.cfg.shadow_on, c.cfg.outline], [1, 'en-US', 'Nanum Gothic', 14, true, 8], 'obs config: the look of the main window');
  eq(c.windows.map(w => w.id), [1, 2, 5], 'obs config: the windows that have a chat (the window of a plugin and a web window have not)');
  eq(c.windows.map(w => w.name), ['메인', 'Voice', '창 5'], 'obs config: their names');
  const w2 = c.child_windows.find(w => w.id === 2);
  eq([w2.font_size, w2.channels, w2.name], [18, ['S'], 'Voice'], 'obs config: an extra window has its own settings and channels');
  check(!Object.hasOwn(w2, 'api_key') && !Object.hasOwn(w2, 'geometry') && !Object.hasOwn(w2, 'owner'), 'obs config: and only the keys that are named (no place, no plugin, no key)');
  eq(c.child_windows.find(w => w.id === 5).dock_to, 2, 'obs config: a window that is a tab keeps its host (the host decides the window-wide settings)');
  check(Object.keys(c.cfg).every(k => OBS_KEYS.main.includes(k)) && c.child_windows.every(w => Object.keys(w).every(k => OBS_KEYS.child.includes(k) || k === 'id' || k === 'channels' || k === 'dock_to')), 'obs config: nothing outside the whitelist');
  eq(chatWindows({ child_windows: [] }), [1], 'chat windows: the main window alone');
  check(!JSON.stringify(obsConfig({ ...cfg0(), child_windows: undefined }, '')).includes('SECRET'), 'obs config: a config without windows');
}

{ // the config of the options
  eq([DEFAULTS.obs_enabled, DEFAULTS.obs_port, normalize({ obs_enabled: 'yes' }).obs_enabled, normalize({ obs_port: 80 }).obs_port, normalize({ obs_port: 70000 }).obs_port, normalize({ obs_port: 6000 }).obs_port, normalize({ obs_port: 'x' }).obs_port], [false, 5390, false, 5390, 5390, 6000, 5390], 'config: off by default, port 5390, a wrong port is the default');
}

{ // the host: started when the option is on, stopped when it goes off, the lines and the settings are given
  let cfg = { ...cfg0(), obs_enabled: false, obs_port: 5390 };
  const calls = [], subs = [], told = [], notes = []; let failStart = '';
  const invoke = async (cmd, args) => { calls.push([cmd, args]); if (cmd === 'obs_start') { if (failStart) throw new Error(failStart); return args.port; } if (cmd === 'obs_status') return { running: true, port: 5390, clients: 2 }; return null; };
  const settings = { cfg: () => cfg, onChange: f => subs.push(f) };
  const hist = [{ seq: 1, event: { type: 'Notice' } }, { seq: 2, event: { type: 'Notice' } }];
  const wait = () => new Promise(r => setTimeout(r, 15));
  const obs = startObs({ settings, invoke, emit: (n, v) => told.push([n, v]), listen: () => {}, history: () => hist, note: t => notes.push(t), setLater: f => { f(); return 0; }, pollMs: 0, language: () => 'ko-KR' });
  await obs.ready;
  eq(calls, [], 'host: the option is off: nothing is started');
  obs.feed({ seq: 3 }); eq(calls, [], 'host: and no line is given');
  cfg = { ...cfg, obs_enabled: true }; subs.forEach(f => f()); await wait();
  eq(calls.map(c => c[0]), ['obs_start', 'obs_publish', 'obs_publish', 'obs_publish'], 'host: switched on: started, the settings and the lines of the history are given');
  eq([calls[0][1], calls[1][1].kind, calls[2][1].kind, JSON.parse(calls[3][1].json).seq], [{ port: 5390 }, 'config', 'feed', 2], 'host: the port, the config first, then the history in order');
  check(told.at(-1)[0] === 'obs-state' && told.at(-1)[1].running === true && told.at(-1)[1].port === 5390, 'host: the options window is told that it runs');
  check(notes.some(t => /127\.0\.0\.1:5390/.test(t)), 'host: the address is written in the log');
  calls.length = 0; obs.feed({ seq: 4, event: { type: 'LineAdded' } });
  eq([calls[0][0], calls[0][1].kind, JSON.parse(calls[0][1].json).seq], ['obs_publish', 'feed', 4], 'host: a line that goes to the windows goes to the browser source too');
  calls.length = 0; cfg = { ...cfg, font_size: 20 }; subs.forEach(f => f()); await wait();
  eq(calls.map(c => c[1].kind), ['config'], 'host: a change of the look gives the new config (and does not start anything again)');
  eq(JSON.parse(calls[0][1].json).cfg.font_size, 20, 'host: with the new value');
  calls.length = 0; cfg = { ...cfg, bookmarks: [] }; subs.forEach(f => f()); await wait();
  eq(calls, [], 'host: a change that does not touch the look gives nothing');
  calls.length = 0; cfg = { ...cfg, obs_port: 6001 }; subs.forEach(f => f()); await wait();
  eq([calls[0][0], calls[0][1]], ['obs_start', { port: 6001 }], 'host: another port: started again on it');
  calls.length = 0; cfg = { ...cfg, obs_enabled: false }; subs.forEach(f => f()); await wait();
  eq(calls.map(c => c[0]), ['obs_stop'], 'host: switched off: stopped');
  check(told.at(-1)[1].running === false, 'host: and told');
  calls.length = 0; obs.feed({ seq: 9 }); eq(calls, [], 'host: stopped: no line is given');
  failStart = 'the port 6001 is already in use'; cfg = { ...cfg, obs_enabled: true }; subs.forEach(f => f()); await wait();
  check(told.at(-1)[1].running === false && /already in use/.test(told.at(-1)[1].error) && notes.some(t => /could not start/.test(t)), 'host: a port that cannot be used: the reason is told and written');
  eq(DEFAULT_PORT, 5390, 'host: the default port');
}
