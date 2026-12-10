import type { SupabaseClient } from '@supabase/supabase-js';
import { POTION_SIZES } from '../data/economy';
import { isHero } from '../data/heroes';
import type { Mode } from '../data/regions';
import { towerCoins } from '../data/tower';
import { applyReport, checkReport, checkStart, dropCtx, emptyProfile, loadoutOf, setHero, setMode, type FinishResult, type RunReport, type TwelveProfile } from '../game/progress';
import { TWELVE_REPLAY, decodeLog, splitLog, type RunInit } from '../game/replay';
import { buy, claim, enhance, equip, scrap, sell, setLock, unequip } from '../game/rules';
import { applyTowerFloor, beginTower, checkTowerFloor, checkTowerStart, endTower, type TowerFloorResult, type TowerRun } from '../game/tower';
import { normalize } from '../../../../supabase/functions/_shared/twelve/state-json.ts';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, mapRunStats } from '../../../../supabase/functions/_shared/twelve/missions.ts';
import { LOCAL_MODE } from './local';
import { worldSupabase } from './world';

/**
 * 기록 저장 (PRD '저장과 서버'): 맵을 시작할 때 start, 끝날 때 finish, 쉼터에서 사고·강화하고·장비를 바꿀 때마다.
 * - 테스트 모드(?local=1): 같은 규칙(src/game/progress.ts · rules.ts)으로 이 기기에만 저장한다 (createLocalApi).
 * - 서버: Edge Function twelve-action (139_twelve_action.sql, createSupabaseApi) — 같은 규칙 파일(supabase/functions/_shared/twelve)을 서버 시각으로 돌린다.
 *   동작 이름은 예전 RPC 에서 'twelve_' 를 뺀 것, 인자는 그 RPC 의 순서, 답은 예전 RPC 와 같은 모양. 경험치·엽전·드랍은 서버가 계산한다.
 */

export class ApiError extends Error {}

export interface StartInfo {
  /** 판 번호 ('' = 기록되지 않는 판) */
  run: string;
  /** 서버 씨앗 (드랍 · 전투 무작위가 여기서 나온다 — 서버가 같은 씨앗으로 판을 다시 돌려 본다) */
  seed: number;
  /** 전투를 만드는 데 쓸 것 (서버가 적어 둔 장비 능력치 · 물약 · 드랍 판정 상태. 통신 실패로 기록되지 않는 판은 없다) */
  init?: RunInit;
  /** 시작 전에 못 보낸 결과를 먼저 보냈으면 그 뒤의 새 프로필 (화면이 이것으로 바꾼다) */
  profile?: TwelveProfile;
}

/**
 * 판 하나를 서버에 보내는 것: 서버가 다시 돌려 본다 (replay.ts).
 * from = 서버가 이미 받은(run_chunk) 간격 수, log = 그 뒤 끝까지의 입력. report = 기기가 낸 같은 결과 (테스트 모드 · 화면용)
 */
export interface RunSubmit {
  run: string;
  v: number;
  from: number;
  log: string;
  deaths: number;
  report: RunReport;
}

export interface TwelveApi {
  loadProfile(): Promise<TwelveProfile>;
  /** 판 시작 (거절이면 ApiError, 통신 실패면 run '' = 기록되지 않는 판) */
  start(map: string, mode: Mode, hero: string): Promise<StartInfo>;
  /** 판 결과 → 새 프로필과 결과 · 하루 미션 (통신 실패면 null: 보관해 두었다가 resend 로 다시 보낸다) */
  finish(sub: RunSubmit): Promise<{ profile: TwelveProfile; result: FinishResult; missions?: MissionView | null } | null>;
  /** 판 도중 입력 조각 (from 간격부터) → 서버가 지금까지 돌린 간격 수. 거절이면 ApiError, 통신 실패면 Error */
  chunk(run: string, from: number, log: string): Promise<number>;
  /** 못 보낸 결과 다시 보내기 → 서버에 들어간 수 (서버가 이미 받아 둔 판 'already finished' 도 센다: 기록을 다시 읽어야 한다) */
  resend(): Promise<number>;
  /** 보관해 둔 (못 보낸) 결과 수 */
  pending(): number;
  /** 모드 바꾸기 (보통 ↔ 어려움. 어려움은 보통 모드를 끝낸 뒤에) */
  setMode(mode: Mode): Promise<TwelveProfile>;
  /** 대표 대원 바꾸기 */
  setHero(hero: string): Promise<TwelveProfile>;
  equip(id: string): Promise<TwelveProfile>;
  unequip(slot: string): Promise<TwelveProfile>;
  lock(id: string, on: boolean): Promise<TwelveProfile>;
  /** 보관함 → 가방 (ids 가 없으면 들어가는 만큼 전부) */
  claim(ids?: string[]): Promise<TwelveProfile>;
  sell(ids: string[]): Promise<TwelveProfile>;
  scrap(ids: string[]): Promise<TwelveProfile>;
  enhance(id: string): Promise<TwelveProfile>;
  /** what = 장비 id · 'potion:<0|1>:<0~2>' · 'bag' */
  buy(what: string, n?: number): Promise<TwelveProfile>;
  /** 끝없는 탑에 들어간다 (floor = 1 또는 깬 보스 층의 다음 층). 거절이면 ApiError, 통신 실패면 Error */
  towerStart(floor: number, hero: string): Promise<TowerStart>;
  /** 깬 층 보고. log = 그 층의 입력 (서버가 다시 돌려 본다). time · potions = 기기가 낸 같은 값 (테스트 모드 · 답을 못 받았을 때).
   * 답을 못 받았으면 탑 판을 다시 읽어(tower_run) 서버가 그 층을 받았는지 본다: 받았으면 상태를 다시 읽어 결과를 맞춰 돌려주고,
   * 받지 않은 것이 확실하면 null (그 층의 입력으로 tower_end), 알 수 없으면 'unknown' (입력 없이 tower_end — 잘못 빼지 않게) */
  towerFloor(run: string, floor: number, time: number, potions: number[][], log: string): Promise<{ profile: TwelveProfile; result: TowerFloorResult; missions?: MissionView | null } | null | 'unknown'>;
  /** 탑 판 끝 (쓰러졌거나 그만뒀다). log = 마지막 층의 입력 (서버는 그 층에서 쓴 물약을 뺀다), potions = 기기가 낸 같은 값 (통신 실패면 null) */
  towerEnd(run: string, potions: number[][], log: string): Promise<TwelveProfile | null>;
  /** 오늘의 미션 + 내 진행 (mission_today('twelve'), 20261207085547_puzzle_missions_cleanup.sql) */
  missions(): Promise<MissionView>;
}

export interface TowerStart {
  run: string;
  /** 보상 판정 씨앗 (서버만 쓴다) */
  seed: number;
  /** 체크포인트에서 시작했을 때 더해지는 시간 (초) */
  base: number;
  /** 전투를 만드는 데 쓸 것 (서버가 적어 둔 장비 능력치 · 물약) */
  init?: RunInit;
}

export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memory = new Map<string, string>();
const memStore: Store = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v), removeItem: (k) => void memory.delete(k) };
export const safeStore = (): Store => {
  try {
    localStorage.setItem('__t', '1');
    localStorage.removeItem('__t');
    return localStorage;
  } catch {
    return memStore;
  }
};

/** 저장된 값(기기·서버)을 프로필 모양으로 — 서버(twelve-action)와 같은 파서 (supabase/functions/_shared/twelve/state-json.ts) */
export { normalize };

/** 테스트 모드(?local=1)의 고양이: 해피코인이 없으니 구매를 흉내만 낸다 (이 기기에 적어 둔다) */
export const LOCAL_CAT_KEY = 'sia-twelve-local-cat';
export const localCatOwned = (store: Store = safeStore()) => store.getItem(LOCAL_CAT_KEY) === '1';
export const buyLocalCat = (store: Store = safeStore()) => store.setItem(LOCAL_CAT_KEY, '1');

export function createLocalApi(store: Store, key = 'sia-twelve-local-v2', clock: () => number = Date.now): TwelveApi {
  const cat = () => localCatOwned(store);
  const load = () => {
    try {
      return normalize(JSON.parse(store.getItem(key) ?? 'null'));
    } catch {
      return emptyProfile();
    }
  };
  const save = (p: TwelveProfile) => store.setItem(key, JSON.stringify(p));
  /** 규칙 하나를 적용하고 저장 (거절이면 ApiError) */
  const act = async (fn: (p: TwelveProfile) => string | null) => {
    const p = load();
    const why = fn(p);
    if (why) throw new ApiError(why);
    save(p);
    return p;
  };
  const seeds = new Map<string, number>();
  const towers = new Map<string, TowerRun>();
  let n = 0;
  // 하루 미션: 이 기기에 (서버 _mission_add 와 같은 셈 — addRun). 테스트 모드는 판을 다시 돌리지 않으니 기기의 결과로 센다
  const misKey = `${key}:missions`;
  const loadMis = (): LocalMissions => {
    let saved: LocalMissions | null = null;
    try {
      saved = JSON.parse(store.getItem(misKey) ?? 'null') as LocalMissions | null;
    } catch {
      /* 깨진 기록은 처음부터 */
    }
    return localDay(saved, kstDay(clock()));
  };
  const addMis = (st: Partial<Record<string, number>>) => {
    const m = loadMis();
    const { view } = addRun(MISSIONS, m, st);
    store.setItem(misKey, JSON.stringify(m));
    return view;
  };
  return {
    async missions() {
      const m = loadMis();
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    async loadProfile() {
      return load();
    },
    async start(map, mode, hero) {
      const why = checkStart(load(), map, mode, hero, cat());
      if (why) throw new ApiError(why);
      const run = `local-${Date.now()}-${n++}`;
      const seed = Math.floor(Math.random() * 0x7fffffff);
      seeds.set(run, seed);
      const p = load();
      return { run, seed, init: { v: TWELVE_REPLAY, lo: loadoutOf(p, hero as TwelveProfile['hero']), stock: p.potions.map((r) => [...r]), drops: dropCtx(p, map, mode, seed) } };
    },
    // 테스트 모드는 기기가 낸 결과를 그대로 쓴다 (다시 돌려 보지 않는다): 받은 간격 수만 센다
    async chunk(_run, from, log) {
      return from + decodeLog(log).ticks;
    },
    async finish({ report }) {
      const why = checkReport(report);
      if (why) throw new ApiError(why);
      const p = load();
      const result = applyReport(p, report, seeds.get(report.run) ?? 0);
      seeds.delete(report.run);
      save(p);
      return { profile: p, result, missions: addMis(mapRunStats(report, result.stars)) };
    },
    async resend() {
      return 0;
    },
    pending: () => 0,
    setMode: (mode) => act((p) => setMode(p, mode)),
    setHero: (hero) => act((p) => setHero(p, hero, cat())),
    equip: (id) => act((p) => equip(p, id)),
    unequip: (slot) => act((p) => unequip(p, slot)),
    lock: (id, on) => act((p) => setLock(p, id, on)),
    claim: (ids) => act((p) => claim(p, ids ?? [])),
    sell: (ids) => act((p) => sell(p, ids)),
    scrap: (ids) => act((p) => scrap(p, ids)),
    enhance: (id) => act((p) => enhance(p, id)),
    buy: (what, cnt = 1) => act((p) => buy(p, what, cnt)),
    async towerStart(floor, hero) {
      const p = load();
      const why = checkTowerStart(p, floor, hero, cat());
      if (why) throw new ApiError(why);
      // 한 번에 한 판: 끝내지 않은 앞 판은 여기서 끝난 것으로 한다
      for (const r of towers.values()) r.done = true;
      const init: RunInit = { v: TWELVE_REPLAY, lo: loadoutOf(p, hero as TowerRun['hero']), stock: p.potions.map((r) => [...r]) };
      const run = beginTower(p, floor, hero as TowerRun['hero'], `tower-${clock()}-${n++}`, Math.floor(Math.random() * 0x7fffffff), clock());
      towers.set(run.id, run);
      save(p);
      return { run: run.id, seed: run.seed, base: run.base, init };
    },
    async towerFloor(id, floor, time, potions) {
      const run = towers.get(id);
      if (!run) throw new ApiError('no run');
      const why = checkTowerFloor(run, floor, time, potions, clock());
      if (why) throw new ApiError(why);
      const p = load();
      const result = applyTowerFloor(p, run, floor, time, potions, clock());
      save(p);
      // 테스트 모드는 층을 다시 돌리지 않는다: 깬 층만 센다 (서버는 그 층의 요괴 · 정예 · 보스도)
      return { profile: p, result, missions: addMis({ floors: 1 }) };
    },
    async towerEnd(id, potions) {
      const run = towers.get(id);
      if (!run) throw new ApiError('no run');
      const p = load();
      const why = endTower(p, run, potions);
      if (why) throw new ApiError(why);
      towers.delete(id);
      save(p);
      return p;
    },
  };
}

// ---------- 서버 ----------

/** 보관해 둔(못 보낸) 판: 184 부터는 입력(RunSubmit 에서 report 를 뺀 것), 그 전에 보관된 것은 예전 보고(RunReport) */
type Pending = Omit<RunSubmit, 'report'> | RunReport;
const isSubmit = (r: Pending): r is Omit<RunSubmit, 'report'> => typeof (r as { log?: unknown }).log === 'string';

const PENDING_MAX = 5;
/** 함수 한 번의 제한 시간 (함수는 읽기 → 규칙 → 저장을 하고, 겹치면 다시 한다) */
const FN_TIMEOUT_MS = 20_000;
const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

interface FnAnswer {
  data: unknown;
  error: unknown;
}
/** Edge Function 을 부를 수 있는 것 (SupabaseClient · 테스트의 가짜) */
export interface FnClient {
  functions: { invoke(name: string, options: { body: unknown }): PromiseLike<FnAnswer> };
  /** 하루 미션 읽기 (mission_today) — 시험의 가짜에는 없을 수 있다 */
  rpc?(fn: string, args?: Record<string, unknown>): PromiseLike<FnAnswer>;
}
const nums = (list: string[]) => list.map(Number);

export function createSupabaseApi(sb: SupabaseClient | FnClient, uid: string, store: Store): TwelveApi {
  const pKey = `siatwelve:pending:${uid}`;
  const readPending = (): Pending[] => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? '[]');
      return Array.isArray(v) ? v.filter((r) => r && typeof r.run === 'string' && r.run) : [];
    } catch {
      return [];
    }
  };
  const writePending = (list: Pending[]) => {
    try {
      if (!list.length) store.removeItem(pKey);
      else store.setItem(pKey, JSON.stringify(list.slice(-PENDING_MAX)));
    } catch {
      /* 보관하지 못해도 게임은 계속 */
    }
  };
  const forget = (run: string) => writePending(readPending().filter((r) => r.run !== run));
  /**
   * 동작 하나 (twelve-action). 거절(400 · 401)은 ApiError(예전 raise exception 글자 그대로) — 다시 보내도 소용없다.
   * 그 밖(통신 실패 · 제한 시간 · 5xx)은 Error: 화면은 통신 문제로 다룬다
   */
  const call = async (action: string, args: unknown[] = []): Promise<unknown> => {
    let res: FnAnswer;
    try {
      res = await withTimeout((sb as FnClient).functions.invoke('twelve-action', { body: { action, args } }), FN_TIMEOUT_MS);
    } catch {
      throw new Error('network');
    }
    if (res.error) {
      const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
      const status = ctx?.status ?? 0;
      if (status === 400 || status === 401) {
        const j = (await ctx?.json?.().catch(() => null)) as { error?: unknown } | null;
        const m = /^[a-z][a-z ]+$/.exec(typeof j?.error === 'string' ? j.error : '');
        if (m) throw new ApiError(m[0]);
        // 게이트웨이가 만료된 JWT 를 막으면 본문이 { code, message } 라 error 글자가 없다 — 그래도 로그인 문제다
        if (status === 401) throw new ApiError('need login');
      }
      throw new Error('network');
    }
    return res.data;
  };
  /** 서버가 마지막으로 알려 준 프로필 (탑 층 보고를 다시 보냈을 때 '이미 받았는지'를 견줘 보는 데 쓴다) */
  let known: TwelveProfile | null = null;
  const keep = (p: TwelveProfile) => (known = p);
  const state = async (action: string, args: unknown[] = []) => keep(normalize(await call(action, args)));
  /** 탑 판마다 체크포인트에서 더해지는 시간 (초) */
  const towerBase = new Map<string, number>();
  /** 탑 판이 서버에 어디까지 기록됐는지 (tower_run — 바꾸는 것 없음). 읽지 못하면 'unknown' */
  const towerSeen = async (run: string): Promise<{ floor: number; done: boolean; profile: TwelveProfile } | 'unknown'> => {
    try {
      const d = (await call('tower_run', [run])) as { state?: unknown; tower?: { floor?: unknown; done?: unknown } };
      const floor = Number(d?.tower?.floor);
      if (!d?.state || !Number.isSafeInteger(floor)) return 'unknown';
      return { floor, done: d.tower?.done === true, profile: normalize(d.state) };
    } catch {
      return 'unknown';
    }
  };
  /** 판 도중 입력 조각 (twelve-action run_chunk) → 서버가 지금까지 돌린 간격 수 */
  const chunk = async (run: string, from: number, log: string) => {
    const d = (await call('run_chunk', [run, from, log])) as { ticks?: unknown };
    const t = Number(d?.ticks);
    if (!Number.isSafeInteger(t)) throw new Error('network');
    return t;
  };
  /** 보관한 판 하나를 보낸다: 쌓인 입력이 한 번에 받는 만큼보다 길면 조각으로 먼저 보내고(보관한 것도 그만큼 줄인다) 끝을 보낸다 */
  const finishArgs = async (r: Pending): Promise<unknown> => {
    // 184 전에 시작해 보관된 판: 예전 모양 그대로 (서버는 그 판만 예전처럼 받는다)
    if (!isSubmit(r)) {
      return { time: Math.floor(r.time), cleared: r.cleared, kills: r.kills, elites: r.elites, boss: r.boss, chest: r.chest, deaths: r.deaths, potions: r.potions ?? null };
    }
    let { from, log } = r;
    const parts = splitLog(log);
    while (parts.length > 1) {
      const piece = parts.shift()!;
      from = await chunk(r.run, from, piece);
      log = parts.join(',');
      writePending(readPending().map((x) => (x.run === r.run ? { ...r, from, log } : x)));
    }
    return { v: r.v, from, log: parts[0], deaths: r.deaths };
  };
  const send = async (r: Pending) => {
    const data = (await call('finish', [r.run, await finishArgs(r)])) as { state: unknown; result: Partial<FinishResult> & { missions?: unknown } };
    const res = data.result ?? {};
    const result: FinishResult = {
      exp: Number(res.exp) || 0,
      coins: Number(res.coins) || 0,
      ups: Number(res.ups) || 0,
      level: Number(res.level) || 1,
      stars: Number(res.stars) || 0,
      newStars: Number(res.newStars) || 0,
      first: !!res.first,
      joined: typeof res.joined === 'string' && isHero(res.joined) ? res.joined : null,
      gift: Number(res.gift) || 0,
      siaCoin: !!res.siaCoin,
      items: (Array.isArray(res.items) ? res.items : []).map((it) => ({ id: String(it.id), base: String(it.base), plus: 0, lock: false, box: !!it.box })),
      stones: Number(res.stones) || 0,
      potions: [0, 1].map((s) => Array.from({ length: POTION_SIZES }, (_, z) => Number(res.potions?.[s]?.[z]) || 0)),
      key: !!res.key,
      starItem: typeof res.starItem === 'string' ? res.starItem : null,
      sold: Number(res.sold) || 0,
    };
    return { profile: keep(normalize(data.state)), result, missions: normalizeMissions(MISSIONS, res.missions) };
  };
  let sending: Promise<number> | null = null;
  /** 다시 보낸 판을 서버가 이미 받아 두었다 ('already finished' — 지난번 답만 못 받았다): known 이 옛것이라 twelve_state 로 다시 읽어야 한다 */
  let stale = false;
  const resend = () => {
    sending ??= (async () => {
      let n = 0;
      for (const r of readPending()) {
        try {
          await send(r);
          n++;
          forget(r.run);
        } catch (e) {
          // 로그인이 풀렸으면 보관한 채로 둔다 (다시 로그인한 뒤 보낸다)
          if (e instanceof ApiError && e.message === 'need login') break;
          if (e instanceof ApiError) {
            forget(r.run);
            if (e.message === 'already finished') {
              stale = true;
              n++;
            }
          }
        }
      }
      return n;
    })().finally(() => (sending = null));
    return sending;
  };
  const loadProfile = async () => {
    const p = await state('state');
    stale = false;
    return p;
  };
  return {
    loadProfile,
    async missions() {
      const c = sb as FnClient;
      if (!c.rpc) throw new Error('no rpc');
      const res = await withTimeout(c.rpc('mission_today', { p_game: 'twelve' }), FN_TIMEOUT_MS);
      const m = res.error ? null : normalizeMissions(MISSIONS, res.data);
      if (!m) throw new Error('bad missions');
      return m;
    },
    async start(map, mode, hero) {
      // 못 보낸 결과가 있으면 새 판을 시작하기 전에 먼저 보낸다 (새 판과 시간이 겹치면 서버가 받지 않는다)
      const sent = readPending().length ? await resend().catch(() => 0) : 0;
      // 기록을 새로 읽었다 (앞서 resend 가 stale 을 남기고 화면의 loadProfile 이 실패했던 때도 — 이때 sent 는 0 이다)
      let reloaded = false;
      if (stale) {
        // 서버가 이미 받아 둔 판이 있었다: 그 판의 결과가 들어간 기록을 새로 읽는다 (못 읽으면 다음에 다시)
        try {
          await loadProfile();
          reloaded = true;
        } catch {
          /* 통신 실패: 판은 그대로 시작한다 */
        }
      }
      // 보낸 결과가 있거나 기록을 새로 읽었으면 새 프로필을 함께 돌려준다 (화면의 프로필이 옛것으로 남지 않게)
      const fresh = (sent > 0 || reloaded) && known ? { profile: known } : {};
      try {
        const d = (await call('start', [map, mode, hero])) as { run?: string; seed?: number; init?: RunInit };
        return { run: String(d.run ?? ''), seed: Number(d.seed) || 0, init: d.init && typeof d.init === 'object' ? d.init : undefined, ...fresh };
      } catch (e) {
        if (e instanceof ApiError) throw e;
        return { run: '', seed: Math.floor(Math.random() * 0x7fffffff), ...fresh };
      }
    },
    chunk,
    async finish(sub) {
      if (!sub.run) return null;
      // 보내기 전에 먼저 보관 (보내는 도중 창이 닫혀도 남게). 화면용 report 는 빼고 둔다
      const keep: Pending = { run: sub.run, v: sub.v, from: sub.from, log: sub.log, deaths: sub.deaths };
      writePending([...readPending().filter((r) => r.run !== sub.run), keep]);
      try {
        const out = await send(keep);
        forget(sub.run);
        return out;
      } catch (e) {
        if (e instanceof ApiError) {
          if (e.message !== 'need login') forget(sub.run);
          throw e;
        }
        return null;
      }
    },
    resend,
    pending: () => readPending().length,
    setMode: (mode) => state('set_mode', [mode]),
    setHero: (hero) => state('set_hero', [hero]),
    equip: (id) => state('equip', [Number(id)]),
    unequip: (slot) => state('unequip', [slot]),
    lock: (id, on) => state('lock', [Number(id), on]),
    claim: (list) => state('claim', [nums(list ?? [])]),
    sell: (list) => state('sell', [nums(list)]),
    scrap: (list) => state('scrap', [nums(list)]),
    enhance: (id) => state('enhance', [Number(id)]),
    buy: (what, n = 1) => state('buy', [what, n]),
    async towerStart(floor, hero) {
      const d = (await call('tower_start', [floor, hero])) as { run?: string; seed?: number; base?: number; init?: RunInit };
      if (!d?.run) throw new Error('no run');
      towerBase.clear();
      towerBase.set(String(d.run), Number(d.base) || 0);
      return { run: String(d.run), seed: Number(d.seed) || 0, base: Number(d.base) || 0, init: d.init && typeof d.init === 'object' ? d.init : undefined };
    },
    async towerFloor(run, floor, time, _potions, log) {
      const before = known;
      /** 서버가 받은 층의 결과를 지금 상태와 앞 상태의 차이로 맞춘다 (답을 못 받았을 때). sure = 서버가 그 층을 받은 것이 확실 */
      const recovered = (now: TwelveProfile, sure: boolean) => {
        // 층을 받았으면 엽전이 그 층 몫만큼 늘어 있다 (탑 도중에는 엽전이 줄지 않고, 장신구 보너스는 늘리기만 한다)
        let coins = before ? now.coins - before.coins : 0;
        // 관리자 계정은 twelve_state 가 엽전·강화석을 1만으로 되돌린다 (102·103): 그러면 엽전으로는 알 수 없다 → 탑 기록·층 수로 판정한다
        const reset = coins < towerCoins(floor) && now.coins === ADMIN_FILL && now.stones === ADMIN_FILL;
        const b = before?.tower;
        const t = now.tower;
        const recMoved = !!t && (!b || t.floor !== b.floor || t.time !== b.time || t.cps[String(floor)] !== b.cps[String(floor)]);
        const got = sure || coins >= towerCoins(floor) || (reset && !!t && (recMoved || t.floor >= floor));
        if (!got) return null;
        if (reset || !before) coins = towerCoins(floor);
        else coins = Math.max(0, coins);
        keep(now);
        const had = new Set((before?.items ?? now.items).map((it) => it.id));
        const total = (towerBase.get(run) ?? 0) + Math.floor(time);
        return {
          profile: now,
          result: {
            floor,
            coins,
            stones: before ? Math.max(0, now.stones - before.stones) : 0,
            items: now.items.filter((it) => !had.has(it.id)).map((it) => ({ ...it })),
            // 답을 못 받아 알 수 없다 (받았다면 지갑에는 들어가 있다)
            siaCoin: false,
            time: total,
            best: !!now.tower && now.tower.floor === floor && now.tower.time === total && !(before?.tower && before.tower.floor === floor && before.tower.time === total),
          },
        };
      };
      // 통신 문제면 한 번 더 보내 본다 (서버는 같은 층을 두 번 받지 않는다: 이미 받았으면 'bad floor')
      for (let i = 0; i < 2; i++) {
        try {
          const data = (await call('tower_floor', [run, floor, { v: TWELVE_REPLAY, log }])) as { state: unknown; result: Partial<TowerFloorResult> & { missions?: unknown } };
          const res = data.result ?? {};
          return {
            profile: keep(normalize(data.state)),
            result: {
              floor: Number(res.floor) || floor,
              coins: Number(res.coins) || 0,
              stones: Number(res.stones) || 0,
              items: (Array.isArray(res.items) ? res.items : []).map((it) => ({ id: String(it.id), base: String(it.base), plus: 0, lock: false, box: !!it.box })),
              siaCoin: !!res.siaCoin,
              time: Number(res.time) || 0,
              best: !!res.best,
            },
            missions: normalizeMissions(MISSIONS, res.missions),
          };
        } catch (e) {
          if (!(e instanceof ApiError)) continue;
          // 다시 보낸 것이 'bad floor' 면 앞 요청이 닿았는데 답만 못 받은 것일 수 있다 → 탑 판을 다시 읽어 확인한다
          if (i === 0 || e.message !== 'bad floor') throw e;
          const seen = await towerSeen(run);
          if (seen === 'unknown') {
            if (!before) throw e;
            // 탑 판을 못 읽으면 예전처럼 엽전 · 탑 기록으로 판정한다
            let now: TwelveProfile;
            try {
              now = normalize(await call('state'));
            } catch {
              return 'unknown';
            }
            const r = recovered(now, false);
            if (!r) throw e;
            return r;
          }
          if (seen.floor < floor) throw e;
          return recovered(seen.profile, true)!;
        }
      }
      // 두 번 다 답을 못 받았다: 서버가 그 층을 받았는지 탑 판을 다시 읽어 본다
      // (받았는데 '기록 안 됨' 으로 끝내면 tower_end 가 다음 층 자리에서 이 층의 입력을 다시 돌려 물약을 잘못 빼거나 거절된다)
      const seen = await towerSeen(run);
      if (seen === 'unknown') return 'unknown';
      if (seen.floor >= floor && !seen.done) return recovered(seen.profile, true)!;
      if (seen.floor >= floor) return 'unknown';
      keep(seen.profile);
      return null;
    },
    async towerEnd(run, _potions, log) {
      try {
        const p = await state('tower_end', [run, { v: TWELVE_REPLAY, log }]);
        towerBase.delete(run);
        return p;
      } catch (e) {
        if (e instanceof ApiError) throw e;
        return null;
      }
    },
  };
}

/** 관리자 계정이 twelve_state 를 부를 때마다 맞춰지는 엽전 · 강화석 (102_admin_coins.sql · 103_twelve_admin_stones.sql) */
const ADMIN_FILL = 10000;

let api: TwelveApi | null = null;
/** uid = 로그인한 사람 (테스트 모드는 'local') */
export async function getApi(uid: string): Promise<TwelveApi> {
  if (api) return api;
  if (LOCAL_MODE) return (api = createLocalApi(safeStore()));
  return (api = createSupabaseApi(await worldSupabase(), uid, safeStore()));
}
