import { CAPPED, RES_IDS, kstDay, type ResId } from './balance.ts';
import { BUILDING, type BuildingType } from './buildings.ts';
import {
  FEST_GOALS, FUN, GUEST, SIEGE_PRIZES, STORIES, STORY_COIN, TREASURE_IDS, TREASURE_PRIZES, amt, festDecor, tripOf, type Fun, type TreasureId, type TripDef,
} from './fun-data.ts';
import { affLevel, isResidentId, type ResidentId } from './residents.ts';
import { RuleError, addExp, giveAff, hallLevel, landRect, residentOf, settle, standing, storageCap, type Building, type VillageState } from './rules.ts';
import { runSiege, rng, siegeSides, type SiegeSetup } from './siege.ts';

/**
 * 마을 일의 규칙 (표와 수치는 fun-data.ts, 손님 · 다툼이 오고 떠나는 것은 rules.ts 의 settle 이 부르는 funTick).
 * seed 는 서버가 뽑은 0 ~ 2^32−1 (기기에서 정하지 않는다). 거절은 RuleError 의 글자.
 */
const fail = (why: string): never => {
  throw new RuleError(why);
};
type NewId = () => string;

/** 이번 일로 받은 것 (화면 알림용) */
export interface Gain {
  res: Partial<Record<ResId, number>>;
  exp: number;
  /** 모든 주민(또는 편든 주민)의 친밀도 */
  aff: number;
  treasure: TreasureId | '';
  /** 보관함에 들어온 장식물 */
  gifts: BuildingType[];
}
const noGain = (): Gain => ({ res: {}, exp: 0, aff: 0, treasure: '', gifts: [] });

function give(s: VillageState, g: Gain, res: ResId, n: number) {
  const room = CAPPED.includes(res) ? Math.max(0, storageCap(s) - s.profile.resources[res]) : n;
  const got = Math.min(n, room);
  if (got <= 0) return;
  s.profile.resources[res] += got;
  g.res[res] = (g.res[res] ?? 0) + got;
}
function payRes(s: VillageState, res: ResId, n: number) {
  // 관리자는 내지 않는다 (다른 동작과 같이)
  if (s.admin) return;
  if (s.profile.resources[res] < n) fail('not enough');
  s.profile.resources[res] -= n;
}
/** 하나뿐인 장식물을 보관함으로 (이미 있으면 false) */
function prize(s: VillageState, g: Gain, type: BuildingType, now: number, newId: NewId): boolean {
  if (s.buildings.some((b) => b.type === type)) return false;
  s.buildings.push({ id: newId(), type, level: 1, x: 0, y: 0, state: 'stored', finishAt: null, startAt: null, collectedAt: now, jobN: 0, banked: 0, accFrom: 0 });
  g.gifts.push(type);
  return true;
}
function affAll(s: VillageState, g: Gain, ids: readonly ResidentId[], n: number, now: number, newId: NewId) {
  for (const id of ids) {
    const r = residentOf(s, id);
    const gift = r && giveAff(s, r, n, now, newId);
    if (gift) g.gifts.push(gift.type);
  }
  g.aff = n;
}
/** 보물 하나: 아직 없는 것이면 모으고, 있으면 엽전. 모은 수에 따라 장식물 */
function findTreasure(s: VillageState, g: Gain, pool: readonly TreasureId[], roll: (n: number) => number, now: number, newId: NewId) {
  const f = s.profile.fun;
  const fresh = pool.filter((id) => !f.treasures.includes(id));
  if (fresh.length === 0) return give(s, g, 'coin', amt(16, s.profile.level));
  const id = fresh[roll(fresh.length)];
  g.treasure = id;
  f.treasures = TREASURE_IDS.filter((x) => x === id || f.treasures.includes(x));
  for (const p of TREASURE_PRIZES) if (f.treasures.length >= p.n) prize(s, g, p.type, now, newId);
}

// ───────────────────────── 손님 ─────────────────────────

/** 목수에게 맡길 짓는 일이 있나 */
export const busyWorks = (s: VillageState) => s.buildings.filter((b) => b.state === 'building' || b.state === 'upgrading');

export interface GuestResult extends Gain {
  say: string;
}
/** 손님 맞기: pick 0 · 1 = 두 선택지, 2 = 그냥 보내기 */
export function guestPick(s: VillageState, pick: number, now: number, seed: number, newId: NewId, want?: string): GuestResult {
  settle(s, now);
  const f = s.profile.fun;
  const at = f.guest ?? fail('no guest');
  // 화면에 보이던 손님이 떠나고 다른 손님이 왔으면 거절 (그 손님에게 값을 치르지 않게)
  if (want !== undefined && want !== at.id) fail('no guest');
  const def = GUEST[at.id];
  const g: GuestResult = { ...noGain(), say: '다음에 또 들를게요!' };
  if (pick === 0 || pick === 1) {
    const c = def.choices[pick];
    const lv = s.profile.level;
    const roll = rng(seed);
    if (c.hurry && busyWorks(s).length === 0) fail('no work now');
    if (c.res && CAPPED.includes(c.res.res) && s.profile.resources[c.res.res] >= storageCap(s)) fail('storage full');
    if (c.pay) payRes(s, c.pay.res, amt(c.pay.n, lv));
    g.say = c.say;
    let coin = c.coin ?? 0;
    if (c.luck && roll(100) >= c.luck) {
      coin = c.miss ?? 0;
      g.say = c.bad ?? c.say;
    }
    if (c.treasure && roll(100) < c.treasure) {
      coin = 0;
      findTreasure(s, g, TREASURE_IDS, roll, now, newId);
    }
    if (coin > 0) give(s, g, 'coin', amt(coin, lv));
    if (c.res) give(s, g, c.res.res, amt(c.res.n, lv));
    if (c.aff) affAll(s, g, s.residents.map((r) => r.id), c.aff, now, newId);
    if (c.hurry) {
      for (const b of busyWorks(s)) b.finishAt = Math.max(now, (b.finishAt ?? now) - c.hurry);
      settle(s, now);
    }
    if (c.exp) {
      g.exp = amt(c.exp, lv);
      addExp(s.profile, g.exp);
    }
    if (!f.met.includes(at.id)) {
      f.met.push(at.id);
      if (f.met.length >= Object.keys(GUEST).length) prize(s, g, 'prize_gourd', now, newId);
    }
  } else if (pick !== 2) fail('bad input');
  f.guest = null;
  f.guestNext = now + FUN.guest_gap;
  return g;
}

// ───────────────────────── 주민 이야기 ─────────────────────────

/** 지금 읽을 수 있는데 아직 안 읽은 이야기 */
export const freshStories = (s: VillageState) =>
  STORIES.filter((x) => !s.profile.fun.stories.includes(x.id) && affLevel(residentOf(s, x.who)?.affinity ?? -1) >= x.aff);
export function storyRead(s: VillageState, id: string, now: number): Gain {
  settle(s, now);
  const x = freshStories(s).find((v) => v.id === id) ?? fail('no story');
  const g = noGain();
  s.profile.fun.stories.push(x.id);
  give(s, g, 'coin', STORY_COIN[x.aff]);
  return g;
}
/** 다툼 말리기: 'a' · 'b' 한쪽 편 · 'cake' 떡을 나눠 먹이며 화해 */
export function quarrelEnd(s: VillageState, how: string, now: number, newId: NewId, want?: readonly unknown[]): Gain {
  settle(s, now);
  const f = s.profile.fun;
  const q = f.quarrel ?? fail('no quarrel');
  if (want && (want[0] !== q.a || want[1] !== q.b)) fail('no quarrel');
  const g = noGain();
  if (how === 'cake') {
    payRes(s, 'cake', FUN.quarrel_cake);
    affAll(s, g, [q.a, q.b], FUN.quarrel_both, now, newId);
  } else if (how === 'a' || how === 'b') affAll(s, g, [q[how]], FUN.quarrel_side, now, newId);
  else fail('bad input');
  f.quarrel = null;
  f.quarrelNext = now + FUN.quarrel_gap;
  return g;
}

// ───────────────────────── 서리 지키기 ─────────────────────────

/** 멍뭉이에게 떡을 주고 밤을 지키게 한다 (지키는 중이면 거절) */
export function guardOn(s: VillageState, now: number): void {
  settle(s, now);
  if (!residentOf(s, 'dog')) fail('no dog');
  if (s.profile.fun.guardUntil > now) fail('on guard');
  payRes(s, 'cake', FUN.guard_cake);
  s.profile.fun.guardUntil = now + FUN.guard_ms;
}

// ───────────────────────── 탐험 ─────────────────────────

/** 보물을 찾을 확률 (%) */
export const tripPct = (s: VillageState, crew: readonly ResidentId[]) =>
  FUN.trip_pct + FUN.trip_pct_per * crew.reduce((n, id) => n + affLevel(residentOf(s, id)?.affinity ?? -1), 0);
export const packOf = (s: VillageState, t: TripDef, n: number) => ({ res: t.pack.res, n: amt(t.pack.n, s.profile.level) * n });

export function tripGo(s: VillageState, to: string, crew: string[], now: number): void {
  settle(s, now);
  const f = s.profile.fun;
  if (f.trip) fail('on trip');
  const t = tripOf(to) ?? fail('no place');
  if (s.profile.level < t.level) fail('locked');
  const ids = [...new Set(crew)].filter(isResidentId);
  if (ids.length !== crew.length || ids.length < 1 || ids.length > FUN.trip_crew) fail('bad crew');
  if (ids.some((id) => !residentOf(s, id))) fail('no resident');
  const p = packOf(s, t, ids.length);
  payRes(s, p.res, p.n);
  f.trip = { to: t.id, crew: ids, from: now, until: now + t.hours * 3600_000 };
}
export interface TripResult extends Gain {
  to: string;
  crew: ResidentId[];
}
/** 지금 맞이하면 창고가 가득해 버려질 전리품 (화면이 먼저 묻는다) */
export function tripLost(s: VillageState): { res: ResId; n: number }[] {
  const trip = s.profile.fun.trip;
  const t = trip && tripOf(trip.to);
  if (!trip || !t) return [];
  return t.loot.filter((l) => CAPPED.includes(l.res))
    .map((l) => ({ res: l.res, n: amt(l.n, s.profile.level) * trip.crew.length - Math.max(0, storageCap(s) - s.profile.resources[l.res]) }))
    .filter((x) => x.n > 0);
}
/** 돌아온 주민 맞이하기 */
export function tripBack(s: VillageState, now: number, seed: number, newId: NewId): TripResult {
  settle(s, now);
  const f = s.profile.fun;
  const trip = f.trip ?? fail('no trip');
  if (now < trip.until) fail('not back');
  const t = tripOf(trip.to) ?? fail('no place');
  const g: TripResult = { ...noGain(), to: trip.to, crew: trip.crew };
  for (const l of t.loot) give(s, g, l.res, amt(l.n, s.profile.level) * trip.crew.length);
  const roll = rng(seed);
  if (roll(100) < tripPct(s, trip.crew)) findTreasure(s, g, t.treasures, roll, now, newId);
  affAll(s, g, trip.crew, 1, now, newId);
  g.exp = 4 + s.profile.level * t.hours;
  addExp(s.profile, g.exp);
  f.trip = null;
  f.trips++;
  return g;
}

// ───────────────────────── 요괴 습격 ─────────────────────────

/** 함께 싸울 수 있는 주민 수 (마을 회관 레벨이 오르면 는다) */
export const siegeCrewMax = (s: VillageState) => Math.min(8, 3 + Math.floor(hallLevel(s) / 2));
/** 지금 싸울 수 있는 주민 (탐험 간 주민은 빠진다) */
export const siegeReady = (s: VillageState): ResidentId[] => s.residents.map((r) => r.id).filter((id) => !s.profile.fun.trip?.crew.includes(id));
/** 다음에 막을 단계 */
export const siegeNext = (s: VillageState) => Math.min(FUN.siege_stages, s.profile.fun.siege + 1);
/** 오늘 전리품을 더 받을 수 있는 승리 수 */
export const siegeLeft = (s: VillageState, now: number) => Math.max(0, FUN.siege_wins - (s.profile.fun.siegeDay === kstDay(now) ? s.profile.fun.siegeWins : 0));
/** 이기면 받는 전리품 (first: 그 단계를 처음 막음) */
export function siegeLoot(stage: number, first: boolean): { coin: number; stone: number; exp: number } {
  const k = first ? 2 : 1;
  return { coin: (20 + stage * 6) * k, stone: (6 + stage * 2) * k, exp: (6 + stage * 3) * k };
}

export interface Post {
  id: ResidentId;
  x: number;
  y: number;
}
export function siegeSetup(s: VillageState, stage: number, posts: readonly Post[], seed: number): SiegeSetup {
  return {
    stage, seed, land: landRect(s.profile.landStage), hallLevel: hallLevel(s), level: s.profile.level,
    buildings: s.buildings.filter(standing).map((b) => ({ type: b.type, level: b.level, x: b.x, y: b.y, w: BUILDING[b.type].w, h: BUILDING[b.type].h })),
    heroes: posts.map((p) => ({ id: p.id, aff: affLevel(residentOf(s, p.id)?.affinity ?? 0), x: p.x, y: p.y })),
  };
}
const hallOf = (s: VillageState): Building => s.buildings.find((b) => b.type === 'hall') ?? fail('no building');
/** 주민을 세울 수 있는 칸인가 (땅 안, 마을 회관 자리만 빼고) */
export function postOk(s: VillageState, x: number, y: number): boolean {
  const { x0, size } = landRect(s.profile.landStage);
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x < x0 || y < x0 || x >= x0 + size || y >= x0 + size) return false;
  const h = hallOf(s);
  return !(x >= h.x && x < h.x + 2 && y >= h.y && y < h.y + 2);
}
/** 알아서 세우기: 친한 주민부터, 요괴가 오는 쪽 회관 앞에 번갈아 */
export function autoPosts(s: VillageState, stage: number): Post[] {
  const ids = siegeReady(s).sort((a, b) => (residentOf(s, b)?.affinity ?? 0) - (residentOf(s, a)?.affinity ?? 0)).slice(0, siegeCrewMax(s));
  const h = hallOf(s);
  const sides = siegeSides(stage);
  const out: Post[] = [];
  const { size } = landRect(s.profile.landStage);
  ids.forEach((id, i) => {
    const side = sides[i % sides.length];
    // 그쪽 회관 앞 두 칸째부터 바깥으로, 가운데에서 옆으로 번지며 빈 칸을 찾는다
    for (let k = 0; k < size * size; k++) {
      const off = k % 6;
      const d = 2 + Math.floor(k / 6);
      const w = off % 2 === 0 ? -(off / 2) : (off + 1) / 2;
      const [x, y] = side === 0 ? [h.x + w, h.y - d] : side === 2 ? [h.x + w, h.y + 1 + d] : side === 1 ? [h.x + 1 + d, h.y + w] : [h.x - d, h.y + w];
      if (!postOk(s, x, y) || out.some((p) => p.x === x && p.y === y)) continue;
      out.push({ id, x, y });
      return;
    }
  });
  return out;
}

export interface SiegeResult extends Gain {
  win: boolean;
  /** 처음 막아 낸 단계인가 · 전리품을 받았나 (하루 siege_wins 번 + 처음 막은 단계) */
  first: boolean;
  paid: boolean;
  stage: number;
  seed: number;
  /** 싸운 때의 마을 레벨 (전리품 경험치로 레벨이 오르면 화면이 다시 돌릴 때 어긋나지 않게) */
  lv: number;
  posts: Post[];
}
/** 요괴를 막는다: posts = [[주민, x, y], …]. 졌을 때 잃는 것은 없다 */
export function siegeFight(s: VillageState, stage: number, posts: readonly Post[], now: number, seed: number, newId: NewId): SiegeResult {
  settle(s, now);
  const f = s.profile.fun;
  if (s.profile.level < FUN.siege_level) fail('locked');
  if (!Number.isSafeInteger(stage) || stage < 1 || stage > siegeNext(s)) fail('bad stage');
  const ready = siegeReady(s);
  const ids = posts.map((p) => p.id);
  if (posts.length < 1 || posts.length > siegeCrewMax(s) || new Set(ids).size !== ids.length || ids.some((id) => !ready.includes(id))) fail('bad crew');
  if (posts.some((p) => !postOk(s, p.x, p.y)) || new Set(posts.map((p) => `${p.x},${p.y}`)).size !== posts.length) fail('bad post');
  const r = runSiege(siegeSetup(s, stage, posts, seed));
  const first = r.win && stage > f.siege;
  const g: SiegeResult = { ...noGain(), win: r.win, first, paid: false, stage, seed, lv: s.profile.level, posts: posts.map((p) => ({ ...p })) };
  if (!r.win) return g;
  const daily = siegeLeft(s, now) > 0;
  if (first || daily) {
    g.paid = true;
    if (daily) {
      f.siegeWins = FUN.siege_wins - siegeLeft(s, now) + 1;
      f.siegeDay = kstDay(now);
    }
    const l = siegeLoot(stage, first);
    give(s, g, 'coin', l.coin);
    give(s, g, 'stone', l.stone);
    g.exp = l.exp;
    addExp(s.profile, l.exp);
  }
  if (first) {
    f.siege = stage;
    for (const p of SIEGE_PRIZES) if (stage >= p.stage) prize(s, g, p.type, now, newId);
  }
  return g;
}

// ───────────────────────── 마을 축제 ─────────────────────────

/** 이번 달 · 지난달에 모두가 낸 떡 (서버가 읽어 준다) */
export interface FestTotals {
  now: number;
  old: number;
}
/** 오늘 더 낼 수 있는 떡 */
export const festRoom = (f: Fun, now: number) => Math.max(0, FUN.fest_day_cap - (f.festDay === kstDay(now) ? f.festToday : 0));
/** 받을 수 있는 단계 수 (모인 떡으로) */
export const festReached = (total: number) => FEST_GOALS.filter((n) => total >= n).length;

/** 떡 내기. → 낸 개수 (모두의 합계에 더하는 것은 서버 village_fest_commit) */
export function festGive(s: VillageState, n: number, now: number): number {
  settle(s, now);
  const f = s.profile.fun;
  if (s.profile.level < FUN.fest_level) fail('locked');
  if (!Number.isSafeInteger(n) || n < 1) fail('bad input');
  if (n > festRoom(f, now)) fail('fest limit');
  payRes(s, 'cake', n);
  f.festToday = FUN.fest_day_cap - festRoom(f, now) + n;
  f.festDay = kstDay(now);
  f.fest.gave += n;
  return n;
}
/** 모인 단계의 보상 받기 (which: 'now' 이번 달 · 'old' 지난달). 한꺼번에 받는다 */
export function festClaim(s: VillageState, which: string, totals: FestTotals, now: number, newId: NewId): Gain {
  settle(s, now);
  const f = s.profile.fun;
  const m = which === 'old' ? f.festOld : which === 'now' ? f.fest : fail('bad input');
  if (m.gave < FUN.fest_min) fail('fest min');
  const reach = festReached(which === 'old' ? totals.old : totals.now);
  if (reach <= m.got) fail('not done');
  const g = noGain();
  for (let i = m.got; i < reach; i++) {
    if (i === 0) give(s, g, 'coin', amt(40, s.profile.level));
    else if (i === 1) give(s, g, 'coin', amt(80, s.profile.level));
    // 같은 장식물을 이미 받았으면 (넉 달마다 돌아온다) 엽전으로
    else if (!prize(s, g, festDecor(m.id), now, newId)) give(s, g, 'coin', amt(120, s.profile.level));
  }
  m.got = reach;
  return g;
}

/** 화면이 받은 답의 Gain 을 믿을 수 있는 모양으로 */
export function cleanGain(raw: unknown): Gain {
  const r = (raw ?? {}) as Record<string, unknown>;
  const res = (r.res ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v)) || 0);
  return {
    res: Object.fromEntries(RES_IDS.filter((k) => n(res[k]) > 0).map((k) => [k, n(res[k])])),
    exp: n(r.exp), aff: n(r.aff),
    treasure: TREASURE_IDS.includes(r.treasure as TreasureId) ? (r.treasure as TreasureId) : '',
    gifts: (Array.isArray(r.gifts) ? r.gifts : []).filter((t): t is BuildingType => typeof t === 'string' && t in BUILDING),
  };
}
