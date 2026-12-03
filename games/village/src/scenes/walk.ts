/**
 * 주민 걷기 (모양만, 규칙과 상관없다): 목적지로 홱 꺾지 않고 방향을 조금씩 틀며 둥글게 돌아가고,
 * 출발할 때 천천히 빨라지고 다 와 가면 천천히 멈춘다. VillageScene.moveWalkers 가 한 장면마다 부른다.
 */

/** 걷는 몸의 상태 (장면 좌표 · 라디안 · 초당 빠르기) */
export interface WalkBody {
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** 지금 향한 쪽 (라디안, 0 = 오른쪽) */
  head: number;
  /** 지금 빠르기 (초당) */
  spd: number;
}

/** 돌기: 초당 라디안 (가까울수록 더 빨리 틀어 목적지 둘레를 맴돌지 않게) */
const TURN = 2.6;
/** 빨라지기 · 느려지기 (초당 빠르기의 변화) */
const ACCEL = 70;
const DECEL = 120;
/** 이만큼 남으면 느려지기 시작 */
const SLOW_R = 34;
/** 이만큼 가까우면 다 왔다 */
const ARRIVE_R = 2.5;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** dt(ms) 만큼 걷는다. 다 왔으면 true (그 자리에 맞추고 멈춘다) */
export function stepWalk(b: WalkBody, dt: number, maxSpd: number): boolean {
  const s = Math.min(dt, 100) / 1000;
  const dx = b.tx - b.x;
  const dy = b.ty - b.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= ARRIVE_R || dist <= b.spd * s) {
    b.x = b.tx;
    b.y = b.ty;
    b.spd = 0;
    return true;
  }
  // 목적지 쪽으로 조금씩 튼다 (가까우면 더 빨리)
  const diff = wrap(Math.atan2(dy, dx) - b.head);
  const rate = TURN * Math.max(1, SLOW_R / dist);
  b.head = wrap(b.head + Math.max(-rate * s, Math.min(rate * s, diff)));
  // 빠르기: 다 와 갈수록 · 크게 꺾는 중일수록 느리게 (그래야 원이 작아져 목적지에 닿는다)
  const turnK = 0.3 + 0.7 * Math.max(0, Math.cos(diff));
  const want = maxSpd * Math.min(1, Math.max(0.25, dist / SLOW_R)) * turnK;
  b.spd = b.spd < want ? Math.min(want, b.spd + ACCEL * s) : Math.max(want, b.spd - DECEL * s);
  b.x += Math.cos(b.head) * b.spd * s;
  b.y += Math.sin(b.head) * b.spd * s;
  return false;
}

/**
 * 좌우 뒤집기: 옆으로 충분히 움직일 때만 바꾼다 (위아래로 걷다가 조금 흔들릴 때마다 휙휙 뒤집히지 않게).
 * 지금 왼쪽을 보는지(faceL)를 받아 새 값을 돌려준다.
 */
export function faceLeft(b: WalkBody, faceL: boolean): boolean {
  const vx = Math.cos(b.head) * b.spd;
  if (b.spd < 6 || Math.abs(vx) < b.spd * 0.35) return faceL;
  return vx < 0;
}
