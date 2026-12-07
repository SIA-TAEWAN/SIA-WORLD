/**
 * HAPPY WORLD 공통 모듈(shared/*.js) 연결 — 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 부른다 (시아보글 net/world.ts 와 같은 방식)
 * → 로비와 같은 Supabase 클라이언트 · 로그인 세션. 랭킹 탭 'dungeon', 접속 인원 채널 'dungeon-lobby'.
 * 로그인(auth.js) · Supabase(supabase.js) · 랭킹 창(ranking-dialog.js) · 접속 인원(presence.js) · 효과음 · 배경음(sound.js) · 가로 화면(orientation.js).
 */
import type { RealtimeClient } from './channel.ts';

const root = () =>new URL('../../', document.baseURI);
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

export interface WorldUser {
  userId: string;
  loginId: string;
  nickname: string;
  isAdmin?: boolean;
}
interface AuthModule {
  /** 로그인 안 했으면 로그인 화면으로, 닫힌 게임이면(관리자가 아니면) 로비로 보낸다 */
  requireLogin(): Promise<WorldUser>;
  onSignedOut(cb: () => void): () => void;
  loginUrl(redirect?: string): string;
}
export const loadAuth = lazy<AuthModule>('auth.js');

/** shared/supabase.js 의 클라이언트에서 이 게임이 쓰는 것만 (패키지에 supabase-js 를 넣지 않는다) */
export interface ServerClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  functions: {
    invoke(fn: string, o: { body: unknown }): Promise<{ data: unknown; error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null }>;
  };
}
const supaMod = lazy<{ supabase: ServerClient }>('supabase.js');
/** HAPPY WORLD 공용 Supabase 클라이언트 (shared/supabase.js) */
export async function worldSupabase(): Promise<ServerClient> {
  return (await supaMod()).supabase;
}

/** 같은 클라이언트의 실시간 채널 (둘이 하기 방 — ./channel.ts SupaChannel) */
export async function worldRealtime(): Promise<RealtimeClient> {
  return (await supaMod()).supabase as unknown as RealtimeClient;
}

const rankMod =lazy<{ openRanking(opts: { meId?: string | null; first?: string }): () => void }>('ranking-dialog.js');
/** 로비와 같은 랭킹 창을 시아던전 탭으로 연다. 못 불러오면 false */
export async function openWorldRanking(meId: string | null): Promise<boolean> {
  try {
    (await rankMod()).openRanking({ meId, first: 'dungeon' });
    return true;
  } catch {
    return false;
  }
}

export interface PresenceHandle {
  full: boolean;
  leave(): Promise<void>;
}
const presenceMod = lazy<{ enterGame(topic: string, user: WorldUser): Promise<PresenceHandle> }>('presence.js');
/** 접속 인원 채널 (로비에 인원이 보이고, 정원이 차면 full). 못 하면 null */
export async function enterLobby(user: WorldUser): Promise<PresenceHandle | null> {
  try {
    return await (await presenceMod()).enterGame('dungeon-lobby', user);
  } catch {
    return null;
  }
}

export interface SoundModule {
  play(name: string, opts?: { delay?: number; volume?: number; rate?: number }): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
  /** 배경음: shared/audio/bgm/dungeon/main|boss.mp3, 승리 · 패배는 common/win|lose.mp3 */
  playBgm(game: string, scene?: string): void;
  stopBgm(): void;
}
/** HAPPY WORLD 공용 효과음 · 배경음 (shared/sound.js) */
export const loadSound = lazy<SoundModule>('sound.js');

interface OrientationModule {
  mountLandscape(opts?: { when?: () => boolean; zIndex?: number }): void;
  enterLandscape(): void;
  exitLandscape(): void;
}
let orientation: OrientationModule | null = null;
/** 가로본능 공용 가로 화면 처리 (세로로 들면 '가로로 돌려주세요'). 못 불러와도 게임은 그대로 */
export async function mountLandscape(): Promise<void> {
  try {
    const mod = (await import(/* @vite-ignore */ shared('orientation.js'))) as OrientationModule;
    orientation = mod;
    mod.mountLandscape({ zIndex: 200 });
  } catch {
    /* 안내 없이 */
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
