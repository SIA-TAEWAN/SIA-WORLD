/**
 * 한 판 돌리기: 1초 60틱 고정 (프레임 시간을 모아 틱으로), 틱마다 입력 비트를 LogWriter 에 적고 규칙(step)을 한 번.
 * 입력: 왼쪽 8방향 패드(dpad.ts) + 오른쪽 [점프] [공격] (손가락마다 따로, 공격은 누르고 있으면 연사) · 키보드 · 게임패드.
 * 그리기는 scene.ts, 목숨 · 시간 · 점수 · 보스 체력은 DOM(#hud).
 */
import {
  BOSSES, IN_ATTACK, IN_DOWN, IN_JUMP, IN_LEFT, IN_RIGHT, IN_UP, LOG_CAP, LogWriter, MODE, TICKS_PER_SEC, TIME_WARN, VIEW_H, VIEW_W, decodeLog, quit, step,
  type Run, type YokaiEvent,
} from '../rules.ts';
import { Scene, type ViewBox } from './scene.ts';
import { padBits, padSector, stickBits } from './dpad.ts';
import { loadControls } from './controls.ts';

export interface PlayHooks {
  sfx(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  vibe(p: number | number[]): void;
  /** 판이 끝남 (연출까지 끝난 뒤) */
  onEnd(log: string): void;
  /** Esc · 탭 가림 · 세로로 듦 → 멈춤 창 */
  onPause(): void;
  /** 보스 등장 · 쓰러뜨림 (배경음 바꾸기) */
  onBoss?(on: boolean): void;
  /** 틱마다 (하루 미션 판 중 알림) — 지금까지 돈 틱 */
  onStep?(ticks: number): void;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const STEP = 1 / TICKS_PER_SEC;
export const fmtTime = (ticks: number) => {
  const sec = Math.ceil(ticks / TICKS_PER_SEC);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
/** 첫 판 안내 문장 (틱 = 판 시작부터) */
const GUIDE: readonly (readonly [number, string])[] = [
  [20, '공격 버튼을 누르고 있으면 계속 쏴요'],
  [240, '◀ ▶ 로 걸어서 오른쪽 끝 문까지 가요'],
  [480, '점프는 꾹 누르면 높이, 톡 누르면 낮게'],
  [720, '요괴에 닿으면 쓰러져요 — 멀리서 먼저 쏴요!'],
];
const GUIDE_KEY = 'siayokai:guide';
const guideSeen = () => { try { return !!localStorage.getItem(GUIDE_KEY); } catch { return true; } };
const markGuide = () => { try { localStorage.setItem(GUIDE_KEY, '1'); } catch { /* 저장 못 함 */ } };
const HEART = '<svg viewBox="0 0 20 18"><path d="M10 17 2.5 9.6A4.6 4.6 0 0 1 10 3.4a4.6 4.6 0 0 1 7.5 6.2Z"/></svg>';

export class Play {
  readonly run: Run;
  readonly scene: Scene;
  readonly log = new LogWriter();
  private hooks: PlayHooks;
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private view: ViewBox = { s: 1, offX: 0, offY: 0, cssW: VIEW_W, cssH: VIEW_H, dpr: 1 };
  private raf = 0;
  private last = 0;
  private acc = 0;
  /** 개발용 느리게 (&slow=0.5) */
  speed = 1;
  paused = true;
  private ended = false;
  private endWait = 0;
  private ready = 0.8;
  private keys = { L: false, R: false, U: false, D: false, J: false, A: false };
  private pad = 0;
  private jumpFingers = new Set<number>();
  private atkFingers = new Set<number>();
  private feedBits: number[] = [];
  private lastSec = -1;
  private off: (() => void)[] = [];
  private hudKey = '';
  private shownScore = -1;
  private bossOn = false;
  /** 첫 판 안내 (1맵, 이 기기에서 한 번): [틱, 말] — 하나씩 보여 주고 다 보이면 GUIDE_KEY 에 적는다 */
  private guide: [number, string][] = [];

  /** opts.guide false = 첫 판 안내를 띄우지 않고 '봤음'으로 적지도 않는다 (연습 판) */
  constructor(run: Run, hooks: PlayHooks, opts: { guide?: boolean } = {}) {
    this.run = run;
    this.hooks = hooks;
    this.scene = new Scene(run, run.s.char);
    this.cv = $<HTMLCanvasElement>('stage');
    this.ctx = this.cv.getContext('2d')!;
    this.bind();
    this.resize();
    this.hud();
    this.banner(`${run.world.def.id}. ${run.world.def.name}`, '');
    if (opts.guide !== false && run.world.def.id === 1 && !guideSeen()) this.guide = GUIDE.map(g => [g[0], g[1]]);
  }

  // ---------------------------------------------------------------- 크기

  resize = (): void => {
    const cssW = window.innerWidth;
    const cssH = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const s = Math.min(cssH / VIEW_H, cssW / VIEW_W);
    // VIEW_W 창은 오른쪽 끝에 붙인다: 남는 폭은 전부 왼쪽(지나온 길) — 앞으로 보이는 거리는 화면 비율과 상관없이 같다
    this.view = { s, offX: cssW - VIEW_W * s, offY: (cssH - VIEW_H * s) / 2, cssW, cssH, dpr };
    const pw = Math.round(cssW * dpr), ph = Math.round(cssH * dpr);
    if (this.cv.width !== pw || this.cv.height !== ph) { this.cv.width = pw; this.cv.height = ph; }
    this.cv.style.width = cssW + 'px';
    this.cv.style.height = cssH + 'px';
    if (this.paused) this.draw();
    else this.pauseIfUpright();
  };

  /** 터치 기기를 세로로 들면 shared/orientation.js 가 '가로로 돌려주세요' 카드로 덮는다 → 판은 멈춤 창으로 */
  private readonly coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  private pauseIfUpright(): boolean {
    if (this.paused || this.ended || !this.coarse || window.innerHeight <= window.innerWidth) return false;
    this.hooks.onPause();
    return this.paused;
  }

  // ---------------------------------------------------------------- 입력

  private gamepadBits(): number {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return 0;
    let b = 0;
    for (const g of navigator.getGamepads()) {
      if (!g || !g.connected) continue;
      const bt = (i: number) => !!g.buttons[i]?.pressed;
      b |= stickBits(g.axes[0] ?? 0, g.axes[1] ?? 0);
      if (bt(12)) b |= IN_UP;
      if (bt(13)) b |= IN_DOWN;
      if (bt(14)) b |= IN_LEFT;
      if (bt(15)) b |= IN_RIGHT;
      if (bt(0) || bt(3)) b |= IN_JUMP;
      if (bt(1) || bt(2) || bt(5) || bt(7)) b |= IN_ATTACK;
      if ((bt(9) || bt(8)) && !this.paused && !this.ended && this.ready <= 0) { this.hooks.onPause(); return 0; }
    }
    return b;
  }

  private bits(): number {
    if (this.feedBits.length) return this.feedBits.shift()!;
    const k = this.keys;
    let b = (k.L ? IN_LEFT : 0) | (k.R ? IN_RIGHT : 0) | (k.U ? IN_UP : 0) | (k.D ? IN_DOWN : 0)
      | (k.J || this.jumpFingers.size ? IN_JUMP : 0) | (k.A || this.atkFingers.size ? IN_ATTACK : 0) | this.pad | this.gamepadBits();
    // 반대 방향을 함께 누르면 그 축은 없음
    if ((b & (IN_LEFT | IN_RIGHT)) === (IN_LEFT | IN_RIGHT)) b &= ~(IN_LEFT | IN_RIGHT);
    if ((b & (IN_UP | IN_DOWN)) === (IN_UP | IN_DOWN)) b &= ~(IN_UP | IN_DOWN);
    return b;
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
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      let hit = true;
      if (k === 'ArrowLeft' || k === 'a') this.keys.L = down;
      else if (k === 'ArrowRight' || k === 'd') this.keys.R = down;
      else if (k === 'ArrowUp' || k === 'w') this.keys.U = down;
      else if (k === 'ArrowDown' || k === 's') this.keys.D = down;
      else if (k === ' ' || k === 'z' || k === 'k') this.keys.J = down;
      else if (k === 'x' || k === 'j') this.keys.A = down;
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
    const vibe = (ms: number) => { if (loadControls().vibe) this.hooks.vibe(ms); };
    // 왼쪽 8방향 패드: 패드를 누른 손가락 하나만 (패드 밖으로 미끄러져도 떼기 전까지 방향을 읽는다)
    const padEl = $('cPad');
    const arrows = Array.from(padEl.querySelectorAll<HTMLElement>('[data-sec]'));
    let finger: number | null = null;
    const paintPad = () => {
      const sec = padSector(this.pad);
      for (const a of arrows) a.classList.toggle('on', Number(a.dataset.sec) === sec);
      padEl.classList.toggle('on', finger !== null);
    };
    const readPad = (e: PointerEvent) => {
      const r = padEl.getBoundingClientRect();
      const before = this.pad;
      this.pad = padBits(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width / 2);
      if (this.pad !== before && this.pad) vibe(6);
      paintPad();
    };
    const padUp = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      finger = null;
      this.pad = 0;
      paintPad();
    };
    on(padEl, 'pointerdown', e => {
      e.preventDefault();
      if (finger !== null) return;
      finger = e.pointerId;
      try { padEl.setPointerCapture(e.pointerId); } catch { /* 계속 */ }
      readPad(e);
    });
    on(padEl, 'pointermove', e => { if (e.pointerId === finger) readPad(e); });
    on(padEl, 'pointerup', padUp);
    on(padEl, 'pointercancel', padUp);
    on(padEl, 'lostpointercapture', padUp);
    on(padEl, 'contextmenu', e => e.preventDefault());
    // 점프 · 공격: 손가락마다 따로 (패드를 민 채 누른다)
    const btn = (id: string, set: Set<number>) => {
      const el = $(id);
      const paint = () => el.classList.toggle('on', set.size > 0);
      on(el, 'pointerdown', e => {
        e.preventDefault();
        set.add(e.pointerId);
        vibe(10);
        paint();
      });
      on(el, 'contextmenu', e => e.preventDefault());
      const up = (e: PointerEvent) => { if (set.delete(e.pointerId)) paint(); };
      on(window, 'pointerup', up);
      on(window, 'pointercancel', up);
      return paint;
    };
    const pj = btn('cJump', this.jumpFingers);
    const pa = btn('cAtk', this.atkFingers);
    this.resetTouch = () => { finger = null; this.pad = 0; paintPad(); this.jumpFingers.clear(); this.atkFingers.clear(); pj(); pa(); };
  }
  private resetTouch: () => void = () => {};

  clearInput(): void {
    this.keys = { L: false, R: false, U: false, D: false, J: false, A: false };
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
    this.scene.dropCache();
  }
  get finished(): boolean {
    return this.run.s.result !== null;
  }
  /** 그만두기: 판을 '그만둠'으로 끝내고 지금까지의 기록 */
  giveUp(): string {
    if (!this.run.s.result) quit(this.run);
    this.ended = true;
    return this.log.toString();
  }

  private frame = (now: number): void => {
    if (this.paused) return;
    if (this.pauseIfUpright()) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.ready > 0) {
      this.ready -= dt;
      if (this.ready <= 0) {
        this.banner('출발!', 'go', 600);
        this.hooks.sfx('raceGo', { volume: 0.6 });
      }
    } else if (!this.ended) {
      this.acc += dt * this.speed;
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
    this.draw();
    this.hud();
    this.raf = requestAnimationFrame(this.frame);
  };

  private tick(): void {
    // 기록 상한에 닿으면 여기서 그만둔 것으로 — 넘긴 기록은 서버가 'too long' 으로 버린다
    if (this.log.ticks >= LOG_CAP.ticks - 1 || this.log.segments >= LOG_CAP.segments - 2) {
      quit(this.run);
    } else {
      const bits = this.bits();
      this.log.push(bits);
      const ev: YokaiEvent[] = [];
      step(this.run, bits, ev);
      for (const e of ev) this.onEvent(e);
      this.hooks.onStep?.(this.log.ticks);
      if (this.guide.length && this.run.s.t >= this.guide[0][0] && this.run.s.mode !== MODE.dead) {
        this.tip(this.guide.shift()![1], 3600);
        if (!this.guide.length) markGuide();
      }
    }
    if (this.run.s.result && !this.ended) {
      this.ended = true;
      this.clearInput();
      this.endWait = this.run.s.result === 'clear' ? 2.0 : 1.6;
    }
  }

  private onEvent(e: YokaiEvent): void {
    this.scene.event(e);
    const h = this.hooks;
    const s = this.run.s;
    const vibe = (p: number | number[]) => { if (loadControls().vibe) h.vibe(p); };
    switch (e.type) {
      case 'jump': h.sfx('yokaiJump', { volume: 0.6, rate: e.low ? 1.15 : 1 }); break;
      case 'land': h.sfx('yokaiLand', { volume: 0.4 }); break;
      case 'drop': h.sfx('yokaiJump', { volume: 0.4, rate: 0.8 }); break;
      case 'attack': {
        const melee = s.char === 'ox' || s.char === 'monkey' || s.char === 'tiger' || s.char === 'cat';
        const lob = s.char === 'sheep' || s.char === 'pig' || s.char === 'dog';
        h.sfx(s.char === 'tiger' || s.char === 'cat' ? 'yokaiClaw' : melee ? 'yokaiSwing' : lob ? 'yokaiLob' : 'yokaiThrow', { volume: 0.45 });
        break;
      }
      case 'hit': h.sfx('yokaiHit', { volume: 0.5 }); break;
      case 'kill': h.sfx('yokaiKill', { volume: 0.6 }); break;
      case 'block': h.sfx('yokaiHit', { rate: 1.6 }); break;
      case 'boom': h.sfx('yokaiKill', { rate: 0.7, volume: 0.5 }); break;
      case 'open': h.sfx('yokaiOpen', { volume: 0.6 }); break;
      case 'rise': h.sfx('yokaiOpen', { rate: 0.7 }); break;
      case 'trap': h.sfx('yokaiTell'); this.tip('도깨비 술사! 보라 구슬을 피해요', 2400); break;
      case 'item': h.sfx(e.item === 'p' || e.item === 'pouch' ? 'yokaiLvUp' : 'yokaiItem', { volume: 0.6 }); break;
      case 'bubble': h.sfx('yokaiBubble'); this.tip('거품 방어막! 한 번 막아 줘요', 1800); break;
      case 'bubblePop': h.sfx('yokaiPop'); vibe(40); break;
      case 'lvUp': h.sfx('yokaiLvUp'); this.banner(`무기 ${e.lv}단계!`, 'go', 900); break;
      case 'transform': h.sfx('yokaiTransform'); vibe([20, 30, 20]); this.banner('아기가 됐어요!', 'bad', 1000); break;
      case 'untransform': h.sfx('yokaiTransform', { rate: 1.3 }); break;
      case 'die': {
        h.sfx('yokaiDie'); vibe([40, 60, 80]);
        const why: Record<string, string> = { hit: '요괴에 맞았어요', time: '시간이 다 됐어요', pit: '떨어졌어요', spike: '가시에 찔렸어요', water: '물에 빠졌어요', lava: '용암!' };
        this.banner(why[e.why] ?? '앗!', 'bad', 1100);
        break;
      }
      case 'respawn': h.sfx('yokaiCheckpoint', { rate: 0.8, volume: 0.5 }); this.bossMusic(false); break;
      case 'checkpoint': h.sfx('yokaiCheckpoint'); this.tip('중간 지점! 여기서 다시 시작해요', 1800); break;
      case 'crumble': h.sfx('yokaiLand', { rate: 0.7, volume: 0.5 }); break;
      case 'foeWarn': h.sfx('yokaiTell', { volume: 0.25, rate: 1.4 }); break;
      case 'foeShot': h.sfx('yokaiThrow', { volume: 0.25, rate: 0.7 }); break;
      case 'hazard': break;
      case 'bossIntro': h.sfx('yokaiBossWarn'); vibe(60); clearTimeout(this.tipT); $('tip').classList.add('hidden'); this.banner(e.name, 'boss', 1600); this.bossMusic(true); break;
      case 'bossWarn': h.sfx('yokaiTell', { volume: 0.6 }); break;
      case 'bossHit': h.sfx('yokaiBossHit', { volume: 0.5 }); break;
      case 'bossDie': h.sfx('yokaiKill', { rate: 0.6 }); vibe([60, 40, 100]); this.banner('물리쳤다!', 'go', 1200); break;
      case 'key': h.sfx('yokaiKey', { rate: 0.8 }); this.tip('열쇠가 나왔어요! 줍고 문으로', 2200); break;
      case 'keyGet': h.sfx('yokaiKey'); this.tip('문으로 가요 ▶', 2000); break;
      case 'timeWarn': h.sfx('yokaiWarn'); flash('timeBox'); break;
      case 'clear': h.sfx('yokaiClear'); this.banner('깼다!', 'go', 1800); this.bossMusic(false); break;
      case 'gameover': h.sfx('lose', { volume: 0.6 }); this.banner('게임 오버', 'bad', 1500); this.bossMusic(false); break;
      default: break;
    }
  }

  private bossMusic(on: boolean): void {
    if (on === this.bossOn) return;
    this.bossOn = on;
    this.hooks.onBoss?.(on);
  }

  private bannerT = 0;
  banner(text: string, kind: '' | 'go' | 'bad' | 'boss', ms = 0): void {
    const b = $('banner');
    b.textContent = text;
    b.className = `banner on ${kind}`;
    clearTimeout(this.bannerT);
    const wait = ms || (this.ready > 0 ? 900 : 1200);
    this.bannerT = window.setTimeout(() => { if (b.textContent === text) b.className = 'banner'; }, wait);
  }
  private tipT = 0;
  tip(text: string, ms: number): void {
    const t = $('tip');
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(this.tipT);
    this.tipT = window.setTimeout(() => t.classList.add('hidden'), ms);
  }

  draw(): void {
    this.scene.draw(this.ctx, this.view);
  }

  // ---------------------------------------------------------------- HUD

  private hud(): void {
    const s = this.run.s;
    const key = `${s.lives}|${s.lv}|${s.shield}|${s.form}|${s.key}|${s.cpi}`;
    if (key !== this.hudKey) {
      this.hudKey = key;
      $('hLives').innerHTML = Array.from({ length: Math.max(s.lives, 0) }, () => `<i class="h on">${HEART}</i>`).join('') || '<i class="h">' + HEART + '</i>';
      $('hLv').innerHTML = [1, 2, 3].map(i => `<i class="${i <= s.lv ? 'on' : ''}"></i>`).join('');
      $('hShield').classList.toggle('hidden', !s.shield);
      $('hKey').classList.toggle('hidden', s.key !== 2);
      $('hBaby').classList.toggle('hidden', s.form !== 1);
    }
    if (s.score !== this.shownScore) {
      const el = $('hScore');
      el.textContent = s.score.toLocaleString('ko-KR');
      // 점수가 오르면 숫자가 통 튄다 (끝나는 움직임)
      if (s.score > this.shownScore && this.shownScore >= 0) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
      this.shownScore = s.score;
    }
    const tb = $('timeBox');
    $('hTime').textContent = fmtTime(s.timer);
    tb.classList.toggle('warn', s.timer <= TIME_WARN && !s.result);
    const sec = Math.ceil(s.timer / TICKS_PER_SEC);
    if (!s.result && s.timer <= 10 * TICKS_PER_SEC && sec !== this.lastSec && this.lastSec !== -1 && s.mode !== 3) this.hooks.sfx('tick', { volume: 0.4 });
    this.lastSec = sec;
    // 보스 체력
    const bb = $('hBoss');
    const b = s.boss;
    if (b && b.st !== 4) {
      bb.classList.remove('hidden');
      $('hBossName').textContent = BOSSES[b.id]?.name ?? '';
      $('hBossFill').style.width = `${Math.max(0, (b.hp / b.max) * 100)}%`;
    } else bb.classList.add('hidden');
    // 진행 (맵 시작 → 문)
    const w = this.run.world;
    const x0 = w.start.x, x1 = w.door ? w.door.x : w.wpx;
    const u = Math.max(0, Math.min(1, (s.x / 256 - x0) / Math.max(1, x1 - x0)));
    $('hProgMe').style.left = `${u * 100}%`;
    $('hProgFill').style.width = `${u * 100}%`;
  }
}

function flash(id: string): void {
  const el = $(id);
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}
