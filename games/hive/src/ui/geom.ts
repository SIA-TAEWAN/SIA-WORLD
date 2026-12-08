// 벌집 판 자리 셈 (화면 그리기 전용): 꼭짓점이 위인 육각형, 홀수 줄이 반 칸 오른쪽 (규칙 config.ts 와 같은 배치)
export const SQ3 = Math.sqrt(3);
export interface Layout { w: number; h: number; R: number; pad: number; W: number; H: number }

/** 칸 반지름 R 일 때 판 크기 (pad = 둘레 여백, 캐릭터 머리가 위로 나오는 만큼 위쪽은 더) */
export function layoutOf(w: number, h: number, R: number): Layout {
  const pad = Math.round(R * 0.35);
  return { w, h, R, pad, W: Math.ceil((w + 0.5) * SQ3 * R + pad * 2), H: Math.ceil((1.5 * h + 0.5) * R + pad * 2 + R * 0.6) };
}
/** 주어진 너비 · 높이에 맞는 가장 큰 R */
export function fitR(w: number, h: number, maxW: number, maxH: number, cap = 46): number {
  const byW = (maxW - 4) / ((w + 0.5) * SQ3 + 0.7);
  const byH = (maxH - 4) / (1.5 * h + 0.5 + 1.3);
  return Math.max(10, Math.floor(Math.min(byW, byH, cap)));
}
/** 칸 i 의 가운데 */
export function center(L: Layout, i: number): [number, number] {
  const r = Math.floor(i / L.w), c = i % L.w;
  return [L.pad + (c + 0.5 + (r & 1) * 0.5) * SQ3 * L.R, L.pad + L.R * 1.6 + r * 1.5 * L.R];
}
/** 판 위 점 → 가장 가까운 칸 (가운데에서 R 안쪽일 때만, 아니면 -1) */
export function cellAt(L: Layout, px: number, py: number, ok: (i: number) => boolean): number {
  let best = -1, bd = Infinity;
  for (let i = 0; i < L.w * L.h; i++) {
    if (!ok(i)) continue;
    const [cx, cy] = center(L, i);
    const d = (px - cx) ** 2 + (py - cy) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return bd <= (L.R * 1.02) ** 2 ? best : -1;
}
