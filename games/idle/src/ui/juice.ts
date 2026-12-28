/**
 * 손맛 · 연출 (DOM). 규칙과는 상관없는 꾸밈뿐이다: 누른 자리의 반짝임, 날아가는 동전, 굴러 올라가는 숫자, 축하 빛줄기.
 * 모두 화면 맨 위의 한 겹(#juice)에 그리고, 끝나면 스스로 지운다. '움직임 줄이기' 를 켠 기기에서는 숫자만 바로 바꾼다.
 */
const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const MAX = 90;
let layer: HTMLElement | null = null;
const tap = { x: innerWidth / 2, y: innerHeight / 2 };

function L(): HTMLElement {
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'juice';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
  }
  return layer;
}
function piece(cls: string, x: number, y: number): HTMLElement | null {
  const l = L();
  if (calm || l.childElementCount > MAX) return null;
  const el = document.createElement('i');
  el.className = cls;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  l.appendChild(el);
  return el;
}
const gone = (el: HTMLElement, a: Animation) => { a.onfinish = () => el.remove(); a.oncancel = () => el.remove(); };

/** 마지막으로 누른 자리 */
export const lastTap = () => tap;

/** 반짝임: 고리 하나와 사방으로 튀는 별가루 */
export function sparkle(x: number, y: number, big = false, color = '#ffe27a'): void {
  const ring = piece('jz-ring', x, y);
  if (ring) {
    ring.style.borderColor = color;
    gone(ring, ring.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0.9 }, { transform: `translate(-50%,-50%) scale(${big ? 2.6 : 1.3})`, opacity: 0 }], { duration: big ? 520 : 320, easing: 'cubic-bezier(.2,.8,.3,1)' }));
  }
  const n = big ? 14 : 6;
  for (let i = 0; i < n; i++) {
    const p = piece('jz-dot', x, y);
    if (!p) break;
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
    const r = (big ? 70 : 34) * (0.6 + Math.random() * 0.7);
    p.style.background = i % 3 === 0 ? '#fff' : color;
    gone(p, p.animate([
      { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * r}px), calc(-50% + ${Math.sin(a) * r + (big ? 26 : 10)}px)) scale(.2)`, opacity: 0 },
    ], { duration: (big ? 620 : 380) + Math.random() * 160, easing: 'cubic-bezier(.15,.7,.3,1)' }));
  }
}

/** 그림(동전 따위) n 개가 (x, y) 에서 튀어나와 to 로 날아간다. 닿으면 to 가 통 튄다 */
export function flyTo(src: string, x: number, y: number, to: HTMLElement | null, n: number): void {
  if (!to) return;
  const r = to.getBoundingClientRect();
  const tx = r.left + Math.min(16, r.width / 2);
  const ty = r.top + r.height / 2;
  for (let i = 0; i < n; i++) {
    const c = piece('jz-coin', x, y);
    if (!c) break;
    c.style.backgroundImage = `url('${src}')`;
    const ox = (Math.random() - 0.5) * 70;
    const oy = -18 - Math.random() * 46;
    const a = c.animate([
      { transform: 'translate(-50%,-50%) scale(.4)', opacity: 0, offset: 0 },
      { transform: `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px)) scale(1.15)`, opacity: 1, offset: 0.28, easing: 'cubic-bezier(.5,0,.9,.5)' },
      { transform: `translate(calc(-50% + ${tx - x}px), calc(-50% + ${ty - y}px)) scale(.6)`, opacity: 1, offset: 1 },
    ], { duration: 620 + Math.random() * 180, delay: i * 45, fill: 'backwards' });
    a.onfinish = () => { c.remove(); bump(to); };
    a.oncancel = () => c.remove();
  }
}

/** 통 튀기 (같은 것이 이어서 와도 다시 튄다) */
export function bump(el: HTMLElement, cls = 'jz-bump'): void {
  if (calm) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** 굴러 올라가는 숫자: 부를 때마다 목표만 바꾸고, 보이는 값은 부드럽게 따라간다 */
export function roller(el: HTMLElement, show: (n: number) => string): (target: number) => void {
  let cur = NaN;
  let goal = 0;
  let raf = 0;
  const put = (v: string) => { if (el.textContent !== v) el.textContent = v; };
  const step = () => {
    raf = 0;
    const d = goal - cur;
    if (Math.abs(d) <= Math.max(1, Math.abs(goal) * 0.002)) { cur = goal; put(show(goal)); return; }
    cur += d * 0.22;
    put(show(Math.round(cur)));
    raf = requestAnimationFrame(step);
  };
  return (target) => {
    if (Number.isNaN(cur) || calm) { cur = goal = target; put(show(target)); return; }
    if (target === goal) return;
    goal = target;
    if (!raf) raf = requestAnimationFrame(step);
  };
}

/** 축하: 빛줄기 + 큰 글자 + 꽃가루 (전투 화면 위에 잠깐, 누르는 것을 막지 않는다). pic = 뒤에 세울 그림 (환생의 빛기둥): 못 받으면 그림만 빠진다 */
export function celebrate(text: string, sub = '', color = '#ffe27a', over: HTMLElement | null = null, pic = ''): void {
  if (calm) return;
  const l = L();
  const r = (over ?? document.body).getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const box = document.createElement('div');
  // 작은 화면 (320×568 의 전투 칸은 250px): 글자를 줄인다
  box.className = r.height < 300 || r.width < 350 ? 'jz-cheer sm' : 'jz-cheer';
  box.style.left = `${cx}px`;
  box.style.setProperty('--c', color);
  box.innerHTML = `<i class="rays"></i>${pic ? `<img class="pic" alt="" src="${pic}" />` : ''}${text ? `<b>${text}</b>` : ''}${sub ? `<span>${sub}</span>` : ''}`;
  const im = box.querySelector<HTMLImageElement>('img.pic');
  if (im) {
    // 그림이 있으면 조금 더 오래 보여 준다. 글자는 그림 아래쪽에 (정령석을 가리지 않게)
    box.classList.add('haspic');
    im.style.height = `${Math.round(Math.min(300, r.height * 0.8))}px`;
    im.addEventListener('error', () => { im.remove(); box.classList.remove('haspic'); }, { once: true });
  }
  l.appendChild(box);
  // 한가운데. 다만 큰 글자가 위쪽 스테이지 이름 띠를 덮지 않게, 글자의 윗변(가장 커지는 1.18배 때)이 띠 아래에 오도록 내린다
  const h = box.offsetHeight;
  const plate = over ? document.querySelector<HTMLElement>('.stageplate')?.getBoundingClientRect() : null;
  let cy = r.top + r.height * 0.5;
  if (plate && plate.height > 0 && plate.bottom > r.top && plate.bottom < r.bottom) cy = Math.max(cy, Math.min(plate.bottom + 10 + h * 0.59, r.bottom - h * 0.59 - 4));
  box.style.top = `${cy}px`;
  window.setTimeout(() => box.remove(), im ? 2300 : 1500);
  const hues = [color, '#fff', '#7de0ff', '#ff8ac0', '#9cf27a'];
  for (let i = 0; i < 26; i++) {
    const p = piece('jz-conf', cx, cy);
    if (!p) break;
    p.style.background = hues[i % hues.length];
    const a = Math.random() * Math.PI * 2;
    const d = 60 + Math.random() * Math.min(190, r.width * 0.5);
    gone(p, p.animate([
      { transform: 'translate(-50%,-50%) rotate(0)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d * 0.7 - 30}px)) rotate(${200 + Math.random() * 300}deg)`, opacity: 1, offset: 0.55, easing: 'ease-out' },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d * 1.1}px), calc(-50% + ${Math.sin(a) * d * 0.7 + 90}px)) rotate(${500 + Math.random() * 300}deg)`, opacity: 0 },
    ], { duration: 1000 + Math.random() * 400, easing: 'ease-in' }));
  }
}

/** 화면 어디든 단추를 누르면 그 자리에 작은 반짝임 */
export function startTaps(): void {
  document.addEventListener('pointerdown', (e) => {
    tap.x = e.clientX;
    tap.y = e.clientY;
    const b = (e.target as HTMLElement | null)?.closest?.('button, .tab, a.hwback') as HTMLButtonElement | null;
    if (b && !b.disabled) sparkle(e.clientX, e.clientY, false, '#fff3c0');
  }, { passive: true });
}
