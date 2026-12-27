/**
 * 오픈빌리지 규칙 (games/openvillage/PRD.md). 서버 Edge Function openvillage-action 과 화면(테스트 모드)이 같은 코드를 쓴다.
 * 순수 TypeScript: 시각(t, ms)은 부르는 쪽이 넘긴다 (서버 = 서버 시각). Math.random 을 쓰지 않는다.
 *
 * 상태는 둘이다.
 *   World  — 모두가 같이 쓰는 땅 하나 (ov_world 한 줄). 건물 · 장식 · 바닥, 땅 크기, 마지막 접속, 우편함(남에게 생긴 일)
 *   Profile — 내 것 (ov_profiles). 돈 · 목재 · 돌, 발전도, 오늘 한 횟수, 소식, 몬스터 주민, 튜토리얼
 * 동작 하나는 내 Profile 과 World 만 바꾼다. 남에게 생긴 일(철거 환불 · 서리당함 · 알바생 · 잃은 발전도)은 World.mail[그 사람] 에 넣어 두고,
 * 그 사람이 다음에 들어올 때 settle 이 받는다.
 */
import {
  ALBA_WAGE, BUILDING_BY_ID, CONST, DAY, DECO_BY_ID, FESTIVAL, GOLD_MONEY, HOUR, INCOME_PCT, LANDMARK_COIN, LANDMARK_DEV, LANDMARK_UPKEEP, MAX_LEVEL, MIN, MONSTER_BY_ID, MONSTER_FEE, MONSTER_PLAYS,
  SALE_BY_DAY, STAGE_DEV, TINTS, UP_COST_MUL, UP_DEV_PCT, UP_TIME_PCT, homesAt, isBuildingId, isDecoId, isWinter, kstDay, kstHour, kstWeek, kstWeekday, weatherOf, dayHash, MERCHANT_PRICE, VILLAGE_OWNER,
  TROPHY_NEED, type BuildingDef, type DecoDef, type MiniGame, type Res, type SaleCat, type Stage, type TrophyStats,
} from './data.ts';

export class RuleError extends Error {}
function no(why: string): never {
  throw new RuleError(why);
}

/** 공사 중인 일: 짓기 · 강화(수입은 계속) · 재건축(수입 멈춤) */
export interface Job {
  k: 'build' | 'up' | 're';
  /** 끝나는 시각 */
  end: number;
  /** 재건축: 새 종류 */
  to?: string;
}
export interface Spent {
  m: number;
  w: number;
  s: number;
}
/** 땅 위의 것 하나 (건물 · 장식 · 바닥) */
export interface Placed {
  id: string;
  /** 주인 */
  o: string;
  /** 종류 (BUILDINGS · DECOS 의 id) */
  t: string;
  x: number;
  y: number;
  lv: number;
  /** 쌓기 시작한 시각 (수확할 때 지금으로) */
  acc: number;
  /** 알바 보너스처럼 따로 쌓인 것 */
  bank: number;
  /** 지난 수확 뒤 서리당한 양 (수확할 때 빼고 0 으로) — 0 보다 크면 다음 수확까지 다시 못 턴다 */
  taken: number;
  /** 이 건물로 얻은 발전도 (공공 · 랜드마크 · 장식) */
  dev: number;
  /** 쓴 비용 (짓기 + 강화 + 재건축. 철거 환불 30%) */
  spent: Spent;
  /** 꾸미기 색 (TINTS 번호) */
  tint: number;
  job?: Job;
  /** 희귀 몬스터 주민이 사는 집 (가게 보너스 · 서리 방어를 World 만 보고 알 수 있게) */
  rare?: 1;
  /** 지금 서리하는 중 (30초 — 끝나면 finishHeists 가 도둑에게 준다, 그 전에 주인이 잡으면 없던 일) */
  heist?: Heist;
  /** 이웃이 남긴 흔적 (하트 · 낙서, 건물마다 3개까지 · 같은 사람은 하나) */
  marks?: Mark[];
  /** 축제탑: 기부자 → 돈으로 친 기부 (많이 낸 순으로 30명까지) */
  donors?: Record<string, number>;
}
export interface Mark {
  by: string;
  k: 'heart' | 'doodle';
  t: number;
}
/** 하루 마을 이벤트: 그날 첫 settle 이 날짜 씨앗으로 종류와 빈 칸 하나를 정한다. 한국 시간 낮 12시 ~ 자정에만 열린다 */
export interface VillageEvent {
  day: number;
  /** gold = 황금 작물 (먼저 누른 한 사람), merchant = 떠돌이 상인 (누구나 하루 한 번) */
  k: 'gold' | 'merchant';
  x: number;
  y: number;
  /** 황금 작물을 가져간 사람 */
  by?: string;
}
/** 함께 짓는 축제탑 (한 번에 하나): 3×3 자리를 잡아 두고 need 만큼 모이면 선다 */
export interface Coop {
  id: string;
  x: number;
  y: number;
  need: Spent;
  got: Spent;
  /** 기부자 → 돈으로 친 기부 (목재 · 돌 1개 = 10) */
  donors: Record<string, number>;
  start: number;
}
export interface Heist {
  /** 도둑 */
  by: string;
  /** 시작한 시각 */
  at: number;
  n: number;
  res: Res;
}
/** 이번 주 기록 (KST 월요일에 비운다): 서리 성공 수 · 현장에서 잡은 수 · 털린 수 */
export interface Week {
  key: number;
  seori: Record<string, number>;
  caught: Record<string, number>;
  robbed: Record<string, number>;
}
/** 수배: 지난 주 서리왕 (key = 수배가 걸린 주, n = 지난 주 서리 수) */
export interface Wanted {
  uid: string;
  key: number;
  n: number;
}
export interface Mail {
  t: number;
  /** 화면에 보일 글 */
  text: string;
  money?: number;
  wood?: number;
  stone?: number;
  /** 발전도 변화 (철거로 잃은 것 = 음수) */
  dev?: number;
  /** 이 일을 만든 사람 (서리 · 철거 — 되갚으러 가기) */
  by?: string;
  /** 서리당함: 받는 사람이 by 에게 24시간 동안 복수 서리를 한 번 할 수 있다 */
  revenge?: true;
}
export interface World {
  /** 땅 반지름: x · y 가 -r ~ r-1 */
  r: number;
  items: Record<string, Placed>;
  /** 사람별 마지막 동작 시각 (낡음 · 폐가) */
  seen: Record<string, number>;
  /** 사람별 처음 들어온 시각 (신규 보호) */
  joined: Record<string, number>;
  /** 사람별 받을 것 · 소식 */
  mail: Record<string, Mail[]>;
  /** 사람별 기기 표시 (부계정 막기 — 같은 기기 · 같은 IP 끼리는 서리 · 알바 · 칭찬을 못 한다). 서버가 넣는다 */
  net: Record<string, string[]>;
  /** 이번 주 기록 (서리왕 · 잡기왕 랭킹, 건물 창의 '이번 주 n번 털림') */
  week: Week;
  /** 수배된 사람 (지난 주 서리왕) — 주가 바뀔 때 정한다 */
  wanted?: Wanted;
  /** 함께 짓는 중인 축제탑 · 마지막 축제탑이 선 시각 (다음 탑은 7일 뒤부터) */
  coop?: Coop;
  coopAt?: number;
  /** 오늘의 마을 이벤트 */
  event?: VillageEvent;
}
export interface News {
  t: number;
  text: string;
  by?: string;
  /** 서리당한 소식 ([복수하기] 단추) */
  rv?: 1;
}
export interface Monster {
  id: string;
  /** 사는 집 (없으면 아직 집이 없음) */
  home: string | null;
}
export interface Profile {
  money: number;
  wood: number;
  stone: number;
  /** 발전도 = 땅 위 내 것들의 dev 합 + keep (남이 철거해서 반만 잃고 남은 것) */
  dev: number;
  keep: number;
  /** 열린 가장 높은 단계 (한 번 열리면 닫히지 않는다) */
  stage: Stage;
  joinedAt: number;
  /** 오늘 (KST 날짜 번호) · 오늘 한 횟수 */
  day: number;
  albaN: number;
  albaDone: string[];
  seoriN: number;
  seoriDone: string[];
  demolishN: number;
  /** 첫 접속 돈을 받은 날 */
  attendDay: number;
  /** 랜드마크 유지비를 낸 날 */
  upkeepDay: number;
  /** 튜토리얼 단계 (0 ~ 5, TUT_DONE = 끝, -1 = 건너뜀) */
  tut: number;
  /** 해피코인을 쓸 때의 기록 번호 (같은 기록을 두 번 쓰지 않게) */
  seq: number;
  news: News[];
  monsters: Monster[];
  /** 복수 서리를 할 수 있는 상대 → 끝나는 시각 */
  revenge: Record<string, number>;
  /** 오늘 남긴 흔적 수 */
  markN: number;
  /** 떠돌이 상인과 거래한 날 */
  tradeDay: number;
}
export interface GameState {
  me: string;
  profile: Profile;
  world: World;
}

export const TUT_STEPS = [
  '빈 칸을 눌러 논밭을 지어 보세요',
  '다 지은 논밭을 눌러 수확해 보세요',
  '장터 같은 가게를 하나 지어 보세요',
  '다른 사람 가게를 눌러 알바를 한 판 해 보세요',
  '규칙을 한 번 읽어 보세요 (❓ 버튼)',
] as const;
export const TUT_DONE = TUT_STEPS.length;

// ---------------- 만들기 ----------------

export function newWorld(): World {
  return { r: CONST.start_radius, items: {}, seen: {}, joined: {}, mail: {}, net: {}, week: newWeek(0) };
}
export const newWeek = (key: number): Week => ({ key, seori: {}, caught: {}, robbed: {} });
export function newProfile(t: number): Profile {
  return {
    money: CONST.start_money, wood: CONST.start_wood, stone: CONST.start_stone, dev: 0, keep: 0, stage: 0, joinedAt: t, day: kstDay(t),
    albaN: 0, albaDone: [], seoriN: 0, seoriDone: [], demolishN: 0, attendDay: -1, upkeepDay: kstDay(t), tut: 0, seq: 0, news: [], monsters: [], revenge: {}, markN: 0, tradeDay: -1,
  };
}

// ---------------- 읽기 도우미 ----------------

export const defOf = (p: Placed): BuildingDef | null => BUILDING_BY_ID[p.t] ?? null;
export const decoOf = (p: Placed): DecoDef | null => DECO_BY_ID[p.t] ?? null;
/** 차지하는 칸 수 (한 변) */
export const sizeOf = (p: Placed) => defOf(p)?.size ?? 1;
/** 재건축 중이면 새 종류의 크기 */
const footSize = (p: Placed) => Math.max(sizeOf(p), p.job?.k === 're' && p.job.to ? BUILDING_BY_ID[p.job.to]?.size ?? 1 : 1);
export const isBuilding = (p: Placed) => !!defOf(p);
/** 다 지어진 건물인가 (짓는 중 · 재건축 중이 아니다) */
export const isReady = (p: Placed) => !!defOf(p) && !(p.job && p.job.k !== 'up');

/** 낡음(2일) · 폐가(3일): 주인의 마지막 접속 기준 */
export function ageOf(w: World, owner: string, t: number): 'ok' | 'old' | 'ruin' {
  // 마을 것(축제탑)은 낡지 않는다
  if (owner === VILLAGE_OWNER) return 'ok';
  const seen = w.seen[owner] ?? 0;
  if (t - seen >= CONST.ruin_ms) return 'ruin';
  if (t - seen >= CONST.old_ms) return 'old';
  return 'ok';
}

/** (x, y) 칸을 덮는 것 */
export function itemAt(w: World, x: number, y: number): Placed | null {
  for (const p of Object.values(w.items)) {
    const s = footSize(p);
    if (x >= p.x && x < p.x + s && y >= p.y && y < p.y + s) return p;
  }
  return null;
}
export const inLand = (w: World, x: number, y: number, size = 1) => x >= -w.r && y >= -w.r && x + size <= w.r && y + size <= w.r;
/** 두 네모 사이의 칸 거리 (체비쇼프, 붙어 있으면 1, 겹치면 0) */
export function gap(a: { x: number; y: number; s: number }, b: { x: number; y: number; s: number }): number {
  const dx = Math.max(0, a.x - (b.x + b.s - 1), b.x - (a.x + a.s - 1));
  const dy = Math.max(0, a.y - (b.y + b.s - 1), b.y - (a.y + a.s - 1));
  return Math.max(dx, dy);
}
const box = (p: Placed) => ({ x: p.x, y: p.y, s: sizeOf(p) });

/** 칸이 비었나 (ignore: 이 건물이 차지한 칸은 빈 것으로 — 재건축) */
function free(w: World, x: number, y: number, size: number, ignore?: string): boolean {
  if (!inLand(w, x, y, size)) return false;
  // 축제탑을 함께 짓는 자리에는 아무도 못 짓는다
  if (inCoop(w, x, y, size)) return false;
  for (const p of Object.values(w.items)) {
    if (p.id !== ignore && overlaps(p, x, y, size)) return false;
  }
  return true;
}
/** 이 네모가 축제탑 자리(3×3)와 겹치나 */
export function inCoop(w: World, x: number, y: number, size = 1): boolean {
  const c = w.coop;
  return !!c && x < c.x + FESTIVAL.size && c.x < x + size && y < c.y + FESTIVAL.size && c.y < y + size;
}
/** 화면: 이 자리에 이 크기를 놓을 수 있나 */
export const fits = (w: World, x: number, y: number, size: number) => free(w, x, y, size);
function overlaps(p: Placed, x: number, y: number, size: number): boolean {
  const s = footSize(p);
  return x < p.x + s && p.x < x + size && y < p.y + s && p.y < y + size;
}

/** 쓴 칸 수 · 전체 칸 수 */
export function usedCells(w: World): number {
  let n = 0;
  for (const p of Object.values(w.items)) n += footSize(p) ** 2;
  return n;
}

/** 내가 가진 건물 (장식 · 바닥 빼고) */
export const myBuildings = (w: World, me: string) => Object.values(w.items).filter((p) => p.o === me && isBuilding(p));
export const myDecos = (w: World, me: string) => Object.values(w.items).filter((p) => p.o === me && !isBuilding(p));
/** 진행 중인 공사 수 */
export const jobsOf = (w: World, me: string, t: number) => myBuildings(w, me).filter((p) => p.job && p.job.end > t).length;
export const landmarksOf = (w: World, me: string) => myBuildings(w, me).filter((p) => defOf(p)!.kind === 'landmark').length;
/** 발전도로 가질 수 있는 랜드마크 수 */
export const landmarkCap = (dev: number) => LANDMARK_DEV.filter((d) => dev >= d).length;
/** 발전도가 연 단계 */
export const stageOfDev = (dev: number): Stage => (dev >= STAGE_DEV[2] ? 2 : dev >= STAGE_DEV[1] ? 1 : 0);

/** 오늘의 할인 묶음 · 이 건물이 그 묶음인가 */
export const saleOf = (t: number): SaleCat => SALE_BY_DAY[kstWeekday(t)];
export function onSale(t: number, d: BuildingDef | DecoDef): boolean {
  const s = saleOf(t);
  if ('kind' in d) {
    if (s === 'future') return d.stage === 2;
    if (s === 'public') return d.kind === 'public';
    if (s === 'home') return d.kind === 'home';
    if (s === 'shop') return d.kind === 'shop';
    if (s === 'prod') return d.kind === 'prod' || d.kind === 'field';
    return false;
  }
  return s === 'deco' || (s === 'future' && d.stage === 2);
}

/** 짓는 값 (보유 건물 수 · 요일 할인) */
export function buildCost(s: GameState, d: BuildingDef, t: number): Spent {
  const owned = myBuildings(s.world, s.me).length;
  const grow = 100 + Math.max(0, owned - CONST.cost_grow_from) * CONST.cost_grow_pct;
  const sale = onSale(t, d) ? 100 - CONST.discount_pct : 100;
  const f = (v: number) => Math.ceil((v * grow * sale) / 10000);
  return { m: f(d.money), w: f(d.wood), s: f(d.stone) };
}
export function decoCost(d: DecoDef, t: number): number {
  return onSale(t, d) ? Math.ceil((d.money * (100 - CONST.discount_pct)) / 100) : d.money;
}
/** 강화 값 (다음 단계) */
export function upCost(d: BuildingDef, toLevel: number): Spent {
  const k = UP_COST_MUL[toLevel] ?? 0;
  return { m: d.money * k, w: d.wood * k, s: d.stone * k };
}
/** 공사 시간 (ms): 겨울 + 10% */
export function buildMs(d: BuildingDef, t: number, pct = 100): number {
  const winter = isWinter(t) ? 100 + CONST.winter_pct : 100;
  return Math.round((d.min * MIN * pct * winter) / 10000);
}

/** 이 가게 · 생산 건물의 시간당 수입 (보너스까지) */
export function rateOf(w: World, p: Placed, t: number): number {
  const d = defOf(p);
  if (!d || d.income <= 0) return 0;
  // 하트: 하나에 +2% (최대 3개, 7일)
  let v = (d.income * INCOME_PCT[p.lv] * (100 + heartsOf(p, t) * CONST.heart_pct)) / 10000;
  if (d.kind !== 'shop') {
    // 생산 · 밭 · 주거: 단계 배수와 날씨만
    if (weatherOf(t) === 'rain' && (d.kind === 'field' || p.t === 'vfarm')) v = (v * (100 + CONST.rain_pct)) / 100;
    return v;
  }
  if (weatherOf(t) === 'rain' && p.t === 'vfarm') v = (v * (100 + CONST.rain_pct)) / 100;
  const me = box(p);
  let homes = 0;
  let rare = 0;
  let road = false;
  let park = false;
  for (const q of Object.values(w.items)) {
    if (q.id === p.id) continue;
    const qd = defOf(q);
    const g = gap(me, box(q));
    if (qd?.kind === 'home' && isReady(q) && g <= CONST.res_range) {
      homes += homesAt(qd, q.lv);
      rare += rareIn(w, q.id);
    }
    if (qd?.kind === 'public' && isReady(q) && g <= CONST.park_range) park = true;
    if (!qd && decoOf(q)?.road && g === 1 && touches(me, box(q))) road = true;
  }
  let bonus = 0;
  if (homes > 0) bonus += Math.min(CONST.res_max_pct, (homes - rare) * CONST.res_pct + rare * CONST.rare_res_pct);
  if (road) bonus += CONST.road_pct;
  if (park) bonus += CONST.park_pct;
  v = (v * (100 + bonus)) / 100;
  if (homes === 0) v = (v * CONST.no_home_pct) / 100;
  return v;
}
/** 아직 살아 있는 하트 수 (7일) */
export const heartsOf = (p: Placed, t: number) => (p.marks ?? []).filter((m) => m.k === 'heart' && t - m.t < CONST.heart_ms).length;
/** 수배된 사람인가 (지난 주 서리왕 — 이번 주 동안) */
export const isWanted = (w: World, uid: string, t: number) => !!w.wanted && w.wanted.uid === uid && w.wanted.key === kstWeek(t);
/** 이 건물을 지금 서리하면 가져가는 % (방어 시설 + 수배 2배, 최대 100) */
export const seoriPctFor = (w: World, p: Placed, t: number) => Math.min(100, seoriPctOf(w, p) * (isWanted(w, p.o, t) ? CONST.wanted_mul : 1));
/** 변이 맞닿았나 (대각선만 닿은 것은 아님) */
function touches(a: { x: number; y: number; s: number }, b: { x: number; y: number; s: number }): boolean {
  const sideX = a.x + a.s === b.x || b.x + b.s === a.x;
  const sideY = a.y + a.s === b.y || b.y + b.s === a.y;
  const overX = a.x < b.x + b.s && b.x < a.x + a.s;
  const overY = a.y < b.y + b.s && b.y < a.y + a.s;
  return (sideX && overY) || (sideY && overX);
}
/** 이 집에 사는 희귀 몬스터 수 — 몬스터 주민은 주인의 Profile 에 있어서 World 만으로는 모른다: 집에 표시를 남긴다 */
export function rareIn(w: World, homeId: string): number {
  return w.items[homeId]?.rare ? 1 : 0;
}

/** 쌓인 양 (서리당한 것 빼고, 알바 보너스 더하고). 폐가가 된 뒤로는 쌓이지 않는다 */
export function pendingOf(w: World, p: Placed, t: number): number {
  const d = defOf(p);
  if (!d || d.income <= 0 || !isReady(p)) return Math.floor(p.bank);
  const capH = d.kind === 'field' ? CONST.field_cap_h : CONST.income_cap_h;
  const stop = Math.min(t, (w.seen[p.o] ?? 0) + CONST.ruin_ms);
  const hours = Math.min(capH, Math.max(0, stop - p.acc) / HOUR);
  return Math.max(0, Math.floor(rateOf(w, p, t) * hours) - p.taken) + Math.floor(p.bank);
}

/** 서리 방어: 이 건물에서 가져갈 수 있는 % (가장 강한 것 하나) */
export function seoriPctOf(w: World, p: Placed, rareGuard = true): number {
  let pct: number = CONST.seori_pct;
  const me = box(p);
  for (const q of Object.values(w.items)) {
    const qd = defOf(q);
    if (!qd || !isReady(q)) continue;
    if (qd.guard && gap(me, box(q)) <= qd.guard.range) pct = Math.min(pct, qd.guard.pct);
    if (rareGuard && qd.kind === 'home' && rareIn(w, q.id) && gap(me, box(q)) <= 2) pct = Math.min(pct, 30);
  }
  return pct;
}

// ---------------- 마무리 (모든 동작 앞) ----------------

function pushNews(p: Profile, n: News) {
  p.news.unshift(n);
  if (p.news.length > CONST.news_max) p.news.length = CONST.news_max;
}
export function sendMail(w: World, to: string, m: Mail) {
  const box = (w.mail[to] ??= []);
  box.push(m);
  if (box.length > CONST.mail_max) {
    // 넘치면 가장 오래된 소식부터 합친다 (돈 · 발전도는 버리지 않는다)
    const old = box.shift()!;
    const next = box[0];
    next.money = (next.money ?? 0) + (old.money ?? 0);
    next.wood = (next.wood ?? 0) + (old.wood ?? 0);
    next.stone = (next.stone ?? 0) + (old.stone ?? 0);
    next.dev = (next.dev ?? 0) + (old.dev ?? 0);
  }
}

/**
 * 끝난 공사를 마무리한다 (누구 것이든). 공공 · 랜드마크의 발전도는 건물의 dev 에 쌓인다. 마무리한 것들의 id 를 돌려준다.
 * 결과는 그 건물 · 시각 · 주인의 마지막 접속(seen)만으로 정해진다 (난수 · 돈 · 우편 없음): 그래서 저장하지 않아도
 * 다음에 읽는 쪽이 똑같이 다시 계산한다 (action.ts 가 이것만 바뀐 땅은 저장하지 않는다)
 */
export function finishJobs(w: World, t: number): string[] {
  const done: string[] = [];
  for (const [id, p] of Object.entries(w.items)) {
    const j = p.job;
    if (!j || j.end > t) continue;
    done.push(id);
    if (j.k === 're' && j.to) p.t = j.to;
    const d = defOf(p);
    delete p.job;
    if (!d) continue;
    if (j.k === 'up') {
      const from = p.lv;
      p.lv = Math.min(MAX_LEVEL, p.lv + 1);
      // 강화 전에 쌓인 것은 옛 단계 값 그대로: 새 단계 수입으로 같은 양이 되도록 쌓기 시작 시각을 당긴다
      // (그냥 두면 강화가 끝나는 순간 그동안 쌓인 것 전부에 새 배수가 붙는다. bank 로 옮기면 서리에서 빠지므로 acc 를 옮긴다)
      if (d.income > 0 && p.lv > from) {
        const capMs = (d.kind === 'field' ? CONST.field_cap_h : CONST.income_cap_h) * HOUR;
        const stop = Math.min(j.end, (w.seen[p.o] ?? 0) + CONST.ruin_ms);
        const was = Math.min(capMs, Math.max(0, stop - p.acc));
        if (was > 0) p.acc = stop - Math.floor((was * INCOME_PCT[from]) / INCOME_PCT[p.lv]);
      }
      if (d.dev) p.dev += Math.floor((d.dev * (UP_DEV_PCT[p.lv] - UP_DEV_PCT[p.lv - 1])) / 100);
    } else {
      // 짓기 · 재건축: 다 지은 때부터 쌓인다. 재건축은 원래 건물의 발전도를 그대로 넘겨받고 새 건물의 것을 더한다
      p.acc = j.end;
      p.taken = 0;
      p.dev += d.dev;
    }
  }
  return done;
}

/** 땅이 70% 넘게 차면 바깥으로 한 줄 */
export function maybeExpand(w: World) {
  while (w.r < CONST.max_radius && usedCells(w) * 100 >= (2 * w.r) ** 2 * CONST.expand_pct) w.r += 1;
}

/** 오늘이 바뀌었으면 하루 횟수를 비운다 */
function newDay(p: Profile, t: number) {
  const d = kstDay(t);
  if (p.day === d) return;
  p.day = d;
  p.albaN = 0;
  p.albaDone = [];
  p.seoriN = 0;
  p.seoriDone = [];
  p.demolishN = 0;
  p.markN = 0;
}

/** 발전도 다시 세기 · 단계 열기 */
export function recount(s: GameState) {
  let dev = s.profile.keep;
  for (const p of Object.values(s.world.items)) if (p.o === s.me) dev += p.dev;
  s.profile.dev = Math.max(0, dev);
  s.profile.stage = Math.max(s.profile.stage, stageOfDev(s.profile.dev)) as Stage;
}

const UNIT: Record<Res, string> = { money: '돈', wood: '목재', stone: '돌' };

/**
 * 받침에 맞는 조사를 붙인다: josa('장터', '이', '가') → '장터가', josa('우물', '으로', '로') → '우물로' (ㄹ 받침은 '로').
 * 한글 · 숫자로 끝나지 않는 말(영문 닉네임 …)은 알 수 없으니 '이(가)' 처럼 둘 다 적는다.
 */
export function josa(word: string, withFinal: string, without: string): string {
  const c = word.charCodeAt(word.length - 1);
  let final: number;
  if (c >= 0xac00 && c <= 0xd7a3) final = (c - 0xac00) % 28;
  // 숫자: 영(ㅇ) 일(ㄹ) 이 삼(ㅁ) 사 오 육(ㄱ) 칠(ㄹ) 팔(ㄹ) 구
  else if (c >= 48 && c <= 57) final = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0][c - 48];
  else return withFinal === '으로' ? `${word}(으)로` : `${word}${withFinal}(${without})`;
  if (withFinal === '으로') return word + (final === 0 || final === 8 ? '로' : '으로');
  return word + (final ? withFinal : without);
}
const bump = (m: Record<string, number>, k: string) => {
  m[k] = (m[k] ?? 0) + 1;
};

/**
 * 주가 바뀌었으면 (KST 월요일): 지난 주 서리왕을 수배하고 이번 주 기록을 비운다.
 * 지난 주에 아무도 서리하지 않았거나 한 주 넘게 아무도 들어오지 않았으면 수배는 없다
 */
export function rollWeek(w: World, t: number) {
  const k = kstWeek(t);
  if (w.week.key >= k) return;
  let top = '';
  let best = 0;
  if (w.week.key === k - 1) {
    for (const [uid, n] of Object.entries(w.week.seori)) {
      if (n > best || (n === best && n > 0 && uid < top)) {
        top = uid;
        best = n;
      }
    }
  }
  if (top) w.wanted = { uid: top, key: k, n: best };
  else delete w.wanted;
  w.week = newWeek(k);
}

/**
 * 30초가 지난 서리를 마무리한다 (누구의 settle 에서나): 도둑은 우편으로 받고, 주인은 소식 + 복수 서리, 이번 주 기록.
 * 우편 · 기록이 바뀌므로 이것이 돈 땅은 저장된다 (action.ts mustSaveWorld). 마무리한 수를 돌려준다
 */
export function finishHeists(w: World, t: number): number {
  let n = 0;
  for (const b of Object.values(w.items)) {
    const h = b.heist;
    if (!h || h.at + CONST.heist_ms > t) continue;
    const name = defOf(b)?.name ?? '건물';
    const got = `${UNIT[h.res]} ${h.n.toLocaleString()}`;
    sendMail(w, h.by, { t, by: b.o, text: `서리 성공! ${name}에서 ${got} 챙겼어요`, [h.res]: h.n });
    sendMail(w, b.o, { t, by: h.by, text: `내 ${josa(name, '이', '가')} 서리당했어요 (${got}) · 하루 동안 복수할 수 있어요`, revenge: true });
    bump(w.week.seori, h.by);
    bump(w.week.robbed, b.o);
    delete b.heist;
    n += 1;
  }
  return n;
}

/** 모든 동작 앞: 주 바뀜 · 공사 마무리 · 끝난 서리 · 내 접속 시각 · 우편함 받기 · 하루 바뀜 · 첫 접속 돈 · 랜드마크 유지비 · 땅 넓히기 */
export function settle(s: GameState, t: number) {
  const { world: w, profile: p, me } = s;
  rollWeek(w, t);
  finishJobs(w, t);
  finishHeists(w, t);
  for (const k of Object.keys(p.revenge)) if (p.revenge[k] <= t) delete p.revenge[k];
  w.seen[me] = t;
  w.joined[me] ??= p.joinedAt;
  const mail = w.mail[me];
  if (mail?.length) {
    for (const m of mail) {
      // 벌금(음수)은 0 아래로 내려가지 않게 자른다
      p.money = Math.max(0, p.money + (m.money ?? 0));
      p.wood = Math.max(0, p.wood + (m.wood ?? 0));
      p.stone = Math.max(0, p.stone + (m.stone ?? 0));
      if (m.dev) p.keep += m.dev;
      if (m.revenge && m.by) p.revenge[m.by] = t + CONST.revenge_ms;
      pushNews(p, { t: m.t, text: m.text, ...(m.by ? { by: m.by } : {}), ...(m.revenge && m.by ? { rv: 1 as const } : {}) });
    }
    delete w.mail[me];
  }
  newDay(p, t);
  const today = kstDay(t);
  if (p.attendDay !== today) {
    p.attendDay = today;
    p.money += CONST.attend_money;
  }
  if (p.upkeepDay !== today) {
    // 지난날 수만큼 (들어오지 않은 날도). 모자라면 0 까지만
    const days = Math.max(0, today - p.upkeepDay);
    const fee = LANDMARK_UPKEEP[Math.min(3, landmarksOf(w, me))] * Math.min(days, 7);
    if (fee > 0) {
      p.money = Math.max(0, p.money - fee);
      pushNews(p, { t, text: `랜드마크 유지비로 돈 ${fee.toLocaleString()} 냈어요` });
    }
    p.upkeepDay = today;
  }
  // 7일 지난 하트는 사라진다
  for (const b of Object.values(w.items)) {
    if (!b.marks) continue;
    const live = b.marks.filter((m) => m.k !== 'heart' || t - m.t < CONST.heart_ms);
    if (live.length === b.marks.length) continue;
    if (live.length) b.marks = live;
    else delete b.marks;
  }
  startCoop(w, t);
  rollEvent(w, t);
  // 철거 · 재건축으로 사라진 집에 살던 몬스터는 집 없음으로
  for (const m of p.monsters) if (m.home && !isReadyHome(w, m.home, me)) m.home = null;
  markRare(s);
  maybeExpand(w);
  recount(s);
}
/** 찬 칸들 ('x,y') — 건물 · 장식 · 바닥 · 축제탑 자리 */
function usedSet(w: World): Set<string> {
  const used = new Set<string>();
  const add = (x: number, y: number, s: number) => {
    for (let dx = 0; dx < s; dx++) for (let dy = 0; dy < s; dy++) used.add(`${x + dx},${y + dy}`);
  };
  for (const p of Object.values(w.items)) add(p.x, p.y, footSize(p));
  if (w.coop) add(w.coop.x, w.coop.y, FESTIVAL.size);
  return used;
}

/**
 * 하루 마을 이벤트: 날이 바뀐 뒤 첫 settle 이 정한다. 종류와 찾기 시작하는 칸은 날짜 씨앗(dayHash)에서 나오고,
 * 그 칸부터 줄 순서로 처음 만나는 빈 칸에 놓는다 (같은 날 같은 땅이면 누가 정해도 같은 자리). 빈 칸이 없으면 그날은 없다
 */
export function rollEvent(w: World, t: number) {
  const day = kstDay(t);
  if (w.event?.day === day) return;
  const h = dayHash(day);
  const side = 2 * w.r;
  const total = side * side;
  const used = usedSet(w);
  for (let n = 0, i = h % total; n < total; n++, i = (i + 1) % total) {
    const x = -w.r + (i % side), y = -w.r + Math.floor(i / side);
    if (used.has(`${x},${y}`)) continue;
    w.event = { day, k: (h >>> 8) % 2 === 0 ? 'gold' : 'merchant', x, y };
    return;
  }
  delete w.event;
}
/** 지금 열려 있는 오늘의 이벤트 (한국 시간 낮 12시 ~ 자정) */
export function eventNow(w: World, t: number): VillageEvent | null {
  const e = w.event;
  return e && e.day === kstDay(t) && kstHour(t) >= CONST.event_from_hour ? e : null;
}

/**
 * 함께 짓는 축제탑 시작: 땅이 50% 넘게 찼고 짓는 중인 탑이 없고 지난 탑이 선 지 7일이 지났으면,
 * 땅 가운데에서 가장 가까운 빈 3×3 자리를 잡는다 (자리가 없으면 다음에)
 */
export function startCoop(w: World, t: number) {
  if (w.coop) return;
  if (w.coopAt !== undefined && t < w.coopAt + CONST.coop_gap_ms) return;
  if (usedCells(w) * 100 < (2 * w.r) ** 2 * CONST.coop_start_pct) return;
  const used = usedSet(w);
  const size = FESTIVAL.size;
  const fitsAt = (x: number, y: number) => {
    if (!inLand(w, x, y, size)) return false;
    for (let dx = 0; dx < size; dx++) for (let dy = 0; dy < size; dy++) if (used.has(`${x + dx},${y + dy}`)) return false;
    return true;
  };
  // 가운데 칸(탑의 한가운데)을 기준으로 고리 모양으로 넓혀 가며 찾는다
  for (let d = 0; d <= w.r; d++) {
    for (let cy = -d; cy <= d; cy++) {
      for (let cx = -d; cx <= d; cx++) {
        if (Math.max(Math.abs(cx), Math.abs(cy)) !== d || !fitsAt(cx - 1, cy - 1)) continue;
        w.coop = {
          id: `fest${t.toString(36)}`, x: cx - 1, y: cy - 1,
          need: { m: CONST.coop_money, w: CONST.coop_wood, s: CONST.coop_stone }, got: { m: 0, w: 0, s: 0 }, donors: {}, start: t,
        };
        return;
      }
    }
  }
}
/** 다 모였다: 마을 것('*')인 축제탑을 세우고, 기부자마다 기부 비율 × 60 (최소 1) 의 발전도를 우편으로 보낸다 */
function finishCoop(w: World, t: number) {
  const c = w.coop!;
  const all = Object.entries(c.donors).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const total = all.reduce((n, [, v]) => n + v, 0) || 1;
  w.items[c.id] = {
    id: c.id, o: VILLAGE_OWNER, t: FESTIVAL.id, x: c.x, y: c.y, lv: 1, acc: t, bank: 0, taken: 0, dev: 0, spent: { m: 0, w: 0, s: 0 }, tint: 0,
    donors: Object.fromEntries(all.slice(0, CONST.coop_donors_max)),
  };
  for (const [uid, v] of all) {
    const dev = Math.max(1, Math.floor((v * CONST.coop_dev) / total));
    sendMail(w, uid, { t, by: VILLAGE_OWNER, text: `🎪 함께 지은 마을 축제탑이 완성됐어요! 발전도 +${dev}`, dev });
  }
  delete w.coop;
  w.coopAt = t;
}
/** 내 집들의 희귀 주민 표시를 다시 */
export function markRare(s: GameState) {
  const rareHomes = new Set(s.profile.monsters.filter((m) => m.home && MONSTER_BY_ID[m.id]?.rare).map((m) => m.home));
  for (const h of myBuildings(s.world, s.me)) {
    if (rareHomes.has(h.id)) h.rare = 1;
    else delete h.rare;
  }
}
function isReadyHome(w: World, id: string, me: string): boolean {
  const h = w.items[id];
  return !!h && h.o === me && defOf(h)?.kind === 'home' && isReady(h);
}

// ---------------- 동작 ----------------

function pay(p: Profile, c: Spent) {
  if (p.money < c.m || p.wood < c.w || p.stone < c.s) no('not enough');
  p.money -= c.m;
  p.wood -= c.w;
  p.stone -= c.s;
}
const addSpent = (a: Spent, b: Spent): Spent => ({ m: a.m + b.m, w: a.w + b.w, s: a.s + b.s });
const int = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) ? v : no('bad input'));
const own = (s: GameState, id: unknown): Placed => {
  const p = itemOf(s.world, id);
  if (!p) return no('no item');
  if (p.o !== s.me) no('not yours');
  return p;
};
const other = (s: GameState, id: unknown): Placed => {
  const p = itemOf(s.world, id);
  if (!p) return no('no item');
  if (p.o === s.me) no('yours');
  return p;
};
function tutAt(p: Profile, step: number) {
  if (p.tut === step) {
    p.tut += 1;
    if (p.tut === TUT_DONE) p.money += CONST.tutorial_money;
  }
}

/** 짓기 [종류, x, y] — 해피코인이 드는 랜드마크는 { coin } 을 돌려준다 */
export function build(s: GameState, type: unknown, xv: unknown, yv: unknown, t: number, id: string): { id: string; coin: number } {
  if (!isBuildingId(type)) no('bad input');
  const d = BUILDING_BY_ID[type as string];
  if (d.special) no('bad input');
  const x = int(xv);
  const y = int(yv);
  const { world: w, profile: p, me } = s;
  let coin = 0;
  if (d.kind === 'landmark') {
    const have = landmarksOf(w, me);
    if (have >= landmarkCap(p.dev)) no('need dev');
    if (Object.values(w.items).some((q) => q.t === d.id || q.job?.to === d.id)) no('landmark taken');
    coin = LANDMARK_COIN[have];
  } else if (d.stage > p.stage) no('locked');
  if (jobsOf(w, me, t) >= CONST.build_slots) no('busy');
  if (!free(w, x, y, d.size)) no('not empty');
  if (d.needs === 'parking' && !nearParking(w, { x, y, s: d.size })) no('need parking');
  const cost = buildCost(s, d, t);
  pay(p, cost);
  w.items[id] = { id, o: me, t: d.id, x, y, lv: 1, acc: t, bank: 0, taken: 0, dev: 0, spent: cost, tint: 0, job: { k: 'build', end: t + buildMs(d, t) } };
  if (d.kind === 'field') tutAt(p, 0);
  if (d.kind === 'shop') tutAt(p, 2);
  maybeExpand(w);
  return { id, coin };
}
function nearParking(w: World, b: { x: number; y: number; s: number }): boolean {
  return Object.values(w.items).some((q) => q.t === 'parking' && isReady(q) && gap(b, box(q)) <= CONST.parking_range);
}

/** 강화 [id]: 2 · 3단계. 강화 중에도 수입은 계속 */
export function upgrade(s: GameState, id: unknown, t: number) {
  const b = own(s, id);
  const d = defOf(b);
  if (!d || d.kind === 'landmark') no('cannot upgrade');
  if (!isReady(b) || b.job) no('busy item');
  if (b.lv >= MAX_LEVEL) no('max level');
  if (jobsOf(s.world, s.me, t) >= CONST.build_slots) no('busy');
  const c = upCost(d!, b.lv + 1);
  pay(s.profile, c);
  b.spent = addSpent(b.spent, c);
  b.job = { k: 'up', end: t + buildMs(d!, t, UP_TIME_PCT[b.lv + 1]) };
}

/** 재건축 [id, 새 종류]: 같은 자리에서 더 높은 단계의 건물로. 발전도는 그대로 넘겨받고 목재 · 돌의 50% 를 돌려받는다 */
export function rebuild(s: GameState, id: unknown, type: unknown, t: number) {
  const b = own(s, id);
  const old = defOf(b);
  if (!old || old.kind === 'landmark') no('cannot rebuild');
  if (!isBuildingId(type)) no('bad input');
  const d = BUILDING_BY_ID[type as string];
  if (d.kind === 'landmark' || d.special || d.id === old.id) no('bad input');
  if (d.stage < old.stage) no('lower stage');
  if (d.stage > s.profile.stage) no('locked');
  if (!isReady(b) || b.job) no('busy item');
  if (jobsOf(s.world, s.me, t) >= CONST.build_slots) no('busy');
  if (!rebuildFits(s, b, d.size)) no('not empty');
  if (d.needs === 'parking' && !nearParking(s.world, { x: b.x, y: b.y, s: d.size })) no('need parking');
  // 원래 건물의 쌓인 것을 먼저 받는다 (그 돈으로 낼 수 있게)
  collectOne(s, b, t);
  const c = buildCost(s, d, t);
  pay(s.profile, c);
  const back = { m: 0, w: Math.floor((b.spent.w * CONST.salvage_pct) / 100), s: Math.floor((b.spent.s * CONST.salvage_pct) / 100) };
  s.profile.wood += back.w;
  s.profile.stone += back.s;
  b.spent = { m: b.spent.m + c.m, w: b.spent.w - back.w + c.w, s: b.spent.s - back.s + c.s };
  b.lv = 1;
  b.job = { k: 're', end: t + buildMs(d, t), to: d.id };
  maybeExpand(s.world);
}
/** 재건축으로 커지는 칸이 비었거나 내 장식 · 바닥이 아닌 내 것이 아닌지: 비었거나 이 건물 자리여야 한다 */
export function rebuildFits(s: GameState, b: Placed, size: number): boolean {
  return free(s.world, b.x, b.y, size, b.id);
}

function collectOne(s: GameState, b: Placed, t: number): number {
  const d = defOf(b);
  if (!d || d.income <= 0) return 0;
  const n = pendingOf(s.world, b, t);
  if (isReady(b)) {
    b.acc = t;
    b.taken = 0;
  }
  b.bank = 0;
  if (n > 0) {
    if (d.res === 'wood') s.profile.wood += n;
    else if (d.res === 'stone') s.profile.stone += n;
    else s.profile.money += n;
  }
  return n;
}

/** 수확 [id 들]: 내 건물의 쌓인 것을 받는다 */
export function collect(s: GameState, ids: unknown, t: number): { money: number; wood: number; stone: number } {
  if (!Array.isArray(ids) || ids.length > 500) no('bad input');
  const got = { money: 0, wood: 0, stone: 0 };
  for (const id of ids as unknown[]) {
    const b = itemOf(s.world, id);
    if (!b || b.o !== s.me) continue;
    const d = defOf(b);
    if (!d) continue;
    const n = collectOne(s, b, t);
    got[d.res] += n;
    if (n > 0 && d.kind === 'field') tutAt(s.profile, 1);
  }
  return got;
}

/** 기기가 보낸 id 의 것. 표에 정말 있는 id 만 ('constructor' 같은 이름은 없는 것) */
export function itemOf(w: { items: Record<string, Placed> }, id: unknown): Placed | undefined {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(w.items, id) ? w.items[id] : undefined;
}

/** 철거 [id]: 내 것(발전도 모두 잃음) 또는 3일 넘게 방치된 남의 것 (철거비, 목재 · 돌 50%, 주인은 쓴 비용 30% · 발전도 반) */
export function demolish(s: GameState, id: unknown, t: number, sameNet = false): { wood: number; stone: number; fee: number } {
  const b = itemOf(s.world, id);
  if (!b) return no('no item');
  const { world: w, profile: p, me } = s;
  const d = defOf(b);
  const spent = b.spent;
  if (b.o === me) {
    if (d) collectOne(s, b, t);
    delete w.items[b.id];
    clearHome(s, b.id);
    recount(s);
    return { wood: 0, stone: 0, fee: 0 };
  }
  if (ageOf(w, b.o, t) !== 'ruin') no('not ruined');
  // 부계정의 폐가를 본계정이 헐어 자재를 받는 것을 막는다
  if (sameNet) no('same device');
  if (p.demolishN >= CONST.demolish_per_day) no('demolish limit');
  const fee = Math.ceil((spent.m * CONST.demolish_fee_pct) / 100);
  if (p.money < fee) no('not enough');
  p.money -= fee;
  p.demolishN += 1;
  const moneyOnly = spent.w === 0 && spent.s === 0 && !!d;
  const wood = moneyOnly ? CONST.salvage_min_wood : Math.floor((spent.w * CONST.salvage_pct) / 100);
  const stone = moneyOnly ? CONST.salvage_min_stone : Math.floor((spent.s * CONST.salvage_pct) / 100);
  p.wood += wood;
  p.stone += stone;
  const lost = b.dev - Math.floor((b.dev * (100 - CONST.ruin_dev_loss_pct)) / 100);
  const name = d?.name ?? decoOf(b)?.name ?? '건물';
  sendMail(w, b.o, {
    t, by: me, text: `오래 비운 사이 ${josa(name, '이', '가')} 철거됐어요 (쓴 비용의 ${CONST.refund_pct}%를 돌려받았어요)`,
    money: Math.floor((spent.m * CONST.refund_pct) / 100), wood: Math.floor((spent.w * CONST.refund_pct) / 100), stone: Math.floor((spent.s * CONST.refund_pct) / 100),
    // 건물의 dev 는 땅에서 사라지므로, 남는 반을 keep 으로 돌려준다
    dev: b.dev - lost,
  });
  delete w.items[b.id];
  return { wood, stone, fee };
}
/** 사라진 집에 살던 내 몬스터는 집 없음으로 */
function clearHome(s: GameState, homeId: string) {
  for (const m of s.profile.monsters) if (m.home === homeId) m.home = null;
}

/**
 * 장식 · 바닥 놓기 [종류, x, y]: 내 건물에서 2칸 안, 공사 없이 바로.
 * 트로피 장식은 다른 게임에서 조건을 채운 사람만 (trophy = 서버가 읽어 준 그 게임 기록), 한 사람에 하나씩
 */
export function placeDeco(s: GameState, type: unknown, xv: unknown, yv: unknown, t: number, id: string, trophy?: TrophyStats): { id: string } {
  if (!isDecoId(type)) no('bad input');
  const d = DECO_BY_ID[type as string];
  const x = int(xv);
  const y = int(yv);
  const { world: w, profile: p, me } = s;
  if (d.stage > p.stage) no('locked');
  if (!free(w, x, y, 1)) no('not empty');
  if (myDecos(w, me).length >= CONST.deco_max) no('deco limit');
  if (d.trophy) {
    if (!trophy || !TROPHY_NEED[d.trophy].ok(trophy)) no('need trophy');
    if (myDecos(w, me).some((q) => q.t === d.id)) no('trophy have');
  }
  const near = myBuildings(w, me).some((q) => gap({ x, y, s: 1 }, box(q)) <= CONST.deco_range);
  if (!near) no('too far');
  const m = decoCost(d, t);
  pay(p, { m, w: 0, s: 0 });
  w.items[id] = { id, o: me, t: d.id, x, y, lv: 1, acc: t, bank: 0, taken: 0, dev: d.dev, spent: { m, w: 0, s: 0 }, tint: 0 };
  maybeExpand(w);
  recount(s);
  return { id };
}

/** 알바 [건물 id, 점수 0 ~ 100]: 남의 가게 · 생산 건물에서 미니게임 한 판. 품삯 + 주인 보너스 */
export function alba(s: GameState, id: unknown, scoreV: unknown, t: number, sameNet = false): { wage: number; game: MiniGame } {
  const b = other(s, id);
  const d = defOf(b);
  const { world: w, profile: p } = s;
  if (!d || !d.alba || !isReady(b)) no('no alba');
  if (ageOf(w, b.o, t) === 'ruin') no('ruined');
  if (sameNet) no('same device');
  if (p.albaN >= CONST.alba_per_day) no('alba limit');
  if (p.albaDone.includes(b.id)) no('alba done');
  const score = Math.max(0, Math.min(100, int(scoreV)));
  const wage = Math.round((ALBA_WAGE[d.stage] * (50 + score / 2)) / 100);
  p.money += wage;
  p.albaN += 1;
  p.albaDone.push(b.id);
  // 주인: 그 건물 1시간 수입의 10% 를 따로 쌓아 둔다 (돈 · 목재 · 돌 그 건물의 것으로)
  const bonus = Math.max(1, Math.floor((rateOf(w, b, t) * CONST.alba_owner_pct) / 100));
  b.bank += bonus;
  sendMail(w, b.o, { t, by: s.me, text: `내 ${d.name}에서 알바생이 일하고 갔어요 (+${bonus})` });
  tutAt(p, 3);
  return { wage, game: d.alba! };
}

/**
 * 서리 [건물 id]: 쌓인 것의 50% (방어 시설 근처면 덜)를 가져가기 **시작**한다 — 30초(heist_ms) 뒤 finishHeists 가 도둑에게 준다.
 * 그 사이 주인이 잡으면(catchThief) 없던 일이 되고 벌금을 문다. 가져갈 양은 지금 정하고 taken 에 미리 올려 둔다 (다른 사람이 같이 못 털게).
 * 복수 서리: 나를 턴 사람에게는 24시간 동안 한 번, 하루 3번 · 같은 이웃 하루 한 번 · 신규 보호를 건너뛴다 (그 검사에 걸릴 때만 쓴다)
 */
export function seori(s: GameState, id: unknown, t: number, sameNet = false): { n: number; res: string; pct: number; until: number; revenge: boolean } {
  const b = other(s, id);
  const d = defOf(b);
  const { world: w, profile: p, me } = s;
  if (!d || d.income <= 0 || !isReady(b)) no('nothing');
  if (t - p.joinedAt < CONST.new_guard_ms) no('new player');
  if (sameNet) no('same device');
  const canRevenge = (p.revenge[b.o] ?? 0) > t;
  let revenge = false;
  const limit = (hit: boolean, why: string) => {
    if (!hit) return;
    if (!canRevenge) no(why);
    revenge = true;
  };
  limit(t - (w.joined[b.o] ?? 0) < CONST.new_guard_ms, 'protected');
  limit(p.seoriN >= CONST.seori_per_day, 'seori limit');
  limit(p.seoriDone.includes(b.o), 'seori done');
  if (b.taken > 0 || b.heist) no('already taken');
  const have = pendingOf(w, b, t) - Math.floor(b.bank);
  // 수배된 사람(지난 주 서리왕)의 건물은 2배
  const pct = seoriPctFor(w, b, t);
  const n = Math.floor((have * pct) / 100);
  if (n <= 0) no('nothing');
  b.taken += n;
  b.heist = { by: me, at: t, n, res: d.res };
  if (revenge) delete p.revenge[b.o];
  else {
    p.seoriN += 1;
    p.seoriDone.push(b.o);
  }
  return { n, res: d.res, pct, until: t + CONST.heist_ms, revenge };
}

/** 현장 잡기 [내 건물 id]: 서리가 끝나기 전에 — 가져가려던 것은 그대로 남고, 그 값의 50% 를 벌금으로 받는다 (목재 · 돌 1개 = 10) */
export function catchThief(s: GameState, id: unknown, t: number): { fine: number; by: string } {
  const b = own(s, id);
  const h = b.heist;
  // 끝난 서리는 settle 의 finishHeists 가 이미 넘겼다
  if (!h) return no('no heist');
  const { world: w, profile: p, me } = s;
  // 그사이 내가 수확했으면 taken 이 비어 있다: 줄어든 만큼은 바로 돌려받는다
  const back = Math.min(b.taken, h.n);
  b.taken -= back;
  if (h.n > back) p[h.res] += h.n - back;
  delete b.heist;
  const fine = Math.floor((h.n * (h.res === 'money' ? 1 : CONST.res_money) * CONST.catch_fine_pct) / 100);
  p.money += fine;
  sendMail(w, h.by, { t, by: me, text: `서리하다 붙잡혔어요! 벌금 ${fine.toLocaleString()}`, money: -fine });
  bump(w.week.caught, me);
  return { fine, by: h.by };
}

/** 흔적 남기기 [남의 건물 id, 'heart' | 'doodle']: 하루 5번, 건물마다 3개 · 같은 사람은 하나. 하트는 그 건물 수입 +2% (7일), 낙서는 꾸밈 (주인이 지운다) */
export function mark(s: GameState, id: unknown, kv: unknown, t: number, sameNet = false): { k: string } {
  const b = other(s, id);
  const d = defOf(b);
  const { world: w, profile: p, me } = s;
  if (!d || b.o === VILLAGE_OWNER || !isReady(b)) no('no mark');
  if (kv !== 'heart' && kv !== 'doodle') return no('bad input');
  if (sameNet) no('same device');
  if (p.markN >= CONST.mark_per_day) no('mark limit');
  const marks = (b.marks ?? []).filter((m) => m.k !== 'heart' || t - m.t < CONST.heart_ms);
  if (marks.some((m) => m.by === me)) no('mark done');
  if (marks.length >= CONST.mark_max) no('mark full');
  marks.push({ by: me, k: kv, t });
  b.marks = marks;
  p.markN += 1;
  sendMail(w, b.o, { t, by: me, text: kv === 'heart' ? `💗 내 ${d!.name}에 하트를 남기고 갔어요 (수입 +${CONST.heart_pct}%, 7일)` : `✏️ 내 ${d!.name}에 낙서를 하고 갔어요 (건물을 눌러 지워요)` });
  return { k: kv };
}

/** 낙서 지우기 [내 건물 id]: 하트는 남는다 */
export function wipe(s: GameState, id: unknown) {
  const b = own(s, id);
  const keep = (b.marks ?? []).filter((m) => m.k !== 'doodle');
  if (keep.length === (b.marks ?? []).length) no('no doodle');
  if (keep.length) b.marks = keep;
  else delete b.marks;
}

/** 축제탑 기부 ['money' | 'wood' | 'stone', 양]: 남은 필요량 · 가진 것까지만. 다 모이면 탑이 선다 */
export function donate(s: GameState, kv: unknown, nv: unknown, t: number): { n: number; done: boolean } {
  const { world: w, profile: p, me } = s;
  const c = w.coop;
  if (!c) return no('no coop');
  if (kv !== 'money' && kv !== 'wood' && kv !== 'stone') return no('bad input');
  const key = kv === 'money' ? 'm' : kv === 'wood' ? 'w' : 's';
  const want = int(nv);
  if (want <= 0) no('bad input');
  const left = c.need[key] - c.got[key];
  if (left <= 0) no('coop enough');
  const n = Math.min(want, left, p[kv]);
  if (n <= 0) no('not enough');
  p[kv] -= n;
  c.got[key] += n;
  c.donors[me] = (c.donors[me] ?? 0) + n * (kv === 'money' ? 1 : CONST.res_money);
  const done = c.got.m >= c.need.m && c.got.w >= c.need.w && c.got.s >= c.need.s;
  if (done) finishCoop(w, t);
  return { n, done };
}

/** 황금 작물 잡기: 먼저 누른 한 사람이 내 단계만큼의 돈 (농촌 2,000 · 도심 6,000 · 미래 20,000) */
export function grab(s: GameState, t: number): { money: number } {
  const { world: w, profile: p, me } = s;
  const e = w.event;
  if (!e || e.day !== kstDay(t) || e.k !== 'gold') return no('no event');
  if (kstHour(t) < CONST.event_from_hour) no('not yet');
  if (e.by) no('event taken');
  const money = GOLD_MONEY[Math.min(2, p.stage)];
  p.money += money;
  e.by = me;
  return { money };
}

/**
 * 떠돌이 상인과 거래 ['wood2stone' | 'stone2wood' | 'buywood' | 'buystone', 양]: 누구나 하루 한 번.
 * 목재 ↔ 돌 1:1 로 50개까지, 또는 돈으로 20% 싸게 (1개 8) 100개까지
 */
export function trade(s: GameState, kv: unknown, nv: unknown, t: number): { kind: string; n: number; cost: number } {
  const { world: w, profile: p } = s;
  const e = w.event;
  const today = kstDay(t);
  if (!e || e.day !== today || e.k !== 'merchant') return no('no event');
  if (kstHour(t) < CONST.event_from_hour) no('not yet');
  if (kv !== 'wood2stone' && kv !== 'stone2wood' && kv !== 'buywood' && kv !== 'buystone') return no('bad input');
  if (p.tradeDay === today) no('trade done');
  const n = int(nv);
  const swap = kv === 'wood2stone' || kv === 'stone2wood';
  if (n <= 0 || n > (swap ? CONST.merchant_swap_max : CONST.merchant_buy_max)) no('trade max');
  let cost = 0;
  if (swap) {
    const from = kv === 'wood2stone' ? 'wood' : 'stone', to = kv === 'wood2stone' ? 'stone' : 'wood';
    if (p[from] < n) no('not enough');
    p[from] -= n;
    p[to] += n;
  } else {
    cost = n * MERCHANT_PRICE;
    if (p.money < cost) no('not enough');
    p.money -= cost;
    p[kv === 'buywood' ? 'wood' : 'stone'] += n;
  }
  p.tradeDay = today;
  return { kind: kv, n, cost };
}

/** 몬스터 입주 [몬스터 id, 집 id | null]: 판 수 조건 · 입주비. null 이면 집에서 나온다 (몬스터는 남는다) */
export function moveIn(s: GameState, mid: unknown, homeV: unknown, plays: Record<string, number>) {
  const m = typeof mid === 'string' ? MONSTER_BY_ID[mid] : undefined;
  if (!m) return no('bad input');
  const p = s.profile;
  let mine = p.monsters.find((x) => x.id === m.id);
  if (!mine) {
    if ((plays[m.game] ?? 0) < (m.rare ? MONSTER_PLAYS.rare : MONSTER_PLAYS.common)) no('not unlocked');
    const fee = m.rare ? MONSTER_FEE.rare : MONSTER_FEE.common;
    pay(p, { m: fee.money, w: fee.wood, s: fee.stone });
    mine = { id: m.id, home: null };
    p.monsters.push(mine);
  }
  if (homeV == null) {
    mine.home = null;
  } else {
    const h = own(s, homeV);
    const d = defOf(h);
    if (!d || d.kind !== 'home' || !isReady(h)) no('not a home');
    const living = p.monsters.filter((x) => x.home === h.id && x.id !== m.id);
    if (living.length >= homesAt(d!, h.lv)) no('home full');
    if (m.rare && living.some((x) => MONSTER_BY_ID[x.id]?.rare)) no('one rare');
    mine.home = h.id;
  }
  markRare(s);
}

/** 꾸미기 [건물 id, 색 번호]: 해피코인 10 */
export function paint(s: GameState, id: unknown, tintV: unknown): { coin: number } {
  const b = own(s, id);
  if (!isBuilding(b)) no('bad input');
  const tint = int(tintV);
  if (tint < 0 || tint >= TINTS.length) no('bad input');
  if (b.tint === tint) no('same');
  b.tint = tint;
  return { coin: CONST.paint_coin };
}

/** 튜토리얼: [건너뛰기] 또는 규칙 읽기(4단계) */
export function tutorial(s: GameState, what: unknown) {
  if (what === 'skip') {
    if (s.profile.tut >= 0 && s.profile.tut < TUT_DONE) s.profile.tut = -1;
  } else if (what === 'rules') tutAt(s.profile, 4);
  else no('bad input');
}

/** 화면 표시용 남은 공사 수 */
export const slotsLeft = (s: GameState, t: number) => CONST.build_slots - jobsOf(s.world, s.me, t);
/** 오늘 남은 횟수 */
export function leftToday(p: Profile, t: number) {
  const fresh = p.day !== kstDay(t);
  return {
    alba: fresh ? CONST.alba_per_day : CONST.alba_per_day - p.albaN,
    seori: fresh ? CONST.seori_per_day : CONST.seori_per_day - p.seoriN,
    mark: fresh ? CONST.mark_per_day : CONST.mark_per_day - p.markN,
    demolish: fresh ? CONST.demolish_per_day : CONST.demolish_per_day - p.demolishN,
  };
}
export { DAY };
