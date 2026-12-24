/** 작은 DOM 도우미: 요소 찾기 · 알림 · 확인 창 · 정보 창 */

export const $ = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} 없음`);
  return el;
};

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let toastT = 0;
/** nobrand: 다른 사람 닉네임이 든 글 — shared/brand.js 가 '시아'를 내 닉네임으로 바꾸지 않게 */
export function toast(text: string, ms = 1800, nobrand = false) {
  if (!text) return;
  const el = $('toast');
  el.toggleAttribute('data-nobrand', nobrand);
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = window.setTimeout(() => el.classList.remove('on'), ms);
}

let popClose: (() => void) | null = null;

/** 가운데 창. html 을 넣고 닫는 함수를 돌려준다 (바깥을 누르거나 [data-close] 를 누르면 닫힘) */
export function openPop(html: string, opts: { onClose?: () => void; wide?: boolean; lock?: boolean } = {}): { el: HTMLElement; close: () => void } {
  popClose?.();
  const ov = $('overlay');
  const pop = $('pop');
  pop.innerHTML = html;
  pop.classList.toggle('wide', !!opts.wide);
  ov.classList.remove('hidden');
  // 튀어나오는 등장 연출을 창이 바뀔 때마다 다시 (style.css popIn — 한 번만 돈다)
  pop.classList.remove('in');
  void pop.offsetWidth;
  pop.classList.add('in');
  const close = () => {
    if (popClose !== close) return;
    popClose = null;
    ov.classList.add('hidden');
    ov.onclick = null;
    pop.innerHTML = '';
    opts.onClose?.();
  };
  popClose = close;
  ov.onclick = (e) => {
    if (e.target === ov && !opts.lock) close();
    else if ((e.target as Element).closest('[data-close]')) close();
  };
  return { el: pop, close };
}

export const closePop = () => popClose?.();

/** 확인 창 → true = 첫 버튼 (ok), false = 둘째 버튼 · 바깥. extra = ⚙️ 소리 같은 덧 버튼, lock = 바깥을 눌러도 닫히지 않는다 */
export function confirmPop(title: string, body: string, ok: string, cancel: string, extra?: () => void, lock = false): Promise<boolean> {
  return new Promise((res) => {
    let done = false;
    const { el, close } = openPop(
      `<h2>${esc(title)}</h2><p class="body">${esc(body)}</p>
       <div class="row2"><button class="btn" type="button" id="cfNo">${esc(cancel)}</button><button class="btn primary" type="button" id="cfOk">${esc(ok)}</button></div>
       ${extra ? '<button class="iconbtn small cfx" type="button" id="cfX" aria-label="소리 설정">⚙️</button>' : ''}`,
      { onClose: () => !done && res(false), lock },
    );
    el.querySelector('#cfOk')!.addEventListener('click', () => {
      done = true;
      close();
      res(true);
    });
    el.querySelector('#cfNo')!.addEventListener('click', () => {
      done = true;
      close();
      res(false);
    });
    el.querySelector('#cfX')?.addEventListener('click', () => extra?.());
  });
}

/** 화면 바꾸기: .screen 중 id 하나만 보이게 */
export function showScreen(id: string) {
  for (const s of document.querySelectorAll<HTMLElement>('.screen')) s.classList.toggle('hidden', s.id !== id);
}

/** 움직임 줄이기 설정 (연출을 뺀다) */
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** el 안의 숫자(data-n)를 0에서 그 값까지 올린다. 앞에 붙일 글자는 data-pre */
export function countUp(el: HTMLElement | null, ms = 700) {
  if (!el) return;
  const end = Number(el.dataset.n);
  if (!Number.isFinite(end) || !end || calm()) return;
  const pre = el.dataset.pre ?? '';
  const t0 = performance.now();
  const step = (t: number) => {
    if (!el.isConnected) return;
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = pre + Math.round(end * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(step);
  };
  el.textContent = `${pre}0`;
  requestAnimationFrame(step);
}

/** 색종이: host 위에 n 장이 떨어지고 스스로 사라진다 */
export function confetti(host: HTMLElement, n = 40) {
  if (calm()) return;
  host.querySelector('.cheer')?.remove();
  const box = document.createElement('div');
  box.className = 'cheer';
  const cols = ['var(--primary)', 'var(--pink)', 'var(--team-a)', 'var(--win)', 'var(--white)'];
  for (let i = 0; i < n; i++) {
    const el = document.createElement('i');
    el.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;background:${cols[i % cols.length]};animation-delay:${(0.15 + Math.random() * 0.9).toFixed(2)}s;animation-duration:${(1.6 + Math.random() * 1.2).toFixed(2)}s`;
    box.append(el);
  }
  host.append(box);
  window.setTimeout(() => box.remove(), 4200);
}

/** 강화한 줄이 번쩍 + 작은 글자가 떠오른다 (예: '+1') */
export function rowBurst(row: Element | null, text: string) {
  if (!row || calm()) return;
  row.classList.add('upflash');
  const p = document.createElement('i');
  p.className = 'uppop';
  p.textContent = text;
  row.append(p);
  window.setTimeout(() => {
    row.classList.remove('upflash');
    p.remove();
  }, 900);
}
