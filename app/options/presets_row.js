// The row of the presets of a server connection (core/presets.js): [name] [저장] [신규] [삭제] and a line that says what differs from the selected preset.
// One preset is selected (`spec.selKey`); the boxes below are the user's: a preset changes only when [저장] is pressed. 저장 = the selected preset gets the values of the boxes (and the name in the box when it
// was changed: a rename), 신규 = a new preset with the name in the box, 삭제 = the selected preset goes (a second press within 3 s). The AI server has the box that picks a preset in this row; the server of the
// user's own has its own box of services above (the presets of the program, then these): this row only follows it.
import { tr } from '../core/i18n.js';
import * as P from '../core/presets.js';
import * as settings from '../settings.js';
import { CUSTOM_PRESET_MANUAL } from '../core/translate.js';
import { renameSlots } from '../core/multi.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const textBox = () => { const i = el('input'); i.type = 'text'; i.spellcheck = false; i.autocomplete = 'off'; return i; };

// spec = { listKey: 'ai_presets', selKey: 'ai_preset', keys: P.AI_KEYS, select: bool (the box that picks one), reserved: [names that are not free] }
export function presetPanel(ctx, spec) {
  const root = el('div', 'pz');
  let typed = null, result = '', lastSel = null, armed = false, timer = 0, own = false;          // typed: what is in the name box (null = follow the selected preset)
  const list = () => ctx.cfg()[spec.listKey] || [];
  const selNow = () => P.selected(list(), ctx.cfg()[spec.selKey]);

  // the settings change at once (the options window asks the hub and shows it here): what the panel says is set BEFORE, the redraw that the change itself causes must find it
  const commit = (patch, message, sel) => {
    typed = null; result = message || ''; armed = false; clearTimeout(timer); lastSel = sel;
    own = true;
    try { ctx.set(patch); } finally { own = false; }
    draw();
  };

  const draw = () => {
    root.textContent = '';
    const cfg = ctx.cfg(), sel = selNow(), preset = P.find(list(), sel), diff = P.changes(preset, cfg, spec.keys);
    if (sel !== lastSel) { lastSel = sel; typed = null; result = ''; armed = false; }          // (another preset was picked, here or in the box of services: its name is what the name box shows)
    const line = el('div', 'pz-row');
    if (spec.select) {
      const box = el('select');
      box.append(Object.assign(el('option', '', tr(CUSTOM_PRESET_MANUAL)), { value: '' }));
      for (const p of list()) box.append(Object.assign(el('option', '', p.name), { value: p.name }));
      box.value = sel;
      box.onchange = () => { const p = P.find(list(), box.value); commit(p ? { [spec.selKey]: p.name, ...p.values } : { [spec.selKey]: '' }, '', p ? p.name : ''); };
      line.append(box);
    }
    const name = textBox(), save = el('button', '', tr('저장')), add = el('button', '', tr('신규')), del = el('button', '', armed ? tr('한 번 더 누르면 삭제') : tr('삭제'));
    name.placeholder = tr('프리셋 이름'); name.maxLength = P.MAX_NAME;
    name.value = typed === null ? sel : typed;
    save.title = sel ? tr('"{name}" 프리셋에 아래 칸의 지금 값을 저장합니다 (이름을 고쳤으면 이름도 바뀝니다)', { name: sel }) : tr('선택한 프리셋이 없습니다');
    add.title = tr('이 이름으로, 아래 칸의 지금 값을 새 프리셋으로 만듭니다');
    del.title = sel ? tr('"{name}" 프리셋을 지웁니다', { name: sel }) : tr('선택한 프리셋이 없습니다');
    const sync = () => {
      const n = P.cleanName(name.value);
      save.disabled = !sel || !n || !(diff.length || n !== sel);
      add.disabled = !n || (!!sel && n.toLowerCase() === sel.toLowerCase());
      del.disabled = !sel;
    };
    sync();
    name.oninput = () => { typed = name.value; sync(); };
    save.onclick = () => {
      const n = P.cleanName(name.value), bad = n !== sel ? P.nameProblem(n, list(), spec.reserved || [], sel) : '';
      if (bad) { typed = name.value; result = tr(bad); draw(); return; }
      const r = P.update(list(), sel, n, P.pick(ctx.cfg(), spec.keys), spec.keys);
      const patch = { [spec.listKey]: r.list, [spec.selKey]: r.name };
      if (r.name !== sel && spec.slotKind) patch.multi_slots = renameSlots(ctx.cfg().multi_slots, spec.slotKind, sel, r.name);          // (the servers of 여러 서버 follow the new name)
      commit(patch, r.name !== sel ? tr('이름을 "{from}"에서 "{to}"(으)로 바꾸고 저장했습니다', { from: sel, to: r.name }) : tr('"{name}" 프리셋에 저장했습니다', { name: r.name }), r.name);
    };
    add.onclick = () => {
      const n = P.cleanName(name.value), bad = P.nameProblem(n, list(), spec.reserved || []);
      if (bad) { typed = name.value; result = tr(bad); draw(); return; }
      const r = P.create(list(), n, P.pick(ctx.cfg(), spec.keys), spec.keys);
      commit({ [spec.listKey]: r.list, [spec.selKey]: r.name }, tr('"{name}" 프리셋을 새로 만들었습니다', { name: r.name }), r.name);
    };
    name.onkeydown = e => { if (e.key === 'Enter') { const b = sel ? save : add; if (!b.disabled) b.onclick(); } };
    del.onclick = () => {
      if (!sel) return;
      if (!armed) { armed = true; typed = name.value; draw(); timer = setTimeout(() => { armed = false; if (root.isConnected) draw(); }, 3000); return; }
      commit({ [spec.listKey]: P.remove(list(), sel), [spec.selKey]: '' }, tr('"{name}" 프리셋을 지웠습니다', { name: sel }), '');
    };
    line.append(name, save, add, del);
    root.append(line);

    // what the boxes below are, compared with the selected preset
    const status = el('div', 'pz-status');
    if (!sel) status.append(el('small', 'note', tr('선택한 프리셋이 없습니다. 이름을 적고 [신규]를 누르면 아래 칸의 지금 값이 새 프리셋으로 저장됩니다.')));
    else if (!diff.length) status.append(el('small', 'note', tr('저장된 값과 같습니다')));
    else {
      status.append(el('small', 'pz-changed', '● ' + tr('저장하지 않은 변경 {n}개: {list}', { n: diff.length, list: diff.map(k => tr(P.LABELS[k] || k)).join(', ') })));
      const back = el('button', 'pz-back', tr('저장된 값으로 되돌리기'));
      back.onclick = () => commit({ ...preset.values }, '', sel);
      status.append(back);
    }
    root.append(status);
    if (result) root.append(el('small', 'note pz-result', result));
  };
  draw();
  // a change from somewhere else (a box below, another window): the note of the last action is old now
  settings.onChange(() => { if (own || !root.isConnected) return; result = ''; if (!root.contains(document.activeElement)) draw(); });
  return root;
}
