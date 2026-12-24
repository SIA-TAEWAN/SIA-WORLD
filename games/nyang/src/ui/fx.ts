/**
 * 화면 효과만 (규칙 · 저장과 무관): 숫자 세기 · 엽전 날아가기 · 친밀도 단계 축하.
 * 움직임 줄이기 설정이면 날아가는 것 · 퍼지는 것은 뺀다.
 */
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 다시 시작하는 짧은 움직임 (class 를 뗐다 붙인다) */
export function bump(el: Element | null, cls = 'fx-bump') {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 600);
}

const nums = new WeakMap<HTMLElement, { to: number; raf: number }>();
const text = (n: number) => Math.round(n).toLocaleString('ko-KR');
/** 숫자 칸: 늘면 세어 올리고 알약이 통통, 줄거나 처음이면 바로. 같은 값으로 다시 불러도 세던 것은 이어진다 */
export function setNum(el: HTMLElement, to: number) {
  const cur = nums.get(el);
  if (cur?.to === to) return;
  if (cur) cancelAnimationFrame(cur.raf);
  const from = cur?.to;
  const st = { to, raf: 0 };
  nums.set(el, st);
  if (from === undefined || to < from || calm()) return void (el.textContent = text(to));
  bump(el.parentElement);
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / 600);
    el.textContent = text(from + (to - from) * (1 - (1 - k) ** 3));
    if (k < 1) st.raf = requestAnimationFrame(step);
  };
  st.raf = requestAnimationFrame(step);
}

/** 엽전 n개가 화면 (x, y)에서 목표(엽전 알약)로 날아간다 */
export function flyCoins(x: number, y: number, target: Element | null, n = 5) {
  if (!target || calm()) return;
  const r = target.getBoundingClientRect();
  const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
  for (let i = 0; i < n; i++) {
    const e = document.createElement('i');
    e.className = 'coin-ico fx-coin';
    e.style.left = `${x}px`;
    e.style.top = `${y}px`;
    document.body.append(e);
    const sx = (Math.random() - 0.5) * 60, sy = -20 - Math.random() * 30;
    const done = () => e.remove();
    setTimeout(done, 1400 + i * 70);
    e.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0 },
        { transform: `translate(calc(-50% + ${sx}px), calc(-50% + ${sy}px)) scale(1.2)`, opacity: 1, offset: 0.3 },
        { transform: `translate(calc(-50% + ${tx - x}px), calc(-50% + ${ty - y}px)) scale(0.7)`, opacity: 0.9 },
      ],
      { duration: 680, delay: i * 70, easing: 'cubic-bezier(0.5, 0, 0.6, 1)', fill: 'both' },
    ).onfinish = () => {
      done();
      bump(target);
    };
  }
}

/** 친밀도 단계가 올랐다: 빛살 + 큰 하트 + 퍼지는 작은 하트 (누를 수 없고 2.4초 뒤 사라진다) */
export function loveBurst(lv: number) {
  document.querySelector('.lvup')?.remove();
  const el = document.createElement('div');
  el.className = `lvup${calm() ? ' still' : ''}`;
  const hearts = calm()
    ? ''
    : Array.from({ length: 12 }, (_, i) => `<i class="lv-h" style="--a:${i * 30 + (i % 2) * 12}deg;--d:${110 + (i % 3) * 34}px;--t:${i * 25}ms">♥</i>`).join('');
  el.innerHTML = `<i class="lv-rays"></i>${hearts}<div class="lv-core"><b>♥</b><span>Lv${lv}</span></div>`;
  document.body.append(el);
  setTimeout(() => el.remove(), 2400);
}
