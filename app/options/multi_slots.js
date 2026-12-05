// The row of the servers of "여러 서버": the servers in the order of their priority, each with [↑] [↓] [✕], and a box that adds one (the servers not in the list yet).
// A slot points to a preset by name (a renamed preset is followed by the presets' [저장], a deleted one shows "(지운 프리셋)" and is skipped when translating).
import { tr } from '../core/i18n.js';
import * as settings from '../settings.js';
import { normalizeSlots, slotLabel, slotKey, MAX_SLOTS, resolve } from '../core/multi.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export function slotsPanel(ctx) {
  const root = el('div', 'pz ms');
  let own = false;
  const slots = () => normalizeSlots(ctx.cfg().multi_slots);
  const put = list => { own = true; try { ctx.set({ multi_slots: list }); } finally { own = false; } draw(); };

  // what can still be added: the servers the user has saved, and the two of Google (each once)
  const choices = () => {
    const cfg = ctx.cfg(), used = new Set(slots().map(slotKey)), out = [];
    for (const p of cfg.ai_presets || []) out.push({ kind: 'ai', preset: p.name, text: tr('AI 서버') + ' · ' + p.name });
    for (const p of cfg.custom_presets || []) out.push({ kind: 'custom', preset: p.name, text: tr('직접 설정한 서버') + ' · ' + p.name });
    out.push({ kind: 'google_free', preset: '', text: tr('구글 (무료)') }, { kind: 'google', preset: '', text: tr('구글 (API 키)') });
    return out.filter(c => !used.has(slotKey(c)));
  };

  function draw() {
    root.textContent = '';
    const cfg = ctx.cfg(), list = slots();
    if (!list.length) root.append(el('small', 'note', tr('아직 서버가 없습니다. 아래에서 추가하세요. 위에 있는 서버가 먼저 쓰입니다.')));
    list.forEach((s, i) => {
      const row = el('div', 'ms-row'), gone = !resolve(cfg, s);
      row.append(el('span', 'ms-no', String(i + 1)), el('span', gone ? 'ms-name ms-gone' : 'ms-name', slotLabel(cfg, s)));
      const btn = (text, title, fn, off) => { const b = el('button', '', text); b.title = tr(title); b.disabled = !!off; b.onclick = fn; return b; };
      const move = d => { const a = list.slice(); [a[i], a[i + d]] = [a[i + d], a[i]]; put(a); };
      row.append(btn('↑', '위로 (먼저 씁니다)', () => move(-1), i === 0), btn('↓', '아래로', () => move(1), i === list.length - 1),
        btn('✕', '목록에서 뺍니다', () => put(list.filter((_, j) => j !== i))));
      root.append(row);
    });
    const opts = choices(), add = el('select');
    add.append(Object.assign(el('option', '', list.length >= MAX_SLOTS ? tr('더 추가할 수 없습니다 (최대 {n}개)', { n: MAX_SLOTS }) : tr('서버 추가...')), { value: '' }));
    opts.forEach((c, i) => add.append(Object.assign(el('option', '', c.text), { value: String(i) })));
    add.disabled = list.length >= MAX_SLOTS || !opts.length;
    add.onchange = () => { const c = opts[Number(add.value)]; if (c) put([...list, { kind: c.kind, preset: c.preset }]); else add.value = ''; };
    root.append(add);
  }
  draw();
  settings.onChange(() => { if (own || !root.isConnected) return; if (!root.contains(document.activeElement)) draw(); });
  return root;
}
