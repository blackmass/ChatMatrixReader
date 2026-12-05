// the click on a name (option name_click): which heads can be clicked, and the input line opening with "/w name" (sendbox.openFor)
import { check, eq } from './helpers.mjs';
import { log } from '../app/core/log.js';
import { DEFAULTS, normalize } from '../app/core/config.js';
import { SendBox } from '../app/core/sendbox.js';
import { headPieces, NAME_CODES } from '../app/core/pipeline.js';

log.quiet = true;
eq(DEFAULTS.name_click, false, 'name_click is off by default');
eq(normalize({ name_click: 'yes' }).name_click, false, 'only true turns it on');
eq(normalize({ name_click: true }).name_click, true, 'true stays');

for (const c of ['S', 'Y', 'P', 'PL', 'R', 'RL', 'RW', 'I', 'IL', 'G', 'O', 'W', 'WT', 'CM', 'C1', 'C12']) check(NAME_CODES.test(c), `${c} can be clicked`);
for (const c of ['E', 'B', 'BT', 'NPC', '!OCR', '!PLG', '!VC', 'C', 'CX', '']) check(!NAME_CODES.test(c), `"${c}" cannot be clicked`);

const sender = (code, mode) => headPieces({ code, sender: 'Arthas', stamp: '12:00:00', cls: null }, { head_mode: mode }, { ...DEFAULTS }).find(p => p.role === 'sender');
check(sender('S', 'basic')?.name === true, 'a say line: the name is a target');
check(sender('E', 'basic')?.name !== true, 'an emote is not');
check(sender('S', 'body') === undefined, 'no name shown: nothing to click');
check(!('name' in (sender('E', 'basic') || {})), 'a piece that cannot be clicked has no `name` key (the old shape)');

class IO {
  constructor() { Object.assign(this, { gameH: 'G', front: 'G', log: [], openOk: true }); }
  game() { return this.gameH; }
  gameIsFront() { return this.front === 'G'; }
  selfIsFront() { return this.front === 'me'; }
  comboDown() { return false; } returnDown() { return false; } modsDown() { return false; }
  openBox(label, prefix) { this.log.push(['open', prefix]); if (this.openOk) this.front = 'me'; return this.openOk; }
  setPrefix(p) { this.log.push(['prefix', p]); }
  closeBox() {} busyBox() {} readyBox() {} say(t, e) { this.log.push(['say', t, e]); } showSent() {} putClipboard() { return true; } focusGame() { return true; } paste() { return true; } nudgeGame() {} endNudge() {} translate() {}
}
const make = over => { const cfg = { ...DEFAULTS, translator: 'google', send_enabled: true, ...over }, io = new IO(); return { box: new SendBox(io, () => cfg, () => 100), io }; };

{ const { box, io } = make(); eq(await box.openFor('/w Arthas'), 'opened', 'opened'); eq(io.log[0], ['open', '/w Arthas'], 'the prefix goes to the box'); eq(box.state, 'open', 'state open');
  eq(await box.openFor('/w Jaina'), 'opened', 'already open'); eq(io.log[1], ['prefix', '/w Jaina'], 'only the prefix changes'); }
{ const { box, io } = make({ send_enabled: false }); eq(await box.openFor('/w A'), 'copy', 'send off: copy'); eq(io.log.length, 0, 'nothing opened'); }
{ const { box } = make({ translator: 'none' }); eq(await box.openFor('/w A'), 'copy', 'no translation method: copy'); }
{ const { box, io } = make(); io.gameH = null; eq(await box.openFor('/w A'), 'copy', 'no game window: copy'); }
{ const { box } = make(); box.state = 'busy'; eq(await box.openFor('/w A'), 'busy', 'busy: ignored'); }
// whisperName lives in send_host.js (needs the Tauri globals): same rule here
const whisperName = n => { const t = String(n ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length >= 1 && t.length <= 64 ? t : ''; };
eq(whisperName('Arthas Menethil'), 'Arthas Menethil', 'two-word name keeps its space');
eq(whisperName('Arthas-Area52'), 'Arthas-Area52', 'Name-Realm');
console.log('  nameclick done');
{ // the translation check gets the sentence without the left field
  const { prepare } = await import('../app/core/outgoing.js');
  const r = await prepare({}, '안녕', async () => 'Hello', '/w Arthas Menethil');
  eq(r.text, '/w Arthas Menethil Hello', 'the clipboard text has the prefix'); eq(r.sentence, 'Hello', 'the sentence has none');
  const c = await prepare({}, '/p hi', async () => 'x', '/w A'); eq(c.sentence, '/p hi', 'a typed command: as typed');
}
{ // the auto paste needs the game's chat box: the hotkey path pastes unless the box is known closed; a click on a name only when it is known open
  const { Prepared } = await import('../app/core/outgoing.js');
  const trial = async (byName, boxState) => {
    const { box, io } = make({ send_autopaste: true });
    io.gameBox = () => boxState;
    if (byName) await box.openFor('/w A'); else await box.open('G');
    box.state = 'busy';
    await box.done(new Prepared('/w A Hello', true), null, { ...DEFAULTS, send_autopaste: true });
    return { paste: box.paste === true, said: io.log.filter(e => e[0] === 'say').length };
  };
  eq(await trial(false, true), { paste: true, said: 0 }, 'hotkey, box open: paste');
  eq(await trial(false, null), { paste: true, said: 0 }, 'hotkey, not told: paste as always');
  eq(await trial(false, false), { paste: false, said: 1 }, 'hotkey, box closed: no paste, a note');
  eq(await trial(true, true), { paste: true, said: 0 }, 'name click, box open: paste');
  eq(await trial(true, false), { paste: false, said: 1 }, 'name click, box closed: a note');
  eq(await trial(true, null), { paste: false, said: 1 }, 'name click, not told: a note');
}
{ // "@IN box,1|0" of the addon
  const { InGameInput } = await import('../app/core/ingame_input.js');
  const g = new InGameInput({ getCfg: () => ({}), io: {} });
  eq(g.boxOpen, null, 'not told: null');
  g.onLine({ sender: 'box,1', text: 'box' }); eq(g.boxOpen, true, 'open');
  g.onLine({ sender: 'box,0', text: 'box' }); eq(g.boxOpen, false, 'closed');
}
