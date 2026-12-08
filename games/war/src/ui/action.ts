/**
 * 요새 공격 · 열차 습격 화면: 병사 한 명 (내 장군). 1초 60틱 고정으로 stepAction, 틱마다 입력을 LogWriter 에 적는다.
 * 조종: 화면 버튼 ◀ ▶ · 점프 · 엎드리기 · 주먹 (손가락마다 따로), 키보드 ← → · Space/↑ 점프 · ↓ 엎드리기 · Z/X 주먹 · Esc 멈춤.
 * 요새: SpriteCook 돌벽 타일 · 성가퀴 · 성문 · 깃대 · 통 · 포탄(폭탄) + 창문 사수 · 개(옆모습 시트). 열차: 흐르는 지역 배경 · SpriteCook 화차 · 객차 · 기관차
 * (지붕 높이는 그림 윗선을 따라 그리기만 — 계산의 지붕은 평평) · 지붕 위 적 · 신호 다리(코드). 그림이 없으면 코드 그림.
 * 열차 올라타기 (규칙 4): 병사는 선로 앞 흙길(GROUND)을 달리고 열차가 뒤(왼쪽)에서 지나간다. 객차 뒤끝 사다리(코드, 폭 = 잡는 칸)는
 * 손이 닿을 만큼 가까우면 금빛으로 빛나고, 잡으면 jumpUp · jumpDown 칸으로 지붕까지 기어오른다.
 * 막기 (혼자 하기에서 AI 가 공격할 때):
 *   요새 지키기 — 성벽을 밖에서 본 한 화면 (카메라 고정): 벽 위 길(WALK)에 내 병사 · 앞쪽 성가퀴, 벽에 기댄 사다리(SpriteCook ladder),
 *   사다리를 타는 적(옆모습 hang 칸, 주먹이 닿는 높이면 머리 위 '!'), 굴러 내려가는 통, 땅(DGROUND)의 적 사수 (겨누면 벽 위에 빨간 표시가 줄어든다).
 *   점프 버튼은 '🛢️ 통 n' 으로 바뀐다.
 *   열차 지키기 — 열차 습격과 같은 그림 (내 진영 깃발), 객차 뒤끝마다 사다리, 기어오르는 적 · 기관차 쪽으로 달리는 적. 카메라는 병사를 가운데에.
 */
import {
  ACT, A_DUCK, A_JUMP, A_LEFT, A_PUNCH, A_RIGHT, DEF, FP, LogWriter, SIDE_ZODIAC, TPS, createAction, grabZone, isDefense, stepAction,
  type ActionConfig, type ActionSim, type Side,
} from '../rules.ts';
import { H, INK, Pad, TEAM, TEAM_DARK, Ticker, W, beginFrame, drawBackdrop, sideExtra, drawBand, drawFlag, drawMusket, drawSide, fitCanvas, roundRect, sideScale, type View } from './draw.ts';
import { ART, SF, SIDE_FEET, img, propUrl, sideHand, type PropArt } from '../assets.ts';

/**
 * 1:1 대전: 공격하는 사람은 onStep 으로 틱 입력을 알리고 (멈춤 없음), 보는 사람은 pull 로 받은 입력을 그대로 돌려 그린다 (버튼 없음).
 */
export interface ActionNet {
  watch: boolean;
  onStep?(bits: number): void;
  pull?(): number | null;
  backlog?(): number;
}

export interface ActionHooks {
  sfx(name: string, o?: { volume?: number; rate?: number }): void;
  vibe(p: number | number[]): void;
  onPause(): void;
  onEnd(win: boolean, log: string): void;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const FLOOR = 410;
const LEAD = 260;
/** 열차 바퀴 바닥 (레일) */
const RAIL = 452;
/** 올라타기: 선로 앞 흙길 (병사 발) · 카메라는 병사를 화면 오른쪽에 두어 뒤에서 오는 객차가 보이게 */
const GROUND = 490;
const LEAD_BOARD = 640;
/** 열차가 땅 위를 달리는 빠르기 (그리기만, px/초) — 땅 · 배경이 흐르는 속도 */
const TRAIN_V = 420;
/** 열차 그림 배율 (객차 지붕 폭 ≈ 계산의 차 길이 260) */
const TS = 0.55;
/** 그림이 없을 때 지붕 높이 */
const CAR_FALLBACK = 132;
/** 요새 지키기: 벽 위 길 (병사 발) · 성벽 아래 땅 */
const WALK = 210;
const DGROUND = 470;
/** 요새 지키기: 땅의 적 사수 자리 (그리기만, 화면 x — 아래 양쪽 버튼에 가리지 않게 가운데) */
const SHOOTERS = [250, 360, 470, 580];
/** 요새 지키기: 땅의 적 사수 발 (그리기만 — 성벽 아래 흙길 앞쪽, 화면 아래 버튼보다 위에 오게) */
const SHOOT_Y = DGROUND + 34;
/** 화면 아래 버튼 윗선과 지켜야 할 땅 사이 여백 (CSS px) · 위로 올리는 최대 (CSS px) */
const PAD_GAP = 4;
const LIFT_MAX = 60;
/** 달리기 run1 → run2 → run3 → run2 */
const RUN = [SF.run1, SF.run2, SF.run3, SF.run2];
type CarArt = 'train-passenger' | 'train-loco' | 'train-cargo';
/** 뒤(왼쪽) 첫 칸 = 돈자루 화차, 맨 앞 = 기관차, 나머지 객차 */
const carKind = (i: number, n: number): CarArt => (i === n - 1 ? 'train-loco' : i === 0 ? 'train-cargo' : 'train-passenger');
/**
 * 차 그림의 윗선 높이 (바닥에서, 그림 px, 8px 마다). 양 끝 연결 고리 · 기관차 굴뚝은 밟지 않게 고쳤고, 화차는 자루 꼭대기를 이어 붙였다.
 * 계산의 지붕은 평평하므로 그리기에만 쓴다 (병사 · 지붕 위 적 · 깃발 발밑).
 */
const PROFILE: Record<CarArt, number[]> = {
  'train-passenger': [229, 229, 229, 241, 249, 253, ...Array(51).fill(255), 253, 249, 241, 229, 229, 229],
  'train-loco': [284, 284, 284, 292, ...Array(21).fill(294), 293, 288, 226, 232, 232, 232, 228, 225, 225, 225, 225, 225, 225, 225, 230, 232,
    232, 232, 232, 232, 232, 232, 232, 232, 232, 232, 232, 232, 232, 232, 226, 222, 214, 198, 194, 189, 189, 189, 189, 189, 189, 189],
  'train-cargo': [149, 149, 153, 163, 168, 169, 169, 183, 229, 232, 235, 241, 244, 244, 244, 244, 244, 244, 244, 244, 242, 242, 241, 265, 269, 269, 274,
    279, 281, 282, 282, 282, 282, 282, 282, 282, 281, 277, 277, 276, 269, 228, 239, 241, 241, 243, 243, 243, 243, 243, 243, 243, 243, 242, 238,
    233, 231, 186, 171, 171, 170, 167, 158, 152, 149],
};

/** 흰 깃발 그림을 진영 색으로 물들인 것 (깃발 부분만 multiply, 깃대 · 금색 공은 그대로) */
const flagCache: (HTMLCanvasElement | null)[] = [null, null];
function tintedFlag(side: number): HTMLCanvasElement | null {
  if (flagCache[side]) return flagCache[side];
  const im = img(propUrl('flagpole' satisfies PropArt));
  if (!im) return null;
  const c = document.createElement('canvas');
  c.width = im.naturalWidth;
  c.height = im.naturalHeight;
  const g = c.getContext('2d');
  if (!g) return null;
  g.drawImage(im, 0, 0);
  g.save();
  g.beginPath();
  g.rect(36, 0, c.width - 36, 104);
  g.clip();
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = TEAM[side];
  g.fillRect(0, 0, c.width, c.height);
  g.restore();
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(im, 0, 0);
  flagCache[side] = c;
  return c;
}

export class ActionPlay {
  readonly a: ActionSim;
  readonly log = new LogWriter();
  private hooks: ActionHooks;
  private cv = $<HTMLCanvasElement>('actCv');
  private ctx = this.cv.getContext('2d')!;
  private view: View = { s: 1, ox: 0, oy: 0, dpr: 1, cw: W, ch: H };
  private ticker: Ticker;
  private pad = new Pad();
  private time = 0;
  private ready = 1.3;
  private ended = false;
  private endWait = 0;
  paused = false;
  private cam = 0;
  private off: (() => void)[] = [];
  private me: Side;
  private general: string;
  private boomFx: { x: number; t: number }[] = [];
  private kills = new Map<number, number>();
  private lastSec = -1;
  /** 열차: 내 발밑 지붕 (화면 y, 부드럽게 따라감) */
  private vroof = NaN;
  private dt = 0;
  /** 보는 사람 화면: 지난 그리기의 내 병사 x (달리는 모습 · 방향) */
  private lastX = 0;
  private prevX = 0;
  private watchBack = false;
  /** 흐른 땅 거리 (px, 그리기만) */
  private run = 0;
  /** 요새 지키기: 총알 자국 (사수 화면 x → 맞은 곳) */
  private shotFx: { from: number; x: number; t: number }[] = [];
  private lastBreach = 0;

  private net: ActionNet | null;

  constructor(cfg: ActionConfig, me: Side, general: string, hooks: ActionHooks, net: ActionNet | null = null) {
    this.a = createAction(cfg);
    this.net = net;
    $('action').classList.toggle('watch', !!net?.watch);
    this.me = me;
    this.general = general;
    this.hooks = hooks;
    this.ticker = new Ticker(() => this.tick(), dt => this.frame(dt));
    this.bind();
    this.resize();
    this.cam = this.camWant();
    const kind = cfg.kind;
    const fort = kind === 'fort';
    const def = isDefense(kind);
    $('aTitle').textContent = { fort: '🏰 요새 공격', train: '🚂 열차 습격', fortdef: '🛡️ 요새 지키기', traindef: '🛡️ 열차 지키기' }[kind];
    $('aGoal').textContent = fort ? '깃발까지 달려요!' : kind === 'train' ? '기차 옆을 달리다 손잡이에 맞춰 점프!' : kind === 'traindef' ? '기관차를 지켜요!' : '';
    this.banner(fort ? '요새 공격! 깃발까지 달려요' : kind === 'train' ? '열차가 와요! 사다리에 맞춰 뛰어올라요'
      : kind === 'fortdef' ? '성벽을 지켜요! 30초 버티기' : '열차를 지켜요! 30초 버티기');
    hooks.sfx(fort || def ? 'survBossWarn' : 'raceReady');
    // 요새 지키기: 점프 버튼 = 통 굴리기
    $('aJump').textContent = kind === 'fortdef' ? `🛢️ 통 ${this.a.barrels}` : '점프';
    const hint = document.querySelector('#action .keyhint');
    if (hint) {
      hint.textContent = kind === 'fortdef' ? '← → 달리기 · Space 통 굴리기 · ↓ 엎드리기 · Z 주먹 · Esc 멈춤'
        : '← → 달리기 · Space 점프 · ↓ 엎드리기 · Z 주먹 · Esc 멈춤';
    }
    if (kind === 'fortdef') this.breachText();
    this.ticker.start();
  }

  private breachText(): void {
    $('aGoal').textContent = `넘어온 적 ${this.a.breach} / ${this.a.need}`;
  }

  /** 카메라 왼쪽 끝 (px): 요새 지키기 = 고정, 열차 지키기 = 병사 가운데, 공격 = 병사 앞 (땅에서는 뒤에서 오는 객차가 보이게 오른쪽에) */
  private camWant(): number {
    const a = this.a;
    if (a.cfg.kind === 'fortdef') return Math.trunc((DEF.fortdef.left + DEF.fortdef.right) / 2) - W / 2;
    if (a.cfg.kind === 'traindef') return a.x / FP - W / 2;
    return a.x / FP - (a.phase === 'run' ? LEAD : LEAD_BOARD);
  }

  resize = (): void => {
    this.view = fitCanvas(this.cv);
    this.lifted = false;
  };

  /** 아래 버튼에 가리면 안 되는 가장 낮은 세계 y (병사 · 적의 발밑) */
  private keepY(): number {
    const kind = this.a.cfg.kind;
    if (kind === 'fortdef') return SHOOT_Y + 2;
    if (kind === 'fort') return FLOOR + 4;
    return GROUND + 6;
  }

  /**
   * 화면이 낮으면(가로 휴대폰) 960×540 이 높이에 꽉 차서 땅(열차 옆 흙길 · 성벽 아래 사수)이 아래 버튼 밑에 깔린다.
   * 그만큼 세계를 위로 올린다 (위쪽 하늘은 HUD 밑이라 조금 잘려도 된다). 버튼 아래로 드러난 곳은 땅을 이어 그린다.
   * 그리기만 — 계산과 입력은 그대로. 화면이 보이고 버튼 크기를 잴 수 있을 때 한 번.
   */
  private lift(): void {
    if (this.lifted) return;
    if ($('action').classList.contains('hidden')) return;
    this.lifted = true;
    let top = Infinity;
    for (const id of ['aLeft', 'aRight', 'aDuck', 'aPunch', 'aJump']) {
      const r = $(id).getBoundingClientRect();
      if (r.height > 0) top = Math.min(top, r.top);
    }
    if (!Number.isFinite(top)) return; // 지켜보는 화면 (버튼 없음)
    const v = this.view;
    const need = v.oy + this.keepY() * v.s - (top - PAD_GAP);
    if (need > 0) v.oy -= Math.min(need, LIFT_MAX);
  }
  private lifted = false;
  /** 캔버스 아래 끝의 세계 y (위로 올렸으면 H 보다 크다) */
  private Y1 = H;

  private banner(t: string, cls = ''): void {
    const el = $('aBanner');
    el.textContent = t;
    el.className = `banner on ${cls}`;
    // 요새 지키기: 가운데 위(38 %)는 내 병사가 서는 성벽 윗길이라 글자를 성벽 한가운데로 내린다
    el.style.top = this.a.cfg.kind === 'fortdef' ? '60%' : '';
  }

  private bits(): number {
    const p = this.pad;
    return (p.on('R') ? A_RIGHT : 0) | (p.on('L') ? A_LEFT : 0) | (p.on('J') ? A_JUMP : 0) | (p.on('D') ? A_DUCK : 0) | (p.on('P') ? A_PUNCH : 0);
  }

  private bind(): void {
    const on = <K extends keyof WindowEventMap | 'visibilitychange'>(t: Window | Document, ev: K, fn: (e: K extends keyof WindowEventMap ? WindowEventMap[K] : Event) => void) => {
      t.addEventListener(ev, fn as EventListener);
      this.off.push(() => t.removeEventListener(ev, fn as EventListener));
    };
    this.pad.bind($('aLeft'), 'L');
    this.pad.bind($('aRight'), 'R');
    this.pad.bind($('aJump'), 'J');
    this.pad.bind($('aDuck'), 'D');
    this.pad.bind($('aPunch'), 'P');
    const pause = () => this.pause();
    $('aPause').addEventListener('click', pause);
    this.off.push(() => $('aPause').removeEventListener('click', pause));
    const KEYS: Record<string, string> = {
      ArrowRight: 'R', d: 'R', D: 'R', ArrowLeft: 'L', a: 'L', A: 'L', ' ': 'J', ArrowUp: 'J', w: 'J', W: 'J',
      ArrowDown: 'D', s: 'D', S: 'D', z: 'P', Z: 'P', x: 'P', X: 'P', f: 'P', F: 'P',
    };
    const key = (e: KeyboardEvent, down: boolean) => {
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { if (down && !e.repeat) this.pause(); return; }
      const k = KEYS[e.key];
      if (!k) return;
      e.preventDefault();
      if (down) this.pad.keys.add(k);
      else this.pad.keys.delete(k);
    };
    on(window, 'keydown', e => key(e, true));
    on(window, 'keyup', e => key(e, false));
    on(window, 'blur', () => this.pad.clear());
    on(window, 'resize', this.resize);
    on(document, 'visibilitychange', () => { this.pad.clear(); if (document.hidden && !this.net) this.pause(); });
  }

  pause(): void {
    if (this.ended || this.paused) return;
    if (this.net) { this.hooks.onPause(); return; }
    this.paused = true;
    this.ticker.running = false;
    this.pad.clear();
    this.hooks.onPause();
  }
  resume(): void {
    if (this.ended) return;
    this.paused = false;
    if (this.ready <= 0) this.ticker.running = true;
  }
  /** 포기: 지금까지의 기록으로 끝낸다 (기록이 끝나기 전에 멈춘 액션 = 실패) */
  giveUp(): void {
    if (this.ended) return;
    this.ended = true;
    this.dispose();
    this.hooks.onEnd(false, this.log.toString());
  }
  dispose(): void {
    this.ticker.stop();
    this.pad.dispose();
    this.off.forEach(f => f());
    this.off = [];
  }

  private tick(): void {
    const a = this.a;
    if (a.result) return;
    if (this.net?.watch) {
      const back = this.net.backlog?.() ?? 0;
      const n = back > 30 ? 4 : back > 8 ? 2 : 1;
      for (let i = 0; i < n && !a.result; i++) {
        const v = this.net.pull?.() ?? null;
        if (v === null) break;
        this.step(v);
      }
      return;
    }
    const bits = this.bits();
    this.pad.consumed();
    this.step(bits);
    this.net?.onStep?.(bits);
  }

  /** 보는 사람: 받아 둔 틱을 모두 돌린다 (끝 결정이 왔을 때) */
  drain(): void {
    if (!this.net?.watch) return;
    for (let v = this.net.pull?.() ?? null; v !== null && !this.a.result; v = this.net.pull?.() ?? null) this.step(v);
  }
  get done(): boolean {
    return this.ended;
  }

  private step(bits: number): void {
    const a = this.a;
    stepAction(a, bits);
    this.log.push(bits);
    for (const e of a.ev) {
      switch (e.k) {
        case 'jump': this.hooks.sfx('jump', { volume: 0.6 }); break;
        case 'punch': this.hooks.sfx(e.hit ? 'twelveSlash' : 'slide', { volume: 0.6 }); break;
        case 'kill': this.kills.set(e.id, this.time); this.hooks.sfx('survPop'); break;
        case 'hit': this.hooks.sfx('hurdleHit'); this.hooks.vibe(40); break;
        case 'shot':
          this.hooks.sfx('survShot', { volume: 0.4 });
          if (a.cfg.kind === 'fortdef') {
            const sx = e.x - this.cam;
            const from = SHOOTERS.reduce((m, v) => (Math.abs(v - sx) < Math.abs(m - sx) ? v : m), SHOOTERS[0]);
            this.shotFx.push({ from, x: e.x, t: this.time });
          }
          break;
        case 'boom': this.boomFx.push({ x: e.x, t: this.time }); this.hooks.sfx('tankBoom'); break;
        case 'fall': this.hooks.sfx('mud'); this.hooks.vibe(60); break;
        case 'grab':
          this.hooks.sfx('survPop');
          this.hooks.vibe(30);
          this.banner(e.car === a.cars.length - 2 ? '맨 앞 객차에 탔어요!' : '올라탔어요!');
          setTimeout(() => { if (!this.ended) $('aBanner').className = 'banner'; }, 900);
          break;
        case 'climbed': $('aGoal').textContent = '맨 앞 기관차까지!'; break;
        case 'come': this.hooks.sfx('slide', { volume: 0.35 }); break;
        case 'aim': this.hooks.sfx('tick', { volume: 0.5 }); break;
        case 'drop':
          this.hooks.sfx('mud');
          $('aJump').textContent = `🛢️ 통 ${a.barrels}`;
          break;
        case 'breach':
          this.hooks.sfx('hurdleHit');
          this.hooks.vibe([40, 40, 40]);
          if (a.cfg.kind === 'fortdef') {
            this.breachText();
            if (!a.result) {
              this.banner(`적이 넘어왔어요! (${a.breach}/${a.need})`, 'lose');
              const n = ++this.lastBreach;
              setTimeout(() => { if (!this.ended && n === this.lastBreach) $('aBanner').className = 'banner'; }, 900);
            }
          }
          break;
        case 'end': break;
      }
    }
    if (a.result) {
      this.ended = true;
      this.ticker.running = false;
      const win = a.result === 'win';
      const kind = a.cfg.kind;
      const fort = kind === 'fort';
      const missed = kind === 'train' && a.phase === 'board' && a.t < a.limit;
      const text = kind === 'fortdef' ? (win ? '요새를 지켜 냈어요!' : '적이 성벽을 넘었어요…')
        : kind === 'traindef' ? (win ? '열차를 지켜 냈어요!' : '적이 기관차에 닿았어요…')
        : win ? (fort ? '요새를 차지했어요!' : '열차를 세웠어요!') : missed ? '열차를 놓쳤어요…' : '시간이 다 됐어요…';
      this.banner(text, win ? 'win' : 'lose');
      this.hooks.sfx(win ? 'goal' : 'lose');
      this.endWait = 1.8;
    }
  }

  private frame(dt: number): void {
    this.time += dt;
    if (this.ready > 0 && !this.paused) {
      this.ready -= dt;
      if (this.ready <= 0) {
        this.banner('시작!');
        setTimeout(() => { if (!this.ended) $('aBanner').className = 'banner'; }, 600);
        if (!this.paused) this.ticker.running = true;
      }
    }
    if (this.ended && this.endWait > 0) {
      this.endWait -= dt;
      if (this.endWait <= 0) {
        this.dispose();
        this.hooks.onEnd(this.a.result === 'win', this.log.toString());
        return;
      }
    }
    // 카메라는 병사 따라 (부드럽게)
    const want = this.camWant();
    this.cam += (want - this.cam) * Math.min(1, dt * (this.a.phase === 'run' ? 8 : 4));
    this.dt = dt;
    // 땅이 흐르는 빠르기: 지붕 · 기어오르는 중 = 열차 빠르기, 땅 = 병사 빠르기 (열차 − 앞지르는 거리), 놓치고 끝나면 멈춤
    const a = this.a;
    if (!this.paused && !(a.result && a.phase === 'board')) this.run += dt * (a.phase === 'board' ? TRAIN_V - (a.drift * TPS) / FP : TRAIN_V);
    this.lastX = this.prevX;
    this.draw();
    this.prevX = this.a.x;
    this.hud();
  }

  private hud(): void {
    const a = this.a;
    const left = Math.max(0, Math.ceil((a.limit - a.t) / TPS));
    if (left !== this.lastSec) {
      this.lastSec = left;
      $('aTime').textContent = `${left}초`;
      $('aTime').classList.toggle('warn', left <= 10);
      if (left <= 5 && left > 0 && !this.ended && this.ticker.running) this.hooks.sfx('tick');
    }
    const start = a.cfg.kind === 'train' ? a.cars[0][0] + ACT.train.start * FP : 40 * FP;
    // 막기: 버틴 시간
    const k = isDefense(a.cfg.kind) ? Math.min(1, a.t / a.limit) : a.phase !== 'run' ? 0 : Math.max(0, Math.min(1, (a.x - start) / (a.goal - start)));
    $('aProgFill').style.width = `${(k * 100).toFixed(1)}%`;
  }

  // ---------------------------------------------------------------- 그리기

  private draw(): void {
    const ctx = this.ctx;
    this.lift();
    beginFrame(ctx, this.view);
    const ex = sideExtra(this.view);
    this.X0 = -ex;
    this.X1 = W + ex;
    this.Y1 = Math.max(H, (this.view.ch - this.view.oy) / this.view.s);
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.X0, 0, this.X1 - this.X0, this.Y1);
    ctx.clip();
    const kind = this.a.cfg.kind;
    if (kind === 'fort') this.drawFort();
    else if (kind === 'fortdef') this.drawFortDef();
    else this.drawTrain();
    ctx.restore();
  }

  private X0 = 0;
  private X1 = W;
  private sx = (fpx: number) => fpx / FP - this.cam;

  /** 내 병사 (옆모습 동작 시트). baseY = 발이 닿는 바닥 */
  private player(baseY: number, lift = this.a.y / FP): void {
    const a = this.a;
    const ctx = this.ctx;
    const x = this.sx(a.x);
    const y = baseY - lift;
    const onGround = a.phase !== 'run';
    const h = 64;
    const blink = a.stunT > 0 && Math.floor(this.time * 16) % 2 === 0;
    const moving = this.pad.on('R') || this.pad.on('L') || (this.net?.watch && Math.abs(a.x - this.lastX) > 0);
    let f: number = SF.idle;
    if (a.phase === 'climb') f = Math.floor(this.time * 8) % 2 ? SF.jumpUp : SF.jumpDown;
    else if (onGround && a.y > 0) f = a.vy > 0 ? SF.jumpUp : SF.jumpDown;
    else if (onGround) f = a.result ? SF.idle : RUN[Math.floor(this.time * (6 + (TRAIN_V - (a.drift * TPS) / FP) / 30)) % 4];
    else if (a.stunT > 0) f = SF.hurt;
    else if (a.duck) f = SF.run4;
    else if (a.punchT > 0) f = SF.attack;
    else if (a.y > 0) f = a.vy > 0 ? SF.jumpUp : SF.jumpDown;
    else if (moving) f = RUN[Math.floor(this.time * 10) % 4];
    // 보는 사람 화면: 움직일 때만 방향을 바꾸고, 멈추면 마지막 방향 그대로
    // 땅에서는 늘 앞(오른쪽)으로 달린다 (열차 기준 x 는 줄어도)
    if (this.net?.watch && a.x !== this.lastX && !onGround) this.watchBack = a.x < this.lastX;
    const back = isDefense(a.cfg.kind) ? a.face < 0 : onGround ? false : this.net?.watch ? this.watchBack : this.pad.on('L') && !this.pad.on('R');
    if (a.phase !== 'climb') {
      ctx.fillStyle = 'rgba(42,26,16,.25)';
      ctx.beginPath();
      ctx.ellipse(x, baseY, 18 - Math.min(10, lift / 8), 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 엎드리기 = 낮게 웅크린 칸(run4)을 조금 작게
    const dh = a.duck ? h * 0.8 : h;
    drawSide(ctx, this.general, x, y, dh, f, back, blink ? 0.4 : 1);
    drawBand(ctx, this.me, x, y + (a.duck ? 8 : 0), dh, back);
    if (a.punchT > 0 && ACT.punch.total - a.punchT <= ACT.punch.from + 4) {
      const [hx, hy] = sideHand(this.general);
      const k = sideScale(dh);
      const d = back ? -1 : 1;
      ctx.fillStyle = '#FFE066';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + d * ((hx - 96) * k + 6), y + (hy - SIDE_FEET) * k, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (a.stunT > 0) {
      for (let i = 0; i < 3; i++) {
        const t = this.time * 5 + (i * Math.PI * 2) / 3;
        ctx.fillStyle = '#FFD34D';
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★', x + Math.cos(t) * 16, y - h - 4 + Math.sin(t) * 4);
      }
    }
  }

  private enemyZodiac(id: number): string {
    return SIDE_ZODIAC[1 - this.me][id % 6];
  }

  /** 세계 x(px)에 붙은 타일을 화면에 깔기: 타일 번호 i 와 화면 x 를 돌려준다 */
  private tiles(tw: number, fn: (i: number, x: number) => void): void {
    const first = Math.floor((this.X0 + this.cam) / tw) - 1;
    for (let i = first; i * tw - this.cam < this.X1 + tw; i++) fn(i, i * tw - this.cam);
  }

  private drawFort(): void {
    const ctx = this.ctx;
    const a = this.a;
    // 하늘 + 멀리 궁궐 (지역 배경 r09, 천천히 흐름)
    const wallTop = 150;
    drawBackdrop(ctx, 'fort', wallTop + 60, 360, this.cam * 0.25, this.X0, this.X1, ['#9FD6FF', '#FFE9B8']);
    // 돌벽: SpriteCook 타일 두 줄 (가로로 이어짐), 윗줄 다섯 칸마다 총구멍 타일
    const wall = img(propUrl('wall'));
    const slit = img(propUrl('wall-slit'));
    const rowH = (FLOOR - wallTop) / 2;
    const tw = (136 * rowH) / 151;
    if (wall) {
      for (let r = 0; r < 2; r++) {
        this.tiles(tw, (i, x) => {
          const t = r === 0 && slit && ((i % 5) + 5) % 5 === 2 ? slit : wall;
          ctx.drawImage(t, x, wallTop + r * rowH, tw + 0.6, rowH + (r === 0 ? 1 : 0));
        });
      }
    } else {
      ctx.fillStyle = '#C9B48E';
      ctx.fillRect(this.X0, wallTop, this.X1 - this.X0, FLOOR - wallTop);
      ctx.strokeStyle = 'rgba(42,26,16,.35)';
      ctx.lineWidth = 2;
      const bw = 64;
      const bh = 32;
      const off = this.cam % bw;
      for (let r = 0; r * bh < FLOOR - wallTop; r++) {
        const y = wallTop + r * bh;
        ctx.beginPath();
        ctx.moveTo(this.X0, y);
        ctx.lineTo(this.X1, y);
        ctx.stroke();
        const shift = r % 2 ? bw / 2 : 0;
        for (let x = this.X0 - off - bw + shift; x < this.X1; x += bw) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + bh);
          ctx.stroke();
        }
      }
    }
    // 성가퀴 (벽 위)
    const bat = img(propUrl('battlement'));
    if (bat) {
      const bh = 40;
      const bw = (163 * bh) / 124;
      this.tiles(bw - 3, (_i, x) => ctx.drawImage(bat, x, wallTop - bh + 8, bw, bh));
    } else {
      ctx.fillStyle = '#B8A27A';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      for (let x = this.X0 - (this.cam % 80) - 80; x < this.X1 + 80; x += 80) {
        ctx.fillRect(x, wallTop - 26, 44, 28);
        ctx.strokeRect(x, wallTop - 26, 44, 28);
      }
      ctx.beginPath();
      ctx.moveTo(this.X0, wallTop);
      ctx.lineTo(this.X1, wallTop);
      ctx.stroke();
    }
    // 바닥: SpriteCook 돌바닥 타일 (가로로 이어짐, 윗선 = FLOOR) + 아래는 흙, 없으면 코드 바닥
    const floor = img(propUrl('floor'));
    if (floor) {
      const fh = 46;
      const fw = (floor.naturalWidth * fh) / floor.naturalHeight;
      ctx.fillStyle = '#73401E';
      ctx.fillRect(this.X0, FLOOR + fh - 6, this.X1 - this.X0, this.Y1 - FLOOR - fh + 6);
      this.tiles(fw, (_i, x) => ctx.drawImage(floor, x, FLOOR - 3, fw + 0.6, fh));
    } else {
      ctx.fillStyle = '#8A6A4A';
      ctx.fillRect(this.X0, FLOOR, this.X1 - this.X0, this.Y1 - FLOOR);
      ctx.fillStyle = '#A88560';
      for (let x = this.X0 - (this.cam % 40) - 40; x < this.X1; x += 40) ctx.fillRect(x, FLOOR + 6, 30, 8);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(this.X0, FLOOR);
      ctx.lineTo(this.X1, FLOOR);
      ctx.stroke();
    }
    // 목표: 성문 + 진영 깃발
    const gx = this.sx(a.goal);
    if (gx > this.X0 - 160 && gx < this.X1 + 160) {
      const gate = img(propUrl('gate'));
      if (gate) ctx.drawImage(gate, gx + 20, FLOOR - 150, (180 * 150) / 169, 150);
      this.goalFlag(gx, FLOOR, 150);
    }
    // 장애물
    for (const o of a.obs) {
      const x = this.sx(o.x);
      if (x < this.X0 - 80 || x > this.X1 + 80) continue;
      const killedAt = this.kills.get(o.id);
      if (!o.alive && killedAt === undefined) continue;
      if (!o.alive && this.time - (killedAt ?? 0) > 0.6) continue;
      switch (o.k) {
        case 'shooter': {
          const hole = img(propUrl('loophole'));
          if (hole) {
            // SpriteCook 돌 총구멍 (아래 = 바닥). 적은 뚫린 곳 안에만 보이고, 총 높이 ≈ 총알 높이가 되게 돌 턱 위에 선다
            const L = ART.loophole;
            const sc = 96 / L.h;
            const lx = x - (L.w * sc) / 2;
            const ly = FLOOR - L.h * sc;
            ctx.drawImage(hole, lx, ly, L.w * sc, L.h * sc);
            ctx.save();
            const [hx0, hy0, hx1, hy1] = L.hole;
            const hw = (hx1 - hx0) * sc;
            ctx.beginPath();
            ctx.moveTo(lx + hx0 * sc, ly + hy1 * sc);
            ctx.lineTo(lx + hx0 * sc, ly + hy0 * sc + hw / 2);
            ctx.arc(lx + hx0 * sc + hw / 2, ly + hy0 * sc + hw / 2, hw / 2, Math.PI, 0);
            ctx.lineTo(lx + hx1 * sc, ly + hy1 * sc);
            ctx.closePath();
            ctx.clip();
            const id = this.enemyZodiac(o.id);
            const aim = o.t < 14;
            const fy = FLOOR - 10;
            if (!aim) drawMusket(ctx, id, x + 4, fy, 56, true, false);
            drawSide(ctx, id, x + 4, fy, 56, aim ? SF.attack : SF.idle, true);
            drawBand(ctx, 1 - this.me, x + 4, fy, 56, true);
            if (aim) drawMusket(ctx, id, x + 4, fy, 56, true, true);
            ctx.restore();
            break;
          }
          // 벽 아래 총구멍 + 적 (총알은 이 높이로 날아온다)
          ctx.fillStyle = '#3A2A1C';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          roundRect(ctx, x - 30, FLOOR - 84, 60, 84, 26);
          ctx.fill();
          ctx.stroke();
          ctx.save();
          roundRect(ctx, x - 30, FLOOR - 84, 60, 84, 26);
          ctx.clip();
          const id = this.enemyZodiac(o.id);
          const aim = o.t < 14;
          // 겨누지 않을 때는 등에 멘 총이라 몸보다 먼저 (전투 병사와 같은 순서)
          if (!aim) drawMusket(ctx, id, x + 6, FLOOR + 4, 60, true, false);
          drawSide(ctx, id, x + 6, FLOOR + 4, 60, aim ? SF.attack : SF.idle, true);
          drawBand(ctx, 1 - this.me, x + 6, FLOOR + 4, 60, true);
          if (aim) drawMusket(ctx, id, x + 6, FLOOR + 4, 60, true, true);
          ctx.restore();
          // 돌 테두리
          ctx.strokeStyle = '#B8A27A';
          ctx.lineWidth = 4;
          roundRect(ctx, x - 33, FLOOR - 87, 66, 87, 28);
          ctx.stroke();
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2;
          roundRect(ctx, x - 35, FLOOR - 89, 70, 89, 30);
          ctx.stroke();
          break;
        }
        case 'bullet': {
          const y = FLOOR - ACT.fort.bulletH;
          const tr = img(propUrl('tracer'));
          if (tr) {
            // 왼쪽으로 날아오는 총알 (그림은 오른쪽 보기 → 뒤집기)
            ctx.save();
            ctx.translate(x, y - 4);
            ctx.scale(-1, 1);
            ctx.drawImage(tr, -34, -7, 44, (44 * 52) / 167);
            ctx.restore();
            break;
          }
          ctx.fillStyle = '#FFE066';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(x, y - 4, 9, 4, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,240,150,.7)';
          ctx.beginPath();
          ctx.moveTo(x + 10, y - 4);
          ctx.lineTo(x + 34, y - 4);
          ctx.stroke();
          break;
        }
        case 'barrel': {
          const r = 18;
          const im = img(propUrl('barrel'));
          ctx.save();
          ctx.translate(x, FLOOR - r - 2);
          ctx.rotate(-o.x / FP / r);
          if (im) {
            // 세워 둔 통 그림을 가운데 기준으로 돌린다 (굴러오는 통)
            const bh = 2 * r + 6;
            ctx.drawImage(im, (-bh * 124) / 149 / 2, -bh / 2, (bh * 124) / 149, bh);
          } else {
            ctx.fillStyle = '#B97A45';
            ctx.strokeStyle = INK;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-r, 0);
            ctx.lineTo(r, 0);
            ctx.moveTo(0, -r);
            ctx.lineTo(0, r);
            ctx.stroke();
          }
          ctx.restore();
          break;
        }
        case 'dog': {
          const dead = !o.alive;
          ctx.save();
          if (dead) {
            ctx.globalAlpha = 1 - (this.time - killedAt!) / 0.6;
            ctx.translate(x, FLOOR - 20 - (this.time - killedAt!) * 120);
            ctx.rotate((this.time - killedAt!) * 8);
            ctx.translate(-x, -(FLOOR - 20));
          }
          drawSide(ctx, 'dog', x, FLOOR, 48, dead ? SF.hurt : o.on ? RUN[Math.floor(this.time * 12) % 4] : SF.idle, true);
          ctx.restore();
          break;
        }
        case 'bomb': {
          const ball = img(propUrl('ball'));
          const lit = o.on && Math.floor(this.time * (o.t < 30 ? 14 : 6)) % 2 === 0;
          if (ball) ctx.drawImage(ball, x - 17, FLOOR - 34, 34, 34);
          else {
            ctx.fillStyle = '#2A2A33';
            ctx.strokeStyle = INK;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(x, FLOOR - 16, 16, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          if (lit) {
            ctx.fillStyle = 'rgba(255,77,109,.55)';
            ctx.beginPath();
            ctx.arc(x, FLOOR - 17, 16, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.strokeStyle = '#8A6A4A';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(x + 6, FLOOR - 31);
          ctx.quadraticCurveTo(x + 14, FLOOR - 42, x + 8, FLOOR - 46);
          ctx.stroke();
          if (o.on) {
            ctx.fillStyle = '#FFD34D';
            ctx.beginPath();
            ctx.arc(x + 8, FLOOR - 47, 4 + Math.sin(this.time * 30) * 2, 0, Math.PI * 2);
            ctx.fill();
            // 터지는 범위
            ctx.strokeStyle = 'rgba(255,77,109,.5)';
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.ellipse(x, FLOOR - 2, ACT.fort.bombR, 8, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          break;
        }
      }
    }
    this.booms(FLOOR);
    this.player(FLOOR);
  }

  /** 목표 깃대 (SpriteCook 흰 깃발을 내 진영 색으로 물들임). (x, y) = 받침 아래 가운데, h = 높이 */
  private goalFlag(x: number, y: number, h: number): void {
    const ctx = this.ctx;
    const im = tintedFlag(this.me);
    if (im) {
      const k = h / 170;
      ctx.drawImage(im, x - 29 * k, y - h, 122 * k, h);
      return;
    }
    ctx.fillStyle = '#8A5A33';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.fillRect(x - 4, y - h, 8, h);
    ctx.strokeRect(x - 4, y - h, 8, h);
    drawFlag(ctx, this.me, x, y - h * 0.47, h * 0.27, Math.sin(this.time * 4));
  }

  /** 열차 지붕 높이 (화면 y): 차 그림의 윗선을 따라간다 (계산의 지붕은 평평 — 그리기만) */
  private roofAt(fx: number): number {
    const a = this.a;
    const n = a.cars.length;
    for (let i = 0; i < n; i++) {
      const [s, e] = a.cars[i];
      if (fx < s - 4 * FP || fx > e + 4 * FP) continue;
      const car = carKind(i, n);
      const im = img(propUrl(car));
      if (!im) return RAIL - CAR_FALLBACK;
      const prof = PROFILE[car];
      const iw = prof.length * 8;
      const cx = (s + e) / 2 / FP;
      const lx = (fx / FP - cx) / TS + iw / 2;
      const j = Math.max(0, Math.min(prof.length - 1, lx / 8));
      const j0 = Math.floor(j);
      const j1 = Math.min(prof.length - 1, j0 + 1);
      const top = prof[j0] + (prof[j1] - prof[j0]) * (j - j0);
      return RAIL - top * TS;
    }
    return RAIL - PROFILE['train-passenger'][30] * TS;
  }

  private drawTrain(): void {
    const ctx = this.ctx;
    // 흐르는 배경 (지역 배경 r07, 열차가 달린다)
    const run = this.run;
    drawBackdrop(ctx, 'train', RAIL - 6, H, run * 0.3, this.X0, this.X1);
    // 자갈 · 침목 · 레일 (빠르게): SpriteCook 선로 타일 (레일 윗면 = 바퀴 바닥), 없으면 코드
    const track = img(propUrl('track'));
    if (track) {
      const k = 0.5;
      const tw = ART.track.w * k;
      ctx.fillStyle = '#B49A72';
      ctx.fillRect(this.X0, RAIL + 8, this.X1 - this.X0, 14);
      for (let x = this.X0 - (((run % tw) + tw) % tw); x < this.X1; x += tw) ctx.drawImage(track, x, RAIL - ART.track.rail * k, tw + 0.5, ART.track.h * k);
    } else this.codeTrack(run);
    this.groundPath(run);
    this.cars();
  }

  /** 선로 그림이 없을 때: 코드 자갈 · 침목 · 레일 */
  private codeTrack(run: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#B49A72';
    ctx.fillRect(this.X0, RAIL - 4, this.X1 - this.X0, 18);
    ctx.fillStyle = '#6B4A2F';
    for (let x = this.X0 - (run % 50); x < this.X1; x += 50) ctx.fillRect(x, RAIL + 2, 30, 8);
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(this.X0, RAIL);
    ctx.lineTo(this.X1, RAIL);
    ctx.stroke();
  }

  /** 객차 · 사다리 · 목표 깃발 · 장애물 · 내 병사 */
  private cars(): void {
    const ctx = this.ctx;
    const a = this.a;
    // 객차: 뒤 = 돈자루 화차, 가운데 = 객차, 맨 앞 = 기관차 (SpriteCook, 바퀴 바닥 = 레일)
    const n = a.cars.length;
    a.cars.forEach(([s, e], i) => {
      const x0 = this.sx(s);
      const x1 = this.sx(e);
      if (x1 < this.X0 - 60 || x0 > this.X1 + 60) return;
      const kind = carKind(i, n);
      const im = img(propUrl(kind));
      const loco = kind === 'train-loco';
      const shake = Math.sin(this.time * 22 + i * 1.7) * 0.6;
      // 이음새
      if (i < n - 1) {
        const nx = this.sx(a.cars[i + 1][0]);
        ctx.strokeStyle = '#3A3A44';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x1 - 4, RAIL - 34 * TS * 2);
        ctx.lineTo(nx + 4, RAIL - 34 * TS * 2);
        ctx.stroke();
      }
      if (im) {
        const w = im.naturalWidth * TS;
        const hgt = im.naturalHeight * TS;
        ctx.drawImage(im, (x0 + x1) / 2 - w / 2, RAIL - hgt + shake, w, hgt);
        if (loco) {
          // 굴뚝 연기
          const chimX = (x0 + x1) / 2 - w / 2 + 380 * TS;
          const chimY = RAIL - 302 * TS;
          const steam = img(propUrl('steam'));
          for (let k = 0; k < 4; k++) {
            const t = (this.time * 1.5 + k / 4) % 1;
            if (steam) {
              // SpriteCook 김 (커지며 뒤로 흘러 사라진다)
              const sw = 22 + t * 34;
              const sh = (sw * steam.naturalHeight) / steam.naturalWidth;
              ctx.save();
              ctx.globalAlpha *= 0.95 * (1 - t);
              ctx.drawImage(steam, chimX - t * 120 - sw / 2, chimY - 4 - t * 50 - sh * 0.8, sw, sh);
              ctx.restore();
              continue;
            }
            ctx.fillStyle = `rgba(240,240,240,${0.8 * (1 - t)})`;
            ctx.beginPath();
            ctx.arc(chimX - t * 120, chimY - 8 - t * 50, 10 + t * 16, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        // 적 진영 깃발 (기관차 앞 · 화차 뒤)
        // 열차 지키기는 내 열차
        if (loco) drawFlag(ctx, this.trainSide, x1 - 6, RAIL - 120 * TS, 18, Math.sin(this.time * 6), false);
        if (i === 0) drawFlag(ctx, this.trainSide, x0 + 6, RAIL - 150 * TS, 18, Math.sin(this.time * 6 + 1), true);
        return;
      }
      this.codeCar(x0, x1, loco, i);
    });
    if (a.phase !== 'run') this.ladders();
    if (a.cfg.kind === 'traindef') this.defLadders();
    // 기관차 위 목표 깃발
    const gx = this.sx(a.goal);
    if (gx > this.X0 - 60 && gx < this.X1 + 60) drawFlag(ctx, this.me, gx, this.roofAt(a.goal), 30, Math.sin(this.time * 5));
    // 내 발밑 지붕 (그리기만): 칸마다 높이가 달라 부드럽게 따라간다
    // 땅에 있을 때는 지붕에 오를 자리 (객차 뒤끝 + 16) 의 높이
    const want = this.roofAt(a.phase === 'run' ? a.x : a.boardCar >= 0 ? a.cars[a.boardCar][0] + 16 * FP : a.x);
    this.vroof = Number.isNaN(this.vroof) || a.phase !== 'run' ? want : this.vroof + (want - this.vroof) * Math.min(1, this.dt * 16);
    // 장애물
    for (const o of a.obs) {
      const killedAt = this.kills.get(o.id);
      if (!o.alive && (killedAt === undefined || this.time - killedAt > 0.8)) continue;
      const x = this.sx(o.x);
      if (x < this.X0 - 120 || x > this.X1 + 120) continue;
      if (o.k === 'raider') {
        this.raider(o.id, o.x, o.on, o.t, o.alive, killedAt, !!o.dk);
      } else if (o.k === 'enemy') {
        const ry = this.roofAt(o.x);
        ctx.save();
        if (!o.alive) {
          const k = this.time - killedAt!;
          ctx.globalAlpha = Math.max(0, 1 - k / 0.8);
          ctx.translate(x, ry + k * k * 600);
          ctx.rotate(k * 6);
          ctx.translate(-x, -ry);
        }
        const id = this.enemyZodiac(o.id);
        // 신호 다리 밑에서 엎드림 = 내 병사 엎드리기와 같은 칸(run4)을 조금 작게
        const dk = o.alive && !!o.dk;
        const eh = dk ? 48 : 60;
        drawSide(ctx, id, x, ry, eh, !o.alive ? SF.hurt : dk ? SF.run4 : o.on ? RUN[Math.floor(this.time * 8 + o.id) % 4] : SF.idle, true);
        drawBand(ctx, 1 - this.me, x, ry + (dk ? 8 : 0), eh, true);
        ctx.restore();
      } else if (o.k === 'beam' && o.on) {
        // 신호 다리: 기둥 두 개 + 가로 들보 (아래 끝 = 내 발밑 지붕에서 beamLow 위)
        const bottom = this.vroof - ACT.train.beamLow;
        const sig = img(propUrl('signal'));
        if (sig) {
          // SpriteCook 신호 기둥: 등 머리(위) + 줄무늬 기둥(길이만큼 되풀이) + 받침(아래 끝 = 숙여야 하는 높이)
          const S = ART.signal;
          const k = 0.6;
          const w = S.w * k;
          const headH = S.head * k;
          const baseH = (S.h - S.base) * k;
          const poleSrc = S.pole[1] - S.pole[0];
          const poleH = poleSrc * k;
          const top = 40;
          const y1 = bottom - baseH;
          ctx.save();
          ctx.beginPath();
          ctx.rect(x - w / 2, top + headH - 1, w, Math.max(0, y1 - top - headH + 2));
          ctx.clip();
          for (let y = top + headH - 1; y < y1 + 1; y += poleH - 1) ctx.drawImage(sig, 0, S.pole[0], S.w, poleSrc, x - w / 2, y, w, poleH);
          ctx.restore();
          ctx.drawImage(sig, 0, 0, S.w, S.head, x - w / 2, top, w, headH);
          ctx.drawImage(sig, 0, S.base, S.w, S.h - S.base, x - w / 2, y1, w, baseH);
          continue;
        }
        ctx.fillStyle = '#5A6070';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.fillRect(x - 14, 40, 28, bottom - 40);
        ctx.strokeRect(x - 14, 40, 28, bottom - 40);
        ctx.fillStyle = '#FFD34D';
        for (let y = 50; y < bottom - 10; y += 24) ctx.fillRect(x - 14, y, 28, 10);
        ctx.fillStyle = '#FF4D6D';
        ctx.beginPath();
        ctx.arc(x, 30, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    if (a.phase === 'board') {
      this.player(GROUND);
      this.boardHint();
    } else if (a.phase === 'climb') {
      // 잡은 높이에서 지붕까지 기어오른다
      const k = 1 - Math.max(0, a.climbT - 1) / ACT.train.board.climb;
      const from = GROUND - a.y / FP;
      this.player(from + (this.vroof - from) * k * k * (3 - 2 * k), 0);
    } else this.player(this.vroof);
  }

  /** 선로 앞 흙길 (올라타기 때 병사가 달리는 땅) + 땅과 같이 흐르는 풀 · 돌 */
  private groundPath(run: number): void {
    const ctx = this.ctx;
    const dirt = img(propUrl('dirt'));
    const tuft = img(propUrl('tuft4'));
    const peb = img(propUrl('pebbles'));
    if (dirt && tuft && peb) {
      // SpriteCook 흙길 (좌우로 이어짐, 병사 발 = 밝은 윗면) + 땅과 같이 흐르는 풀 · 돌
      const top = RAIL + 20;
      const k = (this.Y1 - top + 6) / ART.dirt.h;
      const tw = ART.dirt.w * k;
      for (let x = this.X0 - (((run % tw) + tw) % tw); x < this.X1; x += tw) ctx.drawImage(dirt, x, top, tw + 0.5, ART.dirt.h * k);
      const gap = 90;
      const from = Math.floor((run + this.X0) / gap) - 1;
      for (let i = from; i * gap - run < this.X1 + gap; i++) {
        const x = i * gap - run;
        const h = ((i % 3) + 3) % 3;
        if (h === 0) ctx.drawImage(tuft, x, top - 12, 24, (24 * tuft.naturalHeight) / tuft.naturalWidth);
        else if (h === 1) ctx.drawImage(peb, x + 20, GROUND + 14, 20, (20 * peb.naturalHeight) / peb.naturalWidth);
      }
      return;
    }
    ctx.fillStyle = '#C9A877';
    ctx.fillRect(this.X0, RAIL + 14, this.X1 - this.X0, this.Y1 - RAIL - 14);
    ctx.fillStyle = '#A9875A';
    ctx.fillRect(this.X0, GROUND + 6, this.X1 - this.X0, this.Y1 - GROUND - 6);
    ctx.strokeStyle = 'rgba(42,26,16,.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(this.X0, RAIL + 14);
    ctx.lineTo(this.X1, RAIL + 14);
    ctx.stroke();
    const step = 90;
    const first = Math.floor((run + this.X0) / step) - 1;
    for (let i = first; i * step - run < this.X1 + step; i++) {
      const x = i * step - run;
      const h = ((i % 3) + 3) % 3;
      if (h === 0) {
        ctx.fillStyle = '#6FA24A';
        ctx.beginPath();
        ctx.moveTo(x, RAIL + 32);
        ctx.lineTo(x + 6, RAIL + 20);
        ctx.lineTo(x + 10, RAIL + 32);
        ctx.lineTo(x + 15, RAIL + 22);
        ctx.lineTo(x + 18, RAIL + 32);
        ctx.fill();
      } else if (h === 1) {
        ctx.fillStyle = '#8E7A62';
        ctx.beginPath();
        ctx.ellipse(x + 30, GROUND + 18, 9, 5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** 객차 뒤끝 사다리 (코드). 폭 = 잡는 칸 (앞 객차일수록 좁다), 가까우면 금빛 · 칸 안이면 더 밝게 */
  private ladders(): void {
    const ctx = this.ctx;
    const a = this.a;
    for (let i = 0; i < a.cars.length - 1; i++) {
      const z = grabZone(a, i)!;
      const x0 = this.sx(z[0]);
      const x1 = Math.max(x0 + 3, this.sx(z[1]));
      if (x1 < this.X0 - 20 || x0 > this.X1 + 20) continue;
      const top = this.roofAt(a.cars[i][0] + 12 * FP) + 4;
      const bot = RAIL - 26;
      const board = a.phase === 'board';
      const near = board && a.x >= z[0] - 40 * FP && a.x <= z[1] + 40 * FP;
      const inZone = board && a.x >= z[0] && a.x <= z[1];
      if (near) {
        ctx.fillStyle = inZone ? 'rgba(255,224,102,.6)' : 'rgba(255,224,102,.28)';
        roundRect(ctx, x0 - 6, top - 6, x1 - x0 + 12, bot - top + 12, 6);
        ctx.fill();
      }
      const lad = img(propUrl('ladder'));
      if (lad) {
        // SpriteCook 사다리: 잡는 칸 가운데에 (폭은 잡는 칸을 따르되 너무 가늘거나 넓지 않게), 갈고리가 지붕 위로
        const lw = Math.max(16, Math.min(34, x1 - x0));
        const lt = top - 12;
        ctx.drawImage(lad, (x0 + x1) / 2 - lw / 2, lt, lw, bot + 4 - lt);
        if (inZone) {
          ctx.strokeStyle = '#FFE066';
          ctx.lineWidth = 3;
          roundRect(ctx, x0 - 6, top - 6, x1 - x0 + 12, bot - top + 12, 6);
          ctx.stroke();
        }
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(x0, top);
      ctx.lineTo(x0, bot);
      ctx.moveTo(x1, top);
      ctx.lineTo(x1, bot);
      for (let y = bot - 4; y > top + 4; y -= 13) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = inZone ? '#FFE066' : '#D9B36A';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // 지붕 위 손잡이
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x0 + 4, top - 4, 6, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
    }
  }

  /** 올라타기 도움말 (캔버스 위쪽, 깜빡임) */
  private boardHint(): void {
    if (this.ended || this.time % 1.6 > 1.25) return;
    const ctx = this.ctx;
    const t = '▶ 나란히 달리다 사다리가 오면 점프!';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(t).width + 32;
    ctx.fillStyle = 'rgba(255,248,231,.9)';
    // 위 띠(목표 글 · 진행 막대, DOM)와 겹치지 않게 조금 아래 (낮은 가로 화면 기준)
    roundRect(ctx, W / 2 - w / 2, 150, w, 40, 20);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.fillText(t, W / 2, 171);
  }

  /** 열차 그림이 없을 때: 코드 객차 · 기관차 */
  private codeCar(x0: number, x1: number, loco: boolean, i: number): void {
    const ctx = this.ctx;
    const top = RAIL - CAR_FALLBACK;
    ctx.fillStyle = loco ? '#3A3A44' : i % 2 ? '#B9482E' : '#8A3A28';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    roundRect(ctx, x0, top + 6, x1 - x0, 100, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = loco ? '#2A2A33' : '#6B2A1E';
    ctx.fillRect(x0 - 4, top, x1 - x0 + 8, 10);
    ctx.strokeRect(x0 - 4, top, x1 - x0 + 8, 10);
    if (!loco) {
      ctx.fillStyle = '#FFF4C2';
      for (let wx = x0 + 22; wx < x1 - 40; wx += 56) {
        ctx.fillRect(wx, top + 28, 34, 30);
        ctx.strokeRect(wx, top + 28, 34, 30);
      }
      ctx.fillStyle = TEAM[this.trainSide];
      ctx.fillRect(x0, top + 72, x1 - x0, 8);
    } else {
      ctx.fillStyle = TEAM_DARK[this.trainSide];
      ctx.beginPath();
      ctx.arc(x0 + 60, top + 52, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#2A2A33';
    for (const wx of [x0 + 30, x0 + 70, x1 - 70, x1 - 30]) {
      ctx.beginPath();
      ctx.arc(wx, RAIL - 12, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  /** 열차 주인 진영 (습격 = 적 열차, 지키기 = 내 열차) */
  private get trainSide(): number {
    return this.a.cfg.kind === 'traindef' ? this.me : 1 - this.me;
  }

  /** 열차 지키기: 객차 뒤끝마다 사다리 (적이 여기로 올라온다, 기어오르는 중이면 빨갛게) */
  private defLadders(): void {
    const ctx = this.ctx;
    const a = this.a;
    const lad = img(propUrl('ladder'));
    for (let i = 0; i < a.cars.length - 1; i++) {
      const lx = this.sx(a.cars[i][0] + 10 * FP);
      if (lx < this.X0 - 30 || lx > this.X1 + 30) continue;
      const top = this.roofAt(a.cars[i][0] + 12 * FP) + 4;
      const bot = RAIL - 26;
      const busy = a.obs.some((o) => o.alive && o.k === 'raider' && !o.on && o.x === a.cars[i][0] + 10 * FP);
      if (busy) {
        ctx.fillStyle = 'rgba(255,77,109,.35)';
        roundRect(ctx, lx - 16, top - 10, 32, bot - top + 14, 6);
        ctx.fill();
      }
      if (lad) {
        ctx.drawImage(lad, lx - 11, top - 12, 22, bot + 4 - top + 12);
        continue;
      }
      ctx.strokeStyle = '#D9B36A';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(lx - 8, top);
      ctx.lineTo(lx - 8, bot);
      ctx.moveTo(lx + 8, top);
      ctx.lineTo(lx + 8, bot);
      for (let y = bot - 4; y > top + 4; y -= 13) {
        ctx.moveTo(lx - 8, y);
        ctx.lineTo(lx + 8, y);
      }
      ctx.stroke();
    }
  }

  /** 열차 지키기: 기어오르는 적 (사다리에서 올라옴) · 기관차 쪽(오른쪽)으로 달리는 적 (객차 사이는 뛰어넘음) */
  private raider(id: number, fx: number, on: boolean, t: number, alive: boolean, killedAt: number | undefined, duck = false): void {
    const ctx = this.ctx;
    const a = this.a;
    const x = this.sx(fx);
    let ry = this.roofAt(fx);
    let frame: number = on ? RUN[Math.floor(this.time * 8 + id) % 4] : SF.hang;
    if (!on) {
      // 기어오르는 중: 지붕 아래에서 위로
      const k = Math.max(0, t) / DEF.traindef.climb;
      ry += k * 56;
    } else if (!a.cars.some(([s, e]) => fx >= s && fx <= e)) {
      // 객차 사이: 뛰어넘는 포물선
      const i = a.cars.findIndex(([, e], j) => j < a.cars.length - 1 && fx > e && fx < a.cars[j + 1][0]);
      if (i >= 0) {
        const g0 = a.cars[i][1];
        const g1 = a.cars[i + 1][0];
        const k = (fx - g0) / (g1 - g0);
        ry -= 4 * k * (1 - k) * 34;
        frame = k < 0.5 ? SF.jumpUp : SF.jumpDown;
      }
    }
    ctx.save();
    if (!alive && killedAt !== undefined) {
      const k = this.time - killedAt;
      ctx.globalAlpha = Math.max(0, 1 - k / 0.8);
      ctx.translate(x, ry + k * k * 600);
      ctx.rotate(-k * 6);
      ctx.translate(-x, -ry);
      frame = SF.hurt;
    }
    const zid = this.enemyZodiac(id);
    if (!on && alive) {
      // 지붕 아래 몸은 객차에 가린다
      ctx.beginPath();
      ctx.rect(x - 60, 0, 120, this.roofAt(fx) + 2);
      ctx.clip();
    }
    // 신호 다리 밑에서 엎드림 (내 병사 엎드리기와 같은 칸)
    const dk = duck && alive && on;
    if (dk) frame = SF.run4;
    const eh = dk ? 48 : 60;
    drawSide(ctx, zid, x, ry, eh, frame, false);
    drawBand(ctx, 1 - this.me, x, ry + (dk ? 8 : 0), eh, false);
    ctx.restore();
  }

  // ---------------------------------------------------------------- 요새 지키기

  /** 벽 위 높이 h (FP, 0 = 땅 ~ climb = 꼭대기) → 화면 y */
  private climbY(h: number): number {
    return DGROUND - ((h / FP) * (DGROUND - WALK)) / DEF.fortdef.climb;
  }

  private drawFortDef(): void {
    const ctx = this.ctx;
    const a = this.a;
    // 하늘 + 멀리 궁궐 (벽 뒤)
    drawBackdrop(ctx, 'fort', WALK + 40, 360, this.cam * 0.25, this.X0, this.X1, ['#9FD6FF', '#FFE9B8']);
    // 벽 위 길 (윗면)
    ctx.fillStyle = '#B8A27A';
    ctx.fillRect(this.X0, WALK - 6, this.X1 - this.X0, 12);
    // 성벽 바깥면: 돌벽 타일 두 줄, 윗줄 다섯 칸마다 총구멍
    const wall = img(propUrl('wall'));
    const slit = img(propUrl('wall-slit'));
    const rowH = (DGROUND - WALK) / 2;
    if (wall) {
      const tw = (136 * rowH) / 151;
      for (let r = 0; r < 2; r++) {
        this.tiles(tw, (i, x) => {
          const t = r === 0 && slit && ((i % 5) + 5) % 5 === 2 ? slit : wall;
          ctx.drawImage(t, x, WALK + r * rowH, tw + 0.6, rowH + (r === 0 ? 1 : 0));
        });
      }
    } else {
      ctx.fillStyle = '#C9B48E';
      ctx.fillRect(this.X0, WALK, this.X1 - this.X0, DGROUND - WALK);
      ctx.strokeStyle = 'rgba(42,26,16,.35)';
      ctx.lineWidth = 2;
      for (let r = 0; r * 32 < DGROUND - WALK; r++) {
        const y = WALK + r * 32;
        ctx.beginPath();
        ctx.moveTo(this.X0, y);
        ctx.lineTo(this.X1, y);
        ctx.stroke();
        for (let x = this.X0 - (r % 2 ? 32 : 0); x < this.X1; x += 64) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + 32);
          ctx.stroke();
        }
      }
    }
    // 남은 통 (벽 위 왼쪽 끝에 쌓아 둔 것)
    const barrel = img(propUrl('barrel'));
    for (let i = 0; i < a.barrels; i++) {
      const bx = this.sx(DEF.fortdef.left * FP) - 22 + (i % 2) * 22;
      const by = WALK - 34 - Math.floor(i / 2) * 30;
      if (barrel) ctx.drawImage(barrel, bx - 12, by, 25, 30);
      else {
        ctx.fillStyle = '#B97A45';
        ctx.fillRect(bx - 11, by, 22, 30);
      }
    }
    // 겨눈 곳 (빨간 표시: 쏠 때가 가까울수록 작아진다)
    for (const o of a.obs) {
      if (!o.alive || o.k !== 'aim') continue;
      const x = this.sx(o.x);
      const k = o.t / DEF.fortdef.aim;
      const r = DEF.fortdef.shotR + k * 30;
      ctx.strokeStyle = `rgba(255,77,109,${0.95 - k * 0.4})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(x, WALK - 4, r, 8 + k * 4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, WALK - 70);
      ctx.lineTo(x, WALK + 10);
      ctx.stroke();
    }
    // 내 병사 (벽 위) → 앞쪽 성가퀴가 다리를 가린다 (엎드리면 거의 숨는다)
    this.player(WALK);
    const bat = img(propUrl('battlement'));
    if (bat) {
      const bh = 40;
      const bw = (163 * bh) / 124;
      this.tiles(bw - 3, (_i, x) => ctx.drawImage(bat, x, WALK - bh + 14, bw, bh));
    } else {
      ctx.fillStyle = '#B8A27A';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      for (let x = this.X0 - (((this.cam % 80) + 80) % 80) - 80; x < this.X1 + 80; x += 80) {
        ctx.fillRect(x, WALK - 22, 44, 30);
        ctx.strokeRect(x, WALK - 22, 44, 30);
      }
    }
    // 땅 (성벽 아래)
    const dirt = img(propUrl('dirt'));
    if (dirt) {
      const k = (this.Y1 - DGROUND + 6) / ART.dirt.h;
      const tw = ART.dirt.w * k;
      this.tiles(tw, (_i, x) => ctx.drawImage(dirt, x, DGROUND - 6, tw + 0.5, ART.dirt.h * k));
    } else {
      ctx.fillStyle = '#A9875A';
      ctx.fillRect(this.X0, DGROUND, this.X1 - this.X0, this.Y1 - DGROUND);
    }
    // 사다리 (벽에 기댐, 위 끝이 성가퀴 위로)
    const lad = img(propUrl('ladder'));
    a.ladders.forEach((lx0) => {
      const lx = this.sx(lx0);
      const top = WALK - 26;
      const busy = a.obs.some((o) => o.alive && o.k === 'climber' && o.x === lx0);
      if (busy) {
        ctx.fillStyle = 'rgba(255,77,109,.22)';
        roundRect(ctx, lx - 22, top - 4, 44, DGROUND - top + 8, 8);
        ctx.fill();
      }
      if (lad) ctx.drawImage(lad, lx - 16, top, 32, DGROUND + 4 - top);
      else {
        ctx.strokeStyle = '#8A5A33';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(lx - 12, top);
        ctx.lineTo(lx - 12, DGROUND);
        ctx.moveTo(lx + 12, top);
        ctx.lineTo(lx + 12, DGROUND);
        for (let y = DGROUND - 8; y > top + 4; y -= 16) {
          ctx.moveTo(lx - 12, y);
          ctx.lineTo(lx + 12, y);
        }
        ctx.stroke();
      }
    });
    // 사다리 타는 적 · 굴러 내려가는 통
    const reachH = (DEF.fortdef.climb - DEF.fortdef.punchTop) * FP;
    for (const o of a.obs) {
      const killedAt = this.kills.get(o.id);
      const x = this.sx(o.x);
      if (o.k === 'climber') {
        if (!o.alive && (killedAt === undefined || this.time - killedAt > 0.8)) continue;
        const y = this.climbY(o.h!);
        ctx.save();
        let frame: number = Math.floor(this.time * 4 + o.id) % 2 ? SF.hang : SF.jumpUp;
        if (!o.alive) {
          // 떨어진다
          const k = this.time - killedAt!;
          ctx.globalAlpha = Math.max(0, 1 - k / 0.8);
          ctx.translate(x, y + k * k * 700);
          ctx.rotate((o.id % 2 ? 1 : -1) * k * 5);
          ctx.translate(-x, -y);
          frame = SF.hurt;
        }
        const id = this.enemyZodiac(o.id);
        drawSide(ctx, id, x, y + 26, 54, frame, o.id % 2 === 0);
        drawBand(ctx, 1 - this.me, x, y + 26, 54, o.id % 2 === 0);
        ctx.restore();
        if (o.alive && o.h! >= reachH) {
          // 주먹이 닿는 높이
          ctx.font = 'bold 22px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#FF4D6D';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          ctx.strokeText('!', x, y - 34);
          ctx.fillText('!', x, y - 34);
        }
      } else if (o.k === 'drop' && o.alive) {
        const y = this.climbY(o.h!) - 16;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(this.time * 9);
        if (barrel) ctx.drawImage(barrel, -15, -18, 30, 36);
        else {
          ctx.fillStyle = '#B97A45';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    // 땅의 적 사수 (겨누는 중이면 가까운 사수가 위로 겨눈다)
    const aims = a.obs.filter((o) => o.alive && o.k === 'aim').map((o) => this.sx(o.x));
    SHOOTERS.forEach((sx0, i) => {
      const sx = sx0;
      const aim = aims.some((ax) => SHOOTERS.reduce((m, v) => (Math.abs(v - ax) < Math.abs(m - ax) ? v : m), SHOOTERS[0]) === sx0);
      const id = this.enemyZodiac(i + 3);
      const flip = sx > W / 2;
      if (!aim) drawMusket(ctx, id, sx, SHOOT_Y, 58, flip, false);
      drawSide(ctx, id, sx, SHOOT_Y, 58, aim ? SF.attack : SF.idle, flip);
      drawBand(ctx, 1 - this.me, sx, SHOOT_Y, 58, flip);
      if (aim) drawMusket(ctx, id, sx, SHOOT_Y, 58, flip, true);
    });
    // 총알 자국
    this.shotFx = this.shotFx.filter((f) => this.time - f.t < 0.25);
    for (const f of this.shotFx) {
      const k = (this.time - f.t) / 0.25;
      ctx.strokeStyle = `rgba(255,240,150,${1 - k})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(f.from, SHOOT_Y - 32);
      ctx.lineTo(f.x - this.cam, WALK - 20);
      ctx.stroke();
    }
  }

  private booms(floor: number): void {
    const ctx = this.ctx;
    this.boomFx = this.boomFx.filter(b => this.time - b.t < 0.6);
    const boom = img(propUrl('boom'));
    for (const b of this.boomFx) {
      const k = (this.time - b.t) / 0.6;
      const x = b.x - this.cam;
      if (boom) {
        // SpriteCook 터짐 4칸
        const B = ART.boom;
        const i = Math.min(B.n - 1, Math.floor(k * B.n));
        const w = ACT.fort.bombR * (1.9 + k * 0.7);
        const hh = (w * B.h) / B.cell;
        ctx.save();
        ctx.globalAlpha *= i === B.n - 1 ? Math.max(0, (1 - k) * B.n) : 1;
        ctx.drawImage(boom, i * B.cell, 0, B.cell, B.h, x - w / 2, floor - 24 - hh / 2 - k * 8, w, hh);
        ctx.restore();
        continue;
      }
      ctx.fillStyle = `rgba(255,170,60,${0.9 * (1 - k)})`;
      ctx.beginPath();
      ctx.arc(x, floor - 20, ACT.fort.bombR * (0.5 + k * 0.6), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255,240,160,${1 - k})`;
      ctx.beginPath();
      ctx.arc(x, floor - 20, ACT.fort.bombR * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
