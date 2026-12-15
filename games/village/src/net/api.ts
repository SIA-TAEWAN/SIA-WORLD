import type { SupabaseClient } from '@supabase/supabase-js';
import { STAT_IDS, noStats, type GameStats, type StatId } from '../data/monuments';
import { cleanStats } from '../../../../supabase/functions/_shared/village/state-json.ts';
import { CONST, FISH_IDS, LEVEL_EXP, RES_IDS, type FishId, type ResId } from '../data/balance';
import { isBuildingType, type BuildingType } from '../data/buildings';
import { CAT_LAND_STAGE, CAT_PRICE, isResidentId, type ResidentId } from '../data/residents';
import { GOALS } from '../data/goals';
import {
  RuleError, accStart, assign, build, claimGoal, cleanState, cloneState, craft, dailyClaim, expand, feast, fishCast, fishReel, harvest, move, newVillage, place, praiseGive, praiseLeft, prosperityOf, refresh, rename,
  adminBoost, adminMonuments, adminSetState, buyCat, grantMonuments, requestDone, requestSkip, seori, seoriLook, sell, settle, store as storeRule, turn, upgrade, wallDir,
  type CatBuy, type FishResult, type HarvestResult, type SeoriLook, type SeoriResult, type VillageState, type WallDir,
} from '../game/rules';
import { runAction } from '../../../../supabase/functions/_shared/village/action.ts';
import { cleanInbox, localInbox, seenAfter, type LocalPraises, type PraiseInbox } from '../game/praise';
import { makeShowcase } from '../data/showcase';
import { worldSupabase } from './world';

/**
 * 서버 연결. 시아마을은 서버가 진실이다 (PRD 3·13장):
 * 짓기 · 옮기기 · 수확 · 업그레이드 · 판매 · 부탁 · 해피코인 쓰기 등 자원이 바뀌는 동작은 모두 Edge Function village-action 이
 * 규칙(supabase/functions/_shared/village/rules.ts — 이 화면과 같은 코드 한 벌)을 서버 시각으로 돌린다 (138_village_action.sql).
 * 칭찬하기도 village-action 이 한다 (148 — 받는 쪽 기록만 SQL). 구경 · 받은 칭찬 · 랭킹 · 고양이 사기는 SQL RPC 그대로 (읽기 · 다른 게임과 얽힌 것).
 * 화면은 돌려받은 상태와 서버 시각(기기 시계와의 차이를 맞춘 now())으로 진행 막대와 쌓인 양을 보여 주기만 한다.
 * 테스트 모드(?local=1, 개발 서버·localhost 전용)는 같은 규칙(game/rules.ts)으로 이 기기에만 저장한다.
 */

const loc = typeof location === 'undefined' ? null : location;
const params = new URLSearchParams(loc?.search ?? '');
export const LOCAL_MODE =
  !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));

/** 서버가 거절했을 때의 까닭 (SQL 의 raise exception 글자 = RuleError 의 글자) */
export class ApiError extends Error {}

const OFFSET_KEY = 'siavillage:clockOffset';
/** 지난번에 잰 기기 시계와 서버 시각의 차이 (ms, 없으면 0) — 서버에 묻기 전에 서버 시각이 필요할 때 */
export function clockOffset(): number {
  try {
    const v = Number(localStorage.getItem(OFFSET_KEY));
    return Number.isFinite(v) && Math.abs(v) < 86400_000 ? v : 0;
  } catch {
    return 0;
  }
}

/** 랭킹의 한 줄 */
export interface RankRow {
  userId: string;
  nickname: string;
  /** 마을 이름 (비어 있으면 화면이 '닉네임네 마을'로 보여 준다) */
  name: string;
  level: number;
  prosperity: number;
  place: number;
}
export interface Ranking {
  /** 상위 100곳 */
  rows: RankRow[];
  /** 내 줄 (100위 밖이어도) */
  mine: RankRow | null;
  total: number;
  /** 관리자 계정의 마을 (랭킹에는 나오지 않고 따로 구경만 간다. place 는 0) */
  admins: RankRow[];
}
/** 구경하는 마을 (읽기 전용: 자원 · 해피코인 · 부탁은 오지 않는다) */
export interface Visit {
  userId: string;
  nickname: string;
  name: string;
  level: number;
  prosperity: number;
  landStage: number;
  mine: boolean;
  /** 오늘 내가 이 마을을 칭찬했나 · 오늘 더 칭찬할 수 있는 횟수 */
  praised: boolean;
  praiseLeft: number;
  /** 서리 성공 누적 (칭호 — seoriTitle) */
  seoriWins: number;
  /** 물고기 도감 칸 수 (다 채우면 칭호 강태공 — isAngler) */
  fishDex: number;
  /** 특산품 도감 칸 수 (163, 칭호 팔도 명인) */
  specDex: number;
  /** accAt: 쌓기 시작한 시각 (ms, 165 — 구경하는 수박밭이 익었는지. 예전 서버는 0) */
  buildings: { id: string; type: BuildingType; level: number; x: number; y: number; state: 'building' | 'done'; accAt: number; dir?: WallDir }[];
  residents: { id: ResidentId; affinity: number; building: string | null }[];
}

const num0 = (v: unknown) => Math.max(0, Math.floor(Number(v)) || 0);
export function cleanVisit(raw: unknown): Visit {
  const r = (raw ?? {}) as Record<string, unknown>;
  const buildings: Visit['buildings'] = [];
  for (const v of Array.isArray(r.buildings) ? r.buildings : []) {
    const b = (v ?? {}) as Record<string, unknown>;
    if (!isBuildingType(b.type) || typeof b.id !== 'string') continue;
    buildings.push({ id: b.id, type: b.type, level: Math.max(1, Math.min(CONST.building_max_level, num0(b.level))), x: Math.min(19, num0(b.x)), y: Math.min(19, num0(b.y)), state: b.state === 'building' ? 'building' : 'done', accAt: num0(b.accAt), ...(wallDir(b.dir) ? { dir: wallDir(b.dir) } : {}) });
  }
  const residents: Visit['residents'] = [];
  for (const v of Array.isArray(r.residents) ? r.residents : []) {
    const x = (v ?? {}) as Record<string, unknown>;
    if (isResidentId(x.id)) residents.push({ id: x.id, affinity: num0(x.affinity), building: typeof x.building === 'string' ? x.building : null });
  }
  return {
    userId: String(r.userId ?? ''), nickname: String(r.nickname ?? ''), name: typeof r.name === 'string' ? r.name : '', level: Math.max(1, Math.min(CONST.max_level, num0(r.level))),
    prosperity: num0(r.prosperity), landStage: Math.min(6, num0(r.landStage)), mine: r.mine === true, praised: r.praised === true, praiseLeft: num0(r.praiseLeft), seoriWins: num0(r.seoriWins), fishDex: num0(r.fishDex), specDex: num0(r.specDex), buildings, residents,
  };
}

const isRes = (v: unknown): v is ResId => RES_IDS.includes(v as ResId);
/** 서버가 준 서리 보기 */
export function cleanSeoriLook(raw: unknown): SeoriLook {
  const r = (raw ?? {}) as Record<string, unknown>;
  const items: SeoriLook['items'] = [];
  for (const v of Array.isArray(r.items) ? r.items : []) {
    const x = (v ?? {}) as Record<string, unknown>;
    if (typeof x.id === 'string' && isRes(x.res)) items.push({ id: x.id, res: x.res, n: num0(x.n) });
  }
  return { block: typeof r.block === 'string' ? r.block : null, chance: num0(r.chance), left: num0(r.left), items, back: r.back === true };
}
const isFish = (v: unknown): v is FishId => (FISH_IDS as readonly unknown[]).includes(v);
/** 서버가 준 낚시 결과 */
export function cleanFishResult(raw: unknown): FishResult {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    ok: r.ok === true, fish: isFish(r.fish) ? r.fish : 'crucian', n: num0(r.n), dexNew: r.dexNew === true,
    gifts: Array.isArray(r.gifts) ? r.gifts.filter((x): x is string => typeof x === 'string') : [], angler: r.angler === true,
  };
}
/** 서버가 준 서리 결과 */
export function cleanSeoriResult(raw: unknown): SeoriResult {
  const r = (raw ?? {}) as Record<string, unknown>;
  return { ok: r.ok === true, res: isRes(r.res) ? r.res : 'rice', n: num0(r.n), fine: num0(r.fine), chance: num0(r.chance) };
}

/** 마을 일의 동작 (규칙 _shared/village/fun.ts, 인자는 action.ts 의 ACTIONS) */
export const FUN_ACTIONS = ['guest_pick', 'story_read', 'quarrel_end', 'guard_on', 'trip_go', 'trip_back', 'siege_fight', 'fest_give', 'fest_claim'] as const;
export type FunAction = (typeof FUN_ACTIONS)[number];
/** 축제: 이번 달 · 지난달에 모두가 낸 떡 · 이번 달에 낸 사람 수 · 많이 낸 다섯 */
export interface FestInfo {
  now: number;
  old: number;
  people: number;
  top: { nick: string; n: number }[];
}
export function cleanFest(raw: unknown): FestInfo {
  const r = (raw ?? {}) as Record<string, unknown>;
  const top = (Array.isArray(r.top) ? r.top : []).map((v) => (v ?? {}) as Record<string, unknown>).map((v) => ({ nick: String(v.nick ?? ''), n: num0(v.n) }));
  return { now: num0(r.now), old: num0(r.old), people: num0(r.people), top };
}

export interface VillageApi {
  kind: 'supabase' | 'local';
  /** 지금의 서버 시각 (ms). 마지막 답에 실려 온 서버 시각으로 기기 시계와의 차이를 맞춘 값 */
  now(): number;
  /**
   * 내 마을 (없으면 만든다). 끝난 짓기 · 업그레이드가 마무리된 상태.
   * entry: 게임에 처음 들어올 때만 true (관리자 계정의 엽전 · 해피코인 10,000 맞추기는 그때 한 번만). 1분마다 · 돌아올 때 · 다시 읽을 때는 false
   */
  load(entry?: boolean): Promise<VillageState>;
  /** 아래는 모두 새 상태를 돌려준다. 서버가 거절하면 ApiError(까닭), 통신 문제면 Error('network') */
  build(type: string, x: number, y: number): Promise<{ state: VillageState; id: string }>;
  move(id: string, x: number, y: number): Promise<VillageState>;
  harvest(ids: string[]): Promise<{ state: VillageState; harvest: HarvestResult }>;
  /** charcoal(163): 가마터 · 한과방 · 양조장을 레벨 6 이상으로 올릴 때 엽전 일부를 숯으로 */
  upgrade(id: string, charcoal?: boolean): Promise<VillageState>;
  claimGoal(): Promise<VillageState>;
  /** 가공 시작 (방앗간 · 장독대): n개 */
  /** recipe: 레시피가 여럿인 건물(장독대)에서 고른 것 (없으면 건물에 저장된 것) */
  craft(id: string, n: number, recipe?: string): Promise<VillageState>;
  /** 장터에서 팔기 → 받은 엽전 */
  sell(res: string, n: number): Promise<{ state: VillageState; sold: number }>;
  /** 보관함에 넣기 · 보관함에서 꺼내 놓기 */
  store(id: string): Promise<VillageState>;
  place(id: string, x: number, y: number): Promise<VillageState>;
  /** 돌담 방향: 0 가로 · 1 왼쪽 세로 · 2 오른쪽 세로 */
  turn(id: string, dir: WallDir): Promise<VillageState>;
  /** 땅 넓히기 (해피코인) · 잔치 열기 (떡) */
  expand(): Promise<VillageState>;
  /** withFish: 물고기도 내서 보너스 + CONST.feast_fish_pct %p · table: 상차림 (특산품 종류별 1개, 163) */
  feast(withFish?: boolean, table?: boolean): Promise<VillageState>;
  /** 낚시 (163): 찌 던지기 → 입질까지의 ms (잡힐 물고기는 서버만 안다) · 챔질(dt = 던진 답을 받은 뒤 누를 때까지 ms) → 결과 */
  fishCast(lakeId: string): Promise<{ state: VillageState; bite: number }>;
  fishReel(dt: number): Promise<{ state: VillageState; fish: FishResult }>;
  /** 주민 배치 (building 이 null 이면 쉬게 한다) */
  assign(resident: string, building: string | null): Promise<VillageState>;
  /** 부탁 들어주기 → gift: 친밀도 선물로 받은 장식물의 id (없으면 null) · 넘기기 */
  requestDone(slot: number): Promise<{ state: VillageState; gift: string | null }>;
  requestSkip(slot: number): Promise<VillageState>;
  /** 오늘의 할 일 보상 (slot 0 … 2, 3 = 다 끝낸 추가 보상) */
  dailyClaim(slot: number): Promise<VillageState>;
  /** 번영도 랭킹 (상위 100곳 + 내 줄) */
  ranking(): Promise<Ranking>;
  /** 다른 마을 구경 (읽기 전용) */
  visit(userId: string): Promise<Visit>;
  /** 칭찬하기 → 내 새 상태와 그 마을의 새 모습 */
  praise(userId: string): Promise<{ state: VillageState; visit: Visit }>;
  /** 서리 보기 (163): 그 마을에서 서리할 수 있는 건물 · 확률 · 못 하는 까닭 (아무것도 바꾸지 않는다) */
  seoriLook(userId: string): Promise<SeoriLook>;
  /** 서리하기 (성공은 서버가 정한다) → 내 새 상태 · 그 마을의 새 모습 · 결과 */
  seori(userId: string, buildingId: string): Promise<{ state: VillageState; visit: Visit; seori: SeoriResult }>;
  /** 마을 일 (2026-12-15) → 새 상태와 답에 덧붙은 칸 (gain 받은 것 · fest 축제 합계) */
  fun(name: FunAction, args?: unknown[]): Promise<{ state: VillageState; out: Record<string, unknown> }>;
  /** 축제 합계 보기 (아무것도 바꾸지 않는다) */
  festLook(): Promise<FestInfo>;
  /** 받은 칭찬: 최근 20개와 새로 받은 수 (마지막으로 본 뒤) */
  praiseInbox(): Promise<PraiseInbox>;
  /** 받은 칭찬을 다 봤음 (at = 그 목록의 now. 그 뒤에 온 칭찬은 새 것으로 남는다) */
  praiseSeen(at: number): Promise<void>;
  /** 마을 이름 바꾸기 */
  rename(name: string): Promise<VillageState>;
  /** [기념물] 화면: 조건을 다시 보고, 다른 게임의 기록(stats)과 함께 돌려준다 */
  monuments(): Promise<{ state: VillageState; stats: GameStats }>;
  /** 관리자만: 내 마을을 주어진 모양(전시 마을, data/showcase.ts 의 makeShowcase)으로 바꾼다. 관리자가 아니면 ApiError('not admin') */
  adminSetState(state: VillageState): Promise<VillageState>;
  /**
   * 고양이(13번째 주민) 사기: 071 buy_character('village', 'cat') — 해피코인 80개, 조건은 땅 3단계 (서버가 다시 본다).
   * 샀거나 이미 샀으면(owned) 마을을 다시 읽어 state 로 준다 (빈 집이 있으면 그때 이사 온다). 아니면 state 는 null
   */
  buyCat(): Promise<{ result: CatBuy; state: VillageState | null }>;
}

export interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

function browserStore(): Store {
  try {
    localStorage.getItem('siavillage:probe');
    return localStorage;
  } catch {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  }
}

// ───────────────────────── 테스트 모드 ─────────────────────────

const LOCAL_KEY = 'siavillage:local';

/**
 * 이 기기에만 저장하는 마을. fast: 시간을 그 배수로 빨리 돌린다 (개발용 ?fast=60 → 1초가 1분).
 * 빨리 돌린 시간은 저장해 두므로 새로 고쳐도 뒤로 가지 않는다.
 * admin: 관리자 계정처럼 (개발용 ?admin=1. 서버의 profiles.is_admin)
 */
export function createLocalApi(store: Store, realNow: () => number = () => Date.now(), fast = 1, me = { id: 'local', name: '시아' }, stats: GameStats = noStats(), admin = false): VillageApi {
  interface Saved {
    state: VillageState;
    seq: number;
    /** 마을 시각 − 기기 시각 (빨리 돌린 만큼 앞서 있다) */
    skew: number;
    /** 이웃에게 받은 칭찬 (받은 칭찬을 처음 볼 때 만든다) */
    praise?: LocalPraises;
  }
  const read = (): Saved | null => {
    try {
      const d = JSON.parse(store.getItem(LOCAL_KEY) ?? 'null') as Saved | null;
      if (d?.state) return { state: cleanState(d.state), seq: Number(d.seq) || 0, skew: Number(d.skew) || 0, praise: cleanLocalPraises(d.praise) };
    } catch {
      /* 처음 상태 */
    }
    return null;
  };
  const t0 = realNow();
  const skew0 = read()?.skew ?? 0;
  const now = () => {
    const t = realNow();
    return Math.floor(t + skew0 + (t - t0) * (fast - 1));
  };
  const open = (): Saved => {
    const d = read() ?? { state: newVillage(now()), seq: 0, skew: 0 };
    d.state.admin = admin;
    return d;
  };
  const save = (d: Saved) => {
    d.skew = now() - realNow();
    try {
      store.setItem(LOCAL_KEY, JSON.stringify(d));
    } catch {
      /* 무시 */
    }
  };
  /** 규칙 함수 하나를 돌리고 저장한다 (거절되면 저장하지 않는다) */
  const run = <T>(fn: (s: VillageState, d: Saved) => T): { state: VillageState; out: T } => {
    const d = open();
    let out: T;
    try {
      out = fn(d.state, d);
    } catch (e) {
      if (e instanceof RuleError) throw new ApiError(e.message);
      throw e;
    }
    // 서버처럼 답을 내기 직전에 번영도를 다시 센다
    refresh(d.state, now());
    save(d);
    return { state: cloneState(d.state), out };
  };
  /** 구경 · 랭킹을 해 볼 수 있게 이웃 마을 셋을 지어 둔다 (이 기기의 기억에만 있다) */
  const bots = makeBots();
  const visitOf = (id: string): Visit => {
    const s = id === me.id ? open().state : bots.find((b) => b.id === id)?.state;
    const bot = bots.find((b) => b.id === id);
    if (!s) throw new ApiError('no village');
    const mine = open().state;
    return {
      userId: id, nickname: bot?.nick ?? me.name, name: s.profile.name, level: s.profile.level, prosperity: prosperityOf(s), landStage: s.profile.landStage, mine: id === me.id, seoriWins: s.profile.seoriWins, fishDex: s.profile.fishDex.length, specDex: s.profile.specDex.length,
      praised: mine.profile.praisedDay === kstDayOf(now()) && mine.profile.praised.includes(id), praiseLeft: Math.max(0, praiseLeft(mine, now())),
      buildings: s.buildings.filter((b) => b.state !== 'stored').map((b) => ({ id: b.id, type: b.type, level: b.level, x: b.x, y: b.y, state: b.state === 'building' ? 'building' : 'done', accAt: accStart(b), ...(b.dir ? { dir: b.dir } : {}) })),
      residents: s.residents.map((r) => ({ id: r.id, affinity: r.affinity, building: r.building })),
    };
  };
  /** 축제를 해 볼 수 있게: 이웃들이 낸 떡에 내가 낸 떡을 더한다 */
  const festOf = (s: VillageState): FestInfo => {
    const mine = s.profile.fun.fest.gave;
    return { now: 560 + mine, old: 700 + s.profile.fun.festOld.gave, people: 3 + (mine > 0 ? 1 : 0), top: [{ nick: '달님', n: 310 }, { nick: '별님', n: 250 }, ...(mine > 0 ? [{ nick: me.name, n: mine }] : [])].sort((a, b) => b.n - a.n) };
  };
  return {
    kind: 'local',
    now,
    async load() {
      return run((s, d) => {
        settle(s, now());
        // 관리자: 마을 레벨 최고 · 땅 끝까지 (서버의 village_state 와 같이, 바뀌었으면 한 번 더 마무리)
        if (adminBoost(s)) settle(s, now());
        // 관리자: 아직 없는 기념물을 모두 보관함으로 (서버의 village_state 와 같이)
        adminMonuments(s, now(), () => `local-${++d.seq}`);
        grantMonuments(s, stats, now(), () => `local-${++d.seq}`);
      }).state;
    },
    async adminSetState(input) {
      return run((s, d) => adminSetState(s, input, now(), () => `local-${++d.seq}`)).state;
    },
    async buyCat() {
      const r = run((s) => buyCat(s, now()));
      return { result: r.out, state: r.state };
    },
    async monuments() {
      const r = run((s, d) => {
        settle(s, now());
        grantMonuments(s, stats, now(), () => `local-${++d.seq}`);
      });
      return { state: r.state, stats: { ...stats } };
    },
    async build(type, x, y) {
      const r = run((s, d) => build(s, type, x, y, now(), `local-${++d.seq}`));
      return { state: r.state, id: r.out.id };
    },
    async move(id, x, y) {
      return run((s) => move(s, id, x, y, now())).state;
    },
    async harvest(ids) {
      const r = run((s, d) => harvest(s, ids, now(), () => `local-${++d.seq}`));
      return { state: r.state, harvest: r.out };
    },
    async upgrade(id, charcoal) {
      return run((s) => upgrade(s, id, now(), charcoal === true)).state;
    },
    async claimGoal() {
      return run((s) => void claimGoal(s, now())).state;
    },
    async craft(id, n, recipe) {
      return run((s) => craft(s, id, n, now(), recipe ?? null)).state;
    },
    async sell(res, n) {
      const r = run((s) => sell(s, res, n, now()));
      return { state: r.state, sold: r.out };
    },
    async store(id) {
      return run((s) => storeRule(s, id, now())).state;
    },
    async place(id, x, y) {
      return run((s) => place(s, id, x, y, now())).state;
    },
    async turn(id, dir) {
      return run((s) => turn(s, id, dir, now())).state;
    },
    async expand() {
      return run((s) => expand(s, now())).state;
    },
    async feast(withFish, table) {
      return run((s) => feast(s, now(), withFish === true, table === true)).state;
    },
    async fishCast(lakeId) {
      const r = run((s) => fishCast(s, lakeId, now(), Math.floor(Math.random() * 100), CONST.fish_bite_min + Math.floor(Math.random() * (CONST.fish_bite_max - CONST.fish_bite_min + 1))));
      return { state: r.state, bite: r.out.bite };
    },
    async fishReel(dt) {
      // 이 기기 안에서는 오가는 시간이 없다: 던진 시각을 지금 − dt 로 맞춰 서버의 시각 검사를 그대로 지나게 한다 (빠르게 감기 fast 에서도)
      const r = run((s, d) => {
        const t = now();
        if (s.profile.fishCast) s.profile.fishCast.at = t - dt;
        return fishReel(s, dt, t, () => `local-${++d.seq}`);
      });
      return { state: r.state, fish: r.out };
    },
    async assign(resident, building) {
      return run((s) => assign(s, resident, building, now())).state;
    },
    async requestDone(slot) {
      const r = run((s, d) => requestDone(s, slot, now(), `local-${++d.seq}`));
      return { state: r.state, gift: r.out?.id ?? null };
    },
    async requestSkip(slot) {
      return run((s) => requestSkip(s, slot, now())).state;
    },
    async dailyClaim(slot) {
      return run((s) => dailyClaim(s, slot, now())).state;
    },
    async ranking() {
      const mine = run((s) => settle(s, now())).state;
      // 관리자 계정은 랭킹에 나오지 않는다 (서버의 village_ranking 뷰와 같이)
      const all = [...(mine.admin ? [] : [{ id: me.id, nick: me.name, state: mine }]), ...bots]
        .map((v) => ({ userId: v.id, nickname: v.nick, name: v.state.profile.name, level: v.state.profile.level, prosperity: prosperityOf(v.state), at: v.state.profile.prosperityAt }))
        .sort((a, b) => b.prosperity - a.prosperity || a.at - b.at)
        .map(({ at: _at, ...r }, i) => ({ ...r, place: i + 1 }));
      const admins = mine.admin ? [{ userId: me.id, nickname: me.name, name: mine.profile.name, level: mine.profile.level, prosperity: prosperityOf(mine), place: 0 }] : [];
      return { rows: all, mine: all.find((r) => r.userId === me.id) ?? null, total: all.length, admins };
    },
    async visit(id) {
      return visitOf(id);
    },
    async praise(id) {
      if (id !== me.id && !bots.some((b) => b.id === id)) throw new ApiError('no village');
      const r = run((s) => praiseGive(s, me.id, id, now()));
      const bot = bots.find((b) => b.id === id)!;
      bot.state.profile.praiseCount++;
      return { state: r.state, visit: visitOf(id) };
    },
    async seoriLook(id) {
      const bot = bots.find((b) => b.id === id);
      if (id !== me.id && !bot) throw new ApiError('no village');
      const mine = open().state;
      return seoriLook(mine, me.id, bot?.state ?? mine, id, now());
    },
    async seori(id, buildingId) {
      const bot = bots.find((b) => b.id === id);
      if (id === me.id) throw new ApiError('self');
      if (!bot) throw new ApiError('no village');
      // 이웃 마을은 이 기기의 기억에만 있다 (거절되면 바꾸지 않는다)
      const v = cloneState(bot.state);
      const r = run((s) => {
        s.nickname = me.name;
        return seori(s, me.id, v, id, buildingId, now(), Math.floor(Math.random() * 100));
      });
      refresh(v, now());
      bot.state = v;
      return { state: r.state, visit: visitOf(id), seori: r.out };
    },
    async fun(name, args = []) {
      const d = open();
      let r;
      try {
        r = runAction(d.state, name, args, now(), { newId: () => `local-${++d.seq}`, me: me.id, seed: Math.floor(Math.random() * 2 ** 32), fest: festOf(d.state) });
      } catch (e) {
        if (e instanceof RuleError) throw new ApiError(e.message);
        throw e;
      }
      d.state = r.state;
      save(d);
      return { state: cloneState(d.state), out: { ...r.out, fest: festOf(d.state) } };
    },
    async festLook() {
      return festOf(run((s) => settle(s, now())).state);
    },
    async praiseInbox() {
      const d = open();
      const t = now();
      if (!d.praise) {
        // 처음: 이웃 둘이 오늘 칭찬했고(새 것), 그제 받은 것 하나는 이미 봤다
        d.praise = { seenAt: t - 24 * 3600_000, log: [{ from: 'bot-1', at: t - 2 * 3600_000 }, { from: 'bot-2', at: t - 5 * 3600_000 }, { from: 'bot-1', at: t - 30 * 3600_000 }] };
        save(d);
      }
      return localInbox(d.praise, t, (id) => {
        const b = bots.find((v) => v.id === id);
        return b ? { nickname: b.nick, name: b.state.profile.name } : null;
      });
    },
    async praiseSeen(at) {
      const d = open();
      if (!d.praise) return;
      d.praise.seenAt = seenAfter(d.praise.seenAt, at, now());
      save(d);
    },
    async rename(name) {
      return run((s) => rename(s, name, now())).state;
    },
  };
}

/** 저장해 둔 테스트 모드의 받은 칭찬 (모양이 다르면 없는 것으로) */
function cleanLocalPraises(raw: unknown): LocalPraises | undefined {
  const r = raw as Partial<LocalPraises> | null | undefined;
  if (!r || typeof r !== 'object' || !Array.isArray(r.log)) return undefined;
  return {
    seenAt: Number(r.seenAt) || 0,
    log: r.log.filter((x) => x && typeof x.from === 'string' && Number.isFinite(x.at)).map((x) => ({ from: x.from, at: x.at })),
  };
}

// ───────────────────────── 서버 ─────────────────────────

/** 서버 함수 하나를 기다리는 시간 */
export const RPC_TIMEOUT_MS = 12000;
/** Edge Function(village-action) 하나를 기다리는 시간 — 차가운 시작이 있어 RPC 보다 길게 (집사 · 블록 · 카드배틀과 같은 20초) */
export const FN_TIMEOUT_MS = 20000;

type RpcError = { code?: string; message?: string };
type RpcAnswer = { data: unknown; error: RpcError | null };
/** createSupabaseApi 가 쓰는 만큼의 서버 연결 (시험에서는 가짜를 넣는다) */
export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcAnswer> & { abortSignal?(signal: AbortSignal): PromiseLike<RpcAnswer> };
  /** Edge Function 부르기 (supabase-js 의 functions.invoke). 규칙의 거절은 error.context = 400 응답 { error } */
  functions: { invoke(name: string, opts: { body: unknown; signal?: AbortSignal }): PromiseLike<{ data: unknown; error: unknown }> };
}

export function createSupabaseApi(
  sb: SupabaseClient | RpcClient, timeoutMs = RPC_TIMEOUT_MS, deviceNow: () => number = () => Date.now(), uid = '', fnTimeoutMs = FN_TIMEOUT_MS,
): VillageApi {
  /** 서버 시각 − 기기 시각 */
  let offset = 0;
  /** 기기 시계와 서버 시각의 차이를 남겨 둔다: 다음에 들어올 때 정원 순서를 서버 시각으로 정하는 데 (main.ts · clockOffset) */
  const saveOffset = (v: number) => {
    try {
      localStorage.setItem(OFFSET_KEY, String(Math.round(v)));
    } catch {
      /* 저장 못 하면 다음에도 기기 시계 */
    }
  };
  const call = async (fn: string, args?: Record<string, unknown>, limitMs = timeoutMs): Promise<Record<string, unknown>> => {
    const ctrl = typeof AbortController === 'undefined' ? null : new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<RpcAnswer>((resolve) => {
      timer = setTimeout(() => {
        ctrl?.abort();
        resolve({ data: null, error: { message: 'timeout' } });
      }, limitMs);
    });
    const sent = deviceNow();
    let ans: RpcAnswer;
    try {
      const q = (sb as RpcClient).rpc(fn, args);
      const asked = ctrl && q.abortSignal ? q.abortSignal(ctrl.signal) : q;
      ans = await Promise.race([Promise.resolve(asked), late]);
    } catch (e) {
      ans = { data: null, error: { message: (e as Error)?.message ?? 'network' } };
    } finally {
      clearTimeout(timer);
    }
    // raise exception → 코드 P0001 (서버가 거절). 그 밖은 통신 문제
    if (ans.error) throw ans.error.code === 'P0001' ? new ApiError(ans.error.message ?? 'error') : new Error('network');
    const d = ans.data as Record<string, unknown> | null;
    if (!d || typeof d !== 'object') throw new Error('network');
    // 서버 시각은 요청을 보낸 때와 답을 받은 때의 한가운데로 본다
    const got = deviceNow();
    if (typeof d.now === 'number') saveOffset((offset = d.now - (sent + got) / 2));
    return d;
  };
  /**
   * 상태를 바꾸는 동작은 Edge Function village-action 이 규칙을 서버 시각으로 돌린다 (138).
   * name = 예전 RPC 이름에서 'village_' 를 뺀 것, args = 그 RPC 인자 순서. 답은 예전 RPC 와 같은 모양 (상태 + id · harvest · sold · gift · stats).
   * 규칙의 거절은 400 { error: '<글자>' } → ApiError(같은 글자). 그 밖(시간 초과 · 5xx · 통신)은 Error('network')
   */
  const act = async (name: string, args: unknown[] = [], limitMs = fnTimeoutMs): Promise<Record<string, unknown>> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // 시간이 넘으면 요청도 끊는다 (화면이 '통신 문제'를 보인 뒤에 늦게 도착한 요청이 저장되는 일을 줄인다)
    const ctrl = typeof AbortController === 'undefined' ? null : new AbortController();
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => {
        ctrl?.abort();
        resolve('late');
      }, limitMs);
    });
    const sent = deviceNow();
    let res: { data: unknown; error: unknown } | 'late';
    try {
      res = await Promise.race([Promise.resolve((sb as RpcClient).functions.invoke('village-action', { body: { action: name, args }, ...(ctrl ? { signal: ctrl.signal } : {}) })), late]);
    } catch {
      res = { data: null, error: new Error('network') };
    } finally {
      clearTimeout(timer);
    }
    if (res === 'late') throw new Error('network');
    if (res.error) {
      const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
      const status = ctx?.status ?? 0;
      if (status === 400 || status === 401) {
        const j = (await Promise.resolve(ctx?.json?.()).catch(() => null)) as { error?: unknown } | null;
        const m = /^[a-z][a-z ]+$/.exec(typeof j?.error === 'string' ? j.error : '');
        if (m) throw new ApiError(m[0]);
        // 게이트웨이가 만료된 JWT 를 막으면 본문이 { code, message } 라 error 글자가 없다 — 그래도 로그인 문제다
        if (status === 401) throw new ApiError('need login');
      }
      throw new Error('network');
    }
    const d = res.data as Record<string, unknown> | null;
    if (!d || typeof d !== 'object') throw new Error('network');
    // 서버 시각은 요청을 보낸 때와 답을 받은 때의 한가운데로 본다
    const got = deviceNow();
    if (typeof d.now === 'number') saveOffset((offset = d.now - (sent + got) / 2));
    return d;
  };
  const load = async (entry = false, limitMs = fnTimeoutMs) => cleanState(await act('state', [entry], limitMs));
  return {
    kind: 'supabase',
    now: () => Math.floor(deviceNow() + offset),
    load: (entry?: boolean) => load(entry),
    async buyCat() {
      let d: Record<string, unknown>;
      try {
        d = await call('buy_character', { p_game: 'village', p_id: 'cat' });
      } catch (e) {
        if (e instanceof ApiError) return { result: { ok: false, reason: /need login/.test(e.message) ? 'login' : 'error' }, state: null };
        // 시간 초과 · 통신 끊김: 서버에서는 샀을 수 있으니 마을을 다시 읽어 본다 (buy_character 는 이미 샀으면 owned 라 두 번 빠지지 않는다)
        // 다시 읽기는 Edge Function 을 거친다 (차가운 시작 · 다시 하기가 있을 수 있어 함수 시간 제한만큼 기다린다 — 짧으면 샀는데도 '실패'로 보인다)
        const state = await load(false, fnTimeoutMs).catch(() => null);
        if (state?.catOwned) return { result: { ok: true, siaCoins: state.sia, price: CAT_PRICE }, state };
        return { result: { ok: false, reason: 'network' }, state };
      }
      const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
      const reason = (['owned', 'coin', 'condition'] as const).find((x) => x === d.reason);
      const result: CatBuy = { ok: d.ok === true, reason, have: n(d.have), need: n(d.need), siaCoins: n(d.siaCoins), price: n(d.price) };
      if (!result.ok && !reason) result.reason = 'error';
      // 샀으면 마을을 다시 읽는다 (해피코인 · 이사 · 주민 집 한 채 더). 못 읽어도 산 것은 그대로
      let state: VillageState | null = null;
      if (result.ok || reason === 'owned') state = await load().catch(() => null);
      return { result, state };
    },
    async build(type, x, y) {
      const d = await act('build', [type, x, y]);
      return { state: cleanState(d), id: String(d.id ?? '') };
    },
    move: async (id, x, y) => cleanState(await act('move', [id, x, y])),
    async harvest(ids) {
      const d = await act('harvest', [ids]);
      const h = (d.harvest ?? {}) as Partial<HarvestResult>;
      return { state: cleanState(d), harvest: { per: h.per ?? {}, gained: h.gained ?? {}, exp: Number(h.exp) || 0, lost: Number(h.lost) || 0, rooster: Number(h.rooster) || 0, master: typeof h.master === 'string' ? h.master : null } };
    },
    upgrade: async (id, charcoal) => cleanState(await act('upgrade', charcoal ? [id, true] : [id])),
    claimGoal: async () => cleanState(await act('claim_goal', [])),
    craft: async (id, n, recipe) => cleanState(await act('craft', recipe ? [id, n, recipe] : [id, n])),
    async sell(res, n) {
      const d = await act('sell', [res, n]);
      return { state: cleanState(d), sold: Number(d.sold) || 0 };
    },
    store: async (id) => cleanState(await act('store', [id])),
    place: async (id, x, y) => cleanState(await act('place', [id, x, y])),
    turn: async (id, dir) => cleanState(await act('turn', [id, dir])),
    expand: async () => cleanState(await act('expand', [])),
    feast: async (withFish, table) => cleanState(await act('feast', table ? [withFish === true, true] : withFish ? [true] : [])),
    async fishCast(lakeId) {
      const d = await act('fish_cast', [lakeId]);
      return { state: cleanState(d), bite: num0((d.cast as { bite?: unknown } | undefined)?.bite) };
    },
    async fishReel(dt) {
      const d = await act('fish_reel', [Math.max(0, Math.round(dt))]);
      return { state: cleanState(d), fish: cleanFishResult(d.fish) };
    },
    assign: async (resident, building) => cleanState(await act('assign', [resident, building])),
    async requestDone(slot) {
      const d = await act('request_done', [slot]);
      return { state: cleanState(d), gift: typeof d.gift === 'string' ? d.gift : null };
    },
    async fun(name, args = []) {
      const d = await act(name, args);
      return { state: cleanState(d), out: d };
    },
    festLook: async () => cleanFest((await act('fest_look')).fest),
    requestSkip: async (slot) => cleanState(await act('request_skip', [slot])),
    dailyClaim: async (slot) => cleanState(await act('daily_claim', [slot])),
    async ranking() {
      // village_ranking 뷰: 번영도 높은 순 → 먼저 달성한 순 (place · total 은 뷰가 센다)
      const cols = 'user_id,nickname,village_name,level,prosperity,place,total';
      const view = () => (sb as SupabaseClient).from('village_ranking');
      const map = (r: Record<string, unknown>): RankRow => ({
        userId: String(r.user_id), nickname: String(r.nickname ?? ''), name: typeof r.village_name === 'string' ? r.village_name : '',
        level: num0(r.level), prosperity: num0(r.prosperity), place: num0(r.place),
      });
      const [{ data, error }, adm] = await Promise.all([
        view().select(cols).order('place', { ascending: true }).limit(100),
        // 관리자 마을 목록은 못 읽어도 랭킹은 보여 준다
        (sb as SupabaseClient).from('village_admin_villages').select('user_id,nickname,village_name,level,prosperity').order('prosperity', { ascending: false }).limit(20),
      ]);
      if (error) throw new Error('network');
      const admins = ((adm.data ?? []) as Record<string, unknown>[]).map((r) => ({ ...map(r), place: 0 }));
      const rows = ((data ?? []) as Record<string, unknown>[]).map(map);
      let mine = rows.find((r) => r.userId === uid) ?? null;
      let total = num0((data as Record<string, unknown>[] | null)?.[0]?.total);
      if (uid && !mine && rows.length >= 100) {
        const res = await view().select(cols).eq('user_id', uid).maybeSingle();
        if (res.data) {
          mine = map(res.data as Record<string, unknown>);
          total = num0((res.data as Record<string, unknown>).total);
        }
      }
      return { rows, mine, total, admins };
    },
    visit: async (id) => cleanVisit(await call('village_visit', { p_user: id })),
    async praise(id) {
      // 148: 칭찬도 village-action (내 마을은 규칙으로, 받는 쪽 기록은 SQL village_praise_commit). 답 = 내 마을 상태 + visit
      const d = await act('praise', [id]);
      return { state: cleanState(d), visit: cleanVisit(d.visit) };
    },
    // 163: 서리도 village-action (두 마을을 규칙으로, 저장은 SQL village_seori_commit — 두 version 을 본다). 성공은 서버가 뽑는다
    seoriLook: async (id) => cleanSeoriLook((await act('seori_look', [id])).look),
    async seori(id, buildingId) {
      const d = await act('seori', [id, buildingId]);
      return { state: cleanState(d), visit: cleanVisit(d.visit), seori: cleanSeoriResult(d.seori) };
    },
    praiseInbox: async () => cleanInbox(await call('village_praise_inbox')),
    async praiseSeen(at) {
      await call('village_praise_seen', { p_at: at });
    },
    rename: async (name) => cleanState(await act('rename', [name])),
    adminSetState: async (state) => cleanState(await act('admin_set_state', [state])),
    async monuments() {
      const d = await act('monuments', []);
      return { state: cleanState(d), stats: cleanStats(d.stats) };
    },
  };
}

/** 서버가 준 게임 기록을 다듬는다 (없는 값은 0. _shared/village/state-json.ts — Edge Function 과 같이 쓴다) */
export { cleanStats };

let api: VillageApi | null = null;
export async function getApi(user: { id: string; name: string }): Promise<VillageApi> {
  if (api) return api;
  if (LOCAL_MODE) {
    const store = browserStore();
    seedLocal(store);
    const fast = Math.max(1, Math.min(100000, Number(params.get('fast')) || 1));
    // 다른 게임의 기록은 주소로 정한다:  ?mon=tank_wins:10,surv_field:1,twelve_floor:30  (없으면 조금씩 해 본 것으로 — 열두길 · 오늘의 도전 · 레이스 주간은 몇 개만 열리고 나머지는 몇 / 몇)
    const stats = noStats();
    for (const part of (params.get('mon') ?? 'tank_wins:3,volley_wins:12,race_plays:1,surv_field:1,matgo_wins:1,twelve_keys:7,twelve_final:1,twelve_hard:0,twelve_floor:18,daily_days:4,daily_first:0,race_week_top:1').split(',')) {
      const [k, v] = part.split(':');
      if ((STAT_IDS as readonly string[]).includes(k)) stats[k as StatId] = Math.max(0, Math.floor(Number(v) || 0));
    }
    // ?admin=1 관리자 계정처럼 (최고 레벨 · 짓기 제한 없음 · 값 없음 · [전시 마을로 꾸미기])
    return (api = createLocalApi(store, undefined, fast, user, stats, params.get('admin') === '1'));
  }
  return (api = createSupabaseApi(await worldSupabase(), undefined, undefined, user.id));
}

const kstDayOf = (ms: number) => Math.floor((ms + 9 * 3600_000) / 86400_000) - 20454;

/** 테스트 모드의 다 자란 마을 (?town=1, 화면 확인용): 12×12 땅, 수확 방울은 가득 찬 채로 */
function makeTown(now: number): VillageState {
  const s = newVillage(now);
  Object.assign(s.profile, { level: 16, exp: 0, landStage: 2, goal: 60, name: '시험 마을' });
  Object.assign(s.profile.resources, { rice: 3000, wood: 3000, stone: 3000, cake: 200, coin: 9000, special: 5 });
  s.sia = 200;
  s.buildings[0].level = 7;
  const list: [BuildingType, number, number, number][] = [
    ['paddy', 5, 5, 1], ['paddy', 6, 5, 2], ['paddy', 7, 5, 4], ['paddy', 8, 5, 6], ['paddy', 9, 5, 8], ['paddy', 10, 5, 10],
    ['lumber', 12, 5, 2], ['lumber', 13, 5, 5], ['lumber', 14, 5, 9],
    ['house', 5, 7, 1], ['house', 6, 7, 3], ['house', 7, 7, 4], ['house', 8, 7, 6], ['house', 9, 7, 8], ['house', 10, 7, 10], ['house', 11, 7, 2], ['house', 12, 7, 5],
    ['storage', 5, 9, 3], ['storage', 6, 9, 6], ['market', 7, 9, 4], ['quarry', 5, 11, 3], ['quarry', 6, 11, 7], ['mill', 7, 11, 5], ['jar', 8, 11, 8],
    ['pavilion', 12, 9, 2], ['feast', 12, 12, 1], ['shrine', 5, 13, 3],
    ['road', 9, 11, 1], ['road', 10, 11, 1], ['road', 11, 11, 1], ['road', 11, 10, 1], ['road', 11, 9, 1],
    ['tree', 14, 9, 1], ['tree', 14, 10, 1], ['flower', 11, 12, 1], ['lantern', 8, 13, 1], ['lantern', 10, 13, 1], ['pond', 14, 11, 1], ['stonetower', 15, 11, 1],
    ['well', 11, 14, 1], ['jangseung', 7, 13, 1], ['sotdae', 14, 14, 1], ['haystack', 4, 5, 1], ['scarecrow', 4, 6, 1], ['stonewall', 15, 5, 1], ['bench', 9, 13, 1],
    ['mon_tank1', 13, 7, 1], ['mon_def12', 14, 7, 1], ['gift_rat', 15, 7, 1],
  ];
  list.forEach(([type, x, y, level], i) => s.buildings.push({ id: `town-${i}`, type, level, x, y, state: 'done', finishAt: null, startAt: null, collectedAt: now - 14 * 3600_000, jobN: 0, banked: 0, accFrom: 0 }));
  // 하나는 업그레이드 중 (진행 막대)
  const up = s.buildings.find((b) => b.id === 'town-7')!;
  Object.assign(up, { state: 'upgrading', startAt: now - 600_000, finishAt: now + 1200_000 });
  s.residents = (['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep'] as ResidentId[]).map((id, i) => ({ id, affinity: [100, 60, 30, 12, 5, 0, 0, 0][i], building: null, gifted: i === 0 }));
  s.residents[1].building = 'town-5';
  s.residents[2].building = 'town-8';
  s.monuments = ['mon_tank1', 'mon_def12'];
  refresh(s, now);
  return s;
}

/** 테스트 모드의 이웃 마을 셋 */
function makeBots(): { id: string; nick: string; state: VillageState }[] {
  const mk = (id: string, nick: string, name: string, level: number, list: [BuildingType, number, number, number][], residents: [ResidentId, number][], praise: number) => {
    const s = newVillage(0, `${id}-hall`);
    s.profile.name = name;
    s.profile.level = level;
    s.profile.praiseCount = praise;
    s.buildings[0].level = Math.min(10, Math.max(1, Math.floor(level / 3)));
    list.forEach(([type, x, y, lv], i) => s.buildings.push({ id: `${id}-${i}`, type, level: lv, x, y, state: 'done', finishAt: null, startAt: null, collectedAt: 0, jobN: 0, banked: 0, accFrom: 0 }));
    s.residents = residents.map(([rid, affinity]) => ({ id: rid, affinity, building: null, gifted: false }));
    refresh(s, 1000 + level);
    return { id, nick, state: s };
  };
  return [
    mk('bot-1', '달토끼', '달빛 마을', 12, [['paddy', 6, 6, 5], ['paddy', 7, 6, 5], ['paddy', 8, 6, 4], ['house', 6, 8, 3], ['house', 7, 8, 3], ['house', 8, 8, 2], ['lumber', 12, 6, 4], ['lumber', 13, 6, 4], ['storage', 12, 8, 4], ['market', 13, 8, 3], ['quarry', 6, 12, 3], ['mill', 7, 12, 3], ['jar', 8, 12, 2], ['pond', 12, 12, 1], ['lantern', 13, 12, 1], ['tree', 11, 12, 1], ['flower', 12, 13, 1], ['road', 9, 11, 1], ['road', 10, 11, 1]], [['rat', 40], ['ox', 20], ['tiger', 12], ['rabbit', 5], ['dragon', 0]], 4),
    mk('bot-2', '솔바람', '', 6, [['paddy', 6, 6, 3], ['paddy', 7, 6, 2], ['house', 12, 6, 2], ['house', 13, 6, 1], ['lumber', 6, 12, 2], ['storage', 7, 12, 2], ['market', 12, 12, 1], ['tree', 13, 13, 1]], [['rat', 12], ['ox', 3]], 1),
    mk('bot-3', '새싹이', '새싹 마을', 2, [['paddy', 6, 6, 1], ['house', 7, 6, 1]], [['rat', 0]], 0),
  ];
}

/**
 * 테스트 모드의 마을을 주소로 정한다 (헤드리스 확인용):
 *   ?fresh=1 처음 상태로 · ?rice=500&wood=500&stone=&cake=&coin=&special= 자원 · ?sia=100 해피코인 · ?land=2 땅 단계 · ?aff=95 친밀도 · ?lv=5 마을 레벨 · ?goal=7 목표 번호 · ?fast=60 시간을 60배로
 *   ?town=1 다 자란 마을로 바꾼다 (건물 모습 1 · 2 · 3단계, 가득 찬 수확 방울, 주민 여덟, 특별 건물 · 장식물 · 기념물 · 길)
 *   고양이: ?cat=1 산 것으로 · ?cat=0 안 샀고 조건은 넘음(땅 3단계 이상, [주민]에 열기 버튼) · ?cat=cond 안 샀고 조건 미달(땅 1단계)
 */
function seedLocal(store: Store) {
  if (params.get('fresh') === '1') store.removeItem(LOCAL_KEY);
  const keys = [...RES_IDS, 'lv', 'goal', 'sia', 'land', 'aff', 'town', 'cat', 'praised'].filter((k) => params.get(k) !== null);
  if (keys.length === 0) return;
  let d: { state?: unknown; seq?: number; skew?: number; praise?: LocalPraises } = {};
  try {
    d = JSON.parse(store.getItem(LOCAL_KEY) ?? '{}') ?? {};
  } catch {
    /* 처음 상태 */
  }
  const t0 = Date.now() + (Number(d.skew) || 0);
  const s = params.get('town') === 'showcase' ? makeShowcase(t0) : params.get('town') === '1' ? makeTown(t0) : d.state ? cleanState(d.state) : newVillage(t0);
  const num = (k: string, max: number) => Math.max(0, Math.min(max, Math.floor(Number(params.get(k)) || 0)));
  for (const k of RES_IDS) if (params.get(k) !== null) s.profile.resources[k] = num(k, 1e9);
  if (params.get('lv') !== null) {
    s.profile.level = Math.max(1, num('lv', CONST.max_level));
    s.profile.exp = Math.min(s.profile.exp, (LEVEL_EXP[s.profile.level - 1] ?? 1) - 1);
  }
  if (params.get('sia') !== null) s.sia = num('sia', 1e9);
  if (params.get('land') !== null) s.profile.landStage = num('land', 6);
  // ?aff=95 이사 온 주민 모두의 친밀도 점수
  if (params.get('aff') !== null) for (const r of s.residents) r.affinity = num('aff', 1000);
  if (params.get('goal') !== null) {
    s.profile.goal = num('goal', GOALS.length);
    s.profile.goalProgress = 0;
  }
  const cat = params.get('cat');
  if (cat === '1') s.catOwned = true;
  else if (cat === '0' || cat === 'cond') {
    s.catOwned = false;
    s.residents = s.residents.filter((r) => r.id !== 'cat');
    s.profile.landStage = cat === '0' ? Math.max(s.profile.landStage, CAT_LAND_STAGE) : Math.min(s.profile.landStage, 1);
  }
  // ?praised=3 방금 받은 칭찬 3개 (이웃 셋이 돌아가며) · ?praised=0 받은 칭찬 없음
  if (params.get('praised') !== null) {
    const n = num('praised', 40);
    d.praise = { seenAt: t0 - 3600_000, log: Array.from({ length: n }, (_, i) => ({ from: `bot-${n === 2 ? 1 : (i % 3) + 1}`, at: t0 - 60_000 * (1 + i * 7) })) };
  }
  store.setItem(LOCAL_KEY, JSON.stringify({ ...d, state: s }));
}
