// 메인 화면 그림: 막힌 바위 옆을 지나 호랑이 줄이 오른쪽으로 걸어 나가는 모습 (열두길 대원 시트, 테마의 길 · 바위)
import { drawFriend } from './art.ts';
import { rr, theme } from './themes.ts';

export function drawLogo(cv: HTMLCanvasElement, T = 0.6, lead = 'tiger') {
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth || 260, H = cv.clientHeight || 118;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const x = cv.getContext('2d')!;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, W, H);
  const S = Math.min(W / 5.2, H * 0.62);
  const th = theme();
  // 길 띠
  x.save();
  rr(x, 4, H - S * 0.95, W - 8, S * 0.8, S * 0.3); x.clip();
  th.road(x, W, H, S * 0.8, S);
  x.restore();
  rr(x, 4, H - S * 0.95, W - 8, S * 0.8, S * 0.3); x.lineWidth = 3; x.strokeStyle = '#2A1A10'; x.stroke();
  const fy = H - S * 0.3;
  th.rock(x, W - S * 0.75, fy - S * 0.36, S * 0.9, 0);
  // 걸어가는 줄 (대장이 앞 = 오른쪽)
  const walk = (i: number) => (Math.floor(T * 7 + i * 0.5) % 2 ? 'walkB' : 'walkA') as 'walkA' | 'walkB';
  const base = W * 0.18 + ((T * S * 0.35) % (S * 0.3));
  drawFriend(x, lead, base, fy, S * 1.0, { face: 'r', frame: walk(2) }, 0.25);
  drawFriend(x, lead, base + S * 0.75, fy, S * 1.0, { face: 'r', frame: walk(1) }, 0.25);
  drawFriend(x, lead, base + S * 1.65, fy, S * 1.25, { face: 'r', frame: walk(0) }, 0.25);
}
