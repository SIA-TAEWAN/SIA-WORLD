// 그림 정령에 씌우는 산타 모자 (크리스마스 테마 판 · 12월 정령 마당). 블록 · 스와이프 · 상자도 scene.js 를 통해 쓴다.
const PI2 = Math.PI * 2;
/** 모자를 씌울 자리 (정령 그림 좌표, 위가 −): [x, y, 기울기] = 모자 테 아래쪽 가운데. 그림 정령의 머리 꼭대기에 맞춘 값 */
const HAT_AT = { fire: [5, -12, 0.3], water: [4, -15, 0.3], wind: [6, -14, 0.3], bolt: [2, -15, 0.2], leaf: [7, -9, 0.4], earth: [5, -15, 0.25], light: [1, -13, 0.15], dark: [3, -11, 0.25], heart: [9, -14, 0.4] };
function band(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }
/** 산타 모자: 머리 꼭대기에 작게 얹는다 — 이마 · 눈과 위 칸 정령을 가리지 않게 (k = 정령 종류, 모르면 가운데 위) */
export function santaHat(x, k) {
  const [ax, ay, rot] = HAT_AT[k] || [3, -13, 0.25];
  x.save();
  x.translate(ax, ay); x.rotate(rot); x.scale(0.5, 0.5); x.translate(1, 11.5);
  x.fillStyle = '#e0303a'; x.strokeStyle = '#7a1010'; x.lineWidth = 2;
  x.beginPath(); x.moveTo(-13, -15); x.quadraticCurveTo(-4, -36, 14, -34); x.quadraticCurveTo(6, -27, 11, -15); x.closePath(); x.fill(); x.stroke();
  x.fillStyle = '#ffffff';
  band(x, -15, -18, 28, 6.5, 3.2); x.fill(); x.stroke();
  x.beginPath(); x.arc(14.5, -34, 4.5, 0, PI2); x.fill(); x.stroke();
  x.restore();
}
