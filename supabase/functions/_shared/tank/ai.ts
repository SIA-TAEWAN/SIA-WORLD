/**
 * 시아탱크 AI (화면 · tank-finish 가 같이 쓴다). 결정적: 같은 판 상태와 같은 Rng 상태면 어느 기기 · 서버에서도 같은 수를 둔다
 * (Math.hypot 대신 dmath 의 dhypot — 점수 비교 한 끗 차이로 다른 수가 나오지 않게).
 *
 * 사람처럼 쏜다 (TANK_RULES 2):
 *   · 영점 잡기 — 첫 발은 '떨어질 곳'을 대충(spread) 노리고, 다음 발부터는 지난 발이 빗나간 만큼(Match.lastShots)을 보고
 *     그 일부(keep)만 남기고 고쳐 간다. 나나 상대가 많이 움직였으면 처음부터 다시 잡는다.
 *   · 바람 읽기 오차 — 새로 조준할 때 바람을 windRead 만큼 틀리게 읽는다 (영점을 잡으면서 줄어든다). 쉬움은 바람을 덜 센다(windTrust).
 *   · 손 떨림 — 매 발 jitter 만큼.
 *   · 위험하면 피한다 — 상대의 지난 발이 내 곁에 떨어졌고 그 뒤 내가 안 움직였으면, 상대 반대쪽으로 걸어 영점을 흐트린다.
 *   · 성격 (판 씨앗 + 자리로 정해지는 personaOf): 신중형(잘 피하고 일찍 고친다) · 공격형(특수탄 · 아이템 욕심, 체력이 낮을수록 더) ·
 *     변칙형(특수탄을 즐기고 가끔 괜히 자리를 옮긴다).
 * '생각하는 시간'과 포신을 이리저리 움직이는 연출은 화면(GameScene.updateAi)만 한다 (기록 · 서버와 상관없다, Math.random).
 * 여기서 고르는 수가 바뀌면 TANK_RULES 를 올린다 (서버가 AI 를 다시 돌려 기록과 맞춰 본다).
 */
import type { Match } from './match.ts';
import type { Difficulty, TankState, TurnInput } from './types.ts';
import type { Rng } from './rng.ts';
import { fly, tankCenter, type ShotWorld } from './shot.ts';
import type { WeaponDef } from './data.ts';
import { dhypot } from './dmath.ts';

interface Skill {
  /** 첫 발(영점이 없을 때) 떨어질 곳 오차 (±px, 삼각분포) */
  spread: number;
  /** 지난 발 빗나간 거리 중 이번에도 남는 몫 (0 = 한 번에 고친다) */
  keep: number;
  /** 매 발 손 떨림 (±px) */
  jitter: number;
  /** 새로 조준할 때 바람을 틀리게 읽는 몫 (±, 1 = 0~2배로 읽음) */
  windRead: number;
  /** 바람을 얼마나 셈에 넣나 (초보는 바람을 덜 본다 — 지난 발의 빗나감으로만 조금씩 맞춘다) */
  windTrust: number;
  ultChance: number;
  special: number;
  items: boolean;
  /** 상대가 영점을 잡았을 때 피할 기본 확률 */
  dodge: number;
}

export const SKILL: Record<Difficulty, Skill> = {
  easy: { spread: 320, keep: 0.9, jitter: 130, windRead: 1, windTrust: 0.4, ultChance: 0.5, special: 0.15, items: false, dodge: 0.08 },
  normal: { spread: 150, keep: 0.78, jitter: 56, windRead: 0.5, windTrust: 1, ultChance: 0.9, special: 0.25, items: true, dodge: 0.35 },
  hard: { spread: 30, keep: 0.2, jitter: 8, windRead: 0.12, windTrust: 1, ultChance: 1, special: 0.3, items: true, dodge: 0.55 },
};

/** 성격: 신중형 · 공격형 · 변칙형 */
export type Persona = 'careful' | 'bold' | 'tricky';
export const PERSONAS: readonly Persona[] = ['careful', 'bold', 'tricky'];
export const PERSONA_NAME: Record<Persona, string> = { careful: '신중형', bold: '공격형', tricky: '변칙형' };

interface Trait {
  /** 특수탄 확률에 더함 */
  special: number;
  /** 피할 확률 배율 */
  dodge: number;
  /** 수리킷을 쓰는 체력 비율 */
  repairAt: number;
  /** 파워업 · 두발 쓸 확률 */
  boost: number;
  /** 위험하지 않아도 괜히 자리를 옮길 확률 */
  wander: number;
}
const TRAIT: Record<Persona, Trait> = {
  careful: { special: -0.05, dodge: 1.4, repairAt: 0.6, boost: 0.5, wander: 0 },
  bold: { special: 0.12, dodge: 0.5, repairAt: 0.4, boost: 0.85, wander: 0 },
  tricky: { special: 0.25, dodge: 1, repairAt: 0.5, boost: 0.6, wander: 0.2 },
};

/** 이 판에서 이 자리 AI 의 성격 (판 씨앗 · 자리 번호로만 정한다 — AI 난수를 쓰지 않는다) */
export function personaOf(match: Pick<Match, 'seed'>, idx: number): Persona {
  let h = (match.seed ^ Math.imul(idx + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return PERSONAS[h % PERSONAS.length];
}

/** 체력이 이 비율 아래면 '몰렸다' — 공격형은 더 세게, 신중형은 더 조심 */
const LOW_HP = 0.4;
/** 영점을 이어 가는 조건: 나 · 상대가 쏜 뒤 이만큼(px) 안에서만 움직였고, 이 턴 수 안 */
const ZERO_MOVE = 24;
const ZERO_TURNS = 8;
/** 상대의 지난 발이 내게서 이만큼(px) 안에 떨어졌으면 위험 */
const DANGER_R = 70;

export interface Aim {
  angle: number;
  power: number;
  facing: 1 | -1;
  score: number;
}

/**
 * 각도·파워를 시뮬레이션해서 목표에 가장 가까이 떨어지는 조합을 찾는다.
 * off: 목표 탱크에서 가로로 이만큼 떨어진 곳을 노린다 (사람의 조준 오차 — 0 이면 탱크 자체).
 */
export function bestAim(match: Match, shooter: TankState, target: TankState, w: WeaponDef, wind: number, off = 0): Aim {
  const world: ShotWorld = { terrain: match.terrain, tanks: match.tanks, wind, wall: match.wall };
  const tc = tankCenter(target);
  const px = tc.x + off;
  const facing: 1 | -1 = target.x >= shooter.x ? 1 : -1;
  const { angleMin, angleMax } = shooter.def;

  const tilt = match.tilt(shooter);
  const evalShot = (angle: number, power: number) => {
    const out = fly(world, { owner: shooter.idx, facing, angle: angle + facing * tilt, power, weapon: w, damageMul: 1, volleys: 1, tilt }, null);
    const hit = out.impacts[0];
    if (!hit) return 1e6;
    if (off === 0) return hit.target === target.idx ? 0 : dhypot(hit.x - tc.x, hit.y - tc.y);
    // 옆을 노릴 때: 가로 거리가 중요하다 (그 자리의 땅 높이는 모른다고 본다)
    return Math.abs(hit.x - px) + Math.abs(hit.y - tc.y) * 0.25;
  };

  let best: Aim = { angle: angleMin, power: 50, facing, score: Infinity };
  for (let a = angleMin; a <= angleMax; a += 2) {
    for (let p = 12; p <= 100; p += 2.5) {
      const s = evalShot(a, p);
      if (s < best.score) best = { angle: a, power: p, facing, score: s };
    }
  }
  const coarse = { ...best };
  for (let a = coarse.angle - 2; a <= coarse.angle + 2; a += 0.5) {
    if (a < angleMin || a > angleMax) continue;
    for (let p = coarse.power - 3; p <= coarse.power + 3; p += 0.5) {
      if (p < 0 || p > 100) continue;
      const s = evalShot(a, p);
      if (s < best.score) best = { angle: a, power: p, facing, score: s };
    }
  }
  return best;
}

function pickTarget(match: Match, me: TankState): TankState {
  const enemies = match.tanks.filter((t) => t.alive && t.team !== me.team);
  enemies.sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x));
  return enemies[0];
}

/** 삼각분포 [-1, 1] (가운데가 잦다 — 사람의 오차) */
const tri = (rng: Rng) => rng.next() + rng.next() - 1;

/**
 * 영점: 지난 발을 아직 믿을 수 있으면 { miss } (지난 발이 그때 목표 자리에서 가로로 얼마나 빗나갔나), 아니면 null.
 */
export function zeroOf(match: Match, me: TankState, target: TankState): { miss: number } | null {
  const l = match.lastShots[me.idx];
  if (!l) return null;
  const facing = target.x >= me.x ? 1 : -1;
  const was = l.at[target.idx];
  if (l.facing !== facing || was === undefined) return null;
  if (match.turn - l.turn > ZERO_TURNS) return null;
  if (Math.abs(me.x - l.x) > ZERO_MOVE || Math.abs(target.x - was) > ZERO_MOVE) return null;
  // 적이 여럿이면(2:2 · 2:1 에서 AI 가 넘겨받은 자리) 지난 발이 이번 목표를 노린 것이었을 때만 (pickTarget 과 같이 그때 가장 가까운 적).
  // 다른 적을 노린 발의 빗나감을 이번 목표에 대면 엉뚱한 곳을 노린다
  const dt = Math.abs(was - l.x);
  for (const o of match.tanks) {
    if (o.idx === target.idx || o.team === me.team) continue;
    const ox = l.at[o.idx];
    if (ox === undefined) continue;
    const d = Math.abs(ox - l.x);
    if (d < dt || (d === dt && o.idx < target.idx)) return null;
  }
  return { miss: l.ix - was };
}

/** 상대(by)가 나를 노려 쏜 지난 발이 내 곁에 떨어졌고, 그 뒤 내가 거의 안 움직였는가 */
export function inDanger(match: Match, me: TankState, by: TankState): boolean {
  const l = match.lastShots[by.idx];
  if (!l) return false;
  const was = l.at[me.idx];
  if (was === undefined || Math.abs(me.x - was) > ZERO_MOVE) return false;
  return Math.abs(l.ix - me.x) < DANGER_R;
}

/** 물이 이만큼(px) 아래까지 올라오면 높은 곳을 찾는다 */
export const FLEE_MARGIN = 60;

/**
 * 서든데스: 물이 가까우면 걸어서 갈 수 있는 가장 높은 곳으로 (부호 = 방향, 걸음 수).
 * 물이 없거나 아직 멀거나 더 높은 곳이 없으면 null.
 */
export function fleeWater(match: Match): number | null {
  const water = match.water;
  if (water === null) return null;
  const me = match.cur;
  if (me.y < water - FLEE_MARGIN) return null;
  let best: { steps: number; y: number } | null = null;
  for (const dir of [1, -1] as const) {
    const path = match.probeWalk(dir);
    path.forEach((p, i) => {
      const steps = (i + 1) * dir;
      // 더 높은 곳, 같으면 덜 걷는 쪽
      if (!best || p.y < best.y || (p.y === best.y && Math.abs(steps) < Math.abs(best.steps))) best = { steps, y: p.y };
    });
  }
  const found = best as { steps: number; y: number } | null;
  return found && found.y <= me.y - 3 ? found.steps : null;
}

/**
 * 자리 옮기기: away 쪽(아니면 반대쪽)으로 lo~hi 걸음. 구덩이로 많이 내려가거나 물가로 가는 길은 짧게 끊는다.
 * 갈 데가 없으면 0.
 */
function shift(match: Match, rng: Rng, away: 1 | -1, lo: number, hi: number): number {
  const want = Math.round(rng.range(lo, hi));
  const me = match.cur;
  for (const dir of [away, -away as 1 | -1]) {
    const path = match.probeWalk(dir, want);
    let n = 0;
    for (const p of path) {
      if (p.y > me.y + 40) break;
      if (match.water !== null && p.y > match.water - FLEE_MARGIN) break;
      n++;
    }
    if (n >= lo * 0.6) return n * dir;
  }
  return 0;
}

/** 이동할 거리(부호 = 방향). 조준이 잘 안 나오면 다가가고, 상대가 영점을 잡았으면 피한다. */
export function decideMove(match: Match, diff: Difficulty, rng: Rng): number {
  const me = match.cur;
  // 서든데스: 물이 차오르면 먼저 높은 곳으로 피한다
  const flee = fleeWater(match);
  if (flee !== null) return flee;
  const target = pickTarget(match, me);
  if (!target) return 0;
  const sk = SKILL[diff];
  const tr = TRAIT[personaOf(match, me.idx)];
  const toward: 1 | -1 = target.x >= me.x ? 1 : -1;
  const low = me.hp < me.maxHp * LOW_HP;
  // 위험: 상대의 지난 발이 곁에 떨어졌다 → 상대 반대쪽으로 (몰린 신중형은 더 잘, 몰린 공격형은 버틴다)
  if (inDanger(match, me, target)) {
    const p = sk.dodge * tr.dodge * (low ? (tr.dodge > 1 ? 1.3 : tr.dodge < 1 ? 0.6 : 1) : 1);
    if (rng.next() < p) {
      const n = shift(match, rng, -toward as 1 | -1, 22, 42);
      if (n !== 0) return n;
    }
  }
  if (diff === 'easy') return rng.next() < 0.3 ? Math.round(rng.range(-25, 25)) : 0;
  const aim = bestAim(match, me, target, match.weaponOf(me, 0), match.wind);
  if (aim.score >= 40) return Math.round(toward * rng.range(20, match.moveLeft));
  // 변칙형: 가끔 괜히 자리를 옮긴다 (상대의 영점을 흐트린다)
  if (tr.wander > 0 && rng.next() < tr.wander) return shift(match, rng, rng.next() < 0.5 ? 1 : -1, 12, 30);
  return 0;
}

export function decideShot(match: Match, diff: Difficulty, rng: Rng): TurnInput {
  const sk = SKILL[diff];
  const me = match.cur;
  const tr = TRAIT[personaOf(match, me.idx)];
  const target = pickTarget(match, me);
  const low = me.hp < me.maxHp * LOW_HP;

  // 조준 오차: 영점이 있으면 지난 발에서 고치고, 없으면 대충
  const zero = zeroOf(match, me, target);
  const off = Math.round(zero ? zero.miss * sk.keep + tri(rng) * sk.jitter : tri(rng) * sk.spread + tri(rng) * sk.jitter);
  const windErr = (zero ? sk.windRead * sk.keep : sk.windRead) * (rng.next() * 2 - 1);
  const wind = match.wind * sk.windTrust * (1 + windErr);

  let weapon: 0 | 1 | 2 = 0;
  const special = sk.special + tr.special + (low && tr.boost > 0.8 ? 0.2 : 0);
  if (match.canUseUlt(me) && rng.next() < sk.ultChance) weapon = 2;
  else if (rng.next() < special && (match.weaponOf(me, 1).behavior !== 'build' || (match.weaponOf(me, 1).damage > 0 && Math.abs(target.x - me.x) > 160))) weapon = 1;
  if (match.weaponLock !== undefined) weapon = match.weaponLock;
  let aim = bestAim(match, me, target, match.weaponOf(me, weapon), wind, off);
  if (weapon !== 0 && aim.score > 40 && match.weaponLock === undefined) {
    // 이 무기로는 닿지 않으면 기본 무기로
    const base = bestAim(match, me, target, match.weaponOf(me, 0), wind, off);
    if (base.score < aim.score) {
      aim = base;
      weapon = 0;
    }
  }

  let itemSlot: number | null = null;
  const has = (id: string) => me.items.findIndex((i) => i === id);
  if (sk.items || diff === 'easy') {
    const r = has('repair');
    if (r >= 0 && me.hp < me.maxHp * tr.repairAt) itemSlot = r;
  }
  // 파워업 · 두발: 맞을 것 같을 때 (영점이 잡혔고 이번 조준이 목표 가까이)
  if (sk.items && itemSlot === null && aim.score < 30 && Math.abs(off) < 30) {
    for (const id of ['power', 'double']) {
      const i = has(id);
      if (i >= 0 && rng.next() < tr.boost) {
        itemSlot = i;
        break;
      }
    }
  }

  const angle = Math.max(me.def.angleMin, Math.min(me.def.angleMax, aim.angle));
  const power = Math.max(5, Math.min(100, aim.power));
  return { angle: Math.round(angle * 2) / 2, power: Math.round(power * 2) / 2, facing: aim.facing, weapon, itemSlot };
}

/** AI가 대기실에서 아이템을 산다 */
export function aiItems(diff: Difficulty, rng: Rng) {
  if (diff === 'easy') return [];
  const pool = ['repair', 'power', 'double', 'repair'] as const;
  const picks: string[] = [];
  let pts = 1000;
  const prices: Record<string, number> = { repair: 300, power: 300, double: 400 };
  for (let i = 0; i < 3; i++) {
    const it = rng.pick(pool);
    if (prices[it] <= pts) {
      picks.push(it);
      pts -= prices[it];
    }
  }
  return picks as ('repair' | 'power' | 'double')[];
}
