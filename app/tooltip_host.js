// The tooltips that plugins add to (permission "tooltip", core/tooltip.js, docs/TOOLTIP_FEED.md): the item tooltips of the game come from the feed (core/tipfeed.js), the plugins that may see them are told by `notify`,
// and the blocks they answer with are drawn next to the tooltip of the game by the center that stays above the game (the events "ptip-show" / "ptip-hide", app/center.js), one drawing for each tooltip.
import { TooltipHub } from './core/tooltip.js';
import { placeOnScreen } from './core/tipfeed.js';
import { log } from './core/log.js';

// feed: core/tipfeed.js TipFeed; capture: game { found, front, rect }; emit(name, payload): to the centers; notify(kind, value): the plugins that may see tooltips are told
export function startTooltips({ feed, capture, emit, notify = () => {}, tickMs = 250 }) {
  const hub = new TooltipHub({
    notify,
    front: () => !!(capture.game && capture.game.front),
    show: ({ key, html, tip }) => {
      const g = capture.game, pl = g && g.found && g.rect ? placeOnScreen(tip.rect, tip.pw, tip.ph, g.rect) : null;
      if (pl) { emit('ptip-show', { mode: 2, key, html, rect: pl.rect }); log.info(`툴팁 아래에 정보를 보여 줍니다: ${key}`); }
      else log.info('툴팁 옆에 정보를 보여 주지 못했습니다: 게임 창을 찾지 못했습니다');
    },
    hide: ({ key }) => emit('ptip-hide', { mode: 2, key }),
  });
  if (feed) feed.on('item', { show: tip => hub.onShow(tip), hide: tip => hub.onHide(tip) });
  const timer = tickMs > 0 ? setInterval(() => { try { hub.tick(); } catch { /* the same */ } }, tickMs) : null;
  return { hub, stop: () => { if (timer) clearInterval(timer); } };
}
