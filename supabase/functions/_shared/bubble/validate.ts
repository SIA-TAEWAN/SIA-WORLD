/**
 * 라운드 데이터 검사 (테스트 · 라운드 만들기 스크립트가 쓴다).
 * - 판 모양: 26줄 × 32칸, 양옆 벽 2칸, 천장 · 바닥의 구멍이 같은 자리
 * - 시작 자리 (1P · 2P) 가 비어 있고 바닥 위
 * - 걷는 요괴는 1P 가 걸어서 · 뛰어서 · 떨어져서 갈 수 있는 발판 위, 나는 요괴는 칸 안이 아닌 곳
 * - 거품이 모이는 곳 근처까지 올라갈 수 있다
 * 닿는 곳 계산은 엔진 물리를 조금 보수적으로 줄인 것: 뛰어서 5줄 위 · 옆으로 3칸까지, 떨어질 때는 바로 아래.
 */
import { COLS, ROWS, WALL } from './config.ts';
import type { EnemyType, RoundDef } from './types.ts';

export const WALKERS: readonly EnemyType[] = ['wisp', 'rock', 'spring', 'fire', 'bottle'];
export const FLYERS: readonly EnemyType[] = ['ghost', 'wing', 'laser'];
/** 1P · 2P 시작 자리 (몸 왼쪽 위, 칸) */
export const SPAWNS = [{ x: 3, y: 23, dir: 1 as const }, { x: 27, y: 23, dir: -1 as const }];
/** 뛰어서 오를 수 있는 줄 수 · 옆 칸 수 (검사용, 엔진은 조금 더 간다) */
export const JUMP_ROWS = 5;
export const JUMP_COLS = 3;

const solid = (rows: string[], c: number, r: number) => r >= 0 && r < ROWS && c >= 0 && c < COLS && rows[r][c] === '#';
/** 2×2 몸이 칸 (c, r)(왼쪽 위)에 있을 때 몸 안이 비었나 */
export const bodyFree = (rows: string[], c: number, r: number) =>
  c >= WALL && c + 1 < COLS - WALL && r >= 1 && r + 1 < ROWS - 1 &&
  !solid(rows, c, r) && !solid(rows, c + 1, r) && !solid(rows, c, r + 1) && !solid(rows, c + 1, r + 1);
/** 몸 (c, r) 이 서 있을 수 있나 (발 아래 줄 r+2 에 발판) */
export const canStand = (rows: string[], c: number, r: number) =>
  bodyFree(rows, c, r) && (solid(rows, c, r + 2) || solid(rows, c + 1, r + 2));

/** 떨어지면 서는 곳 (바로 아래, 바닥 구멍이면 위에서 다시) — 없으면 null */
function fallFrom(rows: string[], c: number, r: number): number | null {
  let y = r;
  for (let n = 0; n < ROWS * 2; n++) {
    if (solid(rows, c, y + 2) || solid(rows, c + 1, y + 2)) return canStand(rows, c, y) ? y : null;
    y++;
    if (y > ROWS - 3) y = 1; // 바닥 구멍 → 천장 구멍으로 다시
  }
  return null;
}

/** 1P 시작 자리에서 닿는 서 있는 자리 집합 ("c,r") */
export function reachable(rows: string[]): Set<string> {
  const seen = new Set<string>();
  const q: [number, number][] = [];
  const push = (c: number, r: number) => {
    const k = `${c},${r}`;
    if (!seen.has(k) && canStand(rows, c, r)) { seen.add(k); q.push([c, r]); }
  };
  push(SPAWNS[0].x, SPAWNS[0].y);
  while (q.length) {
    const [c, r] = q.shift()!;
    for (const dc of [-1, 1]) {
      const nc = c + dc;
      if (nc < WALL || nc + 1 >= COLS - WALL) continue;
      if (canStand(rows, nc, r)) push(nc, r);
      else if (bodyFree(rows, nc, r)) {
        const f = fallFrom(rows, nc, r);
        if (f !== null) push(nc, f);
      }
    }
    for (let up = 1; up <= JUMP_ROWS; up++) {
      for (let dc = -JUMP_COLS; dc <= JUMP_COLS; dc++) {
        const nr = r - up;
        if (nr >= 1 && canStand(rows, c + dc, nr)) push(c + dc, nr);
      }
    }
  }
  return seen;
}

/** 문제 목록 (비었으면 통과) */
export function checkRound(def: RoundDef): string[] {
  const bad: string[] = [];
  const { rows } = def;
  if (rows.length !== ROWS || rows.some((l) => l.length !== COLS || !/^[#.]+$/.test(l))) return [`${def.n}: 판 크기 · 글자`];
  for (let r = 0; r < ROWS; r++) for (const c of [0, 1, COLS - 2, COLS - 1]) if (rows[r][c] !== '#') bad.push(`${def.n}: 벽 (${c},${r})`);
  if (rows[0] !== rows[ROWS - 1]) bad.push(`${def.n}: 천장 · 바닥 구멍이 다름`);
  if (!rows[0].includes('.')) bad.push(`${def.n}: 구멍 없음`);
  for (const s of SPAWNS) if (!canStand(rows, s.x, s.y)) bad.push(`${def.n}: 시작 자리 (${s.x},${s.y})`);
  const reach = reachable(rows);
  for (const e of def.enemies) {
    if (WALKERS.includes(e.type)) {
      if (!reach.has(`${e.x},${e.y}`)) bad.push(`${def.n}: 걷는 요괴 ${e.type} (${e.x},${e.y}) 에 못 감`);
    } else if (!bodyFree(rows, e.x, e.y)) bad.push(`${def.n}: 나는 요괴 ${e.type} (${e.x},${e.y}) 가 칸 안`);
    for (const s of SPAWNS) if (Math.abs(e.x - s.x) < 5 && Math.abs(e.y - s.y) < 4) bad.push(`${def.n}: 요괴가 시작 자리 옆 (${e.x},${e.y})`);
  }
  if (!def.boss && def.enemies.length === 0) bad.push(`${def.n}: 요괴 없음`);
  // 거품이 모이는 곳: 그 아래 7줄 안 · 옆 6칸 안에 설 수 있는 곳이 있어야 뛰어 올라 터뜨린다
  const top = [...reach].map((k) => k.split(',').map(Number)).some(([c, r]) => r - def.flow.y <= 7 && Math.abs(c - def.flow.x) <= 6);
  if (!top) bad.push(`${def.n}: 거품 모이는 곳 (${def.flow.x},${def.flow.y}) 까지 못 올라감`);
  return bad;
}
