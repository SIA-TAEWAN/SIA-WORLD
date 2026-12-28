/**
 * 판 화면의 글자를 정하는 작은 계산 (화면 없이: tests/hud.test.ts). 규칙은 바꾸지 않는다 — 보여 줄 것만 고른다.
 */

/**
 * 위쪽 '라운드 N' 에 쓸 숫자.
 * 준비 완료 입력이 판에 들어가면 판의 round 는 이미 다음 라운드다. 라운드 결과가 떠 있는 동안 (justPlayed) 과 판이 끝난 뒤에는
 * 방금 싸운 라운드 (= 지난 라운드 수) 를 보여 준다.
 */
export const shownRound = (m: { round: number; phase: string; history: number[] }, justPlayed = false): number =>
  (m.phase === 'over' || justPlayed) && m.history.length ? m.history.length : m.round;

export interface DamageRow { u: string; d: number }
/**
 * '준 피해' 표의 줄: 칸마다 온 피해를 유닛마다 하나로 모은다 (같은 유닛이 두 칸에 서 있어도 한 줄), 많이 준 순서로 top 줄.
 * 피해가 같으면 먼저 나온 칸의 유닛이 위 (줄이 틱마다 뒤바뀌지 않게).
 */
export function damageRows(board: ({ u: string } | null)[], dealt: number[], top = 5): DamageRow[] {
  const rows: DamageRow[] = [];
  board.forEach((c, i) => {
    if (!c) return;
    const d = dealt[i] ?? 0;
    const row = rows.find((r) => r.u === c.u);
    if (row) row.d += d; else rows.push({ u: c.u, d });
  });
  return rows.map((r, i) => ({ r, i })).sort((x, y) => y.r.d - x.r.d || x.i - y.i).slice(0, top).map((x) => x.r);
}
