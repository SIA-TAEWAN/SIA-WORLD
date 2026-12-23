// 화면 띠 · 결과 창의 손맛: 숫자 굴림 · 톡 튀기 · 색종이. 화면에만 쓴다 (규칙 · 점수와 무관)
export const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 글자가 바뀔 때 한 번 톡 튄다 (style.css .bump — 끝나면 스스로 멈춘다) */
export function bump(el: HTMLElement | null, cls = 'bump') {
  if (!el || reduced()) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

const rolling = new WeakMap<HTMLElement, number>();
/** 숫자가 from → to 로 굴러 올라간다. 요소가 화면에서 빠지면 그만둔다 */
export function countUp(el: HTMLElement | null, from: number, to: number, fmt: (n: number) => string, ms = 600) {
  if (!el) return;
  cancelAnimationFrame(rolling.get(el) ?? 0);
  if (reduced() || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (now: number) => {
    if (!el.isConnected) return;
    const p = Math.max(0, Math.min(1, (now - t0) / ms)), e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(Math.round(from + (to - from) * e));
    if (p < 1) rolling.set(el, requestAnimationFrame(step));
  };
  rolling.set(el, requestAnimationFrame(step));
}

const COLORS = ['#FFD34D', '#FFB3C8', '#7FD8FF', '#8BE28B', '#FFFFFF', '#FF9F5A'];
/** 색종이: host(화면을 덮는 층) 위쪽 가운데에서 터져 떨어진다. 끝나면 조각을 지운다 */
export function confetti(host: HTMLElement | null, n = 36) {
  if (!host || reduced() || typeof host.animate !== 'function') return;
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  const W = host.clientWidth || innerWidth, H = host.clientHeight || innerHeight;
  let left = n;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.background = COLORS[i % COLORS.length];
    if (i % 3 === 0) p.style.borderRadius = '50%';
    box.append(p);
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, d = W * (0.18 + Math.random() * 0.34);
    const x0 = W / 2, y0 = H * 0.32, x1 = x0 + Math.cos(a) * d, y1 = y0 + Math.sin(a) * d * 0.8;
    const rot = (Math.random() - 0.5) * 900, s = 0.7 + Math.random() * 0.8;
    const anim = p.animate([
      { transform: `translate(${x0}px,${y0}px) scale(.2) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${x1}px,${y1}px) scale(${s}) rotate(${rot * 0.5}deg)`, opacity: 1, offset: 0.3, easing: 'ease-in' },
      { transform: `translate(${x1 + (Math.random() - 0.5) * 60}px,${H * 0.95}px) scale(${s}) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 1500 + Math.random() * 700, delay: Math.random() * 120, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'both' });
    anim.onfinish = anim.oncancel = () => { p.remove(); if (--left <= 0) box.remove(); };
  }
  host.append(box);
  // 안전망: 창이 숨겨져 애니메이션이 끝나지 않아도 남지 않게
  setTimeout(() => box.remove(), 3200);
}
