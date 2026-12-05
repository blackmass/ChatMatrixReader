// 여러 서버 (translation method 'multi'): the translations are shared out between several servers (slots). A slot is a preset of the AI server, a preset of the server of the user's own, or Google (free /
// with a key). Pure: no network, no program (the clock and the timers are given), tested in node.
//   mode 'rotate'   (번갈아)    the servers take the lines one after another; a server that is busy is skipped
//   mode 'overflow' (밀어내기)  the first server that is idle gets the line (slot 1 before slot 2 ...); when only a later one is idle the line waits `multi_wait_ms` for a better one; a second line
//                                that comes while one waits does not wait (the one before it goes on at once: the order of the lines stays)
// A server that fails (a limit, a time-out, an error) rests (10 s, 30 s, 1 min, 2 min, at most 5 min: longer with every failure in a row, 0 again after an answer); the line that failed goes to
// another server at once. What rests is remembered under the settings of the connection: another address / key / model / request starts again at once (the user may still be setting it up).
// With one usable server nothing rests (it is the same as a single server).
import { RateLimited, TranslateError } from './translate_rules.js';
import { tr } from './i18n.js';
import * as P from './presets.js';

export const MODES = ['rotate', 'overflow'];
export const MAX_SLOTS = 8, DEFAULT_WAIT = 300, MAX_WAIT = 5000;
export const KINDS = ['ai', 'custom', 'google_free', 'google'];
export const REST_STEPS = [10, 30, 60, 120, 300];

export const slotKey = s => s.kind + ':' + (s.preset || '').toLowerCase();
// anything -> [{ kind, preset }] (a preset by its name; Google has none), each server once, at most MAX_SLOTS
export function normalizeSlots(list) {
  const out = [];
  for (const s of Array.isArray(list) ? list : []) {
    if (!s || typeof s !== 'object' || !KINDS.includes(s.kind)) continue;
    const preset = s.kind === 'ai' || s.kind === 'custom' ? P.cleanName(s.preset) : '';
    if ((s.kind === 'ai' || s.kind === 'custom') && !preset) continue;
    const slot = { kind: s.kind, preset };
    if (out.some(x => slotKey(x) === slotKey(slot))) continue;
    out.push(slot);
    if (out.length >= MAX_SLOTS) break;
  }
  return out;
}
export const normalizeWait = v => (Number.isFinite(Number(v)) && v !== '' && v !== null && Number(v) >= 0 && Number(v) <= MAX_WAIT ? Math.round(Number(v)) : DEFAULT_WAIT);
// a preset was renamed: the slots that have it follow
export const renameSlots = (slots, kind, from, to) => (slots || []).map(s => (s.kind === kind && P.cleanName(s.preset).toLowerCase() === P.cleanName(from).toLowerCase() ? { ...s, preset: to } : s));

const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

// a slot -> what it is for the settings now: { slot, key, method ('google'|'openai'|'custom'), label, patch (what the settings get for this server), sig (short text of the connection), id (short, no secrets) }, or null
// when its preset is gone. What a preset does not have stays as the settings have it now.
export function resolve(cfg, slot) {
  let patch, label, method, conn;
  if (slot.kind === 'ai' || slot.kind === 'custom') {
    const p = P.find(cfg[slot.kind === 'ai' ? 'ai_presets' : 'custom_presets'], slot.preset);
    if (!p) return null;
    if (slot.kind === 'ai') { method = 'openai'; patch = { translator: 'openai', ...p.values }; conn = P.pick({ ...cfg, ...p.values }, P.AI_KEYS); }
    else { method = 'custom'; patch = { translator: 'custom', custom_preset: p.name, ...p.values }; conn = P.pick({ ...cfg, ...p.values }, P.CUSTOM_KEYS); }
    label = p.name;
  } else if (slot.kind === 'google_free') { method = 'google'; patch = { translator: 'google', google_free: true, google_api_key: '' }; label = tr('구글 (무료)'); conn = {}; }
  else { method = 'google'; patch = { translator: 'google', google_free: false }; label = tr('구글 (API 키)'); conn = { google_api_key: cfg.google_api_key || '' }; }
  const sig = JSON.stringify([slot.kind, conn]);
  return { slot, key: slotKey(slot), method, label, patch, sig, id: hash(sig) };
}
export const resolveAll = cfg => normalizeSlots(cfg && cfg.multi_slots).map(s => resolve(cfg, s)).filter(Boolean);
// the name a slot shows (a gone preset says so)
export function slotLabel(cfg, slot) {
  const r = resolve(cfg, slot);
  if (r) return slot.kind === 'ai' ? tr('AI 서버') + ' · ' + r.label : slot.kind === 'custom' ? tr('직접 설정한 서버') + ' · ' + r.label : r.label;
  return tr('(지운 프리셋)') + ' ' + slot.preset;
}

export const perServer = cfg => Math.min(8, Math.max(1, Math.trunc(Number(cfg && cfg.max_parallel) || 2)));

export class MultiPool {
  // onRest(resolved, seconds, error): a server was put to rest (the program tells the user)
  constructor({ now = () => performance.now() / 1000, schedule = (f, ms) => setTimeout(f, ms), cancel = h => clearTimeout(h), onRest = null } = {}) {
    Object.assign(this, { now, schedule, cancel, onRest });
    this.state = new Map();          // sig -> { active, fails, until }
    this.waiters = [];
    this.next = 0;                   // 'rotate': the place in the list where the next look starts
  }
  st(sig) { let s = this.state.get(sig); if (!s) { s = { active: 0, fails: 0, until: 0 }; this.state.set(sig, s); } return s; }
  resting(r) { return this.st(r.sig).until > this.now(); }
  // how long (seconds) until the first server that rests is back, null = none rests
  restLeft(cfg) { const t = this.now(); let m = null; for (const r of resolveAll(cfg)) { const u = this.st(r.sig).until - t; if (u > 0 && (m === null || u < m)) m = u; } return m; }

  // the server for the sending / the tests: the first that does not rest (else the first)
  primary(cfg) {
    const list = resolveAll(cfg);
    return list.find(r => list.length < 2 || !this.resting(r)) || list[0] || null;
  }

  // -> Promise of a resolved slot (`many`: more than one server: failing makes it rest), or null: no server is left (all rest, or the ones that are left were tried: `tried` = sigs). The caller gives it back with release().
  acquire(cfg, tried = new Set()) {
    const list = resolveAll(cfg);
    if (this.state.size > 60) for (const [k, s] of this.state) if (!s.active && !s.fails && s.until < this.now() && !list.some(r => r.sig === k)) this.state.delete(k);
    return new Promise(resolve => {
      const w = { list, many: list.length > 1, tried, mode: cfg.multi_mode === 'overflow' ? 'overflow' : 'rotate', wait: normalizeWait(cfg.multi_wait_ms) / 1000, limit: perServer(cfg), since: this.now(), timer: 0, resolve };
      this.waiters.push(w);
      this.pump();
    });
  }

  release(r, ok, err = null) {
    const s = this.st(r.sig);
    s.active = Math.max(0, s.active - 1);
    if (ok) { s.fails = 0; s.until = 0; }
    else if (r.many) {
      s.fails++;
      const step = REST_STEPS[Math.min(s.fails, REST_STEPS.length) - 1];
      const secs = err instanceof RateLimited ? Math.max(step, Math.min(300, Math.ceil(Number(err.delay) || 0))) : step;
      s.until = this.now() + secs;
      if (this.onRest) { try { this.onRest(r, secs, err); } catch { /* telling the user is not the matter of the pool */ } }
    }
    this.pump();
  }

  pump() {
    const now = this.now();
    for (let i = 0; i < this.waiters.length;) {
      const w = this.waiters[i];
      const cand = w.list.filter(r => !w.tried.has(r.sig) && (!w.many || !this.resting(r)));
      if (!cand.length) { this.drop(i); w.resolve(null); continue; }
      const idle = cand.filter(r => this.st(r.sig).active < w.limit);
      if (!idle.length) { i++; continue; }
      let pick;
      if (w.mode === 'rotate') {
        const n = w.list.length;
        for (let k = 0; k < n && !pick; k++) { const r = w.list[(this.next + k) % n]; if (idle.includes(r)) { pick = r; this.next = (this.next + k + 1) % n; } }
      } else {
        pick = idle[0];
        const last = i === this.waiters.length - 1, left = w.since + w.wait - now;
        if (pick !== cand[0] && last && w.wait > 0 && left > 0) {          // (a better server may be free soon; the lines that came after this one never wait: this is the last one)
          if (!w.timer) w.timer = this.schedule(() => { w.timer = 0; this.pump(); }, Math.ceil(left * 1000) + 1);
          i++; continue;
        }
      }
      this.drop(i);
      this.st(pick.sig).active++;
      w.resolve({ ...pick, many: w.many });
    }
  }
  drop(i) { const [w] = this.waiters.splice(i, 1); if (w.timer) { this.cancel(w.timer); w.timer = 0; } }
}

export const sharedPool = new MultiPool();
// when no server is left for a line: what to tell
export function noServerError(cfg, pool = sharedPool) {
  if (!resolveAll(cfg).length) return new TranslateError(tr('여러 서버에 쓸 수 있는 슬롯이 없습니다 (옵션 → 번역 → 여러 서버)'));
  const left = pool.restLeft(cfg);
  return new TranslateError(tr('모든 서버가 쉬고 있습니다 (오류가 난 서버는 잠시 쉽니다){left}', { left: left === null ? '' : ' · ' + tr('가장 빨리 돌아오는 서버: {n}초 뒤', { n: Math.ceil(left) }) }));
}
