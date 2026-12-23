/**
 * 엘리멘탈 나이츠 키우기 규칙 (games/idle/PRD.md). 화면 · 로컬 모드(?local=1) · Edge Function idle-action 이 이 한 벌을 같이 쓴다.
 * 상태는 JSON 하나 (idle_profiles.state). 시간은 advance(state, now) 한 곳에서만 흐른다: now 는 서버 시각(ms).
 *  - 마지막 계산(at)에서 60초 안: 켜 놓은 사냥 (스테이지가 넘어간다)
 *  - 그보다 길면: 앞 60초는 켜 놓은 사냥, 나머지는 방치 보상(pending, 50% 속도, 최대 12시간, 스테이지는 그대로)
 * 사냥 속도는 전투력으로 정해진다 (초당 min(0.8, 1 / (1.25 + 몬스터 체력 / 초당 피해)) 마리). 화면의 전투는 이 결과를 보여 줄 뿐이다.
 * 보스 승패도 여기서 정한다 (fight). 난수는 씨앗(seed)에서만 (장비 드롭).
 * 더하기 · 곱하기 · 나누기 · Math.floor 만 쓴다 (Math.pow · sin 금지 — 루트 CLAUDE.md).
 */
import {
  B, ELEMS, ELEM_ATK, ELEM_HP, EXP, MISSIONS, STRONG, bossDps, bossHp, critCost, isBoss, isRegionBoss, jobOf, kstDay, mobExp, mobGold, mobHp, powi, regionIndex,
  stageElem, tierOf, trainCost, type Elem, type MissionId,
} from './balance.ts';
import { rngStep } from './rng.ts';

/** 규칙이 거절한 까닭 (영문 소문자 · 띄어쓰기만: 화면이 글자로 구분한다) */
export class RuleError extends Error {}

/** 장비 한 개: [칸 0~5, 등급 0~5, 단계 1~] */
export type Item = [number, number, number];
export interface Fight { start: number; end: number; win: boolean; why: 'win' | 'time' | 'dead'; hp: number; dps: number; stage: number }
export interface LastFight { stage: number; win: boolean; why: 'win' | 'time' | 'dead'; at: number; pet: number }
export interface Pending { sec: number; gold: number; exp: number; gear: Item[]; kills: number }
export interface IdleState {
  v: number;
  /** 마지막으로 계산한 서버 시각 (ms) */
  at: number;
  seed: number;
  gold: number;
  exp: number;
  level: number;
  train: { atk: number; hp: number; crit: number };
  stage: number;
  /** 지금까지 간 가장 높은 스테이지 (깬 수 = best − 1) · 그때의 시각 */
  best: number;
  bestAt: number;
  /** 이 스테이지에서 잡은 수 · 다음 한 마리까지의 진행 (0~1) */
  kills: number;
  acc: number;
  /** 보스 스테이지: 0 몬스터를 잡는 중 (다 잡으면 보스) · 2 보스에 져서 되풀이 사냥 */
  boss: number;
  fight: Fight | null;
  last: LastFight | null;
  auto: boolean;
  autoPow: number;
  knights: Elem[];
  /** 기사마다 여자 모습인가 (fire · water · wind · earth · 견습 순서) */
  female: boolean[];
  lead: number;
  equip: (Item | null)[];
  enh: number[];
  bag: Item[];
  /** 펫 6마리: 단계 0(없음)~3 · 다음 단계까지 준 먹이 */
  pets: number[];
  fed: number[];
  food: number;
  stones: number;
  picks: { gold: number; exp: number; gear: number };
  /** 지난 환생 때 깬 스테이지 수 */
  rebirthAt: number;
  pending: Pending;
  /** 하루 임무 (KST 날짜 day) */
  day: number;
  mis: Record<MissionId, number>;
  paid: MissionId[];
  /** 잡은 몬스터 수 (화면이 몬스터 종류를 고르는 데 쓴다) */
  total: number;
  /** 넘쳐서 골드로 바뀐 장비 수 (화면 알림용) */
  sold: number;
}

const emptyMis = (): Record<MissionId, number> => ({ claim: 0, train: 0, craft: 0, boss: 0, kills: 0 });

export function newState(now: number, seed: number): IdleState {
  return {
    v: B.rules, at: now, seed: seed >>> 0, gold: B.startGold, exp: 0, level: 1, train: { atk: 0, hp: 0, crit: 0 }, stage: 1, best: 1, bestAt: now, kills: 0, acc: 0, boss: 0,
    fight: null, last: null, auto: false, autoPow: 0, knights: [], female: [false, false, false, false, false], lead: 0, equip: [null, null, null, null, null, null],
    enh: [0, 0, 0, 0, 0, 0], bag: [], pets: [0, 0, 0, 0, 0, 0], fed: [0, 0, 0, 0, 0, 0], food: 0, stones: 0, picks: { gold: 0, exp: 0, gear: 0 }, rebirthAt: 0,
    pending: { sec: 0, gold: 0, exp: 0, gear: [], kills: 0 }, day: kstDay(now), mis: emptyMis(), paid: [], total: 0, sold: 0,
  };
}

// ---------- 저장된 JSON → 상태 (모르는 값은 기본값으로) ----------
const int = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = typeof v === 'number' && v === v ? Math.floor(v) : d;
  return n < lo ? lo : n > hi ? hi : n;
};
const num = (v: unknown, d = 0): number => (typeof v === 'number' && v === v && v >= 0 && v < 1e300 ? v : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
function item(v: unknown): Item | null {
  const a = arr(v);
  if (a.length !== 3) return null;
  return [int(a[0], 0, 5, 0), int(a[1], 0, 5, 0), int(a[2], 1, 9999, 1)];
}
const items = (v: unknown, max: number): Item[] => arr(v).map(item).filter((x): x is Item => !!x).slice(0, max);
const six = (v: unknown, hi: number): number[] => [0, 1, 2, 3, 4, 5].map((i) => int(arr(v)[i], 0, hi, 0));

export function cleanState(raw: unknown, now: number): IdleState {
  const r = obj(raw);
  if (typeof r.at !== 'number') return newState(now, (now ^ 0x5bd1e995) >>> 0);
  const tr = obj(r.train);
  const pk = obj(r.picks);
  const pe = obj(r.pending);
  const mi = obj(r.mis);
  const f = obj(r.fight);
  const l = obj(r.last);
  const why = (w: unknown) => (w === 'win' || w === 'dead' ? w : 'time');
  const knights = arr(r.knights).filter((k): k is Elem => ELEMS.includes(k as Elem)).filter((k, i, a) => a.indexOf(k) === i);
  const stage = int(r.stage, 1, B.maxStage, 1);
  const best = int(r.best, stage, B.maxStage, stage);
  const mis = emptyMis();
  for (const m of MISSIONS) mis[m] = int(mi[m], 0, 1e9, 0);
  return {
    v: B.rules, at: num(r.at, now), seed: int(r.seed, 0, 0xffffffff, 1) >>> 0, gold: num(r.gold), exp: num(r.exp), level: int(r.level, 1, B.maxLevel, 1),
    train: { atk: int(tr.atk, 0, 100000, 0), hp: int(tr.hp, 0, 100000, 0), crit: int(tr.crit, 0, B.critMaxN, 0) },
    stage, best, bestAt: num(r.bestAt, now), kills: int(r.kills, 0, B.killsPerStage, 0), acc: num(r.acc) < 1 ? num(r.acc) : 0, boss: r.boss === 2 ? 2 : 0,
    fight: typeof f.end === 'number' ? { start: num(f.start), end: num(f.end), win: f.win === true, why: why(f.why), hp: num(f.hp, 1), dps: num(f.dps, 1), stage: int(f.stage, 1, B.maxStage, stage) } : null,
    last: typeof l.at === 'number' ? { stage: int(l.stage, 1, B.maxStage, 1), win: l.win === true, why: why(l.why), at: num(l.at), pet: int(l.pet, -1, 5, -1) } : null,
    auto: r.auto === true, autoPow: num(r.autoPow), knights, female: [0, 1, 2, 3, 4].map((i) => arr(r.female)[i] === true), lead: int(r.lead, 0, 3, 0),
    equip: [0, 1, 2, 3, 4, 5].map((i) => { const it = item(arr(r.equip)[i]); return it && it[0] === i ? it : null; }), enh: six(r.enh, B.enhMax),
    bag: items(r.bag, B.bagMax), pets: six(r.pets, 3), fed: six(r.fed, 1000), food: int(r.food, 0, 1e9, 0), stones: int(r.stones, 0, 900, 0),
    picks: { gold: int(pk.gold, 0, 900, 0), exp: int(pk.exp, 0, 900, 0), gear: int(pk.gear, 0, 900, 0) }, rebirthAt: int(r.rebirthAt, 0, B.maxStage, 0),
    pending: { sec: num(pe.sec) > B.idleCapSec ? B.idleCapSec : num(pe.sec), gold: num(pe.gold), exp: num(pe.exp), gear: items(pe.gear, 400), kills: int(pe.kills, 0, 1e9, 0) },
    day: int(r.day, 0, 1e9, kstDay(now)), mis, paid: arr(r.paid).filter((m): m is MissionId => MISSIONS.includes(m as MissionId)).filter((m, i, a) => a.indexOf(m) === i),
    total: int(r.total, 0, 1e15, 0), sold: int(r.sold, 0, 1e15, 0),
  };
}

// ---------- 전투력 ----------
const petRate = (s: IdleState, i: number): number => B.petRate[s.pets[i]] ?? 0;
export const itemScore = (it: Item): number => it[2] * B.gradeMult[it[1]];
/** 장비가 주는 배율 [공격, 체력] */
export function gearMult(s: IdleState): [number, number] {
  let atk = 1;
  let hp = 1;
  for (let i = 0; i < 6; i++) {
    const it = s.equip[i];
    if (!it) continue;
    const v = itemScore(it) * (1 + B.enhRate * s.enh[i]);
    atk += B.slotAtk[i] * v;
    hp += B.slotHp[i] * v;
  }
  return [atk, hp];
}
/** 한 칸이 주는 값 (화면 표시용, 0.224 = +22.4%) */
export const slotValue = (it: Item | null, slot: number, enh: number): number => (it ? (B.slotAtk[slot] + B.slotHp[slot]) * itemScore(it) * (1 + B.enhRate * enh) : 0);
export const critChance = (s: IdleState): number => B.critBase + B.critPer * s.train.crit;
export const critDamage = (s: IdleState): number => B.critDmg + petRate(s, 3);
/** 기사가 없으면 견습기사 한 명 (원소 없음) */
export const party = (s: IdleState): (Elem | null)[] => (s.knights.length ? s.knights : [null]);
export const leadElem = (s: IdleState): Elem | null => s.knights[s.lead < s.knights.length ? s.lead : 0] ?? null;
/** 선봉의 원소가 이 스테이지에 유리한가 */
export const leadGood = (s: IdleState, stage = s.stage): boolean => { const l = leadElem(s); return !!l && STRONG[l] === stageElem(stage); };
/** 원소 배율 · 상성을 뺀 기사 한 명의 기본 공격력 */
export function baseAtk(s: IdleState): number {
  return (B.atkBase + B.atkPerLevel * s.level) * B.job[jobOf(s.level)] * powi(B.trainRate, s.train.atk) * gearMult(s)[0] * powi(2, s.stones) * (1 + petRate(s, 4));
}
export function baseHp(s: IdleState): number {
  return (B.hpBase + B.hpPerLevel * s.level) * B.job[jobOf(s.level)] * powi(B.trainRate, s.train.hp) * gearMult(s)[1] * powi(2, s.stones) * (1 + petRate(s, 2));
}
/** 기사마다 이 스테이지에서 주는 초당 피해 (상성 · 선봉 · 치명타 기대값 포함) */
export function knightDps(s: IdleState, stage = s.stage): number[] {
  const foe = stageElem(stage);
  const base = baseAtk(s) * (leadGood(s, stage) ? B.lead : 1) * (1 + critChance(s) * (critDamage(s) - 1));
  return party(s).map((k) => (k ? base * ELEM_ATK[k] * (STRONG[k] === foe ? B.strong : STRONG[foe] === k ? B.weak : 1) : base));
}
export const teamDps = (s: IdleState, stage = s.stage): number => { let t = 0; for (const d of knightDps(s, stage)) t += d; return t; };
export const knightHp = (s: IdleState): number[] => { const b = baseHp(s); return party(s).map((k) => (k ? b * ELEM_HP[k] : b)); };
export const teamHp = (s: IdleState): number => { let t = 0; for (const h of knightHp(s)) t += h; return t; };
/** 화면에 보여 주는 전투력 (원소 · 상성과 상관없는 값) */
export const powerShown = (s: IdleState): number => Math.floor(baseAtk(s) * party(s).length * (1 + critChance(s) * (critDamage(s) - 1)) + baseHp(s) * party(s).length / 5);
/** 초당 잡는 수 (켜 놓았을 때) */
export const killRate = (s: IdleState): number => { const r = 1 / (B.walkSec + mobHp(s.stage) / teamDps(s)); return r > B.maxRate ? B.maxRate : r; };
const goldMult = (s: IdleState): number => (1 + B.pickGold * s.picks.gold) * (1 + petRate(s, 1));
export const killGold = (s: IdleState): number => { const g = Math.floor(mobGold(s.stage) * goldMult(s)); return g < 1 ? 1 : g; };
export const killExp = (s: IdleState): number => mobExp(s.stage) * (1 + B.pickExp * s.picks.exp);
export const dropChance = (s: IdleState): number => B.dropRate * (1 + B.pickGear * s.picks.gear);

/** 지금 보스와 싸우면: 이기는가 · 몇 초 걸리는가 */
export function bossOutcome(s: IdleState): { win: boolean; why: 'win' | 'time' | 'dead'; sec: number; hp: number; dps: number } {
  const hp = bossHp(s.stage);
  const dps = teamDps(s) * (1 + petRate(s, 5));
  const tKill = hp / dps;
  const guard = (s.knights.includes('water') ? B.waterGuard : 1) * (s.knights.includes('earth') ? B.earthGuard : 1);
  const tDie = teamHp(s) / (bossDps(s.stage) * guard);
  if (tKill <= B.bossSec && tKill <= tDie) return { win: true, why: 'win', sec: tKill < 2 ? 2 : tKill, hp, dps };
  if (tDie < B.bossSec) return { win: false, why: 'dead', sec: tDie < 2 ? 2 : tDie, hp, dps };
  return { win: false, why: 'time', sec: B.bossSec, hp, dps };
}

// ---------- 얻기 ----------
function addExp(s: IdleState, exp: number): void {
  if (s.level >= B.maxLevel) { s.exp = 0; return; }
  s.exp += exp;
  while (s.level < B.maxLevel && s.exp >= EXP[s.level - 1]) {
    s.exp -= EXP[s.level - 1];
    s.level++;
  }
  if (s.level >= B.maxLevel) s.exp = 0;
}
export const sellGold = (it: Item): number => Math.floor(mobGold((it[2] - 1) * 10 + 1) * B.sellKills * B.gradeMult[it[1]]);
/** 가방에 넣는다. 200개를 넘으면 가장 낮은 것부터 골드로 */
function addItem(s: IdleState, it: Item): void {
  s.bag.push(it);
  while (s.bag.length > B.bagMax) {
    let low = 0;
    for (let i = 1; i < s.bag.length; i++) if (itemScore(s.bag[i]) < itemScore(s.bag[low])) low = i;
    s.gold += sellGold(s.bag[low]);
    s.bag.splice(low, 1);
    s.sold++;
  }
}
function rand(s: IdleState): number {
  const [seed, v] = rngStep(s.seed);
  s.seed = seed;
  return v;
}
/** 한 마리의 드롭: 없으면 null */
function rollDrop(s: IdleState): Item | null {
  // 100만 분의 1 단위로 본다
  if (rand(s) % 1_000_000 >= Math.floor(dropChance(s) * 1_000_000)) return null;
  const g = rand(s) % 100;
  const grade = g < B.gradeRoll[0] ? 0 : g < B.gradeRoll[0] + B.gradeRoll[1] ? 1 : 2;
  return [rand(s) % 6, grade, tierOf(s.stage)];
}
function nextStage(s: IdleState, t: number): void {
  if (s.stage < B.maxStage) s.stage++;
  s.kills = 0;
  s.boss = 0;
  if (s.stage > s.best) { s.best = s.stage; s.bestAt = t; }
}
function startFight(s: IdleState, t: number): void {
  const o = bossOutcome(s);
  s.fight = { start: t, end: t + Math.floor(o.sec * 1000), win: o.win, why: o.why, hp: o.hp, dps: o.dps, stage: s.stage };
  s.kills = 0;
  s.acc = 0;
  s.mis.boss++;
}
function endFight(s: IdleState): void {
  const f = s.fight!;
  s.fight = null;
  let pet = -1;
  if (f.win) {
    s.gold += killGold(s) * B.bossReward;
    addExp(s, killExp(s) * B.bossReward);
    s.food++;
    if (isRegionBoss(s.stage)) {
      const r = regionIndex(s.stage);
      if (s.pets[r] === 0) { s.pets[r] = 1; pet = r; }
    }
    s.last = { stage: f.stage, win: true, why: 'win', at: f.end, pet };
    nextStage(s, f.end);
  } else {
    s.boss = 2;
    s.autoPow = teamDps(s);
    s.last = { stage: f.stage, win: false, why: f.why, at: f.end, pet };
  }
}
/** 켜 놓은 사냥의 한 마리 */
function kill(s: IdleState, t: number): void {
  s.total++;
  s.mis.kills++;
  s.gold += killGold(s);
  addExp(s, killExp(s));
  const d = rollDrop(s);
  if (d) addItem(s, d);
  s.kills++;
  if (!isBoss(s.stage)) {
    if (s.kills >= B.killsPerStage) nextStage(s, t);
  } else if (s.boss === 0) {
    if (s.kills >= B.killsPerStage) startFight(s, t);
  } else {
    if (s.kills >= B.killsPerStage) s.kills = 0;
    if (s.auto && teamDps(s) >= s.autoPow * B.autoBossGain) startFight(s, t);
  }
}
/** 켜 놓은 사냥: at 부터 until 까지 */
function hunt(s: IdleState, until: number): void {
  let t = s.at;
  let guard = 0;
  while (t < until && guard++ < 100000) {
    if (s.fight) {
      if (until < s.fight.end) break;
      if (s.fight.end > t) t = s.fight.end;
      endFight(s);
      continue;
    }
    const rate = killRate(s);
    const need = ((1 - s.acc) / rate) * 1000;
    if (t + need <= until) {
      t += need;
      s.acc = 0;
      kill(s, t);
    } else {
      s.acc += (rate * (until - t)) / 1000;
      if (s.acc >= 1) s.acc = 0.999999;
      t = until;
    }
  }
  s.at = until;
}
/** 방치: sec 초 동안의 보상을 pending 에 쌓는다 (스테이지는 그대로, 최대 12시간) */
function idle(s: IdleState, sec: number): void {
  const room = B.idleCapSec - s.pending.sec;
  const use = sec > room ? room : sec;
  if (use <= 0) return;
  const p = s.pending;
  const bonus = 1 + petRate(s, 0);
  const n = Math.floor(killRate(s) * B.idleRate * use + s.acc);
  p.sec += use;
  p.kills += n;
  p.gold += Math.floor(killGold(s) * n * bonus);
  p.exp += killExp(s) * n * bonus;
  for (let i = 0; i < n; i++) {
    const d = rollDrop(s);
    if (d && p.gear.length < 400) p.gear.push(d);
  }
}

/** 시간을 now 까지 흘린다. 돌려주는 값 = 이번에 새로 채운 임무로 받을 해피코인 수 */
export function advance(s: IdleState, now: number): number {
  if (now < s.at) now = s.at; // 시각이 뒤로 가면 아무 일도 없다 (날짜도 그대로)
  if (now > s.at) {
    const gap = now - s.at;
    if (gap <= B.onlineGapMs) hunt(s, now);
    else {
      hunt(s, s.at + B.onlineGapMs);
      idle(s, (gap - B.onlineGapMs) / 1000);
      s.at = now;
    }
  }
  const day = kstDay(now);
  if (day !== s.day) {
    s.day = day;
    s.mis = emptyMis();
    s.paid = [];
  }
  return settle(s);
}
/** 채운 임무에 표시하고, 새로 받을 해피코인 수를 돌려준다 (하루 5개) */
function settle(s: IdleState): number {
  let coins = 0;
  for (const m of MISSIONS) {
    if (s.mis[m] >= B.missionNeed[m] && !s.paid.includes(m) && s.paid.length < B.coinDay) {
      s.paid.push(m);
      coins++;
    }
  }
  return coins;
}

// ---------- 동작 ----------
export const ACTIONS = ['ping', 'train', 'equipBest', 'equip', 'merge', 'mergeAll', 'enhance', 'pick', 'lead', 'look', 'boss', 'auto', 'claim', 'feed', 'rebirth'] as const;
export type ActionId = (typeof ACTIONS)[number];
export const isAction = (a: unknown): a is ActionId => typeof a === 'string' && (ACTIONS as readonly string[]).includes(a);
/** 지금 고를 수 있는 기사 수 (이미 있는 기사 포함) */
export const knightSlots = (s: IdleState): number => { let n = 0; for (const j of B.join) if (s.best > j) n++; return n; };
export const canRebirth = (s: IdleState): boolean => s.stage - 1 >= B.rebirthStage && s.stage - 1 >= s.rebirthAt + B.rebirthGap;
/** 환생한 뒤 다시 시작하는 스테이지 (60~79 → 31, 80~99 → 41) */
export const rebirthStart = (cleared: number): number => { const st = Math.floor(cleared / 20) * 10 + 1; return st < 1 ? 1 : st; };

function doTrain(s: IdleState, kind: unknown, count: unknown): void {
  if (kind !== 'atk' && kind !== 'hp' && kind !== 'crit') throw new RuleError('bad train');
  const max = count === 0 ? 100000 : int(count, 1, 1000, 1);
  let done = 0;
  while (done < max) {
    const n = s.train[kind];
    if (kind === 'crit' && n >= B.critMaxN) break;
    const cost = kind === 'crit' ? critCost(n) : trainCost(n);
    if (s.gold < cost) break;
    s.gold -= cost;
    s.train[kind] = n + 1;
    done++;
  }
  if (!done) throw new RuleError(kind === 'crit' && s.train.crit >= B.critMaxN ? 'train max' : 'no gold');
  s.mis.train += done;
}
function equipBest(s: IdleState): void {
  for (let slot = 0; slot < 6; slot++) {
    let best = -1;
    for (let i = 0; i < s.bag.length; i++) {
      const it = s.bag[i];
      if (it[0] === slot && itemScore(it) > (best < 0 ? (s.equip[slot] ? itemScore(s.equip[slot]!) : 0) : itemScore(s.bag[best]))) best = i;
    }
    if (best < 0) continue;
    const old = s.equip[slot];
    s.equip[slot] = s.bag[best];
    s.bag.splice(best, 1);
    if (old) s.bag.push(old);
  }
}
/** 가방에서 그 칸 · 등급 3개를 한 등급 위 1개로 (단계는 셋 중 가장 높은 것). 못 하면 false */
function mergeOnce(s: IdleState, slot: number, grade: number): boolean {
  if (grade >= 5) return false;
  const idx: number[] = [];
  for (let i = 0; i < s.bag.length; i++) if (s.bag[i][0] === slot && s.bag[i][1] === grade) idx.push(i);
  if (idx.length < 3) return false;
  // 가장 높은 단계 하나 + 가장 낮은 둘 (좋은 것을 덜 쓴다)
  idx.sort((a, b) => s.bag[a][2] - s.bag[b][2] || a - b);
  const use = [idx[0], idx[1], idx[idx.length - 1]];
  const tier = s.bag[use[2]][2];
  use.sort((a, b) => b - a);
  for (const i of use) s.bag.splice(i, 1);
  s.bag.push([slot, grade + 1, tier]);
  return true;
}

/**
 * 동작 하나. 먼저 시간을 now 까지 흘리고 동작을 한다. 거절이면 RuleError (상태는 버린다 — 부르는 쪽이 복사본을 넘긴다).
 * 돌려주는 값: coins = 이번에 받을 해피코인 수 (서버의 SQL 이 하루 5개를 다시 확인하고 준다)
 */
export function runAction(s: IdleState, action: ActionId, args: unknown[], now: number): { state: IdleState; coins: number } {
  let coins = advance(s, now);
  const a0 = args[0];
  const a1 = args[1];
  switch (action) {
    case 'ping':
      break;
    case 'train':
      doTrain(s, a0, a1);
      break;
    case 'equipBest':
      equipBest(s);
      break;
    case 'equip': {
      const i = int(a0, 0, s.bag.length - 1, -1);
      const it = s.bag[i];
      if (!it) throw new RuleError('bad item');
      const old = s.equip[it[0]];
      s.equip[it[0]] = it;
      s.bag.splice(i, 1);
      if (old) s.bag.push(old);
      break;
    }
    case 'merge':
      if (!mergeOnce(s, int(a0, 0, 5, 0), int(a1, 0, 5, 0))) throw new RuleError('cannot merge');
      s.mis.craft++;
      break;
    case 'mergeAll': {
      let n = 0;
      for (let g = 0; g < 5; g++) for (let slot = 0; slot < 6; slot++) while (mergeOnce(s, slot, g)) n++;
      if (!n) throw new RuleError('cannot merge');
      s.mis.craft += n;
      break;
    }
    case 'enhance': {
      const slot = int(a0, 0, 5, 0);
      const lv = s.enh[slot];
      if (lv >= B.enhMax) throw new RuleError('enhance max');
      if (s.gold < B.enhCost[lv]) throw new RuleError('no gold');
      s.gold -= B.enhCost[lv];
      s.enh[slot] = lv + 1;
      s.mis.craft++;
      break;
    }
    case 'pick': {
      if (!ELEMS.includes(a0 as Elem) || s.knights.includes(a0 as Elem)) throw new RuleError('bad knight');
      if (s.knights.length >= knightSlots(s)) throw new RuleError('knight locked');
      s.knights.push(a0 as Elem);
      if (a1 === true || a1 === false) s.female[ELEMS.indexOf(a0 as Elem)] = a1;
      break;
    }
    case 'lead': {
      const i = int(a0, 0, 3, -1);
      if (i < 0 || i >= s.knights.length) throw new RuleError('bad knight');
      s.lead = i;
      break;
    }
    case 'look': {
      const i = int(a0, 0, 4, -1);
      if (i < 0) throw new RuleError('bad knight');
      s.female[i] = a1 === true;
      break;
    }
    case 'boss':
      if (!isBoss(s.stage) || s.boss !== 2 || s.fight) throw new RuleError('no boss');
      startFight(s, now);
      break;
    case 'auto':
      s.auto = a0 === true;
      break;
    case 'claim': {
      const p = s.pending;
      if (p.sec <= 0) throw new RuleError('nothing');
      s.gold += p.gold;
      addExp(s, p.exp);
      for (const it of p.gear) addItem(s, it);
      s.pending = { sec: 0, gold: 0, exp: 0, gear: [], kills: 0 };
      s.mis.claim++;
      break;
    }
    case 'feed': {
      const i = int(a0, 0, 5, -1);
      if (i < 0 || s.pets[i] < 1) throw new RuleError('no pet');
      if (s.pets[i] >= 3) throw new RuleError('pet max');
      const need = B.petFeed[s.pets[i] - 1] - s.fed[i];
      const give = s.food < need ? s.food : need;
      if (give <= 0) throw new RuleError('no food');
      s.food -= give;
      s.fed[i] += give;
      if (s.fed[i] >= B.petFeed[s.pets[i] - 1]) { s.pets[i]++; s.fed[i] = 0; }
      break;
    }
    case 'rebirth': {
      if (a0 !== 'gold' && a0 !== 'exp' && a0 !== 'gear') throw new RuleError('bad pick');
      if (!canRebirth(s)) throw new RuleError('cannot rebirth');
      const cleared = s.stage - 1;
      s.stones++;
      s.picks[a0]++;
      s.rebirthAt = cleared;
      s.gold = 0;
      s.train = { atk: 0, hp: 0, crit: 0 };
      s.stage = rebirthStart(cleared);
      s.kills = 0;
      s.acc = 0;
      s.boss = 0;
      s.fight = null;
      s.autoPow = 0;
      break;
    }
  }
  coins += settle(s);
  return { state: s, coins };
}
