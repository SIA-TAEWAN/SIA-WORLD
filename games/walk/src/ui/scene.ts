/**
 * 판 그리기 (캔버스 2D). 세계 좌표 = 규칙과 같은 px (기준 화면 960×540, 땅 윗면 GROUND_Y).
 * 움직이는 것은 규칙의 자리 함수(platAt · vineTip · emittedAt · yokaiAt)를 같은 틱 t 로 불러 그린다 → 보이는 것과 판정이 같다.
 * 넓은 화면은 960 창을 오른쪽 끝에 붙이고 남는 왼쪽에 지나온 길을 그린다 (앞은 더 멀리 보여 주지 않는다).
 */
import {
  BODY_H, CAMERA_LEAD, DEAD_TICKS, GROUND_Y, M_PX, MODE, RESULT, SIZES, STUMBLE_TICKS, SUB, VIEW_W, BIN,
  emittedAt, platAt, vineTip, yokaiAt, type Run, type WalkEvent, type World,
} from '../rules.ts';
import { DECO_CELL, GROUND_ART, VINE_KNOT, YOKAI_CELL, decoUrl, img, pfxUrl, propUrl, regionUrl, walkArt, yokaiUrl } from '../assets.ts';
import { FRAME, HANG_SCALE, HANG_Y, drawHero, heroArt } from './hero.ts';
import { lookOf, type RegionLook } from './regions.ts';
import { PixelFx } from '../../../../shared/pixelfx.js';

const INK = '#2A1A10';
const G = GROUND_Y;
/** 물 윗면 (땅보다 조금 아래) */
const WATER_Y = G + 16;
/** 캐릭터 그림 키 (판정 몸 BODY_H 보다 크게 — 판정이 그림보다 작다) */
export const HERO_H = 70;

export interface ViewBox {
  /** css px 당 세계 px 배율 */
  s: number;
  /** 960 창의 왼쪽 위 (css px) */
  offX: number;
  offY: number;
  cssW: number;
  cssH: number;
  dpr: number;
}

interface Part { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number; color: string; kind: 'dot' | 'star' | 'ring' | 'drop' }
interface Float { x: number; y: number; text: string; life: number; color: string; big: boolean }

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** 움직임 줄이기를 켠 기기: 흔들림 · 번쩍임 · 결승 색종이를 뺀다 */
const CALM = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** 위치로 정해지는 0~1 (땅 무늬가 흔들리지 않게) */
const hash = (n: number) => {
  let x = (n | 0) * 374761393;
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

/**
 * 달리기 칸 순서 (hero.ts FRAME): 내딛기 → 떠오름 → 내딛기 → 떠오름. 달리기4(낮게 웅크림)를 넣으면 머리가 8~14px 오르내려
 * 통통 튀어 보여서 빼고, 웅크림은 착지 때 한 번 쓴다.
 */
const RUN_CYCLE = [FRAME.run1, FRAME.run2, FRAME.run3, FRAME.run2];
/** 착지 때 눌리는 시간 (초) — 점프가 0.48초라 짧게 */
const LAND_SQUASH = 0.09;

export class Scene {
  run: Run;
  look: RegionLook;
  hero: string;
  cam = 0;
  parts: Part[] = [];
  floats: Float[] = [];
  /** pixelfx 효과 (화면 연출만, 세계 좌표) */
  private pfx = new PixelFx(pfxUrl);
  /** 연출 시계 (프레임 시간, 초) */
  T = 0;
  private runPhase = 0;
  private landSquash = 0;
  private deathKind: 'splash' | 'hit' = 'splash';
  private deathX = 0;
  private deathY = 0;
  /** 끝없는 모드에서 판이 끝난 순간 (연출 시계 T, -1 = 아직). 규칙은 그 틱에서 멈추고 mode 를 dead 로 바꾸지 않으니
   *  빠짐 · 부딪힘 · 울타리 연출은 화면이 이 시각부터 따로 흘려 그린다 */
  private endT = -1;
  private drumHit = new Map<number, number>();
  private flagT = new Map<number, number>();
  /** 결승 뒤 제자리 점프 세 번 (초, 0 = 아님) */
  celebrate = 0;
  /** 화면 흔들림 (남은 초 · 세기 px) 과 번쩍임 (남은 초 · 색) — 그리기만 */
  private shakeT = 0;
  private shakeAmp = 0;
  private flashT = 0;
  private flashMax = 1;
  private flashCol = '#FFFFFF';
  private bgCache = new Map<string, { cv: HTMLCanvasElement; tileW: number; topColor: string }>();
  private endlessLook = 0;
  private lookFade = 0;
  private prevLook: RegionLook | null = null;

  constructor(run: Run, hero: string) {
    this.run = run;
    this.hero = hero;
    this.look = lookOf(run.world.endless ? 1 : run.world.region);
    this.cam = run.s.x / SUB - CAMERA_LEAD;
    this.pfx.load(['crit', 'blunt', 'splash', 'collect', 'heal', 'confetti']);
  }

  /** center: (x, y) = 효과 그림 한가운데, 아니면 효과 발밑(pivot) */
  private fx(name: string, x: number, y: number, scale: number, center = false): void {
    if (this.pfx.list.length < 16) this.pfx.play(name, x, y, { scale, center });
  }

  /** 카메라: 앞을 CAMERA_LEAD 이상 더 보여 주지 않는다 (뒤로는 조금 늦게 따라가도 된다) */
  follow(): void {
    const target = this.run.s.x / SUB - CAMERA_LEAD;
    if (this.run.s.mode === MODE.dead || target < this.cam) this.cam = Math.min(target, this.cam);
    else this.cam += (target - this.cam) * 0.25;
    if (this.cam > target) this.cam = target;
    if (this.run.s.mode !== MODE.dead && Math.abs(target - this.cam) > VIEW_W) this.cam = target;
  }

  private shakeBy(amp: number, sec: number): void {
    if (CALM) return;
    this.shakeAmp = Math.max(this.shakeT > 0 ? this.shakeAmp : 0, amp);
    this.shakeT = Math.max(this.shakeT, sec);
  }
  private flash(col: string, sec: number): void {
    if (CALM) return;
    this.flashCol = col;
    this.flashT = this.flashMax = sec;
  }

  /** 규칙 사건 → 연출 */
  event(e: WalkEvent): void {
    const s = this.run.s;
    switch (e.type) {
      case 'jump':
        this.dust(e.x, e.y, 5);
        break;
      case 'land':
        this.landSquash = LAND_SQUASH;
        this.dust(e.x, e.y, 6);
        break;
      case 'trampoline': {
        this.drumHit.set(e.index, this.T);
        const d = this.run.world.drums[e.index];
        if (d) this.burst(d.x + d.w / 2, G - SIZES.drumH, '#FFD34D', 8, 'star');
        if (e.points) this.float(s.x / SUB, this.overHead(), `+${e.points}`, '#FFE066');
        break;
      }
      case 'vine-release':
        if (e.points) this.float(s.x / SUB, this.overHead(),`+${e.points}`, '#FFE066');
        break;
      case 'stumble':
        this.burst(e.x, e.y - 30, '#FFFFFF', 6, 'star');
        this.fx('blunt', e.x, e.y - 20, 0.9);
        this.shakeBy(3, 0.14);
        break;
      case 'splash':
        this.deathKind = 'splash';
        this.deathX = e.x;
        this.deathY = WATER_Y;
        for (let i = 0; i < 16; i++) this.parts.push({ x: e.x + rnd(-14, 14), y: WATER_Y, vx: rnd(-2.4, 2.4), vy: rnd(-7, -3), life: 0, max: rnd(0.5, 0.8), r: rnd(3, 6), color: this.look.water, kind: 'drop' });
        this.parts.push({ x: e.x, y: WATER_Y, vx: 0, vy: 0, life: 0, max: 0.6, r: 10, color: '#FFFFFF', kind: 'ring' });
        this.fx('splash', e.x, WATER_Y, 1.5);
        this.shakeBy(4, 0.2);
        this.flash('#9FD6FF', 0.18);
        break;
      case 'hit':
        this.deathKind = 'hit';
        this.deathX = e.x;
        this.deathY = e.y;
        this.burst(e.x, e.y - 24, '#FF4D6D', 10, 'star');
        this.fx('crit', e.x, e.y - HERO_H / 2, 1.0, true);
        this.shakeBy(6, 0.26);
        this.flash('#FF4D6D', 0.2);
        break;
      case 'bell-save':
        this.parts.push({ x: e.x, y: e.y - 24, vx: 0, vy: 0, life: 0, max: 0.5, r: 16, color: '#FFD34D', kind: 'ring' });
        this.float(e.x, e.y - 80, '방울이 막아 줬어요!', '#FFE066', true);
        this.fx('heal', e.x, e.y, 1.6);
        break;
      case 'pickup': {
        const c = e.kind === 'gold' ? '#FFD34D' : e.kind === 'pouch' ? '#FF8FA8' : e.kind === 'hourglass' ? '#9FD6FF' : '#FFE066';
        this.burst(e.x, e.y, c, e.kind === 'gold' ? 14 : 8, 'star');
        this.fx('collect', e.x, e.y, e.kind === 'gold' ? 1.6 : 1.1, true);
        const txt = e.points ? `+${e.points}` : e.kind === 'hourglass' ? '+10초' : e.kind === 'bell' ? '방울!' : '';
        if (txt) this.float(e.x, Math.min(e.y - 20, this.overHead()), txt, c, e.kind === 'gold');
        break;
      }
      case 'obstacle':
        if (e.points) this.float(s.x / SUB, this.overHead(),e.combo > 0 ? `+${e.points} 콤보 ${e.combo + 1}` : `+${e.points}`, e.combo > 0 ? '#FFB3C8' : '#FFFFFF', e.combo >= 3);
        break;
      case 'flag':
        this.flagT.set(e.index, this.T);
        this.burst(e.x, G - 90, '#FFD34D', 10, 'star');
        this.fx('confetti', e.x, G - 90, 1.4, true);
        break;
      case 'gate':
        this.float(s.x / SUB, this.overHead() - 16, `+${Math.round(e.add / 60)}초`, '#9FD6FF');
        break;
      case 'respawn':
        this.cam = e.x - CAMERA_LEAD;
        break;
      case 'clear': {
        // 결승: 화면이 번쩍이고 색종이와 별이 터진다
        if (CALM) break;
        const hx = s.x / SUB;
        this.flash('#FFF4C2', 0.5);
        for (const [dx, dy, sc] of [[0, 150, 1.6], [-150, 190, 1.2], [140, 210, 1.3], [-60, 270, 1.1], [80, 290, 1.15]]) this.fx('confetti', hx + dx, G - dy, sc, true);
        for (const col of ['#FFD34D', '#FF8FA8', '#9FD6FF', '#FFFFFF']) this.burst(hx, G - 110, col, 9, 'star');
        this.parts.push({ x: hx, y: G - 60, vx: 0, vy: 0, life: 0, max: 0.6, r: 26, color: '#FFE066', kind: 'ring' });
        break;
      }
      default:
        break;
    }
  }

  dust(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) this.parts.push({ x: x + rnd(-10, 10), y: y - 2, vx: rnd(-1.4, 1.4), vy: rnd(-1.2, -0.2), life: 0, max: rnd(0.3, 0.5), r: rnd(3, 6), color: '#FFF8E8', kind: 'dot' });
  }
  burst(x: number, y: number, color: string, n: number, kind: Part['kind']): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(0, 0.5);
      const v = rnd(1.5, 3.5);
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: 0, max: rnd(0.45, 0.7), r: rnd(4, 7), color, kind });
    }
  }
  /** 점수 글자 자리: 머리(HERO_H) 위로 띄워 얼굴에 겹치지 않게 */
  private overHead(): number {
    return this.run.s.y / SUB - HERO_H - 22;
  }
  float(x: number, y: number, text: string, color: string, big = false): void {
    this.floats.push({ x, y, text, life: 0, color, big });
  }

  /** 프레임마다 (dt 초) */
  tick(dt: number): void {
    this.T += dt;
    this.pfx.update(dt);
    if (this.landSquash > 0) this.landSquash = Math.max(0, this.landSquash - dt);
    if (this.celebrate > 0) this.celebrate += dt;
    if (this.shakeT > 0) this.shakeT -= dt;
    if (this.flashT > 0) this.flashT -= dt;
    const s = this.run.s;
    // 걸음: 40px 마다 한 칸 (걷는 속도 180px/초 → 초당 4.5칸 · 규칙 3 걷기)
    if (this.run.world.endless && s.result !== RESULT.none && this.endT < 0) this.endT = this.T;
    if (s.mode === MODE.ground && s.result === RESULT.none) this.runPhase +=(Math.abs(s.vx) / SUB) * dt * 60 / 40;
    for (const p of this.parts) {
      p.life += dt;
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      if (p.kind !== 'ring') p.vy += (p.kind === 'drop' ? 0.35 : 0.08) * dt * 60;
    }
    this.parts = this.parts.filter(p => p.life < p.max);
    for (const f of this.floats) { f.life += dt; f.y -= dt * 40; }
    this.floats = this.floats.filter(f => f.life < 1.1);
    if (this.parts.length > 220) this.parts.splice(0, this.parts.length - 220);
    if (this.run.world.endless) {
      const m = Math.floor((s.maxX - this.run.world.startX) / M_PX);
      const k = Math.floor(m / 250) % 12;
      if (k !== this.endlessLook) {
        this.prevLook = this.look;
        this.endlessLook = k;
        this.look = lookOf(k + 1);
        this.lookFade = 1;
      }
      if (this.lookFade > 0) this.lookFade = Math.max(0, this.lookFade - dt);
    }
  }

  // ---------------------------------------------------------------- 그리기

  draw(ctx: CanvasRenderingContext2D, v: ViewBox): void {
    const k = v.s * v.dpr;
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    const look = this.look;
    // 하늘 (아주 넓거나 긴 화면의 남는 곳)
    const sky = ctx.createLinearGradient(0, 0, 0, v.cssH);
    sky.addColorStop(0, '#4AA8FF');
    sky.addColorStop(0.55, '#9FD6FF');
    sky.addColorStop(1, '#FFE9B8');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, v.cssW, v.cssH);
    // 이제부터 세계 좌표: 화면 x = (세계 x - cam) → 창 안 0~960
    ctx.setTransform(k, 0, 0, k, v.offX * v.dpr, v.offY * v.dpr);
    const left = -v.offX / v.s;
    const right = (v.cssW - v.offX) / v.s;
    const top = -v.offY / v.s;
    const bottom = (v.cssH - v.offY) / v.s;
    this.drawBg(ctx, look, left, right, top, k, 1);
    if (this.prevLook && this.lookFade > 0) {
      ctx.save();
      ctx.globalAlpha = this.lookFade;
      this.drawBg(ctx, this.prevLook, left, right, top, k, 1);
      ctx.restore();
    }
    this.drawHills(ctx, look, left, right);
    // 세계: 960 창은 화면 오른쪽 끝에 붙어 있다 (play.ts resize) → 남는 왼쪽 폭은 지나온 길이라 그대로 그린다.
    // 오른쪽은 창 끝(VIEW_W)에서 자른다 — 앞을 CAMERA_LEAD 이상 더 보여 주지 않는다.
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, VIEW_W - left, bottom - top);
    ctx.clip();
    // 흔들림: 세계 층만 살짝 (배경 · HUD 는 그대로)
    const sk = this.shakeT > 0 ? this.shakeAmp * Math.min(1, this.shakeT / 0.12) : 0;
    ctx.translate(-this.cam + (sk ? rnd(-sk, sk) : 0), sk ? rnd(-sk, sk) * 0.6 : 0);
    const x0 = this.cam + left - 40;
    const x1 = this.cam + VIEW_W + 40;
    this.drawWorld(ctx, x0, x1, bottom);
    ctx.restore();
    if (this.flashT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, this.flashT / this.flashMax)) * 0.55;
      ctx.fillStyle = this.flashCol;
      ctx.fillRect(left, top, right - left, bottom - top);
      ctx.restore();
    }
    // 오른쪽 띠 (창보다 넓은데 오른쪽이 남는 일은 없지만, 혹시 남으면 땅만 + 어둡게)
    if (right > VIEW_W + 1) {
      ctx.fillStyle = look.dirt;
      ctx.fillRect(VIEW_W, G, right - VIEW_W, bottom - G);
      ctx.fillStyle = look.grass;
      ctx.fillRect(VIEW_W, G - 4, right - VIEW_W, 14);
      ctx.fillStyle = 'rgba(42,26,16,0.4)';
      ctx.fillRect(VIEW_W, top, right - VIEW_W, bottom - top);
    }
    if (look.night > 0) {
      ctx.fillStyle = `rgba(20,28,80,${look.night})`;
      ctx.fillRect(left, top, right - left, bottom - top);
    }
  }

  /**
   * 배경 그림 (느린 패럴랙스). 지역 그림은 좌우가 이어지게 그려져 있어 그대로 이어 붙인다.
   * 그림 아래의 땅 색 띠(horizon 아래)는 잘라 내고, 그 위 끝이 코드 땅 윗면(G) 바로 아래에 오게 키운다. 화면 위가 남으면 그림 맨 윗줄 색으로 채운다.
   */
  private drawBg(ctx: CanvasRenderingContext2D, look: RegionLook, left: number, right: number, top: number, k: number, alpha: number): void {
    const im = img(regionUrl(look.bg));
    if (!im) return;
    const res = Math.min(2, Math.max(1, k));
    const key = `${look.bg}:${res}`;
    // 보여 줄 높이 (세계 px): 그림의 땅 띠 윗선이 G + 6 (풀 줄 아래)에 오게
    const H = G + 6;
    let c = this.bgCache.get(key);
    if (!c) {
      const sw = im.naturalWidth, sh = Math.round(im.naturalHeight * look.horizon);
      const tileW = Math.round((sw / sh) * H);
      const cv = document.createElement('canvas');
      cv.width = Math.round(tileW * res);
      cv.height = Math.round(H * res);
      const x = cv.getContext('2d')!;
      x.scale(res, res);
      x.drawImage(im, 0, 0, sw, sh, 0, 0, tileW, H);
      if (look.cover) coverPart(x, im, look.cover, H / sh);
      // 위쪽 빈 하늘 색 (맨 윗줄 평균) — 작은 캔버스에서 읽는다 (큰 배경 캔버스를 willReadFrequently 로 만들면 GPU 가속이 꺼져 매 프레임 그리기가 느려진다)
      let topColor = '#9FD6FF';
      try {
        const probe = document.createElement('canvas');
        probe.width = 64;
        probe.height = 1;
        const px = probe.getContext('2d', { willReadFrequently: true })!;
        px.drawImage(im, 0, 0, sw, 1, 0, 0, 64, 1);
        const d = px.getImageData(0, 0, 64, 1).data;
        let r = 0, g = 0, b = 0;
        const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
        topColor = `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})`;
      } catch { /* 읽지 못하면 기본 하늘색 */ }
      // 멀리 있는 그림이라 살짝 흐리게 (배경 속 지붕 · 바위를 밟을 수 있는 땅으로 착각하지 않게, 장애물이 잘 보이게): 아래로 갈수록 더
      const haze = x.createLinearGradient(0, 0, 0, H);
      const hz = look.night > 0 ? '20,28,80' : '255,255,255';
      haze.addColorStop(0, `rgba(${hz},${0.04 * look.haze})`);
      haze.addColorStop(0.55, `rgba(${hz},${0.1 * look.haze})`);
      haze.addColorStop(1, `rgba(${hz},${0.26 * look.haze})`);
      x.fillStyle = haze;
      x.fillRect(0, 0, tileW, H);
      c = { cv, tileW, topColor };
      if (this.bgCache.size > 3) this.bgCache.clear();
      this.bgCache.set(key, c);
    }
    const span = c.tileW;
    const scroll = this.cam * 0.18;
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (top < 0) {
      ctx.fillStyle = c.topColor;
      ctx.fillRect(left, top, right - left, -top + 1);
    }
    // 이음매에 머리카락 같은 틈이 보이지 않게 1px 겹친다
    for (let x = Math.floor((left + scroll) / span) * span - scroll; x < right; x += span) ctx.drawImage(c.cv, x, 0, span + 1, H);
    ctx.restore();
  }

  /** 가까운 언덕 줄 (중간 패럴랙스) */
  private drawHills(ctx: CanvasRenderingContext2D, look: RegionLook, left: number, right: number): void {
    if (look.ground === 'cloud' || look.ground === 'roof') return;
    const p = this.cam * 0.45;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = look.grassDark;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(left, G + 10);
    for (let x = left; x <= right + 8; x += 8) {
      const u = x + p;
      const y = G - 16 - 9 * Math.sin(u / 150) - 6 * Math.sin(u / 47 + 1.3);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(right + 8, G + 10);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.stroke();
    ctx.restore();
  }

  private drawWorld(ctx: CanvasRenderingContext2D, x0: number, x1: number, bottom: number): void {
    const w = this.run.world;
    const s = this.run.s;
    const t = s.t;
    const look = this.look;
    // 물 (땅 사이는 모두 물)
    this.drawWater(ctx, x0, x1, bottom);
    // 출발 · 깃발 · 결승 (땅 뒤)
    if (w.startX > x0 - 100 && w.startX < x1 + 100) this.drawStartSign(ctx, w.startX);
    w.flags.forEach((fx, i) => { if (fx > x0 - 60 && fx < x1 + 60) this.drawFlag(ctx, fx, i < s.flagIdx, this.flagT.get(i)); });
    if (w.goal >= 0 && w.goal > x0 - 120 && w.goal < x1 + 120) this.drawGoal(ctx, w.goal);
    if (w.endless) this.drawMilestones(ctx, x0, x1);
    // 덩굴 (매단 가지는 뒤)
    for (const i of this.near(w, 'v', x0, x1)) this.drawVine(ctx, i, t);
    // 땅
    this.drawGround(ctx, x0, x1, bottom);
    // 언덕 (굴러오는 것이 나오는 곳)
    for (const i of this.near(w, 'e', x0, x1)) this.drawMound(ctx, w.emitters[i].x, w.emitters[i].kind);
    for (const i of this.near(w, 'f', x0, x1)) this.drawFence(ctx, w.fences[i].x, w.fences[i].w, w.fences[i].h);
    for (const i of this.near(w, 'd', x0, x1)) this.drawDrum(ctx, i);
    for (const i of this.near(w, 'p', x0, x1)) this.drawPlat(ctx, i, t);
    for (const i of this.near(w, 'i', x0, x1)) this.drawItem(ctx, i, t);
    for (const i of this.near(w, 'e', x0, x1)) this.drawEmitted(ctx, i, t);
    this.drawPlayer(ctx);
    for (const i of this.near(w, 'y', x0, x1)) this.drawYokai(ctx, i, t);
    this.drawParts(ctx);
    this.pfx.draw(ctx);
    void look;
  }

  private near(w: World, key: 'f' | 'd' | 'p' | 'v' | 'e' | 'y' | 'i', x0: number, x1: number): number[] {
    const a = Math.floor(x0 / BIN) + w.binOff - 1;
    const b = Math.floor(x1 / BIN) + w.binOff + 1;
    const out = new Set<number>();
    for (let i = Math.max(0, a); i <= b; i++) {
      const list = w.bins[i]?.[key];
      if (list) for (const n of list) out.add(n);
    }
    return [...out].sort((p, q) => p - q);
  }

  private drawWater(ctx: CanvasRenderingContext2D, x0: number, x1: number, bottom: number): void {
    const look = this.look;
    if (look.ground === 'cloud') {
      const g = ctx.createLinearGradient(0, G, 0, bottom);
      g.addColorStop(0, '#CFE9FF');
      g.addColorStop(1, '#7FB8E8');
      ctx.fillStyle = g;
      ctx.fillRect(x0, G, x1 - x0, bottom - G);
      return;
    }
    if (look.ground === 'roof') {
      ctx.fillStyle = '#3A2E40';
      ctx.fillRect(x0, G, x1 - x0, bottom - G);
      ctx.fillStyle = '#FFE066';
      for (let x = Math.floor(x0 / 90) * 90; x < x1; x += 90) if (hash(x) < 0.5) ctx.fillRect(x + 20, G + 40, 14, 18);
      return;
    }
    ctx.fillStyle = '#5FB0E0';
    ctx.fillRect(x0, WATER_Y, x1 - x0, bottom - WATER_Y);
    ctx.fillStyle = look.water;
    ctx.fillRect(x0, WATER_Y, x1 - x0, 16);
    // 물결
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const ph = this.T * 30;
    for (let x = Math.floor(x0 / 64) * 64; x < x1; x += 64) {
      const y = WATER_Y + 30 + 8 * hash(x);
      const dx = Math.sin((x + ph) / 40) * 6;
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.lineTo(x + dx + 20, y);
      ctx.stroke();
    }
  }

  private drawGround(ctx: CanvasRenderingContext2D, x0: number, x1: number, bottom: number): void {
    const g = this.run.world.ground;
    const look = this.look;
    // 보이는 첫 땅 (x1 > x0)
    let lo = 0, hi = g.length - 1, first = g.length;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (g[m].x1 > x0) { first = m; hi = m - 1; } else lo = m + 1; }
    for (let i = first; i < g.length && g[i].x0 < x1; i++) {
      const a = Math.max(g[i].x0, x0 - 10), b = Math.min(g[i].x1, x1 + 10);
      const leftBank = g[i].x0 >= x0 - 10, rightBank = g[i].x1 <= x1 + 10;
      if (this.drawGroundArt(ctx, g[i].x0, g[i].x1, a, b, bottom)) {
        this.drawDeco(ctx, g[i].x0, g[i].x1, a, b);
        continue;
      }
      // 흙
      ctx.fillStyle = look.dirt;
      ctx.fillRect(a, G, b - a, bottom - G);
      ctx.fillStyle = look.dirtDark;
      if (look.ground === 'roof') {
        // 기와 줄
        ctx.fillStyle = look.grass;
        ctx.fillRect(a, G, b - a, 30);
        ctx.strokeStyle = look.grassDark;
        ctx.lineWidth = 2;
        for (let x = Math.ceil(a / 18) * 18; x < b; x += 18) {
          ctx.beginPath();
          ctx.arc(x, G + 30, 9, Math.PI, 0);
          ctx.stroke();
        }
        ctx.fillStyle = look.dirtDark;
        for (let x = Math.ceil(a / 120) * 120; x < b; x += 120) ctx.fillRect(x + 30, G + 44, 40, 4);
      } else {
        for (let x = Math.ceil(a / 40) * 40; x < b; x += 40) {
          const h = hash(x);
          ctx.beginPath();
          ctx.ellipse(x + 20 * h, G + 34 + 30 * hash(x + 7), 6 + 4 * h, 3 + 2 * h, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // 윗면 (풀 · 돌 · 구름)
      if (look.ground === 'cloud') {
        ctx.fillStyle = '#FFFFFF';
        for (let x = Math.floor(a / 28) * 28; x < b; x += 28) {
          if (x + 14 < a || x - 14 > b) continue;
          ctx.beginPath();
          ctx.arc(Math.min(Math.max(x, a + 10), b - 10), G + 4, 14, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillRect(a, G + 2, b - a, 16);
      } else if (look.ground !== 'roof') {
        ctx.fillStyle = look.grass;
        ctx.fillRect(a, G - 4, b - a, 16);
        ctx.fillStyle = look.grassDark;
        ctx.fillRect(a, G + 10, b - a, 4);
        if (look.ground === 'grass') {
          ctx.fillStyle = look.grass;
          for (let x = Math.ceil(a / 24) * 24; x < b - 6; x += 24) {
            ctx.beginPath();
            ctx.arc(x + 12, G + 14, 7, 0, Math.PI);
            ctx.fill();
          }
          // 꽃 · 풀포기
          for (let x = Math.ceil(a / 70) * 70; x < b - 10; x += 70) {
            const h = hash(x * 3);
            if (h < 0.35) {
              ctx.fillStyle = h < 0.12 ? '#FFFFFF' : h < 0.24 ? '#FFE066' : '#FF8FA8';
              ctx.beginPath();
              ctx.arc(x + 30 * h, G - 6, 3.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (look.ground === 'stone' || look.ground === 'plaza') {
          ctx.strokeStyle = look.grassDark;
          ctx.lineWidth = 2;
          for (let x = Math.ceil(a / 48) * 48; x < b; x += 48) {
            ctx.beginPath();
            ctx.moveTo(x, G - 4);
            ctx.lineTo(x, G + 10);
            ctx.stroke();
          }
        }
      }
      // 외곽선 (윗면 · 둑)
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const ty = look.ground === 'roof' ? G : G - 4;
      if (leftBank) { ctx.moveTo(a, bottom); ctx.lineTo(a, ty); } else ctx.moveTo(a, ty);
      ctx.lineTo(b, ty);
      if (rightBank) ctx.lineTo(b, bottom);
      ctx.stroke();
      this.drawDeco(ctx, g[i].x0, g[i].x1, a, b);
    }
  }

  /**
   * 땅 그림 (SpriteCook 타일). 땅 조각의 오른쪽 절반 = 오른쪽 둑에서 왼쪽으로 타일을 깐 것, 왼쪽 절반 = 그 오른쪽 절반을 통째로
   * 좌우로 뒤집은 것 (타일은 둑 바로 앞에서만 이어지게 그려져 있어서). 밟는 선이 G - 2 에 온다. 그림이 없으면 false
   */
  private drawGroundArt(ctx: CanvasRenderingContext2D, gx0: number, gx1: number, a: number, b: number, bottom: number): boolean {
    const ga = GROUND_ART[this.look.ground];
    const tile = img(walkArt(ga.tile)), edge = img(walkArt(ga.edge));
    if (!tile || !edge) return false;
    const k = ga.k;
    const top = G - 2 - ga.surf * k;
    const th = tile.naturalHeight * k, tw = tile.naturalWidth * k, ew = edge.naturalWidth * k;
    const mid = (gx0 + gx1) / 2;
    // 오른쪽 절반을 세계 좌표 (mid ~ gx1) 에 그리는 함수: 둑은 gx1 - ew ~ gx1, 타일은 그 왼쪽으로
    const half = (lo: number, hi: number) => {
      ctx.fillStyle = ga.fill;
      const f0 = Math.max(lo, mid), f1 = Math.min(hi, gx1 - ew * 0.5);
      // 구름 땅은 아래가 둥글게 끝나는 그림이라 채우면 각진 띠가 보인다 → 채우지 않는다 (구름은 떠 있는 것으로)
      if (this.look.ground !== 'cloud' && f1 > f0 && bottom > top + th - 2) ctx.fillRect(f0, top + th - 2, f1 - f0, bottom - top - th + 2);
      ctx.drawImage(edge, gx1 - ew, top, ew, th);
      for (let x = gx1 - ew - tw; x + tw > Math.max(lo, mid) - 1; x -= tw) {
        if (x > hi) continue;
        ctx.drawImage(tile, x, top, tw + 0.5, th);
      }
    };
    ctx.save();
    // 오른쪽 절반
    ctx.save();
    ctx.beginPath();
    ctx.rect(mid, top - 40, gx1 - mid, bottom - top + 40);
    ctx.clip();
    half(Math.max(a, mid), b);
    ctx.restore();
    // 왼쪽 절반 = 뒤집기 (x → 2·mid − x)
    if (a < mid) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(gx0, top - 40, mid - gx0, bottom - top + 40);
      ctx.clip();
      ctx.translate(2 * mid, 0);
      ctx.scale(-1, 1);
      half(Math.max(2 * mid - Math.min(b, mid), mid), 2 * mid - a);
      ctx.restore();
    }
    ctx.restore();
    return true;
  }

  /**
   * 땅 위 작은 장식 (열두길 장식 시트, 그리기만). 자리는 x 로 정해져 흔들리지 않는다. 둑 · 울타리 · 북 · 언덕 · 출발 · 결승 둘레는 비워
   * 장애물과 헷갈리지 않게 한다.
   */
  private drawDeco(ctx: CanvasRenderingContext2D, gx0: number, gx1: number, a: number, b: number): void {
    const d = this.look.deco;
    if (!d || !d.cells.length) return;
    const im = img(decoUrl(d.sheet));
    if (!im) return;
    const w = this.run.world;
    const STEP = 64, SZ = 24;
    for (let x = Math.ceil(a / STEP) * STEP; x < b; x += STEP) {
      const h = hash(x * 7 + d.sheet);
      if (h > 0.45) continue;
      const cx = x + 40 * hash(x + 13);
      if (cx < gx0 + 24 || cx > gx1 - 24) continue;
      if (this.busy(cx, w)) continue;
      const c = d.cells[Math.floor(hash(x + 29) * d.cells.length) % d.cells.length];
      const sx = (c % 4) * DECO_CELL, sy = Math.floor(c / 4) * DECO_CELL;
      ctx.drawImage(im, sx, sy, DECO_CELL, DECO_CELL, cx - SZ / 2, G - SZ + 4, SZ, SZ);
    }
  }

  /** 장식을 두면 안 되는 곳 (장애물 · 표지 둘레) */
  private busy(x: number, w: World): boolean {
    for (const f of w.fences) if (x > f.x - 36 && x < f.x + f.w + 36) return true;
    for (const d of w.drums) if (x > d.x - 30 && x < d.x + d.w + 30) return true;
    for (const e of w.emitters) if (x > e.x - 90 && x < e.x + 90) return true;
    if (Math.abs(x - (w.startX - 70)) < 50) return true;
    if (w.goal >= 0 && Math.abs(x - w.goal) < 110) return true;
    for (const fx of w.flags) if (Math.abs(x - fx) < 20) return true;
    return false;
  }

  private drawStartSign(ctx: CanvasRenderingContext2D, x: number): void {
    const px = x - 70;
    ctx.fillStyle = '#C98F58';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.fillRect(px - 4, G - 70, 8, 70);
    ctx.strokeRect(px - 4, G - 70, 8, 70);
    roundRect(ctx, px - 34, G - 96, 68, 32, 8);
    ctx.fillStyle = '#FFF8E8';
    ctx.fill();
    ctx.stroke();
    text(ctx, this.run.world.endless ? '산책길' : '출발', px, G - 80, 18, INK);
  }

  private drawFlag(ctx: CanvasRenderingContext2D, x: number, passed: boolean, at?: number): void {
    const fim = img(walkArt(passed ? 'checkpoint-on' : 'checkpoint'));
    if (fim) {
      // 깃대 아래 끝 = 땅, 깃대는 그림 왼쪽 약 28%
      const FH = 112, FW = FH * (fim.naturalWidth / fim.naturalHeight);
      ctx.drawImage(fim, x - FW * 0.28, G + 2 - FH, FW, FH);
      if (at != null && this.T - at < 0.6) {
        ctx.globalAlpha = 1 - (this.T - at) / 0.6;
        text(ctx, '깃발!', x + 20, G - 132, 22, '#FFFFFF', true);
        ctx.globalAlpha = 1;
      }
      return;
    }
    const wave = Math.sin(this.T * 6 + x) * 4;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.fillStyle = '#FFF8E8';
    ctx.fillRect(x - 3, G - 110, 6, 110);
    ctx.strokeRect(x - 3, G - 110, 6, 110);
    ctx.beginPath();
    ctx.moveTo(x + 3, G - 108);
    ctx.quadraticCurveTo(x + 30, G - 100 + wave, x + 52, G - 92 + wave);
    ctx.lineTo(x + 3, G - 72);
    ctx.closePath();
    ctx.fillStyle = passed ? '#FFD34D' : '#FF8FA8';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(x, G - 113, 6, 0, Math.PI * 2);
    ctx.fill();
    if (at != null && this.T - at < 0.6) {
      ctx.globalAlpha = 1 - (this.T - at) / 0.6;
      text(ctx, '깃발!', x + 20, G - 132, 22, '#FFFFFF', true);
      ctx.globalAlpha = 1;
    }
  }

  private drawGoal(ctx: CanvasRenderingContext2D, x: number): void {
    // 결승문 그림 (빈 간판 안쪽 = 그림 x 95~305, y 18~68 / 400×300) + 깃발
    const gim = img(walkArt('goal-arch'));
    if (gim) {
      const AW = 230, AH = AW * (gim.naturalHeight / gim.naturalWidth);
      const ay = G + 4 - AH;
      ctx.drawImage(gim, x - AW / 2, ay, AW, AH);
      text(ctx, '도착', x, ay + (43 / 300) * AH, 26, INK);
      const fl = img(walkArt('goal-flag'));
      if (fl) ctx.drawImage(fl, x + AW / 2 - 6, G + 2 - 70, 70 * (fl.naturalWidth / fl.naturalHeight), 70);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? '#FFFFFF' : INK;
        ctx.fillRect(x - 6 + (i % 2) * 6, G - 4 + Math.floor(i / 2) * 8, 6, 8);
      }
      return;
    }
    // 리본 아치
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    for (const px of [x - 70, x + 70]) {
      ctx.fillStyle = '#FF8FA8';
      ctx.fillRect(px - 6, G - 170, 12, 170);
      ctx.strokeRect(px - 6, G - 170, 12, 170);
    }
    roundRect(ctx, x - 96, G - 204, 192, 46, 14);
    ctx.fillStyle = '#FFD34D';
    ctx.fill();
    ctx.stroke();
    text(ctx, '도착', x, G - 181, 28, INK);
    const im = img(propUrl('goalFlag'));
    if (im) ctx.drawImage(im, x - 10, G - 120, 110, 119);
    // 출발선 줄무늬
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? '#FFFFFF' : INK;
      ctx.fillRect(x - 6 + (i % 2) * 6, G - 4 + Math.floor(i / 2) * 8, 6, 8);
    }
  }

  private drawMilestones(ctx: CanvasRenderingContext2D, x0: number, x1: number): void {
    const st = this.run.world.startX;
    const step = 50 * M_PX;
    for (let x = st + Math.max(1, Math.ceil((x0 - st) / step)) * step; x < x1; x += step) {
      const m = Math.round((x - st) / M_PX);
      ctx.fillStyle = '#E2D3B5';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      roundRect(ctx, x - 22, G - 44, 44, 44, 10);
      ctx.fill();
      ctx.stroke();
      text(ctx, `${m}m`, x, G - 22, 15, INK);
    }
  }

  private drawVine(ctx: CanvasRenderingContext2D, i: number, t: number): void {
    const v = this.run.world.vines[i];
    const tip = vineTip(v, t);
    // 가지 그림 (SpriteCook): 매듭(VINE_KNOT)을 덩굴 뿌리(v.x, v.y)에. 그림이 없으면 코드 그림
    const anchor = img(walkArt('vine-anchor'));
    if (anchor) {
      const AW = 300, AH = AW * (anchor.naturalHeight / anchor.naturalWidth);
      const ax = v.x - VINE_KNOT.x * AW, ay = v.y - VINE_KNOT.y * AH;
      // 그림 윗변(왼쪽 0~60/440)에서 잘린 가지를 화면 위 밖까지 같은 색 · 굵기로 잇는다
      const k = AW / anchor.naturalWidth;
      ctx.fillStyle = INK;
      ctx.fillRect(ax, ay - 600, 61 * k, 602);
      ctx.fillStyle = '#9C6236';
      ctx.fillRect(ax + 4 * k, ay - 600, 52 * k, 602);
      ctx.drawImage(anchor, ax, ay, AW, AH);
    } else {
      // 큰 가지: 화면 위 밖의 나무에서 내려온다 (가지 · 잎 뭉치가 공중에 떠 보이지 않게)
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(v.x - 90, v.y);
      ctx.quadraticCurveTo(v.x - 150, v.y - 30, v.x - 170, v.y - 420);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 15;
      ctx.stroke();
      ctx.strokeStyle = '#9A6A3A';
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.fillStyle = '#5FA772';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      for (const [dx, dy, r] of [[-150, -110, 16]]) {
        ctx.beginPath();
        ctx.arc(v.x + dx, v.y + dy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      // 가지
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.fillStyle = '#9A6A3A';
      roundRect(ctx, v.x - 110, v.y - 10, 220, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#5FA772';
      for (const [dx, dy, r] of [[-96, -14, 22], [-60, -24, 26], [-20, -18, 22], [24, -26, 28], [66, -16, 24], [100, -10, 18]]) {
        ctx.beginPath();
        ctx.arc(v.x + dx, v.y + dy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    // 줄
    const mx = (v.x + tip.x) / 2 + (tip.x - v.x) * 0.08;
    const my = (v.y + tip.y) / 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(v.x, v.y);
    ctx.quadraticCurveTo(mx, my, tip.x, tip.y);
    ctx.stroke();
    ctx.strokeStyle = '#7CC08A';
    ctx.lineWidth = 5;
    ctx.stroke();
    // 잎
    ctx.fillStyle = '#8FCC9B';
    for (let k = 1; k <= 3; k++) {
      const u = k / 4;
      const lx = (1 - u) * (1 - u) * v.x + 2 * u * (1 - u) * mx + u * u * tip.x;
      const ly = (1 - u) * (1 - u) * v.y + 2 * u * (1 - u) * my + u * u * tip.y;
      ctx.beginPath();
      ctx.ellipse(lx + (k % 2 ? 7 : -7), ly, 7, 4, k % 2 ? 0.5 : -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    // 손잡이
    ctx.fillStyle = '#FFD34D';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private drawMound(ctx: CanvasRenderingContext2D, x: number, kind: 'ball' | 'log'): void {
    const look = this.look;
    // 언덕 그림 (굴 구멍이 왼쪽 = 굴러 나오는 쪽이 되게 뒤집음) + 공 바구니
    const mim = img(walkArt('mound'));
    if (mim) {
      const MW = 150, MH = MW * (mim.naturalHeight / mim.naturalWidth);
      ctx.save();
      ctx.translate(x, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(mim, -MW / 2, G + 3 - MH, MW, MH);
      ctx.restore();
      const bim = kind === 'ball' ? img(walkArt('mound-basket')) : null;
      if (bim) ctx.drawImage(bim, x - 26, G - MH - 22, 52, 52 * (bim.naturalHeight / bim.naturalWidth));
      if (kind !== 'ball' || bim) return;
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.fillStyle = look.grassDark;
    ctx.beginPath();
    ctx.moveTo(x - 70, G);
    ctx.quadraticCurveTo(x, G - 90, x + 70, G);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (kind === 'ball') {
      // 공 바구니
      ctx.fillStyle = '#E2B07A';
      roundRect(ctx, x - 22, G - 66, 44, 26, 6);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawFence(ctx: CanvasRenderingContext2D, x: number, w: number, h: number): void {
    const look = this.look;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    // 울타리 그림 (SpriteCook, 지역 fence 모양별): 나무 = 통나무 · 싸리, 대나무 = 대나무 낮은 · 높은, 돌 = 돌담 낮은 · 높은 (높은 그림은 44 · 104 담 둘 다).
    // 그림을 가로로 조금 눌러 판정(두께 12)과 너무 차이 나지 않게 한다 (그래도 판정보다 넓다 — 넉넉한 쪽). 그림이 없으면 아래 코드 그림
    {
      const low = h <= SIZES.fenceLow;
      const name = look.fence === 'wood' ? (low ? 'fence-low' : 'fence-high')
        : look.fence === 'bamboo' ? (low ? 'fence-bamboo-low' : 'fence-bamboo-high')
        : (low ? 'fence-stone-low' : 'fence-stone-high');
      const im = img(walkArt(name));
      if (im) {
        const H = h + (low ? 8 : 6);
        const W = low ? H * 1.25 : Math.min(H * (im.naturalWidth / im.naturalHeight), H * (look.fence === 'stone' ? 0.6 : 0.5), w + 40);
        ctx.drawImage(im, x + w / 2 - W / 2, G + 2 - H, W, H);
        return;
      }
    }
    if (h <= SIZES.fenceLow) {
      if (look.fence === 'bamboo') {
        ctx.fillStyle = '#9CCB6A';
        roundRect(ctx, x, G - h, w, h + 4, 6);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + 2, G - h + 14);
        ctx.lineTo(x + w - 2, G - h + 14);
        ctx.stroke();
      } else {
        // 나무 말뚝 (뾰족)
        ctx.fillStyle = '#E2B07A';
        ctx.beginPath();
        ctx.moveTo(x, G + 2);
        ctx.lineTo(x, G - h + 8);
        ctx.lineTo(x + w / 2, G - h - 2);
        ctx.lineTo(x + w, G - h + 8);
        ctx.lineTo(x + w, G + 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#C98F58';
        ctx.fillRect(x - 8, G - h + 14, w + 16, 7);
        ctx.strokeRect(x - 8, G - h + 14, w + 16, 7);
      }
      return;
    }
    // 돌담 (위에 기와)
    ctx.fillStyle = '#B8B2A6';
    roundRect(ctx, x, G - h + 8, w, h - 4, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#D6D0C4';
    ctx.lineWidth = 2;
    for (let y = G - 18, r = 0; y > G - h + 14; y -= 18, r++) {
      const off = r % 2 ? 0 : w / 2;
      for (let xx = x + 2 - off; xx < x + w; xx += w) {
        const a = Math.max(x + 3, xx), b = Math.min(x + w - 3, xx + w - 2);
        if (b - a < 4) continue;
        roundRect(ctx, a, y, b - a, 14, 5);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.lineWidth = 3;
    ctx.fillStyle = look.fence === 'bamboo' ? '#6CC6B5' : '#5B6B86';
    roundRect(ctx, x - 8, G - h, w + 16, 14, 6);
    ctx.fill();
    ctx.stroke();
  }

  private drawDrum(ctx: CanvasRenderingContext2D, i: number): void {
    const d = this.run.world.drums[i];
    const hit = this.drumHit.get(i);
    const e = hit == null ? 1 : Math.min(1, (this.T - hit) / 0.25);
    const sq = 1 - 0.35 * Math.sin(e * Math.PI) * (1 - e);
    const h = SIZES.drumH * sq;
    const x = d.x, w = d.w;
    // 북 그림 (SpriteCook): 가죽 윗면 = 판정 윗면 (G - drumH - 4), 다리는 땅에 살짝 묻힌다. 밟힌 뒤 0.25초는 밟힌 그림
    const art = img(walkArt(e < 1 ? 'drum-hit' : 'drum'));
    if (art) {
      const W = w + 8;
      const H = W * (art.naturalHeight / art.naturalWidth);
      ctx.drawImage(art, x + w / 2 - W / 2, G - h - 6, W, H * (h / SIZES.drumH));
      return;
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    // 다리
    ctx.fillStyle = '#9A6A3A';
    ctx.fillRect(x + 8, G - 6, 6, 8);
    ctx.fillRect(x + w - 14, G - 6, 6, 8);
    // 몸통
    ctx.fillStyle = '#E8564A';
    roundRect(ctx, x + 2, G - h - 4, w - 4, h + 2, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFD34D';
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.arc(x + 12 + k * 13.3, G - h / 2 - 3, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // 가죽
    ctx.fillStyle = '#FFF4C2';
    ctx.beginPath();
    ctx.ellipse(x + w / 2, G - h - 4, w / 2, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 태극 점
    ctx.fillStyle = '#3D8BFF';
    ctx.beginPath();
    ctx.ellipse(x + w / 2, G - h - 4, 7, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawPlat(ctx: CanvasRenderingContext2D, i: number, t: number): void {
    const p = this.run.world.plats[i];
    const at = platAt(p, t);
    const look = this.look;
    // 그림 (SpriteCook): 오르내리는 돌판 + 돌 기둥, 물 위 뗏목. 구름 목장은 구름판 (오르내려도 · 계단이어도 기둥 없음), 장터 지붕은
    // 널빤지 (지붕 사이에 물결 뗏목이 뜨지 않게). 계단 칸 (규칙 4 'stairs', p.step) = 오르내리는 돌판과 같은 돌판 + 기둥
    // (물 위에 서 있는 기둥이라 뗏목과 헷갈리지 않게). 양 끝을 늘리지 않는 3조각 그리기
    const cloud = look.ground === 'cloud';
    const pillar = !cloud && !!(p.dy || p.step);
    const slab = cloud ? img(walkArt('plat-cloud')) : pillar ? img(walkArt('plat-stone'))
      : img(walkArt(look.ground === 'roof' ? 'plat-plank' : 'plat-raft'));
    if (slab) {
      if (pillar) {
        const pil = img(walkArt('plat-pillar'));
        if (pil) {
          const PW = 22, cellH = PW * (pil.naturalHeight / 3 / pil.naturalWidth);
          ctx.save();
          ctx.beginPath();
          ctx.rect(at.x + p.w / 2 - PW / 2 - 2, at.y + SIZES.platH - 4, PW + 4, G + 120 - at.y);
          ctx.clip();
          for (let y = at.y + SIZES.platH - 4; y < G + 120; y += cellH - 1) {
            ctx.drawImage(pil, 0, 0, pil.naturalWidth, pil.naturalHeight / 3, at.x + p.w / 2 - PW / 2, y, PW, cellH);
          }
          ctx.restore();
        }
      }
      const H = pillar ? SIZES.platH + 4 : SIZES.platH + 8;
      threeSlice(ctx, slab, at.x - 3, at.y - 3, p.w + 6, H);
      return;
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    if (p.step) {
      // 통나무 계단 칸 (그림이 없을 때): 물에서 솟은 통나무 기둥 + 둥근 통나무 윗면
      ctx.fillStyle = '#A8723F';
      ctx.fillRect(at.x + 6, at.y + SIZES.platH - 2, p.w - 12, G + 80 - at.y);
      ctx.strokeRect(at.x + 6, at.y + SIZES.platH - 2, p.w - 12, G + 80 - at.y);
      ctx.fillStyle = '#C98E55';
    } else if (p.dy) {
      // 오르내리는 돌판 + 기둥
      ctx.fillStyle = '#9AA3B2';
      ctx.fillRect(at.x + p.w / 2 - 8, at.y + SIZES.platH, 16, G + 80 - at.y);
      ctx.strokeRect(at.x + p.w / 2 - 8, at.y + SIZES.platH, 16, G + 80 - at.y);
      ctx.fillStyle = '#C9D1DD';
    } else ctx.fillStyle = look.ground === 'cloud' ? '#FFFFFF' : '#E2B07A';
    roundRect(ctx, at.x, at.y, p.w, SIZES.platH, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(42,26,16,0.18)';
    ctx.fillRect(at.x + 4, at.y + SIZES.platH - 6, p.w - 8, 3);
    if (!pillar) {
      // 물결 (뜬 뗏목)
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.moveTo(at.x - 6, at.y + SIZES.platH + 3);
      ctx.lineTo(at.x + p.w + 6, at.y + SIZES.platH + 3);
      ctx.stroke();
    }
  }

  private drawItem(ctx: CanvasRenderingContext2D, i: number, t: number): void {
    const it = this.run.world.items[i];
    if (has(this.run.s.got, i)) return;
    const bob = Math.sin(t / 12 + i) * 3;
    const x = it.x, y = it.y + bob;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    if (it.kind === 'pouch' || it.kind === 'gold') {
      const gold = it.kind === 'gold';
      if (gold) {
        ctx.save();
        ctx.globalAlpha = 0.35 + 0.2 * Math.sin(t / 8);
        ctx.fillStyle = '#FFE066';
        ctx.beginPath();
        ctx.arc(x, y, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      const art = img(propUrl(gold ? 'treasure' : 'pouch'));
      if (art) {
        const sz = gold ? 42 : 36;
        ctx.drawImage(art, x - sz / 2, y - sz / 2 + 1, sz, sz);
        return;
      }
      ctx.fillStyle = gold ? '#FFD34D' : '#FF4D6D';
      ctx.beginPath();
      ctx.moveTo(x - 6, y - 10);
      ctx.bezierCurveTo(x - 20, y - 4, x - 20, y + 16, x, y + 16);
      ctx.bezierCurveTo(x + 20, y + 16, x + 20, y - 4, x + 6, y - 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = gold ? '#F0A500' : '#FFD34D';
      ctx.beginPath();
      ctx.ellipse(x, y - 13, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = gold ? '#FFF4C2' : '#FFE066';
      ctx.beginPath();
      ctx.arc(x, y + 4, 4, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const im = img(propUrl(it.kind === 'bell' ? 'bell' : 'clock'));
    if (im) {
      const sz = it.kind === 'bell' ? 40 : 34;
      ctx.drawImage(im, x - sz / 2, y - sz / 2, sz, sz);
    } else {
      ctx.fillStyle = it.kind === 'bell' ? '#FFD34D' : '#9FD6FF';
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawEmitted(ctx: CanvasRenderingContext2D, i: number, t: number): void {
    const e = this.run.world.emitters[i];
    const maxAge = (e.range * SUB) / e.speed;
    for (const o of emittedAt(e, t)) {
      const age = t - (e.phase + o.k * e.period);
      const fade = Math.min(1, (maxAge - age) / 10, age / 6);
      if (fade <= 0) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, fade);
      const cy = o.y - e.r;
      ctx.translate(o.x, cy);
      if (e.kind === 'log') {
        ctx.rotate(-((e.x - o.x) / e.r));
        const im = img(propUrl('log'));
        if (im) ctx.drawImage(im, -e.r - 4, -e.r - 4, (e.r + 4) * 2, (e.r + 4) * 2 * (179 / 200));
        else {
          ctx.fillStyle = '#C89A5A';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, e.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        // 통통 공 (SpriteCook 그림, 없으면 빨강 · 흰 줄 코드 공)
        const sq = o.y >= GROUND_Y - 1 ? 0.85 : 1;
        ctx.scale(1 / sq, sq);
        ctx.rotate(-((e.x - o.x) / e.r));
        const bim = img(walkArt('ball'));
        if (bim) {
          ctx.drawImage(bim, -e.r - 2, -e.r - 2, (e.r + 2) * 2, (e.r + 2) * 2);
          ctx.restore();
          ctx.fillStyle = 'rgba(42,26,16,0.2)';
          ctx.beginPath();
          ctx.ellipse(o.x, G + 2, e.r * 0.8, 4, 0, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        ctx.fillStyle = '#FF4D6D';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, e.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, e.r, -0.5, 0.5);
        ctx.arc(0, 0, e.r, Math.PI - 0.5, Math.PI + 0.5);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, e.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      // 그림자
      ctx.fillStyle = 'rgba(42,26,16,0.2)';
      ctx.beginPath();
      ctx.ellipse(o.x, G + 2, e.r * 0.8, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawYokai(ctx: CanvasRenderingContext2D, i: number, t: number): void {
    const y = this.run.world.yokai[i];
    const p = yokaiAt(y, t);
    const q = yokaiAt(y, t + 2);
    const face = q.x < p.x ? -1 : 1;
    const im = img(yokaiUrl(this.look.yokai));
    // 144px 칸 2개짜리 옆모습 시트 (오른쪽 보기): 몸(약 104px)이 예전 그림(52px)만 하게 → 칸은 60px. 0.2초마다 칸을 바꾼다
    const sz = 60;
    const cell = Math.floor((t + y.phase) / 12) % 2;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(face, 1);
    if (im && this.look.night > 0) {
      // 밤 배경 그림이 어두워서 (그림자 요괴는 거의 같은 색) 뒤에 옅은 달빛 동그라미
      const g = ctx.createRadialGradient(0, -2, 4, 0, -2, 32);
      g.addColorStop(0, 'rgba(255,244,214,0.75)');
      g.addColorStop(1, 'rgba(255,244,214,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, -2, 32, 0, Math.PI * 2);
      ctx.fill();
    }
    if (im) ctx.drawImage(im, im.naturalWidth >= YOKAI_CELL * 2 ? cell * YOKAI_CELL : 0, 0, YOKAI_CELL, YOKAI_CELL, -sz / 2, -sz / 2 - 2, sz, sz);
    else {
      ctx.fillStyle = '#9FD6FF';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, SIZES.yokaiR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D): void {
    const s = this.run.s;
    const art = heroArt(this.hero);
    const x = s.x / SUB;
    const y = s.y / SUB;
    const face = s.face;
    const t = s.t;
    let alpha = s.safe > 0 && Math.floor(t / 4) % 2 ? 0.4 : 1;
    // 끝없는 모드가 빠짐 · 부딪힘으로 끝났으면 규칙은 멈춘 채라 모험 모드의 dead 연출을 화면 시계로 흘린다
    const endTicks = this.endT >= 0 ? (this.T - this.endT) * 60 : -1;
    const endDeath = endTicks >= 0 && (s.why === 'fall' || s.why === 'hit');
    if (endDeath) {
      this.drawDeath(ctx, art, Math.min(DEAD_TICKS, endTicks), face);
      return;
    }
    // 그림자 (땅 위일 때)
    if (s.mode !== MODE.dead && s.mode !== MODE.vine) {
      const above = Math.max(0, G - y);
      if (above < 200 && onGroundHere(this.run.world, x)) {
        ctx.fillStyle = `rgba(42,26,16,${0.25 * (1 - above / 220)})`;
        ctx.beginPath();
        ctx.ellipse(x, G + 2, 18 * (1 - above / 400), 5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (this.celebrate > 0) {
      const c = this.celebrate;
      const hop = c < 1.5 ? Math.abs(Math.sin((c / 0.5) * Math.PI)) * 36 : 0;
      drawHero(ctx, art, x, y - hop, HERO_H, hop > 4 ? FRAME.jumpUp : FRAME.idle, 1, { sy: hop > 4 ? 1.04 : 1 });
      return;
    }
    switch (s.mode) {
      case MODE.ground: {
        const moving = Math.abs(s.vx) > 80;
        // 달리기 칸은 그림 자체가 오르내린다 (달리기2 = 공중, 달리기4 = 낮게 웅크림) → 코드로 더 흔들지 않는다
        const sq = this.landSquash > 0 ? this.landSquash / LAND_SQUASH : 0;
        // 착지 순간은 웅크림(달리기4) 칸 + 살짝 눌림
        const f = sq > 0 ? FRAME.run4 : moving ? RUN_CYCLE[Math.floor(this.runPhase) % RUN_CYCLE.length] : FRAME.idle;
        const breathe = moving ? 1 : 1 + 0.015 * Math.sin(this.T * 3);
        drawHero(ctx, art, x, y, HERO_H, f, face, { sx: 1 + 0.06 * sq, sy: (1 - 0.08 * sq) * breathe, alpha });
        break;
      }
      case MODE.air: {
        const vy = s.vy / SUB;
        // 점프가 짧고 빨라서 (최고 8.5 px/틱) 오를 때 늘이기를 조금 세게, 내려올 때는 몸을 앞으로 기울인다
        // 오를 때 = 오름 칸, 꼭대기를 지나면 내림 칸 (그림이 자세를 보여 주니 늘이기 · 기울이기는 살짝만)
        const stretch = vy < 0 ? Math.min(0.06, -vy * 0.008) : 0;
        const rot = Math.max(-0.15, Math.min(0.15, vy * 0.015)) * face;
        drawHero(ctx, art, x, y, HERO_H, vy < 0 ? FRAME.jumpUp : FRAME.jumpDown, face, { sx: 1 - stretch * 0.6, sy: 1 + stretch, rot, pivot: 0.5, alpha });
        break;
      }
      case MODE.vine: {
        const v = this.run.world.vines[s.vine];
        const tip = v ? vineTip(v, t) : { x, y: y - BODY_H };
        const ang = v ? Math.atan2(tip.x - v.x, tip.y - v.y) : 0;
        // 매달리기 칸: 손(칸 맨 위)을 덩굴 끝에
        drawHero(ctx, art, tip.x, tip.y - 2, HERO_H * (art.sheet ? HANG_SCALE[this.hero] ?? 1 : 1), FRAME.hang, face, { rot: -ang, anchorY: HANG_Y, alpha });
        break;
      }
      case MODE.stumble: {
        // 끝없는 모드 울타리('fence'): 규칙이 멈춰 stun 이 줄지 않으니 화면 시계로 돈다
        const e = endTicks >= 0 ? Math.min(STUMBLE_TICKS, Math.floor(endTicks)) : STUMBLE_TICKS - s.stun;
        if (e < 26) drawHero(ctx, art, x, y, HERO_H, FRAME.hurt, face, { rot: -face * (e / 26) * Math.PI * 2, pivot: 0.45 });
        else {
          drawHero(ctx, art, x, y, HERO_H, FRAME.idle, face, { sy: 0.92 });
          // 빙글빙글 별
          for (let k = 0; k < 3; k++) {
            const a = this.T * 5 + (k * Math.PI * 2) / 3;
            star(ctx, x + Math.cos(a) * 20, y - HERO_H - 6 + Math.sin(a) * 5, 5, '#FFE066');
          }
        }
        break;
      }
      case MODE.dead:
        this.drawDeath(ctx, art, DEAD_TICKS - s.stun, face);
        break;
      default:
        drawHero(ctx, art, x, y, HERO_H, FRAME.idle, face, { alpha });
    }
    // 방울 (한 번 막아 줌)
    if (s.bell && s.mode !== MODE.dead) {
      const im = img(propUrl('bell'));
      const bx = x - face * 22, by = y - HERO_H - 4 + Math.sin(this.T * 5) * 3;
      if (im) ctx.drawImage(im, bx - 12, by - 12, 24, 24);
      else star(ctx, bx, by, 7, '#FFD34D');
    }
    alpha = 1;
  }

  /** 빠짐(물 속으로 가라앉기) · 부딪힘(튕겨 오르며 돌기). e = 그 뒤 지난 틱 (0…DEAD_TICKS) */
  private drawDeath(ctx: CanvasRenderingContext2D, art: ReturnType<typeof heroArt>, e: number, face: number): void {
    if (this.deathKind === 'splash') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(this.deathX - 80, -400, 160, WATER_Y + 400);
      ctx.clip();
      drawHero(ctx, art, this.deathX, WATER_Y + 10 + e * 1.6, HERO_H, FRAME.hurt, face, { alpha: Math.max(0, 1 - e / DEAD_TICKS), rot: 0.2 * Math.sin(e / 3) });
      ctx.restore();
    } else {
      const up = e * 5 - e * e * 0.16;
      drawHero(ctx, art, this.deathX - face * e * 1.5, this.deathY - up, HERO_H, FRAME.hurt, face, { rot: -face * e * 0.25, pivot: 0.5, alpha: Math.max(0, 1 - e / DEAD_TICKS) });
    }
  }

  private drawParts(ctx: CanvasRenderingContext2D): void {
    for (const p of this.parts) {
      const a = 1 - p.life / p.max;
      ctx.globalAlpha = Math.max(0, a);
      if (p.kind === 'star') star(ctx, p.x, p.y, p.r, p.color);
      else if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.r + p.life * 80, (p.r + p.life * 80) * 0.35, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (p.kind === 'dot' ? 1 + p.life : 1), 0, Math.PI * 2);
        ctx.fill();
        if (p.kind === 'drop') ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    for (const f of this.floats) {
      ctx.globalAlpha = Math.min(1, 2.2 - f.life * 2);
      text(ctx, f.text, f.x, f.y, f.big ? 28 : 20, f.color, true);
    }
    ctx.globalAlpha = 1;
  }
}

const has = (m: number[], i: number) => ((m[(i / 31) | 0] ?? 0) & (1 << i % 31)) !== 0;

function onGroundHere(w: World, x: number): boolean {
  const g = w.ground;
  let lo = 0, hi = g.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (g[m].x1 < x) lo = m + 1;
    else if (g[m].x0 > x) hi = m - 1;
    else return true;
  }
  return false;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, outline = false): void {
  ctx.font = `${size}px Jua, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (outline) {
    ctx.lineWidth = Math.max(3, size / 6);
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.strokeText(s, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/**
 * 배경 그림의 한 곳(cover.x ~ x+w, y0 ~ y1, 그림 px)을 옆 그림 반 폭(from ~ from+w/2)과 그 좌우 뒤집기로 덮는다.
 * 좌우 14px · 위 30px 는 흐리게 섞는다. f = 그림 px → 배경 타일 px.
 */
function coverPart(x: CanvasRenderingContext2D, im: HTMLImageElement, c: NonNullable<RegionLook['cover']>, f: number): void {
  const half = Math.round(c.w / 2);
  const h = Math.min(c.y1, Math.round(im.naturalHeight)) - c.y0;
  if (h <= 0 || half <= 0) return;
  const cv = document.createElement('canvas');
  cv.width = half * 2;
  cv.height = h;
  const p = cv.getContext('2d')!;
  p.drawImage(im, c.from, c.y0, half, h, 0, 0, half, h);
  p.save();
  p.translate(half * 2, 0);
  p.scale(-1, 1);
  p.drawImage(im, c.from, c.y0, half, h, 0, 0, half, h);
  p.restore();
  p.globalCompositeOperation = 'destination-in';
  const F = 14 / (half * 2);
  const gx = p.createLinearGradient(0, 0, half * 2, 0);
  gx.addColorStop(0, 'rgba(0,0,0,0)');
  gx.addColorStop(F, 'rgba(0,0,0,1)');
  gx.addColorStop(1 - F, 'rgba(0,0,0,1)');
  gx.addColorStop(1, 'rgba(0,0,0,0)');
  p.fillStyle = gx;
  p.fillRect(0, 0, half * 2, h);
  const gy = p.createLinearGradient(0, 0, 0, h);
  gy.addColorStop(0, 'rgba(0,0,0,0)');
  gy.addColorStop(Math.min(1, 30 / h), 'rgba(0,0,0,1)');
  gy.addColorStop(1, 'rgba(0,0,0,1)');
  p.fillStyle = gy;
  p.fillRect(0, 0, half * 2, h);
  x.drawImage(cv, c.x * f, c.y0 * f, half * 2 * f, h * f);
}

/** 가로로 긴 판 그림을 양 끝(그림 폭의 20%)은 비율 그대로, 가운데만 늘려 그린다 */
function threeSlice(ctx: CanvasRenderingContext2D, im: HTMLImageElement, x: number, y: number, w: number, h: number): void {
  const iw = im.naturalWidth, ih = im.naturalHeight;
  const cap = Math.round(iw * 0.2);
  const capW = Math.min(w / 2, cap * (h / ih));
  ctx.drawImage(im, 0, 0, cap, ih, x, y, capW, h);
  ctx.drawImage(im, iw - cap, 0, cap, ih, x + w - capW, y, capW, h);
  if (w - capW * 2 > 0.5) ctx.drawImage(im, cap, 0, iw - cap * 2, ih, x + capW, y, w - capW * 2, h);
}
