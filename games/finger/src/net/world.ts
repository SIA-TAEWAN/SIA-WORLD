/**
 * HAPPY WORLD 공통 모듈(shared/*.js) 연결 (시아서바이벌 games/survival/src/net/world.ts 와 같은 방식).
 * 공통 모듈은 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 불러온다.
 * 그래야 로비와 시아핑거가 같은 Supabase 클라이언트·로그인 세션을 쓴다.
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

/** HAPPY WORLD 최상위 (games/finger/ 에서 두 단계 위) */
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

interface CharactersModule {
  loadOwnedCharacters(game: string, force?: boolean): Promise<string[] | null>;
}
let charMod: Promise<CharactersModule> | null = null;
/** 시아핑거에서 해피코인으로 연 추가 캐릭터 id (shared/characters.js, 게임마다 따로). force 면 다시 묻는다. 못 읽으면 null */
export async function loadOwnedCharacters(force = false): Promise<string[] | null> {
  try {
    charMod ??= import(/* @vite-ignore */ new URL('shared/characters.js', root()).href) as Promise<CharactersModule>;
    return await (await charMod).loadOwnedCharacters('finger', force);
  } catch {
    charMod = null;
    return null;
  }
}

interface RankingDialogModule {
  openRanking(opts: { meId?: string | null; first?: string }): () => void;
}
let rankMod: Promise<RankingDialogModule> | null = null;
/** HAPPY WORLD 로비와 같은 랭킹 창 (shared/ranking-dialog.js) 을 시아핑거 탭으로 연다. 못 불러오면 false */
export async function openWorldRanking(meId: string): Promise<boolean> {
  try {
    rankMod ??= import(/* @vite-ignore */ new URL('shared/ranking-dialog.js', root()).href) as Promise<RankingDialogModule>;
    (await rankMod).openRanking({ meId, first: 'finger' });
    return true;
  } catch {
    rankMod = null;
    return false;
  }
}

/** shared/daily.js (오늘의 도전 공통: 082_daily.sql) */
export interface DailyModule {
  dailyToday(): Promise<string>;
  /** 서버 기준 오늘. 5초 안에 못 받거나 실패하면 null (기록이 서버로 가는 판은 이것을 쓴다) */
  dailyTodayStrict(): Promise<string | null>;
  dailySeed(game: string, day: string, salt?: string): number;
  loadDailyRanking(game: string, day?: string | null): Promise<unknown>;
}
let dailyMod: Promise<DailyModule> | null = null;
/** 오늘의 도전 공통 모듈. 못 불러오면 null (화면은 조용히 숨긴다) */
export async function loadDaily(): Promise<DailyModule | null> {
  try {
    dailyMod ??= import(/* @vite-ignore */ new URL('shared/daily.js', root()).href) as Promise<DailyModule>;
    return await dailyMod;
  } catch {
    dailyMod = null;
    return null;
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
  /** 배경음 파일 틀기: shared/audio/bgm/<game>/<scene>.mp3 (scene = main · boss · win · lose). 같은 곡이면 아무 일도 없다 */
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
    return await m.enterGame('finger-lobby', user);
  } catch {
    return null;
  }
}
