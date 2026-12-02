// The tooltips of the game that the addon tells about (addon/ChatMatrix/PROTOCOL.md "@TS / @TK / @TH", docs/TOOLTIP_FEED.md): the three lines are read HERE, once, and given to whoever wants the kind
// (the translation of a party finder comment: tip_translate.js; the plugins that may see item tooltips). No page, no program: tested in node.
//   @TS  sender = "kind,serial,left,bottom,width,height,pw,ph"  text = what is in it, fields apart by \x1d (GS)       (the place: physical screen pixels, y from the bottom)
//   @TK  sender and text = the serial (the tooltip is still up, once a second)         @TH  sender and text = the serial (it went)
// The older form of a party finder listing (sender "lfg,serial,leader,left,bottom,width,height,pw,ph[,cleft,cbottom,cwidth,cheight]", text = the serial or the words) is read too, for one release.
export const TIP_CODES = ['@TS', '@TK', '@TH'];
export const ALIVE_S = 2.5;                       // a tooltip that is not told to be alive for this long is closed
export const GS = '\x1d';

const num = v => (v !== '' && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : NaN);

// a line of the pipeline -> { op: 'show', kind, serial, rect: { left, bottom, width, height }, pw, ph, fields: [text], words } | { op: 'keep' | 'hide', serial } | null
// (words: the text of an old line that gave the words themselves)
export function parseTip(line) {
  const ch = String((line && line.channel) ?? '');
  if (!TIP_CODES.includes(ch)) return null;
  if (ch !== '@TS') {
    const serial = Number(String(line.sender ?? '').trim() || String(line.text ?? '').trim());
    return Number.isFinite(serial) ? { op: ch === '@TK' ? 'keep' : 'hide', serial } : null;
  }
  const f = String(line.sender ?? '').split(',');
  const text = String(line.text ?? '');
  let kind, serial, n, fields, words = '';
  if (f.length === 8) {                                                                // the form of now
    kind = f[0]; serial = num(f[1]); n = f.slice(2, 8).map(num);
    fields = text === '' ? [] : text.split(GS);
  } else if (f.length >= 9) {                                                          // the older form
    kind = f[0]; serial = num(f[1]); n = f.slice(3, 9).map(num);
    fields = [f[2]];
    if (f.length >= 13) fields.push(...f.slice(9, 13));
    else words = text.replace(/^\s+/g, '').replace(/\s+$/g, '');
  } else return null;
  if (!/^[a-z][a-z0-9_-]{0,15}$/.test(kind || '') || !Number.isFinite(serial) || n.some(v => !Number.isFinite(v)) || n[2] <= 0 || n[3] <= 0 || n[4] <= 0 || n[5] <= 0) return null;
  return { op: 'show', kind, serial, rect: { left: n[0], bottom: n[1], width: n[2], height: n[3] }, pw: n[4], ph: n[5], fields, words };
}

// The tooltips that are up now, one for each place of the game (a party finder listing; the tooltip of an item; the tooltip that a click on a chat link opened: an item says its frame, "g" or "r").
// on(kind, { show(tip), hide(tip, why) }): why = 'hide' (the addon said so) | 'timeout' (no "@TK" for ALIVE_S) | 'replaced' (the same place shows another tooltip now). The tip handed to them is what parseTip gave plus
// `slot`, `alive` (seconds). A handler that throws does not disturb the others.
export class TipFeed {
  constructor({ now = () => performance.now() / 1000, aliveS = ALIVE_S } = {}) {
    this.now = now; this.aliveS = aliveS;
    this.up = new Map();                // slot -> the tip that is up
    this.handlers = new Map();          // kind -> [{ show, hide }]
  }
  on(kind, h) { if (!this.handlers.has(kind)) this.handlers.set(kind, []); this.handlers.get(kind).push(h); return () => this.handlers.set(kind, this.handlers.get(kind).filter(x => x !== h)); }
  slotOf(t) { return t.kind === 'item' ? 'item:' + (t.fields[1] === 'r' ? 'r' : 'g') : t.kind; }
  call(tip, which, why) { for (const h of this.handlers.get(tip.kind) || []) { try { if (h[which]) h[which](tip, why); } catch { /* a consumer must never disturb the others, or the chat */ } } }
  current(kind) { return [...this.up.values()].filter(t => t.kind === kind); }

  onLine(line) {
    const p = parseTip(line);
    if (!p) return;
    if (p.op === 'show') {
      const tip = { ...p, alive: this.now() };
      tip.slot = this.slotOf(tip);
      const old = this.up.get(tip.slot);
      if (old) { this.up.delete(tip.slot); this.call(old, 'hide', 'replaced'); }
      this.up.set(tip.slot, tip);
      this.call(tip, 'show');
      return;
    }
    for (const [slot, tip] of this.up) {
      if (tip.serial !== p.serial) continue;
      if (p.op === 'keep') tip.alive = this.now();
      else { this.up.delete(slot); this.call(tip, 'hide', 'hide'); }
      return;
    }
  }

  // every quarter of a second: a tooltip that is not told to be alive any more is closed
  tick() {
    const t = this.now();
    for (const [slot, tip] of [...this.up]) if (t - tip.alive > this.aliveS) { this.up.delete(slot); this.call(tip, 'hide', 'timeout'); }
  }
}

// a place in the pixels the addon counts in (the screen the game renders to, y from the bottom) -> { rect: [x, y, w, h] in the pixels of the screen (y from the top), sx, sy: the scale from the addon's pixels to these },
// or null when the window of the game is not known. gameRect = [x, y, w, h] of the window of the game.
export function placeOnScreen(r, pw, ph, gameRect) {
  if (!gameRect || !(pw > 0) || !(ph > 0)) return null;
  const [gx, gy, gw, gh] = gameRect, sx = gw / pw, sy = gh / ph;
  return { rect: [Math.round(gx + r.left * sx), Math.round(gy + (ph - (r.bottom + r.height)) * sy), Math.round(r.width * sx), Math.round(r.height * sy)], sx, sy };
}
