// 깬 판의 두 번째 목표 (화면에만): 내 움직임 수를 그 판의 기준 움직임(levels.ts par)과 견준다.
// 서버 기록 · 해피코인 · 미션과는 상관없다 (미션 'best' · 'lean' 은 _shared/bls/missions.ts runStats 가 같은 값으로 따로 센다).
// 기준은 풀이기가 찾은 답이라 참 최소의 위쪽 값이다 → 그보다 적게 깰 수도 있다 ('적어요' 줄).

export interface ParView {
  /** 기준보다 몇 번 더 움직였나 (0 = 기준, 음수 = 기준보다 적게) */
  over: number;
  /** 기준 안 (미션의 '기준 움직임 안으로' 판정과 같다) */
  best: boolean;
  /** 결과 창에 쓰는 글 */
  text: string;
}

const fmt = (n: number) => n.toLocaleString('ko-KR');
/** 깬 판의 움직임 수를 기준과 견준다 */
export function parOf(level: { par: number }, moves: number): ParView {
  const over = moves - level.par;
  const text = over > 0 ? `기준 움직임 +${fmt(over)}` : over === 0 ? '🏅 기준 움직임 달성!' : `🏅 기준보다 ${fmt(-over)}번 적어요!`;
  return { over, best: over <= 0, text };
}
/** 결과 창 한 줄 (숫자 칸 바로 아래) */
export function parHtml(v: ParView): string {
  return `<div class="par"><span class="${v.best ? 'best' : ''}">${v.text}</span></div>`;
}
