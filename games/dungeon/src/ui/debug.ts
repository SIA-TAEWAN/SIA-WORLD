/**
 * 확인용 표시 (시아보글 games/bubble/src/ui/debug.ts 를 그대로 옮김): 시아보글 둘이 하기에서 실제 기기(아이폰 방장 · 안드로이드 손님)만 바로 끊기는 문제를 찾으려고
 * 방 연결에서 일어난 일과 잡히지 않은 오류를 화면 아래에 글자로 보여 준다. 사용자가 그 글자를 읽어 준다.
 * 둘이 하기 방에 들어가면 켜지고(debugOn), 주소에 ?debug=1 이면 처음부터. 원인을 찾으면 debugOn 호출을 지운다.
 */
declare const __BUILD__: string | undefined;
/** 배포한 커밋 앞 7자 — 두 기기가 같은 버전인지 본다 */
const BUILD = typeof __BUILD__ !== 'undefined' && __BUILD__ ? __BUILD__ : 'dev';
let on = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === '1';
let box: HTMLElement | null = null;
const events: string[] = [];
let status = '';
const t0 = typeof performance !== 'undefined' ? performance.now() : 0;

function draw() {
  if (!on || typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body) return;
  if (!box) {
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;font:10px/1.25 monospace;color:#fff;background:rgba(0,0,0,.72);padding:2px 6px;pointer-events:none;white-space:pre-wrap;word-break:break-all';
    document.body.appendChild(box);
  }
  box.textContent = [`버전 ${BUILD}  ${status}`, ...events].filter(Boolean).join('\n');
}

export function debugOn() { on = true; draw(); }

/** 지금 상태 한 줄 (계속 바뀌는 값) */
export function debugLine(text: string) { status = text; draw(); }

/** 일어난 일 한 줄 (최근 10개, 앞에 시작 뒤 지난 초) */
export function debugEvent(text: string) {
  const t = typeof performance !== 'undefined' ? ((performance.now() - t0) / 1000).toFixed(1) : '0';
  events.push(`${t}s ${text}`.slice(0, 200));
  if (events.length > 10) events.shift();
  draw();
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => debugEvent(`ERR ${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => debugEvent(`REJ ${String((e.reason as Error)?.message ?? e.reason)}`));
  document.addEventListener('visibilitychange', () => debugEvent(document.hidden ? '화면 숨김' : '화면 다시 보임'));
  window.addEventListener('offline', () => debugEvent('인터넷 끊김(offline)'));
  window.addEventListener('online', () => debugEvent('인터넷 다시(online)'));
  window.addEventListener('pagehide', () => debugEvent('pagehide'));
}
