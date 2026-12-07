/**
 * HAPPY WORLD 공통 모듈(shared/*.js) 연결 (시아탱크 · 시아트래픽 games/<x>/src/net/world.ts 와 같은 방식).
 * 공통 모듈은 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 불러온다 → 로비와 같은 Supabase 클라이언트 · 로그인 세션.
 * 랭킹 탭 'bubble', 접속 인원 채널 'bubble-lobby', 캐릭터 게임 id 'bubble'.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface WorldUser {
  userId: string;
  loginId: string;
  nickname: string;
  isAdmin?: boolean;
}

interface AuthModule {
  requireLogin(): Promise<WorldUser>;
  onSignedOut(cb: () => void): () => void;
  loginUrl(redirect?: string): string;
}

/** HAPPY WORLD 최상위 (games/bubble/ 에서 두 단계 위) */
const root = () => new URL('../../', document.baseURI);
const shared = (path: string) => new URL(`shared/${path}`, root()).href;

/** HAPPY WORLD 로비 주소 */
export const worldHome = () => new URL('index.html', root()).href;

function lazy<T>(path: string): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => {
    p ??= import(/* @vite-ignore */ shared(path)) as Promise<T>;
    p.catch(() => (p = null));
    return p;
  };
}

export const loadAuth = lazy<AuthModule>('auth.js');
const supaMod = lazy<{ supabase: SupabaseClient; SUPABASE_URL: string; SUPABASE_ANON_KEY: string }>('supabase.js');
/** 공용 Supabase 주소 · 공개 키 (진단 기록을 keepalive fetch 로 올릴 때) */
export async function worldSupabaseInfo(): Promise<{ sb: SupabaseClient; url: string; key: string }> {
  const m = await supaMod();
  return { sb: m.supabase, url: m.SUPABASE_URL, key: m.SUPABASE_ANON_KEY };
}
/** HAPPY WORLD 공용 Supabase 클라이언트 (shared/supabase.js) */
export async function worldSupabase(): Promise<SupabaseClient> {
  return (await supaMod()).supabase;
}

const rankMod = lazy<{ openRanking(opts: { meId?: string | null; first?: string }): () => void }>('ranking-dialog.js');
/** 로비와 같은 랭킹 창을 시아보글 탭으로 연다. 못 불러오면 false */
export async function openWorldRanking(meId: string | null): Promise<boolean> {
  try {
    (await rankMod()).openRanking({ meId, first: 'bubble' });
    return true;
  } catch {
    return false;
  }
}

export interface SoundModule {
  play(name: string, opts?: { delay?: number; volume?: number; rate?: number }): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
  /** 배경음: shared/audio/bgm/bubble/main|boss.mp3, 승리 · 패배는 common/win|lose.mp3 */
  playBgm(game: string, scene?: string): void;
  stopBgm(): void;
}
/** HAPPY WORLD 공용 효과음 · 배경음 (shared/sound.js) */
export const loadSound = lazy<SoundModule>('sound.js');

export interface PresenceHandle {
  full: boolean;
  leave(): Promise<void>;
}
const presenceMod = lazy<{ enterGame(topic: string, user: WorldUser): Promise<PresenceHandle> }>('presence.js');
/** 접속 인원 채널 (로비에 인원이 보이고, 정원이 차면 full). 못 하면 null */
export async function enterLobby(user: WorldUser): Promise<PresenceHandle | null> {
  try {
    return await (await presenceMod()).enterGame('bubble-lobby', user);
  } catch {
    return null;
  }
}

export interface BuyResult {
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
}
const charMod = lazy<CharactersModule>('characters.js');

/** 이 게임에서 해피코인으로 연 추가 캐릭터 id (shared/characters.js). 못 읽으면 null */
export async function loadOwnedCharacters(force = false): Promise<string[] | null> {
  try {
    const list = await (await charMod()).loadOwnedCharacters('bubble', force);
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : null;
  } catch {
    return null;
  }
}

/** 고양이 열기 (shared/characters.js buyCharacter) → { r, text }. 예외를 던지지 않는다 */
export async function buyCat(): Promise<{ r: BuyResult; text: string }> {
  try {
    const m = await charMod();
    const r = (await m.buyCharacter('bubble', 'cat')) ?? { ok: false, reason: 'error' };
    return { r, text: m.buyMessage(r, 'cat') };
  } catch {
    return { r: { ok: false, reason: 'error' }, text: '열지 못했어요. 잠시 후 다시 시도해 주세요' };
  }
}

interface OrientationModule {
  mountLandscape(opts?: { when?: () => boolean; zIndex?: number }): void;
  enterLandscape(): void;
  exitLandscape(): void;
}
let orientation: OrientationModule | null = null;
/** 가로본능 공용 가로 화면 처리 (shared/orientation.js). 못 불러와도 게임은 그대로 */
export async function mountLandscape(): Promise<void> {
  try {
    const mod = (await import(/* @vite-ignore */ shared('orientation.js'))) as OrientationModule;
    orientation = mod;
    mod.mountLandscape({ zIndex: 200 });
  } catch {
    /* 안내 없이 진행 */
  }
}
/** 안드로이드: 전체 화면 + 가로 잠금. 시작 버튼 터치 처리 안에서 바로 부른다 */
export function enterLandscape() {
  try { orientation?.enterLandscape(); } catch { /* 조용히 */ }
}
/** 로비로 나갈 때: 가로 잠금 · 전체 화면 풀기 */
export function exitLandscape() {
  try { orientation?.exitLandscape(); } catch { /* 조용히 */ }
}
