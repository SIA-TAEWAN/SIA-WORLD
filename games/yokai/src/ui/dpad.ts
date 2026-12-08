/**
 * 8방향 패드 계산 (화면 없이 — 테스트용으로 따로). 패드 가운데에서 손가락까지 (dx, dy) → 방향 비트.
 * 가운데 DEAD(반지름의 18 %) 안은 아무 방향도 아님. 나머지는 45° 칸 8개 (대각선 = 두 비트).
 * 패드 밖으로 미끄러져 나가도 방향은 계속 읽는다 (손가락을 떼기 전까지).
 */
import { IN_DOWN, IN_LEFT, IN_RIGHT, IN_UP } from '../rules.ts';

export const PAD_DEAD = 0.18;

/** tan(22.5°) ≈ 0.4142 — 이보다 기울면 대각선 */
const TAN = 0.41421356;

export function padBits(dx: number, dy: number, radius: number, dead = PAD_DEAD): number {
  if (!(radius > 0)) return 0;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax * ax + ay * ay < (dead * radius) * (dead * radius)) return 0;
  let bits = 0;
  if (ax > ay * TAN) bits |= dx > 0 ? IN_RIGHT : IN_LEFT;
  if (ay > ax * TAN) bits |= dy > 0 ? IN_DOWN : IN_UP;
  return bits;
}

/** 방향 비트 → 화살표 칸 번호 (0 = 위, 시계 방향 8칸) · -1 없음 */
export function padSector(bits: number): number {
  const u = bits & IN_UP, d = bits & IN_DOWN, l = bits & IN_LEFT, r = bits & IN_RIGHT;
  if (u && r) return 1;
  if (d && r) return 3;
  if (d && l) return 5;
  if (u && l) return 7;
  if (u) return 0;
  if (r) return 2;
  if (d) return 4;
  if (l) return 6;
  return -1;
}

/** 게임패드: 스틱 (x, y -1~1) · 방향 버튼 → 방향 비트 */
export function stickBits(x: number, y: number, dead = 0.35): number {
  let b = 0;
  if (Math.hypot(x, y) < dead) return 0;
  const ax = Math.abs(x), ay = Math.abs(y);
  if (ax > ay * TAN) b |= x > 0 ? IN_RIGHT : IN_LEFT;
  if (ay > ax * TAN) b |= y > 0 ? IN_DOWN : IN_UP;
  return b;
}
