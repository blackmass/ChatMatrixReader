// The page of the broadcast output (docs/HANDOFF.md 4-0dh): http://127.0.0.1:<port>/?win=<number> shows the text of that translation window - the same lines, the same look - for the browser source of OBS. It is the
// code of the window itself (ChatView, WindowFeed, the settings of winconf.js) fed by the events of the program (Server-Sent Events from the exe, obslib.rs): `config` (the settings that decide the look and the lines),
// `feed` (the lines, the same events that the windows get) and `reset` (a new connection: everything starts again). No bar, no mouse, no blur, the ground is transparent.
import { ChatView, lookFrom } from './chatview.js';
import { WindowFeed } from './core/windowfeed.js';
import * as winconf from './core/winconf.js';
import { parseLocale, setTable, DEFAULT_LANG } from './core/i18n.js';
import { familyFromSfnt, repairedLoca, cleanFont } from './core/sfnt.js';

const MAIN = 1;
const param = Number(new URLSearchParams(location.search).get('win'));
const win = Number.isInteger(param) && param >= 1 ? param : MAIN;
document.title = `ChatMatrixReader - ${win}`;

let cfg = null, feed = null, view = null, lastSeq = 0, lang = '';
const waiting = [];                                        // lines that came before the first config

// ---- the settings: the same questions as a window of the program asks (pane.js optOf / opt)
const confOf = id => (id === MAIN ? null : cfg.child_windows.find(c => c.id === id) || winconf.newConf(id, [...winconf.KNOWN, winconf.ETC]));
const optOf = (id, key, d) => (id === MAIN ? (cfg[winconf.MAIN_KEY[key] || key] ?? d) : winconf.opt(confOf(id), cfg, key, d));
// (a window that is a tab of another one has the settings of the window from the other one: winconf.HOST_KEYS)
const opt = (key, d) => { const host = win === MAIN ? 0 : winconf.dockHost(cfg.child_windows, win); return winconf.HOST_KEYS.has(key) && host ? optOf(host, key, d) : optOf(win, key, d); };

function update() {
  if (!feed) {
    view = new ChatView(document.getElementById('lines'));
    feed = new WindowFeed(win, () => cfg, () => confOf(win));
  }
  view.setLook(lookFrom(opt), feed.model);
  view.apply(feed.applySettings(), feed.model);
}
function take(item) {
  if (!feed || !item || !Number.isInteger(item.seq) || item.seq <= lastSeq) return;
  lastSeq = item.seq;
  view.apply(feed.handle(item.event), feed.model);
}

// ---- fonts: the ones of the fonts folder of the program are registered under their family names (as fonts.js does in the windows); the ones installed in the system are there already
const registered = new Set();
async function loadFonts() {
  let list = [];
  try { const r = await fetch('/fontlist'); if (r.ok) list = await r.json(); } catch { /* none */ }
  for (const file of list) {
    if (registered.has(file)) continue;
    registered.add(file);
    try {
      const r = await fetch('/fonts/' + encodeURIComponent(file));
      if (!r.ok) continue;
      const buf = await r.arrayBuffer();
      const family = (!/\.woff2?$/i.test(file) && familyFromSfnt(buf)) || file.replace(/\.(ttf|otf|ttc|woff2?)$/i, '');
      const fixed = repairedLoca(buf), base = fixed || buf;
      for (const make of [() => buf, () => fixed, () => cleanFont(base), () => cleanFont(base, { hinting: false })]) {
        const b = make();
        if (!b) continue;
        try { document.fonts.add(await new FontFace(family, b.slice(0)).load()); break; } catch { /* the next way */ }
      }
    } catch { /* this font is not used */ }
  }
}
loadFonts().then(() => { if (feed) update(); });

// ---- the language of the texts that the page itself makes (the marks of the channels of a line): the language file of the program, if it is not Korean
async function loadLanguage(code) {
  if (!code || code === lang) return;
  lang = code;
  if (code.toLowerCase() === DEFAULT_LANG.toLowerCase()) { setTable({}, DEFAULT_LANG); return; }
  try { const r = await fetch('/locale/' + encodeURIComponent(code) + '.txt'); if (r.ok) setTable(parseLocale(await r.text()).entries, code); } catch { /* Korean stays */ }
}

// ---- the events of the program
const es = new EventSource('/events');
es.addEventListener('reset', () => { lastSeq = 0; waiting.length = 0; if (feed) view.apply(feed.clear(), feed.model); });
es.addEventListener('config', async e => {
  let m; try { m = JSON.parse(e.data); } catch { return; }
  if (!m || m.v !== 1 || !m.cfg) return;
  cfg = { ...m.cfg, child_windows: Array.isArray(m.child_windows) ? m.child_windows : [] };
  await loadLanguage(m.lang);
  update();
  while (waiting.length) take(waiting.shift());
});
es.addEventListener('feed', e => {
  let item; try { item = JSON.parse(e.data); } catch { return; }
  if (!feed) { waiting.push(item); if (waiting.length > 500) waiting.shift(); return; }
  take(item);
});
