/**
 * 화면 효과만 (규칙 · 저장과 무관): 떠오르는 숫자 · HUD 로 날아가는 아이콘 · 숫자 세기 · 색종이.
 * 모두 #stage 안의 .fx-layer 에 잠깐 붙였다가 지운다. 움직임 줄이기 설정이면 날아가는 것 · 색종이는 뺀다.
 */
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const stage = () => document.querySelector<HTMLElement>('#stage') ?? document.body;
function layer(): HTMLElement {
  let l = document.querySelector<HTMLElement>('.fx-layer');
  if (!l) {
    l = document.createElement('div');
    l.className = 'fx-layer';
    stage().appendChild(l);
  }
  return l;
}
/** 화면(client) 좌표 → #stage 안 좌표 */
const inStage = (x: number, y: number) => {
  const r = stage().getBoundingClientRect();
  return { x: x - r.left, y: y - r.top };
};
const centerOf = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
function spawn(cls: string, text: string, x: number, y: number, ms: number): HTMLElement {
  const e = document.createElement('i');
  e.className = cls;
  e.textContent = text;
  const p = inStage(x, y);
  e.style.left = `${p.x}px`;
  e.style.top = `${p.y}px`;
  layer().appendChild(e);
  setTimeout(() => e.remove(), ms);
  return e;
}

/** 그 자리에서 떠오르는 짧은 글 ('+12') */
export function pop(x: number, y: number, text: string, delay = 0) {
  const e = spawn('fx-pop', text, x, y, 1100 + delay);
  if (delay) e.style.animationDelay = `${delay}ms`;
}

/** 다시 시작하는 짧은 움직임 (class 를 뗐다 붙인다) */
export function bump(el: Element | null, cls = 'fx-bump') {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 600);
}

/** 아이콘 n개가 (x, y)에서 목표 요소로 날아간다. 닿을 때 목표가 통통 */
export function flyTo(x: number, y: number, target: Element | null, icon: string, n = 3, delay = 0) {
  if (!target) return;
  if (calm()) return void setTimeout(() => bump(target), delay);
  const to = centerOf(target);
  for (let i = 0; i < n; i++) {
    const e = spawn('fx-fly', icon, x, y, 900 + delay + i * 70);
    const sx = (Math.random() - 0.5) * 46, sy = -14 - Math.random() * 26;
    e.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0 },
        { transform: `translate(calc(-50% + ${sx}px), calc(-50% + ${sy}px)) scale(1.15)`, opacity: 1, offset: 0.28 },
        { transform: `translate(calc(-50% + ${to.x - x}px), calc(-50% + ${to.y - y}px)) scale(0.55)`, opacity: 0.9 },
      ],
      { duration: 620, delay: delay + i * 70, easing: 'cubic-bezier(0.5, 0, 0.6, 1)', fill: 'both' },
    ).onfinish = () => {
      e.remove();
      bump(target);
    };
  }
}

const tweens = new WeakMap<HTMLElement, number>();
/** 숫자를 from → to 로 세어 올린다 (줄어들 때 · 움직임 줄이기면 바로) */
export function countTo(el: HTMLElement, from: number, to: number, text: (n: number) => string, ms = 600) {
  cancelAnimationFrame(tweens.get(el) ?? 0);
  if (to <= from || calm()) return void (el.textContent = text(to));
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = text(from + (to - from) * (1 - (1 - k) ** 3));
    if (k < 1) tweens.set(el, requestAnimationFrame(step));
  };
  tweens.set(el, requestAnimationFrame(step));
}

const COLORS = ['#ffd54f', '#ff8a65', '#4fc3f7', '#aed581', '#f48fb1', '#fff'];
/** 색종이: (x, y)에서 터진다. big = 화면 위에서 쏟아지는 큰 축하 */
export function confetti(x: number, y: number, big = false) {
  if (calm()) return;
  const n = big ? 44 : 14;
  const box = stage().getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const sx = big ? box.left + Math.random() * box.width : x;
    const sy = big ? box.top - 10 : y;
    const e = spawn('fx-conf', '', sx, sy, 2200);
    e.style.background = COLORS[i % COLORS.length];
    if (i % 3 === 0) e.style.borderRadius = '50%';
    const a = Math.random() * Math.PI * 2, d = big ? 0 : 40 + Math.random() * 60;
    const dx = big ? (Math.random() - 0.5) * 80 : Math.cos(a) * d;
    const dy = big ? box.height * (0.55 + Math.random() * 0.4) : Math.sin(a) * d - 30;
    const rot = (Math.random() - 0.5) * 900;
    e.animate(
      big
        ? [{ transform: 'translate(0, 0) rotate(0)', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`, opacity: 1, offset: 0.8 }, { transform: `translate(${dx * 1.1}px, ${dy * 1.1}px) rotate(${rot * 1.2}deg)`, opacity: 0 }]
        : [{ transform: 'translate(0, 0) rotate(0) scale(0.6)', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(1)`, opacity: 1, offset: 0.6 }, { transform: `translate(${dx}px, ${dy + 50}px) rotate(${rot * 1.3}deg) scale(0.9)`, opacity: 0 }],
      { duration: big ? 1500 + Math.random() * 600 : 800 + Math.random() * 300, delay: big ? Math.random() * 350 : 0, easing: big ? 'cubic-bezier(0.3, 0.4, 0.6, 1)' : 'cubic-bezier(0.1, 0.7, 0.4, 1)', fill: 'both' },
    ).onfinish = () => e.remove();
  }
}
