// The send hotkey: the Enter of the number pad ("Enter(Num)", no modifier needed) and which Shift / Ctrl / Alt counts (left / right / both).
import { check, eq } from './helpers.mjs';
import * as hk from '../app/core/hotkeys.js';
import { normalize } from '../app/core/config.js';

// ---- the number pad Enter
eq(hk.parse('Enter(Num)'), [new Set(), 0x10D], 'Enter(Num) alone is a hotkey (no modifier)');
eq(hk.parse('shift + enter(num)'), [new Set(['Shift']), 0x10D], 'Enter(Num) with a modifier, any case');
eq([hk.normalize('enter(num)'), hk.normalize('ctrl+enter(NUM)'), hk.normalize('Shift+Enter')], ['Enter(Num)', 'Ctrl+Enter(Num)', 'Shift+Enter'], 'the spelling is the same every time');
check(hk.parse('Enter')[1] === 0x0D && hk.NUM_ENTER === 0x10D && hk.parse('Enter(Num)')[1] !== hk.parse('Enter')[1], 'Enter and Enter(Num) are two keys');

// ---- which side
const mods = new Set(['Shift']);
const ask = (m, side) => hk.sideCodes(m, side);
eq([ask(mods, 'both'), ask(mods, 'left'), ask(mods, 'right'), ask(new Set(['Ctrl', 'Alt']), 'right'), ask(new Set(), 'left'), ask(mods, 'nonsense')], [[], [0xA0], [0xA1], [0xA3, 0xA5], [], []], 'the codes asked for: none for "both" and for no modifier');
// the keyboard answers { shift, ctrl, alt: either side; keys: [Enter, the key, ...the side codes] }
const kb = (o) => ({ shift: false, ctrl: false, alt: false, keys: [false, false], ...o });
eq(hk.comboHeld(mods, 'both', kb({ shift: true, keys: [true, true] })), true, 'both: Shift + Enter');
eq(hk.comboHeld(mods, 'both', kb({ keys: [true, true] })), false, 'both: Enter alone is not the hotkey');
eq(hk.comboHeld(mods, 'both', kb({ shift: true, keys: [true, false] })), false, 'both: Shift alone is not the hotkey');
eq(hk.comboHeld(mods, 'left', kb({ shift: true, keys: [true, true, true] })), true, 'left: the left Shift counts');
eq(hk.comboHeld(mods, 'left', kb({ shift: true, keys: [true, true, false] })), false, 'left: the right Shift does not open the box');
eq(hk.comboHeld(mods, 'right', kb({ shift: true, keys: [true, true, true] })), true, 'right: the right Shift counts');
eq(hk.comboHeld(mods, 'right', kb({ shift: true, keys: [true, true, false] })), false, 'right: the left Shift does not');
eq(hk.comboHeld(new Set(['Ctrl', 'Shift']), 'left', kb({ keys: [true, true, true, false] })), false, 'left with two modifiers: both must be the left ones');
eq(hk.comboHeld(new Set(['Ctrl', 'Shift']), 'left', kb({ keys: [true, true, true, true] })), true, 'left with two modifiers: both left');
// a hotkey with no modifier (Enter(Num)): the side has nothing to say, the key is enough
eq([hk.comboHeld(new Set(), 'left', kb({ keys: [true, true] })), hk.comboHeld(new Set(), 'right', kb({ keys: [true, false] }))], [true, false], 'Enter(Num) alone: the key decides, whatever the side option says');

// ---- the setting
eq([normalize({}).send_hotkey_side, normalize({ send_hotkey_side: 'left' }).send_hotkey_side, normalize({ send_hotkey_side: 'x' }).send_hotkey_side], ['both', 'left', 'both'], 'send_hotkey_side: both by default, a wrong value is both');
