/**
 * HAPPY WORLD 공통 모듈(shared/*.js) 연결 (시아의탑 games/tower/src/net/world.ts 와 같은 방식).
 * 공통 모듈은 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 불러온다.
 * 그래야 로비와 시아요괴행이 같은 Supabase 클라이언트·로그인 세션을 쓴다.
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

/** HAPPY WORLD 최상위 (games/yokai/ 에서 두 단계 위) */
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
/** HAPPY WORLD 로비와 같은 랭킹 창 (shared/ranking-dialog.js) 을 시아요괴행 탭으로 연다. 못 불러오면 false */
export async function openWorldRanking(meId: string): Promise<boolean> {
  try {
    rankMod ??= import(/* @vite-ignore */ new URL('shared/ranking-dialog.js', root()).href) as Promise<RankingDialogModule>;
    (await rankMod).openRanking({ meId, first: 'yokai' });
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
  /** 배경음: shared/audio/bgm/yokai/main|boss.mp3, 승리·패배는 common/win|lose.mp3 */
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
    return await m.enterGame('yokai-lobby', user);
  } catch {
    return null;
  }
}

export interface CharactersModule {
  CAT_PRICE: number;
  faceUrl(id: string): string;
  fullUrl(id: string): string;
  loadOwnedCharacters(game: string, force?: boolean): Promise<string[] | null>;
  loadCharacterProgress(game: string): Promise<{ have: number; need: number; owned: string[] } | null>;
  buyCharacter(game: string, id: string): Promise<BuyCharacterResult>;
  buyMessage(r: BuyCharacterResult, id?: string): string;
}
export interface BuyCharacterResult {
  ok: boolean;
  reason?: 'owned' | 'coin' | 'condition' | 'login' | 'error';
  siaCoins?: number;
  price?: number;
  have?: number;
  need?: number;
}
let charMod: Promise<CharactersModule> | null = null;
/** HAPPY WORLD 추가 캐릭터 (shared/characters.js: 고양이 사기 · 연 목록 · 그림 주소) */
export function loadCharacters(): Promise<CharactersModule> {
  charMod ??= import(/* @vite-ignore */ new URL('shared/characters.js', root()).href) as Promise<CharactersModule>;
  charMod.catch(() => (charMod = null));
  return charMod;
}

interface OrientationModule {
  mountLandscape(opts?: { when?: () => boolean; zIndex?: number }): void;
  enterLandscape(): void;
  exitLandscape(): void;
}
/** 불러온 가로 화면 모듈 (전체 화면 요청은 터치 처리 안에서 바로 불러야 해서 미리 받아 둔다) */
let orientation: OrientationModule | null = null;

/** 가로본능 공용 가로 화면 처리 (shared/orientation.js): 세로로 들면 '가로로 돌려주세요' 안내. 못 불러와도 게임은 그대로 */
export async function mountLandscape(): Promise<void> {
  try {
    const mod = (await import(/* @vite-ignore */ new URL('shared/orientation.js', root()).href)) as OrientationModule;
    orientation = mod;
    mod.mountLandscape({ zIndex: 200 });
  } catch {
    /* 안내 없이 진행 */
  }
}
/** 안드로이드: 전체 화면 + 가로 잠금. 버튼 터치 처리 안에서 바로 부른다 */
export function enterLandscape(): void {
  orientation?.enterLandscape();
}
/** 로비로 나갈 때: 가로 잠금 · 전체 화면 풀기 */
export function exitLandscape(): void {
  orientation?.exitLandscape();
}
