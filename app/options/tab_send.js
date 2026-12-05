// 보내기: what you type in the send box (Shift+Enter) is translated and put on the clipboard.
import { LANGS } from '../core/translate_rules.js';
import { DEFAULT_SEND_PROMPT, DEFAULT_SEND_EXTRA_PROMPT } from '../core/prompts.js';
import { windowMode } from '../core/winconf.js';
import { isMac } from '../platform.js';

const different = cfg => cfg.prompt_update_notice && (cfg.send_prompt || '').trim() !== DEFAULT_SEND_PROMPT.trim();

export default {
  id: 'send', title: '보내기', subtitle: '내가 쓴 말을 번역해서 보내기',
  cards: [
    { title: '보내기', note: '단축키를 누르면 입력칸이 열립니다. 쓴 말을 번역해서 클립보드에 넣고, 채팅창에 붙여 넣으면 됩니다. 입력칸 앞의 작은 칸에는 /w 이름 같은 말 상대를 적을 수 있습니다. ※ 애드온의 "와우 입력창으로 번역하기"(게임의 채팅 입력칸에서 Shift+Enter)와는 둘 중 하나만 쓰세요. 그 옵션이 켜져 있으면 단축키가 Shift+Enter일 때 이 실행 동안 단축키가 멈춥니다(설정은 바뀌지 않습니다). 번역 방식과 보내는 언어, 자동 붙여넣기는 두 방식이 같은 설정을 씁니다.', rows: [
      { key: 'send_enabled', type: 'check', label: '보내기 사용', keywords: '번역 입력 채팅' },
      { key: 'name_click', type: 'check', label: '이름 누르기', keywords: '귓속말 귓말 whisper /w 이름 클릭 화자',
        note: '번역창의 "[이름]: 내용" 줄에서 이름을 누르면 그 사람에게 귓속말을 쓸 수 있게 합니다. 보내기를 쓰는 중이면 입력칸이 열리면서 왼쪽 칸에 "/w 이름"이 들어가고 글을 쓰는 칸에 포커스가 갑니다. 보내기가 꺼져 있거나 번역 방식이 꺼져 있거나 와우 창을 찾지 못하면 "/w 이름 "이 클립보드에 복사되니, 게임에서 Enter로 채팅창을 열고 Ctrl+V로 붙여 넣으세요(자동으로 붙여 넣지는 않습니다). 이름이 "[이름]:" 모양으로 보이는 대화(일반, 외침, 파티, 공격대, 던전, 길드, 귓속말, 번호 채널)에서만 되고, "이름이 ~했다" 같은 감정 표현, NPC 대사, 배틀넷 귓속말, 이름을 숨기는 창 설정에서는 되지 않습니다. 링크를 누를 때와 같아서, 클릭이 통과하는 창에서는 상호작용 키를 누른 채로 눌러야 합니다.' },
      { key: 'send_hotkey', type: 'hotkey', label: '단축키', keywords: '핫키 hotkey shift enter 키패드 넘버패드 numpad', note: 'Ctrl, Alt, Shift 중 하나 이상과 키를 고릅니다. 단 하나의 예외로, 오른쪽 숫자 키패드의 Enter인 "Enter(Num)"는 Ctrl, Alt, Shift 없이 혼자서도 쓸 수 있습니다. 이 키는 게임에서도 Enter라서, 누르면 입력칸과 함께 게임의 채팅창도 열립니다.' },
      { key: 'send_hotkey_side', type: 'select', label: '보조키 위치', keywords: '왼쪽 오른쪽 shift ctrl alt 좌우 실수', unsupported: () => (isMac ? 'Mac에서는 이 설정이 무시됩니다 (Windows에서만 됩니다)' : ''),
        options: [['both', '둘 다'], ['left', '왼쪽만'], ['right', '오른쪽만']],
        hints: { both: '왼쪽과 오른쪽 Ctrl, Alt, Shift를 모두 단축키로 인정합니다. (기본)', left: '왼쪽 Ctrl, Alt, Shift만 인정합니다. 오른쪽 키로는 열리지 않습니다.', right: '오른쪽 Ctrl, Alt, Shift만 인정합니다. 왼쪽 키로는 열리지 않습니다.' },
        note: '단축키의 Ctrl, Alt, Shift를 키보드의 어느 쪽 키로 눌러야 인정할지 정합니다. 전투 중에 급하게 채팅을 치려고 Shift와 Enter를 같이 눌러서 입력칸이 열리는 일이 잦다면, 그 손에 맞춰 "왼쪽만" 또는 "오른쪽만"으로 바꾸세요. 예를 들어 오른손으로 Shift와 Enter를 누르는 습관이면 "왼쪽만"으로 두고 단축키는 왼손 Shift로 누릅니다. 이 설정은 Windows에서만 되고, Mac에서는 무시됩니다. Enter(Num)처럼 Ctrl, Alt, Shift가 필요 없는 단축키에는 영향이 없습니다.' },
      { key: 'send_lang', type: 'combo', list: LANGS, label: '보내는 언어', placeholder: 'Português, ar 처럼', keywords: '영어 상대 언어 번역할 언어 목표',
        note: '내가 쓴 말을 이 언어로 바꿔 보냅니다. 목록에 없으면 "직접 입력"에 언어 이름이나 구글 언어 코드를 쓰세요.' },
      { key: 'send_route', type: 'select', label: '번역 방식', keywords: '구글 ai 서버 라우트',
        options: [['default', '번역 탭의 방식 따름'], ['google_free', '구글 (무료)'], ['google', '구글 (API 키)'], ['openai', 'AI 서버'], ['custom', '직접 설정한 서버']] },
      { key: 'send_show_log', type: 'check', label: '보낸 말 표시', keywords: '로그 ↗', note: '끄면 게임에서 돌아온 내 채팅 줄로만 보입니다.' },
      { key: 'send_back_check', type: 'check', label: '보낸 말 재번역 확인', keywords: '재번역 역번역 확인 검증 보내기 번역 다시',
        unsupported: cfg => (cfg.send_show_log ? '' : '"보낸 말 표시"를 켜야 합니다'),
        note: ['켜면 보낸 말이 번역창에 "[보내기]" 줄로 보이고, 그 아래에 그 글을 다시 내 언어(목표 언어)로 번역한 "[재번역]" 줄이 붙습니다. 보낸 말이 내가 쓴 뜻과 같은지 확인하는 용도입니다.',
          '번역은 번역 탭의 방식(받는 말과 같은 방식과 단어장)으로 한 번 더 요청하므로, 보낼 때마다 요청이 하나 늘어납니다. 같은 글은 캐시가 있어 다시 요청하지 않습니다. 같은 번역기가 되돌리면 번역의 어색함이 가려질 수 있으니 참고로만 보세요.'] },
      { key: 'send_place', type: 'select', label: '입력칸이 열리는 곳', unsupported: cfg => (windowMode(cfg, 1) === 0 ? '메인 창이 일반 창이면 입력칸은 창 안 맨 아래에 있습니다' : ''), keywords: '위치 아래 위 입력줄 가려짐 화면 밖',
        options: [['auto', '자동 (번역창 아래, 화면에서 잘리면 위)'], ['below', '항상 번역창 아래'], ['above', '항상 번역창 위']],
        note: '"항상" 방식에서도 화면 밖으로 나가지는 않습니다. 번역창이 화면 가장자리에 붙어 있으면 번역창과 조금 겹칠 수 있습니다.' },
      { key: 'send_autopaste', type: 'check', label: '자동 붙여넣기', keywords: '붙여넣기 paste',
        note: '끄면 번역이 끝난 뒤 직접 Ctrl+V를 누릅니다. 켜면 게임의 채팅 입력칸이 열려 있을 때 프로그램이 대신 눌러 줍니다.' },
    ] },
    { title: 'AI 프롬프트', note: 'AI 서버나 직접 설정한 서버(LLM)로 번역할 때만 쓰입니다.', rows: [
      { key: 'send_extra_prompt', type: 'textarea', rows: 3, label: '추가 지시', keywords: '말투 스타일',
        note: '기본 프롬프트 끝에 덧붙습니다. 비워 두면 쓰지 않습니다. 영어로 쓰기를 권합니다.' },
      { type: 'examples', target: 'send_extra_prompt', label: '예시 (눌러서 위 칸에 넣기)', keywords: '예문 말투 해적 반말 존댓말',
        items: [['자연스럽게', DEFAULT_SEND_EXTRA_PROMPT], ['존댓말로', 'Write in a polite, formal tone, like talking to a stranger.'],
          ['반말로 짧게', 'Write casually and keep it short.'], ['해적 말투로', 'Always write the message in the style of a pirate.']] },
      { key: 'send_prompt', type: 'textarea', rows: 14, label: '기본 프롬프트', keywords: '지시 system 프롬프트',
        note: '{send_lang}은 위에서 고른 언어로 바뀝니다. 잘 모르면 건드리지 마세요. "기본값"으로 되돌릴 수 있습니다.' },
      { type: 'notice', label: '', show: different,
        text: '지금 프롬프트는 프로그램에 들어 있는 최신 기본 프롬프트와 다릅니다. 직접 고치신 게 아니라면 "기본값"으로 되돌려 최신 버전을 받는 것을 권장합니다. (알림은 단어장·프롬프트 탭에서 끌 수 있습니다)' },
    ] },
  ],
  dot: different,
};
