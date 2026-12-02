// What a plugin may show next to a tooltip of the game (permission "tooltip", docs/TOOLTIP_FEED.md): the lines it sends are checked and made into small HTML by the program (a plugin sends no HTML), the
// blocks of all the plugins for one tooltip are stacked, and the place is the program's job (it knows the screen and the window of the game). No page, no program: tested in node.
import { QUALITY_COLORS } from './chattext.js';

export const MAX_LINES = 24, MAX_TEXT = 120, MAX_MONEY = 1e12;
// the colours a line may have: a name, or #rrggbb (the colours of the game's coins and qualities are the same as in the translation window)
export const COLORS = { white: '#ffffff', muted: '#9aa0a6', gold: QUALITY_COLORS[12], silver: QUALITY_COLORS[14], copper: QUALITY_COLORS[15], green: QUALITY_COLORS[2], blue: QUALITY_COLORS[3], purple: QUALITY_COLORS[4], orange: QUALITY_COLORS[5], red: '#ff4040' };
const escapeHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const clean = (v, max = MAX_TEXT) => String(v).replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, max);

// the lines of a plugin -> { lines: [{ left, right, money, color }] } | { error }
export function cleanLines(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_LINES) return { error: `lines: a list of 1 to ${MAX_LINES} lines` };
  const lines = [];
  for (const l of v) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) return { error: 'lines: every line is an object { left, right, money, color }' };
    const out = { left: '', right: '', money: null, color: '' };
    if (l.indent !== undefined) { if (typeof l.indent !== 'boolean') return { error: 'lines: indent is true or false' }; if (l.indent) out.indent = true; }
    if (l.left !== undefined) { if (typeof l.left !== 'string') return { error: 'lines: left is a text' }; out.left = clean(l.left); }
    if (l.right !== undefined) { if (typeof l.right !== 'string') return { error: 'lines: right is a text' }; out.right = clean(l.right); }
    if (l.money !== undefined && l.money !== null) {
      if (typeof l.money !== 'number' || !Number.isFinite(l.money) || l.money < 0 || l.money > MAX_MONEY) return { error: `lines: money is a number of copper from 0 to ${MAX_MONEY}` };
      if (out.right) return { error: 'lines: a line has money or a right text, not both' };
      out.money = Math.round(l.money);
    }
    if (l.color !== undefined && l.color !== '') {
      if (typeof l.color === 'string' && Object.hasOwn(COLORS, l.color)) out.color = COLORS[l.color];
      else if (typeof l.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(l.color)) out.color = l.color.toLowerCase();
      else return { error: `lines: color is a name (${Object.keys(COLORS).join(', ')}) or #rrggbb` };
    }
    if (!out.left && !out.right && out.money === null) return { error: 'lines: an empty line (put at least left, right or money)' };
    lines.push(out);
  }
  return { lines };
}

// a price with the three parts in the colours of the game's coins and the zeros written (1g 00s 00c)
export function moneyHtml(copper) {
  const c = Math.round(copper), g = Math.floor(c / 10000), s = Math.floor((c % 10000) / 100), k = c % 100;
  const two = n => String(n).padStart(2, '0');
  const part = (text, color) => `<span style="color:${color}">${text}</span>`;
  const out = [];
  if (g) out.push(part(g.toLocaleString('en-US') + 'g', COLORS.gold));
  if (g || s) out.push(part((g ? two(s) : String(s)) + 's', COLORS.silver));
  out.push(part((g || s ? two(k) : String(k)) + 'c', COLORS.copper));
  return out.join(' ');
}

// blocks = [{ title, lines }] -> the html of one tooltip: a block for each plugin; the title of a block (small grey letters) only when there is more than one block (else it says nothing), the blocks apart by a line
export function blocksHtml(blocks) {
  const rows = [];
  blocks.forEach((b, i) => {
    if (blocks.length > 1) rows.push(`<tr><td colspan=2 style="color:#9aa0a6;font-size:11px;${i ? 'border-top:1px solid #556;padding-top:3px;' : ''}">${escapeHtml(clean(b.title, 40))}</td></tr>`);
    for (const l of b.lines) {
      const style = l.color || l.indent ? ` style="${l.color ? `color:${l.color};` : ''}${l.indent ? 'padding-left:14px' : ''}"` : '';
      const right = l.money !== null ? moneyHtml(l.money) : escapeHtml(l.right);
      rows.push(l.right || l.money !== null
        ? `<tr><td${style}>${escapeHtml(l.left)}</td><td align="right" style="white-space:nowrap;padding-left:12px">${l.money !== null ? right : `<span${style}>${right}</span>`}</td></tr>`
        : `<tr><td colspan=2${style}>${escapeHtml(l.left)}</td></tr>`);
    }
  });
  return `<table cellspacing=0 cellpadding=1 style="width:100%;border-collapse:collapse">${rows.join('')}</table>`;          // (the table is as wide as the box: the right column ends at the right edge, as in the tooltip of the game)
}

// "item:279886::::::::38:1482::11:::::::" -> { id, level, bonus: [numbers], string } | null  (item id, enchant, 4 gems, suffix, unique id, link level, spec, modifiers, context, number of bonus ids, the bonus ids ...)
export function parseItemString(s) {
  if (typeof s !== 'string' || !/^item:\d+[\w:\-+]*$/.test(s)) return null;
  const f = s.split(':');
  const id = Number(f[1]);
  if (!Number.isInteger(id) || id <= 0) return null;
  const n = f[13] ? Number(f[13]) : 0;
  const bonus = [];
  if (Number.isInteger(n) && n > 0) for (let i = 14; i < 14 + n && i < f.length; i++) { const b = Number(f[i]); if (Number.isInteger(b) && b > 0) bonus.push(b); }
  const level = Number(f[9]);
  return { id, level: Number.isInteger(level) && level > 0 ? level : 0, bonus: bonus.slice(0, 20), string: s };
}

// the message that tells a plugin about a tooltip: `type` says show or hide (the value has a `kind` of its own: "item": it must not be overwritten, a plugin reads it)
export const tooltipMessage = (type, value) => ({ cmr: 1, event: 'tooltip', value: { type, ...value } });

// The state of the tooltips that plugins add to. tips come from the feed (the kind "item"); a plugin gets the tooltip (notify) and answers with a block of lines for the serial of it; the blocks of all
// plugins for one tooltip are drawn together (show), and the drawing goes when the tooltip goes, when the plugin stops (forget), or when the game is not in front (front()).
// notify(kind: 'show' | 'hide', value); show({ key, html, tip }); hide({ key }); front(): is the game in front
export class TooltipHub {
  constructor({ notify = () => {}, show, hide, front = () => true } = {}) {
    Object.assign(this, { notify, show, hide, front });
    this.tips = new Map();                    // serial -> { tip, blocks: Map(pluginId -> { title, lines }), drawn }  (a link of the translation window: { link: { reply(html) }, blocks })
    this.linkSeq = 0;
  }
  // the value a plugin is told for a tooltip of the feed
  static valueOf(tip) {
    const item = parseItemString(tip.fields[0]);
    if (!item) return null;
    const r = tip.rect;
    return { id: tip.serial, kind: 'item', frame: tip.fields[1] === 'r' ? 'ref' : 'game', item, rect: { left: r.left, top: tip.ph - (r.bottom + r.height), width: r.width, height: r.height, screenWidth: tip.pw, screenHeight: tip.ph } };
  }
  onShow(tip) {
    const value = TooltipHub.valueOf(tip);
    if (!value) return;
    for (const old of [...this.tips.values()]) if (old.tip && old.tip.slot === tip.slot) this.onHide(old.tip);          // (the same place shows another item now)
    this.tips.set(tip.serial, { tip, blocks: new Map(), drawn: false });
    this.notify('show', value);
  }
  // The tooltip of an item link in the translation window (the name is all it has): the plugins are told (kind 'link', a number of its own), what they answer comes back as html through reply(html)
  // (more than once when more plugins answer); nothing to wait for when no plugin may see tooltips (reply('') at once). The entry is forgotten after a while: a window does not tell when its tip goes.
  askLink(name, reply, keepMs = 8000) {
    const id = 1_000_000_000 + (++this.linkSeq % 1_000_000_000);
    const e = { link: { reply }, blocks: new Map(), drawn: false };
    this.tips.set(id, e);
    const n = this.notify('show', { id, kind: 'link', name: String(name).slice(0, 120) });
    if (n === 0) { this.tips.delete(id); reply(''); return id; }
    const t = setTimeout(() => { if (this.tips.get(id) === e) { this.tips.delete(id); this.notify('hide', { id }); } }, keepMs);
    if (t && t.unref) t.unref();
    return id;
  }
  onHide(tip) {
    const e = this.tips.get(tip.serial);
    if (!e) return;
    this.tips.delete(tip.serial);
    if (e.drawn && e.tip) this.hide({ key: e.tip.slot });
    this.notify('hide', { id: tip.serial });
  }
  // a plugin's block for a tooltip -> true when the tooltip is up
  setBlock(pluginId, title, id, lines) {
    const e = this.tips.get(id);
    if (!e) return false;
    e.blocks.set(pluginId, { title, lines });
    this.draw(e);
    return true;
  }
  clearBlock(pluginId, id) { const e = this.tips.get(id); if (e && e.blocks.delete(pluginId)) this.draw(e); }
  forget(pluginId) { for (const e of this.tips.values()) if (e.blocks.delete(pluginId)) this.draw(e); }
  draw(e) {
    const blocks = [...e.blocks.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(x => x[1]);
    if (e.link) { e.link.reply(blocks.length ? blocksHtml(blocks) : ''); return; }
    if (!blocks.length || !this.front()) { if (e.drawn) { e.drawn = false; this.hide({ key: e.tip.slot }); } return; }
    e.drawn = true;
    this.show({ key: e.tip.slot, html: blocksHtml(blocks), tip: e.tip });
  }
  tick() { for (const e of this.tips.values()) if (!e.link && e.blocks.size && !!this.front() !== e.drawn) this.draw(e); }          // (the game came to the front or went away)
}
