import type { SupabaseClient } from '@supabase/supabase-js';
import { CHAR_IDS, MAPS, VerifyError, YOKAI_RULES, verifyRun, type EndWhy, type VerifiedRun } from '../rules.ts';
import { loadCharacters, worldSupabase, type BuyCharacterResult } from './world.ts';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, missionStats } from '../../../../supabase/functions/_shared/yokai/missions.ts';

export type { MissionView };

/**
 * 시아요괴행 서버 통신 (20261208030521_yokai.sql · yokai-finish). 화면은 이 파일의 YokaiApi 만 쓴다.
 *
 *   getApi(local, uid)              → YokaiApi (local 이거나 uid 가 없으면 이 기기에만: createLocalApi)
 *   api.state()                     → YokaiInfo  깬 맵 · 맵별 최고 기록(시간 · 점수) · 쓸 수 있는 캐릭터 · 도감 · 해피코인 · 순위.
 *                                      보관한 끝 기록이 있으면 먼저 보내 본다.
 *   api.start(map, character)       → StartResult { run, seed, map, character }   맵 n 은 n−1 을 깨야 열림 (관리자는 모두).
 *                                      거절은 ApiError: 'game closed' · 'old rules' · 'locked map' · 'locked character' · 'bad character' · 'bad map'
 *   api.finish(report)              → FinishResult | null   판이 끝났을 때 (깸 · 게임 오버)
 *   api.giveUp(report)              → FinishResult | null   그만둘 때: 그때까지의 기록 (서버는 실패로 본다)
 *                                      null = 보내지 못함 (기기에 보관했다가 다음 state() · finish() 때 다시 보낸다).
 *                                      서버가 거절하면 throw 하지 않고 { verified: false, reason } (보관하지 않는다).
 *   api.missions()                  → MissionView  오늘의 미션 3개 + 내 진행 (mission_today('yokai'), 20261208070357_yokai_missions.sql).
 *                                      보상은 yokai-finish 가 판을 받을 때 서버가 준다 (FinishResult.missions)
 *   api.rankings(map | null)        → { rows, mine, total }  map = 그 맵 최단 시간, null = 전체 점수 (맵마다 최고 점수 합)
 *   api.ownedCat() · catProgress() · buyCat()   (shared/characters.js, 고양이 = 3맵을 깨면 해피코인 80개)
 *
 *   RunReport = { run, log, rules: YOKAI_RULES }  log = LogWriter 로 틱마다 입력을 적은 것 (판이 끝난 뒤 틱은 넣지 않는다)
 * 테스트 모드(?local=1 &all=1 &coins=500 &reset=1): LOCAL_MODE · LOCAL_ALL · LOCAL_COINS · LOCAL_RESET
 */
export class ApiError extends Error {}

export interface MapBest { ticks: number | null; deaths: number; character: string | null; score: number }

export interface YokaiInfo {
  maps: number;
  cleared: number[];
  unlocked: string[];
  best: Record<string, MapBest>;
  total: number;
  codex: { foe: string[]; boss: string[] };
  character: string;
  plays: number;
  siaCoins: number;
  isAdmin: boolean;
  totalRank: number | null;
  catHave: number;
  catNeed: number;
  pending: number;
}
export interface StartResult { run: string; seed: number; map: number; character: string }
export interface RunReport {
  run: string;
  log: string;
  rules: number;
  /** 테스트 모드의 개발용 설정(god · lv · cp · slow 가 아닌 god 등)으로 돈 판: 다시 돌리지 않고 기기 결과를 그대로 쓴다 (서버로는 안 감) */
  dev?: Pick<VerifiedRun, 'result' | 'why' | 'score' | 'ticks' | 'deaths' | 'codex'>;
}
export interface FinishResult {
  verified: boolean;
  reason?: string;
  result: 'clear' | 'fail';
  why: EndWhy;
  map: number;
  ticks: number;
  deaths: number;
  score: number;
  newBestTime: boolean;
  newBestScore: boolean;
  bestTicks: number | null;
  bestScore: number;
  /** 이번에 새로 연 띠 (없으면 null) */
  unlocked: string | null;
  cleared: number[];
  newClear: boolean;
  total: number;
  coin: boolean;
  siaCoins: number;
  mapRank: number | null;
  totalRank: number | null;
  /** 하루 미션: 이 판까지 더한 오늘 진행 · 이 판으로 받은 코인 (안 센 판 · 옛 서버는 null) */
  missions: MissionView | null;
}
export interface RankRow { place: number; userId: string; nickname: string; ticks?: number; deaths?: number; character?: string; score?: number; maps?: number; achievedAt: string | null }
export interface RankBoard { rows: RankRow[]; mine: RankRow | null; total: number }

export interface YokaiApi {
  state(): Promise<YokaiInfo>;
  start(map: number, character: string): Promise<StartResult>;
  finish(report: RunReport): Promise<FinishResult | null>;
  giveUp(report: RunReport): Promise<FinishResult | null>;
  flush(): Promise<number>;
  pendingCount(): number;
  rankings(map: number | null, limit?: number): Promise<RankBoard>;
  missions(): Promise<MissionView>;
  ownedCat(): Promise<boolean | null>;
  catProgress(): Promise<{ have: number; need: number } | null>;
  buyCat(): Promise<BuyCharacterResult>;
}

export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export const makeReport = (start: Pick<StartResult, 'run'>, log: string): RunReport => ({ run: start.run, log, rules: YOKAI_RULES });

const ZODIAC = CHAR_IDS.filter(c => c !== 'cat') as string[];
/** 쓸 수 있는 십이지 (서버 _yokai_unlocked 와 같다): 쥐 · 소 · 호랑이 · 토끼 + 깬 맵 n(1~8) 마다 그다음 띠 */
export const unlockedZodiac = (cleared: number[], admin = false): string[] => ZODIAC.filter((_, i) => admin || i < 4 || cleared.includes(i - 3));
/** 맵 n 이 열렸나 */
export const mapOpen = (info: Pick<YokaiInfo, 'cleared' | 'isAdmin'>, n: number): boolean => info.isAdmin || n === 1 || info.cleared.includes(n - 1);
/** 맵 n 을 깨면 여는 띠 (없으면 null) */
export const unlockOfMap = (n: number): string | null => (n >= 1 && n <= 8 ? ZODIAC[n + 3] : null);

const loc = typeof location !== 'undefined' ? location : null;
const params = new URLSearchParams(loc?.search ?? '');
/** 테스트 모드(?local=1): 개발 서버·내 컴퓨터에서만 로그인 없이, 진행은 이 기기에만 */
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
export const LOCAL_ALL = LOCAL_MODE && params.get('all') === '1';
export const LOCAL_COINS = LOCAL_MODE && params.get('coins') ? Math.max(0, Number(params.get('coins')) || 0) : null;
export const LOCAL_RESET = LOCAL_MODE && params.get('reset') === '1';
/** 개발용 판 설정 (테스트 모드에서만): &map=N 바로 그 맵 · &char=id · &god=1 · &lv=3 · &cp=1 · &slow=0.5 · &seed=N */
export const DEV = {
  map: LOCAL_MODE && params.get('map') ? Math.max(1, Math.min(12, Number(params.get('map')) | 0)) : null,
  char: LOCAL_MODE && params.get('char') && (CHAR_IDS as readonly string[]).includes(params.get('char')!) ? params.get('char')! : null,
  god: LOCAL_MODE && params.get('god') === '1',
  lv: LOCAL_MODE && params.get('lv') ? Math.max(1, Math.min(3, Number(params.get('lv')) | 0)) : 0,
  cp: LOCAL_MODE && params.get('cp') ? Math.max(1, Math.min(2, Number(params.get('cp')) | 0)) : 0,
  /** 판 씨앗 고정 (봇 기록 다시 보기용) */
  seed: LOCAL_MODE && params.get('seed') ? Math.max(0, Number(params.get('seed')) | 0) : null,
  slow: LOCAL_MODE && params.get('slow') ? Math.max(0.05, Math.min(2, Number(params.get('slow')) || 1)) : 1,
};
/** 기기 결과가 규칙 그대로가 아닌 판 (서버 다시 돌리기와 달라진다) */
export const DEV_RUN = DEV.god || DEV.lv > 1 || DEV.cp > 0;

// ---------- 서버 ----------

const RPC_TIMEOUT_MS = 10_000;
const FN_TIMEOUT_MS = 20_000;
const PENDING_MAX = 20;

interface Answer {
  data: unknown;
  error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null;
}
/** 시험에서 흉내 낼 수 있는 만큼만 (SupabaseClient 도 맞는다) */
export interface ServerClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
  functions: { invoke(name: string, opts: { body: unknown }): Promise<Answer> };
}

/** 서버가 일부러 거절한 까닭 — 다시 보내도 소용없다 */
const REJECTS = [
  'game closed', 'already finished', 'too fast', 'too late', 'no run', 'old rules', 'no level', 'after end', 'too long',
  'locked map', 'locked character', 'need login', 'bad ',
];
export const rejectOf = (msg: string): string | null => {
  const w = REJECTS.find(x => msg.includes(x));
  return w ? (w === 'bad ' ? (msg.match(/bad \w+/)?.[0] ?? 'bad log') : w) : null;
};

const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const numOrNull = (v: unknown) => (v == null ? null : num(v));
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const nums = (v: unknown): number[] => (Array.isArray(v) ? v.map(x => num(x, NaN)).filter(x => Number.isInteger(x)) : []);

export function normalizeInfo(d: unknown, pending = 0): YokaiInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  const best: Record<string, MapBest> = {};
  if (o.best && typeof o.best === 'object') {
    for (const [k, v] of Object.entries(o.best as Record<string, Record<string, unknown>>)) {
      best[k] = { ticks: numOrNull(v?.ticks), deaths: num(v?.deaths), character: typeof v?.character === 'string' ? v.character : null, score: num(v?.score) };
    }
  }
  const cx = (o.codex ?? {}) as Record<string, unknown>;
  return {
    maps: num(o.maps, MAPS.length), cleared: nums(o.cleared), unlocked: strs(o.unlocked).length ? strs(o.unlocked) : ['rat', 'ox', 'tiger', 'rabbit'],
    best, total: num(o.total), codex: { foe: strs(cx.foe), boss: strs(cx.boss) }, character: typeof o.character === 'string' ? o.character : 'rat',
    plays: num(o.plays), siaCoins: num(o.siaCoins), isAdmin: o.isAdmin === true, totalRank: numOrNull(o.totalRank),
    catHave: num(o.catHave), catNeed: num(o.catNeed, 3), pending,
  };
}
export function normalizeFinish(d: unknown): FinishResult {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    verified: o.verified !== false, result: o.result === 'clear' ? 'clear' : 'fail', why: (typeof o.why === 'string' ? o.why : '') as EndWhy,
    map: num(o.map), ticks: num(o.ticks), deaths: num(o.deaths), score: num(o.score), newBestTime: o.newBestTime === true, newBestScore: o.newBestScore === true,
    bestTicks: numOrNull(o.bestTicks), bestScore: num(o.bestScore), unlocked: typeof o.unlocked === 'string' ? o.unlocked : null,
    cleared: nums(o.cleared), newClear: o.newClear === true, total: num(o.total), coin: o.coin === true, siaCoins: num(o.siaCoins),
    mapRank: numOrNull(o.mapRank), totalRank: numOrNull(o.totalRank), missions: normalizeMissions(MISSIONS, o.missions),
    ...(typeof o.reason === 'string' ? { reason: o.reason } : {}),
  };
}
const rejected = (reason: string): FinishResult => ({ ...normalizeFinish({}), verified: false, reason });
function normalizeBoard(d: unknown): RankBoard {
  const o = (d ?? {}) as Record<string, unknown>;
  const row = (r: Record<string, unknown>): RankRow => ({
    place: num(r.place), userId: String(r.userId ?? ''), nickname: String(r.nickname ?? ''), ticks: numOrNull(r.ticks) ?? undefined, deaths: numOrNull(r.deaths) ?? undefined,
    character: typeof r.character === 'string' ? r.character : undefined, score: numOrNull(r.score) ?? undefined, maps: numOrNull(r.maps) ?? undefined,
    achievedAt: typeof r.achievedAt === 'string' ? r.achievedAt : null,
  });
  return {
    rows: (Array.isArray(o.rows) ? o.rows : []).map(r => row(r as Record<string, unknown>)),
    mine: o.mine && typeof o.mine === 'object' ? row(o.mine as Record<string, unknown>) : null, total: num(o.total),
  };
}

export function createSupabaseApi(sb: SupabaseClient | ServerClient, uid: string, store: Store): YokaiApi {
  const c = sb as unknown as ServerClient;
  const pKey = `siayokai:pending:${uid}`;
  const readPending = (): RunReport[] => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? '[]');
      return Array.isArray(v) ? v.filter(r => r && typeof r.run === 'string' && typeof r.log === 'string') : [];
    } catch { return []; }
  };
  const writePending = (list: RunReport[]) => {
    try {
      if (!list.length) store.removeItem(pKey);
      else store.setItem(pKey, JSON.stringify(list.slice(-PENDING_MAX)));
    } catch { /* 보관하지 못해도 게임은 계속 */ }
  };
  const call = async (fn: string, args?: Record<string, unknown>) => {
    const res = await withTimeout(c.rpc(fn, args), RPC_TIMEOUT_MS);
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return res.data;
  };
  const send = async (r: RunReport): Promise<FinishResult> => {
    const res = await withTimeout(c.functions.invoke('yokai-finish', { body: { runId: r.run, log: r.log, rules: r.rules } }), FN_TIMEOUT_MS);
    if (res.error) {
      const status = res.error.context?.status;
      let msg = res.error.message;
      try {
        const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
        if (j?.error) msg = j.error;
      } catch { /* 그대로 */ }
      // 401(로그인 만료)은 다시 로그인한 뒤 보낼 수 있게 보관한다. 우리 함수가 알려 준 까닭일 때만 버린다
      const why = status && status < 500 && status !== 401 ? rejectOf(msg) : null;
      throw why ? new ApiError(why) : new Error(msg);
    }
    return normalizeFinish(res.data);
  };
  let chain: Promise<unknown> = Promise.resolve();
  /** end() 가 기다리는 판의 결과만 담는다 (state() 의 flush 로 보낸 것은 담지 않음) */
  const results = new Map<string, FinishResult>();
  const waiting = new Set<string>();
  const keep = (run: string, r: FinishResult) => { if (waiting.has(run)) results.set(run, r); };
  const flush = (): Promise<number> => {
    const p = chain.then(async () => {
      let n = 0;
      for (const r of readPending()) {
        try {
          keep(r.run, await send(r));
          n++;
        } catch (e) {
          if (!(e instanceof ApiError)) break;
          keep(r.run, rejected(e.message));
        }
        writePending(readPending().filter(x => x.run !== r.run));
      }
      return n;
    });
    chain = p.catch(() => 0);
    return p;
  };
  const end = async (report: RunReport): Promise<FinishResult | null> => {
    const { dev: _dev, ...plain } = report;
    void _dev;
    writePending([...readPending().filter(x => x.run !== plain.run), plain]);
    waiting.add(plain.run);
    // 기기 저장이 꽉 차 보관 목록에 못 적었으면 flush 가 이 판을 모른다 → 직접 한 번 보낸다 (실패하면 다시 보낼 수 없음)
    if (!readPending().some(x => x.run === plain.run)) {
      const p = chain.then(async () => {
        try { keep(plain.run, await send(plain)); } catch (e) { if (e instanceof ApiError) keep(plain.run, rejected(e.message)); }
      });
      chain = p.catch(() => 0);
      await p.catch(() => 0);
    }
    await flush().catch(() => 0);
    waiting.delete(plain.run);
    const out = results.get(plain.run);
    results.delete(plain.run);
    return out ?? null;
  };
  return {
    async state() {
      if (readPending().length) await flush().catch(() => 0);
      return normalizeInfo(await call('yokai_state'), readPending().length);
    },
    async start(map, character) {
      const d = (await call('yokai_start', { p_map: map, p_character: character, p_rules: YOKAI_RULES })) as Record<string, unknown>;
      const run = String(d?.run ?? '');
      if (!run) throw new Error('no run');
      return { run, seed: num(d.seed), map: num(d.map, map), character: String(d.character ?? character) };
    },
    finish: end,
    giveUp: end,
    flush,
    pendingCount: () => readPending().length,
    async rankings(map, limit = 100) {
      return normalizeBoard(map == null ? await call('yokai_total_ranking', { p_limit: limit }) : await call('yokai_map_ranking', { p_map: map, p_limit: limit }));
    },
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'yokai' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
    async ownedCat() {
      const m = await loadCharacters();
      const list = await m.loadOwnedCharacters('yokai', true);
      return list == null ? null : list.includes('cat');
    },
    async catProgress() {
      const m = await loadCharacters();
      const p = await m.loadCharacterProgress('yokai');
      return p ? { have: p.have, need: p.need } : null;
    },
    async buyCat() {
      const m = await loadCharacters();
      return m.buyCharacter('yokai', 'cat');
    },
  };
}

// ---------- 테스트 모드 (이 기기에만) ----------

export interface LocalOptions { all?: boolean; coins?: number | null; reset?: boolean; now?: () => number }
interface LocalRow {
  cleared: number[]; best: Record<string, MapBest>; codex: { foe: string[]; boss: string[] }; character: string; siaCoins: number; cat: boolean; plays: number;
  /** 하루 미션 (서버 _mission_add 와 같은 셈) */
  mis?: LocalMissions;
  runs: Record<string, { map: number; char: string; seed: number; at: number }>;
}

export function createLocalApi(store: Store, key = 'siayokai:local', opts: LocalOptions = {}): YokaiApi {
  const now = opts.now ?? (() => Date.now());
  const admin = !!opts.all;
  const fresh = (): LocalRow => ({ cleared: [], best: {}, codex: { foe: [], boss: [] }, character: 'rat', siaCoins: 0, cat: false, plays: 0, runs: {} });
  const read = (): LocalRow => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      if (v && typeof v === 'object') return { ...fresh(), ...v };
    } catch { /* 새로 */ }
    return fresh();
  };
  const write = (r: LocalRow) => { try { store.setItem(key, JSON.stringify(r)); } catch { /* 그대로 */ } };
  if (opts.reset) store.removeItem(key);
  if (opts.coins != null) { const r = read(); r.siaCoins = opts.coins; write(r); }
  const total = (r: LocalRow) => Object.values(r.best).reduce((a, b) => a + (b.score || 0), 0);
  const info = (r: LocalRow): YokaiInfo => ({
    maps: MAPS.length, cleared: r.cleared.slice(), unlocked: unlockedZodiac(r.cleared, admin), best: JSON.parse(JSON.stringify(r.best)), total: total(r),
    codex: { foe: r.codex.foe.slice(), boss: r.codex.boss.slice() }, character: r.character, plays: r.plays, siaCoins: r.siaCoins, isAdmin: admin,
    totalRank: total(r) > 0 ? 1 : null, catHave: Math.min(3, r.cleared.length), catNeed: 3, pending: 0,
  });
  const end = async (report: RunReport): Promise<FinishResult | null> => {
    const r = read();
    const run = r.runs[report.run];
    if (!run) return rejected('no run');
    let v: Pick<VerifiedRun, 'result' | 'why' | 'score' | 'ticks' | 'deaths' | 'codex'> & Partial<Pick<VerifiedRun, 'kills' | 'treasure'>>;
    if (report.dev) v = report.dev;
    else {
      try {
        v = verifyRun({ map: run.map, char: run.char, seed: run.seed }, { log: report.log, rules: report.rules });
      } catch (e) {
        if (e instanceof VerifyError) { delete r.runs[report.run]; write(r); return rejected(e.message); }
        throw e;
      }
      // 'too fast' (실제 시간 < 판 시간) 는 서버만 본다 — 테스트 모드는 빨리 돌려 보기도 해서
    }
    delete r.runs[report.run];
    const k = String(run.map);
    let newBestTime = false, newBestScore = false, newClear = false;
    let unlock: string | null = null;
    if (v.result === 'clear') {
      const b = r.best[k] ?? { ticks: null, deaths: 0, character: null, score: 0 };
      if (b.ticks == null || v.ticks < b.ticks) { b.ticks = v.ticks; b.deaths = v.deaths; b.character = run.char; newBestTime = true; }
      if (v.score > b.score) { b.score = v.score; newBestScore = true; }
      r.best[k] = b;
      if (!r.cleared.includes(run.map)) {
        newClear = true;
        r.cleared = [...r.cleared, run.map].sort((a, b2) => a - b2);
        unlock = admin ? null : unlockOfMap(run.map);
      }
    }
    for (const kind of ['foe', 'boss'] as const) r.codex[kind] = [...new Set([...r.codex[kind], ...v.codex[kind]])];
    r.plays++;
    const coin = v.ticks >= 900;
    if (coin) r.siaCoins++;
    // 하루 미션 (개발용 판은 기기 결과라 요괴 · 보물 수는 0)
    const m = localDay(r.mis, kstDay(now()));
    const added = addRun(MISSIONS, m, missionStats({ kills: 0, treasure: 0, ...v }));
    r.mis = m;
    r.siaCoins += added.gain;
    write(r);
    const b = r.best[k];
    return {
      verified: true, result: v.result, why: v.why, map: run.map, ticks: v.ticks, deaths: v.deaths, score: v.score, newBestTime, newBestScore,
      bestTicks: b?.ticks ?? null, bestScore: b?.score ?? 0, unlocked: unlock, cleared: r.cleared.slice(), newClear, total: total(r), coin,
      siaCoins: r.siaCoins, mapRank: b?.ticks != null ? 1 : null, totalRank: total(r) > 0 ? 1 : null, missions: added.view,
    };
  };
  return {
    async state() { return info(read()); },
    async start(map, character) {
      const r = read();
      if (!(Number.isInteger(map) && map >= 1 && map <= MAPS.length)) throw new ApiError('bad map');
      if (character === 'cat') { if (!r.cat) throw new ApiError('locked character'); }
      else if (!ZODIAC.includes(character)) throw new ApiError('bad character');
      else if (!unlockedZodiac(r.cleared, admin).includes(character)) throw new ApiError('locked character');
      if (!admin && !DEV.map && map > 1 && !r.cleared.includes(map - 1)) throw new ApiError('locked map');
      const run = 'local-' + now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
      const seed = DEV.seed ?? Math.floor(Math.random() * 2147483647);
      r.runs = Object.fromEntries(Object.entries(r.runs).slice(-10));
      r.runs[run] = { map, char: character, seed, at: now() };
      r.character = character;
      write(r);
      return { run, seed, map, character };
    },
    finish: end,
    giveUp: end,
    async flush() { return 0; },
    pendingCount: () => 0,
    async rankings(map) {
      const r = read();
      if (map == null) {
        const s = total(r);
        const me: RankRow = { place: 1, userId: 'local', nickname: '나', score: s, maps: r.cleared.length, achievedAt: null };
        return { rows: s > 0 ? [me] : [], mine: s > 0 ? me : null, total: s > 0 ? 1 : 0 };
      }
      const b = r.best[String(map)];
      const me: RankRow | null = b?.ticks != null ? { place: 1, userId: 'local', nickname: '나', ticks: b.ticks, deaths: b.deaths, character: b.character ?? 'rat', achievedAt: null } : null;
      return { rows: me ? [me] : [], mine: me, total: me ? 1 : 0 };
    },
    async missions() {
      const m = localDay(read().mis, kstDay(now()));
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    async ownedCat() { return read().cat; },
    async catProgress() { return { have: Math.min(3, read().cleared.length), need: 3 }; },
    async buyCat() {
      const r = read();
      if (r.cat) return { ok: false, reason: 'owned', siaCoins: r.siaCoins, price: 80 };
      if (r.cleared.length < 3 && !admin) return { ok: false, reason: 'condition', have: r.cleared.length, need: 3, siaCoins: r.siaCoins, price: 80 };
      if (r.siaCoins < 80) return { ok: false, reason: 'coin', siaCoins: r.siaCoins, price: 80 };
      r.siaCoins -= 80;
      r.cat = true;
      write(r);
      return { ok: true, siaCoins: r.siaCoins, price: 80 };
    },
  };
}

const memStore = (): Store => {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};

export async function getApi(local: boolean, uid: string | null, opts: LocalOptions = {}): Promise<YokaiApi> {
  let store: Store;
  try { store = typeof localStorage !== 'undefined' ? localStorage : memStore(); } catch { store = memStore(); }
  if (local || !uid) return createLocalApi(store, 'siayokai:local', opts);
  return createSupabaseApi(await worldSupabase(), uid, store);
}
