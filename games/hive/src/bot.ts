/**
 * 시아벌집 풀이기 (PRD 13). 요괴 AI 가 정해져 있어서 한 사람 퍼즐처럼 내 수만 펼치는 너비 우선 탐색으로 최소 턴 풀이를 찾는다.
 * 판 만들기(scripts/levelgen.ts) · 다시 풀기(scripts/solve.ts) · 시험 · &solve=1 자동 플레이가 쓴다.
 */
import { allyCount, foeCount, isDanger, keyOf, legalMoves, logOf, step, takesAt, type HiveState, type Move } from './rules.ts';

export interface Solution {
  moves: Move[];
  /** 기록 글자 ('12a,5c') */
  path: string;
  turns: number;
  /** 펼친 상태 수 */
  nodes: number;
}

/**
 * 최소 턴 풀이 (없거나 maxNodes 를 넘으면 null). bound = 이 상태에서 더 둘 수 있는 턴 (기본: 최대 턴까지).
 * 턴 수는 깊이와 같아서 같은 칸 모양을 처음 만난 때가 가장 빠른 때다 → 칸 모양만 열쇠로 쓴다.
 */
export function solve(st: HiveState, maxNodes = 400_000, bound = st.maxTurns - st.turn): Solution | null {
  if (st.status === 'won') return { moves: [], path: '', turns: 0, nodes: 0 };
  if (st.status !== 'play') return null;
  const seen = new Set<string>([keyOf(st.cells)]);
  // 부모 고리: 상태 번호 → (부모 번호, 수)
  const parent: number[] = [-1];
  const via: Move[] = [{ from: -1, dir: -1 }];
  let layer: { s: HiveState; id: number }[] = [{ s: st, id: 0 }];
  let nodes = 0;
  for (let depth = 1; depth <= bound && layer.length; depth++) {
    const next: { s: HiveState; id: number }[] = [];
    for (const { s, id } of layer) {
      for (const m of legalMoves(s)) {
        const r = step(s, m);
        if (!r) continue;
        nodes++;
        if (r.state.status === 'won') {
          const moves = [m];
          for (let k = id; k > 0; k = parent[k]) moves.unshift(via[k]);
          return { moves, path: logOf(moves), turns: moves.length, nodes };
        }
        if (r.state.status !== 'play') continue;
        const key = keyOf(r.state.cells);
        if (seen.has(key)) continue;
        seen.add(key);
        parent.push(id); via.push(m);
        next.push({ s: r.state, id: parent.length - 1 });
        if (nodes > maxNodes) return null;
      }
    }
    layer = next;
  }
  return null;
}

/**
 * 빔 탐색: 턴마다 펼친 상태 중 요괴가 적은 순(같으면 내 편이 많은 순 · 먼저 나온 순) width 개만 남긴다.
 * 늘 최소는 아니다 (찾은 풀이의 턴 = 최소 턴의 위쪽 값). 판이 커서 너비 우선 탐색이 상태 수 상한을 넘을 때 쓴다. 결정적 (같은 판 → 같은 답).
 */
export function beamSolve(st: HiveState, width = 1500, bound = st.maxTurns - st.turn): Solution | null {
  if (st.status === 'won') return { moves: [], path: '', turns: 0, nodes: 0 };
  if (st.status !== 'play') return null;
  type N = { s: HiveState; moves: Move[]; f: number; a: number };
  let layer: N[] = [{ s: st, moves: [], f: 0, a: 0 }];
  const seen = new Set<string>([keyOf(st.cells)]);
  let nodes = 0;
  for (let depth = 1; depth <= bound && layer.length; depth++) {
    const next: N[] = [];
    for (const n of layer) {
      for (const m of legalMoves(n.s)) {
        const r = step(n.s, m);
        if (!r) continue;
        nodes++;
        const moves = [...n.moves, m];
        if (r.state.status === 'won') return { moves, path: logOf(moves), turns: moves.length, nodes };
        if (r.state.status !== 'play') continue;
        const key = keyOf(r.state.cells);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ s: r.state, moves, f: foeCount(r.state), a: allyCount(r.state) });
      }
    }
    next.sort((p, q) => p.f - q.f || q.a - p.a);
    layer = next.slice(0, width);
  }
  return null;
}

/** 욕심쟁이: 가장 많이 뺏는 수 → 같으면 위험하지 않은 수 → 같으면 먼저 나온 수 */
export function greedyMove(st: HiveState): Move | null {
  let best: Move | null = null, bk = -1;
  for (const m of legalMoves(st)) {
    const to = st.geo.nb[m.from * 6 + m.dir];
    const k = takesAt(st.geo, st.cells, to).length * 2 + (isDanger(st, m) ? 0 : 1);
    if (k > bk) { bk = k; best = m; }
  }
  return best;
}

/** 끝날 때까지 고르는 방법으로 두어 이기나 */
export function playout(st: HiveState, pick: (s: HiveState) => Move | null): boolean {
  let s = st;
  while (s.status === 'play') {
    const m = pick(s);
    if (!m) return false;
    s = step(s, m)!.state;
  }
  return s.status === 'won';
}

/** 시드 난수 (판 만들기 · 아무렇게나 두기) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface LevelStats {
  /** 최소 턴 (exact = false 면 빔 탐색으로 찾은 풀이의 턴 = 위쪽 값) */
  minTurns: number;
  exact: boolean;
  path: string;
  nodes: number;
  /** 첫 수 중 (최대 턴 안에) 이길 길을 못 찾은 수의 비율 */
  loseFirst: number;
  /** 첫 수 중 빨간(되뺏기는) 칸 비율 */
  dangerFirst: number;
  /** 첫 수 개수 */
  firstMoves: number;
  /** 욕심쟁이로 두면 이기나 (지면 좋은 판) */
  greedyWins: boolean;
  /** 아무렇게나 둔 판 중 이긴 비율 */
  randomWins: number;
}

/** 풀기: 너비 우선(maxNodes 까지) → 넘으면 빔 탐색 */
export function solveAny(st: HiveState, maxNodes = 60_000, width = 1500, bound = st.maxTurns - st.turn): (Solution & { exact: boolean }) | null {
  const ex = solve(st, maxNodes, bound);
  if (ex) return { ...ex, exact: true };
  const bm = beamSolve(st, width, bound);
  return bm ? { ...bm, exact: false } : null;
}

/** 판 하나 분석 (못 풀면 null) */
export function levelStats(st: HiveState, maxNodes = 60_000, randomTries = 40, width = 1500): LevelStats | null {
  const sol = solveAny(st, maxNodes, width);
  if (!sol) return null;
  const first = legalMoves(st);
  let lose = 0, danger = 0;
  for (const m of first) {
    if (isDanger(st, m)) danger++;
    const r = step(st, m)!;
    if (r.state.status === 'won') continue;
    // 지는 수 = 이 수 뒤로 (최소 턴 + 4) 안에 이길 길을 못 찾음 (어림: 너비 우선 작은 상한 → 좁은 빔)
    if (r.state.status !== 'play' || !solveAny(r.state, maxNodes / 10, 200, Math.min(st.maxTurns - 1, sol.turns + 4))) lose++;
  }
  const rand = rng(sol.nodes + first.length * 7919);
  let wins = 0;
  for (let i = 0; i < randomTries; i++) {
    if (playout(st, s => { const ms = legalMoves(s); return ms.length ? ms[Math.floor(rand() * ms.length)] : null; })) wins++;
  }
  return {
    minTurns: sol.turns, exact: sol.exact, path: sol.path, nodes: sol.nodes,
    loseFirst: first.length ? lose / first.length : 0, dangerFirst: first.length ? danger / first.length : 0, firstMoves: first.length,
    greedyWins: playout(st, greedyMove), randomWins: wins / randomTries,
  };
}

/** 자동 플레이 (&solve=1): 지금 상태에서 최소 턴 풀이의 다음 수 */
export function nextMove(st: HiveState): Move | null {
  if (st.status !== 'play' || foeCount(st) === 0) return null;
  return solveAny(st)?.moves[0] ?? null;
}

/** 일부러 지는 수 (&solve=lose, 지는 연출 확인용): 요괴에게 뺏기는 칸을 먼저, 없으면 아무 수나 — 턴이 다 되거나 다 뺏겨서 진다 */
export function badMove(st: HiveState): Move | null {
  if (st.status !== 'play') return null;
  const all = legalMoves(st);
  return all.find(m => isDanger(st, m)) ?? all[st.turn % Math.max(1, all.length)] ?? null;
}
