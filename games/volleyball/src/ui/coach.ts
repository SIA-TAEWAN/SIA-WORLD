/**
 * 처음 하는 사람 안내 (첫 3분 검토, 2026-12-10).
 * - 첫 AI 대전 직전에 한 번: 무엇을 하는 게임인지 · 버튼 셋의 뜻 (보고 나면 다시 안 뜬다)
 * - 처음 몇 판(TIP_MATCHES) 동안 실점하면 큰 글자 아래에 짧은 요령 한 줄
 * 이 기기(localStorage)에만 적는다. 경기 규칙 · 기록과는 상관없다.
 */
import { stage } from './app';
import { sfx } from './sfx';

const SEEN_KEY = 'siavolley:coached';
const PLAYS_KEY = 'siavolley:aiPlays';
/** 이 판 수까지 실점 요령을 보여 준다 */
const TIP_MATCHES = 3;

const get = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const set = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* 저장 못 해도 계속 */
  }
};

/** 시작한 AI 대전 수 (이 기기) */
export const aiPlays = () => Number(get(PLAYS_KEY)) || 0;
/** AI 대전을 하나 시작했다 */
export const countAiPlay = () => set(PLAYS_KEY, String(aiPlays() + 1));
/** 실점했을 때 보여 줄 요령 (처음 몇 판만, 아니면 '') — n: 이번 판에서 몇 번째 실점인가 */
export function missTip(n: number): string {
  if (aiPlays() > TIP_MATCHES) return '';
  // 세 번째 실점은 경기 끝이라 큰 글자가 '패배…' 다: 그 요령은 결과 화면(result.ts)에
  return n <= 1 ? '공이 떨어질 곳 밑으로 먼저 가요' : '내 서브는 점프해서 쳐 넘겨요';
}

/** 처음이면 하는 방법 창을 띄우고, 닫으면 go(). 본 적 있으면 바로 go() */
export function coachThen(go: () => void) {
  if (get(SEEN_KEY)) return go();
  const dim = document.createElement('div');
  dim.className = 'dim';
  dim.innerHTML = `<div class="dialog coach" role="dialog" aria-modal="true" aria-label="하는 방법">
    <h3>🏐 이렇게 해요</h3>
    <div class="row"><span>공이 <b class="em">내 쪽 바닥</b>에 떨어지면 상대 점수! 머리로 받아서 넘겨요</span></div>
    <div class="row"><span><b class="key">◀</b><b class="key">▶</b> 공 밑으로 달려가요</span></div>
    <div class="row"><span><b class="key jump">점프</b> 뛰면서 치면 더 세게 날아가요</span></div>
    <div class="row"><span>🙌 내 서브는 공이 머리 위로 떨어져요. 가만히 있지 말고 쳐 넘겨요</span></div>
    <div class="row"><span>🏆 <b class="em">3점</b>을 먼저 내면 이겨요</span></div>
    <div class="actions"><button class="btn primary big" data-go>시작 ▶</button></div></div>`;
  dim.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('[data-go]')) return;
    sfx('toggle');
    set(SEEN_KEY, '1');
    dim.remove();
    go();
  });
  stage.append(dim);
}
