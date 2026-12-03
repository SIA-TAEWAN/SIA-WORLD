/**
 * 확인용 표시 (주소에 ?debug=1 일 때만): 잡히지 않은 오류와 둘이 하기 연결 상태를 화면 아래에 글자로 보여 준다.
 * 실제 기기(아이폰 · 안드로이드)에서만 나는 문제를 사용자가 읽어 줄 수 있게.
 */
export const DEBUG = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === '1';

let box: HTMLElement | null = null;
const errs: string[] = [];
let status = '';

function draw() {
  if (!DEBUG) return;
  if (!box) {
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;font:11px/1.3 monospace;color:#fff;background:rgba(0,0,0,.7);padding:2px 6px;pointer-events:none;white-space:pre-wrap;word-break:break-all';
    document.body.appendChild(box);
  }
  box.textContent = [status, ...errs].filter(Boolean).join('\n');
}

/** 연결 상태 한 줄 */
export function debugLine(text: string) {
  if (!DEBUG) return;
  status = text;
  draw();
}

if (DEBUG) {
  const add = (m: string) => { errs.push(m.slice(0, 240)); if (errs.length > 4) errs.shift(); draw(); };
  window.addEventListener('error', (e) => add(`ERR ${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => add(`REJ ${String((e.reason as Error)?.message ?? e.reason)}`));
}
