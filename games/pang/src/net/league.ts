/**
 * 퍼즐 주간리그 (shared/puzzle-league.js · 20261207094056_puzzle_league.sql) 연결.
 * 공통 모듈이라 빌드에 넣지 않고 실행 중에 ../../shared/ 에서 불러온다 (world.ts 와 같은 방식).
 * 이번 주 리그 게임이 팡팡이면: 지도 위 리그 카드 · 시작 확인 창(도전 한 번) · 결과 줄. 테스트 모드(?local=1)에는 없다.
 */

/** puzzle_league_status() 의 내 도전 */
export interface LeagueMe {
  started?: boolean;
  finished?: boolean;
  recorded?: boolean;
  score?: number | null;
  place?: number | null;
  total?: number | null;
  resumable?: boolean;
}
/** puzzle_league_status() */
export interface LeagueStatus {
  active: boolean;
  game?: string;
  stage?: number | null;
  settled?: boolean;
  open?: boolean;
  me?: LeagueMe | null;
  [k: string]: unknown;
}
/** puzzle_league_start(game) */
export interface LeagueStart {
  run: string;
  seed: number;
  stage: number;
  week: string;
  game: string;
  resume: boolean;
}
export type LeagueChance = 'ready' | 'resume' | 'done' | 'closed';

/** shared/puzzle-league.js 가운데 시아팡팡이 쓰는 것 */
export interface PuzzleLeagueModule {
  loadPuzzleLeagueFor(game: string): Promise<LeagueStatus | null>;
  leagueChance(st: LeagueStatus | null): LeagueChance;
  startPuzzleLeague(game: string): Promise<LeagueStart>;
  puzzleLeagueErrorText(e: unknown): string;
  puzzleLeagueCard(st: LeagueStatus | null, game: string, opts?: { onStart?: () => void; isAdmin?: boolean }): HTMLElement | null;
  confirmPuzzleLeague(st: LeagueStatus | null, game: string): Promise<boolean>;
  puzzleLeagueResultEl(game: string, league: unknown): HTMLElement | null;
  openPuzzleLeagueRanking(meId?: string | null): Promise<unknown>;
}

let mod: Promise<PuzzleLeagueModule> | null = null;
/** shared/puzzle-league.js 불러오기 (실패하면 다음에 다시) */
export function loadLeagueModule(): Promise<PuzzleLeagueModule> {
  mod ??= import(/* @vite-ignore */ new URL('shared/puzzle-league.js', new URL('../../', document.baseURI)).href) as Promise<PuzzleLeagueModule>;
  mod.catch(() => (mod = null));
  return mod;
}

/** 페이지 주소에 ?league=1 (로비 배너의 '도전하기 →') 이 있는지 */
export function wantsLeague(search: string): boolean {
  return new URLSearchParams(search).get('league') === '1';
}

/** ?league=1 로 들어왔을 때 할 일: 도전이 남았으면 확인 창(시작은 꼭 확인 뒤에), 끝났으면 카드만 보이게 */
export function leagueArrival(chance: LeagueChance | null): 'confirm' | 'show' | 'none' {
  if (chance === 'ready' || chance === 'resume') return 'confirm';
  if (chance === 'done' || chance === 'closed') return 'show';
  return 'none';
}

/** 그 주 리그 스테이지가 이 기기의 판 목록에 있는지 (없으면 새 버전이 필요) */
export function leagueStageOk(stage: unknown, last: number): stage is number {
  return Number.isInteger(stage) && (stage as number) >= 1 && (stage as number) <= last;
}

/** 주소에서 league=1 을 지운다 (새로 고침 때 확인 창이 다시 뜨지 않게) */
export function withoutLeagueParam(href: string): string {
  const u = new URL(href);
  u.searchParams.delete('league');
  return u.href;
}

/** 앱(app.js)에 넘기는 리그 연결 — 로그인했을 때만 (테스트 모드는 null) */
export interface LeagueHooks {
  mod: () => Promise<PuzzleLeagueModule>;
  isAdmin: boolean;
  /** ?league=1 로 들어왔는지 */
  arrival: boolean;
}
