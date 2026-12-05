// The send box wired to the world (the hub runs it): the keys and the game window come from the exe, the input line is the "input"
// window, the translation is the hub's translator. Port of SendIO in app.py. The state machine itself is core/sendbox.js.
import { SendBox } from './core/sendbox.js';
import { InGameInput } from './core/ingame_input.js';
import * as outgoing from './core/outgoing.js';
import * as hotkeys from './core/hotkeys.js';
import { log } from './core/log.js';
import { tr } from './core/i18n.js';
import { every } from './core/timings.js';
import { isMac } from './platform.js';

const { emit, listen } = window.__TAURI__.event;
const invoke = window.__TAURI__.core.invoke;
const clipboard = window.__TAURI__.clipboardManager;
const VK_RETURN = 0x0D;
// the name of a speaker as a whisper target: control characters go, a run of spaces becomes one space (the Forever server has two words, "First Last"; retail and classic "Name-Realm"), 1~64 characters; '' = not usable
export const whisperName = n => { const t = String(n ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length >= 1 && t.length <= 64 ? t : ''; };
let keysWatched = false;

// settings: cfg(); translator: .translateOutgoing(cfg, text); capture: { game: {found, hwnd, title} }; system(text): a line in the main window;
// sentLine(text): the text that was sent as a line of its own ("[보내기]", translated back under it: the option "보낸 말 재번역 확인"); without it the '↗' line is used
export function startSend({ settings, translator, capture, system, sentLine = null }) {
  // one look at the keyboard per tick (all the questions of a tick are answered from it)
  let snap = null, snapAt = 0, snapKey = '';
  async function state(vk = 0, extra = []) {
    const key = vk + ':' + extra.join(','), now = performance.now();
    if (!snap || snapKey !== key || now - snapAt > 12) {
      snap = await invoke('os_state', { keys: [VK_RETURN, vk || VK_RETURN, ...extra] }); snapAt = now; snapKey = key;
    }
    return snap;
  }
  const ours = s => (s.fgExe ? s.fgExe.startsWith('chatmatrix') : (s.fgTitle.startsWith('CMR') || s.fgTitle.startsWith('ChatMatrix')));

  let prefix = '';                                                           // the left field of the input line, taken with the Enter
  const io = {
    game: () => (capture.game.found ? { hwnd: capture.game.hwnd, title: capture.game.title || '' } : null),
    gameIsFront: async g => (await state(0)).fg === g.hwnd,
    selfIsFront: async () => { const s = await state(0); return s.selfFront !== undefined ? !!s.selfFront : ours(s); },       // (the exe says: a program in front that is this one)
    // side: which Shift / Ctrl / Alt counts: 'both' (as always), 'left' or 'right' (Windows: the keys of one side are asked for; a Mac has no such question: it is 'both')
    comboDown: async ([mods, vk], side = 'both') => {
      if (vk === hotkeys.NUM_ENTER && !keysWatched) { keysWatched = true; try { await invoke('keys_watch'); } catch { /* an older exe: the key is not seen */ } }       // (the hook that sees the Enter of the number pad starts when a hotkey needs it)
      const side2 = isMac ? 'both' : side;
      return hotkeys.comboHeld(mods, side2, await state(vk, hotkeys.sideCodes(mods, side2)));
    },
    returnDown: async () => (await state(0)).keys[0] === true,
    modsDown: async () => { const s = await state(0); return !!(s.shift || s.ctrl || s.alt); },
    openBox: async (label, prefix = '') => {
      try {
        const g = io.game();
        await emit('input-open', { label, target: g ? g.title : '', prefix });
        await invoke('show_input', { label: 'main', place: settings.cfg().send_place || 'auto' });
        return true;
      } catch (e) { log.warn('보내기 입력줄: ' + e); try { await emit('input-close', {}); } catch { /* the box is hidden by the exe too */ } return false; }
    },
    setPrefix: prefix => emit('input-prefix', { prefix }),
    closeBox: () => emit('input-close', {}),
    busyBox: text => emit('input-busy', { text }),
    readyBox: label => emit('input-ready', { label }),
    say: text => system(text),
    gameBox: () => { if (!capture.game.found) { ingame.boxOpen = null; return null; } return ingame.boxOpen; },       // (the game's chat box: true / false / null = not known; the game is gone: forgotten)
    showSent: (text, cfg, sentence) => ((cfg && cfg.send_back_check && sentLine) ? sentLine(sentence ?? text) : system('↗ ' + text)),       // (the check translates back the sentence only, not the "/w Name" in front of it)
    putClipboard: async text => { try { await clipboard.writeText(text); return true; } catch (e) { log.warn('클립보드: ' + e); return false; } },
    focusGame: async g => !!(await invoke('focus_window', { hwnd: g.hwnd, paste: false, delayMs: 0 })),
    paste: async () => !!(await invoke('send_paste')),
    nudgeGame: () => {}, endNudge: () => {},                                 // (macOS only)
    translate: (cfg, raw, done) => {
      outgoing.prepare(cfg, raw, (c, t) => translator.translateOutgoing(c, t), prefix)
        .then(res => done(res, null))
        .catch(e => {
          if (e instanceof outgoing.OutgoingError) return done(null, e.message);
          log.error('보내기 번역 실패: ' + (e?.stack || e));
          done(null, tr('번역 실패: {err}', { err: e?.message || String(e) }));
        });
    },
  };
  const box = new SendBox(io, () => settings.cfg());
  const ingame = new InGameInput({ getCfg: () => settings.cfg(), io, onHold: on => box.setHold(on) });       // (what was typed in the game's own chat box: the addon's command "@IN", core/ingame_input.js)
  listen('input-focus', ev => {          // (how long the box took to get the keyboard: for the log)
    const p = ev.payload || {}, front = p.front ? 'this' : 'other';
    if (p.ok) log.info('보내기 입력줄: 키보드 받음 ' + p.ms + 'ms'); else log.warn('보내기 입력줄: 키보드 못 받음 ' + p.ms + 'ms (front: ' + front + ')');
  });
  listen('input-submit', ev => { prefix = ev.payload.prefix || ''; box.submit(ev.payload.text); });
  listen('input-cancel', () => { box.cancel(); });
  // The name of a speaker was clicked in a translation window (the option "name_click"): the input line opens with "/w name" in its left field and the keyboard in the sentence; when the box cannot be
  // used (the send is off, no translation method, the game is not found) "/w name " goes to the clipboard and the player pastes it into the game's chat box himself (no key is pressed for him)
  listen('name-click', async ev => {
    if (!settings.cfg().name_click) return;
    const name = whisperName(ev.payload && ev.payload.name);
    if (!name) return;
    let how = 'copy';
    try { how = await box.openFor('/w ' + name); } catch (e) { log.warn('이름 누르기: ' + e); }
    if (how !== 'copy') return;
    const text = '/w ' + name + ' ';
    try { await clipboard.writeText(text); system(tr('"{text}"을(를) 클립보드에 복사했습니다. 게임에서 Enter로 채팅창을 열고 Ctrl+V로 붙여 넣으세요.', { text: text.trim() })); }
    catch (e) { log.warn('클립보드: ' + e); system('⚠ ' + tr('클립보드에 복사하지 못했습니다'), true); }
  });
  const timer = every('SEND_TICK_MS', () => box.tick().catch(e => log.error('보내기 점검: ' + e)));
  return { box, ingame, stop: () => timer.stop() };
}
