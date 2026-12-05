// "여러 서버": the slots, the pool (take turns / overflow / rest) and the failover of the translation service
import { check, eq } from './helpers.mjs';
import * as M from '../app/core/multi.js';
import { normalize } from '../app/core/config.js';
import { RateLimited } from '../app/core/translate_rules.js';
import { TranslationService } from '../app/core/translation_service.js';
import { connKey } from '../app/core/upkeep.js';

const base = (extra = {}) => normalize({ translator: 'multi', ai_presets: [{ name: 'A', values: { api_url: 'http://a' } }, { name: 'B', values: { api_url: 'http://b' } }],
  multi_slots: [{ kind: 'ai', preset: 'A' }, { kind: 'ai', preset: 'B' }, { kind: 'google_free' }], max_parallel: 1, ...extra });

// slots
eq(M.normalizeSlots([{ kind: 'ai', preset: 'A' }, { kind: 'ai', preset: 'a' }, { kind: 'x' }, null, { kind: 'google' }, { kind: 'google' }]).map(M.slotKey), ['ai:a', 'google:'], 'no duplicates, no unknown kinds');
eq(M.normalizeSlots(new Array(20).fill(0).map((_, i) => ({ kind: 'ai', preset: 'p' + i }))).length, M.MAX_SLOTS, 'at most 8');
eq([M.normalizeWait(300), M.normalizeWait(0), M.normalizeWait(-1), M.normalizeWait(9999), M.normalizeWait('x')], [300, 0, 300, 300, 300], 'wait: 0 is allowed, bad values give the default');
eq(normalize({}).multi_mode, 'rotate', 'default mode'); eq(normalize({ multi_mode: 'overflow' }).multi_mode, 'overflow', 'overflow kept');
eq(M.renameSlots([{ kind: 'ai', preset: 'A' }, { kind: 'custom', preset: 'A' }], 'ai', 'a', 'Z'), [{ kind: 'ai', preset: 'Z' }, { kind: 'custom', preset: 'A' }], 'a rename is followed (same kind only)');
let cfg = base();
eq(M.resolveAll(cfg).length, 3, 'three servers');
eq(M.resolveAll(base({ ai_presets: [{ name: 'A', values: { api_url: 'http://a' } }] })).length, 2, 'a deleted preset is skipped');
check(M.resolveAll(cfg)[0].patch.translator === 'openai' && M.resolveAll(cfg)[0].patch.api_url === 'http://a', 'the patch has the preset values');
const idA = M.resolveAll(cfg)[0].id;
check(M.resolveAll(base({ ai_presets: [{ name: 'A', values: { api_url: 'http://a2' } }, { name: 'B', values: { api_url: 'http://b' } }] }))[0].id !== idA, 'another connection: another id');
check(!JSON.stringify(M.resolveAll(cfg).map(r => r.id)).includes('http'), 'the id has no address or key');
check(M.noServerError(normalize({ translator: 'multi' })).message.includes('슬롯'), 'no slots: an error');

// the connection tests: one per distinct connection
const keys = Object.keys(connKey(cfg));
eq(keys.filter(k => k.startsWith('multi#')).length, 3, 'one test per server'); check(!keys.includes('multi'), 'not the method itself');

// the pool with a clock
const mk = () => { let t = 0; const timers = []; const rests = [];
  const pool = new M.MultiPool({ now: () => t, schedule: (f, ms) => { const h = { f, at: t + ms / 1000 }; timers.push(h); return h; }, cancel: h => { h.dead = true; }, onRest: (r, s) => rests.push([r.label, s]) });
  return { pool, rests, tick: s => { t += s; for (const h of timers.splice(0)) if (!h.dead) { if (h.at <= t) h.f(); else timers.push(h); } }, set: s => { t = s; } }; };
{
  const { pool } = mk(), c = base({ multi_mode: 'rotate' });
  const got = []; for (let i = 0; i < 3; i++) { const r = await pool.acquire(c); got.push(r.label); pool.release(r, true); }
  eq(got, ['A', 'B', tr0('구글 (무료)')], 'take turns: each in turn');
}
{
  const { pool } = mk(), c = base({ multi_mode: 'overflow', multi_wait_ms: 0 });
  const a = await pool.acquire(c), b = await pool.acquire(c), g = await pool.acquire(c);
  eq([a.label, b.label, g.label.startsWith('A') || g.label.startsWith('B')], ['A', 'B', false], 'overflow: the first idle one, the next when it is full');
  let late = false; const w = pool.acquire(c).then(r => { late = true; return r; });
  await Promise.resolve(); check(!late, 'all full (3 in use): the next one waits');
  pool.release(a, true); const r = await w; eq(r.label, 'A', 'the freed one takes it');
}
{
  const { pool, tick } = mk(), c = base({ multi_mode: 'overflow', multi_wait_ms: 300 });
  const a = await pool.acquire(c);
  let got = null; const w = pool.acquire(c).then(r => { got = r; });
  await Promise.resolve(); check(got === null, 'only a lower one is free: the last line waits');
  tick(0.4); await w; eq(got.label, 'B', 'after the wait it goes to the lower one'); pool.release(got, true); pool.release(a, true);
}
{
  const { pool } = mk(), c = base({ multi_mode: 'overflow', multi_wait_ms: 0 });
  const a = await pool.acquire(c); const r = await pool.acquire(c); eq(r.label, 'B', 'wait 0: never waits'); pool.release(a, true); pool.release(r, true);
}
{
  const { pool, tick, rests } = mk(), c = base({ multi_mode: 'rotate' });
  let r = await pool.acquire(c); pool.release(r, false, new Error('x'));
  eq(rests, [['A', 10]], 'a failure: rest 10 s, the user is told');
  const next = await pool.acquire(c); check(next.label !== 'A', 'a resting server is not used'); pool.release(next, true);
  tick(11); const seen = new Set(); for (let i = 0; i < 3; i++) { const q = await pool.acquire(c); seen.add(q.label); pool.release(q, true); }
  check(seen.has('A'), 'back after the rest');
  const steps = []; const p2 = mk(); for (let i = 0; i < 6; i++) { p2.set(1000 * (i + 1)); const q = await p2.pool.acquire(base({ multi_slots: [{ kind: 'ai', preset: 'A' }, { kind: 'ai', preset: 'B' }] }), new Set(['ai-b'])); if (q) { p2.pool.release(q, false, new Error('e')); } }
  check(p2.rests.length >= 5, 'repeated failures keep resting');
  { const p3 = mk(), c3 = base({ multi_mode: 'overflow', multi_wait_ms: 0 }); const out = []; for (let i = 0; i < 6; i++) { p3.set(1000 * (i + 1)); const q = await p3.pool.acquire(c3); p3.pool.release(q, false, new Error('e')); } out.push(...p3.rests.filter(x => x[0] === 'A').map(x => x[1])); eq(out, [10, 30, 60, 120, 300, 300], 'the rests grow: 10, 30, 60, 120, 300 (and stay)'); }
  }
{
  const { pool, rests } = mk(), c = base({ multi_slots: [{ kind: 'ai', preset: 'A' }] });
  const r = await pool.acquire(c); pool.release(r, false, new Error('x')); eq(rests.length, 0, 'a single server never rests');
}
{
  const { pool, rests } = mk(), c = base({ multi_mode: 'rotate' });
  const r = await pool.acquire(c); pool.release(r, false, new RateLimited('429', 45)); eq(rests[0][1], 45, 'rate limit: the server asked for 45 s');
  const c2 = base({ ai_presets: [{ name: 'A', values: { api_url: 'http://a-new' } }, { name: 'B', values: { api_url: 'http://b' } }] });
  const q = await pool.acquire(c2); const q2 = await pool.acquire(c2), q3 = await pool.acquire(c2); check([q.label, q2.label, q3.label].includes('A'), 'a changed connection starts fresh (no rest)'); for (const x of [q, q2, q3]) pool.release(x, true);
}
{
  const { pool } = mk(), c = base({ multi_slots: [{ kind: 'ai', preset: 'A' }, { kind: 'ai', preset: 'B' }] });
  const a = await pool.acquire(c); pool.release(a, false, new Error('x')); const b = await pool.acquire(c); pool.release(b, false, new Error('y'));
  eq(await pool.acquire(c), null, 'all rest: no server');
  check(pool.primary(c) !== null, 'primary still gives one');
  check(M.noServerError(c, pool).message.includes('쉬고'), 'all rest: that is said');
}

// the service: a failing server hands the line to the next one
{
  const calls = [];
  const translator = { translate: async (c, text) => { calls.push(c.api_url || c.translator); if (c.api_url === 'http://a') throw new Error('down'); return 'T:' + text; } };
  const { pool } = mk();
  const svc = new TranslationService({ translator, glossary: { cacheKey: async () => '' }, getCfg: () => base(), pool, onResult: () => {} });
  const out = await svc.runMulti(base({ multi_mode: 'overflow', multi_wait_ms: 0 }), 'hello');
  eq([out, calls], ['T:hello', ['http://a', 'http://b']], 'failover: A failed, B answered, one result');
}
function tr0(s) { return s; }
