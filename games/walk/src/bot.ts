/**
 * 시아산책 자동 플레이 (봇). 판 생성기(scripts/levelgen.ts)와 시험이 쓴다 — 화면 · 서버에는 안 들어간다.
 *
 * 틱 순서 빔 탐색: 같은 틱의 상태들 중 앞선 것 K 개만 남기고, 상태마다 몇 가지 '수'를 시뮬레이션으로 끝까지 돌려 본다.
 *   땅: 걷기(→ 3틱) · 멈추기(3틱) · 뒤로 걷기(← 3틱, 9px — 규칙 3부터 감속이 없어 브레이크가 아니라 뒷걸음, 둘 다 장애물 근처에서만) · 점프(→+점프 h 틱 누르고 떼기, 착지할 때까지)
 *   덩굴: 매달려 있기(2틱) · 놓기
 * 실수(빠짐 · 맞음 · 울타리 걸림)한 상태는 버린다 → 찾은 기록은 노미스로 가장 빨리 깨는 쪽에 가깝다.
 */
import { MODE, RESULT, cloneState, createRun, encodeLog, step, SUB, type Run, type WalkState, type World } from './rules.ts';

interface Node {
  s: WalkState;
  parent: Node | null;
  bits: number[];
}

export interface BotOptions {
  /** 틱마다 남길 상태 수 */
  beam?: number;
  /** 이 틱까지 못 깨면 실패 */
  maxTicks?: number;
  /** 끝없는 모드처럼 결승이 없을 때: 이 x(px)를 지나면 성공 */
  goalX?: number;
}

export interface BotResult {
  /** 틱별 입력 */
  bits: number[];
  log: string;
  ticks: number;
  state: WalkState;
}

const HOLDS = [1, 3, 5, 8, 12, 20];

/** 앞에 장애물이 가까운가 (판단을 촘촘하게) */
function nearObstacle(w: World, xpx: number): boolean {
  const o = w.obstacles;
  let lo = 0;
  let hi = o.length - 1;
  let k = o.length;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (o[m].x1 > xpx) { k = m; hi = m - 1; } else lo = m + 1;
  }
  return k < o.length && o[k].x0 - xpx < 640;
}

export function solve(world: World, opts: BotOptions = {}): BotResult | null {
  const K = opts.beam ?? 6;
  const maxT = opts.maxTicks ?? world.limit + 600;
  const root = createRun(world);
  const buckets: Node[][] = [];
  const put = (n: Node) => { (buckets[n.s.t] ??= []).push(n); };
  put({ s: root.s, parent: null, bits: [] });
  const seen = new Set<string>();
  const found: { best: Node | null } = { best: null };
  const run: Run = { world, s: root.s };

  const sim = (from: WalkState, fixed: readonly number[], then: number | null, parent: Node): void => {
    run.s = cloneState(from);
    const bits: number[] = [];
    const s0mode = from.mode;
    const ok = () => run.s.misses === 0 && run.s.stumbles === 0 && run.s.result !== RESULT.fail;
    for (const b of fixed) {
      step(run, b, null);
      bits.push(b);
      if (!ok()) return;
      if (run.s.result) break;
      if (s0mode !== MODE.vine && run.s.mode === MODE.vine && then !== null) break;
    }
    if (then !== null) {
      let n = 0;
      while (!run.s.result && run.s.mode === MODE.air && n++ < 400) {
        step(run, then, null);
        bits.push(then);
        if (!ok()) return;
      }
    }
    if (opts.goalX != null && run.s.x >= opts.goalX * SUB && !run.s.result) run.s.result = RESULT.clear;
    const node: Node = { s: run.s, parent, bits };
    if (run.s.result === RESULT.clear) {
      if (!found.best || run.s.t < found.best.s.t) found.best = node;
      return;
    }
    if (run.s.t > maxT) return;
    put(node);
  };

  for (let t = 0; t <= maxT; t++) {
    if (found.best && t >= found.best.s.t) break;
    const list = buckets[t];
    if (!list) continue;
    buckets[t] = undefined as unknown as Node[];
    list.sort((a, b) => b.s.x - a.s.x || b.s.vx - a.s.vx);
    let kept = 0;
    for (const n of list) {
      if (kept >= K) break;
      const s = n.s;
      const key = `${t}|${s.mode}|${s.x >> 9}|${s.vx >> 8}|${s.y >> 9}|${s.support}|${s.vine}|${s.prevJ}`;
      if (seen.has(key)) continue;
      seen.add(key);
      kept++;
      expand(n);
    }
  }

  function expand(n: Node): void {
    const s = n.s;
    if (s.mode === MODE.vine) {
      sim(s, [0, 0], null, n);
      sim(s, s.prevJ ? [0, 4] : [4], 2, n);
      return;
    }
    if (s.mode === MODE.air) {
      sim(s, [], 2, n);
      return;
    }
    if (s.mode !== MODE.ground) return;
    const near = nearObstacle(world, s.x / SUB);
    if (!near) {
      sim(s, [2, 2, 2, 2, 2, 2], null, n);
      return;
    }
    sim(s, [2, 2, 2], 2, n);
    sim(s, [0, 0, 0], 2, n);
    if (s.vx > 0) sim(s, [1, 1, 1], 2, n);
    const pre = s.prevJ ? [2] : [];
    for (const h of HOLDS) sim(s, [...pre, ...Array(h).fill(6)], 2, n);
  }

  const best = found.best;
  if (!best) return null;
  const parts: number[][] = [];
  for (let n: Node | null = best; n; n = n.parent) parts.push(n.bits);
  const bits = parts.reverse().flat();
  return { bits, log: encodeLog(bits), ticks: bits.length, state: best.s };
}

/** 점점 넓은 빔으로 다시 해 본다 */
export function solveHard(world: World, opts: BotOptions = {}): BotResult | null {
  for (const beam of [opts.beam ?? 6, 16, 48]) {
    const r = solve(world, { ...opts, beam });
    if (r) return r;
  }
  return null;
}

/** 기록을 다시 돌려 틱별 자리 (px) — 아이템 배치용 */
export function trace(world: World, bits: readonly number[]): { x: number; y: number; mode: number; t: number }[] {
  const r = createRun(world);
  const out: { x: number; y: number; mode: number; t: number }[] = [];
  for (const b of bits) {
    step(r, b, null);
    out.push({ x: Math.floor(r.s.x / SUB), y: Math.floor(r.s.y / SUB), mode: r.s.mode, t: r.s.t });
  }
  return out;
}
