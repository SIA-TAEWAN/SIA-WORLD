/**
 * 화면 버튼 (반투명): 왼쪽 아래 ← → (손가락을 대고 미끄러지면 방향이 바뀐다), 오른쪽 아래 점프 · 거품.
 * 손가락마다 따로 (여러 손가락). 점프를 누른 채 있으면 거품을 밟고 계속 오른다 (엔진이 누르고 있는 동안을 본다).
 * HTML 버튼이라 Phaser 터치 좌표와 상관없다 (화면을 돌리지 않는다 — shared/orientation.js).
 */
import { INPUT } from '../rules.ts';
import type { Input } from '../game/input.ts';

export function mountTouch(parent: HTMLElement, input: Input): HTMLElement {
  const root = document.createElement('div');
  root.className = 'touch hidden';
  root.innerHTML = `
    <div class="pad" aria-label="이동"><span class="tk l">◀</span><span class="tk r">▶</span></div>
    <div class="acts">
      <button type="button" class="tk fire" aria-label="거품"><b>🫧</b><small>거품</small></button>
      <button type="button" class="tk jump" aria-label="점프"><b>⤒</b><small>점프</small></button>
    </div>`;
  parent.append(root);

  const pad = root.querySelector<HTMLElement>('.pad')!;
  const padFingers = new Map<number, number>();
  const padBits = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect();
    return e.clientX < r.left + r.width / 2 ? INPUT.LEFT : INPUT.RIGHT;
  };
  const padSync = () => {
    let v = 0;
    for (const b of padFingers.values()) v |= b;
    input.set('pad', v);
    pad.querySelector('.l')!.classList.toggle('on', !!(v & INPUT.LEFT));
    pad.querySelector('.r')!.classList.toggle('on', !!(v & INPUT.RIGHT));
  };
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch { /* 손가락 붙잡기 실패해도 계속 */ }
    padFingers.set(e.pointerId, padBits(e));
    padSync();
  });
  pad.addEventListener('pointermove', (e) => {
    if (!padFingers.has(e.pointerId)) return;
    padFingers.set(e.pointerId, padBits(e));
    padSync();
  });
  const padUp = (e: PointerEvent) => { padFingers.delete(e.pointerId); padSync(); };
  pad.addEventListener('pointerup', padUp);
  pad.addEventListener('pointercancel', padUp);
  pad.addEventListener('lostpointercapture', padUp);

  const hold = (el: HTMLElement, source: string, bit: number) => {
    const fingers = new Set<number>();
    const sync = () => { input.set(source, fingers.size ? bit : 0); el.classList.toggle('on', fingers.size > 0); };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* 계속 */ }
      fingers.add(e.pointerId);
      sync();
    });
    const up = (e: PointerEvent) => { fingers.delete(e.pointerId); sync(); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    return () => { fingers.clear(); sync(); };
  };
  const releaseJump = hold(root.querySelector('.jump')!, 'jump', INPUT.JUMP);
  const releaseFire = hold(root.querySelector('.fire')!, 'fire', INPUT.FIRE);
  // 길게 누르기 메뉴 · 확대 막기
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  const reset = () => { padFingers.clear(); padSync(); releaseJump(); releaseFire(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });
  (root as HTMLElement & { reset?: () => void }).reset = reset;
  return root;
}

/** 손가락 기기인가 (화면 버튼을 처음부터 보이기) */
export function isTouchDevice(): boolean {
  try {
    return matchMedia("(pointer: coarse)").matches;
  } catch {
    return 'ontouchstart' in window;
  }
}
