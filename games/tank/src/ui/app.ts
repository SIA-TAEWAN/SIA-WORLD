import type { GameConfig } from '../scenes/GameScene';
import { TANK_IDS, type ItemId, type TankChoice, type TankId } from '../game/data';
import type { MapId } from '../data/maps';
import type { Difficulty } from '../game/types';
import { load, save } from './storage';
import { music } from './music';
import { sfx } from './sfx';
import { DPR } from './dpr';
import { closeWorldProfile } from '../net/world';
import { fixStaleTouches } from '../../../../shared/phaser-touch.js';
import { guardGl } from '../../../../shared/gl-guard.js';

/** 게임 캔버스 크기 맞추기 (게임 중에만) */
let onResize: (() => void) | null = null;

export type Opponent = Difficulty | 'local';

export const app = document.getElementById('app')!;
const gameEl = document.getElementById('game')!;
const hudEl = document.getElementById('hud-layer')!;
export const touch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

const saved = load();
/**
 * 처음 온 기기 (탱크 · 상대 · 맵 · 모드를 한 번도 고르지 않았다): AI 쉬움 + 초보 모드로 시작한다.
 * 서툰 사람 봇(tools/novice.ts) 승률 — AI 보통 · 일반 10.8% (43% 판은 한 발도 못 맞힘), AI 쉬움 · 초보 90%.
 * 전적 · 해피코인은 보통 · 어려움 + 일반에서만이라 (aiRanked) 첫 판 뒤 결과 화면이 도전을 권한다.
 */
export const firstVisit = Object.keys(saved).length === 0;
export const state = {
  /** 내 닉네임 (HAPPY WORLD 계정, 시작할 때 정해진다) */
  name: '',
  /** 관리자 계정: AI 대전에서 필살기 게이지 가득, 랜덤 탱크는 언제나 열두빛 */
  isAdmin: false,
  tank: (TANK_IDS.includes(saved.tank as TankId) || saved.tank === 'random' ? saved.tank : 'tiger') as TankChoice,
  oppTank: 'random' as TankId | 'random',
  opponent: (['easy', 'normal', 'hard', 'local'].includes(saved.opponent ?? '') ? saved.opponent : firstVisit ? 'easy' : 'normal') as Opponent,
  map: (saved.map && saved.map !== 'target' ? saved.map : 'valley') as MapId | 'random',
  /** 플레이어별 산 아이템 (매 판 초기화) */
  shop: [[], []] as ItemId[][],
  shopFor: 0,
  name2: '2P',
  /** 내 ID의 포인트 (온라인에서 이기면 +100, 지면 -100, 최저 1000) */
  points: 1000,
  /** 게임 속도·바람 빠르기 (AI 1:1) */
  speed: 1.5,
  wind: 'slow' as 'slow' | 'normal' | 'fast',
  /** 게임 모드 (초보: 내 탄이 적 쪽으로 휜다) */
  mode: (saved.mode === 'easy' || (saved.mode === undefined && firstVisit) ? 'easy' : 'normal') as 'easy' | 'normal',
  /** 서든데스 (30턴 뒤 물이 차오른다). AI 1:1 설정에서 끌 수 있다 */
  sudden: saved.sudden !== false,
};
// 처음 온 기기의 기본값 (쉬움 · 초보) 을 한 번 저장해 둔다 — 탱크만 골라 save({tank}) 가 기록되면
// 다음 방문엔 firstVisit 이 거짓이라 보통 · 일반으로 돌아가던 것을 막는다
if (firstVisit) save({ opponent: 'easy', mode: 'easy' });

/** 화면 이동 (모듈끼리 서로 import하지 않도록 여기에 등록) */
export const nav = {
  entry: () => {},
  setup: () => {},
  lobby: () => {},
};

let cleanupScreen: (() => void) | null = null;

// 메뉴 화면용 ⚙️ 소리 설정 버튼 (게임 중에는 HUD의 버튼을 쓴다): 배경음·효과음을 따로 켜고 끈다
const soundBtn = document.createElement('button');
soundBtn.className = 'sound-fab';
soundBtn.textContent = '⚙️';
soundBtn.title = '소리 설정';
soundBtn.setAttribute('aria-label', '소리 설정');
soundBtn.onclick = () => sfx.openSettings();
document.body.append(soundBtn);

export function screen(html: string, cls: string, cleanup?: () => void) {
  dropOver(); // 다시 보기 중에 다른 화면이 열리면 다시 보기부터 닫는다
  document.body.classList.remove('in-game');
  music.menu();
  cleanupScreen?.();
  cleanupScreen = cleanup ?? null;
  app.innerHTML = `<div class="screen ${cls}">${html}</div>`;
  app.classList.remove('hidden');
  return app.firstElementChild as HTMLElement;
}

export function setScreenCleanup(fn: (() => void) | null) {
  cleanupScreen = fn;
}

export function toast(msg: string) {
  const t = document.createElement('div');
  t.className = 'page-toast';
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

export const $ = <T extends HTMLElement = HTMLElement>(root: ParentNode, s: string) => root.querySelector<T>(s)!;

type PhaserGame = import('phaser').Game;
let game: PhaserGame | null = null;
/** 게임 엔진(Phaser)은 처음 화면에 필요 없으므로 따로 불러온다 */
let engine: Promise<Engine> | null = null;
let launchToken = 0;

export function loadEngine() {
  engine ??= Promise.all([import('phaser'), import('../scenes/GameScene')]);
  engine.catch(() => (engine = null));
  return engine;
}

/** 첫 화면이 뜬 뒤 쉬는 시간에 미리 받아 둔다 */
export function prefetchEngine() {
  const go = () => void loadEngine().catch(() => undefined);
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 2500 });
  else setTimeout(go, 1200);
}

type Engine = [typeof import('phaser'), typeof import('../scenes/GameScene')];

/** 판 화면(Phaser + GameScene)을 올린다. 메뉴 화면(#app)은 숨기기만 한다 — 비울지는 부른 쪽이 정한다 */
function bootGame([PhaserMod, { GameScene }]: Engine, cfg: Omit<GameConfig, 'touch' | 'hudParent'>) {
  const Phaser = ((PhaserMod as unknown as { default?: typeof PhaserMod }).default ?? PhaserMod) as typeof PhaserMod;
  app.classList.add('hidden');
  document.body.classList.add('in-game');
  music.play('main');
  gameEl.classList.remove('hidden');
  hudEl.classList.remove('hidden');
  if (game) destroyGame(game);
  const g = new Phaser.Game({
    type: Phaser.AUTO,
    parent: gameEl,
    transparent: true,
    scale: { mode: Phaser.Scale.NONE, width: window.innerWidth * DPR, height: window.innerHeight * DPR, zoom: 1 / DPR },
    render: { antialias: true, roundPixels: false },
    input: { keyboard: false },
    banner: false,
  });
  fixStaleTouches(g); // 아이폰: 놓친 손가락이 눌린 채 남아 화면이 안 눌리던 것 (shared/phaser-touch.js)
  // 휴대폰이 백그라운드에서 지운 그림(땅 · 캔버스 텍스처)을 돌아올 때 되살린다 (shared/gl-guard.js)
  guardGl(g, { onRestored: () => (g.scene.getScene('game') as unknown as { redrawAfterGl?: () => void } | null)?.redrawAfterGl?.() });
  g.scene.add('game', GameScene, true, { ...cfg, touch, hudParent: hudEl });
  game = g;
  // 창 크기가 바뀌면 캔버스도 (기기 픽셀 기준으로) 맞춘다
  onResize = () => {
    g.scale.resize(window.innerWidth * DPR, window.innerHeight * DPR);
    g.scale.setZoom(1 / DPR);
  };
  window.addEventListener('resize', onResize);
}

export function launchGame(cfg: Omit<GameConfig, 'touch' | 'hudParent'>) {
  dropOver(); // 다시 보기 중에 새 판이 열리면 다시 보기부터 닫는다
  closeWorldProfile(); // 게임방에서 남의 프로필을 보는 사이 판이 시작되면, 창이 판을 가리지 않게 닫는다
  cleanupScreen?.();
  cleanupScreen = null;
  const token = ++launchToken;
  app.innerHTML = '<div class="screen center"><div class="connecting"><div class="spinner"></div>게임을 불러오는 중…</div></div>';
  app.classList.remove('hidden');
  loadEngine().then(
    (engine) => {
      if (token !== launchToken) return;
      app.innerHTML = '';
      bootGame(engine, cfg);
    },
    () => {
      if (token !== launchToken) return;
      app.innerHTML = '<div class="screen center"><div class="connecting">게임을 불러오지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/><button class="btn primary" id="reload">새로고침</button></div></div>';
      app.querySelector('#reload')?.addEventListener('click', () => location.reload());
    },
  );
}

// ---------- 결과 화면 위에 여는 판 화면 (방금 판 다시 보기) ----------
// 결과 화면(#app 안의 글 · 버튼 · 그 화면의 정리 함수)은 지우지 않고 숨겨만 두었다가, 닫으면 그대로 다시 보인다.
// 다른 화면(screen)이나 새 판(launchGame)이 열리면 먼저 닫히고, 그때 연 쪽에 알린다 (gone).

/** 지금 결과 화면 위에 열려 있는 판 화면이 '남이 닫았다'를 알릴 곳 (없으면 null) */
let over: (() => void) | null = null;

/** 열려 있으면 닫는다 (결과 화면은 다시 보이지 않는다 — 곧 다른 화면이 온다) */
function dropOver() {
  if (!over) return;
  const gone = over;
  over = null;
  closeGame();
  gone();
}

/**
 * 지금 화면(결과 화면)을 그대로 둔 채 그 위에 판 화면을 연다. 이미 열려 있으면 그것을 닫고 새로 연다 (한 번 더).
 * gone: 이 판 화면이 스스로(closeOver) 닫히지 않고 치워졌을 때 — 다른 화면 · 새 판이 열렸다 · 판 화면을 불러오지 못했다
 */
export function launchOver(cfg: Omit<GameConfig, 'touch' | 'hudParent'>, gone: () => void) {
  dropOver();
  const token = ++launchToken;
  over = gone;
  loadEngine().then(
    (engine) => {
      if (token !== launchToken) return;
      bootGame(engine, cfg);
    },
    () => {
      if (token !== launchToken) return;
      dropOver();
    },
  );
}

/** 결과 화면 위에 연 판 화면을 닫고 그 결과 화면으로 돌아간다 (결과 음악은 다시 틀지 않는다 — 기본 곡) */
export function closeOver() {
  if (!over) return;
  over = null;
  closeGame();
  document.body.classList.remove('in-game');
  music.play('main');
  app.classList.remove('hidden');
}

/** Phaser 게임을 치우면서 WebGL 컨텍스트도 놓는다 (Phaser destroy 는 loseContext 를 부르지 않는다 — 아이폰은 컨텍스트 수 · GPU 메모리가 빠듯하다) */
function destroyGame(g: { renderer: unknown; events: { once(ev: string, fn: () => void): unknown }; destroy(removeCanvas: boolean): void }) {
  const gl = (g.renderer as { gl?: WebGLRenderingContext } | null)?.gl;
  if (gl) g.events.once('destroy', () => setTimeout(() => { try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* 이미 잃음 */ } }, 0));
  g.destroy(true);
}

export function closeGame() {
  launchToken++;
  if (onResize) window.removeEventListener('resize', onResize);
  onResize = null;
  if (game) destroyGame(game);
  game = null;
  hudEl.innerHTML = '';
  gameEl.classList.add('hidden');
  hudEl.classList.add('hidden');
}
