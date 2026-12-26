/**
 * 결과 창의 별 조건 표시: 클리어 · 한 명도 쓰러지지 않음 · 빠른 클리어 가운데 채운 것.
 * 별의 개수 순서가 아니다 — 별 2개는 '모두 생존' 일 수도 '빨리 깸' 일 수도 있다 (규칙: rules.ts 의 finish, 별 = 1 + 생존 + 빠름).
 * 서버가 쓰러진 수 · 턴 수를 보내지 않았으면 (옛 답) 별의 개수만큼 앞에서부터 켠다.
 */
export function starCrit(out: { stars?: number; deaths?: number; rounds?: number }, fastRounds: number): [boolean, boolean, boolean] {
  if (out.deaths == null || out.rounds == null) { const n = out.stars ?? 0; return [n > 0, n > 1, n > 2]; }
  return [true, out.deaths === 0, out.rounds <= fastRounds];
}
