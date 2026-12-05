// The broadcast output (the hub runs this; core/obsconfig.js, obslib.rs, app/obs.html, docs/HANDOFF.md 4-0dh): while the option "방송 출력" is on, a web server on 127.0.0.1 (the exe) gives the text of a translation window to
// the browser source of OBS. This keeps it started and stopped as the options say, gives it the lines that go to the windows ('feed' events, the same ones) and the settings that decide how they look, and tells the
// options window how it is going ('obs-state').
import { obsConfig } from './core/obsconfig.js';
import { currentLanguage } from './core/i18n.js';

export const DEFAULT_PORT = 5390;

// history(): the items that the windows were given lately ({ seq, event }), for a page that opens later
export function startObs({ settings, invoke, emit, listen, history = () => [], note = () => {}, setLater = setTimeout, language = () => currentLanguage(), pollMs = 3000, setTimer = setInterval }) {
  let running = false, port = 0, error = '', lastConfig = '', clients = 0, working = Promise.resolve(), timer = 0;
  const state = () => ({ running, port, error, clients });
  const tell = () => { try { emit('obs-state', state()); } catch { /* no window to tell */ } };
  const send = (kind, json) => invoke('obs_publish', { kind, json }).catch(() => {});
  const pushConfig = () => {
    if (!running) return;
    const json = JSON.stringify(obsConfig(settings.cfg(), language()));
    if (json === lastConfig) return;
    lastConfig = json; send('config', json);
  };
  async function sync() {
    const cfg = settings.cfg(), want = cfg.obs_enabled === true, wantPort = Number(cfg.obs_port) || DEFAULT_PORT;
    if (want && (!running || port !== wantPort)) {
      try {
        port = await invoke('obs_start', { port: wantPort }); running = true; error = ''; lastConfig = '';
        note(`broadcast output: http://127.0.0.1:${port}/?win=1`);
        pushConfig();
        for (const item of history()) send('feed', JSON.stringify(item));          // (what the windows have: a page that opens now gets it)
        if (!timer && pollMs > 0) timer = setTimer(poll, pollMs);
      } catch (e) { running = false; port = 0; error = String((e && e.message) || e); note('broadcast output could not start: ' + error); }
    } else if (!want && running) {
      try { await invoke('obs_stop'); } catch { /* it is gone anyway */ }
      running = false; port = 0; clients = 0; error = ''; lastConfig = '';
      if (timer) { clearInterval(timer); timer = 0; }
    } else if (!want) error = '';
    tell();
  }
  async function poll() { if (!running) return; try { const s = await invoke('obs_status'); if (s && s.clients !== clients) { clients = s.clients | 0; tell(); } } catch { /* the next time */ } }
  const run = () => { working = working.then(sync).then(pushConfig).catch(() => {}); return working; };
  let pending = 0;
  settings.onChange(() => { if (pending) return; pending = setLater(() => { pending = 0; run(); }, 150); });          // (the options change in steps: one look afterwards)
  listen('obs-hello', tell);
  const first = run();
  return { state, feed: item => { if (running) send('feed', JSON.stringify(item)); }, ready: first, sync: run };
}
