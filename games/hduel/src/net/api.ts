/**
 * 서버 연결. 진짜: SQL hduel_state · hduel_start · hduel_pick + Edge Function hduel-finish (기록을 다시 돌려 확인).
 * 테스트 모드(?local=1): 같은 규칙으로 이 기기(localStorage)에만 저장한다. &reset=1 처음부터 · &units=all 모든 유닛 · &wins=5 승리 수
 */
import { HDUEL_RULES, K, STARTERS, UNIT_IDS, isDeck, type OppKind } from '../../../../supabase/functions/_shared/hduel/data.ts';
import { aiDeck, verifyRun, type Input, type Stats } from '../../../../supabase/functions/_shared/hduel/match.ts';
import { cleanReplay, cleanReplayRow, type ReplayData, type ReplayRow } from '../replay';
import { LOCAL_MODE, params } from './local';
import { worldSupabase } from './world';

export class ApiError extends Error {}
export interface Profile {
  units: string[]; deck: string[]; wins: number; rating: number; rated: number;
  /** 고르기를 기다리는 유닛들 (없으면 null) */
  offer: string[] | null;
  /** 다음 고르기까지 남은 승리 (다 모았으면 null) */
  nextPick: number | null;
  siaCoins: number;
  /** 유닛 → 그 유닛을 덱에 넣고 이긴 판 수 */
  mastery: Record<string, number>;
  /** 도전의 탑: 깬 단계 */
  tower: number;
}
/** 골라서 겨룰 수 있는 사람 */
export interface Person { id: string; name: string; rating: number; deck: string[] }
export interface Started { run: string; seed: number; kind: OppKind; oppDeck: string[]; oppName: string; level: number }
export interface Finished {
  winner: number; counted: boolean; gotCoin: boolean; delta: number; profile: Profile;
  missions?: unknown;
}
export interface HduelApi {
  kind: 'supabase' | 'local';
  state(): Promise<Profile>;
  start(deck: string[], opp: OppKind, target?: string): Promise<Started>;
  /** 골라서 겨룰 수 있는 사람들 (점수 높은 순) */
  people(): Promise<Person[]>;
  finish(run: Started, log: Input[]): Promise<Finished>;
  pick(unit: string): Promise<Profile>;
  /** 오늘의 미션 (테스트 모드에는 없다) */
  missions(): Promise<unknown>;
  /** 다시 보기: 내 끝난 판 최근 5개 (새 것부터). 읽기만 한다 */
  replays(): Promise<ReplayRow[]>;
  /** 다시 볼 판 하나 (내 판만). 없거나 볼 수 없으면 ApiError('no run'). 읽기만 한다 */
  replay(id: string): Promise<ReplayData>;
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && UNIT_IDS.includes(x)) : []);
function cleanProfile(raw: unknown): Profile {
  const r = (raw ?? {}) as Record<string, unknown>;
  const units = list(r.units);
  const have = units.length ? units : STARTERS.slice();
  const deck = list(r.deck).filter((u) => have.includes(u));
  const offer = list(r.offer);
  const mastery: Record<string, number> = {};
  if (r.mastery && typeof r.mastery === 'object') for (const u of UNIT_IDS) { const n = (r.mastery as Record<string, unknown>)[u]; if (typeof n === 'number' && n > 0) mastery[u] = Math.floor(n); }
  return {
    units: have, deck: isDeck(deck) ? deck : have.slice(0, K.deck), wins: num(r.wins), rating: num(r.rating, 1000), rated: num(r.rated),
    offer: offer.length ? offer : null, nextPick: typeof r.nextPick === 'number' ? r.nextPick : null, siaCoins: num(r.siaCoins),
    mastery, tower: Math.max(0, Math.floor(num(r.tower))),
  };
}
const nextPickOf = (wins: number, units: number): number | null => {
  const done = units - STARTERS.length;
  return done >= K.pickWins.length ? null : Math.max(0, K.pickWins[done] - wins);
};

const TIMEOUT = 20_000;
const withTimeout = <T>(p: PromiseLike<T>, ms = TIMEOUT) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function createSupabaseApi(): Promise<HduelApi> {
  const sb = await worldSupabase();
  const rpc = async (name: string, args?: Record<string, unknown>): Promise<unknown> => {
    let res;
    try { res = await withTimeout(sb.rpc(name, args)); } catch { throw new Error('network'); }
    if (res.error) {
      const m = /(game closed|need login|bad deck|no opponent|no offer|bad unit|old rules|no run)/.exec(res.error.message);
      if (m) throw new ApiError(m[1]);
      throw new Error('network');
    }
    return res.data;
  };
  return {
    kind: 'supabase',
    state: async () => cleanProfile(await rpc('hduel_state')),
    async people() {
      const d = await rpc('hduel_people');
      return (Array.isArray(d) ? d : []).map((x) => x as Record<string, unknown>).filter((x) => typeof x.id === 'string' && isDeck(list(x.deck)))
        .map((x) => ({ id: x.id as string, name: typeof x.name === 'string' ? x.name : '', rating: num(x.rating, 1000), deck: list(x.deck) }));
    },
    async start(deck, opp, target) {
      const d = (await rpc('hduel_start', { p_deck: deck, p_opp: opp, p_rules: HDUEL_RULES, p_target: opp === 'friend' ? target ?? null : null })) as Record<string, unknown>;
      const kind = (typeof d.kind === 'string' && d.kind in K.ai ? d.kind : opp) as OppKind;
      const seed = num(d.seed) >>> 0;
      const oppDeck = list(d.oppDeck);
      // 저장된 덱 대결인데 상대 덱이 없으면 서버와 다른 판이 된다: 시작하지 않는다
      if ((kind === 'saved' || kind === 'friend') && !isDeck(oppDeck)) throw new Error('network');
      return { run: String(d.run), seed, kind, oppDeck: isDeck(oppDeck) ? oppDeck : aiDeck(seed, kind), oppName: typeof d.oppName === 'string' ? d.oppName : '', level: Math.max(0, Math.floor(num(d.level))) };
    },
    async finish(run, log) {
      let res;
      try { res = await withTimeout(sb.functions.invoke('hduel-finish', { body: { rules: HDUEL_RULES, runId: run.run, log } })); } catch { throw new Error('network'); }
      if (res.error) {
        const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
        const status = ctx?.status ?? 0;
        if (status >= 400 && status < 500) {
          const j = (await ctx?.json?.().catch(() => null)) as { error?: unknown } | null;
          throw new ApiError(typeof j?.error === 'string' ? j.error : 'rejected');
        }
        throw new Error('network');
      }
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { winner: num(d.winner, -1), counted: d.counted === true, gotCoin: d.gotCoin === true, delta: num(d.delta), profile: cleanProfile(d.profile), missions: d.missions };
    },
    pick: async (unit) => cleanProfile(await rpc('hduel_pick', { p_unit: unit })),
    missions: () => rpc('mission_today', { p_game: 'hduel' }),
    async replays() {
      const d = await rpc('hduel_replay_list');
      return (Array.isArray(d) ? d : []).map(cleanReplayRow).filter((x): x is ReplayRow => !!x);
    },
    async replay(id) {
      const d = cleanReplay(await rpc('hduel_replay_get', { p_run: id }));
      if (!d) throw new ApiError('no run');
      return d;
    },
  };
}

function createLocalApi(): HduelApi {
  const KEY = 'sia:hduel:local';
  /** 끝난 판 (다시 보기용): 서버의 hduel_runs 한 줄과 같은 것 */
  type Kept = ReplayData & { id: string; at: string };
  interface Save { units: string[]; deck: string[]; wins: number; rating: number; rated: number; offer: string[] | null; coins: number; mastery?: Record<string, number>; tower?: number; replays?: Kept[] }
  const read = (): Save => {
    let s: Save | null = null;
    try { s = params.get('reset') === '1' ? null : (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Save | null); } catch { /* 처음부터 */ }
    s ??= { units: STARTERS.slice(), deck: STARTERS.slice(), wins: 0, rating: 1000, rated: 0, offer: null, coins: 0 };
    if (params.get('units') === 'all') s.units = UNIT_IDS.slice();
    if (params.has('wins')) s.wins = Number(params.get('wins')) || 0;
    return s;
  };
  let save = read();
  const write = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* 저장 못 해도 계속 */ } };
  const profile = (): Profile => cleanProfile({ ...save, siaCoins: save.coins, nextPick: nextPickOf(save.wins, save.units.length) });
  /** 고르기 기회가 왔으면 없는 유닛 셋을 내놓는다 */
  const offerIfDue = () => {
    const done = save.units.length - STARTERS.length;
    if (save.offer || done >= K.pickWins.length || save.wins < K.pickWins[done]) return;
    const rest = UNIT_IDS.filter((u) => !save.units.includes(u)).sort(() => Math.random() - 0.5);
    if (rest.length === 1) save.units.push(rest[0]); else save.offer = rest.slice(0, 3);
  };
  let n = 0;
  return {
    kind: 'local',
    state: async () => { offerIfDue(); write(); return profile(); },
    people: async () => [{ id: 'local', name: '연습 상대', rating: 1000, deck: aiDeck(7, 'hard') }],
    async start(deck, opp) {
      if (!isDeck(deck) || deck.some((u) => !save.units.includes(u))) throw new ApiError('bad deck');
      save.deck = deck.slice(); write();
      const seed = params.has('seed') ? Number(params.get('seed')) >>> 0 : (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
      return { run: `local-${++n}`, seed, kind: opp, oppDeck: aiDeck(seed, opp), oppName: opp === 'saved' || opp === 'friend' ? '연습 상대' : '', level: opp === 'tower' ? Math.min((save.tower ?? 0) + 1, K.towerMax) : 0 };
    },
    async finish(run, log) {
      const v = verifyRun(run.seed, save.deck, run.oppDeck, run.kind, log, run.level);
      const counted = run.kind !== 'easy';
      let delta = 0;
      if (counted && v.winner === 0) {
        save.wins++;
        save.mastery ??= {};
        for (const u of save.deck) save.mastery[u] = (save.mastery[u] ?? 0) + 1;
        if (run.kind === 'tower') save.tower = Math.max(save.tower ?? 0, run.level);
      }
      if (run.kind === 'saved' && v.winner >= 0) { delta = v.winner === 0 ? 20 : -Math.min(10, save.rating); save.rating += delta; save.rated++; }
      // 다시 보기 목록에 나올 판: 끝난 판 최근 5개만 둔다 (서버는 hduel_runs 에 남는다)
      save.replays = [{ id: `${Date.now()}-${run.run}`, at: new Date().toISOString(), seed: run.seed, deck: save.deck.slice(), oppDeck: run.oppDeck.slice(), kind: run.kind, level: run.level, log: log.slice(), oppName: run.oppName, rules: HDUEL_RULES, winner: v.winner, rounds: v.rounds }, ...(Array.isArray(save.replays) ? save.replays : [])].slice(0, 5);
      offerIfDue(); write();
      return { winner: v.winner, counted, gotCoin: false, delta, profile: profile() };
    },
    missions: async () => null,
    async pick(unit) {
      if (!save.offer?.includes(unit)) throw new ApiError('no offer');
      save.units.push(unit); save.offer = null; offerIfDue(); write();
      return profile();
    },
    replays: async () => (Array.isArray(save.replays) ? save.replays : []).map(cleanReplayRow).filter((x): x is ReplayRow => !!x),
    async replay(id) {
      const d = cleanReplay((Array.isArray(save.replays) ? save.replays : []).find((x) => x?.id === id));
      if (!d) throw new ApiError('no run');
      return d;
    },
  };
}

let api: Promise<HduelApi> | null = null;
export function getApi(): Promise<HduelApi> {
  api ??= LOCAL_MODE ? Promise.resolve(createLocalApi()) : createSupabaseApi();
  return api;
}
export type { Stats };
