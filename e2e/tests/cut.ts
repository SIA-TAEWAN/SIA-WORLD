import type { Page } from '@playwright/test';

/**
 * 테스트 모드(?local=1)의 두 탭 대전에서 연결이 끊긴 기기 · 가린 화면을 흉내 낸다.
 * 테스트 모드의 방은 BroadcastChannel 이라 저절로는 끊기지 않고, 헤드리스 브라우저의 탭은 늘 보이는 것으로 되어 있다.
 */

/** 끊을 수 있게 해 둔다 (그 탭을 열기 전에 부른다) */
export const cuttable = (p: Page) => p.addInitScript(() => {
  const w = window as unknown as { __cut?: string | null };
  const proto = BroadcastChannel.prototype;
  const on = Object.getOwnPropertyDescriptor(proto, 'onmessage')!;
  Object.defineProperty(proto, 'onmessage', {
    ...on,
    set(f: ((e: MessageEvent) => unknown) | null) {
      on.set!.call(this, f && ((e: MessageEvent) => { if (!w.__cut) f.call(this, e); }));
    },
  });
  const post = proto.postMessage;
  proto.postMessage = function (m: unknown) { if (w.__cut !== 'both') post.call(this, m); };
  // 화면은 이것으로 끊긴 것을 안다 (테스트 모드의 채널은 언제나 이어져 있다고 말한다)
  Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => !w.__cut });
});

/** 'in' = 받지 못한다 (보낸 것은 닿는다 — 끊기는 순간 마지막으로 보낸 것) · 'both' = 받지도 보내지도 못한다 · null = 다시 이어진다 */
export const cut = (p: Page, how: 'in' | 'both' | null) => p.evaluate((v) => { (window as unknown as { __cut?: string | null }).__cut = v; }, how);

/**
 * 이 글이 화면에 뜨는 바로 그때 통신을 통째로 끊는다: 방 채널('both')과, 테스트 모드의 서버인 IndexedDB 까지 (cut(p, null) 이면 둘 다 이어진다).
 * cuttable 다음에 부르고, 그 탭을 다음에 열 때부터 듣는다
 */
export const cutWhen = (p: Page, text: string) => p.addInitScript((t) => {
  const w = window as unknown as { __cut?: string | null };
  const real = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...a: Parameters<typeof real>) {
    if (w.__cut === 'both') throw new DOMException('offline', 'NetworkError');
    return real.apply(this, a);
  };
  new MutationObserver((_, o) => {
    if (!document.body?.textContent?.includes(t)) return;
    o.disconnect();
    w.__cut = 'both';
  }).observe(document, { childList: true, subtree: true });
}, text);

/**
 * 이 기기의 시계를 ms 만큼 앞서게 한다 (그 탭을 열기 전에 부른다). 두 탭은 같은 컴퓨터의 시계를 쓰지만 실제 두 기기의 시계는 서로 다르다:
 * 기기 시각으로 순서를 정하는 곳(방장 = 먼저 들어온 사람)의 문제가 한 컴퓨터에서는 드러나지 않는다
 */
export const skew = (p: Page, ms: number) => p.addInitScript((v) => {
  const now = Date.now.bind(Date);
  Date.now = () => now() + v;
}, ms);

/** 화면을 가린다 (다른 앱으로 갔다) · 다시 본다 */
export const hide = (p: Page, on: boolean) => p.evaluate((v) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => v });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, on);
