/**
 * 한 판 돌리기: 1초 60틱 고정 (프레임 시간을 모아 틱으로), 틱마다 입력 비트를 기록(LogWriter)하고 규칙(step)을 한 번.
 * 입력: 왼쪽 가상 조이스틱(엄지 댄 자리에 받침, 가로로 5 % 넘게 밀면 ← / →) + 오른쪽 점프 버튼 (여러 손가락 동시에) · 키보드(← → / A D, Space ↑ W, Esc 멈춤).
 * 그리기는 scene.ts, 점수 · 시간 · 진행 막대는 DOM(#hud).
 */
import {
  IN_JUMP, IN_LEFT, IN_RIGHT, LOG_CAP, LogWriter, M_PX, RESULT, SUB, TICKS_PER_SEC, VIEW_H, VIEW_W, WARN_TICKS, decodeLog, endlessDistance, quit, step,
  type Run, type WalkEvent,
} from '../rules.ts';
import { Scene, type ViewBox } from './scene.ts';
import { joyBits, joyFollow, joyKnob, joyStart } from './joystick.ts';

export interface PlayHooks {
  sfx(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  vibe(p: number | number[]): void;
  /** 판이 끝남 (연출까지 끝난 뒤) */
  onEnd(log: string): void;
  /** Esc · 탭 가림 → 멈춤 창 */
  onPause(): void;
  /** 틱을 돌린 뒤 (하루 미션 판 중 알림: 지금까지 점프 수 · 돈 틱). 없어도 된다 */
  onStep?(jumps: number, ticks: number): void;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const STEP = 1 / TICKS_PER_SEC;
/** HUD 는 매 프레임 갱신 — 값이 바뀔 때만 DOM 에 쓴다 (같은 글자를 다시 넣어도 레이아웃이 다시 돈다) */
const setText = (el: HTMLElement, v: string) => { if (el.textContent !== v) el.textContent = v; };
/** 마지막으로 쓴 값을 따로 기억한다 (style 에서 다시 읽으면 브라우저가 바꿔 적은 값이라 늘 달라 보인다) */
const lastPct = new WeakMap<CSSStyleDeclaration, Record<string, string>>();
const setPct = (st: CSSStyleDeclaration, key: 'width' | 'left', v: string) => {
  let m = lastPct.get(st);
  if (!m) lastPct.set(st, (m = {}));
  if (m[key] !== v) { m[key] = v; st[key] = v; }
};
const fmtTime = (ticks: number) => {
  const sec = Math.ceil(ticks / TICKS_PER_SEC);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

export class Play {
  readonly run: Run;
  readonly scene: Scene;
  readonly log = new LogWriter();
  /** 이 판의 점프 수 (하루 미션 — 서버 verify.ts 와 같은 'jump' 이벤트 수) */
  jumps = 0;
  private hooks: PlayHooks;
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private view: ViewBox = { s: 1, offX: 0, offY: 0, cssW: 960, cssH: 540, dpr: 1 };
  private raf = 0;
  private last = 0;
  private acc = 0;
  paused = true;
  private ended = false;
  private endWait = 0;
  private ready = 0.7;
  private keys = { L: false, R: false, J: false };
  /** 조이스틱이 지금 내는 비트 (IN_LEFT · IN_RIGHT · 0) */
  private joy = 0;
  /** 점프 버튼을 누르고 있는 손가락들 */
  private jumpFingers = new Set<number>();
  private feedBits: number[] = [];
  private lastSec = -1;
  private off: (() => void)[] = [];
  private flagsDrawn = false;

  constructor(run: Run, hero: string, hooks: PlayHooks) {
    this.run = run;
    this.hooks = hooks;
    this.scene = new Scene(run, hero);
    this.cv = $<HTMLCanvasElement>('stage');
    this.ctx = this.cv.getContext('2d')!;
    this.bind();
    this.resize();
    this.hud();
    const banner = $('banner');
    banner.textContent = '준비~';
    banner.className = 'banner on';
  }

  // ---------------------------------------------------------------- 크기

  resize = (): void => {
    const cssW = window.innerWidth;
    const cssH = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const s = Math.min(cssH / VIEW_H, cssW / VIEW_W);
    // 960 창은 오른쪽 끝에 붙인다: 남는 폭은 전부 왼쪽(지나온 길)에 가서, 앞을 더 보여 주지 않으면서 화면이 끝까지 찬다
    this.view = { s, offX: cssW - VIEW_W * s, offY: (cssH - VIEW_H * s) / 2, cssW, cssH, dpr };
    const pw = Math.round(cssW * dpr), ph = Math.round(cssH * dpr);
    if (this.cv.width !== pw || this.cv.height !== ph) { this.cv.width = pw; this.cv.height = ph; }
    this.cv.style.width = cssW + 'px';
    this.cv.style.height = cssH + 'px';
    this.flagsDrawn = false;
    if (this.paused) this.draw();
    else this.pauseIfUpright();
  };

  /** 터치 기기를 세로로 들면 shared/orientation.js 가 '가로로 돌려주세요' 카드로 덮는다 → 판은 멈춤 창으로 (안 멈추면 시간 · 위험물이 계속 흐른다) */
  private readonly coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  private pauseIfUpright(): boolean {
    if (this.paused || this.ended || !this.coarse || window.innerHeight <= window.innerWidth) return false;
    this.hooks.onPause();
    return this.paused; // 멈춤 창이 안 떴으면(판이 막 끝남 등) 그대로 돈다
  }

  // ---------------------------------------------------------------- 입력

  private bits(): number {
    if (this.feedBits.length) return this.feedBits.shift()!;
    const k = this.keys;
    return (k.L ? IN_LEFT : 0) | (k.R ? IN_RIGHT : 0) | (k.J || this.jumpFingers.size ? IN_JUMP : 0) | this.joy;
  }

  /** 개발용: 기록 글자를 그대로 입력으로 (테스트 모드에서만 부른다) */
  feed(log: string): void {
    for (const [b, n] of decodeLog(log, 1e7)) for (let i = 0; i < n; i++) this.feedBits.push(b);
  }

  private bind(): void {
    const on = <K extends keyof DocumentEventMap>(t: Window | Document | HTMLElement, ev: K, fn: (e: DocumentEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(ev, fn as EventListener, o);
      this.off.push(() => t.removeEventListener(ev, fn as EventListener, o));
    };
    const setKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key;
      let hit = true;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') this.keys.L = down;
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') this.keys.R = down;
      else if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W' || k === 'z' || k === 'Z') this.keys.J = down;
      else hit = false;
      if (hit) e.preventDefault();
    };
    on(window, 'keydown', e => {
      if ((e.key === 'Escape' || e.key === 'p' || e.key === 'P') && !e.repeat) {
        if (!this.paused && !this.ended) { e.preventDefault(); this.hooks.onPause(); }
        return;
      }
      setKey(e, true);
    });
    on(window, 'keyup', e => setKey(e, false));
    on(window, 'blur', () => this.clearInput());
    on(window, 'resize', this.resize);
    on(document, 'visibilitychange', () => {
      this.clearInput();
      if (document.hidden && !this.paused && !this.ended) this.hooks.onPause();
    });
    // 왼쪽 가상 조이스틱 (시아보글과 같은 방식): 왼쪽 구역 어디든 엄지를 대면 그 자리에 받침, 처음 댄 손가락 하나만 본다
    const zone = $('cJoy');
    const joy = $('cStick');
    const knob = $('cKnob');
    let finger: number | null = null;
    /** 받침 가운데 (zone 안 좌표) */
    let bx = 0, by = 0;
    const radius = () => joy.offsetWidth / 2 || 50;
    const place = (x: number, y: number) => { bx = x; by = y; joy.style.left = `${x}px`; joy.style.top = `${y}px`; };
    const rest = () => {
      finger = null;
      joy.style.left = ''; joy.style.top = '';
      knob.style.transform = '';
      joy.classList.remove('on', 'gl', 'gr');
      this.joy = 0;
    };
    const local = (e: PointerEvent) => {
      const r = zone.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const move = (e: PointerEvent) => {
      const R = radius();
      const t = local(e);
      const f = joyFollow(bx, by, t.x, t.y, R);
      if (f.x !== bx || f.y !== by) place(f.x, f.y);
      const k = joyKnob(t.x - bx, t.y - by, R);
      knob.style.transform = `translate(${k.x}px, ${k.y}px)`;
      this.joy = joyBits(t.x - bx, t.y - by, R);
      joy.classList.toggle('gl', this.joy === IN_LEFT);
      joy.classList.toggle('gr', this.joy === IN_RIGHT);
    };
    on(zone, 'pointerdown', e => {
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
    on(zone, 'pointermove', e => { if (e.pointerId === finger) move(e); });
    const joyUp = (e: PointerEvent) => { if (e.pointerId === finger) rest(); };
    on(zone, 'pointerup', joyUp);
    on(zone, 'pointercancel', joyUp);
    on(zone, 'lostpointercapture', joyUp);
    on(zone, 'contextmenu', e => e.preventDefault());
    // 점프 버튼: 손가락마다 따로 (조이스틱을 민 채 점프)
    const jump = $('cJump');
    const paint = () => jump.classList.toggle('on', this.jumpFingers.size > 0);
    on(jump, 'pointerdown', e => {
      e.preventDefault();
      this.jumpFingers.add(e.pointerId);
      paint();
    });
    const up = (e: PointerEvent) => { if (this.jumpFingers.delete(e.pointerId)) paint(); };
    on(window, 'pointerup', up);
    on(window, 'pointercancel', up);
    this.resetTouch = () => { rest(); this.jumpFingers.clear(); paint(); };
  }
  private resetTouch: () => void = () => {};

  clearInput(): void {
    this.keys = { L: false, R: false, J: false };
    this.resetTouch();
  }

  // ---------------------------------------------------------------- 돌리기

  start(): void {
    this.paused = false;
    this.last = performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  }
  pause(): void {
    this.paused = true;
    this.clearInput();
    cancelAnimationFrame(this.raf);
  }
  destroy(): void {
    this.pause();
    for (const f of this.off) f();
    this.off = [];
  }
  get finished(): boolean {
    return this.run.s.result !== RESULT.none;
  }

  private frame = (now: number): void => {
    if (this.paused) return;
    if (this.pauseIfUpright()) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.ready > 0) {
      this.ready -= dt;
      if (this.ready <= 0) {
        const b = $('banner');
        b.textContent = '출발!';
        b.className = 'banner on go';
        setTimeout(() => { if (b.textContent === '출발!') b.className = 'banner'; }, 650);
        this.hooks.sfx('raceGo', { volume: 0.7 });
      }
    } else if (!this.ended) {
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n < 8) {
        this.acc -= STEP;
        n++;
        this.tick();
        if (this.ended) break;
      }
      if (n === 8) this.acc = 0;
    } else {
      this.endWait -= dt;
      if (this.endWait <= 0) {
        this.paused = true;
        this.hooks.onEnd(this.log.toString());
        return;
      }
    }
    this.scene.tick(dt);
    this.scene.follow();
    this.draw();
    this.hud();
    this.raf = requestAnimationFrame(this.frame);
  };

  private tick(): void {
    // 기록 상한(LOG_CAP)에 닿으면 여기서 그만둔 것으로 끝낸다 — 넘긴 기록은 서버가 'too long' 으로 버린다
    const cap = this.run.world.endless ? LOG_CAP.endlessTicks : LOG_CAP.stageTicks;
    if (this.log.ticks >= cap || this.log.segments >= LOG_CAP.segments - 1) {
      quit(this.run);
    } else {
      const bits = this.bits();
      this.log.push(bits);
      const ev: WalkEvent[] = [];
      step(this.run, bits, ev);
      for (const e of ev) { if (e.type === 'jump') this.jumps++; this.onEvent(e); }
    }
    this.hooks.onStep?.(this.jumps, this.log.ticks);
    if (this.run.s.result !== RESULT.none && !this.ended) {
      this.ended = true;
      this.clearInput();
      const clear = this.run.s.result === RESULT.clear;
      if (clear) this.scene.celebrate = 0.001;
      this.endWait = clear ? 1.7 : this.run.world.endless ? 1.2 : 1.0;
    }
  }

  private onEvent(e: WalkEvent): void {
    this.scene.event(e);
    const h = this.hooks;
    switch (e.type) {
      case 'jump': h.sfx('jump', { volume: 0.7 }); break;
      case 'land': h.sfx('land', { volume: 0.6 }); break;
      case 'trampoline': h.sfx('walkDrum'); h.vibe(15); break;
      case 'vine-grab': h.sfx('walkVine'); break;
      case 'vine-release': h.sfx('jump', { rate: 1.2 }); break;
      case 'stumble': h.sfx('walkStumble'); h.vibe(40); break;
      case 'splash': h.sfx('walkSplash'); h.vibe([30, 40, 30]); break;
      case 'hit': h.sfx('twelveHurt'); h.vibe([30, 40, 30]); break;
      case 'bell-save': h.sfx('walkBell'); h.vibe(20); break;
      case 'pickup': h.sfx(e.kind === 'gold' ? 'twelveRare' : e.kind === 'hourglass' ? 'boost' : e.kind === 'bell' ? 'walkBell' : 'walkPouch'); break;
      case 'flag': h.sfx('walkFlag'); break;
      case 'obstacle': if (e.combo > 0) h.sfx('pangBonus', { rate: 1 + Math.min(e.combo, 10) * 0.05, volume: 0.6 }); break;
      case 'time-warning': h.sfx('walkWarn'); flash('timeBox'); break;
      case 'gate': h.sfx('tick', { volume: 0.5 }); break;
      case 'clear': h.sfx('goal'); break;
      case 'fail': {
        if (e.why === 'time') { const b = $('banner'); b.textContent = '시간이 다 됐어요'; b.className = 'banner on bad'; }
        else if (this.run.world.endless) { const b = $('banner'); b.textContent = '앗!'; b.className = 'banner on bad'; }
        h.sfx('lose', { volume: 0.6 });
        break;
      }
      default: break;
    }
  }

  draw(): void {
    this.scene.draw(this.ctx, this.view);
  }

  // ---------------------------------------------------------------- HUD

  private shownScore = -1;
  private hud(): void {
    const s = this.run.s;
    const w = this.run.world;
    const sc = $('hScore');
    setText(sc, (w.endless ? endlessDistance(w, s) : s.score).toLocaleString('ko-KR'));
    // 점수가 오르면 숫자가 통 튄다 (끝없는 맵의 거리는 계속 오르니 빼고)
    if (!w.endless && s.score !== this.shownScore) {
      if (s.score > this.shownScore && this.shownScore >= 0) { sc.classList.remove('bump'); void sc.offsetWidth; sc.classList.add('bump'); }
      this.shownScore = s.score;
    }
    setText($('hScoreLabel'), w.endless ? '거리(m)' : '점수');
    const tb = $('timeBox');
    setText($('hTime'), fmtTime(s.timer));
    tb.classList.toggle('warn', s.timer <= WARN_TICKS && !s.result);
    const sec = Math.ceil(s.timer / TICKS_PER_SEC);
    if (!s.result && s.timer <= WARN_TICKS && sec !== this.lastSec && this.lastSec !== -1) this.hooks.sfx('tick', { volume: 0.5 });
    this.lastSec = sec;
    $('hBell').classList.toggle('hidden', !s.bell);
    // 끝없는 모드 다음에 모험 판을 하면 최고 거리가 남아 보이던 것: 모드마다 다시 정한다
    $('hBest').classList.toggle('hidden', !w.endless);
    const prog = $('hProg');
    if (w.endless) {
      prog.classList.add('hidden');
    } else {
      prog.classList.remove('hidden');
      const span = Math.max(1, w.goal - w.startX);
      const u = Math.max(0, Math.min(1, (s.x / SUB - w.startX) / span));
      setPct($('hProgFill').style, 'width', `${u * 100}%`);
      setPct($('hProgMe').style, 'left', `${u * 100}%`);
      if (!this.flagsDrawn) {
        this.flagsDrawn = true;
        const box = $('hProgFlags');
        box.textContent = '';
        for (const fx of w.flags) {
          const i = document.createElement('i');
          i.style.left = `${((fx - w.startX) / span) * 100}%`;
          box.append(i);
        }
      }
      $('hProgFlags').querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i < s.flagIdx));
    }
  }
}

function flash(id: string): void {
  const el = $(id);
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

/** 끝없는 모드 거리 (m) — 결과 화면용 */
export const distanceOf = (run: Run) => endlessDistance(run.world, run.s);
export const metersOf = (px: number) => Math.floor(px / M_PX);
