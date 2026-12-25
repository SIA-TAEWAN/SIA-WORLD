/**
 * 시아피구 서버 통신 (supabase/migrations/20261208012054_dodge.sql, 세트제 · 유니폼 · 연승전은 20261223112415_dodge_fun.sql). 화면은 이 파일의 DodgeApi 만 쓴다.
 *
 *   state()                                  → DodgeInfo   (리그 진행 · 쓸 수 있는 선수 · 대전 점수 · 순위). 못 보낸 결과가 있으면 먼저 보낸다
 *   leagueStart(level, stage, team, bo3)     → { run, seed }   (bo3 = 3판 2선승 경기) 거절: 'game closed' · 'locked stage' · 'locked character' · 'bad team' …
 *   leagueFinish(run, won, stats)            → FinishResult | null  (null = 못 보냄 → 기기에 두었다 다음 state() 때 다시;
 *                                               서버가 거절하면 recorded false + reason 'rejected')
 *   pvpBegin(room, match, host, guest)       → 1:1 경기 시작을 서버에 알림 (두 기기 모두 알린 경기만 한쪽 보고로 끝낼 수 있다)
 *   forfeit(run)                             → 그만둠 = 패배 (기록 · 해피코인 없음)
 *   pvpReport(r)                             → { status 'waiting'|'done'|'void', rating, delta, wins, losses } | null
 *   setUniform(id)                           → 열린 유니폼 색으로 바꾼다 ('locked uniform' · 'bad uniform')
 *   streakStart(team)                        → StreakStart { streak, wins 0, out [], best, next { run, seed, level, stage, n } }  (연승전)
 *   streakFinish(run, won, stats, out)       → StreakResult | null (null = 못 보냄: 연승전은 다시 보내지 않고 거기서 끝)
 *                                               out = 경기가 끝났을 때 탈락해 있던 내 선수 (오래된 순). 이기면 맨 앞 한 명이 돌아오고 next 가 온다
 *   buyCat() · catProgress()                 → shared/characters.js (고양이: 리그 3승 뒤 해피코인)
 *
 * 서버는 상식 검사만 한다 (경기 시간 · 숫자 범위). 판은 기기에서 돌고 결과(이김/짐 + 활약)만 보낸다.
 * 테스트 모드(?local=1 &all=1 &coins=): 진행은 이 기기(localStorage)에만, 같은 규칙.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { CAT_NEED, LEVELS, LEVEL_NUM, UNIFORMS, isCharId, streakLevel, uniformOf, uniformsOpen, unlockedByWins, type Level } from '../game/data.ts';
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
  /** 고른 유니폼 색 · 열린 색들 (data.ts UNIFORMS 의 id) */
  uniform: string;
  uniforms: string[];
  /** 연승전 최고 연승 · 순위 */
  streakBest: number;
  streakRank: number | null;
}
export interface StreakNext { run: string; seed: number; level: Level; stage: number; n: number }
export interface StreakStart { streak: string; wins: number; out: string[]; best: number; next: StreakNext }
export interface StreakResult {
  recorded: boolean;
  reason: string | null;
  won: boolean;
  ended: boolean;
  wins: number;
  best: number;
  newBest: boolean;
  out: string[];
  next: StreakNext | null;
  gotCoin: boolean;
  siaCoins: number;
  streakRank: number | null;
  uniforms: string[];
}
/** sets · oppSets = 세트제(3판 2선승)에서 내가 · 상대가 딴 세트 수 (단판은 없음) */
export interface MatchStats { sec: number; hits: number; catches: number; specials: number; left: number; oppLeft: number; sets?: number; oppSets?: number }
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
  /** 이 경기 뒤 열린 유니폼 색 (옛 서버는 없음) */
  uniforms?: string[];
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
  /** bo3 = 3판 2선승으로 치르는 경기 (서버가 이김의 최소 시간 · 세트 수를 그에 맞춰 본다) */
  leagueStart(level: Level, stage: number, team: string[], bo3?: boolean): Promise<{ run: string; seed: number }>;
  leagueFinish(run: string, won: boolean, stats: MatchStats): Promise<FinishResult | null>;
  forfeit(run: string): Promise<void>;
  setUniform(id: string): Promise<{ uniform: string; uniforms: string[] }>;
  streakStart(team: string[]): Promise<StreakStart>;
  streakFinish(run: string, won: boolean, stats: MatchStats, out: string[]): Promise<StreakResult | null>;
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
  'locked uniform': '아직 열리지 않은 유니폼이에요',
  'bad uniform': '고를 수 없는 유니폼이에요',
  'unsent result': '아직 보내지 못한 경기 결과가 있어요. 통신이 되면 다시 해 주세요',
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

const strList = (v: unknown, or: string[] = []): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : or);
function normNext(v: unknown): StreakNext | null {
  const d = v as Record<string, unknown> | null;
  if (!d || typeof d.run !== 'string' || !LEVELS.includes(d.level as Level)) return null;
  return { run: d.run, seed: Number(d.seed) >>> 0, level: d.level as Level, stage: Math.min(8, Math.max(1, Number(d.stage) | 0)), n: Math.max(1, Number(d.n) | 0) };
}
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
    uniform: uniformOf(d.uniform).id,
    uniforms: strList(d.uniforms, ['blue']),
    streakBest: Number(d.streakBest ?? 0) || 0,
    streakRank: n(d.streakRank),
  };
}

// ------------------------------------------------------------------ 서버

interface Pending { run: string; won: boolean; stats: MatchStats }
const REJECT = ['no run', 'bad ', 'need login', 'game closed', 'too many'];
/** 서버 요청 하나를 기다리는 가장 긴 시간 */
const RPC_TIMEOUT_MS = 12_000;

class ServerApi implements DodgeApi {
  readonly local = false;
  private key: string;
  constructor(private sb: SupabaseClient, uid: string) {
    this.key = `siadodge:pending:${uid}`;
  }
  private async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    // 답이 오지 않는 요청은 12초에서 끊는다 (통신 실패와 같은 길: 보관 · 다시 보내기 · 알림) — 아니면 버튼 · 결과 창이 끝없이 기다린다
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new ApiError('timeout')), RPC_TIMEOUT_MS); });
    let res: { data: unknown; error: { message: string } | null };
    try { res = await Promise.race([Promise.resolve(this.sb.rpc(fn, args)), late]); } finally { clearTimeout(timer); }
    const { data, error } = res;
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
  async leagueStart(level: Level, stage: number, team: string[], bo3 = false) {
    await this.flush().catch(() => undefined); // 못 보낸 승리가 있으면 먼저 — 아니면 다음 팀이 '잠김' 으로 막힌다
    // 그래도 못 보낸 결과가 남아 있으면 새 경기를 시작하지 않는다: 서버가 새 경기를 시작할 때 오래 열려 있던 판을 진 것으로 닫으므로
    // (dodge_league_begin) 남은 승리가 사라질 수 있다
    if (this.pendingCount() > 0) throw new ApiError('unsent result');
    const d = await this.rpc<{ run: string; seed: number }>('dodge_league_begin', { p_level: level, p_stage: stage, p_team: team, p_sets: bo3 ? 2 : 1 });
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
  async setUniform(id: string) {
    const d = await this.rpc<Record<string, unknown>>('dodge_set_uniform', { p_id: id });
    return { uniform: uniformOf(d?.uniform).id, uniforms: strList(d?.uniforms, ['blue']) };
  }
  async streakStart(team: string[]): Promise<StreakStart> {
    const d = await this.rpc<Record<string, unknown>>('dodge_streak_start', { p_team: team });
    const next = normNext(d?.next);
    if (!next) throw new ApiError('bad answer');
    return { streak: String(d.streak), wins: 0, out: [], best: Number(d.best ?? 0) || 0, next };
  }
  async streakFinish(run: string, won: boolean, stats: MatchStats, out: string[]): Promise<StreakResult | null> {
    // 연승전은 다음 상대를 서버가 정하므로 뒤에 다시 보내지 않는다: 세 번 해 보고 안 되면 거기서 끝 (다음 시작 때 서버가 닫는다)
    for (let i = 0; i < 3; i++) {
      try {
        const d = await this.rpc<Record<string, unknown>>('dodge_streak_finish', { p_run: run, p_won: won, p_stats: stats, p_out: out });
        const next = normNext(d?.next);
        return {
          recorded: !!d.recorded, reason: (d.reason as string | null) ?? null, won: !!d.won, ended: !!d.ended || !next, wins: Number(d.wins ?? 0) || 0,
          best: Number(d.best ?? 0) || 0, newBest: !!d.newBest, out: strList(d.out), next, gotCoin: !!d.gotCoin, siaCoins: Number(d.siaCoins ?? 0) || 0,
          streakRank: d.streakRank == null ? null : Number(d.streakRank), uniforms: strList(d.uniforms, ['blue']),
        };
      } catch (e) {
        if (REJECT.some((x) => String((e as Error).message).includes(x))) return null;
        await new Promise((res) => setTimeout(res, 1500));
      }
    }
    return null;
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

interface LocalSave { league: Record<Level, LeagueProgress>; leagueWins: number; ownedCat: boolean; coins: number; rating: number; pvpWins: number; pvpLosses: number; bestLevel: number | null; bestGames: number | null; runs: Record<string, { level: Level; stage: number; at: number }>; uniform?: string; streakBest?: number; streak?: { id: string; team: string[]; wins: number; out: string[]; run: string } | null }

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
    return { unlocked, ownedCat: this.s.ownedCat || this.all, league: this.s.league, leagueWins: this.s.leagueWins, rating: this.s.rating, pvpWins: this.s.pvpWins, pvpLosses: this.s.pvpLosses, bestLevel: this.s.bestLevel, bestGames: this.s.bestGames, siaCoins: this.s.coins, isAdmin: this.all, pvpRank: null, leagueRank: null,
      uniform: this.uniforms().includes(this.s.uniform ?? 'blue') ? uniformOf(this.s.uniform).id : 'blue', uniforms: this.uniforms(), streakBest: this.s.streakBest ?? 0, streakRank: null };
  }
  /** 서버 _dodge_uniforms 와 같은 셈 (옛 저장 값에는 없는 칸이 있다) */
  private uniforms(): string[] {
    const lg = this.s.league;
    return uniformsOpen({ champs: { easy: lg.easy?.champs ?? 0, normal: lg.normal?.champs ?? 0, hard: lg.hard?.champs ?? 0 }, pvpWins: this.s.pvpWins ?? 0, streakBest: this.s.streakBest ?? 0, all: this.all });
  }
  async setUniform(id: string) {
    if (!UNIFORMS.some((u) => u.id === id)) throw new ApiError('bad uniform');
    if (!this.uniforms().includes(id)) throw new ApiError('locked uniform');
    this.s.uniform = id;
    this.save();
    return { uniform: id, uniforms: this.uniforms() };
  }
  private streakNext(wins: number): StreakNext {
    const n = wins + 1;
    return { run: `local-streak-${Date.now()}-${n}`, seed: (Math.random() * 2 ** 31) >>> 0, level: streakLevel(n), stage: 1 + Math.floor(Math.random() * 8), n };
  }
  async streakStart(team: string[]): Promise<StreakStart> {
    const open = this.info().unlocked;
    if (team.length !== 4 || new Set(team).size !== 4) throw new ApiError('bad team');
    if (team.some((c) => !open.includes(c))) throw new ApiError('locked character');
    const next = this.streakNext(0);
    this.s.streak = { id: `local-${Date.now()}`, team: [...team], wins: 0, out: [], run: next.run };
    this.save();
    return { streak: this.s.streak.id, wins: 0, out: [], best: this.s.streakBest ?? 0, next };
  }
  async streakFinish(run: string, won: boolean, _stats: MatchStats, out: string[]): Promise<StreakResult | null> {
    const st = this.s.streak;
    if (!st || st.run !== run) return null;
    const best0 = this.s.streakBest ?? 0;
    let next: StreakNext | null = null;
    if (won) {
      st.wins++;
      st.out = out.filter((c) => st.team.includes(c)).slice(1, 3); // 맨 앞 한 명이 돌아온다
      this.s.streakBest = Math.max(best0, st.wins);
      next = this.streakNext(st.wins);
      st.run = next.run;
    } else this.s.streak = null;
    this.s.coins++;
    this.save();
    return { recorded: true, reason: null, won, ended: !won, wins: st.wins, best: this.s.streakBest ?? 0, newBest: (this.s.streakBest ?? 0) > best0, out: won ? st.out : [], next,
      gotCoin: true, siaCoins: this.s.coins, streakRank: null, uniforms: this.uniforms() };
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
    if (this.s.streak?.run === run) this.s.streak = null;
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
