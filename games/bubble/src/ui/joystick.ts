/**
 * 가상 조이스틱 계산 (화면 없이 — 테스트용으로 따로): 엄지가 받침 가운데에서 얼마나 벗어났나 → ← / → 비트.
 * 가로로 반지름의 JOY_DEAD(5 %) 넘게 밀면 움직인다 (위아래로만 민 것은 가만히; 2026-12-03 25 % → 5 %). 위로 밀어도 점프는 없다
 * (뜻하지 않은 점프를 막으려고 점프는 따로 버튼).
 */
import { INPUT } from '../rules.ts';

/** 가로로 이만큼(반지름 비율) 넘게 밀어야 움직인다 */
export const JOY_DEAD = 0.05;

/** 받침에서 엄지까지 (dx, dy) → 움직임 비트 (INPUT.LEFT · INPUT.RIGHT · 0) */
export function joyBits(dx: number, dy: number, radius: number, dead = JOY_DEAD): number {
  void dy;
  if (!(radius > 0)) return 0;
  const k = dx / radius;
  if (k > dead) return INPUT.RIGHT;
  if (k < -dead) return INPUT.LEFT;
  return 0;
}

/** 손잡이 자리: 반지름 밖으로는 못 나간다 (가장자리에 붙는다) */
export function joyKnob(dx: number, dy: number, radius: number): { x: number; y: number } {
  const d = Math.hypot(dx, dy);
  if (d <= radius || d === 0) return { x: dx, y: dy };
  return { x: (dx / d) * radius, y: (dy / d) * radius };
}

/**
 * 처음 댄 자리 t 에 받침을 놓되 [lo, hi] 안으로 당긴다 (가장자리에서 받침이 화면 밖으로 나가지 않게).
 * 단 데드존보다 덜 당긴다 — 많이 당기면 닿자마자 그쪽으로 걸어 버린다.
 */
export function joyStart(t: number, lo: number, hi: number, radius: number, dead = JOY_DEAD): number {
  const m = Math.max(0, radius * dead * 0.8);
  const want = Math.min(Math.max(t, lo), hi);
  return Math.min(Math.max(want, t - m), t + m);
}

/**
 * 엄지가 반지름보다 멀리 가면 받침이 따라온다 (반대로 꺾을 때 바로 반대로 가게).
 * 돌려주는 것 = 새 받침 가운데.
 */
export function joyFollow(bx: number, by: number, tx: number, ty: number, radius: number): { x: number; y: number } {
  const dx = tx - bx, dy = ty - by;
  const d = Math.hypot(dx, dy);
  if (d <= radius) return { x: bx, y: by };
  return { x: tx - (dx / d) * radius, y: ty - (dy / d) * radius };
}
