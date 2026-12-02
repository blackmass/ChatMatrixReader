// The plugins of the program (the hub runs this): looks in `plugins/` for folders with a plugin.json, keeps what the user decided (config.plugins: enabled, allowed permissions,
// option values), and runs the enabled ones, each in a SANDBOXED FRAME of this page whose address is the plugin's own (cmrplug, src-tauri/src/main.rs serve_plugin) and whose policy lets
// it load only its own files. The frame has no way to the exe; it sends messages and this file answers them through the bridge of that plugin (core/pluginbridge.js), which checks
// the permission and the limits of every call. The look of the plugin tab is the options window's job; this file gives it the state and takes its commands:
//   event 'plugin-state' { plugins: [ { id, ok, errors, warnings, manifest, enabled, running, missing, granted, options, lastError } ] }   (also on 'plugin-hello')
//   event 'plugin-command' { cmd: 'rescan' | 'enable' | 'disable' | 'grant' | 'option' | 'logs', id, ... }  ->  answers: 'plugin-result' { cmd, id, ... }
import { buildRegistry, validDir, missing as missingOf, permsKey, cleanOptionValue, optionValues, validHost, MAX_USER_HOSTS, MAX_REQUESTS } from './core/plugins.js';
import * as winconf from './core/winconf.js';
import { Watchdog, PING_MS } from './core/watchdog.js';
import { PluginBridge, PluginError } from './core/pluginbridge.js';
import { log } from './core/log.js';
import { parseItems, parseDone } from './core/gamedata.js';
import { routePlugin } from './core/actions.js';
import { startTooltips } from './tooltip_host.js';
import * as pluginfiles from './core/pluginfiles.js';
import { tooltipMessage } from './core/tooltip.js';
import { tr } from './core/i18n.js';
import { LIGHT_BLUE, TIP_SEP, plain as plainText } from './core/chattext.js';
import { encodeBGRA } from './imgenc.js';
import { isMac } from './platform.js';
import { createWebHost } from './web_host.js';
import { newWindowPlace } from './core/placer.js';
import { webPatterns, openPatterns, hostMatches } from './core/plugins.js';

const LOG_KEEP = 200;
// what makes a plugin restart when it changes: the permissions (the hosts of netAny are not: they are changed while it runs)
// A request of a plugin looks like one of a browser unless the plugin says otherwise: many sites answer a request without a User-Agent with an empty or blocking page
const DEFAULT_HEADERS = [['User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'],
  ['Accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7'], ['Accept-Language', 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7']];
const withDefaults = headers => { const have = new Set((headers || []).map(([k]) => String(k).toLowerCase())); return [...DEFAULT_HEADERS.filter(([k]) => !have.has(k.toLowerCase())), ...(headers || [])]; };
const restKey = g => JSON.stringify({ ...(g || {}), net: undefined, netAny: undefined });
const SAVE_DELAY_MS = 400;

export function startPlugins({ settings, files, publish, pipeline, invoke, emit, listen, widgets = null, windows = null, capture = null, tips = null, doc = document, win = window }) {
  const registry = new Map();                  // id -> { id, ok, errors, warnings, manifest }
  const running = new Map();                   // id -> { frame, bridge, token, granted, options }
  const logs = new Map();                      // id -> [text]
  const lastError = new Map();
  const dog = new Watchdog();
  const base = isMac ? 'cmrplug://localhost/' : 'http://cmrplug.localhost/';
  const holder = doc.createElement('div'); holder.hidden = true; holder.id = 'plugin-frames'; doc.body.append(holder);

  // Until 3.2.0 the login of a plugin's web window was a setting of the plugin (plugins[id].web.cookies); it is a setting of the window now. What was chosen moves to the window once, and the old value goes.
  function moveWebCookies() {
    const have = Object.entries(entries()).filter(([, e]) => e && typeof e === 'object' && 'web' in e);
    if (!have.length) return;
    let list = settings.cfg().child_windows || [], plugins = { ...entries() }, changed = false;
    for (const [id, e] of have) {
      const w = list.find(c => c.owner === id && c.kind === 'web');
      if (!w && registry.has(id)) { const { web, ...rest } = e; plugins[id] = rest; changed = true; continue; }       // (the plugin is there and has no web window: nothing to keep)
      if (!w) continue;                                                              // (not made yet: it is made with the value, see ensureWindows; or the plugin is away for a moment)
      if (e.web && e.web.cookies) list = list.map(c => (c === w ? { ...c, cookies: true } : c));
      const { web, ...rest } = e; plugins[id] = rest; changed = true;
    }
    if (changed) settings.set({ plugins, child_windows: list });
  }

  const chatLinks = new Map();                 // the id of a link in a chat line -> { owner, url, target } (the window sends the id back when the user clicks it)
  let linkSeq = 0;
  const svgCache = new Map();                  // 'plugin/path' -> the text of an .svg file the plugin asked for
  const entries = () => (settings.cfg().plugins && typeof settings.cfg().plugins === 'object' ? settings.cfg().plugins : {});
  const entry = id => ({ enabled: false, granted: {}, options: {}, ...(entries()[id] || {}) });
  const patchEntry = (id, patch) => settings.set({ plugins: { ...entries(), [id]: { ...entry(id), ...patch } } });

  const note = (id, text) => {
    const a = logs.get(id) || []; a.push(text); if (a.length > LOG_KEEP) a.shift(); logs.set(id, a);
    log.info(`플러그인 ${id}: ${text}`);
  };
  const fail = (id, text) => { lastError.set(id, text); note(id, '⚠ ' + text); publishState(); };

  function summary(id) {
    const r = registry.get(id), e = entry(id);
    return { id, dir: r ? r.dir || id : '', ok: !!(r && r.ok), errors: r ? r.errors : [], warnings: r ? r.warnings : [], manifest: r ? r.manifest : null, enabled: !!e.enabled, running: running.has(id),
      missing: r && r.ok ? missingOf(r.manifest, e.granted) : [], granted: e.granted || {}, gone: !registry.has(id), requested: Array.isArray(e.requested) ? e.requested : [], web: { cookies: !!(webEntry(id) || {}).cookies }, webOpen: web.isOpen(id), options: r && r.ok ? optionValues(r.manifest, e.options) : (e.options || {}), lastError: lastError.get(id) || '',
      review: !!(r && r.ok && e.asked !== permsKey(r.manifest)) };       // review: nobody has decided about what it asks for yet (shown quietly in the plugin tab; the user is asked only when they turn the plugin on)
  }
  const dirOf = id => (registry.get(id) || {}).dir || id;                  // (the folder of a plugin: its files, its pages)
  const allIds = () => [...new Set([...registry.keys(), ...Object.keys(entries())])].sort();
  const publishState = () => emit('plugin-state', { plugins: allIds().map(summary) });

  // ---- the folders
  // Every folder of plugins/ is looked at: the id of a plugin is the one in its plugin.json (the name of the folder is the user's own); the same id in two folders: neither runs (core/plugins.js buildRegistry)
  async function scan() {
    const read = [];
    let names = [];
    try { names = await files.list('plugins'); } catch { /* no plugins folder */ }
    for (const n of names) {
      if (!n.endsWith('/')) continue;
      const dir = n.slice(0, -1);
      let text = null;
      if (validDir(dir)) { try { text = await files.read(`plugins/${dir}/plugin.json`); } catch { /* unreadable */ } }
      read.push({ dir, text });
    }
    registry.clear(); for (const [k, v] of buildRegistry(read)) registry.set(k, v);
    pruneWindows();
    moveWebCookies();
    await reconcile();
    publishState();
  }

  // ---- running
  const post = { send: (frame, msg) => { try { frame.contentWindow.postMessage(msg, '*'); } catch { /* the frame is gone */ } } };          // (the tests replace `send`)
  const sendTo = (frame, msg) => post.send(frame, msg);
  const storePath = id => pluginfiles.storePath(dirOf(id));
  const oldStorePath = id => pluginfiles.oldStorePath(id);

  // ---- the chat for the plugins that may read it (permission chat.read): the lines the program read, the notices that a line could not be read, and that the restriction is over. They are only watched here (the
  // pipeline goes its own way). What a plugin gets is plain: { kind: 'line', channel, sender, text } | { kind: 'restricted', channel } | { kind: 'over' }; its own lines ("!PLG") and the commands are not told.
  const recent = [];                                                      // the last lines, for `chat.recent` (a plugin that starts later asks what was said before)
  const RECENT_KEEP = 100;
  const chatEvent = line => {
    if (!line || typeof line.channel !== 'string') return null;
    if (line.text === '[restricted]') return { kind: 'restricted', channel: line.channel };
    if (line.channel === '@RS') return { kind: 'over' };
    if (line.channel.startsWith('!') || line.channel.startsWith('@') || typeof line.text !== 'string') return null;
    return { kind: 'line', channel: line.channel, sender: String(line.sender || '').slice(0, 40), text: plainText(line.text).slice(0, 500) };
  };
  // item data that the addon sends for a request file (permission gamedata): "@IR" rows and "@RD" the end; the lines are commands, the plugins that may have them get them parsed (core/gamedata.js)
  const gameEvent = line => {
    if (!line || (line.channel !== '@IR' && line.channel !== '@RD')) return null;
    if (line.channel === '@IR') { const v = parseItems(line.sender, line.text); return v ? { kind: 'items', ...v } : null; }
    const v = parseDone(line.sender, line.text);
    return v ? { kind: 'done', ...v } : null;
  };
  if (pipeline && typeof pipeline.observe === 'function') pipeline.observe(line => {
    const ge = gameEvent(line);
    if (ge) { for (const run of running.values()) if (run.bridge.eff.gamedata) sendTo(run.frame, { cmr: 1, event: 'gamedata', value: ge }); return; }
    const ev = chatEvent(line);
    if (!ev) return;
    if (ev.kind === 'line') { recent.push({ channel: ev.channel, sender: ev.sender, text: ev.text }); if (recent.length > RECENT_KEEP) recent.shift(); }
    for (const run of running.values()) if (run.bridge.eff['chat.read']) sendTo(run.frame, { cmr: 1, event: 'chat', value: ev });
  });

  // the item tooltips of the game (the feed of tip_host.js) for the plugins that may see them (permission tooltip), and what they add next to them (tooltip_host.js, core/tooltip.js)
  const tooltips = tips && tips.feed ? startTooltips({ feed: tips.feed, capture: capture || { game: null }, emit, notify: (kind, value) => { let n = 0; for (const run of running.values()) if (run.bridge.eff.tooltip) { sendTo(run.frame, tooltipMessage(kind, value)); n++; } if (kind === 'show' && value.kind === 'item') log.info(`툴팁 알림: 아이템 ${value.item.id} → 플러그인 ${n}개 (권한이 허용된 실행 중인 것)`); return n; } }) : null;
  // the tooltip of an item link in a translation window (it has the name only): the window asks, the plugins add their lines, the html goes back to the window that asked (core/tooltip.js askLink)
  listen('link-tip-ask', ev => {
    const { token, name } = ev.payload || {};
    if (typeof token !== 'string' || typeof name !== 'string' || !name) return;
    const reply = html => emit('link-tip-reply', { token, html });
    if (tooltips) tooltips.hub.askLink(name, reply); else reply('');
  });

  function hooksFor(id, manifest) {
    let saveTimer = 0, pending = null;
    const flush = async () => { saveTimer = 0; if (pending === null) return; const o = pending; pending = null; try { await files.write(storePath(id), JSON.stringify(o)); } catch (e) { fail(id, 'the storage could not be saved: ' + e); } };
    return {
      inject: ({ text, sender, link }) => {
        // The control characters of the chat markers are the program's own: a plugin cannot forge an item link with them. A link: the words (link.text, else the whole text) become a marker that the window
        // draws as a link (light blue, underlined) with a tip; what the window sends back when it is clicked is `id`, and what that id stands for is kept here.
        const safe = String(text).replace(/[\x01-\x08\x0b\x0c]/g, '');
        let body = safe, linkId = 0;
        if (link) {
          const label = link.text && safe.includes(link.text.replace(/[\x01-\x08\x0b\x0c]/g, '')) ? link.text.replace(/[\x01-\x08\x0b\x0c]/g, '') : safe;
          linkId = ++linkSeq;
          chatLinks.set(String(linkId), { owner: id, url: link.url, target: link.target });
          if (chatLinks.size > 500) chatLinks.delete(chatLinks.keys().next().value);
          const mark = '\x02' + String.fromCharCode(48 + LIGHT_BLUE) + '[' + label + ']' + TIP_SEP + (link.target === 'browser' ? tr('클릭하면 브라우저로 엽니다') : tr('클릭하면 웹 창으로 엽니다')) + '\x03';
          body = label === safe ? mark : safe.replace(label, () => mark);
        }
        return publish(pipeline.onLine({ channel: '!PLG', id: 0, sender: sender || manifest.name, text: body, cls: '', base: -1, ...(linkId ? { link: String(linkId) } : {}) }));
      },
      fetch: async (r, hosts) => invoke('plugin_fetch', { url: r.url, method: r.method, headers: withDefaults(r.headers), body: r.body, hosts, maxBytes: r.max }),
      log: text => note(id, text),
      chatRecent: n => recent.slice(-n),
      tooltipShow: (tid, lines) => !!(tooltips && tooltips.hub.setBlock(id, manifest.name, tid, lines)),
      tooltipHide: tid => { if (tooltips) tooltips.hub.clearBlock(id, tid); },
      captureInfo: async () => (capture ? capture.clientSize() : null),
      captureGrab: async ({ x, y, w, h, scale, format }) => {          // a part of the game window as a picture file (the way the screen is read now: the window of the game, or the screen)
        if (!capture) throw new Error('the reading of the screen is not there');
        return encodeBGRA(await capture.grabClient(x, y, w, h), { scale, format });
      },
      requestHost: async host => {                                    // (netAny) the plugin asks for a host: it waits in the list of the plugin tab for the user
        const e = entry(id), have = Array.isArray(e.requested) ? e.requested : [];
        if ((e.granted && e.granted.net || []).includes(host)) return 'allowed';
        if (have.includes(host)) return 'pending';
        if (have.length >= MAX_REQUESTS) throw new Error(`too many hosts wait for the user (${MAX_REQUESTS})`);
        patchEntry(id, { requested: [...have, host] });
        note(id, `asked for the host: ${host}`);
        return 'pending';
      },
      openUrl: async (url, hosts) => { await invoke('plugin_open_url', { url, hosts }); note(id, 'opened in the browser: ' + url); },
      webOpen: async (req, patterns, openAllow) => { await ensureWindows(id); return web.open(id, req, patterns, openAllow); },
      webClose: () => web.close(id),
      windowOpen: async name => { await ensureWindows(id); const c = windowEntry(id, name); if (c && windows) windows.openWindow(c.id); },
      windowClose: async name => { const c = windowEntry(id, name); if (c && windows) windows.closeWindow(c.id); },
      widgetRegister: def => { if (!widgets) throw new Error('the widgets of the program are not there'); widgets.registerDef(def); note(id, `widget registered: ${def.id}`); },
      readSvg: async path => {                                            // a .svg file of the plugin's folder (kept until the plugin is stopped)
        const key = id + '/' + path; if (svgCache.has(key)) return svgCache.get(key);
        const text = await files.read(`plugins/${dirOf(id)}/${path}`);
        if (text === null || text === undefined) throw new Error(`${path}: no such file`);
        svgCache.set(key, text); return text;
      },
      widgetUpdate: (wid, patch) => { if (widgets) widgets.publish(wid, patch); },
      widgetUnregister: wid => { if (widgets) widgets.unregisterDef(wid); },
      load: () => pluginfiles.loadStorage(files, dirOf(id), id, text => note(id, text)),
      ...pluginfiles.fileHooks(files, () => dirOf(id)),
      save: async o => { pending = o; if (!saveTimer) saveTimer = setTimeout(flush, SAVE_DELAY_MS); },
      flush,
    };
  }

  const web = createWebHost({ getEntry: entry, getConf: id => webEntry(id), patchConf: (id, patch) => { const c = webEntry(id); if (c) settings.set({ child_windows: (settings.cfg().child_windows || []).map(x => (x === c || x.id === c.id ? { ...x, ...patch } : x)) }); }, invoke, note, place: (w, h, top) => newWindowPlace({ invoke, cfg: settings.cfg }, w, h, top), getRender: () => settings.cfg().web_render || 'auto', emit, listen });

  // One bridge for a plugin (its background page and its options page in the options window share it: one storage, one set of limits); a new one when the allowed permissions change
  const bridges = new Map();                   // id -> { key, bridge, hooks }
  function getBridge(id) {
    const r = registry.get(id), e = entry(id), key = restKey(e.granted);
    let b = bridges.get(id);
    if (!b || b.key !== key || b.manifest !== r.manifest) {
      if (b) b.bridge.shutdown();                                         // (the old one's widgets go; the plugin is restarted and registers them again)
      const hooks = hooksFor(id, r.manifest);
      hooks.setOptions = async o => patchEntry(id, { options: o });
      b = { key, manifest: r.manifest, hooks, bridge: new PluginBridge({ manifest: r.manifest, granted: e.granted, hooks, options: e.options }) };
      bridges.set(id, b);
    } else b.bridge.setGranted(r.manifest, e.granted);                  // (the hosts the user allows or takes away: no restart)
    return b;
  }

  // ---- the windows of a plugin: made in the list of windows (child_windows) when the plugin is on and allowed to have them; the plugin opens and closes them
  const webEntry = id => (settings.cfg().child_windows || []).find(c => c.owner === id && c.kind === 'web');
  const windowEntry = (id, name) => (settings.cfg().child_windows || []).find(c => c.owner === id && c.owner_win === name);
  const windowAllowed = (id, name) => { const run = running.get(id), r = registry.get(id); return !!(run && r && r.ok && run.bridge.eff.windows && (r.manifest.windows || []).some(w => w.id === name)); };
  async function ensureWindows(id) {
    const r = registry.get(id), run = running.get(id);
    if (!r || !r.ok || !run) return;
    let list = settings.cfg().child_windows || [], changed = false;
    if (run.bridge.eff.web && !webEntry(id)) {                          // the web window has its entry too (Options > Window): a fixed name; what the user chooses there is used when the plugin opens it
      list = [...list, { ...winconf.newConf(winconf.nextId(list), []), owner: id, owner_win: 'web', kind: 'web', name: r.manifest.name + " · " + "웹 창", open_mode: 'never', geometry: '360x640', topmost: true, cookies: !!(entry(id).web && entry(id).web.cookies) }];
      changed = true;
    }
    if (!run.bridge.eff.windows) { if (changed) { settings.set({ child_windows: list }); moveWebCookies(); } return; }
    for (const w of r.manifest.windows || []) {
      if (list.some(c => c.owner === id && c.owner_win === w.id)) continue;
      const wid = winconf.nextId(list);
      list = [...list, { ...winconf.newConf(wid, []), owner: id, owner_win: w.id, kind: 'page', page: w.page, name: w.title, open_mode: 'never', geometry: `${w.width}x${w.height}` }];
      changed = true;
    }
    if (changed) { settings.set({ child_windows: list }); moveWebCookies(); }
  }

  // The windows of a plugin that the plugin does not have any more (it was changed: a window it declared is gone, it does not ask for the web window now) leave the list of windows.
  // A plugin that is not found at all keeps its entries: its folder may only be away for a moment (the user can clear it by hand, "forget")
  function pruneWindows() {
    const list = settings.cfg().child_windows || [];
    const stale = c => {
      if (!c.owner) return false;
      const r = registry.get(c.owner);
      if (!r || !r.ok) return false;
      return c.kind === 'page' ? !(r.manifest.windows || []).some(w => w.id === c.owner_win) : c.kind === 'web' ? !r.manifest.permissions.web : false;
    };
    if (list.some(stale)) settings.set({ child_windows: winconf.without(list, list.filter(stale).map(c => c.id)) });
  }

  async function startOne(id) {
    const r = registry.get(id), e = entry(id);
    if (!r || !r.ok || running.has(id)) return;
    let token;
    const external = getBridge(id).bridge.eff.external;                    // (the hosts whose scripts the plugin's pages may run: the policy of the pages is made from them)
    try { token = await invoke('plugin_token', { id, dir: dirOf(id), renew: true, external }); } catch (err) { fail(id, 'could not start: ' + err); return; }
    const { bridge, hooks } = getBridge(id);
    const frame = doc.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');                       // (no same-origin: the page has no origin of its own, the program cannot be reached from it)
    frame.dataset.plugin = id;
    frame.src = base + token + '/' + r.manifest.main;
    dog.start(id, Date.now());
    running.set(id, { frame, bridge, hooks, token, granted: restKey(e.granted), options: JSON.stringify(e.options || {}) });
    lastError.delete(id);
    holder.append(frame);
    note(id, `started (${r.manifest.version})`);
    await ensureWindows(id);
    if (windows) windows.sync();
    publishState();
  }

  async function stopOne(id, why = 'stopped') {
    if (tooltips) tooltips.hub.forget(id);                                  // (what it added next to a tooltip goes with it)
    const run = running.get(id);
    if (!run) return;
    running.delete(id); dog.forget(id);
    for (const k of [...svgCache.keys()]) if (k.startsWith(id + '/')) svgCache.delete(k);
    run.bridge.shutdown();
    await web.close(id);                                                   // (its web window goes with it)
    try { await run.hooks.flush(); } catch { /* reported */ }
    run.frame.remove();
    invoke('plugin_forget', { id }).catch(() => {});
    note(id, why);
    if (windows) windows.sync();                                           // (its windows close)
    publishState();
  }

  async function reconcile() {
    for (const [id, b] of bridges) { const r = registry.get(id); if (r && r.ok) b.bridge.options = optionValues(r.manifest, entry(id).options); }      // (also for a plugin that is not running: its options page)
    for (const id of [...running.keys()]) {
      const r = registry.get(id), e = entry(id), run = running.get(id);
      if (!r || !r.ok || !e.enabled) { await stopOne(id); continue; }
      if (restKey(e.granted) !== run.granted) { await stopOne(id, 'restarted: the allowed permissions changed'); continue; }
      const hosts = JSON.stringify(run.bridge.eff.net);
      run.bridge.setGranted(r.manifest, e.granted);
      if (JSON.stringify(run.bridge.eff.net) !== hosts) web.allow(id, webPatterns(run.bridge.eff.net, run.bridge.eff.web), openPatterns(run.bridge.eff));      // (a host taken away: the web window may not go there any more)
      if (JSON.stringify(run.bridge.eff.net) !== hosts) sendTo(run.frame, { cmr: 1, event: 'hosts', value: run.bridge.eff.net });       // (the plugin is told: it may fetch now)
      if (JSON.stringify(e.options || {}) !== run.options) {                // (the options changed: the plugin is told; it keeps running)
        run.options = JSON.stringify(e.options || {});
        run.bridge.options = optionValues(r.manifest, e.options);
        sendTo(run.frame, { cmr: 1, event: 'options', value: run.bridge.options });
      }
    }
    for (const [id, r] of registry) if (r.ok && entry(id).enabled && !running.has(id)) await startOne(id);
  }

  // ---- what the frames say
  win.addEventListener('message', async ev => {
    const run = [...running.values()].find(x => x.frame.contentWindow && x.frame.contentWindow === ev.source);
    if (!run) return;
    const m = ev.data;
    if (!m || m.cmr !== 1) return;
    const id = run.frame.dataset.plugin;
    if (m.event === 'hello') { sendTo(run.frame, { cmr: 1, event: 'options', value: run.bridge.options }); return; }
    if (m.event === 'pong') { dog.pong(id, Date.now()); return; }
    if (m.event === 'error') { fail(id, 'page error: ' + String(m.value).slice(0, 300)); return; }
    if (typeof m.id !== 'number' || typeof m.method !== 'string') return;
    try { sendTo(run.frame, { cmr: 1, id: m.id, ok: true, value: await run.bridge.call(m.method, m.args) }); }
    catch (err) {
      const code = err instanceof PluginError ? err.code : 'failed';
      if (code === 'denied' || code === 'limit') note(id, `refused ${m.method}: ${err.message}`);
      else if (code === 'failed') note(id, `⚠ ${m.method} failed: ${String((err && err.message) || err).slice(0, 200)}`);
      sendTo(run.frame, { cmr: 1, id: m.id, ok: false, error: { code, message: String((err && err.message) || err).slice(0, 300) } });
    }
  });

  // ---- the pages of a plugin that are shown in the program's own windows: its options page (in the options window, from 'opt:...') and the page of its windows (from 'win:...').
  // Their calls come here by events and the same bridge answers; a window page is served only while the plugin runs and may have that window.
  listen('plugin-page', async ev => {
    const { from, owner, name } = ev.payload || {};
    const reply = token => emit('plugin-page-reply', { from, token });
    if (!windowAllowed(owner, name)) return reply('');
    try { reply(await invoke('plugin_token', { id: owner, dir: dirOf(owner) })); } catch { reply(''); }
  });
  listen('plugin-ui', async ev => {
    const { id, from, seq, method, args, name } = ev.payload || {};
    const r = registry.get(id);
    const reply = body => emit('plugin-ui-reply', { id, from, seq, ...body });
    const fromWindow = typeof from === 'string' && from.startsWith('win:');
    if (!r || !r.ok || typeof seq !== 'number' || typeof method !== 'string' || (fromWindow && !windowAllowed(id, name))) return reply({ ok: false, error: { code: 'failed', message: 'no such plugin' } });
    try { reply({ ok: true, value: await getBridge(id).bridge.call(method, args) }); }
    catch (err) { reply({ ok: false, error: { code: err instanceof PluginError ? err.code : 'failed', message: String((err && err.message) || err).slice(0, 300) } }); }
  });

  // ---- what the options window asks
  listen('plugin-hello', () => publishState());
  listen('plugin-command', async ev => {
    const { cmd, id } = ev.payload || {};
    const reply = extra => emit('plugin-result', { cmd, id, ...extra });
    try {
      if (cmd === 'rescan') { await scan(); return reply({}); }
      const seen = () => { const r = registry.get(id); return r && r.ok ? { asked: permsKey(r.manifest) } : {}; };       // (the user has dealt with it by hand: it need not be asked again)
      if (cmd === 'seen') { if (registry.get(id) && registry.get(id).ok) patchEntry(id, seen()); return reply({}); }          // (the user opened its details: it is not new any more; nothing else changes)
      if (cmd === 'enable' || cmd === 'disable') { patchEntry(id, { enabled: cmd === 'enable', ...seen() }); return reply({}); }
      if (cmd === 'grant') { patchEntry(id, { granted: ev.payload.granted || {}, ...seen() }); return reply({}); }
      if (cmd === 'option') {
        const def = (registry.get(id) && registry.get(id).manifest ? registry.get(id).manifest.options : []).find(o => o.key === ev.payload.key);
        if (!def) return reply({ error: 'no such option' });
        patchEntry(id, { options: { ...entry(id).options, [def.key]: cleanOptionValue(def, ev.payload.value) } });
        return reply({});
      }
      if (cmd === 'review') {                                              // the answer of the user to "this plugin asks for ..." (granted: what was allowed, enable: turn it on)
        const r = registry.get(id);
        if (!r || !r.ok) return reply({ error: 'no such plugin' });
        patchEntry(id, { asked: permsKey(r.manifest), granted: ev.payload.granted || {}, enabled: !!ev.payload.enable });
        return reply({});
      }
      if (cmd === 'grantHost' || cmd === 'denyHost' || cmd === 'removeHost') {                  // (netAny: the answer of the user to a host the plugin asked for, or a host taken away)
        const r = registry.get(id), e = entry(id), host = String(ev.payload.host || '').toLowerCase();
        if (!r || !r.ok || !r.manifest.permissions.netAny || !validHost(host)) return reply({ error: 'not possible' });
        const net = Array.isArray(e.granted && e.granted.net) ? e.granted.net : [], requested = (Array.isArray(e.requested) ? e.requested : []).filter(h => h !== host);
        if (cmd === 'grantHost') {
          const user = net.filter(h => !r.manifest.permissions.net.includes(h));
          if (!net.includes(host) && user.length >= MAX_USER_HOSTS) return reply({ error: `at most ${MAX_USER_HOSTS} hosts` });
          patchEntry(id, { granted: { ...(e.granted || {}), net: [...new Set([...net, host])] }, requested });
        } else if (cmd === 'removeHost') patchEntry(id, { granted: { ...(e.granted || {}), net: net.filter(h => h !== host) } });
        else patchEntry(id, { requested });
        return reply({});
      }
      if (cmd === 'webClear') {                                            // the login the web window of this plugin kept: of the open window, or the folder of a closed one
        if (web.isOpen(id)) await web.clearData(id); else await invoke('web_forget', { key: id }).catch(() => {});
        note(id, 'cookies and stored data of the web window cleared'); return reply({});
      }
      if (cmd === 'forget') {                                              // the settings, windows and stored data of a plugin whose folder is not there (the user asked)
        if (registry.has(id)) return reply({ error: 'the plugin is there' });
        const rest = { ...entries() }; delete rest[id];
        bridges.delete(id);
        settings.set({ plugins: rest, child_windows: winconf.without(settings.cfg().child_windows || [], (settings.cfg().child_windows || []).filter(c => c.owner === id).map(c => c.id)) });
        await files.remove(oldStorePath(id)).catch(() => {});
        await invoke('web_forget', { key: id }).catch(() => {});                 // (the login its web window kept)
        publishState();
        return reply({});
      }
      if (cmd === 'logs') return reply({ lines: logs.get(id) || [] });
    } catch (err) { reply({ error: String((err && err.message) || err) }); }
  });
  settings.onChange(() => { reconcile().then(publishState); });

  // the pages are asked "are you there?"; one that does not answer is started again (or stopped when it keeps happening)
  setInterval(async () => {
    if (!api.watch) return;
    for (const [id, run] of [...running]) {
      sendTo(run.frame, { cmr: 1, event: 'ping' });
      const verdict = dog.check(id, Date.now());
      if (verdict === 'restart') { note(id, '⚠ the plugin did not answer: it is started again'); await stopOne(id, 'stopped: no answer'); await startOne(id); }
      else if (verdict === 'stop') { fail(id, 'the plugin stops answering again and again: it was stopped (turn it on again when it is mended)'); await stopOne(id, 'stopped: no answer, too often'); patchEntry(id, { enabled: false }); }
    }
  }, PING_MS);
  setInterval(() => { for (const b of bridges.values()) b.bridge.pump(); }, 150);       // (the lines of the plugins wait in a queue and go out one by one: core/pluginbridge.js)

  // the user clicked a link that a plugin put in a line: opened in the web window of that plugin (or in the browser), only while the plugin runs and the address is still allowed
  listen('chat-link', async ev => {
    const l = chatLinks.get(String(ev.payload && ev.payload.id)), run = l && running.get(l.owner);
    if (!l || !run) return;
    const eff = run.bridge.eff, patterns = l.target === 'browser' ? openPatterns(eff) : webPatterns(eff.net, eff.web);
    let u; try { u = new URL(l.url); } catch { return; }
    if (u.protocol !== 'https:' || !hostMatches(u.hostname, patterns)) { note(l.owner, 'link refused (not allowed now): ' + l.url); return; }
    try {
      if (l.target === 'browser') { await invoke('plugin_open_url', { url: l.url, hosts: patterns }); note(l.owner, 'opened in the browser: ' + l.url); }
      else { await ensureWindows(l.owner); await web.open(l.owner, { url: l.url, title: '', mobile: true }, patterns, openPatterns(eff)); }
    } catch (e) { note(l.owner, 'link failed: ' + ((e && e.message) || e)); }
  });
  if (widgets) widgets.onAction = a => {                                  // a click / a menu item of a widget: the plugin that owns it is told (only a widget it registered)
    const owner = String(a.id).split(':')[0], run = running.get(owner);
    if (!run || !run.bridge.widgetIds.has(a.id) || (a.type !== 'click' && a.type !== 'menu')) return;
    sendTo(run.frame, { cmr: 1, event: 'widget', value: { id: a.id.slice(owner.length + 1), type: a.type, ...(a.type === 'menu' ? { item: String(a.item || '').slice(0, 24) } : { button: 'left' }) } });
  };
  // an action that the user asked for in the game (/cm request <alias> <action> [value], see core/actions.js): only a plugin that is on, declared the action and was allowed "actions" is told
  // -> { ok: true, name } | { error: 'no_plugin' | 'ambiguous' | 'off' | 'not_allowed' | 'no_action', name? }
  const runAction = (target, action, value) => {
    const list = [...registry.values()].filter(r => r.ok && r.manifest && r.manifest.alias).map(r => {
      const run = running.get(r.id);
      return { id: r.id, name: r.manifest.name, alias: r.manifest.alias, actions: r.manifest.actions.map(a => a.id), enabled: !!entry(r.id).enabled, running: !!run, allowed: !!(run && run.bridge.eff.actions) };
    });
    const hit = routePlugin(list, target, action);
    if (hit.error) return hit;
    const run = running.get(hit.id);
    sendTo(run.frame, { cmr: 1, event: 'action', value: { action, value: String(value || '').slice(0, 200) } });
    note(hit.id, `action: ${action}${value ? ' ' + String(value).slice(0, 60) : ''}`);
    return { ok: true, name: hit.name };
  };
  const api = { watch: true, dog, windowAllowed, runAction, scan, list: () => allIds().map(summary), registry, running, logs, stop: stopOne, post };
  scan();
  return api;
}
