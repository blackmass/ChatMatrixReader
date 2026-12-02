// The "view" of a window of a PLUGIN (kind 'page'): it has the same few doors as a ChatView (app/chatview.js) so that the window code (pane.js) needs no second way, but it draws
// nothing: the page of the plugin is a frame in the element. Chat lines never come to such a window (it shows no channel).
export class PageView {
  constructor(scroll) { this.scroll = scroll; this.inset = 0; this.sink = null; this.look = {}; this.list = document.createElement('div'); }
  setLook() {}
  apply() {}
  touch() {}
  // A window that is not the active one gets no mouse-over events on a Mac, and one that the mouse goes through gets none anywhere: the pane tells the position of the cursor (CSS pixels of the page of the program),
  // and it goes into the page of the plugin (plugin_sdk.js), which makes the events a pointer would have made. Only when it changed.
  tipAtPoint(x, y) {
    const f = this.frame;
    if (!f || !f.contentWindow) return;
    const r = f.getBoundingClientRect(), px = x - r.left, py = y - r.top;
    if (px < 0 || py < 0 || px >= r.width || py >= r.height) { this.hideTip(); return; }
    const key = Math.round(px) + ',' + Math.round(py);
    if (key === this.lastPointer) return;
    this.lastPointer = key;
    try { f.contentWindow.postMessage({ cmr: 1, event: 'pointer', x: px, y: py }, '*'); } catch { /* gone */ }
  }
  hideTip() {
    if (this.lastPointer === null || this.lastPointer === undefined) return;
    this.lastPointer = null;
    try { if (this.frame && this.frame.contentWindow) this.frame.contentWindow.postMessage({ cmr: 1, event: 'pointer', x: null, y: null }, '*'); } catch { /* gone */ }
  }
  atBottom() { return true; }
  scheduleClip() {}
  stop() {}
}
