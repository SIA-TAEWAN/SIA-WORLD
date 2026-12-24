/**
 * 시아요괴행 판 그리기 (Canvas 2D). 판 상태(run.s)와 맵(run.world)만 보고 그린다 — 규칙은 건드리지 않는다.
 *
 * 화면: 기준 896×504 창(VIEW_W × VIEW_H, 규칙 2 — 마계촌 비율)을 화면 높이에 맞춰 s 배로 (play.ts resize). 창은 화면 **오른쪽 끝**에 붙여서,
 * 넓은 화면의 남는 폭은 모두 왼쪽 = 지나온 길(맵 밖이면 어둡게)만 보인다 — 앞으로 보이는 거리는 화면 비율과 상관없이 같다.
 * 카메라 = 판의 s.cx · s.cy (요괴가 깨어나는 범위가 카메라에 달려 있어서 판과 같은 값). 보스 방(1280)은 창보다 넓어서
 * 보스가 창 밖이면 가장자리에 화살표(공격 예고 중이면 빨간 '!')를 그린다.
 *
 * 그림: 캐릭터 = 공용 옆모습 시트 (hero.ts), 보스 12 · 요괴 18 = 이 게임 동작 시트 (못 읽으면 시아던전 시트) (assets.ts sheetOf, looks.ts FOE_ART · BOSS_ART),
 * 배경 · 지형 · 소품 (항아리 · 궤짝 · 깃발 · 문 · 열쇠 · 구슬 · 바위 · 함정 밑동 · 발판) = 이 게임 그림 (public/art, ASSETS.md).
 * 물 · 용암 = 속 무늬 그림을 물결 모양으로 채움 (drawLiquid), 투사체 · 적 탄 · 파도 = 그림 (public/art/shot, sprite).
 * 이 게임 그림을 못 읽으면 전에 쓰던 그림 (던전 시트 · 공용 지역 배경) 이나 코드 도형으로 그린다. 예고 표시는 읽기 쉽게 코드 도형 그대로.
 */
import {
  ADIR, BOSSES, BST, CHARS, CHEST_RISE, CRUMBLE, DEAD_TICKS, DOOR, FOES, FST, HAZARDS, ITEM_BLINK, ITEM_LIFE, MODE, SUB, T, TILE, VIEW_H, VIEW_W,
  bodyBox, bossBox, foeBox, hazardPhase, meleeBox, platPos, shotSpec, tileAt,
  type BossState, type Foe, type Run, type Shot, type YokaiEvent,
} from '../rules.ts';
import { artFailed, bgUrl, faceUrl, img, itemUrl, pfxUrl, propUrl, regionUrl, sheetOf, shotUrl, sideUrl, tileUrl, type FoeSheet, type ItemArt } from '../assets.ts';
import { PixelFx } from '../../../../shared/pixelfx.js';
import { FRAME, drawHero, heroArt } from './hero.ts';
import { BOSS_ART, FOE_ART, OWN_TINT, liquidOf, themeOf, type FoeArt, type ThemeLook } from './looks.ts';

export interface ViewBox { s: number; offX: number; offY: number; cssW: number; cssH: number; dpr: number }

/** 서 있는 캐릭터를 그릴 키 (px, 판정 몸 키 40) — 창 높이 504 의 약 12 % */
export const HERO_H = 60;
const BABY_H = 32;
const OUT = '#2A1A10';
const TAU = Math.PI * 2;

interface Particle {
  x: number; y: number; vx: number; vy: number; g: number; life: number; max: number; size: number; color: string;
  kind: 'dot' | 'ring' | 'text' | 'spark' | 'shard' | 'smoke';
  text?: string;
}
interface Flake { x: number; y: number; v: number; d: number; r: number }

/** 시트 하나 (그림 + 칸 정보) */
interface Sheet { img: HTMLImageElement | null; url: string; meta: FoeSheet }
const sheets = new Map<string, Sheet | null>();
function sheet(name: string): Sheet | null {
  let sh = sheets.get(name);
  if (sh === undefined) {
    const s = sheetOf(name);
    sh = s ? { img: null, url: s.url, meta: s.meta } : null;
    sheets.set(name, sh);
  }
  if (sh && !sh.img) sh.img = img(sh.url);
  return sh;
}
/** 칸 이름 (없으면 다음 이름) → 칸 번호 */
function cellOf(meta: FoeSheet, names: string[], i: number): number {
  for (const n of names) {
    const c = meta.cells[n];
    if (c?.length) return c[Math.abs(i) % c.length];
  }
  return 0;
}
/** 시트 한 칸: (x, y) = 발 가운데, h = 그릴 키, face 1 = 오른쪽 (시트는 왼쪽을 봄) */
/** 움직임 줄이기를 켠 기기: 새로 넣은 흔들림 · 번쩍임을 뺀다 */
const CALM = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function drawSheetCell(ctx: CanvasRenderingContext2D, sh: Sheet, cell: number, x: number, y: number, h: number, face: number, flash = 0): boolean {
  if (!sh.img) return false;
  const m = sh.meta;
  const k = h / (m.stand ?? m.idleH ?? m.fh);
  const sx = (cell % m.cols) * m.fw, sy = Math.floor(cell / m.cols) * m.fh;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(face > 0 ? -k : k, k);
  ctx.drawImage(sh.img, sx, sy, m.fw, m.fh, -m.cx, -m.foot, m.fw, m.fh);
  if (flash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha *= Math.min(1, flash);
    ctx.drawImage(sh.img, sx, sy, m.fw, m.fh, -m.cx, -m.foot, m.fw, m.fh);
  }
  ctx.restore();
  return true;
}

/** 이 게임 시트가 먼저 — 읽다가 실패했으면 (artFailed) 빌려 쓰던 시트. scale = 판정 키 대비 그릴 키 */
function pickSheet(own: string | null, ownScale: number, old: string | undefined, scale: number): { sh: Sheet | null; scale: number; own: boolean } {
  if (own) {
    const sh = sheet(own);
    if (sh && !artFailed(sh.url)) return { sh, scale: ownScale, own: true };
  }
  return { sh: old ? sheet(old) : null, scale, own: false };
}
const NO_ART: FoeArt = { scale: 1.2 };
function foeLook(id: string): { sh: Sheet | null; scale: number; own: boolean; art: FoeArt } {
  const art = FOE_ART[id] ?? NO_ART;
  return { ...pickSheet(art.own ? `own:foe/${art.own}` : null, art.ownScale ?? art.scale, art.sheet, art.scale), art };
}
function bossLook(id: string): { sh: Sheet | null; scale: number } {
  const a = BOSS_ART[id];
  return a ? pickSheet(`own:boss/${id}`, a.ownScale, a.sheet, a.scale) : { sh: null, scale: 1.3 };
}
/** 소품 그림 한 장을 (x, y, w, h) 에 — 아직이거나 못 읽었으면 false (부르는 쪽이 코드 도형으로) */
function prop(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, w: number, h: number): boolean {
  const p = img(propUrl(name));
  if (!p) return false;
  ctx.drawImage(p, x, y, w, h);
  return true;
}
/**
 * 투사체 그림 한 장을 (x, y) 가운데에: long = 긴 쪽 길이 (세계 px), rot = 돌림 (그림은 오른쪽으로 날아가는 모양), flip = 좌우 뒤집기.
 * 아직이거나 못 읽었으면 false (부르는 쪽이 코드 도형으로)
 */
function sprite(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, long: number, rot = 0, flip = false, sy = 1): boolean {
  const p = img(shotUrl(name));
  if (!p) return false;
  const k = long / Math.max(p.naturalWidth, p.naturalHeight);
  const w = p.naturalWidth * k, h = p.naturalHeight * k;
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.scale(flip ? -1 : 1, sy);
  ctx.drawImage(p, -w / 2, -h / 2, w, h);
  ctx.restore();
  return true;
}
/** 캐릭터 → 투사체 그림 */
const SHOT_ART: Record<string, string> = {
  rat: 'shuriken', rabbit: 'mochi', dragon: 'pearl', snake: 'poison', horse: 'spear', sheep: 'wool', rooster: 'feather', dog: 'bone', pig: 'gourd',
};
const BULLET_ART = ['fire', 'arrow', 'orb', 'drop', 'rock', 'icicle', 'meteor', 'shock'] as const;
/** 물결 높이 (칸 위에서 몇 px 아래가 수면인가) — 칸 경계에서도 이어지게 세계 x 로 */
const surfY = (x: number, t: number) => 6 + Math.sin(t * 2.2 + x * 0.045) * 2.2 + Math.sin(t * 1.3 - x * 0.1) * 1.1;
/** 지형 조각 그림 이름 (buildSection · 무너지는 바닥) */
const TILE_PARTS = ['plank', 'ladder', 'spike', 'ice', 'conv', 'crumble'] as const;

/** 캐릭터 색 (투사체 · 휘두르기) */
const CHAR_COLOR: Record<string, string> = {
  rat: '#CFD6DE', ox: '#F0A500', tiger: '#FF9A2E', rabbit: '#FFF8E8', dragon: '#6FD8FF', snake: '#9BDD4A', horse: '#E2D3B5', sheep: '#FFFFFF',
  monkey: '#E8564A', rooster: '#FFD34D', dog: '#FFF4C2', pig: '#7CC08A', cat: '#FF8FB1',
};

const free = (c: HTMLCanvasElement) => { c.width = 0; c.height = 0; };

export class Scene {
  readonly run: Run;
  readonly char: string;
  readonly look: ThemeLook;
  private parts: Particle[] = [];
  private flakes: Flake[] = [];
  private shake = 0;
  private time = 0;
  /** 화면 전체 번쩍임 (색 · 남은 초) */
  private flashCol = '#fff';
  private flashT = 0;
  /** 지형 칸 그림 (화면 하나 = 40칸씩) */
  private cache = new Map<number, HTMLCanvasElement>();
  private cacheQ = 0;
  /** 캐시를 만들 때 읽혀 있던 지형 그림 수 (늦게 읽히면 다시 만든다) */
  private cacheArt = -1;
  private dyn: { water: number[]; lava: number[] };
  /** 물 · 용암으로 그리는 칸 (수면 = 위 칸이 여기 없을 때) */
  private wet: { water: Set<number>; lava: Set<number> };
  private runFrame = 0;
  private landT = 0;
  /** pixelfx 효과 (세계 좌표). 근접 휘두르기 · 맞음 · 처치 · 폭발 · 아이템 · 체크포인트 · 보스 */
  private pfx = new PixelFx(pfxUrl);
  private meleeT = 0;
  /** 날씨를 마지막으로 움직인 this.time */
  private wxT = 0;
  /** 물 · 용암 무늬 (그림 하나에 하나씩) */
  private pats = new Map<HTMLImageElement, CanvasPattern | null>();
  /** 개발용: 판정 상자를 겹쳐 그린다 (?local=1 에서 `__yokai.play.scene.debug = true`) — 그림과 판정이 어긋났는지 볼 때 */
  debug = false;

  constructor(run: Run, char: string) {
    this.run = run;
    this.char = char;
    this.look = themeOf(run.world.def.theme);
    heroArt(char);
    img(bgUrl(run.world.def.theme));
    img(tileUrl(run.world.def.theme));
    for (const n of TILE_PARTS) img(tileUrl(n));
    const w = run.world;
    const liq = liquidOf(w.def.theme);
    img(tileUrl(liq.water));
    img(tileUrl('lava'));
    for (const n of BULLET_ART) img(shotUrl(n));
    img(shotUrl(liq.fireWave ? 'wave-fire' : 'wave'));
    if (SHOT_ART[char]) img(shotUrl(SHOT_ART[char]));
    img(propUrl('drip'));
    const water: number[] = [], lava: number[] = [];
    for (let i = 0; i < w.tiles.length; i++) {
      if (w.tiles[i] === T.water) water.push(i);
      else if (w.tiles[i] === T.lava) lava.push(i);
    }
    // 통나무 · 배가 놓인 칸은 맵 글자가 발판이라 빈칸이다 → 옆이 물(용암)이면 화면에서는 같이 채운다
    // (안 채우면 그 칸만 수면이 한 칸 아래로 꺼져 보였다, 주인 2026-12-09). 규칙의 칸(w.tiles)은 그대로.
    for (const p of w.plats) {
      const c = Math.floor(p.x / TILE), r = Math.floor(p.y / TILE);
      if (tileAt(w, c, r) !== T.empty) continue;
      const side = [tileAt(w, c - 1, r), tileAt(w, c + 1, r)];
      if (side.includes(T.water)) water.push(r * w.W + c);
      else if (side.includes(T.lava)) lava.push(r * w.W + c);
    }
    this.dyn = { water, lava };
    this.wet = { water: new Set(water), lava: new Set(lava) };
    // 이 게임 그림이 있으면 그것부터 받는다 (못 읽을 때만 foeLook 이 빌린 시트로 넘어간다)
    for (const f of new Set(w.foes.map(f => FOES[f.k].id))) foeLook(f);
    for (const b of w.def.bosses) bossLook(b);
    sheet('caster');
    this.pfx.load(['slash', 'cleave', 'claw', 'thrust', 'spin', 'hit', 'crit', 'poof', 'boom', 'collect', 'heal', 'smite', 'confetti']);
  }

  /**
   * 효과 하나 (너무 많으면 건너뛴다). follow: true 면 플레이어를 따라간다 — x, y 를 지금 플레이어 자리에서 떨어진 거리로 넣어 두고
   * draw 에서 그 장의 플레이어 자리에 더한다 (세계 좌표에 두면 달리는 동안 휘두르기 · 레벨업 · 열쇠 효과가 뒤에 남았다).
   */
  private fx(name: string, x: number, y: number, o: { scale?: number; flip?: boolean; angle?: number; delay?: number; center?: boolean; speed?: number; follow?: boolean } = {}) {
    if (this.pfx.list.length >= 40) return;
    const s = this.run.s;
    if (o.follow) this.pfx.play(name, x - s.x / SUB, y - s.y / SUB, o);
    else this.pfx.play(name, x, y, o);
  }

  // ---------------------------------------------------------------- 사건 → 연출

  event(e: YokaiEvent): void {
    const w = this.run.world;
    const s = this.run.s;
    switch (e.type) {
      case 'land': this.landT = 0.12; this.dust(s.x / SUB, s.y / SUB, 5, '#E2D3B5'); break;
      case 'jump': this.dust(s.x / SUB, s.y / SUB, 3, '#E2D3B5'); break;
      case 'hit': this.burst(e.x, e.y - 14, 6, '#FFF4C2', 'spark'); this.fx('hit', e.x, e.y - 14, { center: true, scale: 1, flip: e.x < s.x / SUB }); break;
      case 'kill':
        this.fx('poof', e.x, e.y, { scale: 1.15 });
        this.burst(e.x, e.y - 16, 12, '#B388FF', 'smoke');
        this.burst(e.x, e.y - 16, 8, '#FFE066', 'spark');
        if (e.score) this.text(e.x, e.y - 40, `+${e.score}`, '#FFE066');
        // 덩치 큰 요괴 (체력 3 이상 · 점수 250 이상): 고리가 퍼지고 화면이 살짝 흔들린다
        if (!CALM && FOES.some(d => d.id === e.foe && (d.hp >= 3 || d.score >= 250))) { this.ring(e.x, e.y - 16, 44, '#FFE066'); this.burst(e.x, e.y - 16, 8, '#FFFFFF', 'shard'); this.shakeBy(4); }
        break;
      case 'block': this.burst(e.x, e.y, 8, '#FFFFFF', 'spark'); this.ring(e.x, e.y, 18, '#FFE066'); break;
      case 'boom': this.fx('boom', e.x, e.y + 10, { scale: Math.max(0.45, Math.min(1.4, e.r / 45)) }); this.ring(e.x, e.y - 6, Math.max(18, e.r), '#FFB24D'); this.burst(e.x, e.y - 8, 12, '#FF9A2E', 'spark'); this.shakeBy(e.r > 30 ? 6 : 2); break;
      case 'open': {
        const b = w.boxes[e.index];
        if (b) this.burst(b.x, b.y - 14, 10, b.kind === 0 ? '#B0703A' : '#D9A05B', 'shard');
        break;
      }
      case 'rise': { const b = w.boxes[e.index]; if (b) this.dust(b.x, b.y, 10, '#C9B48E'); break; }
      case 'trap': this.burst(e.x, e.y - 20, 16, '#8A5AD6', 'smoke'); break;
      case 'item': this.fx('collect', e.x, e.y + 4, { scale: 1 }); if (e.score) this.text(e.x, e.y - 30, `+${e.score}`, '#FFE066'); this.burst(e.x, e.y - 12, 8, '#FFF4C2', 'spark'); break;
      case 'bubble': this.ring(s.x / SUB, s.y / SUB - 22, 34, '#9FD6FF'); break;
      case 'bubblePop': this.popBubble(s.x / SUB, s.y / SUB - 22); break;
      case 'lvUp': this.fx('heal', s.x / SUB, s.y / SUB, { scale: 1.3, follow: true }); this.ring(s.x / SUB, s.y / SUB - 22, 40, '#FFD34D'); this.burst(s.x / SUB, s.y / SUB - 24, 14, '#FFD34D', 'spark'); if (!CALM) { this.flash('#FFE9A3', 0.22); this.ring(s.x / SUB, s.y / SUB - 22, 80, '#FFF4C2'); } break;
      case 'transform': case 'untransform': this.burst(s.x / SUB, s.y / SUB - 16, 16, '#FF8FB1', 'smoke'); break;
      case 'die':
        this.fx('crit', e.x, e.y - 20, { center: true, scale: 0.9 });
        this.burst(e.x, e.y - 20, 18, '#FFFFFF', 'spark');
        this.shakeBy(10);
        this.flash('#FF4D6D', 0.25);
        break;
      case 'respawn': this.ring(s.x / SUB, s.y / SUB - 22, 40, '#FFFFFF'); break;
      case 'checkpoint': { const c = w.cps[e.index - 1]; if (c) { this.fx('smite', c.x, c.y, { scale: 0.8 }); this.burst(c.x, c.y - 50, 16, '#FFD34D', 'spark'); this.ring(c.x, c.y - 30, 40, '#FFD34D'); } break; }
      case 'crumble': this.dust(e.x, e.y, 6, '#9A8C7E'); break;
      case 'bossIntro': this.shakeBy(8); this.flash('#2A1A10', 0.35); break;
      case 'bossHit': {
        // 사건에 자리가 없어서 보스 몸에서 플레이어 쪽 가장자리, 몸 위쪽 40% 높이에 (화면만)
        const b = s.boss;
        if (!b) break;
        const [bx0, by0, bx1, by1] = bossBox(b);
        const left = s.x / SUB < (bx0 + bx1) / 2;
        const hx = (left ? bx0 + 8 : bx1 - 8) + (Math.random() - 0.5) * 10;
        const hy = by0 + (by1 - by0) * 0.4 + (Math.random() - 0.5) * 16;
        this.burst(hx, hy, 8, '#FFF4C2', 'spark');
        this.fx('hit', hx, hy, { center: true, scale: 1.3, flip: !left });
        break;
      }
      case 'bossDie': {
        const b = s.boss;
        if (b) for (let i = 0; i < 3; i++) this.fx('boom', b.x / SUB + (i - 1) * 40, b.y / SUB + 10, { scale: 1.1, delay: i * 0.15 });
        if (b) { for (let i = 0; i < 4; i++) this.burst(b.x / SUB + (i - 1.5) * 20, b.y / SUB - 40, 14, i % 2 ? '#FFD34D' : '#FF9A2E', 'spark'); }
        this.shakeBy(14);
        this.flash('#FFFFFF', 0.4);
        break;
      }
      case 'key': this.burst(e.x, e.y, 14, '#FFD34D', 'spark'); break;
      case 'keyGet': this.fx('collect', s.x / SUB, s.y / SUB, { scale: 1.1, follow: true }); this.ring(s.x / SUB, s.y / SUB - 22, 46, '#FFD34D'); break;
      case 'clear': {
        const cx = s.x / SUB, cy = s.y / SUB;
        this.flash('#FFF4C2', 0.5); this.fx('confetti', cx, cy - 60, { scale: 1.4 });
        // 색종이를 더: 양옆 · 위에서도 터지고 색 조각이 흩날린다
        if (!CALM) {
          for (const [dx, dy, sc] of [[-170, -100, 1.1], [170, -110, 1.2], [-70, -180, 1], [80, -190, 1.05]]) this.fx('confetti', cx + dx, cy + dy, { scale: sc });
          for (const col of ['#FFD34D', '#FF8FB1', '#7FD4FF', '#8FE08A', '#FFFFFF']) this.burst(cx, cy - 60, 9, col, 'shard');
          this.ring(cx, cy - 30, 80, '#FFE066');
        }
        break;
      }
      default: break;
    }
  }

  private shakeBy(n: number) { this.shake = Math.max(this.shake, n); }
  private flash(col: string, t: number) { this.flashCol = col; this.flashT = t; }
  private add(p: Partial<Particle> & { x: number; y: number }) {
    if (this.parts.length > 400) this.parts.shift();
    this.parts.push({ vx: 0, vy: 0, g: 0, life: 0.5, size: 3, color: '#fff', kind: 'dot', ...p, max: p.life ?? 0.5 });
  }
  private burst(x: number, y: number, n: number, color: string, kind: Particle['kind']) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = 60 + Math.random() * 160;
      const life = kind === 'smoke' ? 0.6 + Math.random() * 0.3 : 0.35 + Math.random() * 0.3;
      this.add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (kind === 'shard' ? 120 : 0), g: kind === 'shard' ? 600 : kind === 'smoke' ? -40 : 0, life, size: kind === 'smoke' ? 7 + Math.random() * 6 : 2 + Math.random() * 3, color, kind });
    }
  }
  private dust(x: number, y: number, n: number, color: string) {
    for (let i = 0; i < n; i++) this.add({ x: x + (Math.random() - 0.5) * 16, y: y - 2, vx: (Math.random() - 0.5) * 90, vy: -20 - Math.random() * 40, g: 40, life: 0.4, size: 3 + Math.random() * 3, color, kind: 'smoke' });
  }
  private ring(x: number, y: number, r: number, color: string) { this.add({ x, y, life: 0.4, size: r, color, kind: 'ring' }); }
  private text(x: number, y: number, t: string, color: string) { this.add({ x, y, vy: -50, life: 0.9, size: 18, color, kind: 'text', text: t }); }
  private popBubble(x: number, y: number) {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      this.add({ x: x + Math.cos(a) * 30, y: y + Math.sin(a) * 30, vx: Math.cos(a) * 140, vy: Math.sin(a) * 140, life: 0.35, size: 3, color: '#CDEBFF', kind: 'dot' });
    }
    this.ring(x, y, 40, '#CDEBFF');
  }

  /** 프레임마다 (초) */
  tick(dt: number): void {
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 40);
    if (this.flashT > 0) this.flashT -= dt;
    if (this.landT > 0) this.landT -= dt;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'smoke') { p.vx *= 0.92; p.vy *= 0.92; }
    }
    const s = this.run.s;
    if (s.mode === MODE.ground && s.vx !== 0) this.runFrame += dt * 11;
    this.pfx.update(dt);
    // 근접 휘두르기가 새로 시작되면 pixelfx 베기 (drawSwing 의 코드 빛 · 선도 그대로 함께 그린다)
    const m = s.melee;
    const L = CHARS[s.char].lv[s.lv - 1];
    if (m && m.t > 0 && L.melee && m.t > this.meleeT) this.swingFx(meleeBox(s, L.melee, m.dir), s.face, m.dir, s.lv);
    this.meleeT = m && m.t > 0 ? m.t : 0;
  }

  /** 근접 공격 pixelfx (주인 2026-12-08: 픽셀 효과, 작은 효과는 크게) — 맞는 상자보다 조금 크게 */
  private swingFx(box: readonly number[], face: number, dir: number, lv: number) {
    const char = this.run.s.char;
    const name = char === 'ox' ? 'cleave' : char === 'tiger' || char === 'cat' ? 'claw' : char === 'monkey' ? (lv >= 3 ? 'spin' : 'thrust') : 'slash';
    const [x0, y0, x1, y1] = box;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const span = dir === ADIR.fwd ? x1 - x0 : y1 - y0;
    const w = { cleave: 100, claw: 60, spin: 150, thrust: 120, slash: 90 }[name] ?? 90;
    const scale = Math.max(0.5, (span * 1.5) / w);
    const angle = dir === ADIR.up ? -Math.PI / 2 * face : dir === ADIR.down ? Math.PI / 2 * face : 0;
    // 그림 한가운데를 맞는 상자 한가운데에 (기준점으로 두면 위·아래 · 원숭이 봉에서 상자 밖으로 40~70px 비껴 갔다)
    // 플레이어를 따라가고 두 배 빠르게 (0.8~1.0초짜리라 달리면 140px 뒤에 남았고, 다음 휘두르기와 겹쳤다)
    this.fx(name, cx, cy, { center: true, scale, flip: face < 0, angle, follow: true, speed: 2 });
  }

  // ---------------------------------------------------------------- 그리기

  draw(ctx: CanvasRenderingContext2D, v: ViewBox): void {
    const s = this.run.s;
    const w = this.run.world;
    const d = v.dpr;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = '#120C10';
    ctx.fillRect(0, 0, v.cssW, v.cssH);
    const shx = this.shake ? (Math.random() - 0.5) * this.shake : 0;
    const shy = this.shake ? (Math.random() - 0.5) * this.shake : 0;
    const camX = s.cx, camY = s.cy;
    this.drawBackground(ctx, v, camX);
    // 세계 좌표로
    const ox = v.offX - camX * v.s + shx, oy = v.offY - camY * v.s + shy;
    ctx.setTransform(d * v.s, 0, 0, d * v.s, d * ox, d * oy);
    const x0 = camX - v.offX / v.s - 8, x1 = camX + (v.cssW - v.offX) / v.s + 8;
    const y0 = camY - v.offY / v.s - 8, y1 = camY + (v.cssH - v.offY) / v.s + 8;
    this.drawTiles(ctx, v, x0, x1, y0, y1);
    this.drawHazards(ctx, false);
    this.drawPlats(ctx);
    this.drawProps(ctx);
    this.drawItems(ctx);
    this.drawMarks(ctx);
    this.drawFoes(ctx, x0, x1);
    this.drawBoss(ctx);
    this.drawHazards(ctx, true);
    this.drawShots(ctx);
    this.drawPlayer(ctx);
    this.drawBullets(ctx);
    this.drawParticles(ctx);
    const fpx = s.x / SUB, fpy = s.y / SUB;
    this.pfx.draw(ctx, it => it.follow ? [fpx + it.x, fpy + it.y, 1] : [it.x, it.y, 1]);
    this.drawBossEdge(ctx, camX, x0, x1, camY);
    if (this.debug) this.drawDebug(ctx);
    // 맵 밖 (왼쪽 · 오른쪽 · 아래)
    ctx.fillStyle = 'rgba(10,6,10,0.88)';
    if (x0 < 0) ctx.fillRect(x0, y0, -x0, y1 - y0);
    if (x1 > w.wpx) ctx.fillRect(w.wpx, y0, x1 - w.wpx, y1 - y0);
    // 어두운 동굴: 등불 둘레만
    ctx.setTransform(d, 0, 0, d, 0, 0);
    if (w.def.dark) {
      const px = ox + (s.x / SUB) * v.s, py = oy + (s.y / SUB - 22) * v.s;
      // 등불 반지름은 창 높이에 맞춰 (규칙 1 의 720 창에서 380)
      const r = ((s.mode === MODE.dead ? 260 : 380 + Math.sin(this.time * 7) * 8) * VIEW_H / 720) * v.s;
      const g = ctx.createRadialGradient(px, py, r * 0.45, px, py, r);
      g.addColorStop(0, 'rgba(8,4,2,0)');
      g.addColorStop(1, 'rgba(8,4,2,0.86)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, v.cssW, v.cssH);
      // 요괴 눈 · 보스는 어둠 속에서도 희미하게 — 등불 안에서는 그림에 눈이 있으니 끈다 (얼굴 위에 노란 점이 겹쳐 보였다)
      for (const f of s.foes) {
        // 눈 높이 = 그린 키의 ≈ 3/4 (이 게임 시트는 판정 키 × ownScale 로 크게 그려서, 판정 키 기준이면 배 · 가슴에 눈이 떴다)
        const look = foeLook(FOES[f.k].id);
        const eyeH = look.own && FOES[f.k].kind !== 'flyer' ? FOES[f.k].h * look.scale * 0.76 : FOES[f.k].h * 0.7;
        const fx = ox + (f.x / SUB) * v.s, fy = oy + (f.y / SUB - eyeH) * v.s;
        const far = (Math.hypot(fx - px, fy - py) / r - 0.55) / 0.25;
        if (far <= 0) continue;
        ctx.fillStyle = `rgba(255,220,90,${0.8 * Math.min(1, far)})`;
        for (const dx of [-4, 4]) { ctx.beginPath(); ctx.arc(fx + dx * v.s, fy, 2.2 * v.s, 0, TAU); ctx.fill(); }
      }
    }
    // 노치 쪽 가장자리 · 넓은 화면의 지나온 길은 조금 어둡게 (앞쪽 창만 또렷하게)
    if (v.offX > 4) {
      const g = ctx.createLinearGradient(0, 0, v.offX, 0);
      g.addColorStop(0, 'rgba(10,6,10,0.55)');
      g.addColorStop(1, 'rgba(10,6,10,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, v.offX, v.cssH);
    }
    this.drawWeather(ctx, v);
    if (this.flashT > 0) {
      ctx.globalAlpha = Math.min(1, this.flashT * 2.5) * 0.6;
      ctx.fillStyle = this.flashCol;
      ctx.fillRect(0, 0, v.cssW, v.cssH);
      ctx.globalAlpha = 1;
    }
  }

  private drawDebug(ctx: CanvasRenderingContext2D): void {
    const s = this.run.s;
    ctx.lineWidth = 1;
    const box = (b: readonly number[], col: string) => { ctx.strokeStyle = col; ctx.strokeRect(b[0] + 0.5, b[1] + 0.5, b[2] - b[0], b[3] - b[1]); };
    box(bodyBox(s), '#00FF66');
    for (const f of s.foes) box(foeBox(f), '#FF00FF');
    if (s.boss) box(bossBox(s.boss), '#FF0000');
    for (const b of s.bullets) box([b.x / SUB - b.hw, b.y / SUB - b.hh, b.x / SUB + b.hw, b.y / SUB + b.hh], '#FFFF00');
    for (const sh of s.shots) { const sp = shotSpec(s.char as never, sh); box([sh.x / SUB - sp.hw, sh.y / SUB - sp.hh, sh.x / SUB + sp.hw, sh.y / SUB + sp.hh], '#00FFFF'); }
  }

  // ---------- 배경

  private drawBackground(ctx: CanvasRenderingContext2D, v: ViewBox, camX: number): void {
    const L = this.look;
    const g = ctx.createLinearGradient(0, 0, 0, v.cssH);
    g.addColorStop(0, L.sky[0]);
    g.addColorStop(1, L.sky[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, v.cssW, v.cssH);
    // 이 게임 배경 (화면 높이를 꽉 채움) — 못 읽으면 공용 지역 그림 (땅 띠를 잘라 내고 테마 색을 진하게 덮음)
    const ownUrl = bgUrl(this.run.world.def.theme);
    let pic = img(ownUrl);
    const own = !artFailed(ownUrl);
    if (!own) pic = img(regionUrl(L.bg));
    const hz = own ? 1 : L.horizon;
    if (pic) {
      const k = v.cssH / (pic.naturalHeight * hz);
      const tw = pic.naturalWidth * k;
      let x = -((camX * v.s * 0.2) % tw);
      if (x > 0) x -= tw;
      for (; x < v.cssW; x += tw) ctx.drawImage(pic, 0, 0, pic.naturalWidth, pic.naturalHeight * hz, x, 0, tw + 1, v.cssH);
    }
    ctx.globalAlpha = own && pic ? L.tintA * OWN_TINT : L.tintA;
    ctx.fillStyle = L.tint;
    ctx.fillRect(0, 0, v.cssW, v.cssH);
    ctx.globalAlpha = 1;
    // 달 (밤 테마 — 이 게임 배경에는 달이 그려져 있다)
    if (!own && ['bamboo', 'swamp'].includes(this.run.world.def.theme)) {
      const mx = v.cssW * 0.78 - ((camX * v.s * 0.05) % 200), my = v.cssH * 0.18, r = v.cssH * 0.07;
      const mg = ctx.createRadialGradient(mx, my, r * 0.4, mx, my, r * 3);
      mg.addColorStop(0, 'rgba(255,244,194,.45)');
      mg.addColorStop(1, 'rgba(255,244,194,0)');
      ctx.fillStyle = mg;
      ctx.fillRect(mx - r * 3, my - r * 3, r * 6, r * 6);
      ctx.fillStyle = this.run.world.def.theme === 'underworld' ? '#FF8FA8' : '#FFF4C2';
      ctx.beginPath(); ctx.arc(mx, my, r, 0, TAU); ctx.fill();
    }
    // 아래쪽 어둡게 (땅이 잘 보이게)
    const b = ctx.createLinearGradient(0, v.cssH * 0.45, 0, v.cssH);
    b.addColorStop(0, 'rgba(20,10,20,0)');
    b.addColorStop(1, 'rgba(20,10,20,0.45)');
    ctx.fillStyle = b;
    ctx.fillRect(0, 0, v.cssW, v.cssH);
  }

  /** 지형 그림 캐시를 비운다 — 아이폰 Safari 는 캔버스 메모리 총량이 작아 width 0 으로 바로 돌려준다 */
  dropCache(): void {
    for (const c of this.cache.values()) free(c);
    this.cache.clear();
  }

  // ---------- 지형

  private drawTiles(ctx: CanvasRenderingContext2D, v: ViewBox, x0: number, x1: number, y0: number, y1: number): void {
    const w = this.run.world;
    const q = Math.max(1, Math.min(2, Math.ceil(v.s * v.dpr * 2) / 2));
    let art = img(tileUrl(w.def.theme)) ? 1 : 0;
    for (const n of TILE_PARTS) if (img(tileUrl(n))) art++;
    if (q !== this.cacheQ || art !== this.cacheArt) { this.dropCache(); this.cacheQ = q; this.cacheArt = art; }
    const SW = 40 * TILE;
    const i0 = Math.max(0, Math.floor(x0 / SW)), i1 = Math.min(Math.ceil(w.W / 40) - 1, Math.floor(x1 / SW));
    for (let i = i0; i <= i1; i++) {
      let c = this.cache.get(i);
      if (!c) {
        c = this.buildSection(i, q);
        this.cache.set(i, c);
        if (this.cache.size > 5) {
          for (const [k, old] of this.cache) if (k < i0 || k > i1) { free(old); this.cache.delete(k); if (this.cache.size <= 5) break; }
        }
      }
      ctx.drawImage(c, 0, 0, c.width, c.height, i * SW, 0, c.width / q, c.height / q);
    }
    // 움직이는 칸: 물 · 용암 · 무너지는 바닥
    const s = this.run.s;
    const vis = (c: number, r: number) => c * TILE + TILE >= x0 && c * TILE <= x1 && r * TILE + TILE >= y0 && r * TILE <= y1;
    for (const kind of ['water', 'lava'] as const) this.drawLiquid(ctx, kind, vis);
    for (let k = 0; k < w.crumbles.length; k++) {
      const idx = w.crumbles[k];
      const c = idx % w.W, r = (idx / w.W) | 0;
      if (!vis(c, r)) continue;
      const st = s.crum[k];
      if (st > CRUMBLE.shake) continue;
      const jx = st > 0 ? Math.sin(st * 1.7) * 2 : 0;
      const x = c * TILE + jx, y = r * TILE;
      const cp = img(tileUrl('crumble'));
      if (cp) ctx.drawImage(cp, x, y - 1, TILE, 15);
      else {
        ctx.fillStyle = this.look.plank;
        ctx.fillRect(x, y, TILE, 14);
        ctx.strokeStyle = OUT;
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, TILE - 2, 12);
        ctx.beginPath();
        ctx.moveTo(x + 10, y + 2); ctx.lineTo(x + 14, y + 7); ctx.lineTo(x + 11, y + 13);
        ctx.moveTo(x + 22, y + 2); ctx.lineTo(x + 19, y + 9);
        ctx.stroke();
      }
      if (st > 0) { ctx.fillStyle = 'rgba(255,77,109,.35)'; ctx.fillRect(x, y, TILE, 14); }
    }
  }

  /**
   * 물 · 용암: 보이는 칸을 길 하나로 모아 (수면 칸은 물결 모양) 속 무늬 그림으로 한 번에 채운다 — 무늬는 천천히 흐르고,
   * 수면에는 밝은 물마루 선. 그림을 못 읽으면 예전 색 면. 판정 칸은 그대로다 (화면만).
   */
  private drawLiquid(ctx: CanvasRenderingContext2D, kind: 'water' | 'lava', vis: (c: number, r: number) => boolean): void {
    const w = this.run.world;
    const t = this.time;
    const cells = this.dyn[kind];
    if (!cells.length) return;
    const liq = liquidOf(w.def.theme);
    const body = new Path2D(), crest = new Path2D();
    const tops: number[] = [];
    let any = false;
    for (const idx of cells) {
      const c = idx % w.W, r = (idx / w.W) | 0;
      if (!vis(c, r)) continue;
      any = true;
      const x = c * TILE, y = r * TILE;
      if (this.wet[kind].has(idx - w.W)) { body.rect(x, y, TILE, TILE); continue; }
      tops.push(idx);
      body.moveTo(x, y + TILE);
      for (let k = 0; k <= 4; k++) { const px = x + k * 8; body.lineTo(px, y + surfY(px, t)); }
      body.lineTo(x + TILE, y + TILE);
      body.closePath();
      crest.moveTo(x, y + surfY(x, t));
      for (let k = 1; k <= 4; k++) { const px = x + k * 8; crest.lineTo(px, y + surfY(px, t)); }
    }
    if (!any) return;
    const pic = img(tileUrl(kind === 'water' ? liq.water : 'lava'));
    let pat: CanvasPattern | null = null;
    if (pic) {
      pat = this.pats.get(pic) ?? null;
      if (!this.pats.has(pic)) { pat = ctx.createPattern(pic, 'repeat'); this.pats.set(pic, pat); }
    }
    ctx.save();
    if (pat) {
      // 그림 384 px = 6칸 (192 px). 두 겹을 다른 빠르기로 흘려서 일렁이게
      const flow = kind === 'water' ? 14 : 5;
      const set = (dx: number, dy: number) => { try { pat!.setTransform(new DOMMatrix([0.5, 0, 0, 0.5, dx, dy])); } catch { /* 옛 브라우저: 멈춘 무늬 */ } };
      ctx.globalAlpha = kind === 'water' ? 0.9 : 1;
      ctx.fillStyle = pat;
      set(-((t * flow) % 192), Math.sin(t * 0.8) * 3);
      ctx.fill(body);
      ctx.globalAlpha = kind === 'water' ? 0.3 : 0.35;
      set((t * flow * 0.6) % 192 + 70, 96 + Math.cos(t * 0.7) * 3);
      ctx.fill(body);
      ctx.globalAlpha = 1;
      if (liq.shade > 0 && kind === 'water') { ctx.fillStyle = `rgba(12,10,32,${liq.shade})`; ctx.fill(body); }
    } else {
      ctx.fillStyle = kind === 'water' ? 'rgba(70,150,210,0.72)' : '#E8501A';
      ctx.fill(body);
    }
    // 수면: 어두운 밑줄 + 밝은 물마루 (용암은 노란 불빛)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.translate(0, 3);
    ctx.strokeStyle = kind === 'water' ? 'rgba(20,50,90,.28)' : 'rgba(150,40,10,.5)';
    ctx.lineWidth = 2.5;
    ctx.stroke(crest);
    ctx.translate(0, -3);
    ctx.strokeStyle = kind === 'water' ? liq.foam : '#FFE27A';
    ctx.lineWidth = 3;
    ctx.stroke(crest);
    for (const idx of tops) {
      const c = idx % w.W, r = (idx / w.W) | 0;
      const x = c * TILE, y = r * TILE;
      if (kind === 'lava') {
        // 위로 번지는 열기 + 터지는 방울
        const g = ctx.createLinearGradient(0, y - 14, 0, y + 8);
        g.addColorStop(0, 'rgba(255,150,40,0)');
        g.addColorStop(1, `rgba(255,170,50,${0.22 + 0.06 * Math.sin(t * 3)})`);
        ctx.fillStyle = g;
        ctx.fillRect(x, y - 14, TILE, 22);
        const ph = (t * 0.7 + ((c * 37) % 10) / 10) % 1;
        if ((c * 7 + Math.floor(t * 0.7 + ((c * 37) % 10) / 10)) % 3 === 0) {
          const bx = x + 8 + ((c * 13) % 16), br = 2 + ph * 4;
          ctx.fillStyle = '#FFD34D';
          ctx.strokeStyle = '#B23A0E';
          ctx.lineWidth = 1.5;
          ctx.globalAlpha = ph > 0.85 ? (1 - ph) / 0.15 : 1;
          ctx.beginPath(); ctx.arc(bx, y + surfY(bx, t) - br * 0.3, br, 0, TAU); ctx.fill(); ctx.stroke();
          ctx.globalAlpha = 1;
        }
      } else if ((c * 5 + r) % 4 === 0) {
        // 반짝임 (가끔)
        const u = (t * 0.5 + ((c * 29) % 10) / 10) % 1;
        if (u < 0.35) {
          const gx = x + 6 + ((c * 11) % 20);
          ctx.fillStyle = `rgba(255,255,255,${Math.sin((u / 0.35) * Math.PI) * 0.8})`;
          ctx.fillRect(gx, y + surfY(gx, t) + 5, 7, 2);
        }
      }
    }
    ctx.restore();
  }

  /** 화면 하나(40칸)의 멈춰 있는 지형을 그림 한 장으로 */
  private buildSection(i: number, q: number): HTMLCanvasElement {
    const w = this.run.world;
    const L = this.look;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(40 * TILE * q);
    cv.height = Math.ceil(w.hpx * q);
    const g = cv.getContext('2d')!;
    g.scale(q, q);
    const solidish = (c: number, r: number) => { const t = tileAt(w, c, r); return t === T.solid || t === T.ice || t === T.convL || t === T.convR; };
    const c0 = i * 40;
    // 그림: 테마 지형 (384×432: 위 = 속 무늬가 6칸마다 이어짐, 아래 = 겉면 띠 3칸 · 걷는 면이 위에서 8 px) + 조각. 없으면 아래 코드 도형
    const tp = img(tileUrl(w.def.theme));
    const part = (n: typeof TILE_PARTS[number]) => img(tileUrl(n));
    const pPlank = part('plank'), pLadder = part('ladder'), pSpike = part('spike'), pIce = part('ice'), pConv = part('conv');
    const caps: (() => void)[] = [];
    for (let r = 0; r < w.H; r++) {
      for (let cc = 0; cc < 40; cc++) {
        const c = c0 + cc;
        if (c >= w.W) break;
        const t = tileAt(w, c, r);
        const x = cc * TILE, y = r * TILE;
        if (t === T.solid || t === T.ice || t === T.convL || t === T.convR) {
          const open = !solidish(c, r - 1) && tileAt(w, c, r - 1) !== T.water && tileAt(w, c, r - 1) !== T.lava;
          if (tp) g.drawImage(tp, (c % 6) * 64, (r % 6) * 64, 64, 64, x, y, TILE, TILE);
          else {
            g.fillStyle = L.fill;
            g.fillRect(x, y, TILE, TILE);
            g.fillStyle = L.fillDark;
            const h = (c * 7 + r * 13) % 5;
            g.fillRect(x + 4 + h * 3, y + 10 + (h % 3) * 5, 7, 4);
            g.fillRect(x + 18 - h, y + 22 - (h % 2) * 6, 5, 3);
          }
          if (!solidish(c - 1, r)) { g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x, y, 3, TILE); }
          if (!solidish(c + 1, r)) { g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x + TILE - 3, y, 3, TILE); }
          if (!solidish(c, r + 1) && tp) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x, y + TILE - 4, TILE, 4); }
          const slab = t === T.ice ? pIce : t === T.solid ? null : pConv;
          if (open && tp && (t === T.solid || slab)) {
            // 겉면은 윗칸으로 조금 올라오니까 (풀 · 눈) 속을 다 칠한 뒤에 그린다
            caps.push(() => {
              if (t === T.solid) g.drawImage(tp, (c % 3) * 64, 384, 64, 48, x, y - 8, TILE, 24);
              else if (t === T.ice) g.drawImage(slab!, (c % 2) * 64, 0, 64, slab!.naturalHeight, x, y, TILE, 13);
              else if (t === T.convR) g.drawImage(slab!, x, y, TILE, 13);
              else { g.save(); g.translate(x + TILE, y); g.scale(-1, 1); g.drawImage(slab!, 0, 0, TILE, 13); g.restore(); }
            });
          } else if (open) {
            const top = t === T.ice ? '#BFE8FF' : t === T.solid ? L.top : '#8A8F9C';
            g.fillStyle = top;
            g.fillRect(x, y, TILE, 9);
            // 들쭉날쭉 아래 끝
            g.beginPath();
            g.moveTo(x, y + 9);
            for (let k = 0; k <= 4; k++) g.lineTo(x + k * 8, y + 9 + ((c + k) % 2 ? 4 : 1));
            g.lineTo(x + TILE, y + 9);
            g.fill();
            g.fillStyle = L.edge;
            g.fillRect(x, y, TILE, 2);
            if (t === T.ice) {
              g.fillStyle = 'rgba(255,255,255,.8)';
              g.fillRect(x + 6, y + 3, 8, 2);
            }
            if (t === T.convL || t === T.convR) {
              g.fillStyle = '#FFD34D';
              const dir = t === T.convR ? 1 : -1;
              for (const ax of [8, 22]) {
                g.beginPath();
                g.moveTo(x + ax - 4 * dir, y + 2); g.lineTo(x + ax + 4 * dir, y + 5); g.lineTo(x + ax - 4 * dir, y + 8);
                g.fill();
              }
            }
            if (L.weather === 'snow' && t === T.solid && (c % 3) === 0) {
              g.fillStyle = '#E6F2FF';
              g.beginPath(); g.moveTo(x + 10, y + 9); g.lineTo(x + 13, y + 18); g.lineTo(x + 16, y + 9); g.fill();
            }
          }
        } else if (t === T.oneway && pPlank) {
          g.drawImage(pPlank, (c % 2) * 64, 0, 64, pPlank.naturalHeight, x, y - 1, TILE, 14);
        } else if (t === T.ladder && pLadder) {
          g.drawImage(pLadder, x + 2, y, 28, TILE);
        } else if (t === T.spike && pSpike) {
          g.drawImage(pSpike, x, y + 15, TILE, 17);
        } else if (t === T.oneway) {
          g.fillStyle = L.plank;
          g.fillRect(x, y, TILE, 10);
          g.fillStyle = L.plankDark;
          g.fillRect(x, y + 7, TILE, 3);
          g.strokeStyle = OUT;
          g.lineWidth = 2;
          g.beginPath(); g.moveTo(x, y + 1); g.lineTo(x + TILE, y + 1); g.moveTo(x, y + 10); g.lineTo(x + TILE, y + 10); g.stroke();
          if (c % 2 === 0) { g.fillStyle = L.plankDark; g.fillRect(x + 14, y + 10, 4, 6); }
        } else if (t === T.ladder) {
          g.strokeStyle = OUT;
          g.lineWidth = 2;
          g.fillStyle = '#B07A4A';
          g.fillRect(x + 5, y, 5, TILE);
          g.fillRect(x + 22, y, 5, TILE);
          g.strokeRect(x + 5, y, 5, TILE);
          g.strokeRect(x + 22, y, 5, TILE);
          for (const ry of [6, 22]) { g.fillStyle = '#D9A05B'; g.fillRect(x + 8, y + ry, 16, 4); g.strokeRect(x + 8, y + ry, 16, 4); }
        } else if (t === T.spike) {
          g.fillStyle = '#CFD6DE';
          g.strokeStyle = OUT;
          g.lineWidth = 2;
          for (let k = 0; k < 4; k++) {
            g.beginPath();
            g.moveTo(x + k * 8, y + TILE); g.lineTo(x + k * 8 + 4, y + 16); g.lineTo(x + k * 8 + 8, y + TILE);
            g.closePath(); g.fill(); g.stroke();
          }
          g.fillStyle = '#E86A5A';
          for (let k = 0; k < 4; k++) g.fillRect(x + k * 8 + 3, y + 16, 2, 3);
        }
      }
    }
    for (const cap of caps) cap();
    return cv;
  }

  // ---------- 발판 · 소품

  private drawPlats(ctx: CanvasRenderingContext2D): void {
    const w = this.run.world;
    const s = this.run.s;
    const theme = w.def.theme;
    w.plats.forEach((p, k) => {
      const at = platPos(p, s.t, s.sink[k]);
      const x = at.x / SUB, y = at.y / SUB, W = p.w * TILE;
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 2.5;
      // 그림 (폭에 맞춰 늘림, 밟는 면 = y): 구름 · 통나무 · 나룻배 · 돌판
      const boat = p.plat === 'bob' && (theme === 'underworld' || theme === 'ship' || theme === 'swamp');
      const [pn, ph, up] = theme === 'sky' ? ['cloud', 0.5, 0.12] as const : p.plat === 'sink' ? ['log', 0.34, 0.05] as const : boat ? ['boat', 0.34, 0.04] as const : ['slab', 0.3, 0.06] as const;
      const ex = boat ? 8 : 2;
      if (prop(ctx, pn, x - ex, y - W * up, W + ex * 2, W * ph)) return;
      if (theme === 'sky') {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        for (let i = 0; i < p.w * 2; i++) ctx.arc(x + 8 + i * 16, y + 8, 11, Math.PI, 0);
        ctx.lineTo(x + W, y + 14); ctx.lineTo(x, y + 14); ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else if (p.plat === 'sink') {
        // 통나무
        ctx.fillStyle = '#9A6A3A';
        roundRect(ctx, x, y, W, 16, 8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#C89A5A';
        ctx.beginPath(); ctx.ellipse(x + W - 6, y + 8, 5, 7, 0, 0, TAU); ctx.fill(); ctx.stroke();
      } else if (p.plat === 'bob' && (theme === 'underworld' || theme === 'ship' || theme === 'swamp')) {
        // 나룻배
        ctx.fillStyle = '#7A5634';
        ctx.beginPath();
        ctx.moveTo(x - 6, y); ctx.lineTo(x + W + 6, y); ctx.lineTo(x + W - 8, y + 16); ctx.lineTo(x + 8, y + 16); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#C09060'; ctx.fillRect(x, y, W, 4);
      } else {
        ctx.fillStyle = '#8A8478';
        roundRect(ctx, x, y, W, 14, 4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#B5AFA2'; ctx.fillRect(x + 3, y + 2, W - 6, 4);
        ctx.fillStyle = 'rgba(255,211,77,.7)';
        ctx.fillRect(x + W / 2 - 3, y + 8, 6, 3);
      }
    });
  }

  private drawProps(ctx: CanvasRenderingContext2D): void {
    const w = this.run.world;
    const s = this.run.s;
    // 중간 지점 깃발
    w.cps.forEach((cp, i) => {
      const on = i <= s.cpi;
      const x = cp.x, y = cp.y;
      // 그림: 깃대 밑동이 (x, y) — 켜진 깃발은 살짝 흔들린다
      if (on ? prop(ctx, 'flag-on', x - 55 * 0.35, y - 72, 55, 72) : prop(ctx, 'flag-off', x - 41.5 * 0.46, y - 72, 41.5, 72)) return;
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 2;
      ctx.fillStyle = '#8A6A4A';
      ctx.fillRect(x - 2, y - 64, 4, 64);
      ctx.strokeRect(x - 2, y - 64, 4, 64);
      const wave = Math.sin(this.time * 4 + i) * 3;
      ctx.fillStyle = on ? '#FFD34D' : '#C9B48E';
      ctx.beginPath();
      ctx.moveTo(x + 2, y - 62); ctx.lineTo(x + 30, y - 56 + wave); ctx.lineTo(x + 2, y - 44); ctx.closePath();
      ctx.fill(); ctx.stroke();
      if (on) { ctx.fillStyle = '#FF4D6D'; ctx.beginPath(); ctx.arc(x + 12, y - 54, 3, 0, TAU); ctx.fill(); }
      ctx.fillStyle = '#5A4636';
      ctx.fillRect(x - 8, y - 4, 16, 4);
    });
    // 문
    if (w.door) {
      const x = w.door.x, y = w.door.y;
      const open = s.key === 2;
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 3;
      // 그림 (기와 문, 문짝 폭 ≈ 판정 폭): 없으면 코드 도형
      const pic = prop(ctx, open ? 'door-open' : 'door', x - 42, y - 92, 84, 92);
      if (!pic) {
        ctx.fillStyle = '#8A2A2A';
        ctx.fillRect(x - DOOR.hw - 10, y - DOOR.h - 18, (DOOR.hw + 10) * 2, 14);
        ctx.strokeRect(x - DOOR.hw - 10, y - DOOR.h - 18, (DOOR.hw + 10) * 2, 14);
        ctx.fillStyle = '#6A1E1E';
        ctx.fillRect(x - DOOR.hw - 6, y - DOOR.h - 4, 8, DOOR.h + 4);
        ctx.fillRect(x + DOOR.hw - 2, y - DOOR.h - 4, 8, DOOR.h + 4);
        ctx.fillStyle = open ? '#FFF4C2' : '#5A3A26';
        ctx.fillRect(x - DOOR.hw + 2, y - DOOR.h, DOOR.hw * 2 - 4, DOOR.h);
        ctx.strokeRect(x - DOOR.hw + 2, y - DOOR.h, DOOR.hw * 2 - 4, DOOR.h);
      }
      if (!open && pic) {
        // 자물쇠는 그림에 있다
      } else if (!open) {
        ctx.strokeStyle = '#2A1A10';
        ctx.beginPath(); ctx.moveTo(x, y - DOOR.h); ctx.lineTo(x, y); ctx.stroke();
        ctx.fillStyle = '#FFD34D';
        roundRect(ctx, x - 7, y - 38, 14, 12, 3); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 2; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y - 38, 5, Math.PI, 0); ctx.stroke();
      } else {
        const gl = ctx.createRadialGradient(x, y - 32, 4, x, y - 32, 60);
        gl.addColorStop(0, 'rgba(255,244,194,.9)');
        gl.addColorStop(1, 'rgba(255,244,194,0)');
        ctx.fillStyle = gl;
        ctx.fillRect(x - 60, y - 92, 120, 120);
        // 문 위 ▼ — 휴대폰에서는 문이 점프 버튼 밑에 가려서 열쇠를 들면 문 자리를 위에 한 번 더 보여 준다
        const ay = y - DOOR.h - (pic ? 40 : 30) + Math.sin(this.time * 5) * 4;
        ctx.fillStyle = '#FFD34D';
        ctx.strokeStyle = OUT;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x - 11, ay - 14); ctx.lineTo(x + 11, ay - 14); ctx.lineTo(x, ay); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
    // 항아리 · 궤짝
    w.boxes.forEach((b, i) => {
      const st = s.box[i];
      if (st !== 0) return;
      let y = b.y;
      if (s.rise[i]) {
        const u = Math.min(1, (s.t - s.rise[i]) / CHEST_RISE);
        y = b.y + (1 - u) * 28;
        ctx.save();
        ctx.beginPath(); ctx.rect(b.x - 30, b.y - 60, 60, 60); ctx.clip();
        drawBox(ctx, b.kind, b.x, y);
        ctx.restore();
        return;
      }
      drawBox(ctx, b.kind, b.x, y);
    });
    // 열쇠
    if (s.key === 1) {
      const x = s.keyX / SUB, y = s.keyY / SUB - 14 + Math.sin(this.time * 4) * 3;
      const gl = ctx.createRadialGradient(x, y, 2, x, y, 30);
      gl.addColorStop(0, 'rgba(255,224,102,.8)');
      gl.addColorStop(1, 'rgba(255,224,102,0)');
      ctx.fillStyle = gl;
      ctx.fillRect(x - 30, y - 30, 60, 60);
      drawKey(ctx, x, y, 1);
    }
  }

  private drawItems(ctx: CanvasRenderingContext2D): void {
    const s = this.run.s;
    for (const it of s.items) {
      if (it.age > ITEM_LIFE - ITEM_BLINK && Math.floor(it.age / 6) % 2) continue;
      const x = it.x / SUB, y = it.y / SUB - 14 + Math.sin(this.time * 5 + x) * 2;
      drawItem(ctx, it.c, x, y, 1, this.time);
    }
  }

  // ---------- 함정

  private drawHazards(ctx: CanvasRenderingContext2D, front: boolean): void {
    const w = this.run.world;
    const t = this.time;
    w.hazards.forEach((h, i) => {
      const d = HAZARDS[h.k];
      const ph = hazardPhase(this.run, i);
      const warnU = ph.warn ? ph.c / d.warn : 0;
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 2.5;
      if (d.kind === 'roller' && !front) {
        // 바위 굴 (오른쪽 언덕에서 굴러 나옴)
        if (!prop(ctx, 'cave', h.x - 26, h.y - 50, 84, 52)) {
          ctx.fillStyle = '#6E6A60';
          ctx.beginPath(); ctx.arc(h.x + 18, h.y, 34, Math.PI, 0); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#2A1A10';
          ctx.beginPath(); ctx.arc(h.x + 10, h.y, 20, Math.PI, 0); ctx.fill();
        }
        if (ph.warn) {
          const jx = Math.sin(t * 40) * 2;
          drawBoulder(ctx, h.x + 8 + jx, h.y - (d.r ?? 15), d.r ?? 15, 0);
          this.warnMark(ctx, h.x, h.y - 60, warnU);
          if (Math.random() < 0.3) this.dust(h.x, h.y, 1, '#9A8C7E');
        }
      } else if (d.kind === 'arrow' && !front) {
        if (prop(ctx, 'arrowtrap', h.x - 17, h.y - 40, 35, 40)) {
          if (ph.warn) { ctx.fillStyle = `rgba(255,77,109,${0.4 + warnU * 0.6})`; ctx.beginPath(); ctx.arc(h.x - 8, h.y - 12, 4, 0, TAU); ctx.fill(); }
        } else {
          ctx.fillStyle = '#8A8478';
          ctx.fillRect(h.x - 12, h.y - 32, 24, 32);
          ctx.strokeRect(h.x - 12, h.y - 32, 24, 32);
          ctx.fillStyle = ph.warn ? `rgba(255,77,109,${0.4 + warnU * 0.6})` : '#2A1A10';
          ctx.fillRect(h.x - 12, h.y - 19, 8, 6);
        }
        if (ph.warn) {
          ctx.fillStyle = `rgba(255,77,109,${warnU * 0.25})`;
          ctx.fillRect(h.x - 400, h.y - 20, 388, 8);
          this.warnMark(ctx, h.x, h.y - 50, warnU);
        }
      } else if (d.kind === 'drip' && !front) {
        // 위에서 떨어지는 물줄기: 이끼 낀 바위 턱 (그림의 물 떨어지는 자리 = 왼쪽 1/4, 맨 아래) + 커지는 물방울
        if (!prop(ctx, 'drip', h.x - 14, h.y - 66, 52, 37.5)) {
          ctx.fillStyle = '#6A7A80';
          ctx.fillRect(h.x - 14, h.y - 40, 28, 8);
          ctx.strokeRect(h.x - 14, h.y - 40, 28, 8);
        }
        if (ph.warn) {
          const R = d.r ?? 12;
          const r = 3 + warnU * (R - 3);
          // 떨어질 길: 아래로 갈수록 옅어지는 띠 (예고가 찰수록 진하게)
          const g = ctx.createLinearGradient(0, h.y - 30, 0, h.y + 330);
          g.addColorStop(0, `rgba(159,214,255,${warnU * 0.42})`);
          g.addColorStop(1, 'rgba(159,214,255,0)');
          ctx.fillStyle = g;
          ctx.fillRect(h.x - R, h.y - 30, R * 2, 360);
          if (!sprite(ctx, 'drop', h.x, h.y - 30 + r, r * 2.9, 0, false, 1 + Math.sin(t * 18) * 0.06 * warnU)) {
            ctx.fillStyle = 'rgba(159,214,255,.9)';
            ctx.beginPath(); ctx.arc(h.x, h.y - 30 + r, r, 0, TAU); ctx.fill(); ctx.stroke();
          }
          if (warnU > 0.5) this.warnMark(ctx, h.x + 22, h.y - 14, warnU);
        }
      } else if (d.kind === 'pulse') {
        const hw = (d.w ?? 32) / 2, hh = d.h ?? 64;
        const fire = d.id === 'flame';
        if (!front) {
          if (fire && !prop(ctx, 'flame', h.x - hw - 2, h.y - 24, hw * 2 + 4, 25)) {
            ctx.fillStyle = '#5A4636';
            ctx.fillRect(h.x - hw, h.y - 6, hw * 2, 6);
            ctx.strokeRect(h.x - hw, h.y - 6, hw * 2, 6);
            ctx.fillStyle = ph.warn || ph.on ? '#FF9A2E' : '#2A1A10';
            for (let k = -1; k <= 1; k++) ctx.fillRect(h.x + k * 10 - 3, h.y - 5, 6, 3);
          }
          if (ph.warn) {
            // 켜질 자리 점선 + 깜빡임
            ctx.setLineDash([6, 5]);
            ctx.strokeStyle = `rgba(255,${fire ? 120 : 220},${fire ? 60 : 255},${0.4 + 0.5 * Math.abs(Math.sin(t * 12))})`;
            ctx.lineWidth = 2.5;
            ctx.strokeRect(h.x - hw + 4, h.y - hh, hw * 2 - 8, hh);
            ctx.setLineDash([]);
            if (fire) for (let k = 0; k < 2; k++) this.add({ x: h.x + (Math.random() - 0.5) * hw, y: h.y - 6, vy: -80, life: 0.3, size: 2, color: '#FFB24D', kind: 'dot' });
            else { ctx.fillStyle = 'rgba(220,240,255,.7)'; ctx.fillRect(h.x - hw, h.y - 8 - warnU * 10, hw * 2, 4); }
            this.warnMark(ctx, h.x, h.y - hh - 16, warnU);
          }
        } else if (ph.on) {
          // 켜진 동안의 진행 (0→1): 처음 · 끝에 솟았다 꺼진다 (판정은 켜진 내내 같은 상자)
          const u = (ph.c - d.warn) / (d.on ?? 1);
          const grow = Math.min(1, u * 7, (1 - u) * 7);
          if (fire) {
            // 불기둥: 어두운 테두리 · 주황 몸 · 노란 속 세 겹 (다른 그림처럼 굵은 외곽선)
            const flame = (k: number, top: number, wob: number) => {
              const fw = hw * k, fh = hh * top * (0.55 + 0.45 * grow);
              ctx.beginPath();
              ctx.moveTo(h.x - fw, h.y - 2);
              ctx.bezierCurveTo(h.x - fw * 1.25, h.y - fh * 0.35, h.x - fw * 0.5 + Math.sin(t * 13 + wob) * 5, h.y - fh * 0.6, h.x - fw * 0.45 + Math.sin(t * 9 + wob) * 4, h.y - fh * 0.82);
              ctx.quadraticCurveTo(h.x - fw * 0.2, h.y - fh * 0.72, h.x + Math.sin(t * 11 + wob * 2) * 5, h.y - fh - Math.sin(t * 17 + wob) * 6);
              ctx.quadraticCurveTo(h.x + fw * 0.15, h.y - fh * 0.7, h.x + fw * 0.5 + Math.sin(t * 10 + wob) * 4, h.y - fh * 0.78);
              ctx.bezierCurveTo(h.x + fw * 0.55 + Math.sin(t * 14 + wob) * 5, h.y - fh * 0.55, h.x + fw * 1.25, h.y - fh * 0.3, h.x + fw, h.y - 2);
              ctx.closePath();
            };
            const glow = ctx.createRadialGradient(h.x, h.y - hh * 0.4, 6, h.x, h.y - hh * 0.4, hh * 0.75);
            glow.addColorStop(0, 'rgba(255,170,60,.35)');
            glow.addColorStop(1, 'rgba(255,120,40,0)');
            ctx.fillStyle = glow;
            ctx.fillRect(h.x - hh, h.y - hh * 1.2, hh * 2, hh * 1.3);
            flame(1, 1.02, 0);
            ctx.fillStyle = '#E8501A'; ctx.fill();
            ctx.strokeStyle = '#5A1A0A'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
            flame(0.68, 0.8, 1.7);
            ctx.fillStyle = '#FF9A2E'; ctx.fill();
            flame(0.36, 0.55, 3.1);
            ctx.fillStyle = '#FFE27A'; ctx.fill();
            if (Math.random() < 0.5) this.add({ x: h.x + (Math.random() - 0.5) * hw * 1.4, y: h.y - hh * (0.5 + Math.random() * 0.5), vx: (Math.random() - 0.5) * 30, vy: -90, life: 0.4, size: 2.5, color: '#FFD34D', kind: 'dot' });
          } else {
            // 파도: 물마루 그림 둘이 솟아오른다 (불 테마는 불 파도)
            const name = liquidOf(w.def.theme).fireWave ? 'wave-fire' : 'wave';
            const ww = hw + 6, wh = (hh + 14) * (0.35 + 0.65 * grow);
            let ok = true;
            for (const k of [0, 1]) {
              const cx = h.x - hw / 2 + k * hw + Math.sin(t * 7 + k * 2) * 3;
              const p = img(shotUrl(name));
              if (!p) { ok = false; break; }
              ctx.drawImage(p, cx - ww / 2, h.y - wh + 2, ww, wh);
            }
            if (ok) {
              if (Math.random() < 0.6) this.add({ x: h.x + (Math.random() - 0.5) * hw * 2, y: h.y - hh * (0.6 + Math.random() * 0.5), vx: (Math.random() - 0.5) * 60, vy: -70, g: 260, life: 0.45, size: 2.2, color: name === 'wave' ? '#EAF6FF' : '#FFD9B0', kind: 'dot' });
            } else {
              ctx.fillStyle = 'rgba(80,160,220,.8)';
              ctx.beginPath();
              ctx.moveTo(h.x - hw, h.y);
              ctx.quadraticCurveTo(h.x - hw * 0.4, h.y - hh * 1.4, h.x + hw * 0.2, h.y - hh);
              ctx.quadraticCurveTo(h.x + hw * 0.7, h.y - hh * 0.6, h.x + hw, h.y);
              ctx.closePath();
              ctx.fill();
              ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3; ctx.stroke();
            }
          }
        }
      }
    });
  }

  /** 보스 착지 자리: 바닥에 붉은 그림자 + 양옆 충격파 범위 + 아래 화살표 */
  private leapMark(ctx: CanvasRenderingContext2D, x: number, floor: number, hw: number, strength: number, blink: number): void {
    ctx.save();
    ctx.fillStyle = `rgba(255,77,109,${0.25 + 0.35 * strength * blink})`;
    ctx.beginPath(); ctx.ellipse(x, floor - 3, hw + 10, 9, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = `rgba(255,224,102,${0.5 + 0.5 * blink})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.ellipse(x, floor - 3, hw + 10, 9, 0, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = `rgba(255,255,255,${0.5 + 0.5 * blink})`;
    const ay = floor - 40 - 8 * Math.abs(Math.sin(this.time * 6));
    ctx.beginPath(); ctx.moveTo(x - 11, ay - 14); ctx.lineTo(x + 11, ay - 14); ctx.lineTo(x, ay); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /** 예고 표시 '!' (u = 0~1 예고가 얼마나 지났나) */
  private warnMark(ctx: CanvasRenderingContext2D, x: number, y: number, u: number): void {
    const k = 1 + (u > 0.6 ? Math.sin(this.time * 30) * 0.12 : 0);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    ctx.fillStyle = u > 0.6 ? '#FF4D6D' : '#FFD34D';
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 16px Jua, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 0, 1);
    ctx.restore();
  }

  // ---------- 보스 예고 (떨어질 자리 · 기둥)

  private drawMarks(ctx: CanvasRenderingContext2D): void {
    const s = this.run.s;
    const room = this.run.world.room;
    if (!room) return;
    for (const m of s.marks) {
      if (m.kind === 0) {
        const u = Math.max(0, Math.min(1, 1 - (m.at - s.t) / 60));
        ctx.fillStyle = `rgba(255,77,109,${0.25 + u * 0.45})`;
        ctx.beginPath(); ctx.ellipse(m.x, room.floor - 2, m.r + 4 + u * 6, 5, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = `rgba(255,77,109,${0.2 + u * 0.3})`;
        ctx.setLineDash([4, 8]);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(m.x, s.cy + 30); ctx.lineTo(m.x, room.floor - 6); ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const on = s.t >= m.at && s.t < m.at + m.dur;
        if (!on) {
          const blink = 0.35 + 0.45 * Math.abs(Math.sin(this.time * 14));
          ctx.strokeStyle = `rgba(255,224,102,${blink})`;
          ctx.setLineDash([8, 6]);
          ctx.lineWidth = 3;
          ctx.strokeRect(m.x - m.w / 2, s.cy, m.w, room.floor - s.cy);
          ctx.setLineDash([]);
          ctx.fillStyle = `rgba(255,224,102,${blink * 0.5})`;
          ctx.beginPath(); ctx.ellipse(m.x, room.floor - 2, m.w / 2 + 6, 6, 0, 0, TAU); ctx.fill();
        } else {
          const g = ctx.createLinearGradient(m.x - m.w / 2, 0, m.x + m.w / 2, 0);
          g.addColorStop(0, 'rgba(180,140,255,.15)');
          g.addColorStop(0.5, 'rgba(255,255,255,.95)');
          g.addColorStop(1, 'rgba(180,140,255,.15)');
          ctx.fillStyle = g;
          ctx.fillRect(m.x - m.w / 2, s.cy, m.w, room.floor - s.cy);
          ctx.fillStyle = 'rgba(179,136,255,.6)';
          ctx.fillRect(m.x - m.w / 2 - 6, room.floor - 10, m.w + 12, 10);
        }
      }
    }
  }

  // ---------- 요괴

  private drawFoes(ctx: CanvasRenderingContext2D, x0: number, x1: number): void {
    const s = this.run.s;
    for (const f of s.foes) {
      const x = f.x / SUB, y = f.y / SUB;
      if (x < x0 - 80 || x > x1 + 80) continue;
      this.drawFoe(ctx, f, x, y);
    }
  }

  drawFoe(ctx: CanvasRenderingContext2D, f: Foe, x: number, y: number): void {
    const d = FOES[f.k];
    const look = foeLook(d.id);
    const art = look.art;
    const H = d.h * look.scale;
    // lift = 빌려 쓰는 어두운 그림을 어두운 배경에서 띄우기 (같은 그림을 한 번 더 밝게 겹침) — 이 게임 시트에는 하지 않는다
    const flash = f.flash > 0 ? 0.8 : look.own ? 0 : art.lift ?? 0;
    const t = this.time;
    // 숨은 것 (땅속 강시 · 물귀신): 흙더미, 예고 = 흔들림 + 금
    if (d.kind === 'riser' && (f.st === FST.hidden || f.st === FST.warn)) {
      const warn = f.st === FST.warn;
      const jx = warn ? Math.sin(t * 50) * 2 : 0;
      ctx.fillStyle = d.id === 'drowned' ? 'rgba(70,150,210,.6)' : '#6A5038';
      ctx.beginPath(); ctx.ellipse(x + jx, y, 16, warn ? 7 : 4, 0, Math.PI, 0); ctx.fill();
      if (warn) {
        ctx.strokeStyle = OUT; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x - 10, y); ctx.lineTo(x - 4, y - 5); ctx.lineTo(x + 2, y - 1); ctx.lineTo(x + 9, y - 6); ctx.stroke();
        if (Math.random() < 0.4) this.dust(x, y, 1, '#9A8C7E');
        this.warnMark(ctx, x, y - 36, 1 - f.tm / (d.warn ?? 40));
      }
      return;
    }
    let alpha = 1;
    let yOff = 0;
    let names: string[] = ['idle'];
    let frame = Math.floor(f.age / 8);
    if (f.stun > 0) names = ['hit', 'idle'];
    else if (f.flash > 0) names = ['hit', 'idle'];
    else switch (d.kind) {
      case 'walker': names = ['walk', 'idle']; break;
      case 'hopper': names = f.st === FST.warn ? ['ready', 'idle'] : f.gnd ? ['idle'] : ['attack', 'walk']; break;
      case 'flyer': names = f.st === FST.wait ? ['idle'] : f.st === FST.warn ? ['ready', 'idle'] : ['fly', 'walk', 'idle']; frame = Math.floor(f.age / 5); break;
      case 'shooter': names = f.st === FST.warn ? ['ready', 'idle'] : f.tm < 14 ? ['throw', 'attack', 'idle'] : ['idle']; break;
      case 'dropper': names = f.st === FST.warn ? ['ready', 'idle'] : f.st === FST.fall ? ['fall', 'idle'] : ['idle']; break;
      case 'riser':
        if (f.st === FST.rising) { names = ['rise', 'idle']; yOff = (f.tm / (d.rise ?? 30)) * H * 0.8; }
        else names = d.after === 'hopper' && !f.gnd ? ['attack', 'walk'] : ['walk', 'idle'];
        break;
      case 'mage':
        if (f.st === FST.rising) { alpha = 1 - f.tm / (d.rise ?? 30); names = ['idle']; }
        else if (f.st === FST.warn) names = ['cast', 'ready'];
        else { alpha = Math.max(0, f.tm / 60); names = ['idle']; }
        break;
      default: break;
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    if (art.glow) {
      const g = ctx.createRadialGradient(x, y - H / 2, 2, x, y - H / 2, H * 0.8);
      g.addColorStop(0, art.glow);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - H, y - H * 1.4, H * 2, H * 1.6);
    }
    // 그림자
    if (f.gnd || d.kind === 'walker') {
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.beginPath(); ctx.ellipse(x, y, d.hw + 4, 4, 0, 0, TAU); ctx.fill();
    }
    let drawn = false;
    if (yOff > 0) { ctx.beginPath(); ctx.rect(x - 80, y - 200, 160, 200); ctx.clip(); }
    // 웅크림 (뛰기 예고)
    const squash = d.kind === 'hopper' && f.st === FST.warn ? 0.85 : 1;
    const sh = look.sh;
    if (sh) {
      // 종유석: 떨어지기 전에 흔들림 + 떨어질 자리 (코드 도형과 같은 예고)
      const drop = d.kind === 'dropper' && f.st === FST.warn;
      if (drop && sh.img) { ctx.fillStyle = 'rgba(255,77,109,.35)'; ctx.fillRect(x - d.hw, y, d.hw * 2, 400); }
      ctx.translate(x + (drop ? Math.sin(t * 50) * 2 : 0), y + yOff);
      ctx.scale(1 / squash, squash);
      drawn = drawSheetCell(ctx, sh, cellOf(sh.meta, names, frame), 0, 0, H, d.kind === 'dropper' ? -1 : f.face, flash);
    }
    ctx.restore();
    if (!drawn) {
      ctx.save();
      ctx.globalAlpha = alpha;
      drawCodeFoe(ctx, art.code ?? 'blob', f, x, y + yOff, d.hw, d.h, t, flash);
      ctx.restore();
    }
    if (f.stun > 0) {
      ctx.fillStyle = '#FFD34D';
      for (let k = 0; k < 3; k++) {
        const a = t * 6 + (k * TAU) / 3;
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * 12, y - H - 6 + Math.sin(a) * 3, 3, 0, TAU); ctx.fill();
      }
    }
    // 예고 표시 (쏘기 · 뛰기 · 날아오기 · 마법)
    if (f.st === FST.warn && d.kind !== 'riser') {
      const total = d.kind === 'shooter' ? d.warn ?? 36 : d.warn ?? 30;
      const u = d.kind === 'shooter' ? 1 - ((d.every ?? 120) - f.tm) / total : 1 - f.tm / total;
      this.warnMark(ctx, x, y - H - 16, Math.max(0, Math.min(1, u)));
      if (d.kind === 'shooter' || d.kind === 'mage') {
        const r = 6 + 6 * Math.abs(Math.sin(t * 10));
        ctx.fillStyle = d.kind === 'mage' ? 'rgba(179,136,255,.8)' : 'rgba(255,154,46,.8)';
        ctx.beginPath(); ctx.arc(x + f.face * (d.hw + 4), y - d.h * 0.55, r, 0, TAU); ctx.fill();
      }
      if (d.kind === 'mage') {
        ctx.strokeStyle = `rgba(179,136,255,${0.5 + 0.4 * Math.sin(t * 8)})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, y - 1, 26, 7, 0, 0, TAU); ctx.stroke();
      }
    }
  }

  // ---------- 보스

  private drawBoss(ctx: CanvasRenderingContext2D): void {
    const b = this.run.s.boss;
    if (!b) return;
    this.drawBossAt(ctx, b);
  }

  /** 보스가 보이는 범위(x0~x1) 밖이면 그쪽 가장자리에 화살표 + 보스 머리 높이 — 공격 예고 중이면 빨간 '!' 로 깜빡임 */
  private drawBossEdge(ctx: CanvasRenderingContext2D, camX: number, x0: number, x1: number, camY: number): void {
    const b = this.run.s.boss;
    if (!b || b.st === BST.dying) return;
    const d = BOSSES[b.id];
    const bx = b.x / SUB;
    const side = bx + d.hw < x0 + 8 ? -1 : bx - d.hw > x1 - 8 ? 1 : 0;
    if (!side) return;
    const ex = side > 0 ? Math.min(x1 - 8, camX + VIEW_W) - 26 : x0 + 8 + 26;
    // 높이는 보스 몸 가운데, 단 오른쪽 아래 [점프] [공격] 버튼에 가리지 않게 창 위쪽 55 % 안으로
    const ey = Math.max(camY + 110, Math.min(camY + Math.floor(VIEW_H * 0.55), b.y / SUB - d.h / 2));
    const warn = b.st === BST.warn;
    const pulse = 0.6 + 0.4 * Math.abs(Math.sin(this.time * (warn ? 12 : 4)));
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.fillStyle = warn ? '#FF4D6D' : '#FFD34D';
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ex + side * 22, ey);
    ctx.lineTo(ex - side * 6, ey - 18);
    ctx.lineTo(ex - side * 6, ey + 18);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    if (warn) this.warnMark(ctx, ex - side * 22, ey, 1);
  }

  private drawBossAt(ctx: CanvasRenderingContext2D, b: BossState): void {
    const d = BOSSES[b.id];
    const art = BOSS_ART[b.id];
    const look = bossLook(b.id);
    const x = b.x / SUB, y = b.y / SUB;
    const H = d.h * look.scale;
    const t = this.time;
    const pat = b.pat >= 0 ? d.patterns[b.pat] : null;
    let alpha = 1;
    let names = ['idle'];
    let frame = Math.floor(this.run.s.t / 10);
    if (b.st === BST.intro) { alpha = Math.min(1, 1 - b.tm / 100 + 0.2); names = ['roar', 'ready', 'idle']; }
    else if (b.st === BST.dying) { alpha = Math.max(0, b.tm / 100); names = ['down', 'hit']; frame = 0; }
    else if (b.st === BST.rest) names = b.vx || Math.abs(b.x % 512) > 0 ? ['walk', 'idle'] : ['idle'];
    else if (b.st === BST.warn && pat) names = pat.kind === 'charge' ? ['ready', 'charge'] : pat.kind === 'leap' ? ['jump', 'ready'] : pat.kind === 'sweep' ? ['ready', 'sweep'] : ['ready', 'cast'];
    else if (b.st === BST.act && pat) {
      names = pat.kind === 'charge' ? ['charge', 'attack', 'sweep', 'walk'] : pat.kind === 'leap' ? (b.vy < 0 ? ['jump', 'charge', 'ready'] : ['slam', 'stomp', 'attack', 'sweep', 'ready'])
        : pat.kind === 'sweep' ? ['sweep', 'charge', 'throw'] : pat.kind === 'shoot' ? ['throw', 'cast', 'breath', 'attack'] : pat.kind === 'wave' ? ['stomp', 'slam', 'attack', 'roar', 'cast'] : ['cast', 'roar', 'attack', 'throw'];
    }
    if (b.flash > 0) names = ['hit', ...names];
    // 그림자 (땅에)
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(x, b.floor / SUB, d.hw + 10, 7, 0, 0, TAU); ctx.fill();
    ctx.save();
    ctx.globalAlpha = alpha;
    if (art?.aura || b.st === BST.warn) {
      const col = b.st === BST.warn ? 'rgba(255,77,109,.45)' : art!.aura!;
      const r = H * (0.7 + 0.05 * Math.sin(t * 6));
      const g = ctx.createRadialGradient(x, y - H / 2, 4, x, y - H / 2, r);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - H / 2 - r, r * 2, r * 2);
    }
    let drawn = false;
    const sh = look.sh;
    const jx = b.st === BST.warn ? Math.sin(t * 40) * 2 : 0;
    if (b.st === BST.dying) { ctx.translate(x, y); ctx.rotate(Math.sin(t * 30) * 0.04); ctx.translate(-x, -y); }
    if (sh) drawn = drawSheetCell(ctx, sh, cellOf(sh.meta, names, frame), x + jx, y, H, b.face, b.flash > 0 ? 0.9 : 0);
    if (!drawn) {
      ctx.fillStyle = b.flash > 0 ? '#FFFFFF' : '#8A2A2A';
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 3;
      roundRect(ctx, x - d.hw + jx, y - d.h, d.hw * 2, d.h, 18); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#FFE066';
      for (const dx of [-10, 10]) { ctx.beginPath(); ctx.arc(x + dx + b.face * 6, y - d.h * 0.7, 5, 0, TAU); ctx.fill(); }
    }
    ctx.restore();
    // 공격 예고: 종류마다
    if (b.st === BST.warn && pat) {
      const u = 1 - b.tm / pat.warn;
      this.warnMark(ctx, x, y - H - 18, u);
      const room = this.run.world.room!;
      const floor = b.floor / SUB;
      const blink = 0.3 + 0.4 * Math.abs(Math.sin(t * 12));
      if (pat.kind === 'charge') {
        ctx.fillStyle = `rgba(255,77,109,${blink * 0.6})`;
        const dir = b.face;
        const xa = dir > 0 ? x : room.x0, xb = dir > 0 ? room.x1 : x;
        ctx.fillRect(xa, floor - d.h, xb - xa, d.h);
        ctx.fillStyle = `rgba(255,255,255,${blink})`;
        for (let k = 1; k <= 3; k++) arrowHead(ctx, x + dir * (d.hw + 40 * k), floor - d.h / 2, dir, 14);
      } else if (pat.kind === 'sweep') {
        ctx.fillStyle = `rgba(255,77,109,${blink * 0.5})`;
        ctx.fillRect(room.x0, floor - 56 - d.h / 2 - 6, room.x1 - room.x0, d.h / 2 + 12);
      } else if (pat.kind === 'leap') {
        // 착지 자리 미리 보기: 예고 동안은 플레이어를 따라다니고 (뛰는 순간의 플레이어 자리에 내려앉음)
        const lo = room.x0 + d.hw + 24, hi = room.x1 - d.hw - 24;
        this.leapMark(ctx, Math.max(lo, Math.min(hi, this.run.s.x / SUB)), floor, d.hw, 0.35 + 0.5 * u, blink);
      } else if (pat.kind === 'wave') {
        // 양옆으로 퍼질 길: 땅에 붉은 띠 + 어두운 밑선을 깐 굵은 금 (배경이 붉거나 어두워도 보이게) + 나갈 쪽 화살표
        ctx.lineCap = 'round';
        for (const dir of [-1, 1]) {
          ctx.fillStyle = `rgba(255,77,109,${blink * 0.45})`;
          ctx.fillRect(dir > 0 ? x + d.hw : x - d.hw - 190, floor - 28, 190, 28);
          ctx.beginPath();
          for (let k = 0; k < 6; k++) { ctx.moveTo(x + dir * (d.hw + k * 30), floor - 2); ctx.lineTo(x + dir * (d.hw + k * 30 + 16), floor - 9 - (k % 2) * 7); }
          ctx.strokeStyle = `rgba(42,26,16,${0.5 + blink * 0.5})`;
          ctx.lineWidth = 6.5;
          ctx.stroke();
          ctx.strokeStyle = `rgba(255,224,102,${0.55 + blink * 0.6})`;
          ctx.lineWidth = 3.5;
          ctx.stroke();
          ctx.fillStyle = `rgba(255,255,255,${0.4 + blink * 0.6})`;
          for (let k = 1; k <= 2; k++) arrowHead(ctx, x + dir * (d.hw + 60 * k + ((t * 60) % 30)), floor - 14, dir, 9);
        }
        ctx.lineCap = 'butt';
      } else if (pat.kind === 'shoot') {
        const r = 8 + u * 12;
        ctx.fillStyle = 'rgba(255,154,46,.85)';
        ctx.beginPath(); ctx.arc(x + b.face * (d.hw * 0.6), y - d.h * 0.55, r, 0, TAU); ctx.fill();
      } else if (pat.kind === 'summon') {
        for (const sx of [room.x0 + 56, room.x1 - 56]) {
          ctx.strokeStyle = `rgba(179,136,255,${blink + 0.2})`;
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.ellipse(sx, floor - 4, 26 * u + 6, 8 * u + 2, 0, 0, TAU); ctx.stroke();
        }
      }
    }
    if (b.st === BST.act && pat && pat.kind === 'leap') {
      // 뛰는 동안: 정해진 착지 자리 (내려올수록 진해짐)
      const fl = b.floor / SUB;
      const near = b.vy > 0 ? 1 - Math.min(1, (fl - y) / 160) : 0.4;
      this.leapMark(ctx, b.lx / SUB, fl, d.hw, 0.5 + 0.5 * near, 0.5 + 0.4 * Math.abs(Math.sin(t * 16)));
    }
    if (b.st === BST.act && pat && (pat.kind === 'charge' || pat.kind === 'sweep') && Math.random() < 0.6) this.dust(x - b.face * d.hw, y, 1, '#C9B48E');
  }

  // ---------- 투사체

  private drawShots(ctx: CanvasRenderingContext2D): void {
    const s = this.run.s;
    for (const sh of s.shots) this.drawShot(ctx, sh);
    // 근접 휘두르기
    const m = s.melee;
    const L = CHARS[s.char].lv[s.lv - 1];
    if (m && m.t > 0 && L.melee) {
      const box = meleeBox(s, L.melee, m.dir);
      drawSwing(ctx, s.char, box, 1 - m.t / L.melee.active, s.face, m.dir, s.lv, this.time);
    }
    if (s.pounce && L.pounce) {
      const x = s.x / SUB, y = s.y / SUB;
      ctx.strokeStyle = 'rgba(255,143,177,.8)';
      ctx.lineWidth = 3;
      for (const dx of [-8, 0, 8]) { ctx.beginPath(); ctx.moveTo(x + dx, y - 50); ctx.lineTo(x + dx, y - 20); ctx.stroke(); }
      ctx.fillStyle = 'rgba(255,143,177,.6)';
      const bx = L.pounce.box;
      ctx.fillRect(x + bx[0], y + bx[1], bx[2] - bx[0], bx[3] - bx[1]);
    }
  }

  drawShot(ctx: CanvasRenderingContext2D, sh: Shot, charOverride?: string): void {
    const char = charOverride ?? this.run.s.char;
    const sp = shotSpec(char as never, sh);
    const x = sh.x / SUB, y = sh.y / SUB;
    drawShotShape(ctx, char, sp.kind, sh.si, sh.tr === 1, x, y, sp.hw, sp.hh, sh.vx, sh.vy, sh.age, sh.lv);
  }

  private drawBullets(ctx: CanvasRenderingContext2D): void {
    const s = this.run.s;
    const theme = this.run.world.def.theme;
    for (const b of s.bullets) {
      const x = b.x / SUB, y = b.y / SUB;
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 2;
      switch (b.kind) {
        case 'bolt':
          if (b.hw >= b.hh * 2) {
            // 화살
            const dir = b.vx >= 0 ? 1 : -1;
            if (sprite(ctx, 'arrow', x, y, b.hw * 2 + 12, 0, dir < 0)) break;
            ctx.strokeStyle = '#8A6A4A'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(x - dir * b.hw, y); ctx.lineTo(x + dir * b.hw, y); ctx.stroke();
            ctx.fillStyle = '#CFD6DE';
            arrowHead(ctx, x + dir * b.hw, y, dir, 7);
            ctx.fillStyle = '#E86A5A'; ctx.fillRect(x - dir * b.hw - 3, y - 3, 5, 6);
          } else {
            // 불덩이: 빛 + 그림 (날아가는 쪽으로 돌림, 살짝 일렁임)
            const g = ctx.createRadialGradient(x, y, 1, x, y, b.hw + 9);
            g.addColorStop(0, 'rgba(255,200,90,.55)');
            g.addColorStop(1, 'rgba(232,80,26,0)');
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.arc(x, y, b.hw + 9, 0, TAU); ctx.fill();
            if (sprite(ctx, 'fire', x, y, (b.hw + 3) * 2.5, Math.atan2(b.vy, b.vx), false, 1 + Math.sin(b.age * 0.9) * 0.1)) break;
            const g2 = ctx.createRadialGradient(x, y, 1, x, y, b.hw + 4);
            g2.addColorStop(0, '#FFF4C2');
            g2.addColorStop(0.5, '#FF9A2E');
            g2.addColorStop(1, 'rgba(232,80,26,0)');
            ctx.fillStyle = g2;
            ctx.beginPath(); ctx.arc(x, y, b.hw + 4, 0, TAU); ctx.fill();
          }
          break;
        case 'spell': {
          if (Math.random() < 0.5) this.add({ x, y, vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40, life: 0.35, size: 3, color: '#D6BCFF', kind: 'dot' });
          const g = ctx.createRadialGradient(x, y, 1, x, y, b.hw + 10);
          g.addColorStop(0, 'rgba(200,150,255,.5)');
          g.addColorStop(1, 'rgba(140,90,214,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(x, y, b.hw + 10, 0, TAU); ctx.fill();
          if (sprite(ctx, 'orb', x, y, b.hw * 2 + 6, this.time * 6)) break;
          ctx.fillStyle = 'rgba(179,136,255,.85)';
          ctx.beginPath(); ctx.arc(x, y, b.hw, 0, TAU); ctx.fill();
          ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x, y, b.hw * 0.6, this.time * 8, this.time * 8 + 4); ctx.stroke();
          break;
        }
        case 'drop':
          if (s.boss) {
            // 보스가 떨어뜨리는 것: 눈 · 폭포 = 고드름, 불 테마 = 불붙은 돌, 그 밖 = 돌 (맞는 자리 = 그림 아래쪽 둥근 부분)
            const kind = theme === 'snow' || theme === 'waterfall' ? 'icicle' : theme === 'village' || theme === 'palace' ? 'meteor' : 'rock';
            const long = kind === 'rock' ? b.hw * 2 + 8 : b.hw * 4.2;
            const cy = kind === 'rock' ? y : y + b.hw + 2 - long / 2;
            if (sprite(ctx, kind, x, cy, long, kind === 'rock' ? b.age * 0.12 : 0)) break;
            ctx.fillStyle = kind === 'icicle' ? '#BFE8FF' : kind === 'meteor' ? '#FF9A2E' : '#8A8478';
            ctx.beginPath(); ctx.arc(x, y, b.hw, 0, TAU); ctx.fill(); ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fillRect(x - b.hw / 2, y - b.hw * 2.2, b.hw, b.hw * 1.2);
          } else {
            if (sprite(ctx, 'drop', x, y - b.hh * 0.35, b.hh * 3)) break;
            ctx.fillStyle = 'rgba(159,214,255,.95)';
            ctx.beginPath(); ctx.moveTo(x, y - b.hh * 1.6); ctx.quadraticCurveTo(x + b.hw, y, x, y + b.hh); ctx.quadraticCurveTo(x - b.hw, y, x, y - b.hh * 1.6); ctx.fill(); ctx.stroke();
          }
          break;
        case 'roll':
          drawBoulder(ctx, x, y, b.hw, (b.x / SUB) / b.hw);
          break;
        case 'wave': {
          const dir = b.vx >= 0 ? 1 : -1;
          if (drawShock(ctx, x, y, b.hw, b.hh, dir, b.age)) break;
          ctx.fillStyle = 'rgba(255,224,102,.85)';
          ctx.beginPath();
          ctx.moveTo(x - dir * b.hw, y + b.hh);
          ctx.quadraticCurveTo(x + dir * b.hw * 1.6, y, x - dir * b.hw * 0.2, y - b.hh * 1.4);
          ctx.quadraticCurveTo(x + dir * b.hw * 0.4, y, x - dir * b.hw, y + b.hh);
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
          break;
        }
      }
    }
  }

  // ---------- 플레이어

  private drawPlayer(ctx: CanvasRenderingContext2D): void {
    const s = this.run.s;
    const x = s.x / SUB, y = s.y / SUB;
    const baby = s.form === 1;
    const h = baby ? BABY_H : HERO_H;
    let frame: number = FRAME.idle;
    let rot = 0;
    let alpha = 1;
    let sy = 1;
    if (s.mode === MODE.dead) {
      frame = FRAME.hurt;
      const u = 1 - s.deadT / DEAD_TICKS;
      rot = -s.face * Math.min(1, u * 3) * 1.3;
      alpha = u > 0.6 ? Math.max(0, 1 - (u - 0.6) * 2.5) : 1;
      // 혼 (하늘로)
      if (u > 0.3) {
        ctx.globalAlpha = Math.max(0, 1 - u) * 0.8;
        ctx.fillStyle = '#FFFFFF';
        const gy = y - 30 - (u - 0.3) * 90;
        ctx.beginPath(); ctx.arc(x, gy, 9, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.moveTo(x - 9, gy); ctx.quadraticCurveTo(x, gy + 26 + Math.sin(this.time * 10) * 4, x + 9, gy); ctx.fill();
        ctx.globalAlpha = 1;
      }
    } else if (s.mode === MODE.ladder) {
      frame = FRAME.hang;
    } else if (s.mode === MODE.air) {
      frame = s.vy < 0 ? FRAME.jumpUp : FRAME.jumpDown;
    } else if (s.vx !== 0) {
      frame = [FRAME.run1, FRAME.run2, FRAME.run3, FRAME.run2][Math.floor(this.runFrame) % 4];
    }
    if (s.atkT > 0 && s.mode !== MODE.ladder && s.mode !== MODE.dead && !baby) frame = FRAME.attack;
    if (this.landT > 0 && s.mode === MODE.ground) sy = 0.9;
    if (s.inv > 0 && s.mode !== MODE.dead && Math.floor(s.inv / 4) % 2) alpha *= 0.35;
    // 그림자 (땅에 서 있을 때만 — 뛰는 동안 발에 붙어 따라 올라가 보였다)
    if (s.mode === MODE.ground) {
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.beginPath(); ctx.ellipse(x, y, baby ? 9 : 13, 3.5, 0, 0, TAU); ctx.fill();
    }
    const face = s.mode === MODE.ladder ? (Math.floor(s.y / SUB / 10) % 2 ? 1 : -1) : s.face;
    drawHero(ctx, heroArt(this.char), x, y, h, frame, face, { alpha, rot, pivot: rot ? 0.3 : 0, sy });
    if (baby && s.mode !== MODE.dead) {
      // 아기 모자 + 남은 시간 고리
      ctx.fillStyle = '#FF8FB1';
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x + s.face * 2, y - h + 4, 10, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(x + s.face * 2, y - h - 6, 3, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,143,177,.9)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y - h - 16, 6, -Math.PI / 2, -Math.PI / 2 + TAU * (s.formT / (8 * 60))); ctx.stroke();
    }
    if (s.shield && s.mode !== MODE.dead) {
      const r = (baby ? 22 : 32) + Math.sin(this.time * 5) * 1.5;
      const cy = y - (baby ? 12 : 22);
      const g = ctx.createRadialGradient(x - r * 0.3, cy - r * 0.3, 2, x, cy, r);
      g.addColorStop(0, 'rgba(255,255,255,.55)');
      g.addColorStop(0.7, 'rgba(159,214,255,.18)');
      g.addColorStop(1, 'rgba(111,216,255,.45)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x, cy, r * 0.9, r, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.8)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath(); ctx.arc(x - r * 0.35, cy - r * 0.45, r * 0.18, Math.PI, Math.PI * 1.6); ctx.stroke();
    }
    // 무기 단계 빛 (3단계)
    if (s.lv >= 3 && s.mode !== MODE.dead && !baby) {
      ctx.fillStyle = `rgba(255,211,77,${0.25 + 0.15 * Math.sin(this.time * 8)})`;
      ctx.beginPath(); ctx.ellipse(x, y - 1, 16, 4, 0, 0, TAU); ctx.fill();
    }
  }

  // ---------- 알갱이 · 날씨

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.parts) {
      const u = p.life / p.max;
      ctx.globalAlpha = Math.min(1, u * 1.5);
      if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 3 * u + 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.3 - u * 0.6), 0, TAU); ctx.stroke();
      } else if (p.kind === 'text') {
        ctx.font = `${p.size}px Jua, sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = OUT;
        ctx.strokeText(p.text ?? '', p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text ?? '', p.x, p.y);
      } else if (p.kind === 'shard') {
        ctx.fillStyle = p.color;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.life * 12); ctx.fillRect(-p.size, -p.size / 2, p.size * 2, p.size); ctx.restore();
      } else if (p.kind === 'smoke') {
        ctx.fillStyle = p.color;
        ctx.globalAlpha *= 0.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.4 - u * 0.5), 0, TAU); ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawWeather(ctx: CanvasRenderingContext2D, v: ViewBox): void {
    const kind = this.look.weather;
    if (kind === 'none') return;
    const n = kind === 'rain' ? 70 : kind === 'mist' ? 8 : 40;
    while (this.flakes.length < n) this.flakes.push({ x: Math.random(), y: Math.random(), v: 0.5 + Math.random(), d: Math.random() * TAU, r: Math.random() });
    // 지난 그리기 뒤 흐른 시간 (tick 의 this.time) — 1/60 고정이면 120Hz 화면에서 두 배로 빨랐다. 멈춤 중엔 0
    const dt = Math.min(0.1, Math.max(0, this.time - this.wxT));
    this.wxT = this.time;
    const k = dt * 60;
    for (const f of this.flakes) {
      if (kind === 'snow') { f.y += dt * 0.08 * f.v; f.x += Math.sin(this.time + f.d) * 0.0006 * k; }
      else if (kind === 'rain') { f.y += dt * 1.4 * f.v; f.x -= dt * 0.25; }
      else if (kind === 'ember') { f.y -= dt * 0.1 * f.v; f.x += Math.sin(this.time * 2 + f.d) * 0.0008 * k; }
      else if (kind === 'spray') { f.y += dt * 0.3 * f.v; }
      else if (kind === 'mist') { f.x += dt * 0.01 * f.v; }
      else { f.x += Math.sin(this.time + f.d) * 0.0005 * k; f.y += Math.cos(this.time * 0.7 + f.d) * 0.0004 * k; }
      if (f.y > 1.05) f.y -= 1.1;
      if (f.y < -0.05) f.y += 1.1;
      if (f.x < -0.05) f.x += 1.1;
      if (f.x > 1.05) f.x -= 1.1;
      const x = f.x * v.cssW, y = f.y * v.cssH;
      if (kind === 'snow') { ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(x, y, (1.5 + f.r * 2) * v.s, 0, TAU); ctx.fill(); }
      else if (kind === 'rain') { ctx.strokeStyle = 'rgba(200,220,255,.45)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 5 * v.s, y + 18 * v.s); ctx.stroke(); }
      else if (kind === 'ember') { ctx.fillStyle = `rgba(255,${140 + f.r * 80},60,${0.5 + 0.4 * Math.sin(this.time * 6 + f.d)})`; ctx.fillRect(x, y, 3 * v.s, 3 * v.s); }
      else if (kind === 'spray') { ctx.fillStyle = 'rgba(220,240,255,.35)'; ctx.beginPath(); ctx.arc(x, y, 2 * v.s, 0, TAU); ctx.fill(); }
      else if (kind === 'mist') {
        const g = ctx.createRadialGradient(x, y, 0, x, y, 180 * v.s);
        g.addColorStop(0, 'rgba(200,230,210,.12)'); g.addColorStop(1, 'rgba(200,230,210,0)');
        ctx.fillStyle = g; ctx.fillRect(x - 180 * v.s, y - 180 * v.s, 360 * v.s, 360 * v.s);
      } else { ctx.fillStyle = `rgba(200,255,160,${0.3 + 0.5 * Math.abs(Math.sin(this.time * 2 + f.d))})`; ctx.beginPath(); ctx.arc(x, y, 2 * v.s, 0, TAU); ctx.fill(); }
    }
  }
}

// ---------------------------------------------------------------- 코드 도형 (그림이 없는 것 — ASSETS.md)

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function arrowHead(ctx: CanvasRenderingContext2D, x: number, y: number, dir: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + dir * r, y); ctx.lineTo(x - dir * r * 0.4, y - r * 0.7); ctx.lineTo(x - dir * r * 0.4, y + r * 0.7); ctx.closePath();
  ctx.fill();
}

/**
 * 땅을 타고 가는 충격파 (보스 · 소 · 고양이): 앞으로 기운 금빛 칼날 그림 + 뒤따르는 잔상 둘 + 빛 (가만히 선 초승달로 보이지 않게).
 * 그림이 아직이면 false
 */
function drawShock(ctx: CanvasRenderingContext2D, x: number, y: number, hw: number, hh: number, dir: number, age: number): boolean {
  if (!img(shotUrl('shock'))) return false;
  const g = ctx.createRadialGradient(x, y, 2, x, y, hh * 1.8);
  g.addColorStop(0, 'rgba(255,224,102,.5)');
  g.addColorStop(1, 'rgba(255,224,102,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, hh * 1.8, 0, TAU); ctx.fill();
  const long = hh * 2.7, tilt = dir * 0.3, sy = 1.12 + Math.sin(age * 0.8) * 0.1;
  const a0 = ctx.globalAlpha;
  for (const [back, al, k] of [[16, 0.22, 0.8], [8, 0.45, 0.9]] as const) {
    ctx.globalAlpha = a0 * al;
    sprite(ctx, 'shock', x - dir * back, y + hh * (1 - k) * 0.6, long * k, tilt, dir < 0, sy);
  }
  ctx.globalAlpha = a0;
  sprite(ctx, 'shock', x + dir * hw * 0.2, y - hh * 0.12, long, tilt, dir < 0, sy);
  // 땅에서 튀는 불티
  ctx.fillStyle = '#FFF4C2';
  for (let k = 0; k < 3; k++) {
    const u = ((age * 0.09 + k * 0.37) % 1);
    ctx.globalAlpha = a0 * (1 - u);
    ctx.fillRect(x - dir * (4 + u * 16 + k * 3), y + hh - 2 - u * (8 + k * 4), 2.5, 2.5);
  }
  ctx.globalAlpha = a0;
  return true;
}

function drawBoulder(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  if (prop(ctx, 'boulder', -r - 1, -r - 1, r * 2 + 2, r * 2 + 2)) { ctx.restore(); return; }
  ctx.fillStyle = '#8A8478';
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#5A564E';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.2); ctx.lineTo(r * 0.1, r * 0.1); ctx.lineTo(r * 0.3, r * 0.6); ctx.stroke();
  ctx.restore();
}

export function drawBox(ctx: CanvasRenderingContext2D, kind: number, x: number, y: number): void {
  if (kind === 0 ? prop(ctx, 'jar', x - 14, y - 33, 28, 33) : prop(ctx, 'chest', x - 17, y - 30, 33, 30)) return;
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 2.5;
  if (kind === 0) {
    // 항아리
    ctx.fillStyle = '#9A5A34';
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 26); ctx.lineTo(x + 7, y - 26);
    ctx.quadraticCurveTo(x + 16, y - 18, x + 13, y - 6); ctx.quadraticCurveTo(x + 10, y, x, y);
    ctx.quadraticCurveTo(x - 10, y, x - 13, y - 6); ctx.quadraticCurveTo(x - 16, y - 18, x - 7, y - 26);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#6A3A20'; ctx.fillRect(x - 8, y - 29, 16, 4); ctx.strokeRect(x - 8, y - 29, 16, 4);
    ctx.strokeStyle = '#E2B07A'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x - 11, y - 14); ctx.quadraticCurveTo(x, y - 10, x + 11, y - 14); ctx.stroke();
  } else {
    // 궤짝
    ctx.fillStyle = '#B07A4A';
    roundRect(ctx, x - 15, y - 22, 30, 22, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#8A5A34';
    roundRect(ctx, x - 15, y - 26, 30, 9, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFD34D';
    ctx.fillRect(x - 3, y - 18, 6, 7); ctx.strokeRect(x - 3, y - 18, 6, 7);
    ctx.fillRect(x - 15, y - 13, 3, 10); ctx.fillRect(x + 12, y - 13, 3, 10);
  }
}

export function drawKey(ctx: CanvasRenderingContext2D, x: number, y: number, k: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  if (prop(ctx, 'key', -11, -16, 22.5, 32)) { ctx.restore(); return; }
  ctx.fillStyle = '#FFD34D';
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(-8, 0, 7, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillRect(-2, -3, 18, 6); ctx.strokeRect(-2, -3, 18, 6);
  ctx.fillRect(10, 2, 3, 6); ctx.fillRect(15, 2, 3, 5);
  ctx.fillStyle = OUT; ctx.beginPath(); ctx.arc(-8, 0, 2.5, 0, TAU); ctx.fill();
  ctx.restore();
}

/** 아이템 (그림이 있으면 그림, 없으면 코드 도형) */
export function drawItem(ctx: CanvasRenderingContext2D, code: string, x: number, y: number, k: number, time: number): void {
  const map: Record<string, ItemArt> = { c: 'coin', g: 'gold', t: 'treasure', k: 'clock', p: 'pouch' };
  const art = map[code] ? img(itemUrl(map[code])) : null;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  if (art) {
    const sz = code === 'c' ? 22 : 30;
    ctx.drawImage(art, -sz / 2, -sz / 2, sz, sz);
  } else if ((code === 's' || code === 'w') && prop(ctx, code === 's' ? 'orb-shield' : 'orb-weapon', -13, -13, 26, 26)) {
    ctx.strokeStyle = `rgba(255,255,255,${0.4 + 0.3 * Math.sin(time * 6)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
  } else if (code === 's' || code === 'w') {
    const col = code === 's' ? ['#FFFFFF', '#6FD8FF', '#3D8BFF'] : ['#FFF4C2', '#FF9A2E', '#E8501A'];
    const g = ctx.createRadialGradient(-4, -4, 1, 0, 0, 13);
    g.addColorStop(0, col[0]); g.addColorStop(0.6, col[1]); g.addColorStop(1, col[2]);
    ctx.fillStyle = g;
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '13px Jua, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(code === 's' ? '◎' : '⚔', 0, 1);
    ctx.strokeStyle = `rgba(255,255,255,${0.4 + 0.3 * Math.sin(time * 6)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
  } else {
    // 그림을 못 읽음: 동그란 금 · 상자 · 시계 · 주머니
    const col: Record<string, string> = { c: '#FFD34D', g: '#F0A500', t: '#FF4D6D', k: '#FFFFFF', p: '#E8564A' };
    ctx.fillStyle = col[code] ?? '#FFD34D';
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, code === 'c' ? 9 : 12, 0, TAU); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

type CodeFoe = 'toad' | 'serpent' | 'icicle' | 'cloud' | 'crab' | 'blob';
function drawCodeFoe(ctx: CanvasRenderingContext2D, kind: CodeFoe, f: Foe, x: number, y: number, hw: number, h: number, t: number, flash: number): void {
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 2.5;
  const face = f.face;
  const white = flash > 0;
  const eye = (ex: number, ey: number, r = 3.5) => {
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(ex, ey, r, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = OUT; ctx.beginPath(); ctx.arc(ex + face, ey, r * 0.45, 0, TAU); ctx.fill();
  };
  switch (kind) {
    case 'toad': {
      const crouch = f.st === FST.warn ? 0.8 : 1;
      ctx.fillStyle = white ? '#FFFFFF' : '#6E8A3E';
      ctx.beginPath(); ctx.ellipse(x, y - h * 0.45 * crouch, hw + 2, h * 0.5 * crouch, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#C8D88A';
      ctx.beginPath(); ctx.ellipse(x + face * 4, y - h * 0.3 * crouch, hw * 0.6, h * 0.25, 0, 0, TAU); ctx.fill();
      eye(x + face * 6, y - h * 0.9 * crouch);
      eye(x - face * 4, y - h * 0.95 * crouch);
      ctx.fillStyle = '#E86A5A'; ctx.beginPath(); ctx.arc(x + face * hw * 0.6, y - h * 0.15, 2, 0, TAU); ctx.fill();
      break;
    }
    case 'serpent': {
      ctx.fillStyle = white ? '#FFFFFF' : '#3FBF8F';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let k = 0; k <= 8; k++) {
        const px = x - face * (hw - k * (hw * 2) / 8);
        const py = y - 7 - Math.sin(t * 8 + k) * 4;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.lineWidth = 12; ctx.strokeStyle = OUT; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineWidth = 8; ctx.strokeStyle = white ? '#FFFFFF' : '#3FBF8F'; ctx.stroke();
      ctx.lineCap = 'butt'; ctx.lineWidth = 2.5; ctx.strokeStyle = OUT;
      ctx.beginPath(); ctx.ellipse(x + face * hw, y - h * 0.55, 10, 8, 0, 0, TAU); ctx.fill(); ctx.stroke();
      eye(x + face * (hw + 3), y - h * 0.7, 2.5);
      break;
    }
    case 'icicle': {
      const jx = f.st === FST.warn ? Math.sin(t * 50) * 2 : 0;
      ctx.fillStyle = white ? '#FFFFFF' : '#BFE8FF';
      ctx.beginPath(); ctx.moveTo(x - hw + jx, y - h); ctx.lineTo(x + hw + jx, y - h); ctx.lineTo(x + jx, y); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillRect(x - 3 + jx, y - h + 4, 3, h * 0.5);
      if (f.st === FST.warn) {
        ctx.fillStyle = 'rgba(255,77,109,.35)';
        ctx.fillRect(x - hw, y, hw * 2, 400);
      }
      break;
    }
    case 'cloud': {
      ctx.fillStyle = white ? '#FFFFFF' : '#9AA3B2';
      ctx.beginPath();
      ctx.arc(x - 10, y - h * 0.4, 11, 0, TAU); ctx.arc(x + 6, y - h * 0.55, 14, 0, TAU); ctx.arc(x + 16, y - h * 0.35, 9, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#6A7180'; ctx.fillRect(x - 18, y - h * 0.3, 36, 6);
      eye(x - 2 + face * 3, y - h * 0.5);
      eye(x + 10 + face * 3, y - h * 0.5);
      if (f.st === FST.warn) { ctx.strokeStyle = '#FFE066'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x - 5, y + 6); ctx.lineTo(x + 3, y + 4); ctx.lineTo(x - 2, y + 16); ctx.stroke(); }
      break;
    }
    case 'crab': {
      ctx.fillStyle = white ? '#FFFFFF' : '#E8564A';
      ctx.beginPath(); ctx.ellipse(x, y - h * 0.5, hw, h * 0.45, 0, 0, TAU); ctx.fill(); ctx.stroke();
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.arc(x + s * (hw + 6), y - h * 0.7 + Math.sin(t * 6) * 2, 7, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + s * hw * 0.5, y - 4); ctx.lineTo(x + s * (hw + 2), y); ctx.stroke();
      }
      eye(x - 5, y - h - 2, 3);
      eye(x + 5, y - h - 2, 3);
      break;
    }
    default: {
      ctx.fillStyle = white ? '#FFFFFF' : '#8A5AD6';
      ctx.beginPath(); ctx.ellipse(x, y - h / 2, hw, h / 2, 0, 0, TAU); ctx.fill(); ctx.stroke();
      eye(x + face * 4, y - h * 0.65);
    }
  }
}

/** 휘두르기 (소 철퇴 · 호랑이 발톱 · 원숭이 여의봉 · 고양이 할퀴기): box = 세계 좌표 판정 상자, p = 0→1 진행 */
export function drawSwing(ctx: CanvasRenderingContext2D, char: string, box: readonly number[], p: number, face: number, dir: number, lv: number, time: number): void {
  const [x0, y0, x1, y1] = box;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const rw = (x1 - x0) / 2, rh = (y1 - y0) / 2;
  const col = CHAR_COLOR[char] ?? '#FFFFFF';
  ctx.save();
  // 규칙 4 (주인: "이펙트도 키워줘"): 맞는 상자 전체에 번쩍이는 빛 + 굵은 선
  const flash = ctx.createRadialGradient(cx, cy, 2, cx, cy, Math.max(rw, rh) * 1.15);
  flash.addColorStop(0, 'rgba(255,255,255,.75)');
  flash.addColorStop(0.45, col);
  flash.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalAlpha = 0.45 * (1 - p);
  ctx.fillStyle = flash;
  ctx.beginPath(); ctx.ellipse(cx, cy, rw * 1.15, rh * 1.1, 0, 0, TAU); ctx.fill();
  ctx.globalAlpha = 0.95 * (1 - p * 0.5);
  ctx.strokeStyle = col;
  ctx.lineCap = 'round';
  if (char === 'monkey') {
    // 여의봉: 세로로 긴 막대 (3단계는 빙글)
    const ang = lv >= 3 ? time * 25 : dir === ADIR.fwd ? (face > 0 ? -0.25 : 0.25) * (1 - p) : 0;
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    const len = Math.max(rw, rh);
    ctx.lineWidth = 13; ctx.strokeStyle = OUT;
    ctx.beginPath(); ctx.moveTo(0, -len); ctx.lineTo(0, len); ctx.stroke();
    ctx.lineWidth = 8; ctx.strokeStyle = '#E8564A';
    ctx.beginPath(); ctx.moveTo(0, -len); ctx.lineTo(0, len); ctx.stroke();
    ctx.fillStyle = '#FFD34D';
    ctx.fillRect(-6, -len, 12, 12); ctx.fillRect(-6, len - 12, 12, 12);
  } else if (char === 'tiger' || char === 'cat') {
    // 발톱 자국 3줄
    ctx.lineWidth = char === 'cat' ? 5 : 8;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      const a0 = -1.2 + p * 0.6, a1 = a0 + 1.6 * Math.min(1, p * 2 + 0.3);
      ctx.ellipse(cx - face * rw * 0.3, cy + k * rh * 0.28, rw * 1.05, rh * 0.85, 0, face > 0 ? a0 : Math.PI - a1, face > 0 ? a1 : Math.PI - a0);
      ctx.stroke();
    }
  } else {
    // 철퇴: 반달 휘두름 + 방울
    ctx.lineWidth = 12;
    ctx.globalAlpha *= 0.6;
    const start = dir === ADIR.up ? Math.PI : dir === ADIR.down ? 0 : -Math.PI / 2;
    const sweep = Math.PI * Math.min(1, 0.3 + p * 1.2);
    ctx.beginPath();
    ctx.ellipse(cx - face * rw * 0.4, cy, rw * 1.05, rh * 1.0, 0, face > 0 ? start : Math.PI - start - sweep, face > 0 ? start + sweep : Math.PI - start);
    ctx.stroke();
    ctx.globalAlpha = 1;
    const a = (face > 0 ? start + sweep : Math.PI - start - sweep);
    const bx = cx - face * rw * 0.4 + Math.cos(a) * rw * 1.05, by = cy + Math.sin(a) * rh * 1.0;
    ctx.fillStyle = '#F0A500'; ctx.strokeStyle = OUT; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(bx, by, 13, 0, TAU); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/** 투사체 모양 (판 · 캐릭터 고르기 미리 보기가 같이 쓴다) */
export function drawShotShape(
  ctx: CanvasRenderingContext2D, char: string, kind: string, si: number, trail: boolean, x: number, y: number, hw: number, hh: number,
  vx: number, vy: number, age: number, lv: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 2;
  const spin = age * 0.5;
  const ang = Math.atan2(vy, vx);
  if (trail) {
    if (char === 'snake') {
      ctx.fillStyle = 'rgba(155,221,74,.55)';
      ctx.beginPath(); ctx.ellipse(0, hh - 2, hw, hh * 0.6, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(200,255,140,.7)'; ctx.beginPath(); ctx.arc(-3, hh - 4 - (age % 20) / 4, 2, 0, TAU); ctx.fill();
    } else {
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, hw + 2);
      g.addColorStop(0, 'rgba(255,244,194,.9)'); g.addColorStop(0.5, 'rgba(255,154,46,.7)'); g.addColorStop(1, 'rgba(232,80,26,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, 0, hw + 2, hh + 4 + Math.sin(age) * 2, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
    return;
  }
  if (si < 0) {
    // 충격파 (소 3단계 · 고양이 3단계)
    const dir = vx >= 0 ? 1 : -1;
    if (drawShock(ctx, 0, 0, hw, hh, dir, age)) { ctx.restore(); return; }
    ctx.fillStyle = 'rgba(255,224,102,.85)';
    ctx.beginPath();
    ctx.moveTo(-dir * hw, hh);
    ctx.quadraticCurveTo(dir * hw * 1.5, 0, -dir * hw * 0.2, -hh * 1.3);
    ctx.quadraticCurveTo(dir * hw * 0.3, 0, -dir * hw, hh);
    ctx.fill(); ctx.stroke();
    ctx.restore();
    return;
  }
  // 그림 (public/art/shot): 긴 쪽 = 맞는 상자보다 조금 크게. 아직이거나 못 읽었으면 아래 코드 도형
  const art = SHOT_ART[char];
  if (art) {
    const R = Math.max(hw, hh);
    const [long, rot, flip] = char === 'rat' ? [R * 2 + 8, spin, false] : char === 'rabbit' ? [R * 2 + 8, 0, false] : char === 'dragon' ? [R * 2 + 6, age * 0.08, false]
      : char === 'snake' ? [hw * 2 + 10, 0, vx < 0] : char === 'horse' ? [hw * 2 + 8, ang, false] : char === 'sheep' ? [R * 2 + 6, spin * 0.6, false]
        : char === 'rooster' ? [hw * 2 + 14, ang, false] : char === 'dog' ? [hw * 2 + 10, spin * 0.6, false] : [R * 2 + 8, x / Math.max(1, hw), false];
    if (char === 'dragon') {
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, hw + 9);
      g.addColorStop(0, 'rgba(111,216,255,.5)');
      g.addColorStop(1, 'rgba(61,139,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, hw + 9, 0, TAU); ctx.fill();
    }
    if (sprite(ctx, art, 0, char === 'snake' ? 1 : 0, long as number, rot as number, flip as boolean)) {
      if (char === 'rabbit' && lv >= 2) { ctx.strokeStyle = 'rgba(255,211,77,.8)'; ctx.beginPath(); ctx.arc(0, 0, hw + 6, 0, TAU); ctx.stroke(); }
      ctx.restore();
      return;
    }
  }
  switch (char) {
    case 'rat': {
      ctx.rotate(spin);
      ctx.fillStyle = '#CFD6DE';
      ctx.beginPath();
      for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU; ctx.lineTo(Math.cos(a) * hw, Math.sin(a) * hw); ctx.lineTo(Math.cos(a + 0.78) * hw * 0.35, Math.sin(a + 0.78) * hw * 0.35); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = OUT; ctx.beginPath(); ctx.arc(0, 0, 1.5, 0, TAU); ctx.fill();
      break;
    }
    case 'rabbit': {
      ctx.fillStyle = '#FFF8E8';
      ctx.beginPath(); ctx.arc(0, 0, hw + 1, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#FF8FB1'; ctx.beginPath(); ctx.arc(-2, -2, 2.5, 0, TAU); ctx.fill();
      if (lv >= 2) { ctx.strokeStyle = 'rgba(255,211,77,.8)'; ctx.beginPath(); ctx.arc(0, 0, hw + 4, 0, TAU); ctx.stroke(); }
      break;
    }
    case 'dragon': {
      const g = ctx.createRadialGradient(-hw * 0.3, -hw * 0.3, 1, 0, 0, hw + 3);
      g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.5, '#6FD8FF'); g.addColorStop(1, '#3D8BFF');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, hw, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.beginPath(); ctx.arc(0, 0, hw + 4 + Math.sin(age * 0.4) * 2, 0, TAU); ctx.stroke();
      break;
    }
    case 'snake': {
      ctx.fillStyle = '#9BDD4A';
      ctx.beginPath(); ctx.ellipse(0, 1, hw, hh, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#6A3A8A'; ctx.beginPath(); ctx.arc(hw * 0.3, -1, 2.5, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.arc(-hw * 0.4, 2, 2, 0, TAU); ctx.fill();
      break;
    }
    case 'horse': {
      ctx.rotate(ang);
      ctx.fillStyle = '#9A6A3A';
      ctx.fillRect(-hw, -2, hw * 2 - 8, 4);
      ctx.strokeRect(-hw, -2, hw * 2 - 8, 4);
      ctx.fillStyle = '#CFD6DE';
      ctx.beginPath(); ctx.moveTo(hw, 0); ctx.lineTo(hw - 12, -6); ctx.lineTo(hw - 12, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#E8564A'; ctx.fillRect(hw - 15, -4, 4, 8);
      break;
    }
    case 'sheep': {
      ctx.rotate(spin);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; ctx.arc(Math.cos(a) * hw * 0.5, Math.sin(a) * hw * 0.5, hw * 0.55, 0, TAU); }
      ctx.fill();
      ctx.strokeStyle = '#C9B48E'; ctx.beginPath(); ctx.arc(0, 0, hw * 0.9, 0, 4); ctx.stroke();
      break;
    }
    case 'rooster': {
      ctx.rotate(ang);
      ctx.fillStyle = '#FFD34D';
      ctx.beginPath(); ctx.ellipse(0, 0, hw + 3, hh * 0.6, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#E8564A'; ctx.beginPath(); ctx.moveTo(-hw - 3, 0); ctx.lineTo(hw + 3, 0); ctx.stroke();
      break;
    }
    case 'dog': {
      ctx.rotate(spin * 0.6);
      ctx.fillStyle = '#FFF4C2';
      ctx.fillRect(-hw * 0.7, -2.5, hw * 1.4, 5);
      ctx.strokeRect(-hw * 0.7, -2.5, hw * 1.4, 5);
      for (const s of [-1, 1]) for (const t of [-1, 1]) { ctx.beginPath(); ctx.arc(s * hw * 0.75, t * 3, 3.5, 0, TAU); ctx.fill(); ctx.stroke(); }
      break;
    }
    case 'pig': {
      ctx.rotate(x / Math.max(1, hw));
      ctx.fillStyle = '#7CC08A';
      ctx.beginPath(); ctx.arc(0, 0, hw, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#4E8068';
      ctx.beginPath(); ctx.moveTo(0, -hw); ctx.lineTo(0, hw); ctx.moveTo(-hw * 0.6, -hw * 0.8); ctx.quadraticCurveTo(-hw * 0.2, 0, -hw * 0.6, hw * 0.8); ctx.stroke();
      ctx.fillStyle = '#FF4D6D'; ctx.beginPath(); ctx.arc(0, -hw - 2, 2.5, 0, TAU); ctx.fill();
      break;
    }
    default: {
      ctx.fillStyle = CHAR_COLOR[char] ?? '#FFFFFF';
      ctx.beginPath(); ctx.ellipse(0, 0, hw, hh, 0, 0, TAU); ctx.fill(); ctx.stroke();
      void kind;
    }
  }
  ctx.restore();
}

/** 얼굴 그림 주소 (메뉴용) */
export { faceUrl, sideUrl, VIEW_H, VIEW_W };

/** 도감 · 지도 카드용 그림 하나: 요괴(FOES id) 또는 보스(BOSSES id)를 (x, y) 발 기준, 키 h 로. 그림이 아직이면 false (코드 도형은 바로 그림) */
export function drawFoeIcon(ctx: CanvasRenderingContext2D, id: string, boss: boolean, x: number, y: number, h: number, dark = false): boolean {
  if (boss) {
    const sh = bossLook(id).sh;
    if (!sh) return false;
    ctx.save();
    if (dark) ctx.filter = 'brightness(0)';
    const ok = drawSheetCell(ctx, sh, cellOf(sh.meta, ['idle'], 0), x, y, h, -1);
    ctx.restore();
    return ok;
  }
  const k = FOES.findIndex(f => f.id === id);
  if (k < 0) return false;
  const d = FOES[k];
  const look = foeLook(id);
  const art = look.art;
  ctx.save();
  if (dark) ctx.filter = 'brightness(0)';
  let ok = true;
  if (look.sh) {
    const sh = look.sh;
    ok = drawSheetCell(ctx, sh, cellOf(sh.meta, ['idle', 'walk'], 0), x, y, h, -1);
  } else {
    const kk = h / (d.h * art.scale);
    ctx.translate(x, y);
    ctx.scale(kk, kk);
    const f = { i: 0, k, x: 0, y: 0, vx: 0, vy: 0, face: -1, hp: 1, st: FST.act, tm: 0, oy: 0, age: 0, beh: 0, gnd: 1, stun: 0, flash: 0 } as unknown as Foe;
    drawCodeFoe(ctx, art.code ?? 'blob', f, 0, 0, d.hw, d.h, 0, 0);
  }
  ctx.restore();
  return ok;
}
