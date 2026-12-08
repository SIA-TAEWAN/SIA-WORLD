/**
 * 전투 화면 크기 · 픽셀 배율. 메뉴(ui/app.ts)도 쓰는 값이라 Phaser 를 import 하지 않는 이 작은 모듈에 둔다
 * (Phaser 는 전투를 열 때 scenes/engine.ts 로 따로 받는다).
 */
export const W = 430;
export const H = 860;

/**
 * 기기 픽셀 배율. 전투 캔버스는 W×H 의 RES 배 픽셀로 만들고 카메라를 RES 배 확대해서,
 * 게임 코드는 그대로 430×860 좌표로 그리면서 휴대폰(DPR 2~3)에서도 선명하게 보이게 한다.
 * 글자는 style.resolution 에 같은 값을 준다 (아니면 1배로 만든 글자를 늘려서 흐림).
 */
export const RES = Math.min(3, Math.max(1, Math.round(((typeof window !== 'undefined' && window.devicePixelRatio) || 1) * 2) / 2));
