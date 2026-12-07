/**
 * HAPPY WORLD 공통 모듈(shared/*.js) 연결.
 * 공통 모듈은 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 불러온다.
 * 그래야 로비와 시아레이스가 같은 Supabase 클라이언트·로그인 세션을 쓴다.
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

interface SupabaseModule {
  supabase: SupabaseClient;
}

/** HAPPY WORLD 최상위 (games/running/ 에서 두 단계 위) */
const root = () => new URL('../../', document.baseURI);

/** HAPPY WORLD 로비 주소 */
export const worldHome = () => new URL('index.html', root()).href;

let authMod: Promise<AuthModule> | null = null;
let supaMod: Promise<SupabaseModule> | null = null;

export function loadAuth(): Promise<AuthModule> {
  authMod ??= import(/* @vite-ignore */ new URL('shared/auth.js', root()).href) as Promise<AuthModule>;
  authMod.catch(() => (authMod = null));
  return authMod;
}

export async function worldSupabase(): Promise<SupabaseClient> {
  supaMod ??= import(/* @vite-ignore */ new URL('shared/supabase.js', root()).href) as Promise<SupabaseModule>;
  supaMod.catch(() => (supaMod = null));
  return (await supaMod).supabase;
}

interface RankingDialogModule {
  openRanking(opts: { meId?: string | null; first?: 'tank' | 'target' | 'casino' | 'matgo' | 'race' }): () => void;
}
let rankMod: Promise<RankingDialogModule> | null = null;

/** HAPPY WORLD 로비와 같은 랭킹 창 (shared/ranking-dialog.js). 못 불러오면 false */
export async function openWorldRanking(meId: string, first: 'tank' | 'target' | 'race' = 'race'): Promise<boolean> {
  try {
    rankMod ??= import(/* @vite-ignore */ new URL('shared/ranking-dialog.js', root()).href) as Promise<RankingDialogModule>;
    (await rankMod).openRanking({ meId, first });
    return true;
  } catch {
    rankMod = null;
    return false;
  }
}

export interface SoundModule {
  play(name: string, opts?: { delay?: number; volume?: number; rate?: number }): void;
  isMuted(): boolean;
  setMuted(m: boolean): void;
  onMuteChange(cb: (m: boolean) => void): () => void;
  /** 배경음 켜기/끄기 (효과음과 따로) */
  isBgmOn(): boolean;
  setBgmOn(on: boolean): void;
  /** ⚙️ 소리 설정 창 (🎵 배경음 · 🔊 효과음 따로, 시아레이스와 같은 모양). onClose: 닫을 때 */
  openSoundSettings(onClose?: () => void): HTMLElement;
  onBgmChange(cb: (on: boolean) => void): () => void;
  /** 배경음 파일 틀기 (shared/audio/bgm/<game>/<scene>.mp3). scene: main | boss | win | lose */
  playBgm(game: string, scene?: string): void;
  /** 배경음 끄기 (페이드 아웃) */
  stopBgm(): void;
}
let soundMod: Promise<SoundModule> | null = null;
/** HAPPY WORLD 공용 효과음 (shared/sound.js) */
export function loadSound(): Promise<SoundModule> {
  soundMod ??= import(/* @vite-ignore */ new URL('shared/sound.js', root()).href) as Promise<SoundModule>;
  soundMod.catch(() => (soundMod = null));
  return soundMod;
}

interface RankIconModule {
  tierSvg(tier: string, size?: number): string;
  TIER_NAME: Record<string, string>;
}
let rankIconMod: Promise<RankIconModule> | null = null;
/** 등급 아이콘(해·달·별·구름) — shared/rank.js */
export function loadRankIcons(): Promise<RankIconModule> {
  rankIconMod ??= import(/* @vite-ignore */ new URL('shared/rank.js', root()).href) as Promise<RankIconModule>;
  rankIconMod.catch(() => (rankIconMod = null));
  return rankIconMod;
}


interface BuyResult {
  ok: boolean;
  reason?: string;
  siaCoins?: number;
  price?: number;
  have?: number;
  need?: number;
}
interface CharactersModule {
  loadOwnedCharacters(game: string, force?: boolean): Promise<string[] | null>;
  buyCharacter(game: string, id: string): Promise<BuyResult>;
  buyMessage(r: BuyResult, id?: string): string;
  loadCharacterProgress(game: string): Promise<{ have: number; need: number; owned: string[] } | null>;
}
let charMod: Promise<CharactersModule> | null = null;
const loadCharMod = () => {
  charMod ??= import(/* @vite-ignore */ new URL('shared/characters.js', root()).href) as Promise<CharactersModule>;
  charMod.catch(() => (charMod = null));
  return charMod;
};

/** 이 게임에서 내가 해피코인으로 연 추가 캐릭터 id (shared/characters.js). 서버를 못 읽으면 null ([] = 연 것 없음) */
export async function loadOwnedCharacters(game: string, force = false): Promise<string[] | null> {
  try {
    const list = await (await loadCharMod()).loadOwnedCharacters(game, force);
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : null;
  } catch {
    return null;
  }
}

/** 이 게임의 고양이 구매 조건 진행 {have, need, owned} (shared/characters.js). 못 읽으면 null */
export async function loadCharacterProgress(game: string): Promise<{ have: number; need: number; owned: string[] } | null> {
  try {
    return (await (await loadCharMod()).loadCharacterProgress(game)) ?? null;
  } catch {
    return null;
  }
}

/** 이 게임에서 캐릭터 열기 (shared/characters.js 의 buyCharacter). 예외를 던지지 않는다 */
export async function buyCharacter(game: string, id: string): Promise<BuyResult> {
  try {
    return (await (await loadCharMod()).buyCharacter(game, id)) ?? { ok: false, reason: 'error' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

/** 구매 결과 → 화면 한 줄 (shared/characters.js 의 buyMessage. 못 불러오면 짧은 기본 글) */
export async function buyMessage(r: BuyResult, id = 'cat'): Promise<string> {
  try {
    return (await loadCharMod()).buyMessage(r, id);
  } catch {
    return r.ok ? '열었어요!' : '열지 못했어요. 잠시 후 다시 시도해 주세요';
  }
}

/** 오늘의 도전 순위 한 줄 (shared/daily.js · 082_daily.sql 의 daily_ranking) */
export interface DailyRow {
  place: number;
  nickname?: string;
  score: number;
  detail?: { ms?: number };
  me?: boolean;
  plays?: number;
}
export interface DailyRanking {
  day: string;
  today: string;
  top: DailyRow[];
  mine: DailyRow | null;
  total: number;
}
interface DailyModule {
  dailyToday(): Promise<string>;
  /** 5초 안에 서버 날짜를 못 받으면 null (기기 시계로 돌아가지 않는다) */
  dailyTodayStrict(): Promise<string | null>;
  loadDailyRanking(game: string, day?: string | null): Promise<DailyRanking | null>;
}
let dailyMod: Promise<DailyModule> | null = null;
const loadDailyMod = () => {
  dailyMod ??= import(/* @vite-ignore */ new URL('shared/daily.js', root()).href) as Promise<DailyModule>;
  dailyMod.catch(() => (dailyMod = null));
  return dailyMod;
};

/**
 * 서버 기준 오늘 'YYYY-MM-DD' (shared/daily.js 의 dailyTodayStrict). 못 받으면 null — 기기 시계로 돌아가지 않는다
 * (기록이 서버로 가는 판은 날짜가 틀리면 다른 트랙이 되므로 시작을 막는다)
 */
export async function worldDailyTodayStrict(): Promise<string | null> {
  try {
    const day = await (await loadDailyMod()).dailyTodayStrict();
    return typeof day === 'string' ? day : null;
  } catch {
    return null;
  }
}

/** 그날 순위 (shared/daily.js 의 loadDailyRanking). 못 불러오면 null */
export async function worldDailyRanking(game: string, day: string | null = null): Promise<DailyRanking | null> {
  try {
    const r = await (await loadDailyMod()).loadDailyRanking(game, day);
    return r && Array.isArray(r.top) ? r : null;
  } catch {
    return null;
  }
}

export interface PresenceHandle {
  full: boolean;
  leave(): Promise<void>;
}
interface PresenceModule {
  enterGame(topic: string, user: WorldUser): Promise<PresenceHandle>;
  GAME_MAX: number;
}
/** 접속 인원 채널 이름 (shared/presence.js 의 GAME_CHANNELS.race 와 같게. 예전 대기실 채널 이름을 그대로 쓴다) */
export const PRESENCE_TOPIC = 'race-lobby';
/** 동시에 들어올 수 있는 사람 수 (shared/presence.js 의 GAME_MAX) */
export const LOBBY_MAX = 30;
/**
 * HAPPY WORLD 접속 인원 채널에 들어간다 (shared/presence.js 의 enterGame: 로비에 인원·이름이 보이고, 정원 30명을 넘으면 full).
 * 시아돌격대·시아핑거와 같은 방식. 못 하면 null (막지 않는다)
 */
export async function enterLobby(user: WorldUser): Promise<PresenceHandle | null> {
  try {
    const m = (await import(/* @vite-ignore */ new URL('shared/presence.js', root()).href)) as PresenceModule;
    return await m.enterGame(PRESENCE_TOPIC, user);
  } catch {
    return null;
  }
}
