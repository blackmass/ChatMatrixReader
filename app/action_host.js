// What the user asks for in the game with /cm request <target> <action> [value] (or a macro): the addon sends it as an "@AC" line (addon/ChatMatrix/PROTOCOL.md "Actions"). This file takes the line from the pipeline, does
// it once (the addon sends every action twice), and gives it to the program's own actions (target cmr: a window by its name, the voice recognition) or to the plugin that has this alias (core/actions.js has the rules).
// What cannot be done is told in the chat window with one line (the same line at most once in 5 seconds), so that the user sees why a macro did nothing.
import { parseAction, ActionRouter, coreAction } from './core/actions.js';
import { windowName, windowTitle } from './winname.js';
import { tr } from './core/i18n.js';
import { log } from './core/log.js';

export function startActions({ settings, windows, voice, plugins, system, now = () => Date.now() }) {
  const router = new ActionRouter({ now });
  const told = new Map();
  const tell = text => { const t = now(); if (told.has(text) && t - told.get(text) < 5000) return; told.set(text, t); for (const [k, at] of told) if (t - at > 60_000) told.delete(k); system(text); };

  // the windows the user made (not the main one, not the ones of a plugin), by the name they have in the title bar and in the options
  const ctx = () => {
    const cfg = settings.cfg(), children = cfg.child_windows || [];
    return {
      windows: children.filter(c => c.kind !== 'web').map(c => ({ id: c.id, owned: !!c.owner, docked: !!(c.dock_to && Number(c.dock_to) > 0), names: [windowName(c.id, c), windowTitle(c.id, c)] })),
      mainNames: [windowName(1, { name: cfg.main_name }), windowTitle(1, { name: cfg.main_name }), 'main', 'main window'],
      isOpen: id => windows.isOpen(id), open: id => windows.openWindow(id), close: id => windows.closeWindow(id),
      voice: voice && voice.control ? { start: () => voice.control.start(), stop: () => voice.control.stop(), toggle: () => voice.control.toggle() } : null,
    };
  };
  const coreWhy = r => ({
    usage_window: tr('사용법: /cm request cmr window <창 이름> open|close|toggle'),
    usage_voice: tr('사용법: /cm request cmr voice on|off|toggle'),
    no_window: tr("'{name}' 창을 찾지 못했습니다 (옵션 > 창 목록의 이름)", { name: r.name }),
    docked: tr("'{name}' 창은 다른 창의 탭이라서 따로 열고 닫을 수 없습니다", { name: r.name }),
    main: tr('메인 창은 이 방법으로 열고 닫을 수 없습니다'),
    no_voice: tr('음성 인식을 쓸 수 없습니다'),
    no_core_action: tr("cmr에는 '{name}' 동작이 없습니다 (window, voice)", { name: r.name }),
  })[r.error] || r.error;
  const pluginWhy = (r, a) => ({
    no_plugin: tr("'{name}'이라는 이름(alias)의 플러그인이 없습니다", { name: a.target }),
    ambiguous: tr("'{name}'이라는 이름(alias)의 플러그인이 둘 이상입니다", { name: a.target }),
    off: tr("{name}: 플러그인이 꺼져 있어서 '{action}' 동작을 처리하지 못했습니다", { name: r.name, action: a.action }),
    not_allowed: tr("{name}: '게임 안 명령' 허용이 없어서 '{action}' 동작을 처리하지 못했습니다 (옵션 > 플러그인)", { name: r.name, action: a.action }),
    no_action: tr("{name}: '{action}'이라는 동작이 없습니다", { name: r.name, action: a.action }),
  })[r.error] || r.error;

  function run(a) {
    if (a.target === 'cmr') {
      const r = coreAction(a, ctx());
      if (r.error) tell(coreWhy(r)); else log.info('게임 안 명령: cmr ' + r.text);
      return;
    }
    const r = plugins && plugins.runAction ? plugins.runAction(a.target, a.action, a.value) : { error: 'no_plugin' };
    if (r.error) tell(pluginWhy(r, a)); else log.info(`게임 안 명령: ${a.target} ${a.action}`);
  }
  return {
    onLine(line) {
      const a = parseAction(line);
      if (!a || !router.accept(a)) return;
      try { run(a); } catch (e) { log.warn('게임 안 명령 오류: ' + String((e && e.message) || e)); }
    },
  };
}
