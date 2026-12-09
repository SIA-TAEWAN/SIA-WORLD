/**
 * 조작 → Pad (틱마다 한 번 take()). 버튼은 '눌린 순간'만 한 번 true.
 *  - 던지기/받기는 한 버튼(act): 공을 들었으면 던지기, 아니면 받기 — 고르는 건 시뮬레이션 (sim.ts Pad.act)
 *  - 키보드: 방향키/WASD · J 던지기/받기 · K 패스 · L 받기(숙이기) · Space 점프 · Shift 달리기 (같은 방향 두 번 빠르게도 달리기)
 *  - 터치: 왼쪽 아래 조이스틱(8방향, 같은 쪽으로 두 번 튕기면 달리기) + 오른쪽 버튼 한 줄 [달리기][점프][던지기/받기], 패스는 던지기/받기 위
 *  - 게임패드: A 던지기/받기 · B 패스 · X 받기 · Y 점프 · RB 달리기 · 왼쪽 스틱/십자키
 */
import { NO_PAD, type Pad } from '../game/sim.ts';

type Btn = 'throw' | 'pass' | 'catch' | 'jump' | 'run' | 'act';
const DOUBLE_MS = 260;

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<Btn>();
  private joy = { dx: 0, dy: 0 };
  private lastDirAt = { l: 0, r: 0 };
  private offs: (() => void)[] = [];
  private gpPrev: boolean[] = [];
  /** 진동 (지원 기기만) */
  vibrate = true;

  constructor(private root: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, ev: K, fn: (e: WindowEventMap[K]) => void, opt?: AddEventListenerOptions) => {
      t.addEventListener(ev, fn as EventListener, opt);
      this.offs.push(() => t.removeEventListener(ev, fn as EventListener));
    };
    on(window, 'keydown', (e) => {
      if (e.repeat) return;
      const k = e.code;
      this.keys.add(k);
      if (k === 'KeyJ' || k === 'KeyZ') this.pressed.add('act');
      if (k === 'KeyK' || k === 'KeyX') this.pressed.add('pass');
      if (k === 'KeyL' || k === 'KeyC') this.pressed.add('catch');
      if (k === 'Space') { this.pressed.add('jump'); e.preventDefault(); }
      if (k === 'ShiftLeft' || k === 'ShiftRight') this.pressed.add('run');
      if (k === 'ArrowLeft' || k === 'KeyA') this.tapDir('l');
      if (k === 'ArrowRight' || k === 'KeyD') this.tapDir('r');
      if (k.startsWith('Arrow')) e.preventDefault();
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => this.release());
    const vis = () => { if (document.hidden) this.release(); };
    document.addEventListener('visibilitychange', vis);
    this.offs.push(() => document.removeEventListener('visibilitychange', vis));
    this.mountTouch(on);
  }

  /** 조이스틱을 놓은 것으로 (손가락이 떨어진 소식을 못 받는 때: 앱 전환 · 시스템 제스처 · 멈춤) */
  private restJoy: () => void = () => undefined;

  /** 눌려 있는 것을 모두 놓는다 */
  release() {
    this.keys.clear();
    this.pressed.clear();
    this.restJoy();
    for (const el of this.root.querySelectorAll('.cbtn.down')) el.classList.remove('down');
  }

  private tapDir(d: 'l' | 'r') {
    const now = performance.now();
    if (now - this.lastDirAt[d] < DOUBLE_MS) this.pressed.add('run');
    this.lastDirAt[d] = now;
  }

  private mountTouch(on: (t: EventTarget, ev: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', fn: (e: PointerEvent) => void) => void) {
    const zone = this.root.querySelector<HTMLElement>('#cJoy');
    const base = this.root.querySelector<HTMLElement>('#cStick');
    const knob = this.root.querySelector<HTMLElement>('#cKnob');
    if (zone && base && knob) {
      let finger: number | null = null;
      let bx = 0;
      let by = 0;
      /** 두 번 튕기기 = 달리기: 가운데(0.15·r 안)로 돌아왔다가 0.5·r 을 넘을 때만 한 번 센다 (문턱 근처에서 떨려도 달리지 않게) */
      let armed = true;
      const R = () => base.offsetWidth / 2 || 50;
      const rest = () => {
        finger = null;
        this.joy = { dx: 0, dy: 0 };
        armed = true;
        base.classList.remove('on');
        base.style.left = '';
        base.style.top = '';
        knob.style.transform = '';
      };
      const move = (e: PointerEvent) => {
        const r = zone.getBoundingClientRect();
        let tx = e.clientX - r.left;
        let ty = e.clientY - r.top;
        const rad = R();
        let dx = tx - bx;
        let dy = ty - by;
        const d = Math.hypot(dx, dy);
        if (d > rad) {
          // 받침이 엄지를 따라온다
          bx = tx - (dx / d) * rad;
          by = ty - (dy / d) * rad;
          base.style.left = `${bx}px`;
          base.style.top = `${by}px`;
          dx = tx - bx;
          dy = ty - by;
        }
        tx = dx; ty = dy;
        knob.style.transform = `translate(${tx}px, ${ty}px)`;
        const k = 0.3 * rad;
        const nx = Math.abs(dx) > k ? Math.sign(dx) : 0;
        const ny = Math.abs(dy) > k ? Math.sign(dy) : 0;
        // 같은 쪽으로 두 번 튕기면 달리기
        if (Math.abs(dx) < 0.15 * rad) armed = true;
        else if (armed && Math.abs(dx) > 0.5 * rad) { armed = false; this.tapDir(dx > 0 ? 'r' : 'l'); }
        this.joy = { dx: nx, dy: ny };
      };
      this.restJoy = rest;
      on(zone, 'pointerdown', (e) => {
        // 이미 잡힌 손가락이 있어도 새 손가락이 이어받는다 — 떨어진 소식을 놓친 손가락 때문에 조이스틱이 먹통이 되지 않게
        e.preventDefault();
        finger = e.pointerId;
        try { zone.setPointerCapture(e.pointerId); } catch { /* 계속 */ }
        const r = zone.getBoundingClientRect();
        const rad = R();
        bx = Math.min(Math.max(e.clientX - r.left, rad + 4), r.width - rad - 4);
        by = Math.min(Math.max(e.clientY - r.top, rad + 4), r.height - rad - 4);
        base.style.left = `${bx}px`;
        base.style.top = `${by}px`;
        base.classList.add('on');
        move(e);
      });
      on(zone, 'pointermove', (e) => { if (e.pointerId === finger) move(e); });
      const up = (e: PointerEvent) => { if (e.pointerId === finger) rest(); };
      on(zone, 'pointerup', up);
      on(zone, 'pointercancel', up);
    }
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-btn]')) {
      const b = el.dataset.btn as Btn;
      on(el, 'pointerdown', (e) => {
        e.preventDefault();
        this.pressed.add(b);
        el.classList.add('down');
        if (this.vibrate && 'vibrate' in navigator) try { navigator.vibrate(12); } catch { /* 없음 */ }
      });
      const up = () => el.classList.remove('down');
      on(el, 'pointerup', up);
      on(el, 'pointercancel', up);
    }
  }

  private gamepad(): { dx: number; dy: number } {
    const gps = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const gp = gps && [...gps].find((g) => g);
    if (!gp) return { dx: 0, dy: 0 };
    const btn = (i: number) => !!gp.buttons[i]?.pressed;
    const map: [number, Btn][] = [[0, 'act'], [1, 'pass'], [2, 'catch'], [3, 'jump'], [5, 'run']];
    for (const [i, b] of map) {
      if (btn(i) && !this.gpPrev[i]) this.pressed.add(b);
      this.gpPrev[i] = btn(i);
    }
    const ax = gp.axes[0] ?? 0;
    const ay = gp.axes[1] ?? 0;
    return {
      dx: btn(14) ? -1 : btn(15) ? 1 : Math.abs(ax) > 0.4 ? Math.sign(ax) : 0,
      dy: btn(12) ? -1 : btn(13) ? 1 : Math.abs(ay) > 0.4 ? Math.sign(ay) : 0,
    };
  }

  /** 이번 틱의 조작 (mirror = 화면이 좌우로 뒤집힌 손님 화면) */
  take(mirror = false): Pad {
    const k = this.keys;
    const g = this.gamepad();
    let dx = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
    let dy = (k.has('ArrowDown') || k.has('KeyS') ? 1 : 0) - (k.has('ArrowUp') || k.has('KeyW') ? 1 : 0);
    if (dx === 0) dx = this.joy.dx || g.dx;
    if (dy === 0) dy = this.joy.dy || g.dy;
    const p: Pad = {
      ...NO_PAD,
      dx: mirror ? -dx : dx,
      dy,
      throw: this.pressed.has('throw'),
      pass: this.pressed.has('pass'),
      catch: this.pressed.has('catch'),
      jump: this.pressed.has('jump'),
      run: this.pressed.has('run'),
      act: this.pressed.has('act'),
    };
    this.pressed.clear();
    return p;
  }

  /** 버튼 눌림만 지운다 (멈춤 · 컷인 동안 눌린 것) */
  clear() {
    this.pressed.clear();
  }

  destroy() {
    this.offs.forEach((f) => f());
    this.offs = [];
  }
}
