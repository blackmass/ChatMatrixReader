// pipeline.js against the events the 2.0 Python pipeline produced for the same lines (tests/golden/pipeline.json)
import fs from 'node:fs';
import path from 'node:path';
import { Pipeline, codePrefix } from '../app/core/pipeline.js';
import { log } from '../app/core/log.js';
import { HERE, check, eq, canon } from './helpers.mjs';

log.quiet = true;
const G = JSON.parse(fs.readFileSync(path.join(HERE, 'golden', 'pipeline.json'), 'utf8').replace(/음성 인식이 종료되었습니다 \(코드/g, '음성 인식이 예상과 달리 종료되었습니다 (코드').replace(/자세한 내용: [^"]*chatmatrix_stt\.log/g, '자세한 내용: logs/chatmatrix.log'));       // (3.0 words: an engine that ends by itself; the log of 3.0)
const clock = () => '12:00:00';

class FakeService {
  constructor() { this.sent = []; this.ok = true; }
  submit(token, text, route = null) { if (this.ok) this.sent.push([token, text, route]); return this.ok; }
}

for (const run of G.runs) {
  const svc = new FakeService();
  const p = new Pipeline({ getCfg: () => run.cfg, translations: svc, getWindows: () => run.windows, clock });
  const got = [];
  for (const [ch, id, who, text, cls, base] of run.steps) {
    const evs = p.onLine({ channel: ch === '!RS' ? '@RS' : ch, id, sender: who, text, cls, base });       // (the golden is the 2.0 answer, where the end of the restriction is "!RS"; in 3.x it is the command "@RS")
    got.push(evs);
    for (const e of evs) {
      if (e.type === 'LineAdded' && e.pending) {
        const sent = svc.sent.at(-1)[1], n = e.line.id;
        got.push(p.onTranslation(n, n % 11 === 0 ? null : '번역: ' + sent, n % 7 === 0 ? 'boom' : null));
      }
    }
  }
  let bad = 0;
  check(got.length === run.events.length, `${run.name}: ${got.length} event groups, want ${run.events.length}`);
  for (let i = 0; i < Math.min(got.length, run.events.length); i++) {
    if (canon(got[i]) !== canon(run.events[i]) && bad++ < 3) eq(got[i], run.events[i], `${run.name} group ${i}`);
    else if (!bad) check(true, '');
  }
  check(canon(svc.sent) === canon(run.sent), run.name + ' requests sent to the translator');
  console.log(`  ${run.name}: ${got.length} groups, ${bad} differ`);
}

{
  const p = new Pipeline({ getCfg: () => G.runs[0].cfg, translations: new FakeService(), getWindows: () => [], clock });
  const pieces = [['S', 1, 'A', 'first part \x05'], ['S', 2, 'A', '\x05second part'], ['S', 3, 'B', 'x\x05']].map(([channel, id, sender, text]) => ({ channel, id, sender, text, cls: '', base: -1 }));
  const evs = [...p.onLines(pieces, 10.0), ...p.tick(10.5), ...p.tick(12.0)];
  check(canon(evs) === canon(G.joined), 'long messages through onLines/tick');
  const vev = G.voice_in.map(m => p.onVoice(m));
  check(canon(vev) === canon(G.voice), 'voice messages');
  const stopped = p.onVoice({ type: 'exit', code: 0, expected: true }), crashed = p.onVoice({ type: 'exit', code: 3 });
  check(stopped.every(e => e.type !== 'Notice') && crashed.some(e => e.type === 'Notice' && e.text.includes('코드 3') && e.text.includes('logs/chatmatrix.log')), 'an engine that was stopped on purpose ends without a notice; one that ended by itself says so, with the code and the log');
}

// an answer from the cache arrives INSIDE submit(): the window must hear "LineAdded" first, then "Translated"
{
  let p;
  const svc = { submit(token) { published.push(...p.onTranslation(token, '캐시 번역', null)); return true; } };
  const published = [];
  p = new Pipeline({ getCfg: () => G.runs[0].cfg, translations: svc, getWindows: () => [], clock });
  const evs = p.onLine({ channel: 'S', id: 77, sender: 'A', text: 'hello there friend', cls: '', base: -1 });
  const kinds = evs.map(e => e.type);
  check(kinds[0] === 'LineAdded' && kinds.includes('Translated') && published.length === 0, 'a cached translation comes after its line: ' + kinds.join());
}

// ---- the sent text and its re-translation ("[보내기]" / "[재번역]", the option "보낸 말 재번역 확인")
{
  const svc = new FakeService();
  const cfg = { translator: 'google_free', target_lang: 'ko', show_time: false, channels: [], win1_off: [], head_mode: 'basic' };
  const p = new Pipeline({ getCfg: () => cfg, translations: svc, getWindows: () => [], clock });
  const evs = p.onLine({ channel: '!SND', id: 0, sender: '', text: 'Hello, are you looking for a group?', cls: '', base: -1 });
  const added = evs.find(e => e.type === 'LineAdded');
  check(!!added && added.line.code === '!SND', 'the sent text is a line of the code !SND');
  check(added && added.line.translatable === true && added.pending === true, 'the sent text is translated (back into the target language)');
  const label = added.line.pieces.map(x => x.text).join('') + (added.line.head ?? '');
  check(svc.sent.length === 1 && svc.sent[0][1].includes('Hello'), 'the translator is asked once, for the sent text');
  const done = p.onTranslation(added.line.id, '안녕하세요, 파티를 찾고 계신가요?', null).find(e => e.type === 'Translated');
  check(!!done && done.pieces[0].text === '[재번역] ', 'the translation starts with its label "[재번역] ": ' + (done && done.pieces[0] && done.pieces[0].text));
  check(done.pieces.map(x => x.text).join('').includes('파티를 찾고'), 'and holds the translated words');
}
{
  const svc = new FakeService();
  const cfg = { translator: 'google_free', target_lang: 'ko', show_time: false, channels: [], win1_off: [], head_mode: 'basic' };
  const p = new Pipeline({ getCfg: () => cfg, translations: svc, getWindows: () => [], clock });
  const added = p.onLine({ channel: '!SND', id: 0, sender: '', text: 'Hello there', cls: '', base: -1 }).find(e => e.type === 'LineAdded');
  const first = added.line.pieces[0].text;
  check(first === '[Send] ' || first === '[보내기] ', 'the label of the sent text is the first piece of its words (not of the head): ' + JSON.stringify(first));
  check(added.line.pieces.map(x => x.text).join('').endsWith('Hello there'), 'followed by the sent text');
  check(['detail', 'basic', 'nochan', 'body'].every(m => codePrefix('!SND', m) === ''), 'and the head has no mark of its own in any head mode');
}
