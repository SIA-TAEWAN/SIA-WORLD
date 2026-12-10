/**
 * HAPPY WORLD 공통 모듈(shared/*.js) 연결 (시아의탑 games/tower/src/net/world.ts 와 같은 방식).
 * 공통 모듈은 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 불러온다.
 * 그래야 로비와 시아스와이프이 같은 Supabase 클라이언트·로그인 세션을 쓴다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface WorldUser {
  userId: string;
  loginId: string;
  nickname: string;
  /** 관리자 계정 (profiles.is_admin) */
  isAdmin?: boolean;
}

interface AuthModule {
  requireLogin(): Promise<WorldUser>;
  getCurrentUser(): Promise<WorldUser | null>;
  onSignedOut(cb: () => void): () => void;
  loginUrl(redirect?: string): string;
}

/** HAPPY WORLD 최상위 (games/swipe/ 에서 두 단계 위) */
const root = () => new URL('../../', document.baseURI);

/** HAPPY WORLD 로비 주소 */
export const worldHome = () => new URL('index.html', root()).href;

let authMod: Promise<AuthModule> | null = null;

export function loadAuth(): Promise<AuthModule> {
  authMod ??= import(/* @vite-ignore */ new URL('shared/auth.js', root()).href) as Promise<AuthModule>;
  authMod.catch(() => (authMod = null));
  return authMod;
}

let supaMod: Promise<{ supabase: SupabaseClient }> | null = null;
/** HAPPY WORLD 공용 Supabase 클라이언트 (shared/supabase.js) */
export async function worldSupabase(): Promise<SupabaseClient> {
  supaMod ??= import(/* @vite-ignore */ new URL('shared/supabase.js', root()).href) as Promise<{ supabase: SupabaseClient }>;
  supaMod.catch(() => (supaMod = null));
  return (await supaMod).supabase;
}

interface RankingDialogModule {
  openRanking(opts: { meId?: string | null; first?: string }): () => void;
}
let rankMod: Promise<RankingDialogModule> | null = null;
/** HAPPY WORLD 로비와 같은 랭킹 창 (shared/ranking-dialog.js) 을 시아스와이프 탭으로 연다. 못 불러오면 false */
export async function openWorldRanking(meId: string): Promise<boolean> {
  try {
    rankMod ??= import(/* @vite-ignore */ new URL('shared/ranking-dialog.js', root()).href) as Promise<RankingDialogModule>;
    (await rankMod).openRanking({ meId, first: 'swipe' });
    return true;
  } catch {
    rankMod = null;
    return false;
  }
}

export interface SoundModule {
  play(name: string, opts?: { delay?: number; volume?: number; rate?: number }): void;
  isMuted(): boolean;
  /** ⚙️ 소리 설정 창 (🎵 배경음 · 🔊 효과음 따로, 시아레이스와 같은 모양). onClose: 닫을 때 */
  openSoundSettings(onClose?: () => void): HTMLElement;
  setMuted(m: boolean): void;
  onMuteChange(cb: (m: boolean) => void): () => void;
  /** 배경음: shared/audio/bgm/swipe/main|boss.mp3, 승리·패배는 common/win|lose.mp3 */
  playBgm(game: string, scene?: string): void;
  stopBgm(): void;
}
let soundMod: Promise<SoundModule> | null = null;
/** HAPPY WORLD 공용 효과음 (shared/sound.js) */
export function loadSound(): Promise<SoundModule> {
  soundMod ??= import(/* @vite-ignore */ new URL('shared/sound.js', root()).href) as Promise<SoundModule>;
  soundMod.catch(() => (soundMod = null));
  return soundMod;
}

export interface PresenceHandle {
  full: boolean;
  leave(): Promise<void>;
}
interface PresenceModule {
  enterGame(topic: string, user: WorldUser): Promise<PresenceHandle>;
  GAME_MAX: number;
}
/** HAPPY WORLD 접속 인원 채널에 들어간다 (shared/presence.js: 로비에 인원이 보이고, 정원 30명을 넘으면 full). 못 하면 null */
export async function enterLobby(user: WorldUser): Promise<PresenceHandle | null> {
  try {
    const m = (await import(/* @vite-ignore */ new URL('shared/presence.js', root()).href)) as PresenceModule;
    return await m.enterGame('swipe-lobby', user);
  } catch {
    return null;
  }
}

/** 퍼즐 주간리그 화면 조각 (shared/puzzle-league.js — 상태 · 시작은 api.ts 의 leagueStatus · leagueStart) */
export type LeagueChance = 'ready' | 'resume' | 'done' | 'closed';
export interface PuzzleLeagueModule {
  /** 게임 홈 카드 (이번 주 그 게임이 아니면 null). onStart: [도전하기] */
  puzzleLeagueCard(st: object, game: string, opts?: { onStart?: () => void; isAdmin?: boolean }): HTMLElement | null;
  /** 시작 확인 창 (도전은 한 주에 한 번) */
  confirmPuzzleLeague(st: object, game: string): Promise<boolean>;
  /** 결과 화면 한 줄 (판 끝 결과의 league) */
  puzzleLeagueResultEl(game: string, league: object | null): HTMLElement | null;
  leagueChance(st: object | null): LeagueChance;
  puzzleLeagueErrorText(e: unknown): string;
  openPuzzleLeagueRanking(meId?: string | null): Promise<unknown>;
}
let leagueMod: Promise<PuzzleLeagueModule> | null = null;
/** HAPPY WORLD 퍼즐 주간리그 화면 조각 (shared/puzzle-league.js) */
export function loadPuzzleLeague(): Promise<PuzzleLeagueModule> {
  leagueMod ??= import(/* @vite-ignore */ new URL('shared/puzzle-league.js', root()).href) as Promise<PuzzleLeagueModule>;
  leagueMod.catch(() => (leagueMod = null));
  return leagueMod;
}

/** 도전장 (shared/duel.js · 20261210091849_duel.sql) 가운데 게임 화면이 쓰는 것. 판 끝은 *-finish 그대로 → 결과에 duel 이 붙는다 */
export interface DuelView {
  id: string;
  game: string;
  stage: number | null;
  side: 'from' | 'to';
  result: string;
  me?: { state?: string; score?: number | null };
  opponent?: { nickname?: string };
  [k: string]: unknown;
}
export interface DuelModule {
  getDuel(id: string): Promise<DuelView>;
  /** 이 도전장을 지금 할 수 없는 까닭 (할 수 있으면 '') */
  duelBlockedText(d: DuelView | null): string;
  /** 시작 확인 창 (한 사람 한 번) */
  confirmDuel(d: DuelView): Promise<boolean>;
  startDuel(id: string): Promise<{ run: string; seed: number; stage: number | null; game: string; duel: string; opponent?: string }>;
  duelErrorText(e: unknown): string;
  /** 결과 화면 한 줄 (판 끝 결과의 duel) */
  duelResultEl(duel: object | null): HTMLElement | null;
}
let duelMod: Promise<DuelModule> | null = null;
/** HAPPY WORLD 도전장 화면 조각 (shared/duel.js) */
export function loadDuel(): Promise<DuelModule> {
  duelMod ??= import(/* @vite-ignore */ new URL('shared/duel.js', root()).href) as Promise<DuelModule>;
  duelMod.catch(() => (duelMod = null));
  return duelMod;
}
/** 로비 도전장 카드에서 ?duel=<id> 로 왔으면 그 id (한 번 읽고 주소에서 뺀다 — 새로 고침에 확인 창이 또 뜨지 않게). 없으면 null */
export function takeDuelParam(): string | null {
  const url = new URL(location.href);
  if (!url.searchParams.has('duel')) return null;
  const v = url.searchParams.get('duel') ?? '';
  url.searchParams.delete('duel');
  try { history.replaceState(history.state, '', url.href); } catch { /* 주소는 그대로 */ }
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
}
