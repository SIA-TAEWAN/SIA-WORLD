// 깬 판의 두 번째 목표 (화면에만): 내 턴 수를 그 판의 최소 풀이 턴(levels.ts minTurns)과 견준다.
// 서버 기록 · 해피코인 · 미션과는 상관없다 (미션 'best' 는 _shared/hive/missions.ts runStats 가 같은 값으로 따로 센다).
// 최소 턴은 큰 판에서는 빔 탐색으로 찾은 위쪽 값이라 (PRD 8) 그보다 적게 깰 수도 있다 → '빨라요' 줄.

export interface ParView {
  /** 최소 턴보다 몇 턴 더 썼나 (0 = 최소, 음수 = 최소보다 적게) */
  over: number;
  /** 최소 턴 이하 (미션의 '가장 적은 턴' 판정과 같다) */
  best: boolean;
  /** 결과 창에 쓰는 글 */
  text: string;
}

const fmt = (n: number) => n.toLocaleString('ko-KR');
/** 깬 판의 턴 수를 최소 턴과 견준다 */
export function parOf(level: { minTurns: number }, turns: number): ParView {
  const over = turns - level.minTurns;
  const text = over > 0 ? `최소 턴 +${fmt(over)}` : over === 0 ? '🏅 최소 턴 달성!' : `🏅 최소 턴보다 ${fmt(-over)}턴 빨라요!`;
  return { over, best: over <= 0, text };
}
/** 결과 창 한 줄 (숫자 칸 바로 아래) */
export function parHtml(v: ParView): string {
  return `<div class="par"><span class="${v.best ? 'best' : ''}">${v.text}</span></div>`;
}
