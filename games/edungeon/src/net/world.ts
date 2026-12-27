/**
 * HAPPY WORLD 공통 모듈(shared/*.js) 연결. 공통 모듈은 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 불러온다
 * (로비와 같은 Supabase 클라이언트 · 로그인 세션을 쓴다).
 */
import type { RealtimeClient } from './channel';

/** 공용 Supabase 클라이언트에서 쓰는 부분만 */
export interface SupabaseClient {
  functions: { invoke(name: string, opts: { body: unknown }): Promise<{ data: unknown; error: unknown }> };
}

export interface WorldUser { userId: string; loginId: string; nickname: string; isAdmin?: boolean }
interface AuthModule {
  requireLogin(): Promise<WorldUser>;
  onSignedOut(cb: () => void): () => void;
  loginUrl(redirect?: string): string;
}
/** HAPPY WORLD 최상위 (games/edungeon/ 에서 두 단계 위) */
const root = () => new URL('../../', document.baseURI);
export const worldHome = () => new URL('index.html', root()).href;
const load = <T>(file: string) => import(/* @vite-ignore */ new URL(`shared/${file}`, root()).href) as Promise<T>;

let authMod: Promise<AuthModule> | null = null;
export function loadAuth(): Promise<AuthModule> {
  authMod ??= load<AuthModule>('auth.js');
  authMod.catch(() => (authMod = null));
  return authMod;
}
let supaMod: Promise<{ supabase: SupabaseClient }> | null = null;
export async function worldSupabase(): Promise<SupabaseClient> {
  supaMod ??= load<{ supabase: SupabaseClient }>('supabase.js');
  supaMod.catch(() => (supaMod = null));
  return (await supaMod).supabase;
}
/** 로비와 같은 랭킹 창을 엘리멘탈 나이츠: 원소의 심연 탭으로 연다. 못 불러오면 false */
export async function openWorldRanking(meId: string): Promise<boolean> {
  try {
    const m = await load<{ openRanking(o: { meId?: string | null; first?: string }): () => void }>('ranking-dialog.js');
    m.openRanking({ meId, first: 'edungeon' });
    return true;
  } catch {
    return false;
  }
}
/** 같은 클라이언트의 실시간 채널 (같이 하기 방 — ./channel.ts) */
export async function worldRealtime(): Promise<RealtimeClient> { return (await worldSupabase()) as unknown as RealtimeClient; }
export interface BlocksModule { loadBlocks(): Promise<unknown>; isBlocked(id?: string | null, name?: string | null): boolean; onBlocksChange(cb: () => void): () => void }
/** 내가 차단한 사람 (shared/blocks.js). 못 읽으면 null */
export async function loadBlocks(): Promise<BlocksModule | null> { try { const m = await load<BlocksModule>('blocks.js'); void m.loadBlocks(); return m; } catch { return null; } }
export interface SoundModule {
  isMuted(): boolean;
  openSoundSettings(onClose?: () => void): HTMLElement;
  onMuteChange(cb: (m: boolean) => void): () => void;
  playBgm(game: string, scene?: string): void;
  stopBgm(): void;
}
let soundMod: Promise<SoundModule> | null = null;
export function loadSound(): Promise<SoundModule> {
  soundMod ??= load<SoundModule>('sound.js');
  soundMod.catch(() => (soundMod = null));
  return soundMod;
}
/** 접속 인원 채널 (로비에 인원이 보인다). 못 하면 조용히 넘어간다 */
export async function enterLobby(user: WorldUser): Promise<void> {
  try {
    const m = await load<{ enterGame(topic: string, user: WorldUser): Promise<unknown> }>('presence.js');
    await m.enterGame('edungeon-lobby', user);
  } catch {
    /* 인원 표시만 빠진다 */
  }
}
