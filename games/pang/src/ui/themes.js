// 시아팡팡 테마: 판 · 칸 · 화면 바탕만 바꾼다 (점수 · 규칙과 상관없음). 정령 9종의 색 · 얼굴은 모든 테마에서 그대로.
// 기본 'basic' 은 무료, 나머지는 해피코인 THEME_PRICE 개 (목록 · 값은 theme-data.js, 서버는 130_pang_themes.sql)
// 정령은 'lighter' 로 빛나므로 판 바닥은 모든 테마에서 어두운 색이어야 한다.
import { PANG, css } from '../theme.js';
import { cellSprite, themeCellSprite } from './blocks.js';
export { THEME_IDS, THEME_PRICE } from './theme-data.js';

const PI2 = Math.PI * 2;
export function rr(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }

// ---------- 칸 그림: (x, 칸 왼쪽 위 X·Y, 칸 크기 S, 바둑판 두 색 중 alt, 시간 T, 줄 r · 칸 c) ----------
function basicCell(th) {
  // 그림(game/art/cells.webp)이 있으면 그림, 없으면 색 칸
  return (x, X, Y, S, alt) => { if (cellSprite(x, X, Y, S, alt)) return; x.fillStyle = alt ? th.cell : th.cellAlt; rr(x, X + 1.5, Y + 1.5, S - 3, S - 3, S * 0.18); x.fill(); };
}
/** 파는 테마 칸: 그림(game/art/theme-cells.webp)이 있으면 그림 (+ after = 그림 위에 얹는 코드 그림), 없으면 예전 코드 칸 */
function artCell(id, code, after) {
  return (x, X, Y, S, alt, T, r, c) => { if (!themeCellSprite(x, id, X, Y, S, alt)) { code(x, X, Y, S, alt, T, r, c); return; } after?.(x, X, Y, S, alt, T, r, c); };
}
function jellyCell(x, X, Y, S, alt) {
  rr(x, X + 2, Y + 2, S - 4, S - 4, S * 0.32);
  const g = x.createLinearGradient(0, Y, 0, Y + S); g.addColorStop(0, alt ? '#8a5aa8' : '#7c4f9c'); g.addColorStop(1, alt ? '#653f84' : '#5a3878');
  x.fillStyle = g; x.fill();
  x.fillStyle = 'rgba(255,255,255,0.16)'; x.beginPath(); x.ellipse(X + S * 0.36, Y + S * 0.22, S * 0.24, S * 0.09, -0.3, 0, PI2); x.fill();
}
function gemCell(x, X, Y, S, alt) {
  const p = 1.5, w = S - 3, c = S * 0.2;
  x.beginPath();
  [[X + p + c, Y + p], [X + p + w - c, Y + p], [X + p + w, Y + p + c], [X + p + w, Y + p + w - c], [X + p + w - c, Y + p + w], [X + p + c, Y + p + w], [X + p, Y + p + w - c], [X + p, Y + p + c]]
    .forEach(([a, b], n) => (n ? x.lineTo(a, b) : x.moveTo(a, b)));
  x.closePath();
  x.fillStyle = alt ? '#20234e' : '#1a1c42'; x.fill();
  x.strokeStyle = 'rgba(217,180,90,0.35)'; x.lineWidth = 1; x.stroke();
  // 위쪽 깎은 면
  x.fillStyle = 'rgba(160,170,255,0.08)';
  x.beginPath(); x.moveTo(X + p + c, Y + p); x.lineTo(X + p + w - c, Y + p); x.lineTo(X + S * 0.7, Y + S * 0.3); x.lineTo(X + S * 0.3, Y + S * 0.3); x.closePath(); x.fill();
}
function woodCell(x, X, Y, S, alt, _T, r, c) {
  rr(x, X + 1.5, Y + 1.5, S - 3, S - 3, S * 0.1);
  x.fillStyle = alt ? '#6e4527' : '#623c21'; x.fill();
  x.save(); x.clip();
  // 나뭇결 (칸마다 조금씩 다르게)
  x.strokeStyle = 'rgba(30,14,4,0.28)'; x.lineWidth = Math.max(1, S * 0.025);
  const off = ((r * 7 + c * 13) % 5) / 5;
  for (let j = 0; j < 4; j++) { const y = Y + S * (0.14 + j * 0.24 + off * 0.08); x.beginPath(); x.moveTo(X, y); x.bezierCurveTo(X + S * 0.35, y - S * 0.06, X + S * 0.65, y + S * 0.06, X + S, y); x.stroke(); }
  x.fillStyle = 'rgba(255,220,170,0.1)'; x.fillRect(X + 1.5, Y + 1.5, S - 3, S * 0.08);
  x.restore();
}
const NEON = ['255,80,200', '80,220,255', '170,110,255', '120,255,170'];
function neonCell(x, X, Y, S, alt, T, r, c) {
  rr(x, X + 2.5, Y + 2.5, S - 5, S - 5, S * 0.18);
  x.fillStyle = alt ? '#0f0f2c' : '#0b0b22'; x.fill();
  neonLine(x, X, Y, S, alt, T, r, c, true);
}
/** 네온 줄: 칸마다 색이 다르고 천천히 밝아졌다 어두워진다 (그림 칸 위에도 얹는다) */
function neonLine(x, X, Y, S, _alt, T, r, c, keep) {
  if (!keep) rr(x, X + 3.5, Y + 3.5, S - 7, S - 7, S * 0.16);
  const col = NEON[(r + c) % NEON.length], a = 0.35 + 0.15 * Math.sin(T * 2 + (r + c) * 0.6);
  x.strokeStyle = 'rgba(' + col + ',' + a.toFixed(3) + ')'; x.lineWidth = 1.5; x.stroke();
}
function xmasCell(x, X, Y, S, alt) {
  rr(x, X + 1.5, Y + 1.5, S - 3, S - 3, S * 0.18);
  x.fillStyle = alt ? '#1c5039' : '#164530'; x.fill();
  // 칸 위에 소복이 쌓인 눈
  x.save(); x.clip();
  x.fillStyle = 'rgba(255,255,255,0.85)';
  x.beginPath(); x.moveTo(X, Y); x.lineTo(X + S, Y); x.lineTo(X + S, Y + S * 0.13);
  for (const [a, b] of [[0.82, 0.1], [0.68, 0.17], [0.52, 0.11], [0.36, 0.18], [0.2, 0.1]]) x.lineTo(X + S * a, Y + S * b);
  x.lineTo(X, Y + S * 0.15); x.closePath(); x.fill();
  x.restore();
}

// ---------- 판 위 장식 (정령 위에, 효과 아래) ----------
function snow(x, W, H, T, n) {
  x.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < n; i++) {
    const sx = (((i * 73.1) % W) + Math.sin(T * 0.8 + i) * 6 + W) % W, sy = (i * 41.7 + T * 16 * (0.6 + (i % 5) * 0.15)) % H;
    x.beginPath(); x.arc(sx, sy, 1 + (i % 3) * 0.7, 0, PI2); x.fill();
  }
}
function candyBorder(x, W, H, T) {
  x.save(); x.lineWidth = 5; x.strokeStyle = '#ffffff'; rr(x, 2.5, 2.5, W - 5, H - 5, 12); x.stroke();
  x.setLineDash([9, 9]); x.lineDashOffset = -T * 6; x.strokeStyle = '#e0303a'; x.stroke(); x.restore();
}
function goldFrame(x, W, H) { x.lineWidth = 3; x.strokeStyle = '#d9b45a'; rr(x, 1.5, 1.5, W - 3, H - 3, 12); x.stroke(); }
function twinkle(x, W, H, T) {
  for (let i = 0; i < 7; i++) {
    const a = Math.max(0, Math.sin(T * 1.3 + i * 2.1)); if (a < 0.05) continue;
    const sx = (i * 97.3) % W, sy = (i * 61.9 + 23) % H, z = 3 + a * 4;
    x.fillStyle = 'rgba(255,240,200,' + (a * 0.85).toFixed(3) + ')';
    x.beginPath(); x.moveTo(sx, sy - z); x.lineTo(sx + z * 0.25, sy - z * 0.25); x.lineTo(sx + z, sy); x.lineTo(sx + z * 0.25, sy + z * 0.25); x.lineTo(sx, sy + z); x.lineTo(sx - z * 0.25, sy + z * 0.25); x.lineTo(sx - z, sy); x.lineTo(sx - z * 0.25, sy - z * 0.25); x.closePath(); x.fill();
  }
}
function neonFrame(x, W, H, T) {
  x.save(); x.lineWidth = 2.5; x.shadowBlur = 10;
  const col = NEON[Math.floor(T * 0.5) % NEON.length];
  x.shadowColor = 'rgb(' + col + ')'; x.strokeStyle = 'rgba(' + col + ',0.9)'; rr(x, 1.5, 1.5, W - 3, H - 3, 12); x.stroke(); x.restore();
}

/** 산타 모자 (정령 그림 좌표: 몸 반지름 약 22, 위가 −) */
function santaHat(x) {
  x.save();
  x.rotate(0.22); x.translate(1, 2); x.scale(0.85, 0.85);
  x.fillStyle = '#e0303a'; x.strokeStyle = '#7a1010'; x.lineWidth = 1.4;
  x.beginPath(); x.moveTo(-13, -15); x.quadraticCurveTo(-4, -36, 14, -34); x.quadraticCurveTo(6, -27, 11, -15); x.closePath(); x.fill(); x.stroke();
  x.fillStyle = '#ffffff';
  rr(x, -15, -18, 28, 6.5, 3.2); x.fill();
  x.beginPath(); x.arc(14.5, -34, 4, 0, PI2); x.fill();
  x.restore();
}

const BASE = { board: css(PANG.board), cell: css(PANG.cell), cellAlt: css(PANG.cellAlt) };
export const THEMES = [
  { id: 'basic', name: '기본', icon: '✨', desc: '밤하늘 판에서 빛나는 정령들', board: BASE.board, cell: basicCell(BASE) },
  { id: 'jelly', name: '젤리 사탕', icon: '🍬', desc: '말랑말랑 젤리 칸과 분홍 하늘', board: '#4a2c66', cell: artCell('jelly', jellyCell), page: 'linear-gradient(180deg,#ffb8d9 0,#e7c8ff 300px,#ffe6f2 100%)' },
  { id: 'gem', name: '보석함', icon: '💎', desc: '깎은 보석 칸과 반짝이는 금테', board: '#121430', cell: artCell('gem', gemCell), over: (x, W, H, T) => { twinkle(x, W, H, T); goldFrame(x, W, H); }, page: 'linear-gradient(180deg,#2c2f6e 0,#5a3f8c 300px,#8a6bb0 100%)' },
  { id: 'wood', name: '원목 장난감', icon: '🪵', desc: '나뭇결이 살아 있는 원목 판', board: '#3e2614', cell: artCell('wood', woodCell), page: 'linear-gradient(180deg,#8fcf8a 0,#cfe8c2 300px,#f3e2bf 100%)' },
  { id: 'neon', name: '네온 오락실', icon: '🌃', desc: '깜깜한 판에 빛나는 네온 칸', board: '#05051a', cell: artCell('neon', neonCell, neonLine), over: (x, W, H, T) => neonFrame(x, W, H, T), page: 'linear-gradient(180deg,#0b0b1e 0,#22123c 300px,#3a1450 100%)' },
  { id: 'xmas', name: '크리스마스', icon: '🎄', desc: '눈 내리는 전나무 판 · 산타 모자 정령', board: '#0f3324', cell: artCell('xmas', xmasCell), hat: santaHat, over: (x, W, H, T) => { snow(x, W, H, T, Math.round(W * H / 6000)); candyBorder(x, W, H, T); }, page: 'linear-gradient(180deg,#1b2a5c 0,#3a2a60 300px,#7a1f2e 100%)' },
];
export const themeOf = id => THEMES.find(t => t.id === id) ?? THEMES[0];

/** 지금 쓰는 테마 (판 · 칸 · 화면 바탕이 따른다) */
let current = THEMES[0];
export const theme = () => current;
export function useTheme(id) {
  current = themeOf(id);
  document.body.style.background = current.page ? current.page + ' fixed' : '';
  document.body.dataset.theme = current.id;
  document.documentElement.style.setProperty('--board', current.board);
}
