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
