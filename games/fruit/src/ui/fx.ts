// 판 위 연출: 과즙 파티클 · 반짝이 · 떠오르는 글자 (시아블록 fx.ts 와 같은 수치)
import { COLOR, css, FONT } from '../../../../shared/theme.js';

const PI2 = Math.PI * 2;
const INK = css(COLOR.outline);
const WHITE = css(COLOR.white);

interface Part { x: number; y: number; vx: number; vy: number; g: number; l: number; d: number; z: number; c: string; kind: 'dot' | 'star' }
interface Text { s: string; x: number; y: number; size: number; col: string; l: number; tag?: string; speed: number }

export function createFx() {
  let parts: Part[] = [];
  let texts: Text[] = [];

  /** 과즙: 색 c('r,g,b') 방울 n 개가 반지름 r 인 과일에서 튄다 */
  function juice(c: string, X: number, Y: number, n: number, r: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * PI2, sp = (1 + Math.random() * 2.6) * (0.6 + r / 60);
      parts.push({ x: X + Math.cos(a) * r * 0.5, y: Y + Math.sin(a) * r * 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.2, g: 0.16, l: 1, d: 0.028 + Math.random() * 0.02, z: 2 + Math.random() * 3 + r * 0.04, c, kind: 'dot' });
    }
  }
  /** 반짝이 (수박 · 최고 기록) */
  function sparkle(X: number, Y: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * PI2, sp = 1 + Math.random() * 4;
      parts.push({ x: X, y: Y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.03, l: 1, d: 0.012 + Math.random() * 0.01, z: 3 + Math.random() * 4, c: ['255,245,200', '255,211,77', '255,179,200'][i % 3], kind: 'star' });
    }
  }
  function text(s: string, X: number, Y: number, size: number, col = WHITE, tag?: string, speed = 1) {
    if (tag) texts = texts.filter(t => t.tag !== tag);
    texts.push({ s, x: X, y: Y, size, col, l: 1, tag, speed });
  }

  function draw(x: CanvasRenderingContext2D, k: number) {
    parts = parts.filter(p => p.l > 0);
    if (parts.length > 600) parts.splice(0, parts.length - 600);
    for (const p of parts) {
      p.vy += p.g * k; p.x += p.vx * k; p.y += p.vy * k; p.vx *= Math.pow(0.97, k); p.l -= p.d * k;
      const a = Math.max(0, Math.min(1, p.l * 1.4));
      if (p.kind === 'star') {
        x.globalCompositeOperation = 'lighter';
        x.fillStyle = 'rgba(' + p.c + ',' + a * 0.85 + ')';
        const z = p.z * Math.sin(Math.max(0, p.l) * Math.PI);
        x.beginPath(); x.moveTo(p.x, p.y - z); x.lineTo(p.x + z * 0.25, p.y - z * 0.25); x.lineTo(p.x + z, p.y); x.lineTo(p.x + z * 0.25, p.y + z * 0.25); x.lineTo(p.x, p.y + z); x.lineTo(p.x - z * 0.25, p.y + z * 0.25); x.lineTo(p.x - z, p.y); x.lineTo(p.x - z * 0.25, p.y - z * 0.25); x.closePath(); x.fill();
        x.globalCompositeOperation = 'source-over';
      } else {
        x.fillStyle = 'rgba(' + p.c + ',' + a * 0.9 + ')';
        x.beginPath(); x.arc(p.x, p.y, Math.max(0.5, p.z * (0.4 + p.l * 0.6)), 0, PI2); x.fill();
        x.fillStyle = 'rgba(255,255,255,' + a * 0.5 + ')';
        x.beginPath(); x.arc(p.x - p.z * 0.25, p.y - p.z * 0.25, Math.max(0.3, p.z * 0.25), 0, PI2); x.fill();
      }
    }
    x.globalAlpha = 1;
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
  const busy = () => parts.length > 0 || texts.length > 0;
  function clear() { parts = []; texts = []; }
  return { juice, sparkle, text, draw, busy, clear, get texts() { return texts; } };
}
