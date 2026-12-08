/**
 * 시아요괴행 자동 플레이 (봇). 시험 · 기록 만들기(scripts/bot-fixtures.ts)가 쓴다 — 화면 · 서버에는 안 들어간다.
 *
 * 틱 순서 빔 탐색 (시아산책 bot 과 같은 틀): 같은 틱의 상태들 중 앞선 것 K 개만 남기고, 상태마다 몇 가지 '수'를 시뮬레이션으로 돌려 본다.
 *   땅: → · ← 4틱, 기다리기 4틱, 점프 (처음 방향 × 공중에서 누르는 방향 × 낮게/높게 — 착지할 때까지), ↓+점프 (얇은 발판 내려가기),
 *       사다리 ↑ · ↓ (8틱씩), 위로 공격
 *   사다리: ↑ · ↓ 8틱, 놓기
 * 공격 버튼은 늘 누른다 (자동 연사). 죽은 상태는 버린다 → 찾은 기록은 노데스.
 * 앞섬 = 문까지 빈칸으로 잇는 거리 (flood fill, 칸) · 보스 방에서는 보스에 준 피해 → 열쇠 → 문.
 * god 이면 요괴 · 투사체에는 맞지 않지만 구덩이 · 가시 · 물 · 용암은 그대로 죽는다 → 지형을 실제 점프로 건널 수 있는지 확인한다.
 */
import {
  BOSSES, IN_ATTACK, IN_DOWN, IN_JUMP, IN_LEFT, IN_RIGHT, IN_UP, MODE, SUB, T, TILE, buildWorld, cloneState, createRun, encodeLog, mapDef, step, tileAt,
  type CharId, type Run, type RunOptions, type World, type YokaiState,
} from './rules.ts';

interface Node {
  s: YokaiState;
  parent: Node | null;
  bits: number[];
}

export interface BotOptions extends RunOptions {
  beam?: number;
  maxTicks?: number;
  seed?: number;
  /** 공격을 누르지 않음 */
  noAttack?: boolean;
}

export interface BotResult {
  bits: number[];
  log: string;
  ticks: number;
  state: YokaiState;
}

const A = IN_ATTACK;
/** 점프: [뛰는 순간 방향, 공중에서 누르는 방향] */
const COMBOS: [number, number][] = [[1, 1], [1, 0], [0, 0], [0, 1], [0, -1], [-1, -1], [-1, 0], [1, -1]];
const L = IN_LEFT, R = IN_RIGHT, U = IN_UP, D = IN_DOWN, J = IN_JUMP;

/** 문(또는 다른 목표 칸)에서 빈칸을 따라 잰 거리 (칸 수, 위로 가는 것은 조금 비싸게). 땅 칸 = -1 */
export function distanceField(w: World, goalC: number, goalR: number): Int32Array {
  const N = w.W * w.H;
  const dist = new Int32Array(N).fill(-1);
  const open = (c: number, r: number) => c >= 0 && c < w.W && r >= 0 && r < w.H && tileAt(w, c, r) !== T.solid && tileAt(w, c, r) !== T.ice
    && tileAt(w, c, r) !== T.convL && tileAt(w, c, r) !== T.convR;
  // 가중치 1 · 2 다익스트라 (거리별 통)
  const start = goalR * w.W + goalC;
  dist[start] = 0;
  const buckets: number[][] = [[start]];
  for (let d = 0; d < buckets.length; d++) {
    const list = buckets[d];
    if (!list) continue;
    for (const i of list) {
      if (dist[i] !== d) continue;
      const c = i % w.W, r = (i / w.W) | 0;
      const nb: [number, number, number][] = [[c + 1, r, 1], [c - 1, r, 1], [c, r - 1, 1], [c, r + 1, 2]];
      // (목표에서 거꾸로 걷는 것이라 '아래로 = 실제로는 올라감' 이 비쌈)
      for (const [nc, nr, cost] of nb) {
        if (!open(nc, nr)) continue;
        const j = nr * w.W + nc;
        const nd = d + cost;
        if (dist[j] >= 0 && dist[j] <= nd) continue;
        dist[j] = nd;
        (buckets[nd] ??= []).push(j);
      }
    }
  }
  return dist;
}

/** 앞뒤가 평평한 땅이고 함정 · 발판 · 사다리 · 요괴가 없으면 그냥 달린다 (탐색을 줄임) */
function boring(w: World, s: YokaiState, god: boolean): boolean {
  if (s.mode !== MODE.ground || s.support !== -1 || s.y % (TILE * SUB) !== 0) return false;
  const c = Math.floor(s.x / SUB / TILE);
  const r = s.y / SUB / TILE;
  for (let k = -1; k <= 6; k++) {
    const g = tileAt(w, c + k, r);
    if (g !== T.solid && g !== T.oneway) return false;
    for (let up = 1; up <= 4; up++) { const t = tileAt(w, c + k, r - up); if (t !== T.empty) return false; }
  }
  const x = s.x / SUB;
  const y = s.y / SUB;
  for (const h of w.hazards) if (Math.abs(h.x - x) < 700 && Math.abs(h.y - y) < 400) return false;
  for (const p of w.plats) if (Math.abs(p.x - x) < 400 && Math.abs(p.y - y) < 300) return false;
  if (w.room && x > w.room.x0 - 64) return false;
  if (!god && (s.foes.length || s.bullets.length)) return false;
  return true;
}

function cellDist(w: World, f: Int32Array, s: YokaiState): number {
  const c = Math.floor(s.x / SUB / TILE);
  const r = Math.floor((s.y / SUB - 20) / TILE);
  const v = c >= 0 && c < w.W && r >= 0 && r < w.H ? f[r * w.W + c] : -1;
  if (v >= 0) return v;
  const r2 = Math.floor((s.y / SUB - 4) / TILE);
  const v2 = c >= 0 && c < w.W && r2 >= 0 && r2 < w.H ? f[r2 * w.W + c] : -1;
  return v2 >= 0 ? v2 : 99999;
}

/** 마지막 탐색에서 가장 앞섰던 자리 (실패 원인 찾기용, px) */
export const lastProgress = { x: 0, y: 0, t: 0, v: -Infinity };

export function solve(mapId: number, char: CharId, opts: BotOptions = {}): BotResult | null {
  const K = opts.beam ?? 6;
  Object.assign(lastProgress, { x: 0, y: 0, t: 0, v: -Infinity });
  const seed = opts.seed ?? 1;
  const world = buildWorld(mapDef(mapId));
  const maxT = opts.maxTicks ?? world.limitTicks - 60;
  const root = createRun(mapId, char, seed, opts);
  const door = world.door!;
  const room = world.room!;
  const fDoor = distanceField(world, Math.floor(door.x / TILE), Math.floor((door.y - 16) / TILE));
  const fRoom = distanceField(world, Math.floor((room.x0 + 200) / TILE), Math.floor((room.floor - 16) / TILE));
  const atk = opts.noAttack ? 0 : A;

  const score = (s: YokaiState): number => {
    if (s.key === 2) return 3e7 - cellDist(world, fDoor, s);
    if (s.key === 1) return 2e7 - Math.floor((Math.abs(s.x - s.keyX) + Math.abs(s.y - s.keyY)) / SUB);
    if (s.lock || s.bossIdx > 0) {
      const b = s.boss;
      const dealt = b ? b.max - b.hp : 0;
      return 1e7 + s.bossIdx * 1e5 + dealt * 100 - (b ? Math.floor(Math.abs(s.x - b.x) / SUB / 64) : 0);
    }
    return -cellDist(world, fRoom, s) * 64 + Math.floor(s.x / SUB / 8);
  };

  const buckets: Node[][] = [];
  const put = (n: Node) => { (buckets[n.s.t] ??= []).push(n); };
  put({ s: root.s, parent: null, bits: [] });
  const seen = new Set<string>();
  let best: Node | null = null;
  const run: Run = { world, s: root.s };

  const sim = (from: YokaiState, fixed: readonly number[], air: number | null, parent: Node): void => {
    run.s = cloneState(from);
    const bits: number[] = [];
    const bad = () => run.s.deaths > 0 || run.s.result === 'fail';
    for (const b of fixed) {
      step(run, b, null);
      bits.push(b);
      if (bad()) return;
      if (run.s.result) break;
    }
    if (air !== null) {
      let n = 0;
      while (!run.s.result && run.s.mode === MODE.air && n++ < 240) {
        step(run, air, null);
        bits.push(air);
        if (bad()) return;
      }
    }
    const node: Node = { s: run.s, parent, bits };
    if (run.s.result === 'clear') {
      if (!best || run.s.t < best.s.t) best = node;
      return;
    }
    if (run.s.t > maxT) return;
    put(node);
  };

  for (let t = 0; t <= maxT; t++) {
    if (best && t >= (best as Node).s.t) break;
    const list = buckets[t];
    if (!list) continue;
    buckets[t] = undefined as unknown as Node[];
    for (const n of list) {
      const v = ((n as Node & { v?: number }).v = score(n.s));
      if (v > lastProgress.v) Object.assign(lastProgress, { v, x: Math.floor(n.s.x / SUB), y: Math.floor(n.s.y / SUB), t: n.s.t });
    }
    list.sort((a, b) => (b as Node & { v: number }).v - (a as Node & { v: number }).v);
    let kept = 0;
    for (const n of list) {
      if (kept >= K) break;
      const s = n.s;
      const key = `${t >> 5}|${s.mode}|${s.x >> 11}|${s.y >> 11}|${s.vy > 0 ? 1 : s.vy < 0 ? 2 : 0}|${s.support}|${s.key}|${s.boss ? s.boss.hp : -1}|${s.bossIdx}`;
      if (seen.has(key)) continue;
      seen.add(key);
      kept++;
      expand(n);
    }
  }

  function jumps(n: Node, s: YokaiState): void {
    for (const [d, a] of COMBOS) {
      const dirB = d > 0 ? R : d < 0 ? L : 0;
      {
        const airB = (a > 0 ? R : a < 0 ? L : 0) | atk;
        for (const high of [true, false]) {
          const pre = s.prevB & J ? [dirB | atk] : [];
          const hold = high ? 14 : 2;
          const seq = [...pre, ...Array(hold).fill(dirB | J | atk)];
          // 높은 점프: 공중 방향을 누르면서 버튼도 계속 (높이는 4틱에서 정해짐)
          sim(s, seq.map((b, i) => (i >= pre.length + 4 ? (b & ~(L | R)) | (airB & (L | R)) : b)), airB, n);
        }
      }
    }
  }

  function expand(n: Node): void {
    const s = n.s;
    if (s.mode === MODE.ladder) {
      sim(s, Array(8).fill(U), null, n);
      sim(s, Array(8).fill(D), null, n);
      const pre = s.prevB & J ? [0] : [];
      sim(s, [...pre, J], 0, n);
      return;
    }
    if (s.mode === MODE.air) {
      sim(s, [], atk, n);
      sim(s, [], R | atk, n);
      return;
    }
    if (s.mode !== MODE.ground) return;
    if (boring(world, s, !!opts.god)) { sim(s, Array(8).fill(R | atk), R | atk, n); return; }
    sim(s, [R | atk, R | atk, R | atk, R | atk], R | atk, n);
    sim(s, [L | atk, L | atk, L | atk, L | atk], L | atk, n);
    sim(s, [atk, atk, atk, atk], atk, n);
    if (s.lock || s.boss) sim(s, [U | A, U | A, U | A, U | A], atk, n);
    jumps(n, s);
    sim(s, Array(8).fill(U), U, n);
    const preD = s.prevB & J ? [D] : [];
    sim(s, [...preD, D | J, D], 0, n);
    sim(s, Array(8).fill(D), D, n);
  }

  const b = best as Node | null;
  if (!b) return null;
  const parts: number[][] = [];
  for (let x: Node | null = b; x; x = x.parent) parts.push(x.bits);
  const bits = parts.reverse().flat();
  return { bits, log: encodeLog(bits), ticks: bits.length, state: b.s };
}

/** 점점 넓은 빔으로 다시 해 본다 */
export function solveHard(mapId: number, char: CharId, opts: BotOptions = {}): BotResult | null {
  for (const beam of [opts.beam ?? 4, 10, 24]) {
    const r = solve(mapId, char, { ...opts, beam });
    if (r) return r;
  }
  return null;
}

/** 보스 이름 (기록용) */
export const bossNames = (mapId: number) => mapDef(mapId).bosses.map(b => BOSSES[b].name);
