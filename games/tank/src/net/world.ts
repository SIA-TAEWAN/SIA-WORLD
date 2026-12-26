/**
 * HAPPY WORLD 공통 모듈(shared/*.js) 연결.
 * 공통 모듈은 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 불러온다.
 * 그래야 로비와 시아탱크가 같은 Supabase 클라이언트·로그인 세션을 쓴다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { spaced } from './spaced';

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

/** HAPPY WORLD 최상위 (games/tank/ 에서 두 단계 위) */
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
  openRanking(opts: { meId?: string | null; first?: 'tank' | 'target' | 'casino' | 'matgo' }): () => void;
}
let rankMod: Promise<RankingDialogModule> | null = null;

/** HAPPY WORLD 로비와 같은 랭킹 창 (shared/ranking-dialog.js). 못 불러오면 false */
export async function openWorldRanking(meId: string, first: 'tank' | 'target' = 'tank'): Promise<boolean> {
  try {
    rankMod ??= import(/* @vite-ignore */ new URL('shared/ranking-dialog.js', root()).href) as Promise<RankingDialogModule>;
    (await rankMod).openRanking({ meId, first });
    return true;
  } catch {
    rankMod = null;
    return false;
  }
}

interface BlocksModule {
  loadBlocks(opts?: { fresh?: boolean }): Promise<unknown>;
  isBlocked(id?: string | null, name?: string | null): boolean;
  onBlocksChange(fn: () => void): () => void;
  /** 지금 로그인한 사람의 목록을 서버에서 다 읽었나 (못 읽은 것과 빈 목록을 가른다) */
  blocksLoaded?(): boolean;
}
let blocks: BlocksModule | null = null;
let blocksJob: Promise<void> | null = null;
/** 목록을 (다시) 읽는다 — 간격은 spaced 가 둔다 */
let readBlocks: (() => void) | null = null;
/** 다시 읽기 사이의 가장 짧은 간격 */
export const BLOCKS_REFRESH_MS = 30_000;
const blockFns = new Set<() => void>();
const tellBlocks = () => blockFns.forEach((f) => f());

/**
 * HAPPY WORLD 차단 목록 (shared/blocks.js) 을 읽어 둔다. 여러 번 불러도 모듈은 한 번만 받는다 (못 받았으면 다음에 다시).
 * 못 불러와도 게임은 그대로다 — 그때는 아무도 가려지지 않는다.
 * 부를 때마다 서버에서 새로 읽는다 (다른 탭 · 기기에서 차단 · 풀기를 했을 수 있다). 30초(BLOCKS_REFRESH_MS) 안에 또 부르면
 * 버리지 않고 남은 시간 뒤에 한 번 읽는다. 앞의 읽기가 실패해 목록이 아직 없으면 간격 없이 바로 다시 읽는다.
 * 대기실에 들어올 때와, 가려졌던 탭이 다시 보일 때 부른다. 목록이 달라지면 모듈이 알린다 (onBlocksChange → onBlocks).
 */
export function initBlocks(): Promise<void> {
  if (blocks && blocksJob) {
    readBlocks?.();
    return blocksJob;
  }
  blocksJob ??= (async () => {
    try {
      const mod = (await import(/* @vite-ignore */ new URL('shared/blocks.js', root()).href)) as BlocksModule;
      mod.onBlocksChange(tellBlocks);
      const loaded = () => {
        try {
          return mod.blocksLoaded?.() !== false;
        } catch {
          return true;
        }
      };
      // loadBlocks 는 던지지 않는다 (못 읽으면 빈 목록 · blocksLoaded() false)
      readBlocks = spaced(() => void mod.loadBlocks({ fresh: true }).catch(() => undefined), BLOCKS_REFRESH_MS, loaded);
      blocks = mod;
      // 지금부터 isBlocked 가 모듈의 목록으로 답한다. 이 페이지가 목록을 이미 읽어 두었을 수 있고(랭킹 → 프로필 창이 같은 모듈을 쓴다),
      // 그때는 새로 읽어도 목록이 같아 모듈이 알리지 않는다 → 먼저 그려 둔 화면을 여기서 한 번 다시 그린다
      tellBlocks();
      readBlocks();
    } catch {
      blocks = null;
      readBlocks = null;
      blocksJob = null;
    }
  })();
  return blocksJob;
}

/** 내가 차단한 사람인가 (id 를 알면 id 로만, 모를 때만 이름으로. 목록을 읽기 전 · 못 읽었을 때는 false) */
export function isBlocked(id?: string | null, name?: string | null): boolean {
  try {
    return !!blocks?.isBlocked(id ?? null, name ?? null);
  } catch {
    return false;
  }
}

/** 차단 목록이 바뀔 때 (처음 읽었을 때 · 차단 · 풀기) — 화면을 다시 그린다. 돌려받은 함수를 부르면 그만 듣는다 */
export function onBlocks(fn: () => void): () => void {
  blockFns.add(fn);
  return () => blockFns.delete(fn);
}

interface ProfileModule {
  /** 돌려주는 것: 그 창을 닫는 함수 (ID 모양이 아니면 열지 않고 undefined) */
  openProfile(userId: string, opts?: { meId?: string | null }): unknown;
}
let profileMod: Promise<ProfileModule> | null = null;
/** 여기서 연 프로필 창을 닫는 함수 */
let profileClose: (() => void) | null = null;
/** 여는 중인 요청 번호 — 모듈을 받는 사이 판이 시작됐으면(closeWorldProfile) 그 요청은 열지 않는다 */
let profileSeq = 0;

/** HAPPY WORLD 프로필 창 (shared/profile.js): 남의 프로필에는 🚨 신고 · 🚫 차단 단추가 있다. 못 불러오면 false */
export async function openWorldProfile(userId: string, meId: string): Promise<boolean> {
  const my = ++profileSeq;
  try {
    profileMod ??= import(/* @vite-ignore */ new URL('shared/profile.js', root()).href) as Promise<ProfileModule>;
    const mod = await profileMod;
    if (my !== profileSeq) return true; // 그 사이 판이 시작됐거나 다른 사람을 눌렀다
    const close = mod.openProfile(userId, { meId });
    profileClose = typeof close === 'function' ? (close as () => void) : null;
    return true;
  } catch {
    profileMod = null;
    return false;
  }
}

/**
 * 여기서 연 프로필 창을 닫는다 (이미 닫혔으면 아무 일도 없다). 판이 시작될 때 부른다:
 * 게임방에서 남의 프로필을 보는 사이 방장이 시작하면, 창이 판을 가린 채 내 턴 시간이 흐른다.
 * 그 위에 신고 창이 떠 있으면([data-sia-modal] — shared/support.js) 둘 다 그대로 둔다: 쓰던 글이 있고,
 * 아래 창만 먼저 닫으면 두 창이 차례로 되돌리는 화면 스크롤 잠금이 어긋난다. 그때는 본인이 닫는다.
 */
export function closeWorldProfile(): void {
  profileSeq++;
  if (typeof document !== 'undefined' && document.querySelector('[data-sia-modal]')) return;
  const close = profileClose;
  profileClose = null;
  try {
    close?.();
  } catch {
    /* 닫지 못해도 판은 그대로 */
  }
}

export interface SoundModule {
  play(name: string, opts?: { delay?: number; volume?: number; rate?: number }): void;
  isMuted(): boolean;
  /** ⚙️ 소리 설정 창 (🎵 배경음 · 🔊 효과음 따로, 시아레이스와 같은 모양). onClose: 닫을 때 */
  openSoundSettings(onClose?: () => void): HTMLElement;
  setMuted(m: boolean): void;
  onMuteChange(cb: (m: boolean) => void): () => void;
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

interface OrientationModule {
  mountLandscape(opts?: { when?: () => boolean; zIndex?: number }): void;
  enterLandscape(): void;
  exitLandscape(): void;
  refreshLandscape(): void;
}
/** 불러온 가로 화면 모듈 (전체 화면 요청은 터치 처리 안에서 바로 불러야 해서 미리 받아 둔다) */
let orientation: OrientationModule | null = null;

/**
 * 가로본능 공용 가로 화면 처리 (shared/orientation.js): 세로로 들면 '가로로 돌려주세요' 안내,
 * 아이폰 사파리는 홈 화면 추가 안내 한 번. 못 불러와도 게임은 그대로.
 */
export async function mountLandscape(): Promise<void> {
  try {
    const mod = (await import(/* @vite-ignore */ new URL('shared/orientation.js', root()).href)) as OrientationModule;
    orientation = mod;
    // 메뉴 소리 버튼(50)·토스트보다 위
    mod.mountLandscape({ zIndex: 200 });
  } catch {
    /* 안내 없이 진행 */
  }
}

/** 안드로이드: 전체 화면 + 가로 잠금. 버튼 터치 처리 안에서 바로 부른다 (모듈을 아직 못 받았으면 건너뛴다) */
export function enterLandscape() {
  orientation?.enterLandscape();
}

/** 로비로 나갈 때: 가로 잠금 · 전체 화면 풀기 */
export function exitLandscape() {
  orientation?.exitLandscape();
}
