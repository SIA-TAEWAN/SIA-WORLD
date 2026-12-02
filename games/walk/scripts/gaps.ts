/**
 * 시아산책 PRD '착지 후 다음 점프까지 최소 간격 0.6 / 0.5 / 0.35초' (규칙 3부터, 1~4지역은 0.8 → 0.6) — 판 생성기와 시험이 같이 쓴다.
 *
 * 간격 = 앞 장애물을 넘은 점프가 땅에 닿은 곳 → 다음 장애물을 넘는 점프를 떼는 곳 (걷는 속도 3 px/틱으로, 규칙 3부터 가속 없음).
 * 장애물마다 '가장 짧게 넘는 점프'(걷는 속도, 누르는 틱 1~20 중 비행 거리가 가장 짧은 것, 같은 거리면 가장 늦게 떼는 자리)를 시뮬레이션과
 * 같은 식으로 찾아
 *   runup = 장애물 시작(x0) − 떼는 자리   (웅덩이는 발 끝으로 가장자리에서 뗄 수 있어 음수)
 *   over  = 닿는 자리 − 장애물 끝(x1)    (웅덩이는 발 끝으로 가장자리에 닿을 수 있어 음수)
 * 그래서 두 장애물 사이 평지(앞평지) ≥ 최소 간격 × 6px + runup(다음) + over(앞) 이면 그 사이 땅에서 최소 간격만큼 달릴 수 있고, 그보다 길게 두지 않는다.
 *   점프 · 북으로 넘는 것 (웅덩이 · 연못 · 울타리 · 돌담 · 돌담+웅덩이 · 돌다리 · 북 · 북+높은 담 · 요괴 연못) = 위처럼 계산.
 *   때를 맞춰 넘는 것 (요괴 · 통나무 · 통통 공 · 덩굴 · 발판) = 어림값 TIMED (그 안에서 기다리는 땅이 더 있다).
 * 북은 밟는 자리를 고를 수 없어 떼는 자리 = 북 앞 11px(가장 이른 곳), 닿는 자리 = 가장 늦게 밟았을 때 (둘 다 나쁜 쪽).
 */
import {
  BODY_HW, FOOT_HW, PHYS, SIZES, SUB, TIER, buildChunks, type ChunkSpec, type World,
} from '../src/rules.ts';

/** 걷는 속도 (px/틱) */
export const RUN_PX = PHYS.walkSpeed / SUB;
/** 최소 간격을 땅 길이로 (px) */
export const gapPx = (tier: 1 | 2 | 3): number => TIER[tier].minGapTicks * RUN_PX;

/** 때를 맞추는 조각의 어림 runup · over (px). 규칙 3: 걷는 속도가 반이라 달릴 때 값의 반 (같은 시간) */
export const TIMED: Record<string, { runup: number; over: number }> = {
  // 땅 위 구간: 들어가자마자 · 나가기 직전에 오는 것을 넘는 점프 한 번 몫
  yokai: { runup: 32, over: 32 },
  logs: { runup: 32, over: 8 },
  balls: { runup: 32, over: 8 },
  // 연못 가장자리에서 떼고, 덩굴 · 발판에서 뛰어 건너편에 닿는다
  vine: { runup: 0, over: 32 },
  movers: { runup: 0, over: 32 },
  lift: { runup: 0, over: 32 },
  moveryokai: { runup: 0, over: 32 },
  // 규칙 4: 덩굴 두 번 = 덩굴과 같다 (마지막은 둘째 덩굴에서 놓아 건너편에)
  vine2: { runup: 0, over: 32 },
  // 규칙 4 통나무 계단: 연못 가장자리 가까이서 첫 칸에 뛰어오르고 (봇 −9~60px), 마지막 칸에서 걸어 내려서거나 살짝 뛰어 가장자리에 닿는다 (봇 −5~−3px)
  stairs: { runup: 8, over: 0 },
};

export interface Footprint {
  runup: number;
  over: number;
  /** 점프로 넘을 때: 누르는 틱 · 떼는 자리 (조각 하나만 만든 세계의 px) — 시험이 이대로 입력을 만들어 확인한다 */
  hold?: number;
  takeoff?: number;
}

/** 점프 궤적: k = 1.. 틱 끝의 발 높이 (SUB, 위가 −). 마지막 = 땅에 닿는 틱 (sim.ts 공중 계산과 같은 순서) */
function jumpArc(hold: number): number[] {
  let vy = -PHYS.jumpVy;
  let holding = 1;
  let y = 0;
  const out: number[] = [];
  for (let k = 1; k < 200; k++) {
    const J = k <= hold;
    if (holding) {
      if (!J) { holding = 0; if (vy < -PHYS.jumpCut) vy = -PHYS.jumpCut; }
      else if (vy >= 0) holding = 0;
    }
    vy = Math.min(vy + (holding && vy < 0 ? PHYS.gravity : PHYS.fallGravity), PHYS.maxFall);
    y += vy;
    out.push(y);
    if (y >= 0) break;
  }
  return out;
}
/** 북: 밟은 틱 (높이 drumH 에서) 다음 틱부터 */
function drumArc(): number[] {
  let vy = -PHYS.drumVy;
  let holding = 2;
  let y = -SIZES.drumH * SUB;
  const out: number[] = [];
  for (let k = 1; k < 300; k++) {
    if (holding && vy >= 0) holding = 0;
    vy = Math.min(vy + (holding && vy < 0 ? PHYS.gravity : PHYS.fallGravity), PHYS.maxFall);
    y += vy;
    out.push(y);
    if (y >= 0) break;
  }
  return out;
}
const ARCS = Array.from({ length: 21 }, (_, h) => (h ? jumpArc(h) : []));
const DRUM_ARC = drumArc();

function onGround(w: World, x: number): boolean {
  return w.ground.some(g => g.x0 < x + FOOT_HW && g.x1 > x - FOOT_HW);
}
const hitsFence = (w: World, x: number, ySub: number): boolean =>
  w.fences.some(f => x + BODY_HW > f.x && x - BODY_HW < f.x + f.w && ySub > -f.h * SUB);

/** 떼는 자리 xs (px) 에서 궤적 arc 로 날아 장애물(x1 까지)을 넘고 땅에 닿나 → 닿는 자리 */
function fly(w: World, arc: number[], xs: number, x1: number): number | null {
  for (let k = 1; k <= arc.length; k++) {
    const x = xs + k * RUN_PX;
    const y = k === arc.length ? 0 : arc[k - 1];
    if (hitsFence(w, x, y)) return null;
    if (k === arc.length) return onGround(w, x) && x + FOOT_HW > x1 ? x : null;
  }
  return null;
}

const cache = new Map<string, Footprint>();

/** 조각 하나의 runup · over (앞평지 값과 상관없다) */
export function footprint(spec: ChunkSpec): Footprint {
  const key = JSON.stringify([spec[0], ...spec.slice(2)]);
  const hit = cache.get(key);
  if (hit) return hit;
  const fp = compute(spec);
  cache.set(key, fp);
  return fp;
}

function compute(spec: ChunkSpec): Footprint {
  const kind = spec[0];
  if (TIMED[kind]) return TIMED[kind];
  // 돌다리 = 같은 웅덩이를 잇달아 (조각의 처음 · 끝 = 웅덩이 하나)
  if (kind === 'stones') return footprint(['pond', 0, spec[4]]);
  // 돌담 + 웅덩이: 한 번에 못 넘으면 (규칙 2 점프) 돌담을 넘어 사이 땅에 닿고 웅덩이를 또 뛴다 → 처음 = 돌담, 끝 = 웅덩이
  if (kind === 'wallpond') {
    try { return compute1(spec); } catch {
      return { runup: footprint(['fence', 0, spec[2], SIZES.fenceW]).runup, over: footprint(['pond', 0, spec[4]]).over };
    }
  }
  return compute1(spec);
}

function compute1(spec: ChunkSpec): Footprint {
  const kind = spec[0];
  const w = buildChunks([spec]);
  const x0 = w.obstacles[0].x0;
  const x1 = w.obstacles[w.obstacles.length - 1].x1;
  if (kind === 'drum' || kind === 'drumwall') {
    const dx = w.drums[0].x;
    // 발 끝이 북에 닿는 첫 자리: dx − 10 (가장 이름) ~ dx − 8 (가장 늦음, 3px 걸음)
    const landAt = (xb: number) => fly(w, DRUM_ARC, xb, x1);
    const first = Array.from({ length: RUN_PX }, (_, i) => landAt(dx - FOOT_HW + 1 + i));
    if (first.every(l => l != null)) return { runup: FOOT_HW - 1, over: Math.max(...first.map(l => l! - x1)) };
    // 달려와 밟으면 못 건너는 넓은 연못: 짧게 뛰어(1틱) 북 위 더 안쪽에 내려앉아 튄다 — 가장 바깥에서 되는 자리 기준
    let best: Footprint | null = null;
    for (let hold = 1; hold <= 20; hold++) {
      const arc = ARCS[hold];
      for (let xs = dx - FOOT_HW; xs > dx - 300; xs--) {
        if (best && xs <= best.takeoff!) break;
        // 내려오다 발이 북 높이 아래로 들어온 첫 틱에 튄다
        let xb: number | null = null;
        for (let k = 1; k <= arc.length; k++) {
          const x = xs + k * RUN_PX;
          const down = k > 1 && arc[k - 1] >= arc[k - 2];
          if (down && arc[k - 1] >= -SIZES.drumH * SUB && x + FOOT_HW > dx && x - FOOT_HW < dx + SIZES.drumW) { xb = x; break; }
        }
        const land = xb == null ? null : landAt(xb);
        if (land == null) continue;
        best = { runup: dx - xs, over: land - x1, hold, takeoff: xs };
        break;
      }
    }
    if (!best) throw new Error(`북으로 못 넘음 ${JSON.stringify(spec)}`);
    return best;
  }
  let best: { n: number; xs: number; hold: number; land: number } | null = null;
  for (let hold = 1; hold <= 20; hold++) {
    const arc = ARCS[hold];
    if (best && arc.length > best.n) continue;
    for (let xs = x0 + FOOT_HW - 1; xs >= x0 - 400; xs--) {
      // 떼기 전 틱: 땅 위, 울타리에 안 닿음
      if (!onGround(w, xs) || hitsFence(w, xs, 0)) continue;
      const land = fly(w, arc, xs, x1);
      if (land == null) continue;
      if (!best || arc.length < best.n || (arc.length === best.n && xs > best.xs)) best = { n: arc.length, xs, hold, land };
      break; // 이 hold 에서 가장 늦게 떼는 자리
    }
  }
  if (!best) throw new Error(`점프로 못 넘음 ${JSON.stringify(spec)}`);
  return { runup: x0 - best.xs, over: best.land - x1, hold: best.hold, takeoff: best.xs };
}

/** 두 장애물 조각 사이에 있어야 할 평지 (px). + 2px = 3px 걸음 어긋남 (착지 자리에서 정확히 최소 간격 틱을 달린 자리가 떼는 자리보다 뒤가 아니게) */
export function needFlat(prev: ChunkSpec, next: ChunkSpec, tier: 1 | 2 | 3): number {
  return gapPx(tier) + footprint(next).runup + footprint(prev).over + RUN_PX - 1;
}
/** 돌다리 돌 폭 (돌 위에서도 같은 간격) */
export function stoneNeed(pondW: number, tier: 1 | 2 | 3): number {
  const f = footprint(['pond', 0, pondW]);
  return gapPx(tier) + f.runup + f.over + RUN_PX - 1;
}
