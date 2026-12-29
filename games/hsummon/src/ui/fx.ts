/**
 * 화면 꾸밈 (PRD '손맛과 연출'): 색종이 · 고리 · 흔들림 · 숫자 굴림은 해피월드 공용 모듈 games/lib/fx.ts 의 것을 쓴다.
 * 모두 그리기만 한다 — 규칙과 기록에는 닿지 않는다. 움직임 줄이기(calm)면 아무것도 하지 않거나 숫자만 바로 바꾼다.
 */
import { burst, centerOf, countTo, ring, shake, type FxLevel } from '../../../lib/fx';
import { calm } from '../settings';

export { centerOf };
const mid = (): { x: number; y: number } => ({ x: innerWidth / 2, y: innerHeight * 0.38 });

/** 색종이: win 12 · big 20 · jackpot 28 조각 (공용 모듈의 상한을 따른다) */
export function confetti(level: FxLevel = 'win', at: { x: number; y: number } = mid()): void {
  if (calm()) return;
  burst(at.x, at.y, level);
  ring(at.x, at.y, level === 'jackpot' ? 240 : level === 'big' ? 180 : 120);
}
export function ringAt(el: Element | null, size = 140): void {
  if (calm() || !el) return;
  const c = centerOf(el);
  ring(c.x, c.y, size);
}
export function shakeApp(px = 4): void {
  if (!calm()) shake(document.querySelector<HTMLElement>('#app'), px);
}
/** 숫자가 굴러 올라가거나 내려간다 (calm 이면 바로) */
export function roll(el: HTMLElement, from: number, to: number, render: (n: number) => string): void {
  if (calm() || from === to) { el.textContent = render(to); return; }
  countTo(el, from, to, render, 600);
}

/** 화면 가운데 큰 글자 한 번 ('LEVEL UP!' · 지역 이름 · 최고 층) */
export function bigText(text: string, cls = '', sub = '', art = '', wide = false): void {
  const el = document.createElement('div');
  el.className = 'bigfx ' + cls + (wide ? ' wide' : '');
  el.setAttribute('aria-hidden', 'true');
  // 문양 그림 (레벨 업 — public/art/ui/em_*.webp) · 가로로 긴 풍경 (wide: 새 지역 — map_*.webp): 주소가 있을 때만, 못 받으면 글자만 남는다
  if (art) { const im = document.createElement('img'); im.alt = ''; im.onerror = () => im.remove(); im.src = art; el.append(im); }
  const b = document.createElement('b');
  b.textContent = text;
  el.append(b);
  if (sub) { const s = document.createElement('small'); s.textContent = sub; el.append(s); }
  document.body.append(el);
  el.addEventListener('animationend', () => el.remove(), { once: true });
  window.setTimeout(() => el.remove(), 2600);
}

/** 보상이 위쪽 재화 줄로 날아간다 (조각 수 상한 6) */
export function flyTo(target: Element | null, img: string, n = 5, from: { x: number; y: number } = { x: innerWidth / 2, y: innerHeight * 0.55 }): void {
  if (calm() || !target || !img) return;
  const to = centerOf(target);
  for (let i = 0; i < Math.min(6, n); i++) {
    const el = document.createElement('img');
    el.className = 'flyfx';
    el.alt = '';
    el.src = img;
    document.body.append(el);
    const sx = from.x + (Math.random() - 0.5) * 90, sy = from.y + (Math.random() - 0.5) * 50;
    const a = el.animate(
      [
        { transform: `translate(${sx}px, ${sy}px) scale(.3)`, opacity: 0 },
        { transform: `translate(${sx}px, ${sy - 26}px) scale(1.1)`, opacity: 1, offset: 0.25 },
        { transform: `translate(${to.x}px, ${to.y}px) scale(.55)`, opacity: 0.9 },
      ],
      { duration: 620, delay: i * 55, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' },
    );
    a.onfinish = a.oncancel = () => el.remove();
  }
  window.setTimeout(() => target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 260 }), 620);
}

/** 전투 배경에 떠다니는 입자: 지역마다 다른 것 (초원 꽃잎 · 설산 눈 · 화산 불티 …). 한 화면 14개까지 */
const AMBIENT: Record<number, string> = { 0: 'sand', 1: 'petal', 2: 'leaf', 3: 'drip', 4: 'sand', 5: 'snow', 6: 'ember', 7: 'star', 8: 'bubble', 9: 'petal', 10: 'shard' };
export function ambient(host: HTMLElement, region: number): void {
  host.querySelector('.amb')?.remove();
  const kind = AMBIENT[region];
  if (calm() || !kind) return;
  const box = document.createElement('div');
  box.className = 'amb ' + kind;
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 14; i++) {
    const p = document.createElement('i');
    p.style.left = ((i * 37 + 11) % 100) + '%';
    p.style.animationDelay = -((i * 0.83) % 7).toFixed(2) + 's';
    p.style.animationDuration = (6 + ((i * 1.7) % 5)).toFixed(1) + 's';
    box.append(p);
  }
  host.append(box);
}

/** 단추를 누른 자리에 반짝임 (단추 자체는 움직이지 않는다 — E2E 가 누를 수 있게) */
export function bindTapSpark(): void {
  document.addEventListener('pointerdown', (e) => {
    if (calm()) return;
    const b = (e.target as HTMLElement | null)?.closest?.('.btn, .tab, .chip, .stage, .cc');
    if (!b || (b as HTMLButtonElement).disabled) return;
    const s = document.createElement('i');
    s.className = 'tapfx';
    s.style.left = e.clientX + 'px';
    s.style.top = e.clientY + 'px';
    document.body.append(s);
    s.addEventListener('animationend', () => s.remove(), { once: true });
    window.setTimeout(() => s.remove(), 700);
  }, { passive: true });
}
