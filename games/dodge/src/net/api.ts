/**
 * 시아피구 서버 통신 (supabase/migrations/20261208012054_dodge.sql). 화면은 이 파일의 DodgeApi 만 쓴다.
 *
 *   state()                                  → DodgeInfo   (리그 진행 · 쓸 수 있는 선수 · 대전 점수 · 순위). 못 보낸 결과가 있으면 먼저 보낸다
 *   leagueStart(level, stage, team)          → { run, seed }   거절: 'game closed' · 'locked stage' · 'locked character' · 'bad team' …
 *   leagueFinish(run, won, stats)            → FinishResult | null  (null = 못 보냄 → 기기에 두었다 다음 state() 때 다시;
 *                                               서버가 거절하면 recorded false + reason 'rejected')
 *   pvpBegin(room, match, host, guest)       → 1:1 경기 시작을 서버에 알림 (두 기기 모두 알린 경기만 한쪽 보고로 끝낼 수 있다)
 *   forfeit(run)                             → 그만둠 = 패배 (기록 · 해피코인 없음)
 *   pvpReport(r)                             → { status 'waiting'|'done'|'void', rating, delta, wins, losses } | null
 *   buyCat() · catProgress()                 → shared/characters.js (고양이: 리그 3승 뒤 해피코인)
 *
 * 서버는 상식 검사만 한다 (경기 시간 · 숫자 범위). 판은 기기에서 돌고 결과(이김/짐 + 활약)만 보낸다.
 * 테스트 모드(?local=1 &all=1 &coins=): 진행은 이 기기(localStorage)에만, 같은 규칙.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { CAT_NEED, LEVELS, LEVEL_NUM, isCharId, unlockedByWins, type Level } from '../game/data.ts';
import { loadCharacters, worldSupabase, type BuyCharacterResult } from './world.ts';

export class ApiError extends Error {}

export interface LeagueProgress { cleared: number; champs: number; games: number }
export interface DodgeInfo {
  unlocked: string[];
  ownedCat: boolean;
  league: Record<Level, LeagueProgress>;
  leagueWins: number;
  rating: number;
  pvpWins: number;
  pvpLosses: number;
  bestLevel: number | null;
  bestGames: number | null;
  siaCoins: number;
  isAdmin: boolean;
  pvpRank: number | null;
  leagueRank: number | null;
}
export interface MatchStats { sec: number; hits: number; catches: number; specials: number; left: number; oppLeft: number }
export interface FinishResult {
  recorded: boolean;
  reason: string | null;
  won: boolean;
  level: Level;
  stage: number;
  cleared: number;
  champion: boolean;
  newUnlock: string | null;
  gotCoin: boolean;
  siaCoins: number;
  leagueWins: number;
  leagueRank: number | null;
  bestLevel: number | null;
  bestGames: number | null;
}
export interface PvpReport {
  room: string;
  match: number;
  host: string;
  guest: string;
  winner: string;
  reason: 'normal' | 'forfeit' | 'left';
  score: Record<string, number>;
  team: string[];
}
export interface PvpResult { status: 'waiting' | 'done' | 'void'; rating: number; delta: number; wins: number; losses: number }

export interface DodgeApi {
  readonly local: boolean;
  state(): Promise<DodgeInfo>;
  leagueStart(level: Level, stage: number, team: string[]): Promise<{ run: string; seed: number }>;
  leagueFinish(run: string, won: boolean, stats: MatchStats): Promise<FinishResult | null>;
  forfeit(run: string): Promise<void>;
  pvpReport(r: PvpReport): Promise<PvpResult | null>;
  /** 'closed' = 게임이 닫혀 있어 이 경기는 기록되지 않는다 */
  pvpBegin(room: string, match: number, host: string, guest: string): Promise<'ok' | 'closed'>;
  /** 상대 보고를 기다리던 대전을 정리한다 (첫 보고 뒤 120초) */
  pvpSettle(): Promise<void>;
  catProgress(): Promise<{ have: number; need: number } | null>;
  buyCat(): Promise<BuyCharacterResult>;
  pendingCount(): number;
}

const ERRORS: Record<string, string> = {
  'game closed': '지금은 닫혀 있는 게임이에요',
  'locked stage': '아직 열리지 않은 팀이에요',
  'locked character': '아직 쓸 수 없는 선수가 있어요',
  'bad character': '고를 수 없는 선수가 있어요',
  'bad team': '선수 4명을 골라 주세요',
  'need login': '로그인이 필요해요',
};
export function friendly(e: unknown): string {
  const m = String((e as { message?: string })?.message ?? e ?? '');
  for (const [k, v] of Object.entries(ERRORS)) if (m.includes(k)) return v;
  return '서버와 통신하지 못했어요. 잠시 후 다시 해 주세요';
}

const loc = typeof location !== 'undefined' ? location : null;
const params = new URLSearchParams(loc?.search ?? '');
/** 테스트 모드(?local=1): 개발 서버 · 내 컴퓨터에서만 로그인 없이 */
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
export const LOCAL_ALL = LOCAL_MODE && params.get('all') === '1';
export const LOCAL_COINS = LOCAL_MODE && params.get('coins') ? Math.max(0, Number(params.get('coins')) || 0) : null;

const emptyLeague = (): Record<Level, LeagueProgress> => ({ easy: { cleared: 0, champs: 0, games: 0 }, normal: { cleared: 0, champs: 0, games: 0 }, hard: { cleared: 0, champs: 0, games: 0 } });

function normInfo(d: Record<string, unknown>): DodgeInfo {
  const lg = (d.league ?? {}) as Record<string, Partial<LeagueProgress>>;
  const league = emptyLeague();
  for (const l of LEVELS) league[l] = { cleared: Number(lg[l]?.cleared ?? 0), champs: Number(lg[l]?.champs ?? 0), games: Number(lg[l]?.games ?? 0) };
  const n = (v: unknown) => (v == null ? null : Number(v));
  return {
    unlocked: Array.isArray(d.unlocked) ? (d.unlocked as string[]).filter(isCharId) : unlockedByWins(0),
    ownedCat: !!d.ownedCat,
    league,
    leagueWins: Number(d.leagueWins ?? 0),
    rating: Number(d.rating ?? 1000),
    pvpWins: Number(d.pvpWins ?? 0),
    pvpLosses: Number(d.pvpLosses ?? 0),
    bestLevel: n(d.bestLevel),
    bestGames: n(d.bestGames),
    siaCoins: Number(d.siaCoins ?? 0),
    isAdmin: !!d.isAdmin,
    pvpRank: n(d.pvpRank),
    leagueRank: n(d.leagueRank),
  };
}

// ------------------------------------------------------------------ 서버

interface Pending { run: string; won: boolean; stats: MatchStats }
const REJECT = ['no run', 'bad ', 'need login', 'game closed', 'too many'];

class ServerApi implements DodgeApi {
  readonly local = false;
  private key: string;
  constructor(private sb: SupabaseClient, uid: string) {
    this.key = `siadodge:pending:${uid}`;
  }
  private async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new ApiError(error.message);
    return data as T;
  }
  private pending(): Pending[] {
    try { return JSON.parse(localStorage.getItem(this.key) ?? '[]') as Pending[]; } catch { return []; }
  }
  private savePending(list: Pending[]) {
    try { localStorage.setItem(this.key, JSON.stringify(list.slice(-10))); } catch { /* 저장 못 함 */ }
  }
  pendingCount() { return this.pending().length; }
  private async flush() {
    const list = this.pending();
    if (!list.length) return;
    const left: Pending[] = [];
    for (const p of list) {
      try { await this.rpc('dodge_league_finish', { p_run: p.run, p_won: p.won, p_stats: p.stats }); } catch (e) {
        if (!REJECT.some((r) => String((e as Error).message).includes(r))) left.push(p);
      }
    }
    this.savePending(left);
  }
  async state() {
    await this.flush().catch(() => undefined);
    return normInfo(await this.rpc<Record<string, unknown>>('dodge_state'));
  }
  async leagueStart(level: Level, stage: number, team: string[]) {
    await this.flush().catch(() => undefined); // 못 보낸 승리가 있으면 먼저 — 아니면 다음 팀이 '잠김' 으로 막힌다
    const d = await this.rpc<{ run: string; seed: number }>('dodge_league_start', { p_level: level, p_stage: stage, p_team: team });
    return { run: String(d.run), seed: Number(d.seed) >>> 0 };
  }
  async leagueFinish(run: string, won: boolean, stats: MatchStats): Promise<FinishResult | null> {
    try {
      return (await this.rpc<FinishResult>('dodge_league_finish', { p_run: run, p_won: won, p_stats: stats })) ?? null;
    } catch (e) {
      if (REJECT.some((r) => String((e as Error).message).includes(r))) return { recorded: false, reason: 'rejected' } as FinishResult;
      this.savePending([...this.pending(), { run, won, stats }]);
      return null;
    }
  }
  async forfeit(run: string) {
    await this.rpc('dodge_forfeit', { p_run: run }).catch(() => undefined);
  }
  async pvpBegin(room: string, match: number, host: string, guest: string) {
    for (let i = 0; i < 3; i++) {
      try { await this.rpc('dodge_pvp_begin', { p_room: room, p_match: match, p_host: host, p_guest: guest }); return 'ok' as const; } catch (e) {
        if (String((e as Error).message).includes('game closed')) return 'closed' as const;
        if (REJECT.some((x) => String((e as Error).message).includes(x))) break; // 다시 불러도 같은 답 (대기 줄 20개 등)
        await new Promise((res) => setTimeout(res, 1000));
      }
    }
    return 'ok' as const; // 통신 문제: 보고가 시작 알림을 겸한다 (SQL)
  }
  async pvpSettle() {
    await this.rpc('dodge_pvp_settle').catch(() => undefined);
  }
  async pvpReport(r: PvpReport): Promise<PvpResult | null> {
    for (let i = 0; i < 3; i++) {
      try {
        return await this.rpc<PvpResult>('dodge_pvp_report', {
          p_room: r.room, p_match: r.match, p_host: r.host, p_guest: r.guest, p_winner: r.winner, p_reason: r.reason, p_score: r.score, p_team: r.team,
        });
      } catch (e) {
        if (REJECT.some((x) => String((e as Error).message).includes(x))) return null;
        await new Promise((res) => setTimeout(res, 1500));
      }
    }
    return null;
  }
  async catProgress() {
    const m = await loadCharacters().catch(() => null);
    const p = await m?.loadCharacterProgress('dodge').catch(() => null);
    return p ? { have: p.have, need: p.need } : null;
  }
  async buyCat(): Promise<BuyCharacterResult> {
    const m = await loadCharacters();
    return m.buyCharacter('dodge', 'cat');
  }
}

// ------------------------------------------------------------------ 이 기기에만 (?local=1)

interface LocalSave { league: Record<Level, LeagueProgress>; leagueWins: number; ownedCat: boolean; coins: number; rating: number; pvpWins: number; pvpLosses: number; bestLevel: number | null; bestGames: number | null; runs: Record<string, { level: Level; stage: number; at: number }> }

class LocalApi implements DodgeApi {
  readonly local = true;
  private s: LocalSave;
  constructor(private all: boolean, coins: number | null) {
    let s: LocalSave | null = null;
    try { s = JSON.parse(localStorage.getItem('siadodge:local') ?? 'null') as LocalSave; } catch { s = null; }
    this.s = s ?? { league: emptyLeague(), leagueWins: 0, ownedCat: false, coins: 0, rating: 1000, pvpWins: 0, pvpLosses: 0, bestLevel: null, bestGames: null, runs: {} };
    if (coins != null) this.s.coins = coins;
  }
  private save() { try { localStorage.setItem('siadodge:local', JSON.stringify(this.s)); } catch { /* 없음 */ } }
  pendingCount() { return 0; }
  private info(): DodgeInfo {
    const unlocked = this.all ? [...unlockedByWins(99), 'cat'] : [...unlockedByWins(this.s.leagueWins), ...(this.s.ownedCat ? ['cat'] : [])];
    return { unlocked, ownedCat: this.s.ownedCat || this.all, league: this.s.league, leagueWins: this.s.leagueWins, rating: this.s.rating, pvpWins: this.s.pvpWins, pvpLosses: this.s.pvpLosses, bestLevel: this.s.bestLevel, bestGames: this.s.bestGames, siaCoins: this.s.coins, isAdmin: this.all, pvpRank: null, leagueRank: null };
  }
  async state() { return this.info(); }
  async leagueStart(level: Level, stage: number, team: string[]) {
    const lv = this.s.league[level];
    if (!this.all && stage > lv.cleared + 1) throw new ApiError('locked stage');
    const open = this.info().unlocked;
    if (team.length !== 4 || new Set(team).size !== 4) throw new ApiError('bad team');
    if (team.some((c) => !open.includes(c))) throw new ApiError('locked character');
    if (stage === 1 && lv.cleared >= 8) { lv.cleared = 0; lv.games = 0; } // 새 도전 (서버와 같게)
    lv.games++;
    const run = `local-${Date.now()}`;
    this.s.runs = { [run]: { level, stage, at: Date.now() } };
    this.save();
    return { run, seed: (Math.random() * 2 ** 31) >>> 0 };
  }
  async leagueFinish(run: string, won: boolean): Promise<FinishResult | null> {
    const r = this.s.runs[run];
    if (!r) return null;
    delete this.s.runs[run];
    const lv = this.s.league[r.level];
    let champion = false;
    let newUnlock: string | null = null;
    if (won) {
      const before = unlockedByWins(this.s.leagueWins);
      this.s.leagueWins++;
      const after = unlockedByWins(this.s.leagueWins);
      newUnlock = after.find((c) => !before.includes(c)) ?? null;
      const fresh = r.stage === lv.cleared + 1;
      if (fresh) lv.cleared = r.stage;
      if (r.stage === 8 && fresh) {
        champion = true;
        lv.champs++;
        const n = LEVEL_NUM[r.level];
        if (n >= 2 && (this.s.bestLevel == null || n > this.s.bestLevel || (n === this.s.bestLevel && lv.games < (this.s.bestGames ?? 999)))) {
          this.s.bestLevel = n;
          this.s.bestGames = lv.games;
        }
      }
    }
    this.s.coins++;
    this.save();
    return { recorded: true, reason: null, won, level: r.level, stage: r.stage, cleared: lv.cleared, champion, newUnlock, gotCoin: true, siaCoins: this.s.coins, leagueWins: this.s.leagueWins, leagueRank: null, bestLevel: this.s.bestLevel, bestGames: this.s.bestGames };
  }
  async forfeit(run: string) {
    delete this.s.runs[run];
    this.save();
  }
  async pvpBegin() { return 'ok' as const; /* 테스트 모드: 기록 없음 */ }
  async pvpSettle() { /* 없음 */ }
  async pvpReport(r: PvpReport): Promise<PvpResult | null> {
    void r;
    return { status: 'waiting', rating: this.s.rating, delta: 0, wins: this.s.pvpWins, losses: this.s.pvpLosses };
  }
  async catProgress() { return { have: Math.min(this.s.leagueWins, CAT_NEED), need: CAT_NEED }; }
  async buyCat(): Promise<BuyCharacterResult> {
    if (this.s.ownedCat) return { ok: false, reason: 'owned' };
    if (this.s.leagueWins < CAT_NEED) return { ok: false, reason: 'condition', have: this.s.leagueWins, need: CAT_NEED };
    if (this.s.coins < 80) return { ok: false, reason: 'coin', siaCoins: this.s.coins, price: 80 };
    this.s.coins -= 80;
    this.s.ownedCat = true;
    this.save();
    return { ok: true, siaCoins: this.s.coins, price: 80 };
  }
}

export async function getApi(local: boolean, uid: string | null): Promise<DodgeApi> {
  if (local || !uid) return new LocalApi(LOCAL_ALL, LOCAL_COINS);
  return new ServerApi(await worldSupabase(), uid);
}
