// The way a plugin page talks to the program. The page loads it from its own address:  <script src="__sdk/plugin.js"></script>   (the program serves it to every plugin)
// It makes `window.cmr`. Everything goes by messages to the program, which checks the permissions and the limits (app/core/pluginbridge.js); a refused call rejects with an
// error that has `.code`: 'denied' (not allowed), 'limit' (too many / too big), 'args' (a wrong ask) or 'failed'.
//
//   await cmr.meta()                                      { id, name, version, api, allowed }
//   cmr.log('text')                                       a line in the log of the plugin (plugin tab)
//   await cmr.chat.inject({ text, sender, link })         a line in the chat windows            (permission chat.inject); link: { url, text?, target? } makes `text` (or the part of it that is `link.text`) a link:
//                                                         a click opens `url` in the plugin's web window (target 'web', needs permission web) or in the browser (target 'browser', needs openUrl)
//   cmr.tooltip.onShow(fn) / onHide(fn)     (permission tooltip) fn({ id, kind: 'item', frame: 'game' | 'ref', item: { id, level, bonus: [numbers], string }, rect: { left, top, width, height, screenWidth, screenHeight } }) when the game shows an item tooltip (rect: its place, physical screen pixels, y from the top); fn({ id }) when it goes; kind 'link' (the tooltip of an item link in the translation window, it has the name only): fn({ id, kind: 'link', name }) and the lines are shown under that tip (lines may have indent: true)
//   await cmr.tooltip.show({ id, lines: [{ left, right, money, color }] })   next to that tooltip (the program places it and checks the lines: at most 24, 120 characters, money = copper, color = a name or #rrggbb; 10 calls a second); cmr.tooltip.hide({ id })
//   cmr.actions.onAction(fn)     (permission actions; plugin.json: "alias": "auction", "actions": [{ "id": "open" }]) fn({ action, value }) when the user typed /cm request <alias> <action> [value] in the game (or a macro did)
//   cmr.gamedata.onItems(fn) / onDone(fn)     (permission gamedata) fn({ req, seq, rows: [{ id, name, cls, sub, inv, quality, ilvl, req, bind, stack, locale } | { id, fail }], bad }) for the item rows the addon sends for a request file; fn({ req, total, sent, failed, lines }) when it is done
//   cmr.chat.onLine(fn) / onRestricted(fn) / onRestrictionOver(fn)     (permission chat.read) fn({ channel, sender, text }) for every line the program reads; fn({ channel }) for every line that the game did not let it read
//        (the chat restriction: one call per hidden line, `channel` is the channel code of that line); fn() when the restriction is over.  `await cmr.chat.recent(count)` the last readable lines (at most 100)
//   await cmr.capture.info()                              (permission capture) { width, height } of the game window, or null (not found, minimized)
//   await cmr.capture.grab({ x, y, w, h, scale?, format? })   a part of the game window (pixels from its top left; at most 2,500,000 pixels) as a picture: { width, height, mime, base64 };
//        scale 1..3 makes it larger, format 'png' (default) or 'jpeg'; at most 120 pictures a minute, one at a time. A window that stands over the game is not in the picture when the program reads the game window.
//   await cmr.storage.get(key) / set(key, value) / remove(key) / keys()    the plugin's own data (permission storage)
//   await cmr.files.read(path) -> text | null / write(path, text) / list(path = '') / remove(path)    the files of the plugin's OWN folder (permission files): paths inside the folder, "/" apart, no ".."; not plugin.json; a file up to 16 MB, the folder up to 200 MB, 50 calls a second. What the plugin makes belongs in user/ (an update of the plugin copies its files over the folder: what the plugin wrote under another name stays, a file of the same name is replaced)
//   await cmr.session.get(key) / set(key, value) / remove(key) / keys()    memory shared by the pages of the plugin (permission storage): NOT written to the disk, gone when the plugin stops; up to 80 MB and 50 keys (for big data that is fetched again)
//   await cmr.net.fetch({ url, method, headers, body, maxBytes })   -> { status, body, url, type }        (permission net: https, the hosts the user allowed; the answer may be 2 MB, or up to `maxBytes` (at most 32 MB) once it is unpacked: the program asks for gzip, so a long JSON travels in a fraction of its size)
//   await cmr.widgets.register({ id, label, kind, styles, settings, hint }) / update(id, state) / unregister(id)     a small part on the chat windows (permission widgets)
//   cmr.widgets.onClick(fn) / onMenu(fn)                  fn({ id, type, item? }) when the user clicks a widget (with the keys that make the window usable when it lets the mouse through) / picks an item of its
//        menu (right button; the items: `menu: [{ id, label }]` in register or in a state); `await cmr.widgets.create(def)` gives a handle: w.update(state), w.onClick(fn), w.onMenu(fn), w.remove()
//        a picture: kind 'icon' with state { svg: '<svg ...>' } (a text, up to 8000 characters) or { image: 'icons/x.svg' } (a .svg file of the plugin's folder, up to 32 KB); an SVG is only a picture: scripts, styles and outside addresses are taken out
//        (kind: meter | light | text | icon; state: { active, value 0..1, marker, tone, text, tip }; the user turns it on and places it in the options)
//   await cmr.windows.open(id) / close(id)                a window the plugin declared in plugin.json ("windows"); its page is shown in it (permission windows)
//   await cmr.net.requestHost(host)                       (permission netAny) asks the user to allow a host: 'allowed' | 'pending'; the user answers in the plugin tab
//   await cmr.net.hosts()  /  cmr.net.onHosts(fn)         the hosts the plugin may fetch now / fn(hosts) when the user allows or takes away one
//   await cmr.web.open(url, { title, mobile })            the page in a window of the program (permission web; mobile page by default); cmr.web.close()
//   await cmr.openUrl(url)                                the address in the user's own browser (permission openUrl: https, a host the user allowed)
//   await cmr.options.get()                               the values of the options of the plugin (what the user set; the defaults of plugin.json)
//   await cmr.options.set({ key: value, ... })            keeps values (the declared options are made right; any other key is the plugin's own setting: letters, digits, '_'; JSON values)
//   cmr.options.onChange(fn)                              fn(values) when the options change (by the user, or by the plugin's own options page)
// A page of the plugin that is shown in the options window ("optionsPage" in plugin.json) tells its height by itself, so the program can give it the room it needs.
(() => {
  const pending = new Map();
  const listeners = [];
  const hostListeners = [];
  const tooltipHandlers = { show: [], hide: [] };                  // fn(e) for the tooltips of the game (permission tooltip)
  const actionHandlers = [];                                      // fn({ action, value }) for the actions of the game (permission actions)
  const gameHandlers = { items: [], done: [] };                  // fn(e) for the item data of the game (permission gamedata)
  const chatHandlers = { line: [], restricted: [], over: [] };     // fn(e) for the chat events (permission chat.read)
  const widgetHandlers = { click: [], menu: [] };                 // fn(e) for every widget
  const perWidget = new Map();                                    // id -> { click: [fn], menu: [fn] }
  const widgetEvent = e => {
    if (!e || typeof e.id !== 'string' || !widgetHandlers[e.type]) return;
    const list = [...widgetHandlers[e.type], ...((perWidget.get(e.id) || {})[e.type] || [])];
    for (const f of list) { try { f(e); } catch (err) { console.error(err); } }
  };
  let seq = 0;
  addEventListener('message', e => {
    if (e.source !== parent) return;
    const m = e.data;
    if (!m || m.cmr !== 1) return;
    if (m.event === 'pointer') { hover(m.x, m.y); return; }                                   // (the program tells where the cursor is: a Mac gives no mouse-over events to a window that is not the active one, see pageview.js)
    if (m.event === 'ping') { parent.postMessage({ cmr: 1, event: 'pong' }, '*'); return; }          // ("are you there?": a page that is stuck in a loop cannot answer; the program starts it again)
    if (m.event === 'hosts') { for (const f of hostListeners) { try { f(m.value); } catch (err) { console.error(err); } } return; }
    if (m.event === 'widget') { widgetEvent(m.value); return; }
    if (m.event === 'tooltip') { const v = m.value || {}, { type, ...rest } = v; for (const f of tooltipHandlers[type === 'hide' ? 'hide' : 'show']) { try { f(rest); } catch (err) { console.error(err); } } return; }          // (type = show | hide; the value keeps its own `kind`: 'item')
    if (m.event === 'action') { const v = m.value || {}; for (const f of actionHandlers) { try { f({ action: v.action, value: v.value }); } catch (err) { console.error(err); } } return; }
    if (m.event === 'gamedata') { const v = m.value || {}, { kind, ...rest } = v; for (const f of gameHandlers[kind === 'done' ? 'done' : 'items']) { try { f(rest); } catch (err) { console.error(err); } } return; }
    if (m.event === 'chat') { const v = m.value || {}, list = chatHandlers[v.kind === 'over' ? 'over' : v.kind === 'restricted' ? 'restricted' : 'line']; const { kind, ...rest } = v; for (const f of list) { try { f(rest); } catch (err) { console.error(err); } } return; }
    if (m.event === 'options') { for (const f of listeners) { try { f(m.value); } catch (err) { console.error(err); } } return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.value);
    else p.reject(Object.assign(new Error((m.error && m.error.message) || 'failed'), { code: (m.error && m.error.code) || 'failed' }));
  });
  // an error of the page itself is told to the program (the log of the plugin shows it: a plugin that stops without a word is the hardest to mend)
  const report = text => { try { parent.postMessage({ cmr: 1, event: 'error', value: String(text).slice(0, 300) }, '*'); } catch { /* no parent */ } };
  addEventListener('error', e => report((e.message || 'error') + (e.filename ? ' (' + String(e.filename).split('/').pop() + ':' + e.lineno + ')' : '')));
  addEventListener('unhandledrejection', e => report('unhandled: ' + ((e.reason && e.reason.message) || e.reason)));
  const call = (method, args) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    parent.postMessage({ cmr: 1, id, method, args }, '*');
    setTimeout(() => { if (pending.delete(id)) reject(Object.assign(new Error('no answer from the program'), { code: 'failed' })); }, 60_000);
  });
  window.cmr = {
    meta: () => call('meta'),
    openUrl: url => call('openUrl', { url }),
    web: { open: (url, o = {}) => call('web.open', { url, title: o.title, mobile: o.mobile }), close: () => call('web.close', {}) },
    log: text => call('log', { text: String(text) }),
    chat: { inject: a => call('chat.inject', a), recent: count => call('chat.recent', { count }), onLine: fn => { chatHandlers.line.push(fn); }, onRestricted: fn => { chatHandlers.restricted.push(fn); }, onRestrictionOver: fn => { chatHandlers.over.push(fn); } },
    tooltip: { onShow: fn => { tooltipHandlers.show.push(fn); }, onHide: fn => { tooltipHandlers.hide.push(fn); }, show: a => call('tooltip.show', a), hide: a => call('tooltip.hide', a) },
    actions: { onAction: fn => { actionHandlers.push(fn); } },
    gamedata: { onItems: fn => { gameHandlers.items.push(fn); }, onDone: fn => { gameHandlers.done.push(fn); } },
    capture: { info: () => call('capture.info', {}), grab: a => call('capture.grab', a) },
    session: { get: key => call('session.get', { key }), set: (key, value) => call('session.set', { key, value }), remove: key => call('session.remove', { key }), keys: () => call('session.keys') },
    files: { read: path => call('files.read', { path }), write: (path, text) => call('files.write', { path, text }), list: (path = '') => call('files.list', { path }), remove: path => call('files.remove', { path }) },
    storage: { get: key => call('storage.get', { key }), set: (key, value) => call('storage.set', { key, value }), remove: key => call('storage.remove', { key }), keys: () => call('storage.keys') },
    net: { fetch: a => call('net.fetch', a), requestHost: host => call('net.requestHost', { host }), hosts: () => call('net.hosts'), onHosts: fn => { hostListeners.push(fn); } },
    windows: { open: id => call('windows.open', { id }), close: id => call('windows.close', { id }) },
    widgets: {
      register: def => call('widgets.register', def), update: (id, state) => call('widgets.update', { id, state }), unregister: id => call('widgets.unregister', { id }),
      onClick: fn => { widgetHandlers.click.push(fn); }, onMenu: fn => { widgetHandlers.menu.push(fn); },
      // register, and get a handle: w.update(state), w.onClick(fn), w.onMenu(fn), w.remove()
      create: async def => {
        await call('widgets.register', def);
        const id = def.id, mine = () => { if (!perWidget.has(id)) perWidget.set(id, { click: [], menu: [] }); return perWidget.get(id); };
        return { id, update: state => call('widgets.update', { id, state }), onClick: fn => { mine().click.push(fn); }, onMenu: fn => { mine().menu.push(fn); }, remove: () => { perWidget.delete(id); return call('widgets.unregister', { id }); } };
      },
    },
    options: { get: () => call('options.get'), set: values => call('options.set', values), onChange: fn => { listeners.push(fn); } },
  };
  // The cursor as the program tells it (core of a window of the program on a Mac: the page gets no mouse-over events there until it is the active window, so tooltips that come with the mouse over a link would not
  // come): the events that the pointer would have made are made here - mouseout of the element it left, mouseover of the one it came to, and a mousemove - so that the handlers of the page (the tooltips of Wowhead ...) work.
  // x, y = null: the cursor left the page.
  let hovered = null;
  const fire = (el, type, x, y, related) => { try { el.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, view: window, clientX: x ?? 0, clientY: y ?? 0, relatedTarget: related || null })); } catch { /* no events */ } };
  function hover(x, y) {
    if (typeof document.elementFromPoint !== 'function') return;
    const el = typeof x === 'number' && typeof y === 'number' ? document.elementFromPoint(x, y) : null;
    if (el !== hovered) {
      if (hovered) fire(hovered, 'mouseout', x, y, el);
      hovered = el;
      if (el) fire(el, 'mouseover', x, y, null);
    }
    if (el) fire(el, 'mousemove', x, y, null);
  }
  // no menu of the browser in the pages of a plugin (the program's own windows have none either); in a text box it stays (copy and paste)
  addEventListener('contextmenu', e => { if (!(e.target && e.target.closest && e.target.closest('input, textarea'))) e.preventDefault(); }, true);
  // A text box that is clicked takes the keyboard (the window of a plugin is drawn by a center, which never has it): the window is told, and told again when the page loses the keyboard
  const typable = t => !!(t && t.closest && t.closest('textarea, [contenteditable=""], [contenteditable="true"], input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=range]):not([type=color]):not([type=file]):not([type=image])'));
  addEventListener('mousedown', e => { if (e.button === 0 && typable(e.target)) parent.postMessage({ cmr: 1, event: 'inputclick' }, '*'); }, true);
  addEventListener('blur', () => parent.postMessage({ cmr: 1, event: 'inputblur' }, '*'));
  parent.postMessage({ cmr: 1, event: 'hello' }, '*');
  // the height of the page (for the options window, which shows it in a frame)
  let lastHeight = 0;
  const tellHeight = () => { const h = Math.ceil(document.documentElement.scrollHeight); if (h !== lastHeight) { lastHeight = h; parent.postMessage({ cmr: 1, event: 'height', value: h }, '*'); } };
  const watch = () => { try { new ResizeObserver(tellHeight).observe(document.documentElement); } catch { /* no observer */ } tellHeight(); };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', watch); else watch();
})();
