/**
 * 시아트래픽 풀이기 (판 만들기 · 검사 · &solve=1 자동 진행).
 * 조각을 빼면 길이 넓어지기만 하므로 '지금 나갈 수 있는 조각을 아무거나 빼기'를 되풀이해 모두 빠지면 풀 수 있는 판이다
 * (어떤 순서로 빼도 막히지 않는다). 그래서 탐색 없이 바로 판정된다.
 *
 *   solve(st)       → { path, taps } | null   지금 상태에서 나갈 수 있는 가장 작은 번호 조각부터 빼는 해답 (부딪힘 없음). 못 풀면 null
 *   autoPath(st)    → 기록 글자 | null          solve 의 path (화면 자동 진행 · 미리 보기용)
 *   nextTap(st)     → { piece, dir } | null     지금 뺄 조각 하나
 *   levelStats(st)  → LevelStats | null        난이도 값 (PRD 14): 막힘 사슬 깊이 · 나갈 수 있는 비율 · 함정 조각 · 점수
 */
import { exitDir, tap, type Dir, type TrafficState } from './rules.ts';

export interface Solution { path: string; taps: number }

export function nextTap(st: TrafficState): { piece: number; dir: Dir } | null {
  for (let i = 0; i < st.board.pieces.length; i++) {
    const d = exitDir(st, i);
    if (d) return { piece: i, dir: d };
  }
  return null;
}

export function solve(st0: TrafficState): Solution | null {
  if (st0.failed) return null;
  let st = st0;
  const out: string[] = [];
  while (!st.solved) {
    const t = nextTap(st);
    if (!t) return null;
    const r = tap(st, t.piece, t.dir);
    if (r.result !== 'exit') return null;
    out.push(`${t.piece}${t.dir}`);
    st = r.state;
  }
  return { path: out.join(','), taps: out.length };
}

export const autoPath = (st: TrafficState): string | null => solve(st)?.path ?? null;

export interface LevelStats {
  pieces: number;
  rocks: number;
  /** 막힘 사슬 깊이: 나갈 수 있는 조각을 한꺼번에 빼는 것을 몇 번 해야 다 빠지나 (1 = 처음부터 다 나갈 수 있음) */
  depth: number;
  /** 처음에 바로 나갈 수 있는 조각 수 */
  startFree: number;
  /** 하나씩 뺄 때 매 순간 (나갈 수 있는 조각 / 남은 조각) 의 평균 (낮을수록 어려움) */
  freeRatio: number;
  /** 함정 조각: 처음에 막혀 있는데 머리 앞이 2칸 넘게 비어 나갈 것처럼 보이는 조각 */
  traps: number;
  /** 빈칸 비율 (바위 제외한 칸 중 빈칸) */
  emptyRatio: number;
  /** 난이도 점수 */
  score: number;
  /** 해답 (solve) */
  path: string;
}

/** 난이도 점수 (levels.ts 의 score). 바꾸면 이미 내보낸 판 숫자가 달라지므로 바꾸지 않는다 (npm run solve 가 비교) */
export function scoreOf(s: Pick<LevelStats, 'pieces' | 'rocks' | 'depth' | 'freeRatio' | 'traps'>): number {
  return s.pieces * 3 + s.depth * 8 + Math.round((1 - s.freeRatio) * 40) + s.traps * 3 + s.rocks;
}

export function levelStats(st0: TrafficState): LevelStats | null {
  const sol = solve(st0);
  if (!sol) return null;
  const n = st0.board.pieces.length;
  const free = (st: TrafficState) => st.board.pieces.map((_, i) => exitDir(st, i)).filter(d => d !== null).length;
  // 깊이: 한꺼번에 빼기
  let depth = 0;
  for (let st = st0; !st.solved;) {
    const now = st.board.pieces.map((_, i) => [i, exitDir(st, i)] as const).filter(([, d]) => d !== null);
    for (const [i, d] of now) st = tap(st, i, d!).state;
    depth++;
  }
  // 하나씩 뺄 때의 비율
  let sum = 0, steps = 0;
  for (let st = st0; !st.solved; steps++) {
    sum += free(st) / st.left;
    const t = nextTap(st)!;
    st = tap(st, t.piece, t.dir).state;
  }
  // 함정
  let traps = 0;
  st0.board.pieces.forEach((p, i) => {
    if (exitDir(st0, i)) return;
    const far = (p.dir === 'both' ? (p.axis === 'h' ? ['l', 'r'] : ['u', 'd']) : [p.dir]).some(d => {
      const r = tap(st0, i, d as Dir);
      return r.result === 'bump' && r.dist >= 2;
    });
    if (far) traps++;
  });
  const rocks = st0.board.rocks.length;
  const cells = st0.board.w * st0.board.h - rocks;
  const filled = st0.board.pieces.reduce((a, p) => a + p.len, 0);
  const s = {
    pieces: n, rocks, depth, startFree: free(st0), freeRatio: sum / steps, traps,
    emptyRatio: (cells - filled) / cells, path: sol.path, score: 0,
  };
  s.score = scoreOf(s);
  return s;
}
