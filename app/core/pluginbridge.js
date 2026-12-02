// What a plugin may ask of the program, and the checks on every ask (no window code): the plugin page (a sandboxed frame) sends { method, args } by postMessage, the host (plugin_host.js)
// gives it to the bridge of that plugin, and the answer (or the error) goes back. A call is carried out only when the manifest asked for the permission AND the user allowed it, and every
// call that costs something has a limit. The bridge knows nothing of windows: what really happens (a line in the chat, a request, a file) is given in `hooks`.
//
//   const b = new PluginBridge({ manifest, granted, hooks: { inject(line), fetch(req, hosts), log(text), load(), save(obj) }, options, now })
//   await b.call('chat.inject', { text, sender })      -> value  |  throws PluginError { code: 'denied' | 'limit' | 'args' | 'failed' }
import { effective, netAllowed, optionValues, validHost, webPatterns, hostMatches, openPatterns } from './plugins.js';
import { checkDef, cleanState } from '../widgets/registry.js';
import { cleanSvg, MAX_SVG, MAX_SVG_FILE } from './svg.js';

export class PluginError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

import { cleanLines } from './tooltip.js';

export const LIMITS = {
  injectGapMs: 700, injectQueue: 50, injectText: 500, injectSender: 40,       // lines for the chat go out one by one, at least this far apart; more than the queue holds are dropped (and told)
  fetchGapMs: 1000, fetchQueue: 20, fetchBody: 1_000_000, fetchAnswer: 2_000_000, fetchAnswerMax: 32_000_000, fetchHeaders: 30,       // requests to one host are spaced; they wait their turn in a queue
  storageBytes: 4_000_000, storageKeys: 1000, storageKey: 100,
  fileBytes: 16_000_000, filesTotal: 200_000_000, filesPerSec: 50, filePath: 200, fileList: 2000,          // the files of the plugin's own folder (permission files): one file, the whole folder, calls a second, the length of a path, the names a listing gives
  sessionBytes: 160_000_000, sessionKeys: 50,                                 // the memory shared by the pages of a plugin (cmr.session): never written to the disk, gone when the plugin stops
  logPerMin: 120, logText: 500,
  windowCallsPerMin: 20, hostRequestsPerMin: 10, openUrlPerMin: 10, webOpenPerMin: 30,                               // opening / closing the plugin's windows; asking the user for a host                                                       // opening / closing the plugin's windows
  captureCallsPerMin: 120, captureMaxArea: 2_500_000, captureMaxScale: 3, captureMaxOut: 6_000_000, captureMinSide: 8, chatRecentMax: 100,        // pictures of the game: a part of it only, at most this big, a few a second (one at a time); the lines kept for `chat.recent`
  tooltipPerSec: 10,                                                           // what a plugin shows next to a tooltip of the game: calls a second
  widgets: 8, widgetGapMs: 100,                                                // widgets a plugin may have; its state is passed on at most every 100 ms (the newest wins)
};

// at most `max` things in any window of `ms`
export class Limiter {
  constructor(max, ms, now = () => Date.now()) { this.max = max; this.ms = ms; this.now = now; this.at = []; }
  take() {
    const t = this.now();
    this.at = this.at.filter(x => t - x < this.ms);
    if (this.at.length >= this.max) return false;
    this.at.push(t);
    return true;
  }
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const KEY = /^[A-Za-z0-9_.:-]{1,100}$/;
// the size of a value for the session memory: a text counts its length, other JSON its text; null when it is not JSON (a function, a cycle, undefined ...)
function sizeOfValue(v) {
  if (typeof v === 'string') return v.length;
  if (Array.isArray(v) && v.every(x => typeof x === 'string')) return v.reduce((n, x) => n + x.length, 0);          // (a list of texts: the parts of an auction house)
  try { const t = JSON.stringify(v); return t === undefined ? null : t.length; } catch { return null; }
}

// a path inside the folder of the plugin (what the plugin sends): relative, forward slashes, no "..", nothing the system treats specially. '' = the folder itself (only for a listing).
const bytesOf = s => new TextEncoder().encode(s).length;
export function filePath(p, { allowEmpty = false } = {}) {
  if (typeof p !== 'string') throw new PluginError('args', 'path: a text');
  const t = p.replace(/\/+$/, '');
  if (t === '' && allowEmpty) return '';
  if (t === '' || t.length > LIMITS.filePath) throw new PluginError('args', `path: 1 to ${LIMITS.filePath} characters`);
  if (/[\x00-\x1f\\:<>"|?*]/.test(t) || t.startsWith('/')) throw new PluginError('args', 'path: no drive letters, backslashes or special characters');
  for (const seg of t.split('/')) if (seg === '' || seg === '.' || seg === '..' || /[. ]$/.test(seg)) throw new PluginError('args', 'path: no empty parts, "." or ".." and no part that ends with a dot or space');
  return t;
}
const isManifest = p => p.toLowerCase() === 'plugin.json';

export class PluginBridge {
  constructor({ manifest, granted, hooks, options = {}, now = () => Date.now() }) {
    this.manifest = manifest;
    this.eff = effective(manifest, granted);
    this.manifestPerms = manifest.permissions;
    this.hooks = hooks;
    this.options = optionValues(manifest, options);
    this.now = now;
    this.sleep = hooks.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    this.injectQ = []; this.lastInject = -1e12; this.dropped = 0;       // the lines waiting for their turn, when the last one went out, how many were dropped
    this.hosts = {};                                                    // host -> the time of the next free place for a request
    this.logs = new Limiter(LIMITS.logPerMin, 60_000, now);
    this.windowCalls = new Limiter(LIMITS.windowCallsPerMin, 60_000, now);
    this.hostRequests = new Limiter(LIMITS.hostRequestsPerMin, 60_000, now);
    this.opens = new Limiter(LIMITS.openUrlPerMin, 60_000, now);
    this.webOpens = new Limiter(LIMITS.webOpenPerMin, 60_000, now);
    this.captures = new Limiter(LIMITS.captureCallsPerMin, 60_000, now);
    this.tooltipCalls = new Limiter(LIMITS.tooltipPerSec, 1000, now);
    this.grabChain = Promise.resolve();                                 // the pictures are taken one at a time (a picture costs the game's screen a copy)
    this.data = null;                                   // the storage, read at the first use
    this.fileCalls = new Limiter(LIMITS.filesPerSec, 1000, now);
    this.sizes = null;                                  // path -> bytes of every file of the folder (read at the first write; kept up to date by the writes and removes of this bridge)
    this.session = new Map();                           // key -> { value, size }: the memory shared by the pages of the plugin (the background page and its windows share this bridge), not the disk
    this.widgetIds = new Set();                         // the full ids of the widgets this plugin registered
    this.widgetLast = {}; this.widgetPending = {};     // full id -> when its state went out last / a state that waits for its time
  }

  need(perm) { if (!(perm === 'net' ? this.eff.net.length : perm === 'external' ? this.eff.external.length : this.eff[perm])) throw new PluginError('denied', `the permission "${perm}" is not allowed for this plugin`); }

  fileTake() { if (!this.fileCalls.take()) throw new PluginError('limit', `at most ${LIMITS.filesPerSec} file calls a second`); }
  async fileSizes() {
    if (this.sizes === null) {
      const m = new Map();
      try { for (const [p, n] of await this.hooks.filesWalk()) m.set(p, n); } catch { /* an unreadable folder counts as empty */ }
      this.sizes = m;
    }
    return this.sizes;
  }

  async store() {
    if (this.data === null) {
      let d = null;
      try { d = await this.hooks.load(); } catch { /* an unreadable store starts empty */ }
      this.data = isObj(d) ? d : {};
    }
    return this.data;
  }

  async call(method, args) {
    args = args === undefined ? {} : args;
    if (typeof method === 'string' && method.startsWith('files.') && !isObj(args)) throw new PluginError('args', 'an object is needed');
    switch (method) {
      case 'meta': return { id: this.manifest.id, name: this.manifest.name, version: this.manifest.version, api: this.manifest.api, allowed: this.eff };
      case 'options.get': return structuredClone(this.options);
      case 'options.set': {                                            // (the plugin's own settings: its options page saves them here; the others are told by the host)
        if (!isObj(args)) throw new PluginError('args', 'an object of values is needed');
        const next = optionValues(this.manifest, { ...this.options, ...args });
        this.options = next;
        await this.hooks.setOptions(structuredClone(next));
        return structuredClone(next);
      }
      case 'log': {
        if (!this.logs.take()) return null;                          // (too many: dropped without a word)
        this.hooks.log(String(isObj(args) ? args.text : args).slice(0, LIMITS.logText));
        return null;
      }
      case 'chat.inject': {
        this.need('chat.inject');
        if (!isObj(args) || typeof args.text !== 'string' || !args.text.trim()) throw new PluginError('args', 'text is needed');
        const sender = typeof args.sender === 'string' ? args.sender.trim().slice(0, LIMITS.injectSender) : '';
        // The plugin may call as often as it likes; what is limited is what comes out: the lines wait in a queue and go to the chat one by one (pump). A line that finds the queue
        // full is dropped, and the number of the dropped is told in a line of its own when there is room again (and in the log).
        if (this.injectQ.length >= LIMITS.injectQueue) { if (!this.dropped) this.hooks.log(`too many lines: the queue (${LIMITS.injectQueue}) is full, new lines are dropped`); this.dropped++; return null; }
        // a link in the line (the user clicks it: the page opens in the plugin's web window, or in the browser with target "browser"): an address the permission covers, checked now and again at the click
        let link = null;
        if (args.link !== undefined && args.link !== null) {
          if (!isObj(args.link) || typeof args.link.url !== 'string') throw new PluginError('args', 'link: { url, text?, target? }');
          let lu; try { lu = new URL(args.link.url); } catch { throw new PluginError('args', 'link.url: not an address'); }
          const target = args.link.target === 'browser' ? 'browser' : 'web';
          const patterns = target === 'web' ? webPatterns(this.eff.net, this.eff.web) : openPatterns(this.eff);
          if (lu.protocol !== 'https:' || lu.username || lu.password || !hostMatches(lu.hostname, patterns)) throw new PluginError('denied', `link: this address is not allowed for "${target}" (https and the sites the user allowed${target === 'web' ? ', permission web' : ', permission openUrl'})`);
          link = { url: lu.href, target, text: typeof args.link.text === 'string' ? args.link.text.trim().slice(0, 200) : '' };
        }
        this.injectQ.push({ text: args.text.trim().slice(0, LIMITS.injectText), sender, ...(link ? { link } : {}) });
        this.pump();
        return null;
      }
      case 'tooltip.show': {                                             // the lines next to the tooltip of the game that onShow told about (the id): the program checks them, draws them and places them
        this.need('tooltip');
        if (!isObj(args) || !Number.isInteger(args.id) || args.id < 0) throw new PluginError('args', 'id: the number of the tooltip that was told (tooltip.onShow)');
        if (!this.tooltipCalls.take()) throw new PluginError('limit', `at most ${LIMITS.tooltipPerSec} tooltip calls a second`);
        const r = cleanLines(args.lines);
        if (r.error) throw new PluginError('args', r.error);
        return { shown: !!this.hooks.tooltipShow(args.id, r.lines) };
      }
      case 'tooltip.hide': {
        this.need('tooltip');
        if (!isObj(args) || !Number.isInteger(args.id) || args.id < 0) throw new PluginError('args', 'id: the number of the tooltip that was told (tooltip.onShow)');
        if (!this.tooltipCalls.take()) throw new PluginError('limit', `at most ${LIMITS.tooltipPerSec} tooltip calls a second`);
        this.hooks.tooltipHide(args.id);
        return null;
      }
      case 'chat.recent': {                                              // the last readable lines (to know what was already seen: a line that was read from the screen can be left out when it is among them)
        this.need('chat.read');
        const n = isObj(args) && Number.isInteger(args.count) ? Math.max(1, Math.min(LIMITS.chatRecentMax, args.count)) : 30;
        return this.hooks.chatRecent(n);
      }
      case 'capture.info': {                                             // how big the game's picture is (css pixels do not apply: the pixels of the game window)
        this.need('capture');
        const i = await this.hooks.captureInfo();
        return i ? { width: i.width, height: i.height } : null;
      }
      case 'capture.grab': {
        this.need('capture');
        if (!isObj(args)) throw new PluginError('args', '{ x, y, w, h } of a part of the game window is needed');
        const [x, y, w, h] = ['x', 'y', 'w', 'h'].map(k => args[k]);
        if (![x, y, w, h].every(Number.isInteger)) throw new PluginError('args', 'x, y, w, h: whole numbers (pixels of the game window, from its top left)');
        if (x < 0 || y < 0 || w < LIMITS.captureMinSide || h < LIMITS.captureMinSide) throw new PluginError('args', `x, y are not below 0, w and h are at least ${LIMITS.captureMinSide}`);
        if (w * h > LIMITS.captureMaxArea) throw new PluginError('limit', `the part is too big: at most ${LIMITS.captureMaxArea} pixels (a chat window, not the screen)`);
        const scale = args.scale === undefined ? 1 : args.scale;
        if (!Number.isInteger(scale) || scale < 1 || scale > LIMITS.captureMaxScale) throw new PluginError('args', `scale: 1 to ${LIMITS.captureMaxScale}`);
        if (w * h * scale * scale > LIMITS.captureMaxOut) throw new PluginError('limit', `the picture would be too big (${LIMITS.captureMaxOut} pixels)`);
        const format = args.format === undefined ? 'png' : args.format;
        if (format !== 'png' && format !== 'jpeg') throw new PluginError('args', 'format: "png" or "jpeg"');
        if (!this.captures.take()) throw new PluginError('limit', `at most ${LIMITS.captureCallsPerMin} pictures a minute`);
        const run = this.grabChain.then(async () => {
          try { return await this.hooks.captureGrab({ x, y, w, h, scale, format }); }
          catch (e) { throw new PluginError('failed', String((e && e.message) || e).slice(0, 200)); }
        });
        this.grabChain = run.catch(() => null);
        return run;
      }
      case 'files.read': {                                                // a file of the plugin's own folder -> its text, or null when it is not there
        this.need('files'); const path = filePath(args.path); this.fileTake();
        const t = await this.hooks.filesRead(path);
        return typeof t === 'string' ? t : null;
      }
      case 'files.list': {                                                // the names in a folder of the plugin ('' = its folder; a folder's name ends with "/")
        this.need('files'); const path = filePath(args.path === undefined ? '' : args.path, { allowEmpty: true }); this.fileTake();
        return (await this.hooks.filesList(path)).slice(0, LIMITS.fileList);
      }
      case 'files.write': {                                               // all or nothing; a folder is made when it is needed; not plugin.json (the program reads that one); at most fileBytes a file and filesTotal for the folder
        this.need('files'); const path = filePath(args.path);
        if (isManifest(path)) throw new PluginError('denied', 'plugin.json cannot be written by the plugin');
        if (typeof args.text !== 'string') throw new PluginError('args', 'text: a text');
        const size = bytesOf(args.text);
        if (size > LIMITS.fileBytes) throw new PluginError('limit', `a file holds at most ${LIMITS.fileBytes} bytes`);
        this.fileTake();
        const sizes = await this.fileSizes();
        let total = size - (sizes.get(path) || 0);
        for (const n of sizes.values()) total += n;
        if (total > LIMITS.filesTotal) throw new PluginError('limit', `the folder of the plugin holds at most ${LIMITS.filesTotal} bytes`);
        await this.hooks.filesWrite(path, args.text);
        sizes.set(path, size);
        return null;
      }
      case 'files.remove': {                                              // one file (never a folder); a file that is not there is fine
        this.need('files'); const path = filePath(args.path);
        if (isManifest(path)) throw new PluginError('denied', 'plugin.json cannot be removed by the plugin');
        this.fileTake();
        await this.hooks.filesRemove(path);
        if (this.sizes) this.sizes.delete(path);
        return null;
      }
      case 'storage.get': { this.need('storage'); const d = await this.store(); this.key(args.key); return d[args.key] === undefined ? null : structuredClone(d[args.key]); }
      case 'storage.keys': { this.need('storage'); return Object.keys(await this.store()); }
      case 'storage.set': {
        this.need('storage'); const d = await this.store(); this.key(args.key);
        let text;
        try { text = JSON.stringify(args.value); } catch { text = undefined; }
        if (text === undefined) throw new PluginError('args', 'the value must be something JSON can hold');
        const next = { ...d, [args.key]: JSON.parse(text) };
        if (Object.keys(next).length > LIMITS.storageKeys) throw new PluginError('limit', `at most ${LIMITS.storageKeys} keys`);
        if (JSON.stringify(next).length > LIMITS.storageBytes) throw new PluginError('limit', `the storage is full (${LIMITS.storageBytes} bytes)`);
        this.data = next; await this.hooks.save(next);
        return null;
      }
      case 'session.get': {                                              // (a value is kept as it came: the page that asks gets its own copy through the message)
        this.need('storage'); this.key(args.key);
        const e = this.session.get(args.key);
        return e ? e.value : null;
      }
      case 'session.keys': { this.need('storage'); return [...this.session.keys()]; }
      case 'session.set': {
        this.need('storage'); this.key(args.key);
        const size = sizeOfValue(args.value);
        if (size === null) throw new PluginError('args', 'the value must be something JSON can hold');
        const old = this.session.get(args.key);
        if (!old && this.session.size >= LIMITS.sessionKeys) throw new PluginError('limit', `at most ${LIMITS.sessionKeys} keys in the session memory`);
        let total = size - (old ? old.size : 0);
        for (const e of this.session.values()) total += e.size;
        if (total > LIMITS.sessionBytes) throw new PluginError('limit', `the session memory is full (${LIMITS.sessionBytes} bytes)`);
        this.session.set(args.key, { value: args.value, size });
        return null;
      }
      case 'session.remove': { this.need('storage'); this.key(args.key); this.session.delete(args.key); return null; }
      case 'storage.remove': {
        this.need('storage'); const d = await this.store(); this.key(args.key);
        if (!(args.key in d)) return null;
        const next = { ...d }; delete next[args.key]; this.data = next; await this.hooks.save(next);
        return null;
      }
      case 'windows.open': case 'windows.close': {
        this.need('windows');
        if (!isObj(args) || !(this.manifest.windows || []).some(w => w.id === args.id)) throw new PluginError('args', 'this window is not declared in plugin.json');
        if (!this.windowCalls.take()) throw new PluginError('limit', `at most ${LIMITS.windowCallsPerMin} window calls a minute`);
        await (method === 'windows.open' ? this.hooks.windowOpen(args.id) : this.hooks.windowClose(args.id));
        return null;
      }
      case 'widgets.register': {
        this.need('widgets');
        if (!isObj(args) || typeof args.id !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,47}$/i.test(args.id)) throw new PluginError('args', 'id: a short name (letters, digits, . _ -)');
        const full = this.manifest.id + ':' + args.id;
        if (!this.widgetIds.has(full) && this.widgetIds.size >= LIMITS.widgets) throw new PluginError('limit', `at most ${LIMITS.widgets} widgets`);
        let def;
        try { def = checkDef({ ...args, id: full, owner: this.manifest.id }); } catch (e) { throw new PluginError('args', String(e.message || e)); }
        this.widgetIds.add(full);
        this.hooks.widgetRegister(def);
        return full;
      }
      case 'widgets.update': {
        this.need('widgets');
        const full = isObj(args) && typeof args.id === 'string' ? this.manifest.id + ':' + args.id : '';
        if (!this.widgetIds.has(full)) throw new PluginError('args', 'this widget is not registered by the plugin');
        if (isObj(args.state) && typeof args.state.svg === 'string' && args.state.svg.length > MAX_SVG) throw new PluginError('limit', `svg: at most ${MAX_SVG} characters (a bigger picture: a file of the plugin's folder, "image")`);
        const patch = cleanState(args.state);
        if (patch.image !== undefined) {                                   // a picture from a file of the plugin's folder: read by the program, kept as the SVG text (cleaned)
          const path = patch.image; delete patch.image;
          if (this.hooks.readSvg) { let text; try { text = await this.hooks.readSvg(path); } catch (e) { throw new PluginError('failed', String((e && e.message) || e).slice(0, 200)); } patch.svg = cleanSvg(text, MAX_SVG_FILE); if (!patch.svg) throw new PluginError('args', `${path}: not an SVG that can be shown (or too big: at most ${MAX_SVG_FILE} bytes)`); }
        }
        const t = this.now();
        if (t - (this.widgetLast[full] ?? -1e12) >= LIMITS.widgetGapMs) { this.widgetLast[full] = t; delete this.widgetPending[full]; this.hooks.widgetUpdate(full, patch); }
        else this.widgetPending[full] = { ...(this.widgetPending[full] || {}), ...patch };
        return null;
      }
      case 'widgets.unregister': {
        this.need('widgets');
        const full = isObj(args) && typeof args.id === 'string' ? this.manifest.id + ':' + args.id : '';
        if (this.widgetIds.delete(full)) { delete this.widgetPending[full]; this.hooks.widgetUnregister(full); }
        return null;
      }
      case 'openUrl': {                                                  // an address in the user's own browser: https, a host the user allowed, a few a minute
        this.need('openUrl');
        if (!isObj(args) || typeof args.url !== 'string') throw new PluginError('args', 'url is needed');
        // the hosts the user allowed; with the web permission also the domain of them ("domain") — the same reach the web window has
        const patterns = openPatterns(this.eff);
        let ou = null; try { ou = new URL(args.url); } catch { /* denied below */ }
        if (!ou || ou.protocol !== 'https:' || ou.username || ou.password || !hostMatches(ou.hostname, patterns)) throw new PluginError('denied', 'this address is not allowed (https and a host the user allowed)');
        if (!this.opens.take()) throw new PluginError('limit', `at most ${LIMITS.openUrlPerMin} addresses a minute`);
        try { await this.hooks.openUrl(args.url, patterns); } catch (e) { throw new PluginError('failed', String((e && e.message) || e).slice(0, 200)); }
        return null;
      }
      case 'web.open': {                                                 // the page in a window of the program: https, and a host the web permission covers (see webPatterns)
        this.need('web');
        if (!isObj(args) || typeof args.url !== 'string') throw new PluginError('args', 'url is needed');
        let u;
        try { u = new URL(args.url); } catch { throw new PluginError('args', 'url: not an address'); }
        const patterns = webPatterns(this.eff.net, this.eff.web);
        if (u.protocol !== 'https:' || u.username || u.password || !hostMatches(u.hostname, patterns)) throw new PluginError('denied', 'this address is not allowed (https and a host the user allowed, with its domain when the permission says so)');
        if (!this.webOpens.take()) throw new PluginError('limit', `at most ${LIMITS.webOpenPerMin} web windows a minute`);
        const title = typeof args.title === 'string' ? args.title.slice(0, 80) : '';
        try { await this.hooks.webOpen({ url: u.href, title, mobile: args.mobile !== false }, patterns, openPatterns(this.eff)); } catch (e) { throw new PluginError('failed', String((e && e.message) || e).slice(0, 200)); }
        return null;
      }
      case 'web.close': this.need('web'); await this.hooks.webClose(); return null;
      case 'net.hosts': return [...this.eff.net];
      case 'net.requestHost': {                                         // (netAny) the plugin asks that the user allow a host; the user decides in the plugin tab
        if (!this.eff.netAny) throw new PluginError('denied', 'the plugin may not ask for hosts (permission netAny)');
        const host = isObj(args) && typeof args.host === 'string' ? args.host.trim().toLowerCase() : '';
        if (!validHost(host)) throw new PluginError('args', 'host: an exact host name (no *, port, path, address or local name)');
        if (this.eff.net.includes(host)) return 'allowed';
        if (!this.hostRequests.take()) throw new PluginError('limit', `at most ${LIMITS.hostRequestsPerMin} host requests a minute`);
        try { return await this.hooks.requestHost(host); } catch (e) { throw new PluginError('limit', String((e && e.message) || e).slice(0, 200)); }
      }
      case 'net.fetch': {
        this.need('net');
        if (!isObj(args) || typeof args.url !== 'string') throw new PluginError('args', 'url is needed');
        if (!netAllowed(this.eff, args.url)) throw new PluginError('denied', 'this address is not allowed (https and an exact host the user allowed)');
        const method = String(args.method || 'GET').toUpperCase();
        if (!['GET', 'POST', 'HEAD'].includes(method)) throw new PluginError('args', 'only GET, POST and HEAD');
        const body = args.body === undefined || args.body === null ? undefined : String(args.body);
        if (body !== undefined && body.length > LIMITS.fetchBody) throw new PluginError('limit', 'the request is too big');
        const headers = isObj(args.headers) ? Object.entries(args.headers).slice(0, LIMITS.fetchHeaders).map(([k, v]) => [String(k), String(v)]) : [];
        // the size of the answer (after it is unpacked): 2 MB unless the plugin asks for more with `maxBytes` (at most fetchAnswerMax); it is a limit of the memory, not of what is sent over the line (the answer travels packed)
        const max = Number.isInteger(args.maxBytes) && args.maxBytes > 0 ? Math.min(args.maxBytes, LIMITS.fetchAnswerMax) : LIMITS.fetchAnswer;
        await this.turn(new URL(args.url).hostname.toLowerCase());
        try { return await this.hooks.fetch({ url: args.url, method, headers, body, max }, this.eff.net); }
        catch (e) { throw new PluginError('failed', String((e && e.message) || e).slice(0, 200)); }
      }
      default: throw new PluginError('args', `unknown call "${method}"`);
    }
  }

  // Gives the waiting lines to the chat, at most one in `injectGapMs` (the host calls this often; a new line calls it too). What was dropped is told as a line of its own.
  pump() {
    const t = this.now();
    for (const [full, patch] of Object.entries(this.widgetPending)) if (t - (this.widgetLast[full] ?? -1e12) >= LIMITS.widgetGapMs) { this.widgetLast[full] = t; delete this.widgetPending[full]; this.hooks.widgetUpdate(full, patch); }
    if (t - this.lastInject < LIMITS.injectGapMs) return;
    if (this.dropped && this.injectQ.length < LIMITS.injectQueue) {
      const n = this.dropped; this.dropped = 0; this.lastInject = t;
      this.hooks.inject({ text: `⚠ ${n} lines were left out because the plugin sent too many`, sender: this.manifest.name });
      this.hooks.log(`${n} lines were left out (too many)`);
      return;
    }
    const line = this.injectQ.shift();
    if (!line) return;
    this.lastInject = t;
    this.hooks.inject(line);
  }

  // the user allowed or took away hosts while the plugin runs (the other permissions need a restart)
  setGranted(manifest, granted) { this.eff = effective(manifest, granted); }

  // the plugin is stopped: its widgets are taken away
  shutdown() { for (const full of this.widgetIds) this.hooks.widgetUnregister(full); this.widgetIds.clear(); this.widgetPending = {}; }

  // a place in the line of the requests to one host: they are spaced `fetchGapMs`; the ones that wait are at most `fetchQueue`
  gapOf(host) { const n = this.manifest.rates && this.manifest.rates[host]; return n >= 1 ? Math.round(1000 / Math.min(n, 10)) : LIMITS.fetchGapMs; }
  async turn(host) {
    const gap = this.gapOf(host), t = this.now(), next = Math.max(this.hosts[host] || 0, t);
    if ((next - t) / gap >= LIMITS.fetchQueue) throw new PluginError('limit', `too many requests wait for ${host} (${LIMITS.fetchQueue})`);
    this.hosts[host] = next + gap;
    if (next > t) await this.sleep(next - t);
  }

  key(k) { if (typeof k !== 'string' || !KEY.test(k)) throw new PluginError('args', "a key of letters, digits and . _ : - (at most 100)"); }
}
