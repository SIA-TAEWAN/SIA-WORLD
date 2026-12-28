/**
 * 알림 띠(#toast)는 하나뿐이다. 알림이 겹쳐 오면 (장비 드롭 · 가방 넘침 · 합성 · 해피코인) 뒤의 것이 앞의 것을 바로 덮지 않고 차례로 보인다.
 * 뒤에 기다리는 것이 있으면 앞의 것은 짧게(SHORT_MS), 마지막 것은 길게(LAST_MS) 보인다. 지금 보이는 것 · 기다리는 것과 같은 알림은 또 세우지 않는다
 * (꾹 누르는 동안 '골드가 모자라요' 가 쌓이지 않게). 너무 밀리면 오래 기다린 것부터 버린다.
 */
export const SHORT_MS = 1300;
export const LAST_MS = 2100;
const MAX_WAIT = 4;

export interface ToastView {
  show(html: string): void;
  hide(): void;
}
export interface ToastQueue {
  push(html: string): void;
  /** 기다리는 알림 수 (지금 보이는 것은 빼고) */
  size(): number;
}

export function makeToasts(view: ToastView, later: (fn: () => void, ms: number) => unknown = (fn, ms) => setTimeout(fn, ms), cancel: (id: unknown) => void = (id) => clearTimeout(id as number)): ToastQueue {
  const wait: string[] = [];
  let cur: string | null = null;
  let timer: unknown = null;
  /** 지금 것을 짧게만 보이고 넘겨도 되는 시각이 지났는가 */
  let shortDone = false;

  const next = (): void => {
    cancel(timer);
    const html = wait.shift();
    if (html === undefined) { cur = null; view.hide(); return; }
    cur = html;
    shortDone = false;
    view.show(html);
    // 짧은 시간이 지나면: 기다리는 것이 있으면 넘기고, 없으면 마지막 것답게 조금 더 둔다
    timer = later(() => {
      shortDone = true;
      if (wait.length) next();
      else timer = later(next, LAST_MS - SHORT_MS);
    }, SHORT_MS);
  };
  return {
    push(html) {
      if (html === cur || wait.includes(html)) return;
      wait.push(html);
      if (wait.length > MAX_WAIT) wait.shift();
      if (cur === null || shortDone) next();
    },
    size: () => wait.length,
  };
}

let dom: ToastQueue | null = null;
/** 화면의 알림 띠에 세운다 (app.ts 의 toast · 해피코인 · 거절 알림이 모두 이 한 줄을 쓴다) */
export function pushToast(html: string): void {
  if (!dom) {
    const el = document.querySelector<HTMLElement>('#toast');
    if (!el) return;
    // 이어서 바뀔 때는 번쩍여서 새 알림인 줄 알게 한다
    dom = makeToasts({
      show: (h) => { const again = el.classList.contains('show'); el.innerHTML = h; el.classList.remove('next'); if (again) { void el.offsetWidth; el.classList.add('next'); } el.classList.add('show'); },
      hide: () => el.classList.remove('show', 'next'),
    });
  }
  dom.push(html);
}
