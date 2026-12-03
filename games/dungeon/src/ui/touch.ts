/**
 * 화면 버튼 (반투명, HTML — Phaser 터치 좌표와 상관없다). PRD 「버튼 배치」:
 *  - 왼쪽 45%: 가상 조이스틱 (엄지 댄 자리에 받침이 생기고 8방향, 시아보글과 같음)
 *  - 오른쪽 아래: ⚔️(가장 크게, 맨 오른쪽 아래) → ⤴️(그 왼쪽) → 특수(⚔️ 왼쪽 위) → 💨(⚔️ 위) → 💎(가장 왼쪽 위), 링 칸은 💎 위
 *    (탭 = 다음, 길게 누르면 링 펼치기). ⚔️ 와 ⤴️ 사이를 누르면 둘 다 (엄지 하나로 메가크래시).
 * 버튼 크기는 화면 높이 비율 (667×375 에서 가장 작은 버튼도 44px 넘게, 사이 8px).
 * 손가락 번호(pointerId)는 아이폰에서 음수일 수 있다 → '>= 0' 같은 검사를 하지 않고 null 로만 '없음'을 센다.
 */
import { INPUT } from '../rules.ts';
import type { Input } from '../game/input.ts';
import { joyBits, joyFollow, joyKnob } from './joystick.ts';

export interface TouchUi {
  root: HTMLElement;
  reset(): void;
  /** 특수 버튼 그림 · 이름 (직업마다) */
  setSpecial(icon: string, name: string): void;
  /** 링 칸: 그림 HTML · 개수 (null = 비었음) · 주문 금지 중 */
  setRing(iconHtml: string | null, count: number, dim: boolean): void;
  /** 특수 버튼 기다리는 시간 (0 = 바로 쓸 수 있음, 1 = 막 씀) — 성직자 언데드 없애기 */
  setCooldown(k: number): void;
  /** 팁: 누를 버튼 반짝이기 */
  flash(which: 'atk' | 'jump' | 'special' | 'item' | 'dash' | 'ring' | 'mega' | null): void;
}

const LONG_MS = 420;

export function mountTouch(parent: HTMLElement, input: Input, onRingOpen: () => void): TouchUi {
  const root = document.createElement('div');
  root.className = 'touch hidden';
  root.innerHTML = `
    <div class="joyzone" aria-label="이동 (조이스틱)"><div class="joy"><span class="knob"></span></div></div>
    <div class="acts">
      <button type="button" class="tk ring" data-k="ring" aria-label="링 칸 (누르면 다음, 길게 누르면 고르기)"><b class="ri">—</b><small class="rc"></small></button>
      <button type="button" class="tk item" data-k="item" aria-label="아이템 쓰기"><b>💎</b></button>
      <button type="button" class="tk special" data-k="special" aria-label="특수"><b class="si">🛡️</b><small class="sn">막기</small></button>
      <button type="button" class="tk dash" data-k="dash" aria-label="대시"><b>💨</b></button>
      <button type="button" class="tk jump" data-k="jump" aria-label="점프"><b>⤴️</b></button>
      <button type="button" class="tk atk" data-k="atk" aria-label="공격"><b>⚔️</b></button>
      <div class="both" aria-label="공격 + 점프 (메가크래시)"></div>
    </div>`;
  parent.append(root);

  // ---- 조이스틱 ----
  const zone = root.querySelector<HTMLElement>('.joyzone')!;
  const joy = zone.querySelector<HTMLElement>('.joy')!;
  const knob = joy.querySelector<HTMLElement>('.knob')!;
  let finger: number | null = null;
  let bx = 0, by = 0;
  const radius = () => joy.offsetWidth / 2 || 50;
  const place = (x: number, y: number) => { bx = x; by = y; joy.style.left = `${x}px`; joy.style.top = `${y}px`; };
  const rest = () => {
    joy.style.left = ''; joy.style.top = '';
    knob.style.transform = '';
    joy.classList.remove('on');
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
    input.set('joy', joyBits(t.x - bx, t.y - by, R));
  };
  zone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (finger !== null) return;
    finger = e.pointerId;
    try { zone.setPointerCapture(e.pointerId); } catch { /* 계속 */ }
    const R = radius();
    const t = local(e);
    const r = zone.getBoundingClientRect();
    place(Math.min(Math.max(t.x, R + 4), r.width - R - 4), Math.min(Math.max(t.y, R + 4), r.height - R - 4));
    joy.classList.add('on');
    move(e);
  });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId === finger) move(e); });
  const joyUp = (e: PointerEvent) => { if (e.pointerId !== finger) return; finger = null; rest(); };
  zone.addEventListener('pointerup', joyUp);
  zone.addEventListener('pointercancel', joyUp);
  zone.addEventListener('lostpointercapture', joyUp);

  // ---- 버튼 ----
  const releases: (() => void)[] = [];
  const hold = (el: HTMLElement, source: string, bits: number) => {
    const fingers = new Set<number>();
    const sync = () => { input.set(source, fingers.size ? bits : 0); el.classList.toggle('on', fingers.size > 0); };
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
    releases.push(() => { fingers.clear(); sync(); });
  };
  const q = (s: string) => root.querySelector<HTMLElement>(s)!;
  hold(q('.atk'), 'atk', INPUT.ATTACK);
  hold(q('.jump'), 'jump', INPUT.JUMP);
  hold(q('.special'), 'special', INPUT.SPECIAL);
  hold(q('.item'), 'item', INPUT.ITEM);
  hold(q('.dash'), 'dash', INPUT.DASH);
  hold(q('.both'), 'both', INPUT.ATTACK | INPUT.JUMP);

  // 링 칸: 탭 = 다음, 길게 = 펼치기
  const ring = q('.ring');
  let ringTimer = 0;
  let ringFinger: number | null = null;
  let longDone = false;
  ring.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (ringFinger !== null) return;
    ringFinger = e.pointerId;
    longDone = false;
    ring.classList.add('on');
    try { ring.setPointerCapture(e.pointerId); } catch { /* 계속 */ }
    ringTimer = window.setTimeout(() => { longDone = true; onRingOpen(); }, LONG_MS);
  });
  const ringUp = (e: PointerEvent) => {
    if (e.pointerId !== ringFinger) return;
    ringFinger = null;
    ring.classList.remove('on');
    clearTimeout(ringTimer);
    if (!longDone && e.type === 'pointerup') input.pulse(INPUT.RING_NEXT);
  };
  ring.addEventListener('pointerup', ringUp);
  ring.addEventListener('pointercancel', ringUp);
  releases.push(() => { ringFinger = null; clearTimeout(ringTimer); ring.classList.remove('on'); });

  root.addEventListener('contextmenu', (e) => e.preventDefault());
  const reset = () => { finger = null; rest(); for (const r of releases) r(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });

  return {
    root,
    reset,
    setSpecial(icon, name) { q('.si').textContent = icon; q('.sn').textContent = name; },
    setRing(icon, count, dim) {
      q('.ri').innerHTML = icon ?? '—';
      q('.rc').textContent = icon ? `×${count}` : '';
      ring.classList.toggle('dim', dim);
      q('.item').classList.toggle('dim', !icon || dim);
    },
    setCooldown(k) {
      const sp = q('.special');
      sp.style.setProperty('--cd', `${Math.round(Math.max(0, Math.min(1, k)) * 360)}deg`);
      sp.classList.toggle('cool', k > 0);
    },
    flash(which) {
      root.querySelectorAll('.tk.flash').forEach((el) => el.classList.remove('flash'));
      if (!which) return;
      if (which === 'mega') { q('.atk').classList.add('flash'); q('.jump').classList.add('flash'); return; }
      q(`.${which}`).classList.add('flash');
    },
  };
}

/** 손가락 기기인가 (화면 버튼을 처음부터 보이기) */
export function isTouchDevice(): boolean {
  try {
    return matchMedia('(pointer: coarse)').matches;
  } catch {
    return 'ontouchstart' in window;
  }
}
