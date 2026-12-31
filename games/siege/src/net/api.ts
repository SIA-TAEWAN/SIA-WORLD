/**
 * 시아공성전 서버 통신 (CONTRACT: siege_state · siege_save_decks · siege_level_up · siege_upgrade · siege_start ·
 * siege_pvp_open · siege_pvp_join · Edge Function siege-finish). 화면은 이 파일의 SiegeApi 만 쓴다.
 *
 *   state()                       → SiegeState (보관해 둔 끝 기록이 있으면 먼저 보내 본다)
 *   saveDecks(decks) · levelUp(hero) · upgrade(kind) → SiegeState    거절은 ApiError ('not enough coins' · 'max level' · 'locked hero' …)
 *   start(stage, deck)            → { run, seed, levels, upgrades, rules }
 *   finishSolo(run, inputs)       → SoloFinish | null   null = 보내지 못함 (기기에 보관, 다음 state() · flush() 때 다시)
 *   pvpOpen(opp, mode, load)      → { match, seed }    방장 (0편). load = 내 덱 · 필살기 + 상대가 대기실에 보여 준 덱 · 필살기 (서버가 판에 적어 둔다)
 *   pvpJoin(match, deck, skill)   → { match, seed, decks?, skills? }   손님 (1편). 내 덱 · 필살기가 방장이 적은 것과 같아야 한다 → 서버에 적힌 두 덱 · 필살기
 *   finishPvp(match, decks, inputs, extra) → PvpFinish | null   서버에는 입력 · 밴만 보낸다 (덱 · 필살기는 서버에 적힌 것으로 다시 돌린다).
 *                                   pending = 상대 보고를 기다림, disputed = 두 기기 기록이 달라 남기지 않음
 *   voidPvp(match)                → 이 기기에서 무효가 된 판 알리기 (해시 어긋남 · 시작 못 함)
 *   pvpStatus(match)              → PvpFinish | null   기다리는 판이 기록됐는지 다시 묻기 (다시 돌리지 않는다)
 *   catOwned() · buyCat()         고양이 (shared/characters.js 'siege')
 *   missions()                    → 오늘의 미션 + 내 진행 (mission_today('siege')). 끝 기록 답에도 missions (서버가 센 판만, 아니면 null)
 *   saveSkill(skill)              → SiegeState   성 필살기 고르기 (siege_save_skill)
 *   specialStart(kind, deck)      → StartResult  오늘의 도전 'daily' · 무한 방어 'endless' (siege_special_start)
 *   finishSpecial(run, inputs)    → SpecialFinish | null   (siege-finish 가 판의 kind 를 보고 siege_special_verified 로 보낸다)
 *   dailyRanking(day?)            → 오늘의 도전 하루 순위 (siege_daily_ranking)
 *   replayList() · replayGet(m)   빠른 대전 다시 보기 (siege_replay_list · siege_replay_get)
 *
 * 테스트 모드(?local=1, localhost 만): 서버 대신 localStorage 에 같은 규칙(ECON · replay)으로 저장한다.
 *   &reset=1 처음부터 · &coins=N 엽전 · &lv=N 모든 영웅 레벨 · &all=1 모든 판 · 영웅 열기 · &cat=1 고양이 산 것으로
 */
import {
  ECON, HERO, HERO_IDS, MAX_HERO_LEVEL, MAX_UPGRADE, REGION_UNLOCK, SIEGE_RULES, STAGE, STAGES, UPGRADE_KEYS, dailyScore, endlessCoins, isSkill, levelCost, replay,
  soloCoins, tierOf,
  type Input, type MatchConfig, type SkillId, type Upgrades,
} from '../rules.ts';
import { DEFAULT_DECKS, dailyLock, endlessLock, normalizeState, stageLock, type SiegeState } from '../progress.ts';
import { loadCharacters, worldSupabase } from './world.ts';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, missionStats } from '../../../../supabase/functions/_shared/siege/missions.ts';

export class ApiError extends Error {}

export interface StartResult {
  run: string;
  seed: number;
  levels: Record<string, number>;
  upgrades: Partial<Upgrades>;
  rules: number;
  /** 이 판에 적힌 성 필살기 */
  skill: SkillId;
}
export type SpecialKind = 'daily' | 'endless';
/** 오늘의 도전 · 무한 방어 판의 설정 (siege-finish 가 만드는 것과 같아야 한다) */
export function specialCfg(kind: SpecialKind, s: StartResult, deck: string[]): MatchConfig {
  const base = { mode: 'solo' as const, seed: s.seed, decks: [deck, []] as [string[], string[]], skills: [s.skill] as [SkillId] };
  return kind === 'daily' ? { ...base, daily: true } : { ...base, endless: true, levels: s.levels, upgrades: s.upgrades };
}
export interface SpecialFinish {
  ok: boolean;
  reason?: string;
  kind: SpecialKind;
  /** 오늘의 도전 점수 · 무한 방어 버틴 틱 */
  score: number;
  best: number;
  improved: boolean;
  place: number | null;
  total: number | null;
  coins: number;
  state: SiegeState | null;
}
export interface DailyRanking {
  day: string;
  today: string;
  top: { place: number; nickname: string; score: number; me: boolean }[];
  mine: { place: number; score: number; plays: number } | null;
  total: number;
}
/** 1:1 판에 같이 보내는 것. seed · names · me 는 테스트 모드(이 기기 보관)만 쓴다 */
export interface PvpExtra {
  skills: [SkillId, SkillId];
  bans: [number, number];
  seed?: number;
  names?: [string, string];
  me?: number;
}
export interface ReplayRow {
  match: string;
  at: string;
  ticks: number;
  winner: number;
  rules: number;
  names: [string, string];
  decks: [string[], string[]];
  /** 내 대전이면 내 편 */
  me?: number;
  /** 상위권 대전이면 두 사람 중 높은 등수 */
  place?: number | null;
}
export interface ReplayData extends ReplayRow {
  seed: number;
  skills: [SkillId, SkillId];
  bans: [number, number];
  inputs: Input[];
  /** 내 편 (-1 = 남의 대전) */
  me: number;
}
export interface SoloFinish {
  ok: boolean;
  /** 서버가 거절한 까닭 (ok=false) */
  reason?: string;
  winner: number;
  stars: number;
  newStars: number;
  coins: number;
  firstClear: boolean;
  unlocked: string | null;
  codexNew: string[];
  /** 해피코인 1개를 받았는가 */
  gotCoin: boolean;
  state: SiegeState | null;
  /** 하루 미션 (이 판을 센 뒤의 오늘 진행, 안 센 판은 null) */
  missions: MissionView | null;
}
export interface PvpFinish {
  ok: boolean;
  reason?: string;
  winner: number;
  recorded: boolean;
  /** 판이 기록됐다 (이 보고로든 상대 보고로든) — winner · delta · coins 는 이때만 뜻이 있다 */
  done: boolean;
  /** 내 보고는 받았고 상대 보고를 기다린다 (아직 아무것도 주지 않았다) */
  pending: boolean;
  /** 두 기기의 기록이 달라 이 판은 남기지 않는다 */
  disputed: boolean;
  rating: number | null;
  delta: number;
  coins: number;
  gotCoin: boolean;
  state: SiegeState | null;
  /** 하루 미션 (처음 기록한 보고만, 아니면 null — 화면은 missions() 로 다시 받는다) */
  missions: MissionView | null;
}
export interface PvpMatch {
  match: string;
  seed: number;
  /** 서버에 적힌 두 덱 · 필살기 (손님의 pvpJoin 답) */
  decks?: [string[], string[]];
  skills?: [SkillId, SkillId];
}
/** 판을 열 때 서버에 적어 둘 것 */
export interface PvpLoad {
  deck: string[];
  skill: SkillId;
  oppDeck: string[];
  oppSkill: SkillId;
}

export interface SiegeApi {
  readonly local: boolean;
  state(): Promise<SiegeState>;
  saveDecks(decks: string[][]): Promise<SiegeState>;
  levelUp(hero: string): Promise<SiegeState>;
  upgrade(kind: keyof Upgrades): Promise<SiegeState>;
  start(stage: string, deck: string[]): Promise<StartResult>;
  finishSolo(run: string, inputs: Input[]): Promise<SoloFinish | null>;
  pvpOpen(opp: string, mode: 'quick' | 'friend', load: PvpLoad): Promise<PvpMatch>;
  pvpJoin(match: string, deck: string[], skill: SkillId): Promise<PvpMatch>;
  finishPvp(match: string, decks: [string[], string[]], inputs: Input[], extra?: PvpExtra): Promise<PvpFinish | null>;
  voidPvp(match: string): Promise<void>;
  pvpStatus(match: string): Promise<PvpFinish | null>;
  saveSkill(skill: SkillId): Promise<SiegeState>;
  specialStart(kind: SpecialKind, deck: string[]): Promise<StartResult>;
  finishSpecial(run: string, inputs: Input[]): Promise<SpecialFinish | null>;
  dailyRanking(day?: string): Promise<DailyRanking>;
  replayList(): Promise<{ mine: ReplayRow[]; top: ReplayRow[] }>;
  replayGet(match: string): Promise<ReplayData>;
  /** 아직 못 보낸 끝 기록 수 */
  pending(): number;
  /** 보관한 끝 기록 다시 보내기 → 보낸 수 */
  flush(): Promise<number>;
  catOwned(force?: boolean): Promise<boolean>;
  /** 고양이 사기 → 화면 글 + 성공 여부 */
  buyCat(): Promise<{ ok: boolean; msg: string }>;
  /** 오늘의 미션 + 내 진행 */
  missions(): Promise<MissionView>;
}

// ---------- 거절 글 ----------

const REJECTS = ['bad skill', 'bad ban', 'bad kind', 'bad day', 'game closed', 'not enough coins', 'max level', 'max upgrade', 'locked hero', 'locked stage', 'locked character', 'bad character', 'bad deck',
  'old rules', 'no run', 'done', 'daily limit', 'no match', 'not player', 'not joined', 'too late', 'too fast', 'busy', 'need login', 'bad '];
export const rejectOf = (msg: string): string | null => {
  const w = REJECTS.find((x) => msg.includes(x));
  return w ? (w === 'bad ' ? (msg.match(/bad \w+/)?.[0] ?? 'bad inputs') : w) : null;
};
export const rejectText = (why: string): string =>
  why.includes('game closed') ? '지금은 시아공성전이 닫혀 있어요'
    : why.includes('not enough coins') ? '엽전이 모자라요'
      : why.includes('max level') ? '이미 가장 높은 레벨이에요'
        : why.includes('max upgrade') ? '이미 가장 높은 단계예요'
        : why.includes('busy') ? '아직 시작하지 않은 대전이 너무 많아요 — 잠시 뒤 다시 해 주세요'
        : why.includes('too fast') ? '판이 너무 빨리 끝나 기록하지 않았어요'
        : why.includes('not joined') ? '상대가 대전에 들어오지 않아 기록하지 않았어요'
        : why.includes('need login') ? '다시 로그인해 주세요'
        : why.includes('bad deck') || why.includes('bad skill') ? '덱 · 필살기가 맞지 않아요 — 다시 준비해 주세요'
        : why.includes('bad character') ? '고를 수 없는 영웅이 있어요'
        : why.includes('locked hero') ? '아직 열리지 않은 영웅이 있어요'
          : why.includes('locked stage') ? '아직 열리지 않은 판이에요'
            : why.includes('locked character') ? '고양이를 먼저 열어 주세요'
              : why.includes('old rules') ? '게임이 새 버전으로 바뀌었어요 — 새로고침해 주세요'
                : why.includes('daily limit') ? '오늘 대전 보상은 다 받았어요'
                  : why.includes('no match') || why.includes('not player') || why.includes('too late') ? '대전을 열지 못했어요 — 다시 준비해 주세요'
                    : `서버가 받아 주지 않았어요 (${why})`;

// ---------- 서버 ----------

const RPC_TIMEOUT_MS = 10_000;
const FN_TIMEOUT_MS = 30_000;
const PENDING_MAX = 5;

interface Answer {
  data: unknown;
  error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null;
}
interface ServerClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
  functions: { invoke(name: string, opts: { body: unknown }): Promise<Answer> };
}
const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

interface Pending {
  key: string;
  body: Record<string, unknown>;
}

function normalizeSolo(d: unknown): SoloFinish {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    ok: o.ok !== false,
    winner: Number(o.winner ?? -1),
    stars: Number(o.stars) || 0,
    newStars: Number(o.newStars) || 0,
    coins: Number(o.coins) || 0,
    firstClear: !!o.firstClear,
    unlocked: typeof o.unlocked === 'string' ? o.unlocked : null,
    codexNew: Array.isArray(o.codexNew) ? o.codexNew.map(String) : [],
    gotCoin: !!o.gotCoin,
    state: o.state ? normalizeState(o.state) : null,
    missions: normalizeMissions(MISSIONS, o.missions),
  };
}
function normalizeSpecial(d: unknown): SpecialFinish {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    ok: o.ok !== false,
    kind: o.kind === 'endless' ? 'endless' : 'daily',
    score: Number(o.score) || 0,
    best: Number(o.best) || 0,
    improved: !!o.improved,
    place: o.place == null ? null : Number(o.place),
    total: o.total == null ? null : Number(o.total),
    coins: Number(o.coins) || 0,
    state: o.state ? normalizeState(o.state) : null,
  };
}
const deckOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && HERO_IDS.includes(x)).slice(0, 6) : []);
const pairOf = <T>(v: unknown, f: (x: unknown) => T): [T, T] => {
  const a = Array.isArray(v) ? v : [];
  return [f(a[0]), f(a[1])];
};
const banOf = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 5 ? (v as number) : -1);
function normalizeReplayRow(d: unknown): ReplayRow {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    match: String(o.match ?? ''),
    at: String(o.at ?? ''),
    ticks: Number(o.ticks) || 0,
    winner: Number(o.winner ?? -1),
    rules: Number(o.rules) || 0,
    names: pairOf(o.names, (x) => String(x ?? '').slice(0, 20)),
    decks: pairOf(o.decks, deckOf),
    me: o.me == null ? undefined : Number(o.me),
    place: o.place == null ? null : Number(o.place),
  };
}
function normalizeReplay(d: unknown): ReplayData {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    ...normalizeReplayRow(o),
    seed: Number(o.seed) >>> 0,
    skills: pairOf(o.skills, (x) => (isSkill(x) ? x : 'drum')),
    bans: pairOf(o.bans, banOf),
    inputs: (Array.isArray(o.inputs) ? o.inputs : []) as Input[],
    me: o.me == null ? -1 : Number(o.me),
  };
}
function normalizeDailyRanking(d: unknown): DailyRanking {
  const o = (d ?? {}) as Record<string, unknown>;
  const m = o.mine as Record<string, unknown> | null | undefined;
  return {
    day: String(o.day ?? ''),
    today: String(o.today ?? ''),
    top: (Array.isArray(o.top) ? (o.top as Record<string, unknown>[]) : []).map((r) => ({
      place: Number(r.place) || 0, nickname: String(r.nickname ?? '').slice(0, 20), score: Number(r.score) || 0, me: !!r.me,
    })),
    mine: m ? { place: Number(m.place) || 0, score: Number(m.score) || 0, plays: Number(m.plays) || 0 } : null,
    total: Number(o.total) || 0,
  };
}
const normalizeStart = (d: Record<string, unknown>): StartResult => {
  const seed = Number(d?.seed);
  if (!d || d.run == null || !Number.isInteger(seed)) throw new Error('bad start');
  return {
    run: String(d.run),
    seed: seed >>> 0,
    levels: (d.levels ?? {}) as Record<string, number>,
    upgrades: (d.upgrades ?? {}) as Partial<Upgrades>,
    rules: Number(d.rules) || SIEGE_RULES,
    skill: isSkill(d.skill) ? d.skill : 'drum',
  };
};
function normalizePvp(d: unknown): PvpFinish {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    ok: o.ok !== false,
    winner: Number(o.winner ?? -1),
    recorded: !!o.recorded,
    // 옛 서버 답(done 없음)은 오지 않는다 — 새 siege-finish 만 이 모양을 준다
    done: !!o.done,
    pending: !!o.pending,
    disputed: !!o.disputed,
    rating: o.rating == null ? null : Number(o.rating),
    delta: Number(o.delta) || 0,
    coins: Number(o.coins) || 0,
    gotCoin: !!o.gotCoin,
    state: o.state ? normalizeState(o.state) : null,
    missions: normalizeMissions(MISSIONS, o.missions),
  };
}

export function createSupabaseApi(sb: unknown, uid: string, store: Storage): SiegeApi {
  const c = sb as ServerClient;
  const pKey = `siege:pending:${uid}`;
  const readPending = (): Pending[] => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? '[]');
      return Array.isArray(v) ? v.filter((r) => r && typeof r.key === 'string' && r.body) : [];
    } catch {
      return [];
    }
  };
  const writePending = (list: Pending[]) => {
    try {
      if (!list.length) store.removeItem(pKey);
      else store.setItem(pKey, JSON.stringify(list.slice(-PENDING_MAX)));
    } catch { /* 보관 못 해도 계속 */ }
  };
  const call = async (fn: string, args?: Record<string, unknown>) => {
    const res = await withTimeout(c.rpc(fn, args), RPC_TIMEOUT_MS);
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return res.data;
  };
  const send = async (body: Record<string, unknown>): Promise<unknown> => {
    const res = await withTimeout(c.functions.invoke('siege-finish', { body }), FN_TIMEOUT_MS);
    if (res.error) {
      const status = res.error.context?.status;
      let msg = res.error.message;
      let ours = false; // 우리 함수가 { error } 로 답한 거절인가 (게이트웨이의 429 · 413 같은 4xx 가 아니라)
      try {
        const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
        if (typeof j?.error === 'string' && j.error) { msg = j.error; ours = true; }
      } catch { /* 그대로 */ }
      // 401(로그인 만료) · 5xx 는 보관해 두고 다시 보낸다. 우리 함수가 알려 준 까닭(4xx)일 때만 버린다
      const why = status && status < 500 && status !== 401 ? rejectOf(msg) ?? (ours ? msg : null) : null;
      if (!why) throw new Error(msg);
      throw Object.assign(new ApiError(why), { ours });
    }
    return res.data;
  };
  /**
   * 1:1 끝 기록을 서버가 받아 주지 않았다 (입력 목록이 틀림 등): 이 기기에서는 무효라고 알린다 —
   * 내 보고가 사라진 채 상대의 '내가 이겼다' 만 남아 기록되지 않게 (서버도 같은 일을 하지만 한 번 더).
   * 판본이 다르거나 내 판이 아닌 거절은 알릴 것이 없다.
   */
  const NO_VOID = ['old rules', 'no match', 'not player', 'not joined', 'need login'];
  const voidAfterReject = (body: Record<string, unknown>, e: ApiError) => {
    const why = e.message;
    // 우리 함수까지 닿지 못한 4xx (요청 제한 등) 로는 무효를 알리지 않는다 — 정직한 보고가 무효 알림으로 바뀌어 판이 어긋난 것으로 남는다
    if (!(e as ApiError & { ours?: boolean }).ours) return;
    if (body.kind !== 'pvp' || body.void || body.check || NO_VOID.some((w) => why.includes(w))) return;
    const key = `pvp:${body.match}`;
    const vb = { kind: 'pvp', match: body.match, void: true, rules: SIEGE_RULES };
    writePending([...readPending().filter((x) => x.key !== key), { key, body: vb }]);
    void send(vb).then(
      () => writePending(readPending().filter((x) => !(x.key === key && x.body.void))),
      (e) => { if (e instanceof ApiError) writePending(readPending().filter((x) => !(x.key === key && x.body.void))); },
    );
  };
  let chain: Promise<unknown> = Promise.resolve();
  const flush = (): Promise<number> => {
    const p = chain.then(async () => {
      let n = 0;
      for (const r of readPending()) {
        try {
          await send(r.body);
          n++;
        } catch (e) {
          if (!(e instanceof ApiError)) break;
          writePending(readPending().filter((x) => x.key !== r.key));
          voidAfterReject(r.body, e);
          continue;
        }
        writePending(readPending().filter((x) => x.key !== r.key));
      }
      return n;
    });
    chain = p.catch(() => 0);
    return p;
  };
  /** 끝 기록 보내기: 못 보내면 보관하고 null */
  const finish = async <T>(key: string, body: Record<string, unknown>, norm: (d: unknown) => T, reject: (why: string) => T): Promise<T | null> => {
    writePending([...readPending().filter((x) => x.key !== key), { key, body }]);
    try {
      const d = await send(body);
      writePending(readPending().filter((x) => x.key !== key));
      return norm(d);
    } catch (e) {
      if (e instanceof ApiError) {
        writePending(readPending().filter((x) => x.key !== key));
        voidAfterReject(body, e);
        return reject(e.message);
      }
      return null;
    }
  };
  let catCache: boolean | null = null;
  return {
    local: false,
    async state() {
      if (readPending().length) await flush().catch(() => 0);
      return normalizeState(await call('siege_state'));
    },
    async saveDecks(decks) {
      return normalizeState(await call('siege_save_decks', { p_decks: decks }));
    },
    async levelUp(hero) {
      return normalizeState(await call('siege_level_up', { p_hero: hero }));
    },
    async upgrade(kind) {
      return normalizeState(await call('siege_upgrade', { p_kind: kind }));
    },
    async start(stage, deck) {
      return normalizeStart((await call('siege_start', { p_stage: stage, p_deck: deck })) as Record<string, unknown>);
    },
    async saveSkill(skill) {
      return normalizeState(await call('siege_save_skill', { p_skill: skill }));
    },
    async specialStart(kind, deck) {
      return normalizeStart((await call('siege_special_start', { p_kind: kind, p_deck: deck })) as Record<string, unknown>);
    },
    finishSpecial(run, inputs) {
      return finish(`solo:${run}`, { kind: 'solo', run: Number(run), inputs, rules: SIEGE_RULES }, normalizeSpecial, (why) => ({
        ...normalizeSpecial({}), ok: false, reason: why,
      }));
    },
    async dailyRanking(day) {
      return normalizeDailyRanking(await call('siege_daily_ranking', { p_day: day ?? null }));
    },
    async replayList() {
      const d = ((await call('siege_replay_list')) ?? {}) as Record<string, unknown>;
      const rows = (v: unknown) => (Array.isArray(v) ? v.map(normalizeReplayRow) : []);
      return { mine: rows(d.mine), top: rows(d.top) };
    },
    async replayGet(match) {
      return normalizeReplay(await call('siege_replay_get', { p_match: Number(match) }));
    },
    finishSolo(run, inputs) {
      return finish(`solo:${run}`, { kind: 'solo', run: Number(run), inputs, rules: SIEGE_RULES }, normalizeSolo, (why) => ({
        ...normalizeSolo({}), ok: false, reason: why,
      }));
    },
    async pvpOpen(opp, mode, load) {
      const d = (await call('siege_pvp_open', {
        p_opp: opp, p_mode: mode, p_deck: load.deck, p_skill: load.skill, p_opp_deck: load.oppDeck, p_opp_skill: load.oppSkill,
      })) as Record<string, unknown>;
      if (!d || d.match == null || !Number.isInteger(Number(d.seed))) throw new Error('bad open');
      return { match: String(d.match), seed: Number(d.seed) >>> 0 };
    },
    async pvpJoin(match, deck, skill) {
      const d = (await call('siege_pvp_join', { p_match: Number(match), p_deck: deck, p_skill: skill })) as Record<string, unknown>;
      if (!d || !Number.isInteger(Number(d.seed))) throw new Error('bad join');
      const dk = d.decks, sk = d.skills;
      const isDeck = (v: unknown): v is string[] => Array.isArray(v) && v.length === 6 && v.every((h) => typeof h === 'string' && !!HERO[h]) && new Set(v).size === 6;
      // 서버에 적힌 덱 · 필살기 (siege-finish 가 이것으로 다시 돌린다) — 모양이 틀리면 판을 시작하지 않는다
      if (!Array.isArray(dk) || dk.length !== 2 || !isDeck(dk[0]) || !isDeck(dk[1]) || !Array.isArray(sk) || !isSkill(sk[0]) || !isSkill(sk[1])) throw new Error('bad join');
      return { match: String(d.match ?? match), seed: Number(d.seed) >>> 0, decks: [dk[0], dk[1]], skills: [sk[0], sk[1]] };
    },
    finishPvp(match, _decks, inputs, extra) {
      // 덱 · 필살기는 보내지 않는다: 서버가 판을 열 때 적어 둔 것으로 다시 돌린다
      return finish(`pvp:${match}`, { kind: 'pvp', match: Number(match), inputs, bans: extra?.bans ?? [-1, -1], rules: SIEGE_RULES }, normalizePvp, (why) => ({
        ...normalizePvp({}), ok: false, reason: why,
      }));
    },
    async voidPvp(match) {
      // 보내지 못하면 보관했다 다시 보낸다 (상대의 '내가 이겼다' 만 남아 기록되지 않게)
      await finish(`pvp:${match}`, { kind: 'pvp', match: Number(match), void: true, rules: SIEGE_RULES }, normalizePvp, () => normalizePvp({}));
    },
    async pvpStatus(match) {
      try {
        return normalizePvp(await send({ kind: 'pvp', match: Number(match), check: true }));
      } catch {
        return null;
      }
    },
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'siege' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
    pending: () => readPending().length,
    flush,
    async catOwned(force = false) {
      if (catCache && !force) return true;
      try {
        const m = await loadCharacters();
        const list = await m.loadOwnedCharacters('siege', force);
        if (list) catCache = list.includes('cat');
      } catch { /* 그대로 */ }
      return !!catCache;
    },
    async buyCat() {
      try {
        const m = await loadCharacters();
        const r = await m.buyCharacter('siege', 'cat');
        if (r.ok || r.reason === 'owned') {
          catCache = true;
          await m.loadOwnedCharacters('siege', true);
        }
        return { ok: r.ok || r.reason === 'owned', msg: m.buyMessage(r, 'cat') };
      } catch {
        return { ok: false, msg: '고양이를 열지 못했어요 — 잠시 뒤 다시 해 주세요' };
      }
    },
  };
}

// ---------- 테스트 모드 (이 기기에만) ----------

interface LocalRun {
  kind?: SpecialKind;
  skill: SkillId;
  stage: string;
  seed: number;
  deck: string[];
  levels: Record<string, number>;
  upgrades: Upgrades;
}
interface LocalSave {
  coins: number;
  levels: Record<string, number>;
  upgrades: Upgrades;
  unlocked: string[];
  decks: string[][];
  stages: Record<string, number>;
  codex: { foes: string[]; bosses: string[] };
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  cat: boolean;
  runs: Record<string, LocalRun>;
  nextRun: number;
  /** 하루 미션 (서버 _mission_add('siege') 와 같은 셈, 받은 해피코인은 이 기기에서만) */
  mis?: LocalMissions;
  skill?: SkillId;
  endlessBest?: number;
  endlessDay?: string;
  endlessToday?: number;
  daily?: { day: string; best: number | null; plays: number; coins: number };
}

/** 테스트 모드의 그날 씨앗 (서버 _siege_daily_seed 와 값은 다르다 — 이 기기에서만 쓴다) */
export function localDailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (const ch of `siege-daily:${day}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h & 0x0fffffff;
}

export interface LocalOpts {
  reset?: boolean;
  coins?: number | null;
  lv?: number | null;
  all?: boolean;
  cat?: boolean;
}

export function createLocalApi(store: Storage, opts: LocalOpts = {}): SiegeApi {
  const KEY = 'siege:local';
  const fresh = (): LocalSave => ({
    coins: 200,
    levels: {},
    upgrades: { castle: 0, energy: 0, regen: 0, drum: 0, coin: 0 },
    unlocked: ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'],
    decks: DEFAULT_DECKS.map((d) => d.slice()),
    stages: {},
    codex: { foes: [], bosses: [] },
    rating: 1000,
    wins: 0,
    losses: 0,
    draws: 0,
    cat: false,
    runs: {},
    nextRun: 1,
  });
  let s: LocalSave = fresh();
  if (!opts.reset) {
    try {
      const v = JSON.parse(store.getItem(KEY) ?? 'null');
      if (v && typeof v === 'object') s = { ...s, ...v, runs: {} };
    } catch { /* 새로 */ }
  }
  if (opts.coins != null) s.coins = opts.coins;
  if (opts.lv != null) for (const id of Object.keys(HERO)) s.levels[id] = Math.max(1, Math.min(MAX_HERO_LEVEL, opts.lv));
  if (opts.all) {
    s.unlocked = Object.keys(HERO).filter((id) => id !== 'cat');
    for (const st of STAGES) s.stages[st.id] ??= 3;
  }
  if (opts.cat) s.cat = true;
  const save = () => {
    try {
      store.setItem(KEY, JSON.stringify({ ...s, runs: {} }));
    } catch { /* 저장 못 해도 계속 */ }
  };
  save();
  const RKEY = 'siege:local:replays';
  const readReplays = (): ReplayData[] => {
    try {
      const v = JSON.parse(store.getItem(RKEY) ?? '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  if (opts.reset) {
    try {
      store.removeItem(RKEY);
    } catch { /* 그대로 */ }
  }
  const today = () => kstDay(Date.now());
  const dailyNow = () => (s.daily && s.daily.day === today() ? s.daily : { day: today(), best: null, plays: 0, coins: 0 });
  const view = (): SiegeState => {
    const total = Object.values(s.stages).reduce((a, b) => a + b, 0);
    const d = dailyNow();
    return normalizeState({
      ...s,
      skill: s.skill ?? 'drum',
      endless_best: s.endlessBest ?? 0,
      endless_today: s.endlessDay === today() ? s.endlessToday ?? 0 : 0,
      daily: { ...d, seed: localDailySeed(d.day) },
      total_stars: total,
      cleared: Object.keys(s.stages).length,
      tier: tierOf(s.rating).name,
      pvp_today: 0,
      rules: SIEGE_RULES,
    });
  };
  const fail = (why: string): never => {
    throw new ApiError(why);
  };
  const checkDeck = (deck: string[]) => {
    if (!Array.isArray(deck) || deck.length !== 6 || new Set(deck).size !== 6) fail('bad deck');
    for (const id of deck) {
      if (!HERO[id]) fail('bad deck');
      if (id === 'cat' ? !s.cat : !s.unlocked.includes(id)) fail(id === 'cat' ? 'locked character' : 'locked hero');
    }
  };
  const later = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 60));
  let seedN = 12345;
  const rndSeed = () => {
    seedN = (Math.imul(seedN ^ Date.now(), 2654435761) + 0x9e3779b9) >>> 0;
    return seedN;
  };
  return {
    local: true,
    state: async () => later(view()),
    async missions() {
      const m = localDay(s.mis, kstDay(Date.now()));
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    async saveDecks(decks) {
      if (!Array.isArray(decks) || decks.length !== 3) fail('bad deck');
      decks.forEach(checkDeck);
      s.decks = decks.map((d) => d.slice());
      save();
      return later(view());
    },
    async levelUp(hero) {
      if (!HERO[hero]) fail('bad hero');
      if (hero === 'cat' ? !s.cat : !s.unlocked.includes(hero)) fail('locked hero');
      const L = s.levels[hero] ?? 1;
      if (L >= MAX_HERO_LEVEL) fail('max level');
      const cost = levelCost(L);
      if (s.coins < cost) fail('not enough coins');
      s.coins -= cost;
      s.levels[hero] = L + 1;
      save();
      return later(view());
    },
    async upgrade(kind) {
      if (!UPGRADE_KEYS.includes(kind)) fail('bad kind');
      const cur = s.upgrades[kind] ?? 0;
      if (cur >= MAX_UPGRADE) fail('max upgrade');
      const cost = ECON.upgradeStep * (cur + 1);
      if (s.coins < cost) fail('not enough coins');
      s.coins -= cost;
      s.upgrades[kind] = cur + 1;
      save();
      return later(view());
    },
    async start(stage, deck) {
      if (!STAGE[stage]) fail('bad stage');
      if (stageLock(view(), stage)) fail('locked stage');
      checkDeck(deck);
      const run = String(s.nextRun++);
      const levels: Record<string, number> = {};
      for (const id of deck) levels[id] = s.levels[id] ?? 1;
      const skill = s.skill ?? 'drum';
      s.runs[run] = { stage, skill, seed: rndSeed(), deck: deck.slice(), levels, upgrades: { ...s.upgrades } };
      return later({ run, seed: s.runs[run].seed, levels, upgrades: { ...s.upgrades }, rules: SIEGE_RULES, skill });
    },
    async saveSkill(skill) {
      if (!isSkill(skill)) fail('bad skill');
      s.skill = skill;
      save();
      return later(view());
    },
    async specialStart(kind, deck) {
      if (kind !== 'daily' && kind !== 'endless') fail('bad kind');
      if (kind === 'daily' ? dailyLock(view()) : endlessLock(view())) fail('locked stage');
      checkDeck(deck);
      const run = String(s.nextRun++);
      const levels: Record<string, number> = {};
      for (const id of deck) levels[id] = s.levels[id] ?? 1;
      const skill = s.skill ?? 'drum';
      const seed = kind === 'daily' ? localDailySeed(today()) : rndSeed();
      s.runs[run] = { kind, stage: kind, skill, seed, deck: deck.slice(), levels, upgrades: { ...s.upgrades } };
      return later({ run, seed, levels, upgrades: { ...s.upgrades }, rules: SIEGE_RULES, skill });
    },
    async finishSpecial(run, inputs) {
      const r = s.runs[run];
      if (!r || !r.kind) return { ...normalizeSpecial({}), ok: false, reason: 'no run' };
      delete s.runs[run];
      let out;
      try {
        out = replay(specialCfg(r.kind, { run, seed: r.seed, levels: r.levels, upgrades: r.upgrades, rules: SIEGE_RULES, skill: r.skill }, r.deck), inputs);
      } catch (e) {
        return { ...normalizeSpecial({}), ok: false, reason: (e as Error).message };
      }
      // 서버 siege_special_verified 와 같은 셈: 30초 안에 그만둔 판은 엽전 없음
      const quick = out.quitBy === 0 && out.ticks < 600;
      let coins = 0;
      let score: number;
      let best: number;
      let improved: boolean;
      if (r.kind === 'daily') {
        const d = dailyNow();
        score = dailyScore(out);
        if (!quick && d.coins === 0) coins = ECON.dailyCoins;
        improved = d.best == null || score > d.best;
        best = Math.max(score, d.best ?? score);
        s.daily = { day: d.day, best, plays: d.plays + 1, coins: d.coins + coins };
      } else {
        score = out.ticks;
        const n = s.endlessDay === today() ? s.endlessToday ?? 0 : 0;
        if (!quick) coins = Math.max(0, Math.min(endlessCoins(out.ticks, ECON.endlessTicksPerCoin), ECON.endlessDailyCap - n));
        s.endlessDay = today();
        s.endlessToday = n + coins;
        improved = score > (s.endlessBest ?? 0);
        best = Math.max(score, s.endlessBest ?? 0);
        s.endlessBest = best;
      }
      s.coins += coins;
      save();
      return later({ ok: true, kind: r.kind, score, best, improved, place: 1, total: 1, coins, state: view() });
    },
    async dailyRanking() {
      const d = dailyNow();
      const mine = d.best == null ? null : { place: 1, score: d.best, plays: d.plays };
      return later({ day: d.day, today: d.day, top: mine ? [{ place: 1, nickname: '나 (테스트 모드)', score: mine.score, me: true }] : [], mine, total: mine ? 1 : 0 });
    },
    async replayList() {
      return later({ mine: readReplays().map(({ inputs: _i, ...row }) => row), top: [] });
    },
    async replayGet(match) {
      const r = readReplays().find((x) => x.match === match);
      if (!r) fail('no match');
      return later(normalizeReplay(r));
    },
    async finishSolo(run, inputs) {
      const r = s.runs[run];
      if (!r) return { ...normalizeSolo({}), ok: false, reason: 'no run' };
      delete s.runs[run];
      let out;
      try {
        out = replay({ mode: 'solo', seed: r.seed, stage: r.stage, decks: [r.deck, []], levels: r.levels, upgrades: r.upgrades, skills: [r.skill] }, inputs);
      } catch (e) {
        return { ...normalizeSolo({}), ok: false, reason: (e as Error).message };
      }
      const st = STAGE[r.stage];
      const win = out.winner === 0;
      const prev = s.stages[r.stage];
      const firstClear = win && prev == null;
      const newStars = win ? Math.max(0, out.stars - (prev ?? 0)) : 0;
      const coins = soloCoins(win, st.region, firstClear, newStars, r.upgrades.coin);
      s.coins += coins;
      let unlocked: string | null = null;
      if (win) {
        s.stages[r.stage] = Math.max(prev ?? 0, out.stars);
        const u = REGION_UNLOCK[st.region];
        if (st.sub === 3 && u && !s.unlocked.includes(u)) {
          s.unlocked.push(u);
          unlocked = u;
        }
      }
      const codexNew: string[] = [];
      for (const id of out.foesSeen) {
        const list = st.boss === id ? s.codex.bosses : s.codex.foes;
        if (!list.includes(id)) {
          list.push(id);
          codexNew.push(id);
        }
      }
      // 하루 미션: 바로(30초 안) 그만둔 판은 세지 않는다 (서버 siege_finish_verified 의 quick 과 같다)
      let missions: MissionView | null = null;
      if (!(!win && out.quitBy === 0 && out.ticks < 600)) {
        const m = localDay(s.mis, kstDay(Date.now()));
        missions = addRun(MISSIONS, m, missionStats(out, 0, 'solo')).view;
        s.mis = m;
      }
      save();
      return later({ ok: true, winner: out.winner, stars: out.stars, newStars, coins, firstClear, unlocked, codexNew, gotCoin: false, state: view(), missions });
    },
    async pvpOpen() {
      return later({ match: `L${Date.now().toString(36)}`, seed: rndSeed() });
    },
    async pvpJoin(match) {
      // 테스트 모드: 씨앗 · 덱은 방장이 방 메시지로 알려 준 값을 쓴다 (서버가 없다)
      return later({ match, seed: 0 });
    },
    async voidPvp() { /* 테스트 모드는 기록하지 않는다 */ },
    async pvpStatus() {
      return null;
    },
    async finishPvp(match, decks, inputs, extra) {
      try {
        const out = replay({ mode: 'pvp', seed: extra?.seed ?? 1, decks, skills: extra?.skills, bans: extra?.bans }, inputs);
        // 다시 보기: 이 기기에 최근 5판 (서버는 빠른 대전만 보관하지만 테스트 모드는 모든 대전)
        if (extra?.seed != null) {
          const row: ReplayData = {
            match, at: new Date().toISOString(), ticks: out.ticks, winner: out.winner, rules: SIEGE_RULES, names: extra.names ?? ['나', '상대'], decks,
            seed: extra.seed, skills: extra.skills, bans: extra.bans, inputs, me: extra.me ?? 0,
          };
          try {
            store.setItem(RKEY, JSON.stringify([row, ...readReplays().filter((x) => x.match !== match)].slice(0, 5)));
          } catch { /* 보관 못 해도 계속 */ }
        }
        return later({ ok: true, winner: out.winner, recorded: false, done: true, pending: false, disputed: false, rating: s.rating, delta: 0, coins: 0, gotCoin: false, state: view(), missions: null });
      } catch (e) {
        return { ...normalizePvp({}), ok: false, reason: (e as Error).message };
      }
    },
    pending: () => 0,
    flush: async () => 0,
    catOwned: async () => s.cat,
    async buyCat() {
      if (s.stages['3-3'] == null) return { ok: false, msg: '혼자하기 3지역을 깨면 살 수 있어요' };
      s.cat = true;
      save();
      return { ok: true, msg: '고양이 야옹이가 합류했어요!' };
    },
  };
}

// ---------- 고르기 ----------

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const loc = typeof location !== 'undefined' ? location : null;
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
const numParam = (k: string) => (LOCAL_MODE && params.get(k) != null && params.get(k) !== '' ? Math.max(0, Math.floor(Number(params.get(k)) || 0)) : null);
export const LOCAL_FLAGS = {
  reset: LOCAL_MODE && params.get('reset') === '1',
  coins: numParam('coins'),
  lv: numParam('lv'),
  all: LOCAL_MODE && params.get('all') === '1',
  cat: LOCAL_MODE && params.get('cat') === '1',
  /** 바로 그 판으로 (&stage=1-3) */
  stage: LOCAL_MODE && params.get('stage') && STAGE[params.get('stage')!] ? params.get('stage')! : null,
  /** 바로 AI 연습 (&ai=easy|normal|hard) */
  ai: LOCAL_MODE && ['easy', 'normal', 'hard'].includes(params.get('ai') ?? '') ? (params.get('ai') as 'easy' | 'normal' | 'hard') : null,
  /** 친구 방에 봇 상대 (&bot=1) */
  bot: LOCAL_MODE && params.get('bot') === '1',
  /** 봇 방에서도 밴 단계를 거친다 (&bot=1&ban=1) */
  ban: LOCAL_MODE && params.get('ban') === '1',
};

export async function getApi(local: boolean, uid: string | null): Promise<SiegeApi> {
  if (local || !uid) {
    // stage 로 바로 들어갈 때는 그 판이 열려 있게 모든 판을 연다
    return createLocalApi(localStorage, { ...LOCAL_FLAGS, all: LOCAL_FLAGS.all || !!LOCAL_FLAGS.stage });
  }
  return createSupabaseApi(await worldSupabase(), uid, localStorage);
}
