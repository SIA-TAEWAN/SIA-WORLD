/**
 * 요새 공격 · 열차 습격 화면: 병사 한 명 (내 장군). 1초 60틱 고정으로 stepAction, 틱마다 입력을 LogWriter 에 적는다.
 * 조종: 화면 버튼 ◀ ▶ · 점프 · 엎드리기 · 주먹 (손가락마다 따로), 키보드 ← → · Space/↑ 점프 · ↓ 엎드리기 · Z/X 주먹 · Esc 멈춤.
 * 요새: 돌벽 · 창문 사수 · 통 · 개 · 폭탄 · 깃발 (코드 그림). 열차: 흐르는 배경 · 객차 · 기관차 · 지붕 위 적 · 신호 다리 (코드 그림).
 */
import {
  ACT, A_DUCK, A_JUMP, A_LEFT, A_PUNCH, A_RIGHT, FP, LogWriter, SIDE_ZODIAC, TPS, createAction, stepAction,
  type ActionConfig, type ActionSim, type Side,
} from '../rules.ts';
import { H, INK, Pad, TEAM, TEAM_DARK, Ticker, W, beginFrame, drawBackdrop, sideExtra, drawBand, drawFlag, drawHero, fitCanvas, roundRect, type View } from './draw.ts';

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
const ROOF = 320;
const LEAD = 260;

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
    this.cam = this.a.x / FP - LEAD;
    const fort = cfg.kind === 'fort';
    $('aTitle').textContent = fort ? '🏰 요새 공격' : '🚂 열차 습격';
    $('aGoal').textContent = fort ? '깃발까지 달려요!' : '맨 앞 기관차까지!';
    this.banner(fort ? '요새 공격! 깃발까지 달려요' : '열차 습격! 기관차까지 가요');
    hooks.sfx(fort ? 'survBossWarn' : 'raceReady');
    this.ticker.start();
  }

  resize = (): void => {
    this.view = fitCanvas(this.cv);
  };

  private banner(t: string, cls = ''): void {
    const el = $('aBanner');
    el.textContent = t;
    el.className = `banner on ${cls}`;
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
        case 'shot': this.hooks.sfx('survShot', { volume: 0.4 }); break;
        case 'boom': this.boomFx.push({ x: e.x, t: this.time }); this.hooks.sfx('tankBoom'); break;
        case 'fall': this.hooks.sfx('mud'); this.hooks.vibe(60); break;
        case 'end': break;
      }
    }
    if (a.result) {
      this.ended = true;
      this.ticker.running = false;
      const win = a.result === 'win';
      const fort = a.cfg.kind === 'fort';
      this.banner(win ? (fort ? '요새를 차지했어요!' : '열차를 세웠어요!') : '시간이 다 됐어요…', win ? 'win' : 'lose');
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
    const want = this.a.x / FP - LEAD;
    this.cam += (want - this.cam) * Math.min(1, dt * 8);
    this.draw();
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
    const start = a.cfg.kind === 'train' ? ACT.train.start * FP : 40 * FP;
    const k = Math.max(0, Math.min(1, (a.x - start) / (a.goal - start)));
    $('aProgFill').style.width = `${(k * 100).toFixed(1)}%`;
  }

  // ---------------------------------------------------------------- 그리기

  private draw(): void {
    const ctx = this.ctx;
    beginFrame(ctx, this.view);
    const ex = sideExtra(this.view);
    this.X0 = -ex;
    this.X1 = W + ex;
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.X0, 0, this.X1 - this.X0, H);
    ctx.clip();
    if (this.a.cfg.kind === 'fort') this.drawFort();
    else this.drawTrain();
    ctx.restore();
  }

  private X0 = 0;
  private X1 = W;
  private sx = (fpx: number) => fpx / FP - this.cam;

  private player(baseY: number): void {
    const a = this.a;
    const ctx = this.ctx;
    const x = this.sx(a.x);
    const y = baseY - a.y / FP;
    const h = 64;
    const blink = a.stunT > 0 && Math.floor(this.time * 16) % 2 === 0;
    let col = 0;
    if (a.duck) col = 4;
    else if (a.punchT > 0) col = 3;
    else if (a.y > 0) col = 1;
    else if (this.pad.on('R') || this.pad.on('L')) col = Math.floor(this.time * 10) % 3;
    const back = this.pad.on('L') && !this.pad.on('R');
    ctx.fillStyle = 'rgba(42,26,16,.25)';
    ctx.beginPath();
    ctx.ellipse(x, baseY, 18, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    drawHero(ctx, this.general, x, y + (a.duck ? 6 : 0), a.duck ? h * 0.85 : h, 1, col, back, blink ? 0.4 : 1);
    if (!a.duck) drawBand(ctx, this.me, x, y, h, back);
    if (a.punchT > 0 && ACT.punch.total - a.punchT <= ACT.punch.from + 4) {
      ctx.fillStyle = '#FFE066';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + 30, y - 34, 8, 0, Math.PI * 2);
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

  private drawFort(): void {
    const ctx = this.ctx;
    const a = this.a;
    // 하늘 + 멀리 성
    drawBackdrop(ctx, 'fort', 200, 0, ['#9FD6FF', '#FFE9B8'], this.X0, this.X1);
    ctx.fillStyle = 'rgba(42,26,16,.25)';
    ctx.fillRect(this.X0, 0, this.X1 - this.X0, 200);
    // 돌벽 (카메라의 절반 속도로 흐름)
    const wallTop = 150;
    ctx.fillStyle = '#C9B48E';
    ctx.fillRect(this.X0, wallTop, this.X1 - this.X0, FLOOR - wallTop);
    ctx.strokeStyle = 'rgba(42,26,16,.35)';
    ctx.lineWidth = 2;
    const bw = 64;
    const bh = 32;
    const off = (this.cam * 0.999) % bw;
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
    // 성가퀴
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
    // 바닥
    ctx.fillStyle = '#8A6A4A';
    ctx.fillRect(this.X0, FLOOR, this.X1 - this.X0, H - FLOOR);
    ctx.fillStyle = '#A88560';
    for (let x = this.X0 - (this.cam % 40) - 40; x < this.X1; x += 40) ctx.fillRect(x, FLOOR + 6, 30, 8);
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.moveTo(this.X0, FLOOR);
    ctx.lineTo(this.X1, FLOOR);
    ctx.stroke();
    // 깃발 (목표)
    const gx = this.sx(a.goal);
    if (gx > this.X0 - 60 && gx < this.X1 + 60) {
      ctx.fillStyle = '#8A5A33';
      ctx.fillRect(gx - 4, FLOOR - 150, 8, 150);
      ctx.strokeRect(gx - 4, FLOOR - 150, 8, 150);
      drawFlag(ctx, this.me, gx, FLOOR - 70, 40, Math.sin(this.time * 4));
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
          drawHero(ctx, this.enemyZodiac(o.id), x + 6, FLOOR + 4, 60, 1, o.t < 14 ? 3 : 0, true);
          drawBand(ctx, 1 - this.me, x + 6, FLOOR + 4, 60, true);
          ctx.restore();
          break;
        }
        case 'bullet': {
          const y = FLOOR - ACT.fort.bulletH;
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
          ctx.save();
          ctx.translate(x, FLOOR - r);
          ctx.rotate(-o.x / FP / r);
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
          drawHero(ctx, 'dog', x, FLOOR, 48, 1, o.on ? Math.floor(this.time * 12) % 3 : 0, true);
          ctx.restore();
          break;
        }
        case 'bomb': {
          ctx.fillStyle = '#2A2A33';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          const lit = o.on && Math.floor(this.time * (o.t < 30 ? 14 : 6)) % 2 === 0;
          ctx.beginPath();
          ctx.arc(x, FLOOR - 16, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          if (lit) {
            ctx.fillStyle = 'rgba(255,77,109,.6)';
            ctx.beginPath();
            ctx.arc(x, FLOOR - 16, 16, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.strokeStyle = '#8A6A4A';
          ctx.beginPath();
          ctx.moveTo(x + 6, FLOOR - 30);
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

  private drawTrain(): void {
    const ctx = this.ctx;
    const a = this.a;
    // 흐르는 배경 (열차가 달린다)
    const run = this.time * 260;
    drawBackdrop(ctx, 'sky', 300, run * 0.15, undefined, this.X0, this.X1);
    // 먼 언덕
    ctx.fillStyle = '#7CC08A';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(this.X0, 310);
    for (let x = this.X0; x <= this.X1 + 20; x += 20) ctx.lineTo(x, 270 + Math.sin((x + run * 0.4) / 90) * 18);
    ctx.lineTo(this.X1, 310);
    ctx.closePath();
    ctx.fill();
    // 땅 (빠르게)
    ctx.fillStyle = '#C9A56A';
    ctx.fillRect(this.X0, 440, this.X1 - this.X0, H - 440);
    ctx.fillStyle = '#8FC56A';
    ctx.fillRect(this.X0, 300, this.X1 - this.X0, 140);
    ctx.fillStyle = '#6B4A2F';
    for (let x = this.X0 - (run % 50); x < this.X1; x += 50) ctx.fillRect(x, 438, 30, 8);
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(this.X0, 434);
    ctx.lineTo(this.X1, 434);
    ctx.stroke();
    // 객차
    const n = a.cars.length;
    a.cars.forEach(([s, e], i) => {
      const x0 = this.sx(s);
      const x1 = this.sx(e);
      if (x1 < this.X0 - 40 || x0 > this.X1 + 40) return;
      const loco = i === n - 1;
      ctx.fillStyle = loco ? '#3A3A44' : i % 2 ? '#B9482E' : '#8A3A28';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      roundRect(ctx, x0, ROOF, x1 - x0, 100, 8);
      ctx.fill();
      ctx.stroke();
      // 지붕
      ctx.fillStyle = loco ? '#2A2A33' : '#6B2A1E';
      ctx.fillRect(x0 - 4, ROOF - 6, x1 - x0 + 8, 10);
      ctx.strokeRect(x0 - 4, ROOF - 6, x1 - x0 + 8, 10);
      if (!loco) {
        ctx.fillStyle = '#FFF4C2';
        for (let wx = x0 + 22; wx < x1 - 40; wx += 56) {
          ctx.fillRect(wx, ROOF + 22, 34, 30);
          ctx.strokeRect(wx, ROOF + 22, 34, 30);
        }
        ctx.fillStyle = TEAM[1 - this.me];
        ctx.fillRect(x0, ROOF + 66, x1 - x0, 8);
      } else {
        // 기관차: 굴뚝 + 연기 + 진영 표시
        ctx.fillStyle = '#2A2A33';
        ctx.fillRect(x1 - 60, ROOF - 50, 26, 46);
        ctx.strokeRect(x1 - 60, ROOF - 50, 26, 46);
        for (let k = 0; k < 4; k++) {
          const t = (this.time * 1.5 + k / 4) % 1;
          ctx.fillStyle = `rgba(240,240,240,${0.8 * (1 - t)})`;
          ctx.beginPath();
          ctx.arc(x1 - 47 - t * 120, ROOF - 60 - t * 50, 10 + t * 16, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = TEAM_DARK[1 - this.me];
        ctx.beginPath();
        ctx.arc(x0 + 60, ROOF + 46, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFD34D';
        ctx.beginPath();
        ctx.moveTo(x1, ROOF + 60);
        ctx.lineTo(x1 + 22, ROOF + 100);
        ctx.lineTo(x1, ROOF + 100);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // 바퀴
      ctx.fillStyle = '#2A2A33';
      for (const wx of [x0 + 30, x0 + 70, x1 - 70, x1 - 30]) {
        ctx.beginPath();
        ctx.arc(wx, ROOF + 104, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#999';
        ctx.lineWidth = 2;
        const r = this.time * 20;
        ctx.beginPath();
        ctx.moveTo(wx + Math.cos(r) * 10, ROOF + 104 + Math.sin(r) * 10);
        ctx.lineTo(wx - Math.cos(r) * 10, ROOF + 104 - Math.sin(r) * 10);
        ctx.stroke();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
      }
      // 이음새
      if (i < n - 1) {
        const nx = this.sx(a.cars[i + 1][0]);
        ctx.strokeStyle = '#555';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x1, ROOF + 86);
        ctx.lineTo(nx, ROOF + 86);
        ctx.stroke();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
      }
    });
    // 기관차 위 목표 깃발
    const gx = this.sx(a.goal);
    if (gx > this.X0 - 60 && gx < this.X1 + 60) drawFlag(ctx, this.me, gx, ROOF - 6, 30, Math.sin(this.time * 5));
    // 장애물
    for (const o of a.obs) {
      const killedAt = this.kills.get(o.id);
      if (!o.alive && (killedAt === undefined || this.time - killedAt > 0.8)) continue;
      const x = this.sx(o.x);
      if (x < this.X0 - 120 || x > this.X1 + 120) continue;
      if (o.k === 'enemy') {
        ctx.save();
        if (!o.alive) {
          const k = this.time - killedAt!;
          ctx.globalAlpha = Math.max(0, 1 - k / 0.8);
          ctx.translate(x, ROOF - 6 + k * k * 600);
          ctx.rotate(k * 6);
          ctx.translate(-x, -(ROOF - 6));
        }
        drawHero(ctx, this.enemyZodiac(o.id), x, ROOF - 6, 60, 1, o.on ? Math.floor(this.time * 8) % 3 : 0, true);
        drawBand(ctx, 1 - this.me, x, ROOF - 6, 60, true);
        ctx.restore();
      } else if (o.k === 'beam' && o.on) {
        // 신호 다리: 기둥 두 개 + 가로 들보 (아래 끝 = 지붕에서 beamLow 위)
        const bottom = ROOF - 6 - ACT.train.beamLow;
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
    this.player(ROOF - 6);
  }

  private booms(floor: number): void {
    const ctx = this.ctx;
    this.boomFx = this.boomFx.filter(b => this.time - b.t < 0.6);
    for (const b of this.boomFx) {
      const k = (this.time - b.t) / 0.6;
      const x = b.x - this.cam;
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
