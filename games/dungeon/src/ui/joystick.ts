/**
 * 가상 조이스틱 계산 (화면 없이 — 테스트용으로 따로): 엄지가 받침 가운데에서 얼마나 벗어났나 → 8방향 비트 (←→ 좌우 · ↑↓ 앞뒤 깊이).
 * 반지름의 JOY_DEAD 안은 가만히. 방향은 8조각 (가로 · 세로 · 대각선 각 45°).
 */
import { INPUT } from '../rules.ts';

export const JOY_DEAD = 0.12;
/** tan(22.5°) — 이보다 덜 기울면 한 방향만 */
const T = 0.4142;

export function joyBits(dx: number, dy: number, radius: number, dead = JOY_DEAD): number {
  if (!(radius > 0)) return 0;
  if (Math.hypot(dx, dy) <= radius * dead) return 0;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  let v = 0;
  if (ax >= ay * T) v |= dx > 0 ? INPUT.RIGHT : INPUT.LEFT;
  if (ay >= ax * T) v |= dy > 0 ? INPUT.DOWN : INPUT.UP;
  return v;
}

export function joyKnob(dx: number, dy: number, radius: number): { x: number; y: number } {
  const d = Math.hypot(dx, dy);
  if (d <= radius || d === 0) return { x: dx, y: dy };
  return { x: (dx / d) * radius, y: (dy / d) * radius };
}

/** 엄지가 반지름보다 멀리 가면 받침이 따라온다 */
export function joyFollow(bx: number, by: number, tx: number, ty: number, radius: number): { x: number; y: number } {
  const dx = tx - bx, dy = ty - by;
  const d = Math.hypot(dx, dy);
  if (d <= radius) return { x: bx, y: by };
  return { x: tx - (dx / d) * radius, y: ty - (dy / d) * radius };
}
