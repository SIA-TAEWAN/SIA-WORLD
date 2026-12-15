import {
  CAPPED, CONST, COST_MUL, GRID_MAX, HALL_AT, HALL_CAP, HALL_NEED, LAND_NEED, LAND_PRICE, LAND_SIZES, LEVEL_EXP, MARKET_LIMIT, NAME_RE, NO_SEORI, PRICES, RATE_MUL, RES_IDS, SIDE_MARKET, START_RES, STORAGE_CAP,
  UPGRADE_EXP, UPGRADE_SEC, FEAST_TABLE, FISH, SPECIALTIES, fishOf, isSpecialty, popularOf, tablePct, kstDay, kstMonth, pricePct, seoriCap, type FishId, type ResId, type Resources, type SpecialtyId,
} from './balance.ts';
import { FUN, GUESTS, QUARRELS, cloneFun, festMonth, newFun, prevMonth, type Fun } from './fun-data.ts';
import { MONUMENTS, type GameStats } from './monuments.ts';
import { BUILDING, BUILDINGS, CHARCOAL_PAY, FREE_N, NEEDS, ONLY_MONTH, PROP_TOTAL, RIPEN_SEC, SEORI_GUARDS, canSeoriType, isBuildingType, isProp, isRecipe, recipeOf, recipesOf, upgradable, type BuildingType, type Recipe } from './buildings.ts';
import { COUNTED, GOALS, type GoalDef } from './goals.ts';
import {
  AFF_BONUS, ASKS, CAT_BONUS, CAT_LAND_STAGE, CAT_PRICE, DRAGON_BONUS, FAV_CHANCE, FAV_PCT, FISH_LOVER, FRUIT_IDS, SPEC_FAV, RATE_WORKERS, REQ, RESIDENT, RESIDENTS, TASKS, affLevel, isResidentId, mix, type ResidentId,
  type TaskKind,
} from './residents.ts';

/**
 * 시아마을의 규칙 (순수 함수) — 한 벌뿐이다. 서버에서는 Edge Function village-action 이 이 코드를 서버 시각으로 돌리고
 * (action.ts · 138_village_action.sql), 테스트 모드(LocalApi)와 화면의 미리 보기(쌓인 양·진행 막대·살 수 있는지)도 같은 코드를 쓴다.
 * 거절 까닭(RuleError 의 글자)은 예전 SQL RPC(047 ~ 131, 148 에서 지움)의 raise exception 글자와 같다 — 화면(village.ts 의 reason)이 이 글자로 문구를 고른다.
 * Deno 규칙: 상대 import 는 .ts 까지, import.meta.env · DOM 은 쓰지 않는다.
 * 시각은 모두 ms (서버 시각 기준).
 */

/** building 짓는 중 · upgrading 업그레이드 중 · done 다 지음 · working 가공 중(방앗간 · 장독대) · stored 보관함 */
export type BuildingState = 'building' | 'upgrading' | 'done' | 'working' | 'stored';

export interface Building {
  id: string;
  type: BuildingType;
  /** 지금 레벨 (업그레이드 중이면 끝나기 전의 레벨) */
  level: number;
  /** 왼쪽 위 칸 (보관함에 있으면 뜻이 없다) */
  x: number;
  y: number;
  state: BuildingState;
  /** 짓기 · 업그레이드 · 가공이 끝나는 시각 (done · stored 이면 null) */
  finishAt: number | null;
  /** 시작한 시각 (진행 막대용) */
  startAt: number | null;
  /** 마지막으로 수확한 시각 (이때부터 생산이 쌓인다) */
  collectedAt: number;
  /** 가공 중인 개수 */
  jobN: number;
  /** 생산량이 바뀌기 전까지 쌓인 양 (보너스는 그 뒤에 쌓이는 것에만 붙는다) */
  banked: number;
  /** 쌓기 시작한 시각 (적어 둔 양 banked 가 있을 때만 뜻이 있다. 수확할 때만 바뀐다. 없으면 0) */
  accFrom: number;
  /**
   * 방향 (SQL 131 village_buildings.dir). 돌담: 0(없으면) 가로 · 1 칸 왼쪽 끝 세로 · 2 칸 오른쪽 끝 세로.
   * 다른 장식(deco): 0(없으면) 그림 그대로 · 1 좌우를 뒤집어 반대쪽을 본다
   */
  dir?: WallDir;
  /** 고른 레시피 (레시피가 여럿인 가공 건물: 장독대. 없으면 첫 레시피. SQL 163 village_buildings.recipe) */
  recipe?: string;
}

export type WallDir = 0 | 1 | 2;
export const wallDir = (v: unknown): WallDir => (v === 1 || v === 2 ? v : 0);

export interface Profile {
  name: string;
  level: number;
  /** 지금 레벨에서 모은 경험치 */
  exp: number;
  resources: Resources;
  landStage: number;
  /** 번영도 (랭킹의 기준)와 그 값이 된 시각. 서버가 상태가 바뀔 때마다 다시 센다 */
  prosperity: number;
  prosperityAt: number;
  /** 받은 칭찬 수 */
  praiseCount: number;
  /** 오늘(praisedDay) 내가 칭찬한 마을들 */
  praisedDay: number;
  praised: string[];
  /** 지금 마을 목표의 번호 (GOALS 의 순서. 끝까지 했으면 GOALS.length) */
  goal: number;
  /** 지금 목표가 시작된 뒤에 센 횟수 (수확 · 판매 · 가공 · 부탁 · 배치) */
  goalProgress: number;
  /** 장터: 마지막으로 판 날(kstDay)과 그날 번 엽전 */
  marketDay: number;
  marketSold: number;
  /** 그날(marketDay) 과일·물고기 한도(SIDE_MARKET)로 번 엽전 (163) */
  marketSideSold: number;
  /** 서리 (163): 내가 서리한 날(kstDay)과 그날 서리한 마을들 · 성공 누적 (칭호) */
  seoriDay: number;
  seoriDone: string[];
  seoriWins: number;
  /** 서리당한 날과 그날 당한 횟수 (성공 · 실패 합쳐서) */
  raidDay: number;
  raidN: number;
  /** 마을 소식 (새것이 앞, 최근 CONST.news_max 개) */
  news: News[];
  /** 낚시 (163, PRD-fruit-seori 5장): 기력은 fishAt 에 fishN 이었다 (그 뒤 CONST.fish_regen_sec 초마다 1 — fishEnergy) */
  fishN: number;
  fishAt: number;
  /** 도감: 잡은 적 있는 물고기 (FISH 순서) */
  fishDex: FishId[];
  /** 던져 둔 찌 (없으면 null). fish 는 서버만 안다 — Edge Function 이 답에서 뺀다 (hideCast) */
  fishCast: FishCast | null;
  /** 특산품 도감 (163, 6장): 한 번이라도 만들어 거둔 특산품 (SPECIALTIES 순서) */
  specDex: SpecialtyId[];
  /** 잔치: 시작 · 끝 시각과 보너스(%). 연 적이 없으면 0 */
  feastFrom: number;
  feastUntil: number;
  feastPct: number;
  /** 지금까지 만든 주민 부탁의 수 (다음 부탁을 정하는 번호) */
  reqSeq: number;
  /** 오늘의 할 일을 정한 날 · 다 끝낸 보상을 받은 날 · 닭의 첫 수확 보너스를 받은 날 (kstDay) */
  dailyDay: number;
  dailyBonusDay: number;
  roosterDay: number;
  /** 마을 일 (손님 · 습격 · 이야기 · 지키기 · 탐험 · 축제. fun-data.ts) */
  fun: Fun;
}

/**
 * 마을 소식 한 줄 (서리당함): took 가져감(res · n) · caught 들켜서 엽전 n 닢을 물어줌.
 * who = 서리한 사람(사용자 id, [되갚아 주기]로 구경 간다) · nick = 그때의 닉네임
 */
export interface News {
  t: number;
  kind: 'took' | 'caught';
  who: string;
  nick: string;
  res: ResId | '';
  n: number;
}

/** 던진 찌: 호수 · 던진 시각 · 입질까지(ms) · 잡힐 물고기 */
export interface FishCast {
  lake: string;
  at: number;
  bite: number;
  /** '' = 숨긴 것 (화면이 받은 상태 — 서버는 늘 안다) */
  fish: FishId | '';
}

/** 이사 온 주민 */
export interface Resident {
  id: ResidentId;
  /** 친밀도 점수 */
  affinity: number;
  /** 배치한 건물 */
  building: string | null;
  /** 전용 장식물 선물을 받았나 */
  gifted: boolean;
}

/** 주민 부탁 칸 (셋). wait 면 readyAt 에 새 부탁이 온다 */
export interface Ask {
  slot: number;
  state: 'open' | 'wait';
  readyAt: number;
  resident: ResidentId | '';
  res: ResId | '';
  n: number;
  coin: number;
  exp: number;
  aff: number;
  /** 부탁의 세부 이름표 (과일 부탁: FRUITS 의 과일 — 문구만 바뀐다. 그 밖에는 '') */
  item: string;
}

/** 오늘의 할 일 (셋) */
export interface DailyTask {
  slot: number;
  task: TaskKind;
  n: number;
  progress: number;
  claimed: boolean;
  coin: number;
  exp: number;
}

export interface VillageState {
  /** 이 마을 주인의 닉네임 (서버 profiles.nickname. 서리 소식에 남긴다) */
  nickname: string;
  profile: Profile;
  buildings: Building[];
  /** 해피코인 잔액 (HAPPY WORLD 공통 지갑) */
  sia: number;
  /** 이 마을에서 고양이(13번째 주민)를 샀나 (071 owned_characters 의 village · cat). 사면 빈 집이 있을 때 이사 오고 주민 집을 한 채 더 지을 수 있다 */
  catOwned: boolean;
  /** 이사 온 순서대로 */
  residents: Resident[];
  requests: Ask[];
  daily: DailyTask[];
  /** 열린 기념물 (PRD 9장) */
  monuments: BuildingType[];
  /**
   * 관리자 계정 (profiles.is_admin, 062): 마을 레벨은 늘 최고 · 땅은 끝까지 열림, 짓기 · 사기에 개수 · 해금 · 건설 슬롯 제한이 없고
   * 짓기 · 업그레이드 · 땅 넓히기에 아무 값도 내지 않는다 (마을 회관은 하나, 자리 확인 · 최고 레벨 10 은 그대로).
   * 063: 가공 재료 · 판 자원(장터 하루 한도도 없음) · 잔치 떡 · 부탁한 자원도 내지 않는다 (받는 것은 그대로). 번영도 랭킹에 나오지 않는다
   */
  admin: boolean;
}

export type Cost = { rice: number; wood: number; stone: number; coin: number };
const COST_KEYS = ['rice', 'wood', 'stone', 'coin'] as const;

export class RuleError extends Error {}
const fail = (why: string): never => {
  throw new RuleError(why);
};

// ───────────────────────── 값 읽기 ─────────────────────────

/** 지금 단계의 땅: 20×20 한가운데의 정사각형 */
export function landRect(stage: number): { x0: number; size: number } {
  const size = LAND_SIZES[Math.max(0, Math.min(LAND_SIZES.length - 1, stage))];
  return { x0: (GRID_MAX - size) / 2, size };
}

/**
 * 그 종류의 nth 번째(1부터) 건물의 값 배수 (%): 예전 최대 개수 FREE_N 을 넘는 것부터 앞 것의 grow_pct % 씩 (100 · 130 · 169 · 219 …, 단계마다 버림).
 * 짓는 값과 업그레이드 값(짓는 값이 기준) 모두에 곱한다 (PRD-fruit-seori 3장)
 */
export function costPct(type: BuildingType, nth: number): number {
  let pct = 100;
  for (let k = FREE_N[type] ?? Infinity; k < nth; k++) pct = Math.floor((pct * CONST.grow_pct) / 100);
  return pct;
}
const grown = (v: number, pct: number) => Math.floor((v * pct) / 100);
/** nth 번째로 짓는 그 건물의 값 (마을에서는 nextCost) */
export function buildCost(type: BuildingType, nth = 1): Cost {
  const d = BUILDING[type];
  const pct = costPct(type, nth);
  return { rice: grown(d.rice, pct), wood: grown(d.wood, pct), stone: grown(d.stone, pct), coin: grown(d.coin, pct) };
}
/** 레벨 n → n+1 업그레이드 값 (그 종류의 nth 번째 건물). 돌은 건물 레벨 stone_from 부터, 엽전은 coin_from 부터 든다 (마을에서는 upCost) */
export function upgradeCost(type: BuildingType, level: number, nth = 1): Cost {
  const d = BUILDING[type];
  const m = COST_MUL[level - 1];
  const pct = costPct(type, nth);
  const rice = grown(d.rice, pct);
  const wood = grown(d.wood, pct);
  return { rice: Math.floor((rice * m) / 10), wood: Math.floor((wood * m) / 10), stone: level >= CONST.stone_from ? Math.floor((grown(d.upStone, pct) * m) / 10) : 0,
    coin: level >= CONST.coin_from ? Math.floor(((rice + wood) * m * CONST.up_coin_pct) / 1000) : 0,
  };
}
/** 그 건물이 같은 종류 가운데 몇 번째인가 (1부터. 지은 차례 = 상태의 건물 순서, 보관함에 든 것도 센다) */
export const ordinal = (s: VillageState, b: Building) => s.buildings.filter((v) => v.type === b.type).findIndex((v) => v.id === b.id) + 1;
/** 이 마을에서 그 종류를 하나 더 지을 때의 값 */
export const nextCost = (s: VillageState, type: BuildingType) => buildCost(type, countOf(s, type) + 1);
/** 이 마을의 그 건물을 한 레벨 올리는 값 */
export const upCost = (s: VillageState, b: Building) => upgradeCost(b.type, b.level, ordinal(s, b));
/** 지금(서버 시각) 살 수 있는 때인가: 기간 한정(ONLY_MONTH)이 아니면 늘 */
export const inSeason = (type: BuildingType, now: number) => !ONLY_MONTH[type] || kstMonth(now) === ONLY_MONTH[type];
export const canPay = (p: Profile, c: Cost) => COST_KEYS.every((k) => p.resources[k] >= c[k]);
/** 관리자는 아무 값도 내지 않는다: 실제로 내는 값 (쌀 · 나무 · 돌 · 엽전) · 해피코인 */
export const FREE: Cost = { rice: 0, wood: 0, stone: 0, coin: 0 };
export const payOf = (s: VillageState, c: Cost): Cost => (s.admin ? FREE : c);
export const siaOf = (s: VillageState, n: number): number => (s.admin ? 0 : n);
/** 하나 더 가질 수 있나 (관리자는 마을 회관 말고는 제한이 없다) */
/** 다 키운 마을인가: 더 지을 수 있는 건물(일반 · 특별)도, 최고 레벨이 아닌 건물도 없다 */
export const nothingToBuild = (s: VillageState): boolean =>
  !BUILDINGS.some((d) => (d.kind === 'main' || d.kind === 'special') && canHaveMore(s, d.id)) &&
  s.buildings.every((b) => !upgradable(b.type) || b.level >= CONST.building_max_level);
export const canHaveMore = (s: VillageState, type: BuildingType): boolean =>
  (s.admin && type !== 'hall') || (countOf(s, type) < countCap(s, type) && (!isProp(type) || propLeft(s) > 0));
/** 소품을 더 가질 수 있는 개수 (모든 소품 합쳐 PROP_TOTAL, 보관함에 든 것도 센다) */
export const propLeft = (s: VillageState) => Math.max(0, PROP_TOTAL - s.buildings.filter((b) => isProp(b.type)).length);
export const upgradeExp = (type: BuildingType, level: number) => UPGRADE_EXP[level - 1] * (type === 'hall' ? CONST.hall_exp_mul : 1);
/** 시간당 생산량 (보너스 없이) */
export const ratePerHour = (type: BuildingType, level: number) => Math.floor((BUILDING[type].rate * RATE_MUL[level - 1]) / 10);
/** 그 마을 레벨에서 가질 수 있는 개수 */
export function maxCount(type: BuildingType, villageLevel: number): number {
  const d = BUILDING[type];
  if (d.cap > 0) return villageLevel >= d.unlock[0] ? d.cap : 0;
  return d.unlock.filter((l) => l <= villageLevel).length;
}
/** 이 마을이 가질 수 있는 개수: 마을 레벨의 개수 + 고양이를 샀으면 주민 집 한 채 더 (레벨 해금과 따로) */
export const countCap = (s: VillageState, type: BuildingType): number => maxCount(type, s.profile.level) + (type === 'house' && s.catOwned ? 1 : 0);
/** 가진 개수 (보관함에 든 것도 센다) */
export const countOf = (s: VillageState, type: BuildingType) => s.buildings.filter((b) => b.type === type).length;
/** 다음 하나가 열리는 마을 레벨 (더 없으면 null). 고양이를 산 마을의 주민 집 한 채(countCap 의 +1)는 레벨 해금 몫에서 뺀다 */
export function nextUnlock(s: VillageState, type: BuildingType): number | null {
  const d = BUILDING[type];
  if (d.cap > 0) return countOf(s, type) < d.cap ? d.unlock[0] : null;
  return d.unlock[Math.max(0, countOf(s, type) - (type === 'house' && s.catOwned ? 1 : 0))] ?? null;
}

export const hallLevel = (s: VillageState) => s.buildings.find((b) => b.type === 'hall')?.level ?? 1;
/** 땅에 놓여 있고 다 지어진 건물인가 (짓는 중 · 보관함이 아니다) */
export const standing = (b: Building) => b.state !== 'building' && b.state !== 'stored';

// ───────────────────────── 주민 ─────────────────────────

export const residentOf = (s: VillageState, id: ResidentId) => s.residents.find((r) => r.id === id) ?? null;
/** 다음에 이사 올 주민: 조건(마을 레벨 · 고양이는 산 것)을 넘은 주민 가운데 순서대로 첫째, 없으면 아직 안 온 십이지 첫째 */
export function nextResident(s: VillageState) {
  const wait = RESIDENTS.filter((d) => !residentOf(s, d.id) && (!d.buy || s.catOwned));
  return wait.find((d) => d.buy || s.profile.level >= d.level) ?? wait[0] ?? null;
}
/** 그 주민이 일하고 있는 건물 (제 일터에 배치되어 있고, 그 건물이 서 있을 때) */
export function workplace(s: VillageState, id: ResidentId): Building | null {
  const r = residentOf(s, id);
  if (!r || !r.building) return null;
  const b = s.buildings.find((v) => v.id === r.building);
  return b && b.type === RESIDENT[id].work && standing(b) ? b : null;
}
/** 그 주민의 보너스 (%): 일터가 있는 주민은 일하고 있을 때, 닭 · 개 · 고양이는 이사 와 있을 때. 아니면 0 */
export function residentPct(s: VillageState, id: ResidentId): number {
  const r = residentOf(s, id);
  if (!r) return 0;
  if (RESIDENT[id].work !== '' && !workplace(s, id)) return 0;
  return (id === 'dragon' ? DRAGON_BONUS : id === 'cat' ? CAT_BONUS : AFF_BONUS)[affLevel(r.affinity) - 1];
}
/** 그 건물에서 일하는 주민들 */
export const workersAt = (s: VillageState, b: Building) => s.residents.filter((r) => r.building === b.id && workplace(s, r.id)?.id === b.id).map((r) => r.id);
/** 짓기 · 업그레이드에 걸리는 시간: 용이 마을 회관에 있으면 줄어든다 */
export const timeCut = (s: VillageState, sec: number) => Math.floor((sec * (100 - residentPct(s, 'dragon'))) / 100);
export const buildSec = (s: VillageState, type: BuildingType) => timeCut(s, BUILDING[type].buildSec);
export const upgradeSec = (s: VillageState, type: BuildingType, level: number) => timeCut(s, UPGRADE_SEC[level - 1] * (type === 'hall' ? CONST.hall_sec_mul : 1));

/** 창고 용량: 마을 회관 + 놓여 있는 창고들 (쥐가 있는 창고는 더 크다) */
export function storageCap(s: VillageState): number {
  let cap = HALL_CAP[hallLevel(s) - 1];
  const rat = workplace(s, 'rat');
  for (const b of s.buildings) {
    if (b.type !== 'storage' || !standing(b)) continue;
    cap += rat?.id === b.id ? Math.floor((STORAGE_CAP[b.level - 1] * (100 + residentPct(s, 'rat'))) / 100) : STORAGE_CAP[b.level - 1];
  }
  return cap;
}

/** 동시에 지을 수 있는 수 · 지금 짓는 수 */
export const slots = (s: VillageState) => (hallLevel(s) >= CONST.slots3_hall ? CONST.base_slots + 1 : CONST.base_slots);
export const busyCount = (s: VillageState) => s.buildings.filter((b) => b.state === 'building' || b.state === 'upgrading').length;
/** 하나 더 짓기 시작할 수 있나 (관리자는 건설 슬롯 제한이 없다) */
export const slotFree = (s: VillageState) => s.admin || busyCount(s) < slots(s);
/** 업그레이드의 레벨 조건: 마을 회관은 마을 레벨(HALL_NEED)이, 다른 건물은 마을 회관 레벨이 상한 (관리자는 없다) */
export function upgradeGate(s: VillageState, b: Building): 'village level' | 'hall level' | null {
  if (s.admin) return null;
  if (b.type === 'hall') return s.profile.level < HALL_NEED[b.level - 1] ? 'village level' : null;
  return b.level >= hallLevel(s) ? 'hall level' : null;
}
/** 땅 넓히기의 마을 레벨 조건을 채웠나 (관리자는 늘) */
export const landOpen = (s: VillageState) => s.admin || s.profile.level >= LAND_NEED[s.profile.landStage];

/** 그 자리에 놓을 수 있나 → 안 되면 까닭 */
export function placeError(s: VillageState, type: BuildingType, x: number, y: number, ignoreId?: string): 'out of land' | 'occupied' | null {
  const d = BUILDING[type];
  const { x0, size } = landRect(s.profile.landStage);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < x0 || y < x0 || x + d.w > x0 + size || y + d.h > x0 + size) return 'out of land';
  for (const b of s.buildings) {
    if (b.id === ignoreId || b.state === 'stored') continue;
    const o = BUILDING[b.type];
    if (b.x < x + d.w && b.x + o.w > x && b.y < y + d.h && b.y + o.h > y) return 'occupied';
  }
  return null;
}

/** 그 건물의 레시피 (고른 것, 없으면 첫 레시피) */
export const recipeAt = (b: Building): Recipe | null => recipeOf(b.type, b.recipe);
/** 가공: 한 번에 넣을 수 있는 개수 · 하나를 만드는 시간(초. 토끼 · 뱀이 있으면 더 빨리). recipe: 고를 레시피 (없으면 건물의 것) */
export function batchMax(type: BuildingType, level: number, recipe?: string): number {
  const r = recipeOf(type, recipe);
  return r ? r.base + r.per * (level - 1) : 0;
}
export function unitSec(s: VillageState, b: Building, recipe?: string): number {
  const r = recipeOf(b.type, recipe ?? b.recipe);
  if (!r) return 0;
  const worker: ResidentId = b.type === 'mill' ? 'rabbit' : 'snake';
  const pct = workplace(s, worker)?.id === b.id ? residentPct(s, worker) : 0;
  return Math.floor((Math.floor((r.sec * 10) / RATE_MUL[b.level - 1]) * 100) / (100 + pct));
}

/** 정자의 영향이 닿는 거리 (칸. 양이 정자에 있으면 한 칸 더) · 생산 건물이 쌓아 두는 최대 시간 (초. 개가 있으면 15시간) */
export const pavilionRange = (s: VillageState) => CONST.pavilion_range + (workplace(s, 'sheep') ? REQ.sheep_range : 0);
export const capSec = (s: VillageState) => (residentOf(s, 'dog') ? REQ.dog_cap_sec : CONST.prod_cap_sec);
/** 서 있는 정자 (짓는 중 · 보관함이 아닌) */
export const pavilion = (s: VillageState) => s.buildings.find((v) => v.type === 'pavilion' && (v.state === 'done' || v.state === 'upgrading')) ?? null;
/** 그 칸들이 정자의 둘레 안인가 */
export function nearPavilion(s: VillageState, x: number, y: number, w: number, h: number): boolean {
  const pv = pavilion(s);
  if (!pv) return false;
  const r = pavilionRange(s);
  const p = BUILDING.pavilion;
  return x < pv.x + p.w + r && x + w > pv.x - r && y < pv.y + p.h + r && y + h > pv.y - r;
}
/** 그 건물의 생산 보너스 (%): 정자 둘레 + 그 건물에서 일하는 주민(소 · 호랑이 · 원숭이). 생산 건물이 아니면 0 */
export function ratePct(s: VillageState, b: Building): number {
  const d = BUILDING[b.type];
  if (!d.product || b.state === 'stored') return 0;
  const pv = pavilion(s);
  let pct = pv && nearPavilion(s, b.x, b.y, d.w, d.h) ? CONST.pavilion_pct + CONST.pavilion_pct_per * (pv.level - 1) : 0;
  for (const id of RATE_WORKERS) if (workplace(s, id)?.id === b.id) pct += residentPct(s, id);
  return pct;
}
/** 보너스를 넣은 시간당 생산량 */
export const effRate = (s: VillageState, b: Building) => Math.floor((ratePerHour(b.type, b.level) * (100 + ratePct(s, b))) / 100);
/** 지금 잔치 중인가 */
export const feasting = (s: VillageState, now: number) => now < s.profile.feastUntil;

/** 쌓기 시작한 시각: 적어 둔 양이 있으면 그때의 시작 시각, 없으면 마지막 수확 시각 (SQL _village_acc_start) */
export const accStart = (b: Building) => (b.banked > 0 && b.accFrom > 0 ? b.accFrom : b.collectedAt);

/**
 * 생산 건물에 쌓여 있는 양 (state 가 'done' 인 생산 건물. SQL _village_units):
 *   fin   = min(지금, 쌓기 시작한 시각 + 최대 시간)      (최대 12시간. 개가 있으면 15시간. 이 뒤로는 쌓이지 않는다)
 *   base  = floor((fin − 마지막 수확)의 초 × rate ÷ 3600)
 *   extra = floor(잔치와 겹친 초 × rate × 잔치 % ÷ 360000) (마지막 수확 ~ fin)
 *   units = min(banked + base + extra, floor(최대 시간 × rate × (100 + bonus_room_pct) ÷ 360000))
 *   next  = 다음 마지막 수확 시각: min(지금, 마지막 수확 + ceil(base × 3600 ÷ rate) 초 + (지금 − fin))
 *           (거둔 개수만큼의 시간만 쓰고 1개가 되다 만 시간은 남긴다. 상한에서 잘린 fin ~ 지금은 버린다)
 * 옮기기 · 주민 배치로 쌓인 양을 적어 두어도(banked) 쌓기 시작한 시각은 그대로라, 합계는 그 시각부터 최대 시간까지의 양을 넘지 않는다.
 */
function accrued(s: VillageState, b: Building, now: number): { units: number; next: number } {
  const rate = effRate(s, b);
  const cap = capSec(s);
  const fin = Math.min(now, accStart(b) + cap * 1000);
  const base = Math.floor((Math.max(0, Math.floor((fin - b.collectedAt) / 1000)) * rate) / 3600);
  const used = b.collectedAt + Math.ceil((base * 3600) / rate) * 1000;
  const p = s.profile;
  const over = Math.max(0, Math.floor((Math.min(fin, p.feastUntil) - Math.max(b.collectedAt, p.feastFrom)) / 1000));
  // 반올림 (자주 거두면 버림으로 잔치 몫이 0 이 되던 것 — 12-07 검사)
  const extra = Math.floor((over * rate * p.feastPct + 180000) / 360000);
  return { units: Math.min(b.banked + base + extra, storedMax(s, b)), next: Math.min(now, used + (now - fin)) };
}
/** 보통 때 쌓이는 최대 양 = 최대 시간 × 시간당 생산량 (잔치·적어 둔 양이 없을 때 가득 찬 양. 화면에 보이는 "최대 n시간 분량") */
export const normalMax = (s: VillageState, b: Building) => Math.floor((capSec(s) * effRate(s, b)) / 3600);
/** 생산 건물에 쌓일 수 있는 최대 양 (최대 시간 × 시간당 생산량에 bonus_room_pct 만큼 여유: 잔치 · 적어 둔 양도 이 안에서) */
export const storedMax = (s: VillageState, b: Building) => Math.floor((capSec(s) * effRate(s, b) * (100 + CONST.bonus_room_pct)) / 360000);

/** 쌓인 양: 생산 건물은 위의 식, 가공 건물은 다 끝난 묶음 */
export function stored(s: VillageState, b: Building, now: number): number {
  if (b.state === 'working') return b.finishAt !== null && b.finishAt <= now ? b.jobN : 0;
  if (b.state !== 'done' || !BUILDING[b.type].product) return 0;
  return accrued(s, b, now).units;
}
/** 익는 시간 (초. 수박밭) · 익는 시각 · 익었나 (익지 않은 생산 건물은 거둘 수 없다. 쌓이기는 그대로 쌓인다) */
export const ripenSec = (type: BuildingType) => RIPEN_SEC[type] ?? 0;
export const ripeAt = (b: Building) => accStart(b) + ripenSec(b.type) * 1000;
export const isRipe = (b: Building, now: number) => now >= ripeAt(b);
/** 지금 거둘 수 있나 (쌓인 것이 있고, 생산 건물이면 익었다) */
export const canHarvest = (s: VillageState, b: Building, now: number) => stored(s, b, now) >= 1 && (b.state === 'working' || isRipe(b, now));
/** 가득 찼나 */
export const isFull = (s: VillageState, b: Building, now: number) => b.state === 'done' && !!BUILDING[b.type].product && now - accStart(b) >= capSec(s) * 1000;

/** 쌓인 양을 건물에 적어 둔다 (생산량이 바뀌기 직전에 부른다) */
function bank(s: VillageState, b: Building | null, now: number) {
  if (!b || b.state !== 'done' || !BUILDING[b.type].product) return;
  const a = accrued(s, b, now);
  // 적어 둔 양이 없으면 쌓기 시작한 시각은 뜻이 없다 (accStart 가 보지 않는다) — 서버 JSON 과 같은 모양으로 0
  b.accFrom = a.units > 0 ? accStart(b) : 0;
  b.banked = a.units;
  b.collectedAt = a.next;
}
function bankAll(s: VillageState, now: number) {
  for (const b of s.buildings) bank(s, b, now);
}

/** 장터: 오늘 그 자원 100개의 값 · n개를 팔면 받는 엽전 (돼지가 있으면 더) · 하루 한도 (말이 있으면 더) · 오늘 더 벌 수 있는 엽전 */
export const priceOf = (s: VillageState, res: ResId, now: number) => sellCoins(s, res, 100, now);
export function sellCoins(s: VillageState, res: ResId, n: number, now: number): number {
  const p = PRICES.find((v) => v.res === res);
  if (!p) return 0;
  const day = kstDay(now);
  const v = Math.floor((n * p.base * pricePct(day, p.idx) * (100 + residentPct(s, 'pig'))) / 1000000);
  // 오늘의 인기 특산품 (163): + popular_pct %
  return popularOf(day) === res ? Math.floor((v * (100 + CONST.popular_pct)) / 100) : v;
}
export const market = (s: VillageState) => s.buildings.find((b) => b.type === 'market' && b.state === 'done') ?? null;
export function marketLimit(s: VillageState): number {
  const m = market(s);
  return m ? Math.floor((MARKET_LIMIT[m.level - 1] * (100 + residentPct(s, 'horse'))) / 100) : 0;
}
/** 과일·물고기 한도를 쓰는 자원인가 (SIDE_MARKET) */
export const sideMarket = (res: ResId | '') => (SIDE_MARKET as readonly string[]).includes(res);
/** 그 자원을 팔 때 쓰는 하루 한도: 과일·물고기는 장터 한도의 side_market_pct %, 나머지는 장터 한도 */
export const limitOf = (s: VillageState, res: ResId) => (sideMarket(res) ? Math.floor((marketLimit(s) * CONST.side_market_pct) / 100) : marketLimit(s));
/** 오늘 그 한도로 번 엽전 */
export const soldToday = (s: VillageState, now: number, res: ResId) =>
  s.profile.marketDay === kstDay(now) ? (sideMarket(res) ? s.profile.marketSideSold : s.profile.marketSold) : 0;
/** 오늘 그 자원으로 더 벌 수 있는 엽전 (자원을 주지 않으면 일반 한도) */
export const sellLeft = (s: VillageState, now: number, res: ResId = 'rice') => Math.max(0, limitOf(s, res) - soldToday(s, now, res));

/**
 * 번영도 (PRD 11장) = 건물 레벨 합 + 장식물 · 특별 건물 · 기념물의 번영도 점수 + 주민 친밀도 + 받은 칭찬.
 * 땅에 놓여 있고 다 지어진 것만 센다 (짓는 중 · 보관함은 빼고).
 */
export function prosperityOf(s: VillageState): number {
  let n = 0;
  for (const b of s.buildings) {
    if (!standing(b)) continue;
    const d = BUILDING[b.type];
    if (d.kind === 'main' || d.kind === 'special') n += b.level;
    n += d.points + (b.type === 'jisin' ? CONST.jisin_points_per * (b.level - 1) : 0);
  }
  for (const r of s.residents) n += affLevel(r.affinity) * CONST.aff_points;
  return n + s.profile.praiseCount * CONST.praise_points;
}
/** 번영도를 다시 세어 적는다 (서버는 답을 보내기 직전에 한다). 값이 바뀌면 달성 시각도 바뀐다 */
export function refresh(s: VillageState, now: number): void {
  const v = prosperityOf(s);
  if (v !== s.profile.prosperity) {
    s.profile.prosperity = v;
    s.profile.prosperityAt = now;
  }
}
/** 오늘 더 칭찬할 수 있는 횟수 */
export const praiseLeft = (s: VillageState, now: number) => CONST.praise_per_day - (s.profile.praisedDay === kstDay(now) ? s.profile.praised.length : 0);

/** 지금 목표와 진행 */
export function goalStatus(s: VillageState): { def: GoalDef; have: number; done: boolean } | null {
  const def = GOALS[s.profile.goal];
  if (!def) return null;
  let have = 0;
  if (def.kind === 'build') have = s.buildings.filter((b) => b.type === def.type && b.state !== 'building').length;
  else if (def.kind === 'upgrade') have = Math.max(0, ...s.buildings.filter((b) => b.type === def.type && b.state !== 'building').map((b) => b.level));
  else if (def.kind === 'deco') have = s.buildings.filter((b) => BUILDING[b.type].kind === 'deco' && !isProp(b.type)).length;
  else if (def.kind === 'resident') have = s.residents.length;
  else if (def.kind === 'level') have = s.profile.level;
  else have = s.profile.goalProgress;
  return { def, have: Math.min(have, def.n), done: have >= def.n };
}

/** 주민 부탁 하나를 정한다 (번호 · 마을 레벨 · 이사 온 주민으로 정해진다). bonus: 고양이의 보너스 % (엽전 · 경험치에 더한다) */
/** 마을이 지금 만들 수 있는 것인가 (그 레시피의 건물이 서 있다: 된장 · 과일청 → 장독대 …) */
/** 물고기는 서 있는 호수가 있어야 낚을 수 있다 (8×8 마을에는 호수 자리가 없다) */
export const canMakeRes = (s: VillageState, res: ResId) =>
  res === 'fish' ? s.buildings.some((b) => b.type === 'lake' && standing(b)) : s.buildings.some((b) => standing(b) && recipesOf(b.type).some((r) => r.out === res));

/** canMake: 좋아하는 특산품 부탁 · 물고기 부탁은 마을이 만들(낚을) 수 있는 것만 — 아니면 보통 부탁으로 (163 검토) */
/** 사당이 서 있으면 부탁 친밀도 + 이 % (레벨마다 shrine_pct_per 더), 없으면 0 */
export function shrinePct(s: VillageState): number {
  const b = s.buildings.find((v) => v.type === 'shrine' && standing(v));
  return b ? REQ.shrine_pct + REQ.shrine_pct_per * (b.level - 1) : 0;
}
/** 주민 집 업그레이드: 서 있는 집들의 (레벨 − 1) 합 × house_coin_pct, 최대 house_coin_max — 새 부탁의 엽전 보상에 더한다 */
export function houseCoinPct(s: VillageState): number {
  const ups = s.buildings.reduce((n, b) => n + (b.type === 'house' && standing(b) ? b.level - 1 : 0), 0);
  return Math.min(REQ.house_coin_max, ups * REQ.house_coin_pct);
}

/** coinPct: 엽전에만 더하는 % (주민 집 업그레이드) */
export function makeAsk(seq: number, level: number, residents: ResidentId[], bonus = 0, canMake: (res: ResId) => boolean = () => true, coinPct = 0): Omit<Ask, 'slot' | 'state' | 'readyAt'> {
  const pool = ASKS.filter((a) => a.from <= level);
  const resident = residents[mix(seq, 1) % residents.length];
  let a = pool[mix(seq, 2) % pool.length];
  const can = (x: (typeof ASKS)[number]) => (x.fav ? canMake(SPEC_FAV[resident]) : x.res !== 'fish' || canMake('fish'));
  if (!can(a)) {
    const plain = pool.filter((x) => !x.fav && can(x));
    a = plain[mix(seq, 8) % plain.length];
  }
  const n = Math.max(1, Math.floor((a.base * (2 + (mix(seq, 3) % 4)) * (20 + level * a.grow)) / 20));
  // 좋아하는 특산품 부탁 (163): 그 주민이 좋아하는 것, 값어치는 그 특산품의 장터 기준 값
  const res: ResId = a.fav ? SPEC_FAV[resident] : a.res;
  const v = Math.floor((n * (a.fav ? (PRICES.find((x) => x.res === res)?.base ?? 4000) : a.worth)) / 100);
  // 과일 부탁: 반쯤은 그 주민이 좋아하는 과일, 아니면 아무 과일. 좋아하는 과일이면 친밀도 FAV_PCT % 더 (값은 부탁에 적어 둔다)
  const item = a.res === 'fruit' ? (mix(seq, 6) % 100 < FAV_CHANCE ? RESIDENT[resident].fruit : FRUIT_IDS[mix(seq, 7) % FRUIT_IDS.length]) : '';
  const aff = 2 + (mix(seq, 4) % 3);
  return {
    resident, res, n,
    coin: Math.floor(((Math.floor((v * 3) / 2) + 10) * (100 + bonus + coinPct)) / 100),
    exp: Math.floor(((Math.floor((v * CONST.req_exp_pct) / 100) + 5 + level * 2) * (100 + bonus)) / 100),
    aff: isFavAsk({ resident, res, item }) ? Math.floor((aff * (100 + FAV_PCT)) / 100) : aff,
    item,
  };
}

/** 좋아하는 것 부탁인가 (과일: 그 주민이 좋아하는 과일 · 물고기: 야옹이 · 특산품: 그 주민이 좋아하는 특산품 — 163 전의 된장 부탁도 스르르 · 꼬꼬댁이면) */
export function isFavAsk(q: Pick<Ask, 'resident' | 'res' | 'item'>): boolean {
  if (q.resident === '') return false;
  return (q.res === 'fruit' && q.item === RESIDENT[q.resident].fruit) || (q.res === 'fish' && q.resident === FISH_LOVER) || (q.res !== '' && q.res === SPEC_FAV[q.resident]);
}

/** 오늘의 할 일 셋을 정한다 (날짜 · 마을 레벨로 정해진다) */
export function makeDaily(day: number, level: number): DailyTask[] {
  const pool = TASKS.filter((t) => t.from <= level);
  const start = mix(day, 5) % pool.length;
  const need = LEVEL_EXP[Math.min(level, LEVEL_EXP.length) - 1];
  return [0, 1, 2].map((i) => {
    const t = pool[(start + i) % pool.length];
    return { slot: i, task: t.task, n: t.base + t.per * level, progress: 0, claimed: false, coin: 20 + level * 5, exp: Math.floor((need * CONST.daily_exp_pct) / 100) + 10 };
  });
}
/** 오늘의 할 일을 다 끝냈을 때의 추가 보상 */
export function dailyBonus(level: number): { coin: number; exp: number } {
  const need = LEVEL_EXP[Math.min(level, LEVEL_EXP.length) - 1];
  return { coin: 50 + level * 10, exp: Math.floor((need * CONST.daily_exp_pct * 2) / 100) + 20 };
}

// ───────────────────────── 상태 바꾸기 (모두 s 를 직접 고친다: 부르는 쪽이 사본을 넘긴다) ─────────────────────────

export function newVillage(now: number, hallId = 'hall'): VillageState {
  return {
    profile: {
      name: '', level: 1, exp: 0, resources: { ...START_RES }, landStage: 0, prosperity: 0, prosperityAt: now, praiseCount: 0, praisedDay: 0, praised: [], goal: 0, goalProgress: 0, marketDay: 0, marketSold: 0, marketSideSold: 0,
      feastFrom: 0, feastUntil: 0, feastPct: 0, reqSeq: 0, dailyDay: 0, dailyBonusDay: 0, roosterDay: 0,
      seoriDay: 0, seoriDone: [], seoriWins: 0, raidDay: 0, raidN: 0, news: [],
      fishN: CONST.fish_energy, fishAt: 0, fishDex: [], fishCast: null, specDex: [], fun: newFun(),
    },
    nickname: '',
    buildings: [{ id: hallId, type: 'hall', level: 1, x: HALL_AT.x, y: HALL_AT.y, state: 'done', finishAt: null, startAt: null, collectedAt: now, jobN: 0, banked: 0, accFrom: 0 }],
    sia: 0,
    catOwned: false,
    residents: [],
    requests: [],
    daily: [],
    monuments: [],
    admin: false,
  };
}

/** 경험치를 더하고 오른 레벨 수를 돌려준다 */
export function addExp(p: Profile, n: number): number {
  let ups = 0;
  p.exp += Math.max(0, Math.floor(n));
  while (p.level < CONST.max_level && p.exp >= LEVEL_EXP[p.level - 1]) {
    p.exp -= LEVEL_EXP[p.level - 1];
    p.level++;
    ups++;
  }
  if (p.level >= CONST.max_level) p.exp = 0;
  return ups;
}

/** 한 일을 센다: 지금 마을 목표가 그 종류를 세고 있으면 그 횟수에, 오늘의 할 일에 그 종류가 있으면 거기에 */
function progress(s: VillageState, kind: string, type: BuildingType | '', n: number) {
  if (n <= 0) return;
  const g = GOALS[s.profile.goal];
  if (g && COUNTED.includes(g.kind) && g.kind === kind && (g.type === '' || g.type === type)) s.profile.goalProgress += n;
  for (const t of s.daily) if (t.task === kind && !t.claimed) t.progress = Math.min(t.n, t.progress + n);
}

/**
 * 서버가 모든 요청의 처음에 하는 일:
 *   1. 끝난 짓기 · 업그레이드를 마무리한다 (경험치. 생산은 끝난 시각부터)
 *   2. 마을 레벨이 되고 빈 주민 집이 있으면 주민이 순서대로 이사 온다
 *   3. 기다리던 부탁 칸에 새 부탁을 넣는다
 *   4. 날이 바뀌었으면 오늘의 할 일을 새로 정한다
 */
export function settle(s: VillageState, now: number): void {
  // 낚시 기력을 지금까지의 최대로 적어 둔다 (가득이면 시계를 지금으로) — 이번에 호수가 다 지어지거나 놓이고 치워져 최대가 바뀌어도 그 뒤부터 새로 찬다
  fishBank(s, now);
  const due = s.buildings
    .filter((b) => (b.state === 'building' || b.state === 'upgrading') && b.finishAt !== null && b.finishAt <= now)
    .sort((a, b) => a.finishAt! - b.finishAt!);
  for (const b of due) {
    // 정자가 다 지어지거나 레벨이 오르면 다 된 시각까지 쌓인 양을 먼저 적어 둔다 (그 뒤로는 새 보너스로 쌓인다. SQL 099 _village_settle)
    if (b.type === 'pavilion') bankAll(s, b.finishAt!);
    if (b.state === 'building') addExp(s.profile, BUILDING[b.type].buildExp);
    else {
      addExp(s.profile, upgradeExp(b.type, b.level));
      b.level++;
    }
    // 생산은 다 지은 순간부터 쌓인다
    b.collectedAt = b.finishAt!;
    b.state = 'done';
    b.finishAt = null;
    b.startAt = null;
  }
  // 이사: 순서대로, 마을 레벨이 되고(고양이는 샀고) 빈 집이 있을 때
  const houses = s.buildings.filter((b) => b.type === 'house' && standing(b)).length;
  for (const d of RESIDENTS) {
    if (residentOf(s, d.id)) continue;
    if (d.buy ? !s.catOwned : s.profile.level < d.level) continue;
    if (houses <= s.residents.length) break;
    // 개가 오면 쌓아 두는 시간이 늘어난다: 지난 몫은 예전 시간(12시간)으로 먼저 적어 둔다
    if (d.id === 'dog') bankAll(s, now);
    s.residents.push({ id: d.id, affinity: 0, building: null, gifted: false });
  }
  // 서버처럼 순서대로 (고양이가 먼저 이사 와도 끝에)
  s.residents.sort((a, b) => RESIDENTS.findIndex((d) => d.id === a.id) - RESIDENTS.findIndex((d) => d.id === b.id));
  // 부탁: 주민이 있으면 칸 셋. 기다림이 끝난 칸에 새 부탁
  if (s.residents.length > 0) {
    for (let i = s.requests.length; i < REQ.slots; i++) s.requests.push({ slot: i, state: 'wait', readyAt: now, resident: '', res: '', n: 0, coin: 0, exp: 0, aff: 0, item: '' });
    const ids = s.residents.map((r) => r.id);
    const bonus = residentPct(s, 'cat');
    for (const q of s.requests) {
      if (q.state !== 'wait' || q.readyAt > now) continue;
      Object.assign(q, makeAsk(++s.profile.reqSeq, s.profile.level, ids, bonus, (res) => canMakeRes(s, res), houseCoinPct(s)), { state: 'open', readyAt: 0 });
    }
  }
  // 오늘의 할 일
  const day = kstDay(now);
  if (s.profile.dailyDay !== day) {
    s.daily = makeDaily(day, s.profile.level);
    s.profile.dailyDay = day;
  }
  funTick(s, now);
}

/** 마을 일: 손님과 다툼이 오고 떠나고, 지난 되갚기를 지우고, 달이 바뀌면 축제를 넘긴다 (무엇이 올지는 그때의 시각으로 정해진다) */
function funTick(s: VillageState, now: number): void {
  const f = s.profile.fun;
  const n = Math.floor(now / 1000) % 1000003;
  if (f.guest && now >= f.guest.until) {
    f.guestNext = f.guest.until + FUN.guest_miss_gap;
    f.guest = null;
  }
  if (!f.guest && now >= f.guestNext && s.profile.level >= FUN.guest_level) {
    const can = GUESTS.filter((g) => s.profile.level >= g.level);
    // 아직 못 만난 손님이 있으면 절반은 그 가운데서
    const fresh = can.filter((g) => !f.met.includes(g.id));
    const from = fresh.length > 0 && mix(n, 61) % 2 === 0 ? fresh : can;
    f.guest = { id: from[mix(n, 62) % from.length].id, until: now + FUN.guest_stay };
  }
  if (f.quarrel && now >= f.quarrel.until) {
    f.quarrelNext = f.quarrel.until;
    f.quarrel = null;
  }
  if (!f.quarrel && now >= f.quarrelNext && s.profile.level >= FUN.quarrel_level && s.residents.length >= 2) {
    const a = mix(n, 63) % s.residents.length;
    const b = (a + 1 + (mix(n, 64) % (s.residents.length - 1))) % s.residents.length;
    f.quarrel = { a: s.residents[a].id, b: s.residents[b].id, k: mix(n, 65) % QUARRELS.length, until: now + FUN.quarrel_stay };
  }
  f.grudges = f.grudges.filter((g) => g.until > now);
  const m = festMonth(now);
  if (f.fest.id !== m) {
    f.festOld = f.fest.id === prevMonth(m) ? f.fest : { id: prevMonth(m), gave: 0, got: 0 };
    f.fest = { id: m, gave: 0, got: 0 };
  }
}

function pay(p: Profile, c: Cost) {
  if (!canPay(p, c)) fail('not enough');
  for (const k of COST_KEYS) p.resources[k] -= c[k];
}

export function build(s: VillageState, type: string, x: number, y: number, now: number, id: string): Building {
  settle(s, now);
  if (!isBuildingType(type)) return fail('bad type');
  const d = BUILDING[type];
  const have = countOf(s, type);
  // 소품은 모두 합쳐 PROP_TOTAL 개까지 (관리자는 제한 없음)
  if (!s.admin && isProp(type) && propLeft(s) <= 0) fail('prop limit');
  // 아직 하나도 못 가지는 것은 'locked', 지금 레벨의 개수를 다 가졌으면 'limit' (관리자는 마을 회관만)
  if (!canHaveMore(s, type)) fail(have === 0 ? 'locked' : 'limit');
  // 기간 한정(귤 상자 = 12월)은 서버 날짜로 (관리자는 언제나)
  if (!s.admin && !inSeason(type, now)) fail('out of season');
  // 덕장은 호수가 있어야 (서 있는 것)
  const need = NEEDS[type];
  if (need && !s.admin && !s.buildings.some((b) => b.type === need && standing(b))) fail(`need ${need}`);
  if (d.buildSec > 0 && !slotFree(s)) fail('no slot');
  const why = placeError(s, type, x, y);
  if (why) fail(why);
  // 관리자는 아무 값도 내지 않는다
  const cost = payOf(s, nextCost(s, type));
  if (!canPay(s.profile, cost)) fail('not enough');
  // 특별 건물은 일반 자원과 함께 해피코인을 낸다
  const sia = siaOf(s, d.sia);
  if (sia > s.sia) fail('not enough coin');
  pay(s.profile, cost);
  s.sia -= sia;
  const b: Building = { id, type, level: 1, x, y, state: 'building', finishAt: now + buildSec(s, type) * 1000, startAt: now, collectedAt: now, jobN: 0, banked: 0, accFrom: 0 };
  s.buildings.push(b);
  // 오늘의 할 일 '짓기'는 장식물을 세지 않는다 — 더 지을 것도 올릴 것도 없는 다 키운 마을만 장식물도 센다 (12-07 검사)
  if (d.buildSec > 0 || nothingToBuild(s)) progress(s, 'construct', '', 1);
  // 0초짜리(장식물 · 길)는 바로 끝난다
  settle(s, now);
  return b;
}

export function move(s: VillageState, id: string, x: number, y: number, now: number): void {
  settle(s, now);
  const b = s.buildings.find((v) => v.id === id) ?? fail('no building');
  if (b.state === 'stored') fail('stored');
  const why = placeError(s, b.type, x, y, id);
  if (why) fail(why);
  // 정자를 옮기면 모든 생산 건물의, 생산 건물을 옮기면 그 건물의 쌓인 양을 먼저 적어 둔다 (보너스가 바뀌므로)
  if (b.type === 'pavilion') bankAll(s, now);
  else bank(s, b, now);
  b.x = x;
  b.y = y;
}

/**
 * 건물 하나를 거둔다 → have 쌓여 있던 양 · got 창고에 들어간 양.
 * 건물은 비워진다: 창고에 들어가는 만큼만 담고 넘친 것은 버린다 (경험치는 쌓여 있던 양으로 준다 —
 * 창고가 가득 차도 수확 경험치가 끊기지 않아야 마을이 멈추지 않는다).
 * bonus: 닭의 첫 수확 보너스 (%. 생산 건물에만)
 */
function collect(s: VillageState, b: Building, now: number, cap: number, bonus = 0): { have: number; got: number; res: ResId | null; job: boolean } {
  const none = { have: 0, got: 0, res: null, job: false };
  const room = (res: ResId) => (CAPPED.includes(res) ? cap - s.profile.resources[res] : Infinity);
  if (b.state === 'working') {
    // 가공: 묶음이 다 끝나야 거둔다
    const r = recipeAt(b);
    if (!r || b.finishAt === null || b.finishAt > now) return none;
    const have = b.jobN;
    const got = Math.max(0, Math.min(have, room(r.out)));
    s.profile.resources[r.out] += got;
    // 특산품 도감: 처음 거둔 특산품 (SPECIALTIES 순서로)
    if (have > 0 && isSpecialty(r.out) && !s.profile.specDex.includes(r.out)) {
      const dex = [...s.profile.specDex, r.out];
      s.profile.specDex = SPECIALTIES.filter((x) => dex.includes(x));
    }
    b.state = 'done';
    b.finishAt = null;
    b.startAt = null;
    b.jobN = 0;
    b.collectedAt = now;
    return { have, got, res: r.out, job: true };
  }
  const res = BUILDING[b.type].product;
  if (!res || b.state !== 'done') return none;
  // 익지 않은 수박밭은 거두지 않는다 — 수확뿐 아니라 업그레이드 · 보관(먼저 거두기)도 (보관 → 다시 놓기로 익는 시간을 건너뛰지 못하게)
  if (!isRipe(b, now)) return none;
  const a = accrued(s, b, now);
  if (a.units <= 0) return none;
  const have = a.units + Math.floor((a.units * bonus) / 100);
  const got = Math.max(0, Math.min(have, room(res)));
  s.profile.resources[res] += got;
  // 거둔 만큼의 시간만 쓴다 (1개가 되다 만 시간은 남는다). 쌓기 시작한 시각은 지운다
  b.banked = 0;
  b.accFrom = 0;
  b.collectedAt = a.next;
  return { have, got, res, job: false };
}

export interface HarvestResult {
  /** 건물별로 창고에 들어간 양 (거둔 건물은 0 이어도 들어 있다) */
  per: Record<string, number>;
  gained: Partial<Record<ResId, number>>;
  exp: number;
  /** 창고가 가득 차서 버린 양 (0 이면 다 담았다) */
  lost: number;
  /** 닭의 첫 수확 보너스 (%. 받지 않았으면 0) */
  rooster: number;
  /** 특산품 도감을 다 채워 받은 장식물(명인의 장터 가판)의 id (없으면 null) */
  master: string | null;
}

/** 같은 종류 가운데 예전 최대 개수(FREE_N)를 넘는 것인가 (지은 차례 = s.buildings 의 차례) */
export function isExtra(s: VillageState, b: Building): boolean {
  const free = FREE_N[b.type];
  if (free === undefined) return false;
  let i = 0;
  for (const v of s.buildings) {
    if (v === b) return i >= free;
    if (v.type === b.type) i++;
  }
  return false;
}

/** 특산품 도감을 다 채웠나 (칭호 MASTER_TITLE) */
export const isMaster = (dexN: number) => dexN >= SPECIALTIES.length;

export function harvest(s: VillageState, ids: string[], now: number, newId?: () => string): HarvestResult {
  settle(s, now);
  if (ids.length === 0 || ids.length > CONST.harvest_max) fail('bad request');
  const cap = storageCap(s);
  const day = kstDay(now);
  // 닭: 그날의 첫 수확에 보너스
  const bonus = s.profile.roosterDay !== day ? residentPct(s, 'rooster') : 0;
  const out: HarvestResult = { per: {}, gained: {}, exp: 0, lost: 0, rooster: 0, master: null };
  let total = 0;
  let jobExp = 0;
  let count = 0;
  for (const id of [...new Set(ids)]) {
    const b = s.buildings.find((v) => v.id === id);
    if (!b) continue;
    // 익지 않은 수박밭은 거두지 않는다 (쌓인 것은 그대로)
    if (b.state === 'done' && !isRipe(b, now)) continue;
    const { have, got, res, job } = collect(s, b, now, cap, bonus);
    if (have <= 0 || !res) continue;
    out.per[id] = got;
    if (got > 0) out.gained[res] = (out.gained[res] ?? 0) + got;
    out.lost += have - got;
    if (job) {
      jobExp += have * recipeAt(b)!.exp;
      progress(s, 'craft', b.type, have);
    } else {
      // 예전 최대 개수(FREE_N)를 넘는 생산 건물은 경험치를 CONST.extra_exp_pct % 만 (163: 땅을 넓혀 많이 지은 마을이 너무 빨라지지 않게)
      total += have * (isExtra(s, b) ? CONST.extra_exp_pct : 100);
      count++;
    }
    progress(s, 'harvest', '', 1);
  }
  // 생산 건물을 하나라도 거뒀을 때만 그날의 보너스를 쓴 것으로 친다 (가공만 거둔 것은 아니다)
  if (bonus > 0 && count > 0) {
    s.profile.roosterDay = day;
    out.rooster = bonus;
  }
  out.exp = Math.floor(total / (100 * CONST.harvest_exp_div)) + jobExp;
  addExp(s.profile, out.exp);
  // 특산품 도감을 다 채웠으면 명인의 장터 가판 (하나만 — 가진 적이 없을 때)
  if (newId && isMaster(s.profile.specDex.length) && !s.buildings.some((b) => b.type === 'prize_stall')) {
    const id = newId();
    s.buildings.push({ id, type: 'prize_stall', level: 1, x: 0, y: 0, state: 'stored', finishAt: null, startAt: null, collectedAt: now, jobN: 0, banked: 0, accFrom: 0 });
    out.master = id;
  }
  return out;
}

/** 숯으로 낼 수 있는 업그레이드인가 (가마터 · 한과방 · 양조장을 레벨 charcoal_from 이상으로) — 낼 수 있는 숯의 수 (엽전 몫까지, 가진 만큼) */
export function charcoalFor(s: VillageState, b: Building): number {
  if (s.admin || !CHARCOAL_PAY.includes(b.type) || b.level + 1 < CONST.charcoal_from) return 0;
  return Math.max(0, Math.min(s.profile.resources.charcoal, Math.floor(upCost(s, b).coin / CONST.charcoal_coin)));
}

export function upgrade(s: VillageState, id: string, now: number, useCharcoal = false): void {
  settle(s, now);
  const b = s.buildings.find((v) => v.id === id) ?? fail('no building');
  if (!upgradable(b.type)) fail('no upgrade');
  if (b.state !== 'done') fail('busy');
  if (b.level >= CONST.building_max_level) fail('max level');
  const gate = upgradeGate(s, b);
  if (gate) fail(gate);
  if (!slotFree(s)) fail('no slot');
  const c0 = payOf(s, upCost(s, b));
  // 숯으로 엽전 일부를 (163): 숯 1개 = 엽전 charcoal_coin 닢
  const coal = useCharcoal ? charcoalFor(s, b) : 0;
  const c = { ...c0, coin: c0.coin - coal * CONST.charcoal_coin };
  if (!canPay(s.profile, c)) fail('not enough');
  // 쌓여 있던 것은 먼저 거둔다 (창고에 들어가는 만큼, 넘친 것은 버린다. 경험치·목표 횟수는 없다)
  collect(s, b, now, storageCap(s));
  // 덜 익은 것(잔치 때 쌓아 둔 몫까지)은 버린다 — collect 는 덜 익었으면 아무것도 안 지우고 돌아온다
  b.banked = 0;
  b.accFrom = 0;
  pay(s.profile, c);
  s.profile.resources.charcoal -= coal;
  const sec = upgradeSec(s, b.type, b.level);
  b.state = 'upgrading';
  b.startAt = now;
  b.finishAt = now + sec * 1000;
  progress(s, 'construct', '', 1);
}

/**
 * 가공 시작: 재료를 내고 n개를 만든다 (다 끝나면 수확으로 거둔다).
 * recipe: 레시피가 여럿인 건물(장독대)에서 고른 것 — 건물에 저장되어 다음에도 그대로다. 안 주면 건물에 저장된 것 (없으면 첫 레시피)
 */
export function craft(s: VillageState, id: string, n: number, now: number, recipe?: string | null): void {
  settle(s, now);
  const b = s.buildings.find((v) => v.id === id) ?? fail('no building');
  if (!recipeOf(b.type)) fail('no recipe');
  if (recipe != null && !isRecipe(b.type, recipe)) fail('bad recipe');
  if (b.state !== 'done') fail('busy');
  const pick = recipe ?? b.recipe;
  const r = recipeOf(b.type, pick)!;
  if (!Number.isInteger(n) || n < 1 || n > batchMax(b.type, b.level, r.id)) fail('bad count');
  // 관리자는 재료를 내지 않는다 (063)
  const need = (res: ResId) => (s.admin ? 0 : (r.in1 === res ? r.n1 * n : 0) + (r.in2 === res ? r.n2 * n : 0));
  for (const k of RES_IDS) if (s.profile.resources[k] < need(k)) fail('not enough');
  for (const k of RES_IDS) s.profile.resources[k] -= need(k);
  // 레시피가 여럿인 건물만 고른 것을 적는다 (방앗간은 하나라 적지 않는다)
  if (recipesOf(b.type).length > 1) b.recipe = r.id;
  const unit = unitSec(s, b);
  b.state = 'working';
  b.jobN = n;
  b.startAt = now;
  b.finishAt = now + n * unit * 1000;
}

/** 장터에서 팔기 → 받은 엽전. 시세는 서버 날짜로 정해지고, 하루에 벌 수 있는 엽전에 한도가 있다 */
export function sell(s: VillageState, res: string, n: number, now: number): number {
  settle(s, now);
  if (!market(s)) fail('no market');
  const price = PRICES.find((v) => v.res === res) ?? fail('bad resource');
  if (!Number.isInteger(n) || n < 1 || n > 1000000) fail('bad count');
  const p = s.profile;
  // 관리자는 판 자원이 줄지 않고 하루 한도가 없다 (엽전은 받는다. 063)
  if (!s.admin && p.resources[price.res] < n) fail('not enough');
  const day = kstDay(now);
  // 과일·물고기는 따로 센 한도 (그날 장터 한도의 side_market_pct %)
  const side = sideMarket(price.res);
  const sold = soldToday(s, now, price.res);
  const coins = sellCoins(s, price.res, n, now);
  if (coins < 1) fail('too few');
  if (!s.admin && sold + coins > limitOf(s, price.res)) fail('sell limit');
  if (!s.admin) p.resources[price.res] -= n;
  p.resources.coin += coins;
  // 날이 바뀌었으면 두 한도 모두 0 부터
  if (p.marketDay !== day) {
    p.marketSold = 0;
    p.marketSideSold = 0;
  }
  p.marketDay = day;
  if (side) p.marketSideSold = Math.min(sold + coins, 2e9);
  else p.marketSold = Math.min(sold + coins, 2e9);
  progress(s, 'sell', '', coins);
  return coins;
}

/** 보관함에 넣기 (마을 회관은 안 된다. 쌓여 있던 것은 먼저 거둔다. 거기서 일하던 주민은 쉰다) */
export function store(s: VillageState, id: string, now: number): void {
  settle(s, now);
  const b = s.buildings.find((v) => v.id === id) ?? fail('no building');
  if (b.type === 'hall') fail('cannot store');
  if (b.state !== 'done') fail(b.state === 'stored' ? 'stored' : 'busy');
  if (b.type === 'pavilion') bankAll(s, now);
  collect(s, b, now, storageCap(s));
  b.state = 'stored';
  b.banked = 0;
  b.accFrom = 0;
  // 보관함의 건물은 자리가 없다 (서버는 x · y 를 비우고 0 으로 보낸다)
  b.x = 0;
  b.y = 0;
  for (const r of s.residents) if (r.building === b.id) r.building = null;
}

/** 방향을 고를 수 있는 것 (장식만): 돌담은 0 ~ 2, 다른 장식은 0 · 1 (좌우 뒤집기). 아니면 0 */
export const dirMax = (type: BuildingType): number => (type === 'stonewall' ? 2 : BUILDING[type].kind === 'deco' ? 1 : 0);

/** 장식 방향 바꾸기 (SQL 130 village_turn 에서 온 행동): 보관함에 있지 않은 장식만. 돌담은 가로 · 세로, 다른 장식은 좌우 */
export function turn(s: VillageState, id: string, dir: WallDir, now: number): void {
  settle(s, now);
  if (![0, 1, 2].includes(dir)) fail('bad dir');
  const b = s.buildings.find((v) => v.id === id) ?? fail('no building');
  const max = dirMax(b.type);
  if (max === 0) fail('cannot turn');
  if (dir > max) fail('bad dir');
  if (b.state === 'stored') fail('stored');
  if (dir) b.dir = dir;
  else delete b.dir;
}

/** 보관함에서 꺼내 놓기 (생산은 놓은 순간부터 다시 쌓인다) */
export function place(s: VillageState, id: string, x: number, y: number, now: number): void {
  settle(s, now);
  const b = s.buildings.find((v) => v.id === id) ?? fail('no building');
  if (b.state !== 'stored') fail('not stored');
  const why = placeError(s, b.type, x, y, id);
  if (why) fail(why);
  if (b.type === 'pavilion') bankAll(s, now);
  b.x = x;
  b.y = y;
  b.state = 'done';
  b.collectedAt = now;
  b.banked = 0;
  b.accFrom = 0;
}

/** 땅 넓히기: 해피코인과 마을 레벨 조건. 건물 좌표는 그대로다 */
export function expand(s: VillageState, now: number): void {
  settle(s, now);
  const stage = s.profile.landStage;
  if (stage >= LAND_SIZES.length - 1) fail('max land');
  if (!landOpen(s)) fail('village level');
  const price = siaOf(s, LAND_PRICE[stage]);
  if (s.sia < price) fail('not enough coin');
  s.sia -= price;
  s.profile.landStage = stage + 1;
}

/**
 * 고양이 사기 결과 (071 buy_character 의 답과 같은 모양. login · error · network 는 서버 연결에서만).
 * network = 시간 초과 · 통신 끊김으로 답을 못 받았고, 다시 읽은 마을에서도 산 것이 보이지 않았다 (서버에서는 샀을 수도 있다)
 */
export interface CatBuy {
  ok: boolean;
  reason?: 'owned' | 'coin' | 'condition' | 'login' | 'error' | 'network';
  have?: number;
  need?: number;
  siaCoins?: number;
  price?: number;
}
/** 고양이를 살 수 있는 조건을 넘었나: 땅 CAT_LAND_STAGE 단계 (SQL _cat_progress_village) */
export const catProgress = (s: VillageState) => ({ have: s.profile.landStage, need: CAT_LAND_STAGE });
/**
 * 고양이 사기 (테스트 모드용. 서버는 071 buy_character('village', 'cat')): 이미 샀으면 owned · 조건 미달 condition (코인 그대로) · 코인 부족 coin.
 * 산 뒤 빈 집이 있으면 바로 이사 온다 (settle)
 */
export function buyCat(s: VillageState, now: number): CatBuy {
  settle(s, now);
  const pr = catProgress(s);
  if (s.catOwned) return { ok: false, reason: 'owned', siaCoins: s.sia, price: CAT_PRICE };
  if (pr.have < pr.need) return { ok: false, reason: 'condition', ...pr, siaCoins: s.sia, price: CAT_PRICE };
  if (s.sia < CAT_PRICE) return { ok: false, reason: 'coin', siaCoins: s.sia, price: CAT_PRICE };
  s.sia -= CAT_PRICE;
  s.catOwned = true;
  settle(s, now);
  return { ok: true, siaCoins: s.sia, price: CAT_PRICE };
}

/** 관리자의 마을: 마을 레벨은 최고(경험치 0), 땅은 끝까지 (SQL village_state). 바뀌었으면 true */
export function adminBoost(s: VillageState): boolean {
  if (!s.admin) return false;
  const p = s.profile;
  const top = LAND_SIZES.length - 1;
  if (p.level === CONST.max_level && p.exp === 0 && p.landStage === top) return false;
  p.level = CONST.max_level;
  p.exp = 0;
  p.landStage = top;
  return true;
}

/**
 * 관리자의 기념물 (SQL 099 village_state): 아직 열지 않은 기념물을 모두 열고 보관함에 넣는다. 이미 열린 것은 그대로 (두 번 불러도 같은 것이 또 생기지 않는다).
 * → 이번에 열린 기념물. 일반 사용자는 아무것도 바뀌지 않는다
 */
export function adminMonuments(s: VillageState, now: number, idFor: (type: BuildingType) => string): Building[] {
  if (!s.admin) return [];
  const all = Object.fromEntries(MONUMENTS.map((m) => [m.stat, Number.MAX_SAFE_INTEGER])) as Partial<GameStats>;
  return grantMonuments(s, all, now, idFor);
}

/**
 * 관리자: 내 마을을 주어진 모양(전시 마을, data/showcase.ts 의 makeShowcase)으로 바꾼다 (SQL village_admin_set_state).
 *   건물 · 주민을 새로 넣는다 (id 는 idFor 로 새로. 주민의 배치는 보낸 id 로 이어 준다). 짓는 중 · 가공 중인 것은 없다 (다 지은 것 · 보관함)
 *   자리가 틀리면(땅 밖 · 겹침) · 마을 회관이 땅 위에 하나가 아니면 'bad state' 로 통째로 거절 (s 는 그대로)
 *   부탁 · 오늘의 할 일 · 잔치 · 장터 기록은 비우고 다시 정한다. 받은 칭찬 · 해피코인은 그대로, 이름은 규칙에 맞을 때만
 *   기념물: 보낸 목록 + 놓인 기념물 + 이미 열린 것
 */
export function adminSetState(s: VillageState, input: VillageState, now: number, idFor: () => string): void {
  settle(s, now);
  if (!s.admin) fail('not admin');
  const raw = (input ?? {}) as Partial<VillageState>;
  if (!Array.isArray(raw.buildings) || raw.buildings.length > 500) fail('bad state');
  const ip = (raw.profile ?? {}) as Partial<Profile>;
  const ir = (ip.resources ?? {}) as Partial<Resources>;
  const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : d);
  const next = cloneState(s);
  const p = next.profile;
  if (typeof ip.name === 'string' && ip.name.length >= 1 && ip.name.length <= CONST.name_max && NAME_RE.test(ip.name)) p.name = ip.name;
  Object.assign(p, {
    level: CONST.max_level, exp: 0, landStage: n(ip.landStage, 0, LAND_SIZES.length - 1, LAND_SIZES.length - 1), goal: n(ip.goal, 0, GOALS.length, 0), goalProgress: 0,
    marketDay: 0, marketSold: 0, marketSideSold: 0, feastFrom: 0, feastUntil: 0, feastPct: 0, dailyDay: -1, dailyBonusDay: 0, roosterDay: 0,
  });
  p.resources = Object.fromEntries(RES_IDS.map((k) => [k, n(ir[k], 0, 1e9, 0)])) as Resources;
  next.buildings = [];
  next.residents = [];
  next.requests = [];
  next.daily = [];
  const ids = new Map<string, string>();
  for (const v of raw.buildings as unknown[]) {
    const e = (v ?? {}) as Partial<Building>;
    if (typeof v !== 'object' || v === null || !isBuildingType(e.type)) return fail('bad state');
    const kept = e.state === 'stored' && e.type !== 'hall';
    const b: Building = {
      id: idFor(), type: e.type, level: upgradable(e.type) ? n(e.level, 1, CONST.building_max_level, 1) : 1, x: 0, y: 0, state: kept ? 'stored' : 'done',
      finishAt: null, startAt: null, collectedAt: now, jobN: 0, banked: 0, accFrom: 0,
    };
    if (!kept) {
      b.x = n(e.x, -1, 99, -1);
      b.y = n(e.y, -1, 99, -1);
      if (typeof e.x !== 'number' || typeof e.y !== 'number' || placeError(next, e.type, b.x, b.y)) return fail('bad state');
    }
    next.buildings.push(b);
    if (typeof e.id === 'string') ids.set(e.id, b.id);
  }
  if (next.buildings.filter((b) => b.type === 'hall').length !== 1) fail('bad state');
  for (const v of Array.isArray(raw.residents) ? raw.residents : []) {
    const e = (v ?? {}) as Partial<Resident>;
    if (!isResidentId(e.id) || residentOf(next, e.id)) continue;
    let at = typeof e.building === 'string' ? (ids.get(e.building) ?? null) : null;
    const to = at ? next.buildings.find((b) => b.id === at) : null;
    if (!to || to.type !== RESIDENT[e.id].work || to.state !== 'done') at = null;
    next.residents.push({ id: e.id, affinity: n(e.affinity, 0, 1e6, 0), building: at, gifted: e.gifted === true });
  }
  next.residents.sort((a, b) => RESIDENTS.findIndex((d) => d.id === a.id) - RESIDENTS.findIndex((d) => d.id === b.id));
  const sent = Array.isArray(raw.monuments) ? raw.monuments : [];
  next.monuments = MONUMENTS.map((m) => m.id).filter((id) => s.monuments.includes(id) || sent.includes(id) || next.buildings.some((b) => b.type === id));
  // 부탁 · 오늘의 할 일을 다시 정한다
  settle(next, now);
  Object.assign(s, next);
}

/** 잔치 열기: 떡을 내면 하루 동안 마을 전체 생산이 늘어난다 */
/**
 * 잔치 상차림에 올릴 특산품: 가진 것(하나 이상) 가운데 닿은 단계(3 · 5 · 7가지)만큼, 장터 기준 값이 싼 것부터 (163 검토: 남는 것까지 내지 않게).
 * 세 가지가 안 되면 가진 것 모두 (화면에 몇 가지 있는지 보여 주는 데만 쓴다 — feast 는 'not enough'). 관리자는 일곱 가지 모두, 내지 않는다
 */
export function tableKinds(s: VillageState): SpecialtyId[] {
  if (s.admin) return [...SPECIALTIES];
  const held = SPECIALTIES.filter((k) => s.profile.resources[k] >= 1);
  const tier = FEAST_TABLE.find((t) => held.length >= t.kinds)?.kinds ?? 0;
  if (tier === 0) return held;
  const base = (k: SpecialtyId) => PRICES.find((x) => x.res === k)?.base ?? 0;
  const pick = [...held].sort((a, b) => base(a) - base(b) || SPECIALTIES.indexOf(a) - SPECIALTIES.indexOf(b)).slice(0, tier);
  return held.filter((k) => pick.includes(k));
}

export function feast(s: VillageState, now: number, withFish = false, table = false): void {
  settle(s, now);
  const f = s.buildings.find((b) => b.type === 'feast' && b.state === 'done') ?? fail('no feast');
  const p = s.profile;
  if (now < p.feastUntil) fail('feast active');
  // 관리자는 떡을 내지 않는다 (063)
  const cake = s.admin ? 0 : CONST.feast_cake;
  // 물고기를 더 내면 보너스 + feast_fish_pct %p (163, 고를 수 있다)
  const fish = withFish && !s.admin ? CONST.feast_fish : 0;
  if (p.resources.cake < cake || p.resources.fish < fish) fail('not enough');
  // 상차림 (163): 종류별로 1개씩, 3 · 5 · 7가지 → + 5 · 10 · 15 %p. 3가지가 안 되면 'not enough'
  const kinds = table ? tableKinds(s) : [];
  if (table && tablePct(kinds.length) === 0) fail('not enough');
  // 지난 잔치의 몫까지 쌓인 양을 적어 둔 다음에 새 잔치를 연다
  bankAll(s, now);
  p.resources.cake -= cake;
  p.resources.fish -= fish;
  if (!s.admin) for (const k of kinds) p.resources[k] -= 1;
  p.feastFrom = now;
  p.feastUntil = now + CONST.feast_sec * 1000;
  p.feastPct = CONST.feast_pct + CONST.feast_pct_per * (f.level - 1) + (withFish ? CONST.feast_fish_pct : 0) + tablePct(kinds.length);
  addExp(p, CONST.feast_exp);
}

/**
 * 주민 배치: 제 일터(RESIDENT.work)인 서 있는 건물에만. buildingId 가 null 이면 쉬게 한다.
 * 생산량이 바뀌는 주민(소 · 호랑이 · 원숭이 · 양)은 그때까지 쌓인 양을 먼저 적어 둔다.
 */
export function assign(s: VillageState, residentId: string, buildingId: string | null, now: number): void {
  settle(s, now);
  if (!isResidentId(residentId)) return fail('no resident');
  const r = residentOf(s, residentId) ?? fail('no resident');
  const def = RESIDENT[residentId];
  if (def.work === '') fail('no work');
  let to: Building | null = null;
  if (buildingId !== null) {
    to = s.buildings.find((v) => v.id === buildingId) ?? fail('no building');
    if (to.type !== def.work || !standing(to)) fail('wrong building');
  }
  if (residentId === 'sheep') bankAll(s, now);
  else if (RATE_WORKERS.includes(residentId)) {
    bank(s, workplace(s, residentId), now);
    bank(s, to, now);
  }
  r.building = to ? to.id : null;
  if (to) progress(s, 'assign', '', 1);
}

/** 친밀도를 올린다. 5단계가 되면 전용 장식물이 보관함으로 들어온다 → 그 건물 (아니면 null) */
export function giveAff(s: VillageState, r: Resident, add: number, now: number, newId: () => string): Building | null {
  const before = affLevel(r.affinity);
  const after = affLevel(r.affinity + add);
  // 생산량을 올리는 주민의 단계가 오르면 그때까지 쌓인 양을 먼저 적어 둔다 (양은 정자의 둘레가 그대로라 바뀌는 것이 없다)
  if (after > before && RATE_WORKERS.includes(r.id)) bank(s, workplace(s, r.id), now);
  r.affinity += add;
  if (after < 5 || r.gifted) return null;
  r.gifted = true;
  const gift: Building = { id: newId(), type: `gift_${r.id}` as BuildingType, level: 1, x: 0, y: 0, state: 'stored', finishAt: null, startAt: null, collectedAt: now, jobN: 0, banked: 0, accFrom: 0 };
  s.buildings.push(gift);
  return gift;
}

/**
 * 부탁 들어주기: 자원을 내고 엽전 · 경험치 · 친밀도를 받는다. 그 칸은 wait_done 초 뒤에 새 부탁이 온다.
 * 친밀도가 5단계가 되면 전용 장식물이 보관함으로 들어온다 (giftId: 그 건물의 id).
 * → 선물을 받았으면 그 건물
 */
export function requestDone(s: VillageState, slot: number, now: number, giftId: string): Building | null {
  settle(s, now);
  const q = s.requests.find((v) => v.slot === slot) ?? fail('no request');
  if (q.state !== 'open' || q.res === '' || q.resident === '') return fail('no request');
  const p = s.profile;
  // 관리자는 부탁한 자원을 내지 않는다 (받는 것은 그대로. 063)
  if (!s.admin) {
    if (p.resources[q.res] < q.n) fail('not enough');
    p.resources[q.res] -= q.n;
  }
  p.resources.coin += q.coin;
  const r = residentOf(s, q.resident);
  let gift: Building | null = null;
  if (r) {
    // 사당이 서 있으면 친밀도가 더 빨리 오른다
    const pct = shrinePct(s);
    const add = pct > 0 ? Math.floor((q.aff * (100 + pct)) / 100) : q.aff;
    gift = giveAff(s, r, add, now, () => giftId);
  }
  const exp = q.exp;
  Object.assign(q, { state: 'wait', readyAt: now + REQ.wait_done * 1000, resident: '', res: '', n: 0, coin: 0, exp: 0, aff: 0, item: '' });
  progress(s, 'request', '', 1);
  addExp(p, exp);
  return gift;
}

/** 부탁 넘기기: 그 칸은 wait_skip 초 뒤에 새 부탁이 온다 */
export function requestSkip(s: VillageState, slot: number, now: number): void {
  settle(s, now);
  const q = s.requests.find((v) => v.slot === slot) ?? fail('no request');
  if (q.state !== 'open') fail('no request');
  Object.assign(q, { state: 'wait', readyAt: now + REQ.wait_skip * 1000, resident: '', res: '', n: 0, coin: 0, exp: 0, aff: 0, item: '' });
}

/** 오늘의 할 일 보상: slot 0 … 2 는 그 일, 3 은 셋을 다 끝낸 추가 보상 (하루 한 번) */
export function dailyClaim(s: VillageState, slot: number, now: number): void {
  settle(s, now);
  const p = s.profile;
  if (slot === 3) {
    if (s.daily.length < 3 || s.daily.some((t) => !t.claimed)) fail('not done');
    if (p.dailyBonusDay === p.dailyDay) fail('claimed');
    const b = dailyBonus(p.level);
    p.dailyBonusDay = p.dailyDay;
    p.resources.coin += b.coin;
    addExp(p, b.exp);
    return;
  }
  const t = s.daily.find((v) => v.slot === slot) ?? fail('no task');
  if (t.claimed) fail('claimed');
  if (t.progress < t.n) fail('not done');
  t.claimed = true;
  p.resources.coin += t.coin;
  addExp(p, t.exp);
}

/** 마을 이름 바꾸기: 한글 · 영문 · 숫자 · 띄어쓰기, name_max 글자까지 */
export function rename(s: VillageState, name: string, now: number): void {
  settle(s, now);
  if (typeof name !== 'string' || name.length < 1 || name.length > CONST.name_max || !NAME_RE.test(name)) fail('bad name');
  s.profile.name = name;
}

/** 칭찬하기 (주는 쪽): 하루 praise_per_day 번, 같은 마을은 하루 한 번, 내 마을은 안 된다. 엽전을 조금 받는다 */
export function praiseGive(s: VillageState, me: string, target: string, now: number): void {
  settle(s, now);
  if (target === me) fail('self');
  const p = s.profile;
  const day = kstDay(now);
  const today = p.praisedDay === day ? p.praised : [];
  if (today.includes(target)) fail('already praised');
  if (today.length >= CONST.praise_per_day) fail('praise limit');
  p.praisedDay = day;
  p.praised = [...today, target];
  p.resources.coin += CONST.praise_coin;
}
/** 칭찬받기 (받는 쪽): 받은 칭찬 수가 오른다 → 번영도 */
export function praiseTake(s: VillageState): void {
  s.profile.praiseCount++;
}

// ───────────────────────── 서리 (163, PRD-fruit-seori 2장) ─────────────────────────

/** 서리 성공 확률 (%): 기본에서 지키는 장식물(SEORI_GUARDS)만큼 빼고 최소 seori_min_pct */
export function seoriChance(v: VillageState, now = 0, me = '', s: VillageState | null = null): number {
  let pct: number = CONST.seori_base_pct;
  for (const [type, cut] of Object.entries(SEORI_GUARDS)) if (v.buildings.some((b) => b.type === type && standing(b))) pct -= cut ?? 0;
  // 멍뭉이가 밤을 지키는 중 · 되갚는 중 (2026-12-15)
  if (residentOf(v, 'dog') && v.profile.fun.guardUntil > now) pct -= FUN.guard_pct;
  pct = Math.max(CONST.seori_min_pct, pct);
  return s && grudgeOf(s, me, now) ? Math.min(95, pct + FUN.grudge_pct) : pct;
}
/** 이 이웃에게 되갚을 수 있나 (who = 그 이웃의 id): 나를 서리한 지 이틀 안. 되갚기는 하루 횟수를 쓰지 않는다 */
export const grudgeOf = (s: VillageState, who: string, now: number) => s.profile.fun.grudges.find((g) => g.who === who && g.until > now) ?? null;
/**
 * 그 건물에서 서리로 가져갈 수 있는 것 (없으면 null): 생산 · 가공 건물(canSeoriType)에 거둘 수 있게 쌓인 것(익은 수박밭 · 다 끝난 가공 묶음)이
 * seori_min_have 개 이상이면 그 seori_take_pct % (적어도 1, 자원별 최대 SEORI_CAP). 엽전 등 NO_SEORI 자원은 안 된다
 */
export function seoriTake(v: VillageState, b: Building, now: number): { res: ResId; n: number } | null {
  if (!canSeoriType(b.type) || !canHarvest(v, b, now)) return null;
  const res = b.state === 'working' ? recipeAt(b)?.out : BUILDING[b.type].product;
  if (!res || NO_SEORI.includes(res)) return null;
  const have = stored(v, b, now);
  if (have < CONST.seori_min_have) return null;
  return { res, n: Math.min(seoriCap(res), Math.max(1, Math.floor((have * CONST.seori_take_pct) / 100))) };
}
/** 오늘 더 서리할 수 있는 횟수 · 오늘 서리당한 횟수 */
export const seoriLeft = (s: VillageState, now: number) => CONST.seori_per_day - (s.profile.seoriDay === kstDay(now) ? s.profile.seoriDone.length : 0);
export const raidedToday = (v: VillageState, now: number) => (v.profile.raidDay === kstDay(now) ? v.profile.raidN : 0);

/** 들켰을 때 물어주는 엽전: 덫이 있는 마을은 더 (그만큼은 가지고 있어야 서리할 수 있다) */
export const seoriFine = (v: VillageState) => CONST.seori_fine + (v.buildings.some((b) => b.type === 'snare' && standing(b)) ? FUN.snare_fine : 0);

/** 그 마을에 서리를 못 하는 까닭 (null = 할 수 있다). 거절 글자 그대로 */
export function seoriBlock(s: VillageState, me: string, v: VillageState, target: string, now: number): string | null {
  if (target === me) return 'self';
  const done = s.profile.seoriDay === kstDay(now) ? s.profile.seoriDone : [];
  const back = grudgeOf(s, target, now) !== null;
  if (!back && done.includes(target)) return 'already raided';
  if (!back && done.length >= CONST.seori_per_day) return 'seori limit';
  if (s.profile.resources.coin < Math.max(CONST.seori_need_coin, seoriFine(v))) return 'need coin';
  if (v.profile.level < CONST.seori_victim_level) return 'too small';
  if (raidedToday(v, now) >= CONST.seori_victim_per_day) return 'raided enough';
  return null;
}

export interface SeoriLook {
  /** 서리를 못 하는 까닭 (null 이면 할 수 있다) */
  block: string | null;
  /** 성공 확률 (%) · 오늘 더 할 수 있는 횟수 */
  chance: number;
  left: number;
  /** 서리할 수 있는 건물과 성공하면 가져올 것 */
  items: { id: string; res: ResId; n: number }[];
  /** 되갚는 서리 (하루 횟수를 쓰지 않는다) */
  back: boolean;
}
/** 구경 화면의 [서리] 버튼: 두 마을을 바꾸지 않고 본다 */
export function seoriLook(s0: VillageState, me: string, v0: VillageState, target: string, now: number): SeoriLook {
  const s = cloneState(s0);
  const v = cloneState(v0);
  settle(s, now);
  settle(v, now);
  const items: SeoriLook['items'] = [];
  for (const b of v.buildings) {
    const x = seoriTake(v, b, now);
    if (x) items.push({ id: b.id, ...x });
  }
  return { block: seoriBlock(s, me, v, target, now), chance: seoriChance(v, now, target, s), left: Math.max(0, seoriLeft(s, now)), items, back: grudgeOf(s, target, now) !== null };
}

export interface SeoriResult {
  ok: boolean;
  /** 노린 자원 · 가져온 개수 (실패면 0) · 물어준 엽전 (성공이면 0) · 성공 확률 */
  res: ResId;
  n: number;
  fine: number;
  chance: number;
}
/**
 * 서리 (s = 내 마을, v = 서리당하는 마을, 둘 다 바꾼다): roll 은 서버가 뽑은 0 ~ 99 (기기가 정하지 않는다) — roll < 성공 확률이면 성공.
 * 성공: 그 건물에 쌓인 것에서 가져온다 (내 창고가 가득하면 들어갈 만큼만). 실패: 엽전 seori_fine 닢을 주인에게. 어느 쪽이든 그 마을 소식에 남는다
 */
export function seori(s: VillageState, me: string, v: VillageState, target: string, id: string, now: number, roll: number): SeoriResult {
  if (target === me) fail('self');
  settle(s, now);
  settle(v, now);
  const why = seoriBlock(s, me, v, target, now);
  if (why) fail(why);
  const b = v.buildings.find((x) => x.id === id) ?? fail('no building');
  const take = seoriTake(v, b, now) ?? fail('nothing to take');
  const room = CAPPED.includes(take.res) ? storageCap(s) - s.profile.resources[take.res] : Infinity;
  if (room < 1) fail('storage full');
  if (!Number.isSafeInteger(roll) || roll < 0 || roll > 99) throw new Error(`seori roll ${roll}`);
  const chance = seoriChance(v, now, target, s);
  const fine = seoriFine(v);
  const day = kstDay(now);
  const back = grudgeOf(s, target, now) !== null;
  if (back) s.profile.fun.grudges = s.profile.fun.grudges.filter((g) => g.who !== target);
  else {
    s.profile.seoriDone = [...(s.profile.seoriDay === day ? s.profile.seoriDone : []), target];
    s.profile.seoriDay = day;
  }
  v.profile.raidN = raidedToday(v, now) + 1;
  v.profile.raidDay = day;
  const news = (e: News) => void (v.profile.news = [e, ...v.profile.news].slice(0, CONST.news_max));
  if (roll < chance) {
    const n = Math.min(take.n, room);
    if (b.state === 'working') b.jobN -= n;
    else {
      // 생산 건물: 쌓인 양을 적어 두고 거기서 뺀다 (쌓기 시작한 시각은 그대로 — 익은 수박밭은 익은 채로)
      bank(v, b, now);
      b.banked -= n;
    }
    s.profile.resources[take.res] += n;
    s.profile.seoriWins++;
    // 당한 쪽은 이틀 안에 되갚을 수 있다 (되갚은 것은 다시 되갚지 않는다 — 둘이 끝없이 주고받지 않게)
    if (!back) v.profile.fun.grudges = [{ who: me, nick: s.nickname, until: now + FUN.grudge_ms }, ...v.profile.fun.grudges.filter((g) => g.who !== me)].slice(0, FUN.grudge_max);
    news({ t: now, kind: 'took', who: me, nick: s.nickname, res: take.res, n });
    return { ok: true, res: take.res, n, fine: 0, chance };
  }
  s.profile.resources.coin -= fine;
  v.profile.resources.coin += fine;
  news({ t: now, kind: 'caught', who: me, nick: s.nickname, res: take.res, n: fine });
  return { ok: false, res: take.res, n: 0, fine, chance };
}

// ───────────────────────── 호수와 낚시 (163, PRD-fruit-seori 5장) ─────────────────────────

/** 서 있는 호수의 수 (보관함 · 짓는 중은 세지 않는다) */
export const lakeCount = (s: VillageState) => s.buildings.filter((b) => b.type === 'lake' && standing(b)).length;
/** 낚시 기력의 최대 (호수 2개면 더 많이) */
export const fishMax = (s: VillageState) => (lakeCount(s) >= 2 ? CONST.fish_energy2 : CONST.fish_energy);

/** 지금의 낚시 기력과 다음 1이 차는 시각 (가득이면 next 0). 최대보다 많이 남아 있으면(호수를 치웠을 때) 그대로, 차지 않는다 */
export function fishEnergy(s: VillageState, now: number): { n: number; max: number; next: number } {
  const p = s.profile;
  const max = fishMax(s);
  if (p.fishN >= max) return { n: p.fishN, max, next: 0 };
  const per = CONST.fish_regen_sec * 1000;
  const k = Math.max(0, Math.floor((now - p.fishAt) / per));
  const n = Math.min(max, p.fishN + k);
  return { n, max, next: n >= max ? 0 : p.fishAt + (k + 1) * per };
}

/**
 * 낚시 기력을 now 까지 적어 둔다: fishN = 지금 기력, fishAt = 가득(이상)이면 now, 아니면 찬 만큼 옮긴 시각 (남은 몫은 이어진다).
 * 가득한 동안 fishAt 이 묵어 있으면, 호수가 2개가 되어 최대가 늘 때 묵은 시각으로 한꺼번에 차 버린다 (163 검토) — settle 이 늘 먼저 부른다
 */
export function fishBank(s: VillageState, now: number): void {
  const p = s.profile;
  const e = fishEnergy(s, now);
  const per = CONST.fish_regen_sec * 1000;
  p.fishAt = e.n >= e.max ? Math.max(p.fishAt, now) : p.fishAt + Math.max(0, Math.floor((now - p.fishAt) / per)) * per;
  p.fishN = e.n;
}

/**
 * 찌 던지기: 호수(서 있는 것)를 고르고 기력 1을 쓴다 (관리자는 쓰지 않는다). roll(0 ~ 99)로 잡힐 물고기 · bite(ms)로 입질 시각을 정해 둔다 —
 * 둘 다 서버가 뽑는다. 이미 던져 둔 찌가 있으면 버리고 새로 던진다. 물고기 칸이 가득하면 'storage full'. 돌려주는 것은 입질까지의 시간뿐
 */
export function fishCast(s: VillageState, lakeId: string, now: number, roll: number, bite: number): { bite: number } {
  settle(s, now);
  const lake = s.buildings.find((b) => b.id === lakeId && b.type === 'lake') ?? fail('no building');
  if (!standing(lake)) fail('not ready');
  if (s.profile.resources.fish >= storageCap(s)) fail('storage full');
  const e = fishEnergy(s, now);
  if (!s.admin) {
    if (e.n < 1) fail('no energy');
    const per = CONST.fish_regen_sec * 1000;
    // 가득했으면 지금부터 다시 찬다. 아니면 찬 만큼만 시각을 옮긴다 (남은 몫은 이어진다)
    s.profile.fishAt = e.n >= e.max ? now : s.profile.fishAt + Math.max(0, Math.floor((now - s.profile.fishAt) / per)) * per;
    s.profile.fishN = e.n - 1;
  }
  if (!Number.isSafeInteger(roll) || roll < 0 || roll > 99) throw new Error(`fish roll ${roll}`);
  if (!Number.isSafeInteger(bite) || bite < CONST.fish_bite_min || bite > CONST.fish_bite_max) throw new Error(`fish bite ${bite}`);
  s.profile.fishCast = { lake: lake.id, at: now, bite, fish: fishOf(roll, kstMonth(now)) };
  return { bite };
}

export interface FishResult {
  ok: boolean;
  /** 잡은(놓쳤으면 달아난) 물고기 */
  fish: FishId;
  /** 창고에 들어간 물고기 수 */
  n: number;
  /** 처음 잡아 도감에 오른 것인가 */
  dexNew: boolean;
  /** 보관함에 들어온 장식물 id (용궁 석등 · 낚시꾼 허수아비) */
  gifts: string[];
  /** 이번에 도감을 다 채웠나 (칭호 강태공) */
  angler: boolean;
}

/** 입질 뒤 허용 시간 (ms) */
export const fishWindow = (fish: FishId) => (FISH.find((f) => f.id === fish)?.rare ? CONST.fish_window_rare : CONST.fish_window);

/**
 * 챔질: dt = 기기가 잰, 던진 답을 받은 뒤 누를 때까지의 ms. 성공 = dt 가 입질부터 허용 시간 안 + 서버 시각으로도 입질 뒤 · 허용 시간 + 네트워크 여유 안.
 * 서버 시각은 기기가 잰 것보다 늘 늦다(오가는 시간) — 그래서 서버 쪽은 입질 전에 온 챔질을 막는 것과 너무 늦은 것만 본다 (친목용, 조작 방지는 가볍게).
 * 성공이든 아니든 찌는 거둔다. newId = 상으로 줄 장식물의 id (둘까지)
 */
export function fishReel(s: VillageState, dt: number, now: number, newId: () => string): FishResult {
  settle(s, now);
  const p = s.profile;
  const c0 = p.fishCast ?? fail('no cast');
  if (c0.fish === '') throw new Error('hidden cast');
  const c = { ...c0, fish: c0.fish };
  p.fishCast = null;
  const win = fishWindow(c.fish);
  const late = now - (c.at + c.bite);
  // 반응 판정은 기기의 dt (163 검토: 휴대폰의 오가는 시간 때문에 제때 누른 것이 놓치지 않게). 서버 시각은 말이 되는지만
  const ok = dt >= c.bite && dt <= c.bite + win && late >= dt - c.bite - CONST.fish_early && late <= win + CONST.fish_late_max;
  const r: FishResult = { ok, fish: c.fish, n: 0, dexNew: false, gifts: [], angler: false };
  if (!ok) return r;
  const prize = (type: BuildingType) => {
    const id = newId();
    s.buildings.push({ id, type, level: 1, x: 0, y: 0, state: 'stored', finishAt: null, startAt: null, collectedAt: now, jobN: 0, banked: 0, accFrom: 0 });
    r.gifts.push(id);
  };
  r.dexNew = !p.fishDex.includes(c.fish);
  if (r.dexNew) p.fishDex = FISH.map((f) => f.id).filter((id) => id === c.fish || p.fishDex.includes(id));
  const def = FISH.find((f) => f.id === c.fish)!;
  // 용왕의 비늘: 처음이면 용궁 석등 (하나만 — 가진 적이 있으면 물고기로)
  const want = c.fish === 'scale' ? (r.dexNew && !s.buildings.some((b) => b.type === 'prize_lantern') ? 0 : CONST.fish_scale_again) : def.n;
  if (c.fish === 'scale' && want === 0) prize('prize_lantern');
  r.n = Math.max(0, Math.min(want, storageCap(s) - p.resources.fish));
  p.resources.fish += r.n;
  if (r.dexNew && p.fishDex.length === FISH.length && !s.buildings.some((b) => b.type === 'prize_angler')) {
    r.angler = true;
    prize('prize_angler');
  }
  return r;
}

/** 도감을 다 채웠나 (칭호 ANGLER_TITLE) */
export const isAngler = (dexN: number) => dexN >= FISH.length;

export function claimGoal(s: VillageState, now: number): GoalDef {
  settle(s, now);
  const g = goalStatus(s) ?? fail('no goal');
  if (!g.done) fail('not done');
  // 보상은 창고 용량을 넘겨도 받는다 (다음 수확부터 용량이 적용된다)
  for (const k of COST_KEYS) s.profile.resources[k] += g.def[k];
  s.profile.goal++;
  s.profile.goalProgress = 0;
  addExp(s.profile, g.def.exp);
  return g.def;
}

export const cloneState = (s: VillageState): VillageState => ({
  ...s,
  profile: { ...s.profile, resources: { ...s.profile.resources }, praised: [...s.profile.praised], seoriDone: [...s.profile.seoriDone], news: s.profile.news.map((v) => ({ ...v })),
    fishDex: [...s.profile.fishDex], fishCast: s.profile.fishCast ? { ...s.profile.fishCast } : null, specDex: [...s.profile.specDex], fun: cloneFun(s.profile.fun) },
  buildings: s.buildings.map((b) => ({ ...b })),
  residents: s.residents.map((r) => ({ ...r })),
  requests: s.requests.map((q) => ({ ...q })),
  daily: s.daily.map((t) => ({ ...t })),
  monuments: [...s.monuments],
});

// ───────────────────────── 8단계: 기념물 ─────────────────────────

/**
 * 조건을 채운 기념물을 연다 (PRD 9장): 보관함으로 들어온다. 한 번 열린 것은 다시 잠기지 않는다.
 * stats: 서버가 다른 게임의 기록 표에서 읽은 값. idFor: 새 건물의 id. → 이번에 열린 기념물
 */
export function grantMonuments(s: VillageState, stats: Partial<GameStats>, now: number, idFor: (type: BuildingType) => string): Building[] {
  const got: Building[] = [];
  for (const m of MONUMENTS) {
    if (s.monuments.includes(m.id) || (stats[m.stat] ?? 0) < m.need) continue;
    s.monuments.push(m.id);
    const b: Building = { id: idFor(m.id), type: m.id, level: 1, x: 0, y: 0, state: 'stored', finishAt: null, startAt: null, collectedAt: now, jobN: 0, banked: 0, accFrom: 0 };
    s.buildings.push(b);
    got.push(b);
  }
  s.monuments.sort((a, b) => MONUMENTS.findIndex((m) => m.id === a) - MONUMENTS.findIndex((m) => m.id === b));
  return got;
}
