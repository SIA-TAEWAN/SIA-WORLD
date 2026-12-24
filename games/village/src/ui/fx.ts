/**
 * 화면 효과만 (규칙 · 저장과 무관): 자원 줄로 날아가는 아이콘 · 색종이.
 * #stage 안의 .fx-layer 에 잠깐 붙였다가 지운다. 움직임 줄이기 설정이면 하지 않는다.
 */
import { stage } from './app';

export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function layer(): HTMLElement {
  let l = stage.querySelector<HTMLElement>('.fx-layer');
  if (!l) {
    l = document.createElement('div');
    l.className = 'fx-layer';
    stage.append(l);
  }
  return l;
}
function spawn(cls: string, html: string, x: number, y: number, ms: number): HTMLElement {
  const r = stage.getBoundingClientRect();
  const e = document.createElement('i');
  e.className = cls;
  e.innerHTML = html;
  e.style.left = `${x - r.left}px`;
  e.style.top = `${y - r.top}px`;
  layer().append(e);
  setTimeout(() => e.remove(), ms);
  return e;
}

/** 다시 시작하는 짧은 움직임 (class 를 뗐다 붙인다) */
export function bump(el: Element | null, cls = 'fx-bump') {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 600);
}

/**
 * 아이콘 n개가 화면 (x, y)에서 목표로 날아간다. 목표는 닿을 때 다시 찾는다 (자원 줄은 그사이 다시 그려진다).
 * html: 아이콘 (icons.ts 의 icon())
 */
export function flyTo(x: number, y: number, target: () => Element | null, html: string, n = 3, delay = 0) {
  const to0 = target();
  if (!to0 || calm()) return;
  const r = to0.getBoundingClientRect();
  const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
  for (let i = 0; i < n; i++) {
    const e = spawn('fx-fly', html, x, y, 1000 + delay + i * 70);
    const sx = (Math.random() - 0.5) * 50, sy = -16 - Math.random() * 28;
    e.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0 },
        { transform: `translate(calc(-50% + ${sx}px), calc(-50% + ${sy}px)) scale(1.2)`, opacity: 1, offset: 0.28 },
        { transform: `translate(calc(-50% + ${tx - x}px), calc(-50% + ${ty - y}px)) scale(0.6)`, opacity: 0.9 },
      ],
      { duration: 640, delay: delay + i * 70, easing: 'cubic-bezier(0.5, 0, 0.6, 1)', fill: 'both' },
    ).onfinish = () => {
      e.remove();
      bump(target());
    };
  }
}

const COLORS = ['#ffd54f', '#ff8a65', '#4fc3f7', '#aed581', '#f48fb1', '#fff'];
/** 색종이: 화면 위에서 쏟아진다 (큰 보상) */
export function confetti(n = 46) {
  if (calm()) return;
  const box = stage.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const e = spawn('fx-conf', '', box.left + Math.random() * box.width, box.top - 10, 2600);
    e.style.background = COLORS[i % COLORS.length];
    if (i % 3 === 0) e.style.borderRadius = '50%';
    const dx = (Math.random() - 0.5) * 90, dy = box.height * (0.5 + Math.random() * 0.45), rot = (Math.random() - 0.5) * 900;
    e.animate(
      [{ transform: 'translate(0, 0) rotate(0)', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`, opacity: 1, offset: 0.8 }, { transform: `translate(${dx * 1.1}px, ${dy * 1.1}px) rotate(${rot * 1.2}deg)`, opacity: 0 }],
      { duration: 1500 + Math.random() * 700, delay: Math.random() * 400, easing: 'cubic-bezier(0.3, 0.4, 0.6, 1)', fill: 'both' },
    ).onfinish = () => e.remove();
  }
}
