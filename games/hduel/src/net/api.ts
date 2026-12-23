/**
 * 서버 연결. 진짜: SQL hduel_state · hduel_start · hduel_pick + Edge Function hduel-finish (기록을 다시 돌려 확인).
 * 테스트 모드(?local=1): 같은 규칙으로 이 기기(localStorage)에만 저장한다. &reset=1 처음부터 · &units=all 모든 유닛 · &wins=5 승리 수
 */
import { HDUEL_RULES, K, STARTERS, UNIT_IDS, isDeck, type OppKind } from '../../../../supabase/functions/_shared/hduel/data.ts';
import { aiDeck, verifyRun, type Input, type Stats } from '../../../../supabase/functions/_shared/hduel/match.ts';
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
}
export interface Started { run: string; seed: number; kind: OppKind; oppDeck: string[]; oppName: string }
export interface Finished {
  winner: number; counted: boolean; gotCoin: boolean; delta: number; profile: Profile;
  missions?: unknown;
}
export interface HduelApi {
  kind: 'supabase' | 'local';
  state(): Promise<Profile>;
  start(deck: string[], opp: OppKind): Promise<Started>;
  finish(run: Started, log: Input[]): Promise<Finished>;
  pick(unit: string): Promise<Profile>;
  /** 오늘의 미션 (테스트 모드에는 없다) */
  missions(): Promise<unknown>;
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && UNIT_IDS.includes(x)) : []);
function cleanProfile(raw: unknown): Profile {
  const r = (raw ?? {}) as Record<string, unknown>;
  const units = list(r.units);
  const have = units.length ? units : STARTERS.slice();
  const deck = list(r.deck).filter((u) => have.includes(u));
  const offer = list(r.offer);
  return {
    units: have, deck: isDeck(deck) ? deck : have.slice(0, K.deck), wins: num(r.wins), rating: num(r.rating, 1000), rated: num(r.rated),
    offer: offer.length ? offer : null, nextPick: typeof r.nextPick === 'number' ? r.nextPick : null, siaCoins: num(r.siaCoins),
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
      const m = /(game closed|need login|bad deck|no opponent|no offer|bad unit|old rules)/.exec(res.error.message);
      if (m) throw new ApiError(m[1]);
      throw new Error('network');
    }
    return res.data;
  };
  return {
    kind: 'supabase',
    state: async () => cleanProfile(await rpc('hduel_state')),
    async start(deck, opp) {
      const d = (await rpc('hduel_start', { p_deck: deck, p_opp: opp, p_rules: HDUEL_RULES })) as Record<string, unknown>;
      const kind = (typeof d.kind === 'string' && d.kind in K.ai ? d.kind : opp) as OppKind;
      const seed = num(d.seed) >>> 0;
      const oppDeck = list(d.oppDeck);
      // 저장된 덱 대결인데 상대 덱이 없으면 서버와 다른 판이 된다: 시작하지 않는다
      if (kind === 'saved' && !isDeck(oppDeck)) throw new Error('network');
      return { run: String(d.run), seed, kind, oppDeck: isDeck(oppDeck) ? oppDeck : aiDeck(seed, kind), oppName: typeof d.oppName === 'string' ? d.oppName : '' };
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
  };
}

function createLocalApi(): HduelApi {
  const KEY = 'sia:hduel:local';
  interface Save { units: string[]; deck: string[]; wins: number; rating: number; rated: number; offer: string[] | null; coins: number }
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
    async start(deck, opp) {
      if (!isDeck(deck) || deck.some((u) => !save.units.includes(u))) throw new ApiError('bad deck');
      save.deck = deck.slice(); write();
      const seed = params.has('seed') ? Number(params.get('seed')) >>> 0 : (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
      return { run: `local-${++n}`, seed, kind: opp, oppDeck: aiDeck(seed, opp), oppName: opp === 'saved' ? '연습 상대' : '' };
    },
    async finish(run, log) {
      const v = verifyRun(run.seed, save.deck, run.oppDeck, run.kind, log);
      const counted = run.kind !== 'easy';
      let delta = 0;
      if (counted && v.winner === 0) save.wins++;
      if (run.kind === 'saved' && v.winner >= 0) { delta = v.winner === 0 ? 20 : -Math.min(10, save.rating); save.rating += delta; save.rated++; }
      offerIfDue(); write();
      return { winner: v.winner, counted, gotCoin: false, delta, profile: profile() };
    },
    missions: async () => null,
    async pick(unit) {
      if (!save.offer?.includes(unit)) throw new ApiError('no offer');
      save.units.push(unit); save.offer = null; offerIfDue(); write();
      return profile();
    },
  };
}

let api: Promise<HduelApi> | null = null;
export function getApi(): Promise<HduelApi> {
  api ??= LOCAL_MODE ? Promise.resolve(createLocalApi()) : createSupabaseApi();
  return api;
}
export type { Stats };
