// The user message of the AI: what is sent as the "user" part of a request. The system prompt (prompt + glossary + extra instructions) stays as it is; this is a template for the other part:
//   {{ori_msg}}      what is sent now as the user message (the line; with the glossary entries before it in the modes "list" / "mixed")
//   {{prev_chat:N}}  the last N lines of the chat before this one ("[channel] name: words", the oldest first; the words are the original, never a translation)
// The default template is "{{ori_msg}}": the request is the same as before, and so is the cache key. Pure: no program, tested in node.
export const ORI_MSG = '{{ori_msg}}';
export const DEFAULT_USER_PROMPT = ORI_MSG;
export const PREV_MAX = 20;                                   // the most lines one {{prev_chat:N}} can have
export const PREV_DEFAULT = 5;
export const KEEP_LINES = 60;                                 // the lines the buffer keeps
export const CONTEXT_MINUTES = 5;                             // a line older than this is no context

const TOKEN = /\{\{\s*(ori_msg|prev_chat(?:\s*:\s*(\d{1,3}))?)\s*\}\}/g;

export const isDefault = tpl => { const t = String(tpl ?? '').trim(); return t === '' || t === ORI_MSG; };
// the template as it is used: empty = the default
export const effective = tpl => (isDefault(tpl) ? DEFAULT_USER_PROMPT : String(tpl));

// the numbers N of the {{prev_chat:N}} in the template (1..PREV_MAX)
export function prevCounts(tpl) {
  const out = [];
  for (const m of String(tpl ?? '').matchAll(TOKEN)) if (m[1].startsWith('prev_chat')) out.push(Math.min(PREV_MAX, Math.max(1, m[2] ? parseInt(m[2], 10) : PREV_DEFAULT)));
  return out;
}
export const usesContext = tpl => prevCounts(tpl).length > 0;
export const maxPrev = tpl => Math.max(0, ...prevCounts(tpl));

const LABELS = { S: 'Say', Y: 'Yell', E: 'Emote', P: 'Party', PL: 'Party', R: 'Raid', RL: 'Raid', RW: 'Raid', I: 'Instance', IL: 'Instance', G: 'Guild', O: 'Officer', W: 'Whisper', B: 'Battleground', WT: 'Whisper', BT: 'Whisper' };
export const channelLabel = code => {
  const c = String(code ?? '');
  if (Object.hasOwn(LABELS, c)) return LABELS[c];
  const m = /^C(\d+)$/.exec(c);
  return m ? 'Channel ' + m[1] : c.replace(/^!/, '');
};
// one line of the context
export const formatLine = l => `[${channelLabel(l.channel)}] ${l.sender ? String(l.sender).replace(/[\x00-\x20\x7f]+/g, ' ').trim() + ': ' : ''}${String(l.text ?? '').replace(/[\x00-\x20\x7f]+/g, ' ').trim()}`;

// The template -> the text of the user message. `ori` = what {{ori_msg}} stands for; `lines` = the lines of the context as text (the oldest first; {{prev_chat:N}} takes the last N of them).
// A paragraph (the text between empty lines) whose {{prev_chat}} is empty is left out altogether, so that a heading like "Previous chat:" does not stay alone (unless the line is in it too). When the template has no {{ori_msg}}
// the line is added at its end: a mistake in the template never sends a request without the line.
export function render(tpl, ori, lines = []) {
  if (isDefault(tpl)) return ori;
  const paragraphs = String(tpl).split(/\n[ \t]*\n/);
  const kept = [];
  let hasOri = false;
  for (const p of paragraphs) {
    let asked = false, got = false, withOri = false;
    const text = p.replace(TOKEN, (_, name, n) => {
      if (name === 'ori_msg') { hasOri = withOri = true; return '\x00ORI\x00'; }
      asked = true;
      const take = Math.min(PREV_MAX, Math.max(1, n ? parseInt(n, 10) : PREV_DEFAULT));
      const part = lines.slice(-take).join('\n');
      if (part) got = true;
      return part;
    });
    if (asked && !got && !withOri) continue;                    // (a paragraph that has the line in it stays: the line is never left out)
    kept.push(text);
  }
  const joined = kept.join('\n\n');
  // the line goes in last, in one pass over the template's own text: what the chat says can never be taken for a placeholder
  if (hasOri) return joined.split('\x00ORI\x00').join(ori);
  return (joined.trim() ? joined.trimEnd() + '\n\n' : '') + ori;
}

// The last lines of the chat, in the order they came (not the order they were translated). `add` is called for the lines that were announced (the collected ones), AFTER the line itself
// has been given to the translation: so a line never has itself as its context.
export class ChatContext {
  constructor({ keep = KEEP_LINES, clock = () => Date.now() } = {}) { this.keep = keep; this.clock = clock; this.lines = []; }
  add(channel, sender, text) {
    const t = String(text ?? '').trim();
    if (!t) return;
    this.lines.push({ channel: String(channel ?? ''), sender: String(sender ?? ''), text: t.slice(0, 400), at: this.clock() });
    if (this.lines.length > this.keep) this.lines.splice(0, this.lines.length - this.keep);
  }
  // -> [{ channel, sender, text }] the last n (oldest first) that are not older than `minutes`; `channel` + `same`: only that channel
  recent(n, { channel = '', same = true, minutes = CONTEXT_MINUTES } = {}) {
    const limit = this.clock() - Math.max(0, minutes) * 60_000;
    const out = [];
    for (let i = this.lines.length - 1; i >= 0 && out.length < n; i--) {
      const l = this.lines[i];
      if (l.at < limit) break;                                  // (older ones are older still)
      if (same && l.channel !== channel) continue;
      out.push({ channel: l.channel, sender: l.sender, text: l.text });
    }
    return out.reverse();
  }
}
