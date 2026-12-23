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
