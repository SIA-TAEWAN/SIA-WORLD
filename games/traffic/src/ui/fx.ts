// 판 위 연출: 파티클(점 · 별 · 먼지 · 하트 조각) · 떠오르는 글자. 시아상자 fx.ts 와 같은 수치 (정령 대신 친구 색)
import { COLOR, css, FONT } from '../../../../shared/theme.js';
import { heartPath } from './art.ts';

const PI2 = Math.PI * 2;
const INK = css(COLOR.outline);
const WHITE = css(COLOR.white);

interface Part { x: number; y: number; vx: number; vy: number; g: number; l: number; d: number; z: number; c: string; kind: 'dot' | 'star' | 'dust' | 'heart'; rot: number; vr: number }
interface Text { s: string; x: number; y: number; size: number; col: string; l: number; tag?: string; speed: number }

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',');

export function createFx() {
  let parts: Part[] = [];
  let texts: Text[] = [];
  let rings: { x: number; y: number; r: number; l: number }[] = [];

  /** 색 col(#rrggbb) 의 점 파티클 n 개 (S = 칸 크기) */
  function burst(col: string, X: number, Y: number, n: number, S: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * PI2, sp = (0.6 + Math.random() * 2.4) * S / 50;
      parts.push({ x: X, y: Y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.04, l: 1, d: 0.025 + Math.random() * 0.02, z: (2 + Math.random() * 3.5) * S / 50, c: rgb(col), kind: 'dot', rot: 0, vr: 0 });
    }
  }
  /** 반짝이 (판 깨기 · 장 시작) */
  function sparkle(X: number, Y: number, n: number, S: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * PI2, sp = (1 + Math.random() * 4) * S / 50;
      parts.push({ x: X, y: Y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.03, l: 1, d: 0.012 + Math.random() * 0.01, z: (3 + Math.random() * 4) * S / 50, c: ['255,245,200', '255,211,77', '255,179,200'][i % 3], kind: 'star', rot: 0, vr: 0 });
    }
  }
  /** 먼지 💨 (걸어 나가는 줄 뒤) — 방향 (vx, vy) 쪽으로 퍼진다 */
  function dust(X: number, Y: number, vx: number, vy: number, S: number, n = 2) {
    for (let i = 0; i < n; i++) {
      parts.push({ x: X + (Math.random() - 0.5) * S * 0.3, y: Y + (Math.random() - 0.5) * S * 0.15, vx: vx * (0.3 + Math.random() * 0.5) * S / 50 + (Math.random() - 0.5) * 0.4, vy: vy * (0.3 + Math.random() * 0.5) * S / 50 - Math.random() * 0.3, g: -0.005, l: 1, d: 0.035 + Math.random() * 0.02, z: (5 + Math.random() * 5) * S / 50, c: '236,226,206', kind: 'dust', rot: 0, vr: 0 });
    }
  }
  /** 깨진 하트 조각 (하트를 잃을 때) */
  function heartBreak(X: number, Y: number, S: number) {
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, sp = (1.5 + Math.random() * 2.5) * S / 50;
      parts.push({ x: X, y: Y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.16, l: 1, d: 0.02 + Math.random() * 0.01, z: (3 + Math.random() * 3) * S / 50, c: '232,60,90', kind: 'heart', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3 });
    }
  }
  /** 퍼지는 고리 (판을 벗어나는 순간) — r = 끝 반지름 */
  function ring(X: number, Y: number, r: number) {
    if (rings.length < 12) rings.push({ x: X, y: Y, r, l: 1 });
  }
  function text(s: string, X: number, Y: number, size: number, col = WHITE, tag?: string, speed = 1) {
    if (tag) texts = texts.filter(t => t.tag !== tag);
    texts.push({ s, x: X, y: Y, size, col, l: 1, tag, speed });
  }

  function draw(x: CanvasRenderingContext2D, k: number) {
    parts = parts.filter(p => p.l > 0);
    if (parts.length > 900) parts.splice(0, parts.length - 900);
    for (const p of parts) {
      p.vy += p.g * k; p.x += p.vx * k; p.y += p.vy * k; p.vx *= Math.pow(0.97, k); p.l -= p.d * k; if (p.vr) p.rot += p.vr * k;
      const a = Math.max(0, Math.min(1, p.l * 1.4));
      if (p.kind === 'dot' || p.kind === 'star') {
        x.globalCompositeOperation = 'lighter';
        x.fillStyle = 'rgba(' + p.c + ',' + a * 0.85 + ')';
        if (p.kind === 'star') { const z = p.z * Math.sin(Math.max(0, p.l) * Math.PI); x.beginPath(); x.moveTo(p.x, p.y - z); x.lineTo(p.x + z * 0.25, p.y - z * 0.25); x.lineTo(p.x + z, p.y); x.lineTo(p.x + z * 0.25, p.y + z * 0.25); x.lineTo(p.x, p.y + z); x.lineTo(p.x - z * 0.25, p.y + z * 0.25); x.lineTo(p.x - z, p.y); x.lineTo(p.x - z * 0.25, p.y - z * 0.25); x.closePath(); x.fill(); }
        else { x.beginPath(); x.arc(p.x, p.y, Math.max(0.5, p.z * p.l), 0, PI2); x.fill(); }
        x.globalCompositeOperation = 'source-over';
      } else if (p.kind === 'dust') {
        x.fillStyle = 'rgba(' + p.c + ',' + a * 0.7 + ')';
        x.beginPath(); x.arc(p.x, p.y, Math.max(0.5, p.z * (1.4 - p.l * 0.6)), 0, PI2); x.fill();
      } else {
        x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.globalAlpha = a;
        x.fillStyle = 'rgb(' + p.c + ')'; heartPath(x, 0, 0, p.z); x.fill();
        x.restore();
      }
    }
    x.globalAlpha = 1;
    rings = rings.filter(q => q.l > 0);
    for (const q of rings) {
      q.l -= 0.055 * k;
      const u = 1 - Math.max(0, q.l);
      x.strokeStyle = 'rgba(255,245,200,' + Math.max(0, q.l) * 0.9 + ')'; x.lineWidth = Math.max(1, q.r * 0.14 * (1 - u));
      x.beginPath(); x.arc(q.x, q.y, q.r * (0.25 + u * 0.75), 0, PI2); x.stroke();
    }
    texts = texts.filter(t => t.l > 0);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    for (const t of texts) {
      t.l -= 0.016 * k * t.speed; t.y -= 0.5 * k;
      const a = Math.min(1, t.l * 2.5), pop = t.l > 0.9 ? 1 + (t.l - 0.9) * 3 : 1;
      x.globalAlpha = a;
      x.font = Math.round(t.size * pop) + 'px ' + FONT;
      x.strokeStyle = INK; x.lineWidth = Math.max(3, t.size * 0.18); x.strokeText(t.s, t.x, t.y);
      x.fillStyle = t.col; x.fillText(t.s, t.x, t.y);
    }
    x.globalAlpha = 1;
  }
  const busy = () => parts.length > 0 || texts.length > 0 || rings.length > 0;
  function clear() { parts = []; texts = []; rings = []; }
  return { burst, sparkle, dust, ring, heartBreak, text, draw, busy, clear };
}
