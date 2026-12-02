// The lines "@IR" (item rows) and "@RD" (a request is done) that the addon sends when the user runs a request file (Requests.lua, see addon PROTOCOL.md). They are commands: never shown in the chat. The plugins that
// have the permission "gamedata" get them as plain values. Only what has the right form is passed on: a row that is not right is left out (and counted), nothing is guessed.
//   @IR  sender "req,seq"   text: rows separated by \x1e, the fields of a row by \x1d:
//        id, name, class, subclass, inventory type, quality, item level, required level, bind, stack, locale     or     id, "!", reason  (the game did not know the number)
//   @RD  sender "req"       text: "total,sent,failed,lines"
export const GS = '\x1d', RS = '\x1e';
const ID_MAX = 1_000_000_000, ROWS_MAX = 40, NAME_MAX = 120;
const int = (s, min, max) => (/^\d{1,10}$/.test(s) && +s >= min && +s <= max ? +s : null);
const REQ = /^[A-Za-z0-9_-]{1,32}$/;

export function parseItems(sender, text) {
  const m = typeof sender === 'string' && /^([^,]+),(\d{1,9})$/.exec(sender);
  if (!m || !REQ.test(m[1]) || typeof text !== 'string') return null;
  const rows = [];
  let bad = 0;
  for (const raw of text.split(RS).slice(0, ROWS_MAX + 1)) {
    if (raw === '') continue;
    if (rows.length + bad >= ROWS_MAX) { bad += 1; break; }
    const f = raw.split(GS), id = int(f[0], 1, ID_MAX);
    if (id === null) { bad += 1; continue; }
    if (f.length === 3 && f[1] === '!') { rows.push({ id, fail: f[2].replace(/[^a-z_]/g, '').slice(0, 20) || 'none' }); continue; }
    if (f.length !== 11) { bad += 1; continue; }
    const name = f[1].replace(/[\x00-\x1f]/g, ' ').trim();
    const v = [int(f[2], 0, 99), int(f[3], 0, 99), int(f[4], 0, 99), int(f[5], 0, 9), int(f[6], 0, 9999), int(f[7], 0, 999), int(f[8], 0, 9), int(f[9], 0, 1_000_000)];
    if (!name || name.length > NAME_MAX || v.includes(null) || !/^[a-zA-Z]{4}$/.test(f[10])) { bad += 1; continue; }
    rows.push({ id, name, cls: v[0], sub: v[1], inv: v[2], quality: v[3], ilvl: v[4], req: v[5], bind: v[6], stack: v[7], locale: f[10] });
  }
  return { req: m[1], seq: +m[2], rows, bad };
}

export function parseDone(sender, text) {
  if (typeof sender !== 'string' || !REQ.test(sender) || typeof text !== 'string') return null;
  const f = text.split(',');
  const n = f.length === 4 ? f.map(x => int(x, 0, 10_000_000)) : null;
  if (!n || n.includes(null)) return null;
  return { req: sender, total: n[0], sent: n[1], failed: n[2], lines: n[3] };
}
