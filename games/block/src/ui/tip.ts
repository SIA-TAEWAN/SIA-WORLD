// 처음 온 사람의 첫 판 안내 (한 번 보면 끝): ① 조각 받침 위 '끌어다 놓아요' 말풍선 + 손가락 → 첫 놓기에 사라짐
// ② 이어서 '한 줄을 꽉 채우면 지워져요' → 처음 줄을 지우거나 조금 더 놓으면 사라지고 다시 나오지 않는다.
// 화면 글만 — 규칙 · 기록에는 영향 없음.
const KEY = 'sia:block:tip';

export function createTip(el: HTMLElement) {
  let seen = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();
  let step = 0, placed = 0;
  const show = (html: string, cls: string) => { el.innerHTML = html; el.className = 'tip ' + cls; };
  const hide = () => { el.className = 'tip hidden'; };
  const done = () => {
    hide(); step = 0;
    if (seen) return;
    seen = true;
    try { localStorage.setItem(KEY, '1'); } catch { /* 저장 못 함: 이번 접속 동안만 기억 */ }
  };
  return {
    /** 새 판 시작 */
    start() {
      placed = 0;
      if (seen) { hide(); return; }
      step = 1;
      show('아래 조각을 <b>끌어다</b> 판에 놓아요<span class="hand" aria-hidden="true">👇</span>', 'drag');
    },
    /** 조각 하나를 놓았다 (lines = 이번에 지운 줄 수) */
    placed(lines: number) {
      if (!step) return;
      placed++;
      if (step === 1 && !lines) { step = 2; show('가로나 세로 <b>한 줄을 꽉</b> 채우면 지워져요', 'line'); return; }
      if (lines || placed >= 6) done();
    },
    /** 조각을 끄는 동안은 흐리게 (말풍선 밑 칸도 보이게) */
    hold(on: boolean) { el.classList.toggle('dim', on); },
    /** 판이 끝나거나 화면을 떠남 */
    stop() { if (step) done(); else hide(); },
  };
}
