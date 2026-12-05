// 방송: the broadcast output (docs/HANDOFF.md 4-0dh). A web server on this PC's own address (127.0.0.1) gives the text of a translation window to a browser source of OBS: the game capture of OBS does not have the
// translation windows (they are windows of another program), the browser source does. Only the text, on a transparent ground; the look is the one of the window. Off until it is turned on.
import { tr } from '../core/i18n.js';
import * as settings from '../settings.js';
import { nameFor } from '../winname.js';
import { chatWindows } from '../core/obsconfig.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const { emit, listen } = window.__TAURI__.event;

let state = { running: false, port: 0, error: '', clients: 0 };            // what the hub says (app/obs_host.js 'obs-state')
const redraws = new Set();
listen('obs-state', e => { state = e.payload || state; for (const f of [...redraws]) f(); });
emit('obs-hello', {});

const copy = async text => { try { await window.__TAURI__.clipboardManager.writeText(text); return true; } catch { return false; } };

// the status and the address of every window with a chat
function panel() {
  const root = el('div', 'obs-panel'), status = el('div', 'obs-status'), list = el('div', 'obs-list');
  root.append(status, list);
  function draw() {
    const cfg = settings.cfg(), on = cfg.obs_enabled === true, port = state.running ? state.port : (Number(cfg.obs_port) || 5390);
    status.textContent = '';
    status.className = 'obs-status' + (state.error ? ' bad' : state.running ? ' ok' : '');
    status.append(state.error ? tr('시작하지 못했습니다: {error}', { error: state.error })
      : state.running ? tr('켜져 있음 · 포트 {port} · 연결된 화면 {n}개', { port: state.port, n: state.clients })
      : on ? tr('시작하는 중…') : tr('꺼져 있음'));
    list.textContent = '';
    for (const id of chatWindows(cfg)) {
      const url = `http://127.0.0.1:${port}/?win=${id}`, row = el('div', 'obs-row' + (state.running ? '' : ' dim'));
      const name = el('span', 'obs-name', nameFor(cfg, id)), code = el('code', 'obs-url', url), btn = el('button', 'btn', tr('복사'));
      btn.onclick = async () => { const ok = await copy(url); btn.textContent = ok ? tr('복사했습니다') : tr('복사하지 못했습니다'); setTimeout(() => { btn.textContent = tr('복사'); }, 1500); };
      row.append(name, code, btn);
      list.append(row);
    }
  }
  draw();
  redraws.add(draw);
  const off = settings.onChange(() => { if (!root.isConnected && root.dataset.seen) { redraws.delete(draw); off(); return; } if (root.isConnected) root.dataset.seen = '1'; draw(); });
  return root;
}

export default {
  id: 'broadcast', title: '방송', subtitle: '방송 화면(OBS)에 번역창의 글 보내기',
  cards: [
    { title: '방송 출력', note: '게임 캡처로 방송하면 번역창은 나오지 않습니다(다른 프로그램의 창이라서). 이 기능은 이 PC 안에서만 열리는 주소(127.0.0.1)로 번역창의 글만 내보냅니다. OBS의 "브라우저" 소스에 아래 주소를 넣으면 번역창과 같은 글이 같은 모양으로 나옵니다. 배경은 투명하고, 크기와 위치, 흐림 같은 것은 OBS에서 정합니다.', rows: [
      { key: 'obs_enabled', type: 'check', label: '방송 출력 사용', keywords: 'obs 방송 스트리밍 브라우저 소스 스트리머 번역창 캡처',
        note: '끄면 아무것도 열리지 않습니다(기본). 켜면 프로그램을 켤 때 함께 시작합니다.' },
      { key: 'obs_port', type: 'number', label: '포트', min: 1024, max: 65535, keywords: '포트 port 주소 obs',
        note: '이미 다른 프로그램이 쓰는 포트이면 시작하지 못하고 이유가 아래에 나옵니다. 바꾸면 주소도 바뀌니 OBS의 주소도 고쳐야 합니다.' },
      { type: 'custom', block: true, key: 'obs_panel', label: '', keywords: '방송 주소 복사 obs', build: () => panel() },
      { type: 'info', label: '쓰는 법', text: () => tr('OBS의 소스에서 "+" → "브라우저"를 고르고 위의 주소를 "URL"에 붙여 넣습니다. 가로와 세로는 번역창이 놓일 크기로 정하세요. 창마다 주소가 따로입니다(주소 끝의 win= 번호). 번역창의 모든 글 설정(글꼴, 크기, 색, 그림자, 외곽선, 사라지는 시간, 채널)이 그대로 따라가고, 바꾸면 바로 반영됩니다.') },
      { type: 'info', label: '알아 둘 것', text: () => tr('프로그램이 켜져 있어야 글이 나옵니다. 꺼져 있다가 다시 켜지면 OBS의 소스가 알아서 다시 붙습니다. 글만 나오고 탭, 마우스 조작, 툴팁은 없습니다. 이 주소는 이 PC에서만 열립니다.') },
    ] },
  ],
};
