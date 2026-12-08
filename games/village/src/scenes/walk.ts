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

/** 칸 하나 (칸 번호) */
export interface Cell {
  cx: number;
  cy: number;
}

/**
 * 건물 칸을 돌아가는 길 (칸 크기 cell 의 격자, 상하좌우 너비 우선 찾기 — 땅이 20×20 칸 이하라 가볍다).
 * 돌려주는 것: 지나갈 점들 (칸 가운데, 마지막은 목적지 그대로). 곧게 가도 건물을 밟지 않는 점은 건너뛴다.
 * 시작 칸은 막혀 있어도 된다 (방금 그 자리에 건물을 지었을 때 걸어 나온다). 못 가면 null.
 */
export function gridRoute(
  from: { x: number; y: number },
  to: { x: number; y: number },
  cell: number,
  blocked: (cx: number, cy: number) => boolean,
  bounds: { x0: number; y0: number; x1: number; y1: number },
): { x: number; y: number }[] | null {
  const c = (v: number) => Math.floor(v / cell);
  const s: Cell = { cx: c(from.x), cy: c(from.y) };
  const g: Cell = { cx: c(to.x), cy: c(to.y) };
  if (blocked(g.cx, g.cy)) return null;
  const inside = (cx: number, cy: number) => cx >= bounds.x0 && cx < bounds.x1 && cy >= bounds.y0 && cy < bounds.y1;
  const free = (cx: number, cy: number) => inside(cx, cy) && !blocked(cx, cy);
  // 곧게 가도 되나: 선을 따라 조금씩, 몸 너비(칸의 1/6)만큼 양옆도 빈 칸이어야
  const clear = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(len / (cell / 8)));
    const ox = len ? (-(b.y - a.y) / len) * (cell / 6) : 0;
    const oy = len ? ((b.x - a.x) / len) * (cell / 6) : 0;
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n;
      const y = a.y + ((b.y - a.y) * i) / n;
      for (const k of [-1, 0, 1]) {
        const px = x + ox * k;
        const py = y + oy * k;
        const pc = { cx: c(px), cy: c(py) };
        // 시작 칸(막혔어도 걸어 나오는 중)은 봐주기
        if (pc.cx === s.cx && pc.cy === s.cy) continue;
        if (!free(pc.cx, pc.cy)) return false;
      }
    }
    return true;
  };
  if (clear(from, to)) return [{ x: to.x, y: to.y }];
  // 너비 우선 찾기 (상하좌우)
  const key = (cx: number, cy: number) => cy * 1000 + cx;
  const prev = new Map<number, number>([[key(s.cx, s.cy), -1]]);
  const queue: Cell[] = [s];
  let found = false;
  for (let i = 0; i < queue.length && !found; i++) {
    const q = queue[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = { cx: q.cx + dx, cy: q.cy + dy };
      const k = key(n.cx, n.cy);
      if (prev.has(k) || !free(n.cx, n.cy)) continue;
      prev.set(k, key(q.cx, q.cy));
      if (n.cx === g.cx && n.cy === g.cy) {
        found = true;
        break;
      }
      queue.push(n);
    }
  }
  if (!found && !(s.cx === g.cx && s.cy === g.cy)) return null;
  // 거꾸로 따라가 칸 가운데 점들로
  const cells: { x: number; y: number }[] = [];
  for (let k = key(g.cx, g.cy); k !== key(s.cx, s.cy) && k !== -1; k = prev.get(k) ?? -1) {
    cells.unshift({ x: ((k % 1000) + 0.5) * cell, y: (Math.floor(k / 1000) + 0.5) * cell });
  }
  // 마지막 칸 가운데 대신 목적지 (같은 칸이면 목적지만)
  if (!cells.length) return [{ x: to.x, y: to.y }];
  cells[cells.length - 1] = { x: to.x, y: to.y };
  // 곧게 갈 수 있는 점은 건너뛴다
  const out: { x: number; y: number }[] = [];
  let at = from;
  let i = 0;
  while (i < cells.length) {
    let j = cells.length - 1;
    while (j > i && !clear(at, cells[j])) j--;
    out.push(cells[j]);
    at = cells[j];
    i = j + 1;
  }
  return out;
}
