/**
 * HAPPY WORLD 공통 모듈(shared/*.js) 연결. 공통 모듈은 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 불러온다
 * (로비와 같은 Supabase 클라이언트 · 로그인 세션을 쓴다).
 */
export interface SupabaseClient { rpc(name: string, args?: Record<string, unknown>): Promise<{ data: unknown; error: { message?: string } | null }> }
export interface WorldUser { userId: string; loginId: string; nickname: string; isAdmin?: boolean }
interface AuthModule { requireLogin(): Promise<WorldUser>; onSignedOut(cb: () => void): () => void; loginUrl(redirect?: string): string }
export interface SoundModule { isMuted(): boolean; openSoundSettings(onClose?: () => void): HTMLElement; onMuteChange(cb: (m: boolean) => void): () => void; playBgm(game: string, scene?: string): void; stopBgm(): void }
interface OrientationModule { mountLandscape(opts?: { when?: () => boolean; zIndex?: number }): void; enterLandscape(): void; exitLandscape(): void }

/** HAPPY WORLD 최상위 (games/ebell/ 에서 두 단계 위) */
const root = (): URL => new URL('../../', document.baseURI);
export const worldHome = (): string => new URL('index.html', root()).href;
const load = <T>(file: string): Promise<T> => import(/* @vite-ignore */ new URL(`shared/${file}`, root()).href) as Promise<T>;

export const loadAuth = (): Promise<AuthModule> => load<AuthModule>('auth.js');
export async function worldSupabase(): Promise<SupabaseClient> { return (await load<{ supabase: SupabaseClient }>('supabase.js')).supabase; }
export const loadSound = (): Promise<SoundModule> => load<SoundModule>('sound.js');
/** 로비와 같은 랭킹 창을 멈춘 종 탭으로 연다. 못 불러오면 false */
export async function openWorldRanking(meId: string): Promise<boolean> {
  try { const m = await load<{ openRanking(o: { meId?: string | null; first?: string }): () => void }>('ranking-dialog.js'); m.openRanking({ meId, first: 'ebell' }); return true; } catch { return false; }
}
/** 접속 인원 채널 (로비에 인원이 보인다). 못 하면 조용히 넘어간다 */
export async function enterLobby(user: WorldUser): Promise<void> {
  try { const m = await load<{ enterGame(topic: string, user: WorldUser): Promise<unknown> }>('presence.js'); await m.enterGame('ebell-lobby', user); } catch { /* 인원 표시만 빠진다 */ }
}
let orientation: OrientationModule | null = null;
/** 가로 화면 (shared/orientation.js): 세로로 들면 '가로로 돌려주세요' 안내. 못 불러와도 게임은 그대로 */
export async function mountLandscape(): Promise<void> { try { orientation = await load<OrientationModule>('orientation.js'); orientation.mountLandscape({ zIndex: 200 }); } catch { /* 안내만 빠진다 */ } }
export const enterLandscape = (): void => { orientation?.enterLandscape(); };
export const exitLandscape = (): void => { orientation?.exitLandscape(); };
