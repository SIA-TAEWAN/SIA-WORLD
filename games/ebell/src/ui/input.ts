/** 입력: 키보드 · 터치(왼쪽 스틱 + 오른쪽 버튼) · 게임패드를 하나의 Input 으로 모은다 */
import { noInput, type Input } from '../sim/world.ts';

const KEYS: Record<string, keyof Input | 'l' | 'r' | 'u' | 'd' | 'use' | 'menu'> = {
  ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd', KeyA: 'l', KeyD: 'r', KeyW: 'u', KeyS: 'd',
  KeyJ: 'atk', KeyZ: 'atk', KeyK: 'jump', KeyX: 'jump', Space: 'jump', KeyL: 'swap', KeyC: 'swap', ShiftLeft: 'swap', KeyU: 's1', KeyI: 's2', Digit1: 's1', Digit2: 's2', KeyQ: 'pot', KeyR: 'pot', KeyT: 'lock', KeyG: 'lock', KeyE: 'use', KeyF: 'use', Enter: 'use', Escape: 'menu',
};
/** 짧게 누른 것으로 치는 시간(ms) · 움직임(px) */
const TAP_MS = 350, TAP_PX = 14;
export const KEY_HINT: Record<string, string> = { bAtk: 'J', bJump: 'K', bSwap: 'L', bS1: 'U', bS2: 'I', bPot: 'Q', bUse: 'E' };
export class Controls {
  private held = new Set<string>(); private taps = new Set<string>(); private stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }; private pad: boolean[] = [];
  onUse: () => void = () => undefined; onMenu: () => void = () => undefined; onAny: () => void = () => undefined;
  /** 화면을 짧게 눌렀다 뗐다 (끌지 않고). 적을 눌러 조준을 고정하는 데 쓴다 */
  onTap: (x: number, y: number) => void = () => undefined; private downs = new Map<number, { x: number; y: number; t: number }>();
  /** 대화 · 메뉴가 떠 있으면 게임 입력을 받지 않는다 */
  live = false;
  constructor(touch: HTMLElement, private stickEl: HTMLElement, buttons: Record<string, HTMLElement>) {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return; const k = KEYS[e.code]; if (!k) return; document.body.classList.add('keys');
      if (k === 'menu') { if (!e.repeat) this.onMenu(); e.preventDefault(); return; }
      if (k === 'use') { if (!e.repeat) { if (this.live) this.onUse(); else this.onAny(); } e.preventDefault(); return; }
      if (!this.live) { if (!e.repeat && (k === 'atk' || k === 'jump')) this.onAny(); return; }
      e.preventDefault(); if (!e.repeat) this.taps.add(k); this.held.add(k);
    });
    addEventListener('keyup', (e) => { const k = KEYS[e.code]; if (k) this.held.delete(k); });
    addEventListener('blur', () => this.clear()); document.addEventListener('visibilitychange', () => this.clear());
    const st = this.stick;
    touch.addEventListener('pointerdown', (e) => { if (this.live) this.downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp }); if (!this.live || st.id !== -1 || e.clientX > innerWidth * 0.55) return; st.id = e.pointerId; st.x0 = st.x = e.clientX; st.y0 = st.y = e.clientY; stickEl.classList.remove('hidden'); stickEl.style.left = e.clientX + 'px'; stickEl.style.top = e.clientY + 'px'; this.knob(); try { touch.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 터치 */ } });
    touch.addEventListener('pointermove', (e) => { if (e.pointerId !== st.id) return; st.x = e.clientX; st.y = e.clientY; this.knob(); });
    const up = (e: PointerEvent): void => { if (e.pointerId !== st.id) return; st.id = -1; stickEl.classList.add('hidden'); };
    touch.addEventListener('pointerup', (e) => { const d = this.downs.get(e.pointerId); this.downs.delete(e.pointerId); if (d && this.live && e.timeStamp - d.t < TAP_MS && Math.hypot(e.clientX - d.x, e.clientY - d.y) < TAP_PX) this.onTap(e.clientX, e.clientY); });
    touch.addEventListener('pointercancel', (e) => { this.downs.delete(e.pointerId); });
    touch.addEventListener('pointerup', up); touch.addEventListener('pointercancel', up);
    for (const [k, el] of Object.entries(buttons)) {
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); if (!this.live) return; this.taps.add(k); this.held.add(k); el.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch { /* 무시 */ } });
      const off = (): void => { this.held.delete(k); el.classList.remove('down'); }; el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }
  private knob(): void { const st = this.stick, R = this.stickEl.clientWidth * 0.5 || 50, dx = st.x - st.x0, dy = st.y - st.y0, d = Math.hypot(dx, dy) || 1, k = Math.min(1, R / d), i = this.stickEl.firstElementChild as HTMLElement; i.style.transform = `translate(${dx * k}px, ${dy * k}px)`; }
  clear(): void { this.held.clear(); this.taps.clear(); this.downs.clear(); if (this.stick.id !== -1) { this.stick.id = -1; this.stickEl.classList.add('hidden'); } }
  /** 한 프레임의 입력. 눌린 순간(tap)은 한 번만 나간다 */
  read(): Input {
    const i = noInput(), h = this.held, t = this.taps;
    let mx = (h.has('r') ? 1 : 0) - (h.has('l') ? 1 : 0), mz = (h.has('d') ? 1 : 0) - (h.has('u') ? 1 : 0);
    const st = this.stick; if (st.id !== -1) { const R = this.stickEl.clientWidth * 0.5 || 50, dx = (st.x - st.x0) / R, dy = (st.y - st.y0) / R, d = Math.hypot(dx, dy); if (d > 0.22) { const k = Math.min(1, d) / d; mx = dx * k; mz = dy * k; } }
    // 게임패드: 왼쪽 스틱 · 십자, A 점프 · X 공격 · B 교대 · Y 물약 · LB/RB 스킬 · 스틱 누르기 조준 고정 · Start 메뉴
    const gp = navigator.getGamepads?.().find((g) => g && g.connected);
    if (gp) {
      const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0; if (Math.hypot(ax, ay) > 0.25) { mx = ax; mz = ay; } if (gp.buttons[14]?.pressed) mx = -1; if (gp.buttons[15]?.pressed) mx = 1; if (gp.buttons[12]?.pressed) mz = -1; if (gp.buttons[13]?.pressed) mz = 1;
      const b = (n: number): boolean => !!gp.buttons[n]?.pressed, was = this.pad, tap = (n: number): boolean => b(n) && !was[n];
      if (this.live) { if (b(2)) i.atk = true; if (tap(2)) i.atkTap = true; if (tap(0)) i.jump = true; if (tap(1)) i.swap = true; if (tap(3)) i.pot = true; if (tap(4)) i.s1 = true; if (tap(5)) i.s2 = true; if (tap(10) || tap(11)) i.lock = true; if (tap(7) || tap(6)) this.onUse(); }
      else if (tap(0) || tap(2)) this.onAny(); if (tap(9)) this.onMenu(); this.pad = gp.buttons.map((q) => q.pressed);
    }
    const d = Math.hypot(mx, mz); if (d > 1) { mx /= d; mz /= d; } i.mx = mx; i.mz = mz;
    if (h.has('atk') || h.has('bAtk')) i.atk = true; if (t.has('atk') || t.has('bAtk')) i.atkTap = true; if (t.has('jump') || t.has('bJump')) i.jump = true; if (t.has('swap') || t.has('bSwap')) i.swap = true;
    if (t.has('s1') || t.has('bS1')) i.s1 = true; if (t.has('s2') || t.has('bS2')) i.s2 = true; if (t.has('pot') || t.has('bPot')) i.pot = true; if (t.has('lock')) i.lock = true; t.clear();
    return i;
  }
}
