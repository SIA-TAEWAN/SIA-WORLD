/**
 * SIA WORLD 공통 모듈(shared/*.js) 연결 — 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 부른다 (시아보글 net/world.ts 와 같은 방식).
 * M1: 가로 화면(orientation.js)과 효과음(sound.js)만. 로그인 · 랭킹 · 저장은 M4.
 */
const root = () => new URL('../../', document.baseURI);
const shared = (path: string) => new URL(`shared/${path}`, root()).href;

/** SIA WORLD 로비 주소 */
export const worldHome = () => new URL('index.html', root()).href;

export interface SoundModule {
  play(name: string, opts?: { delay?: number; volume?: number; rate?: number }): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
}
let soundP: Promise<SoundModule> | null = null;
export function loadSound(): Promise<SoundModule> {
  soundP ??= import(/* @vite-ignore */ shared('sound.js')) as Promise<SoundModule>;
  soundP.catch(() => { soundP = null; });
  return soundP;
}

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
