/**
 * 화면 버튼 (반투명): 왼쪽은 가상 조이스틱 (화면 왼쪽 40 % 어디든 엄지를 대면 그 자리에 받침이 생기고, 손잡이가 엄지를 따라간다 —
 * 가로로 반지름의 25 % 넘게 밀면 ← / →, 위로 밀어도 점프는 없다), 오른쪽 아래 점프 · 거품.
 * 손가락마다 따로 (여러 손가락: 조이스틱은 처음 댄 손가락 하나만 본다). 점프를 누른 채 있으면 거품을 밟고 계속 오른다 (엔진이 누르고 있는 동안을 본다).
 * 거품을 누른 채 있으면 쏠 수 있을 때마다 계속 쏜다 (game/input.ts 연사).
 * HTML 이라 Phaser 터치 좌표와 상관없다 (화면을 돌리지 않는다 — shared/orientation.js).
 */
import { INPUT } from '../rules.ts';
import type { Input } from '../game/input.ts';
import { joyBits, joyFollow, joyKnob, joyStart } from './joystick.ts';

export function mountTouch(parent: HTMLElement, input: Input): HTMLElement {
  const root = document.createElement('div');
  root.className = 'touch hidden';
  root.innerHTML = `
    <div class="joyzone" aria-label="이동 (조이스틱)"><div class="joy"><span class="knob"></span><i class="ar l">◀</i><i class="ar r">▶</i></div></div>
    <div class="acts">
      <button type="button" class="tk fire" aria-label="거품"><b>🫧</b><small>거품</small></button>
      <button type="button" class="tk jump" aria-label="점프"><b>⤒</b><small>점프</small></button>
    </div>`;
  parent.append(root);

  // ---- 조이스틱 ----
  const zone = root.querySelector<HTMLElement>('.joyzone')!;
  const joy = zone.querySelector<HTMLElement>('.joy')!;
  const knob = joy.querySelector<HTMLElement>('.knob')!;
  let finger: number | null = null;
  /** 받침 가운데 (zone 안 좌표) */
  let bx = 0, by = 0;
  const radius = () => joy.offsetWidth / 2 || 50;
  const place = (x: number, y: number) => { bx = x; by = y; joy.style.left = `${x}px`; joy.style.top = `${y}px`; };
  const rest = () => {
    joy.style.left = ''; joy.style.top = '';
    knob.style.transform = '';
    joy.classList.remove('on', 'gl', 'gr');
    input.set('joy', 0);
  };
  const local = (e: PointerEvent) => {
    const r = zone.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const move = (e: PointerEvent) => {
    const R = radius();
    const t = local(e);
    const b = joyFollow(bx, by, t.x, t.y, R);
    if (b.x !== bx || b.y !== by) place(b.x, b.y);
    const k = joyKnob(t.x - bx, t.y - by, R);
    knob.style.transform = `translate(${k.x}px, ${k.y}px)`;
    const bits = joyBits(t.x - bx, t.y - by, R);
    input.set('joy', bits);
    joy.classList.toggle('gl', bits === INPUT.LEFT);
    joy.classList.toggle('gr', bits === INPUT.RIGHT);
  };
  zone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (finger !== null) return;
    finger = e.pointerId;
    try { zone.setPointerCapture(e.pointerId); } catch { /* 손가락 붙잡기 실패해도 계속 */ }
    const R = radius();
    const t = local(e);
    const r = zone.getBoundingClientRect();
    // 받침이 화면 밖으로 나가지 않게 (가로는 데드존 안에서만 당긴다 — 가장자리에 닿자마자 걷지 않게)
    place(joyStart(t.x, R + 4, r.width - R - 4, R), Math.min(Math.max(t.y, R + 4), r.height - R - 4));
    joy.classList.add('on');
    move(e);
  });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId === finger) move(e); });
  const joyUp = (e: PointerEvent) => { if (e.pointerId !== finger) return; finger = null; rest(); };
  zone.addEventListener('pointerup', joyUp);
  zone.addEventListener('pointercancel', joyUp);
  zone.addEventListener('lostpointercapture', joyUp);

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
  const reset = () => { finger = null; rest(); releaseJump(); releaseFire(); };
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
