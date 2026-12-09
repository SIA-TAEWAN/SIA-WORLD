/**
 * 선명하게: 캔버스를 화면에 실제로 보이는 기기 픽셀 수에 맞춰 크게 만들고(RES 배, 960×540 × RES),
 * 장면마다 카메라를 RES 배 확대해 게임 좌표(960×540)는 그대로 쓴다 (시아탱크 ui/dpr.ts 와 같은 생각).
 * 글자는 RES 배 해상도로, 판 바탕(drawBoard)도 RES 배 캔버스로 그린다. 코드로 그린 작은 그림(거품 등)은 그대로 확대된다.
 * 큰 화면 · 느린 기기 부담을 생각해 2배까지.
 */
import type Phaser from 'phaser';

export const GAME_W = 960, GAME_H = 540;

export const RES = (() => {
  if (typeof window === 'undefined') return 1;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const fit = Math.min(window.innerWidth / GAME_W, window.innerHeight / GAME_H);
  const k = Math.round(fit * dpr * 4) / 4;
  return Math.min(2, Math.max(1, k));
})();

/** 장면 create() 맨 앞에서: 카메라 확대 + 글자 해상도 */
export function hiDpi(scene: Phaser.Scene) {
  if (RES === 1) return;
  scene.cameras.main.setZoom(RES).centerOn(GAME_W / 2, GAME_H / 2);
  const fac = scene.add as Phaser.GameObjects.GameObjectFactory & { __hiDpi?: boolean };
  if (fac.__hiDpi) return;
  fac.__hiDpi = true;
  const make = fac.text.bind(fac);
  fac.text = ((x: number, y: number, t: string | string[], st?: Phaser.Types.GameObjects.Text.TextStyle) => make(x, y, t, st).setResolution(RES)) as typeof fac.text;
}

/**
 * 캔버스를 화면에 계속 맞춘다. 휴대폰을 돌리거나 전체 화면으로 바뀐 뒤 캔버스가 세로 때 크기(가로 화면 가운데 작은 판)로
 * 남는 일이 있었다 (주인 휴대폰 2026-12-09). Phaser 의 refresh() 는 부모 크기를 다시 재지 않으므로 getParentBounds() 를 먼저 부르고,
 * 돌리기 · 전체 화면 · 다시 보이기 · 부모 크기 변화 때와, 혹시 놓친 경우를 위해 1초마다 실제 캔버스 크기를 비교해 다시 맞춘다.
 */
export function keepFit(game: Phaser.Game) {
  const refit = () => {
    try { game.scale.getParentBounds(); game.scale.refresh(); } catch { /* 아직 없음 */ }
  };
  const soon = () => { refit(); for (const ms of [150, 600, 1500]) setTimeout(refit, ms); };
  window.addEventListener('resize', soon);
  window.addEventListener('orientationchange', soon);
  window.visualViewport?.addEventListener('resize', soon);
  screen.orientation?.addEventListener?.('change', soon);
  document.addEventListener('fullscreenchange', soon);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); });
  window.addEventListener('pageshow', soon);
  const parent = game.scale.parent as HTMLElement | null;
  if (parent && typeof ResizeObserver !== 'undefined') new ResizeObserver(soon).observe(parent);
  setInterval(() => {
    const cv = game.canvas;
    if (!cv || !parent || document.hidden) return;
    const p = parent.getBoundingClientRect(), c = cv.getBoundingClientRect();
    if (p.width < 2 || p.height < 2) return;
    const want = Math.min(p.width, (p.height * GAME_W) / GAME_H);
    if (Math.abs(c.width - want) > 2) refit();
  }, 1000);
}
