/**
 * 전장 그리기 (Canvas 2D). 기준 화면 높이 720 — 높이에 맞춰 늘이고 줄이며, 넓은 화면은 길을 더 넓게 보여 준다.
 * 게임 좌표(px, 길 0..2400)는 화면과 상관없다. 손님(1편)은 좌우를 뒤집어 그려 늘 내 성이 왼쪽이다 (mirror).
 *
 * 그림: 영웅 = 공용 옆모습 시트(hero.ts), 요괴 · 보스 = 옆모습 그림(assets.ts foeSideUrl, 없으면 시아디펜스 앞모습), 성 · 부적 · 번개 = assets.ts artUrl, 배경 = 공용 지역 배경 rNN.
 * 땅 띠 = ground-<지역> (좌우로 이어지는 그림, 못 읽으면 코드 띠), 투사체 = p-<종류> (못 읽으면 코드 원 · 선) — ASSETS.md.
 * 천둥 북 번개 · 맞음 · 쓰러짐 · 성 폭발 · 얼음 · 땅울림 = pixelfx 효과 (shared/pixelfx.js, 못 읽으면 번개는 코드 그림).
 */
import { artUrl, bottomPad, foeSideUrl, frontPad, img, pfxUrl, preload, regionUrl } from '../assets.ts';
import { PixelFx } from '../../../../shared/pixelfx.js';
import { HERO, HORN, LANE_PX, SUB, type Side, type Sim, type SimEvent, type Unit } from '../rules.ts';
import { FRAME, drawHero, heroArt } from './hero.ts';

/** 기준 화면 높이 */
export const BASE_H = 720;
/** 땅 (발끝) 높이 */
export const GROUND_Y = 560;
/** 하늘 유닛 높이 */
const AIR_Y = 395;
const INK = '#2A1A10';
const CREAM = '#FFF8E8';
const TEAM_A = '#3D8BFF';
const TEAM_B = '#FF4D6D';
const YOKAI_ROOF = '#2B2350'; // --pang-board (작은 면)
const WIN = '#4CB86A';

/** 지역 배경의 땅 띠 높이 비율 · 땅 색 (시아산책 regions.ts 와 같은 값) · under = 땅 띠 그림 아래를 채우는 색 (art/siege/build2.py 가 출력) */
const LOOK: Record<string, { horizon: number; grass: string; grassDark: string; dirt: string; dirtDark: string; under: string }> = {
  r01: { horizon: 0.779, grass: '#7CC08A', grassDark: '#5FA772', dirt: '#C98F58', dirtDark: '#A9733F', under: '#A1633B' },
  r02: { horizon: 0.786, grass: '#9CCB6A', grassDark: '#78A84E', dirt: '#C98F58', dirtDark: '#A9733F', under: '#A0643A' },
  r03: { horizon: 0.797, grass: '#6CC6B5', grassDark: '#4BA394', dirt: '#B07A4A', dirtDark: '#A9733F', under: '#5A3F28' },
  r04: { horizon: 0.821, grass: '#8FB8C8', grassDark: '#6A94A8', dirt: '#9A7A6A', dirtDark: '#7A5E52', under: '#232132' },
  r05: { horizon: 0.798, grass: '#8FCC9B', grassDark: '#5FA772', dirt: '#C98F58', dirtDark: '#A9733F', under: '#A4653D' },
  r06: { horizon: 0.812, grass: '#C9D1DD', grassDark: '#9AA3B2', dirt: '#8A8F9C', dirtDark: '#6C7180', under: '#857563' },
  r07: { horizon: 0.794, grass: '#7CC08A', grassDark: '#5FA772', dirt: '#C98F58', dirtDark: '#A9733F', under: '#A1643D' },
  r08: { horizon: 0.832, grass: '#E8F2FC', grassDark: '#C9DDF2', dirt: '#D6E6F5', dirtDark: '#B5CBE2', under: '#E3EDF3' },
  r09: { horizon: 0.828, grass: '#E2D3B5', grassDark: '#C9B48E', dirt: '#9A8C7E', dirtDark: '#7E7266', under: '#887A6F' },
  r10: { horizon: 0.85, grass: '#6A7A96', grassDark: '#4E5C78', dirt: '#E8DCC8', dirtDark: '#C9B9A0', under: '#383C45' },
  r11: { horizon: 0.845, grass: '#6FA88A', grassDark: '#4E8068', dirt: '#8C6A50', dirtDark: '#6C503C', under: '#2A3040' },
  r12: { horizon: 0.803, grass: '#E2B07A', grassDark: '#C98F58', dirt: '#D9A05B', dirtDark: '#B07A4A', under: '#E0954C' },
};

/** 영웅 그림 키 (px, 기준 화면) */
const HERO_H: Record<string, number> = { rat: 72, ox: 128, tiger: 112, rabbit: 100, dragon: 118, snake: 96, horse: 118, sheep: 106, monkey: 100, rooster: 92, dog: 106, pig: 118, cat: 100 };
const FOE_H = 100;
const BOSS_H = 210;
/**
 * 보스마다 그림 키 고침 (화면만). 보스 그림은 모두 같은 네모 칸에 꽉 차게 구워져 있어서, 깃털 투구 · 갓처럼 머리 장식이 높은 보스는
 * 몸이 다른 보스보다 작게 보인다 → 그만큼 키워 몸집을 맞춘다 (발끝은 그대로 땅에)
 */
const BOSS_SCALE: Record<string, number> = { guardCaptain: 1.12, reaper: 1.18 };
const foeH = (u: { type: string; isBoss: boolean }) => (u.isBoss ? Math.round(BOSS_H * (BOSS_SCALE[u.type] ?? 1)) : FOE_H);

/** 그림별 흰 실루엣 (맞을 때 번쩍) — 오프스크린 캔버스에 한 번 만들어 둔다. 메인 캔버스에 source-atop 을 쓰면 배경째 하얗게 칠해진다 */
const whiteCache = new WeakMap<HTMLImageElement, HTMLCanvasElement | null>();
function whiteOf(im: HTMLImageElement): HTMLCanvasElement | null {
  const got = whiteCache.get(im);
  if (got !== undefined) return got;
  let cv: HTMLCanvasElement | null = null;
  try {
    const s = Math.min(1, 256 / Math.max(im.naturalWidth, im.naturalHeight));
    cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(im.naturalWidth * s));
    cv.height = Math.max(1, Math.round(im.naturalHeight * s));
    const g = cv.getContext('2d');
    if (g) {
      g.drawImage(im, 0, 0, cv.width, cv.height);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = '#FFFFFF';
      g.fillRect(0, 0, cv.width, cv.height);
    } else cv = null;
  } catch {
    cv = null;
  }
  whiteCache.set(im, cv);
  return cv;
}

/** 투사체가 날아가는 시간 (ms) — 용 빛줄기는 바로 닿는다 */
const shotDur = (kind: string) => (kind === 'dragon' ? 160 : kind === 'rabbit' ? 420 : 260);
/** 닿은 자리의 불꽃이 남는 시간 (ms) */
const SPARK_MS = 130;

/**
 * 땅 띠 그림 ground-<지역> (art/siege/build2.py): 화면 기준 px 의 2배로 저장, 띠 윗줄이 그림 위에서 GROUND_HEAD 만큼 아래
 * (그 위는 풀 포기 · 구름 봉우리가 배경 위로 올라오는 자리). 윗줄은 발끝보다 GROUND_TOP 위 — 유닛 · 성이 띠 윗면 안쪽에 서게 (코드 띠의 14 보다 조금 높다).
 */
const GROUND_K = 0.5;
const GROUND_HEAD = 17.6;
const GROUND_TOP = 24;

/**
 * 투사체 그림 p-<name> (오른쪽으로 날아가는 그림). w = 화면 기준 폭, spin = 날아가며 도는 바퀴 수, nose = 날아가는 쪽으로 기울이기.
 * 요괴 성의 화살은 'arrow-y' (뼈 화살).
 */
const SHOT_ART: Record<string, { art: string; w: number; spin?: number; nose?: boolean }> = {
  rabbit: { art: 'p-cake', w: 46, spin: 1 },
  snake: { art: 'p-venom', w: 46, nose: true },
  sheep: { art: 'p-wool', w: 42, spin: 1.5 },
  arrow: { art: 'p-arrow', w: 58, nose: true },
  'arrow-y': { art: 'p-arrow-y', w: 58, nose: true },
  water: { art: 'p-water', w: 48, nose: true },
  fox: { art: 'p-fox', w: 52, nose: true },
  spirit: { art: 'p-spirit', w: 50, nose: true },
  dragon: { art: 'p-dragon', w: 62 },
};

/** 움직임 줄이기 설정: 흔들림 · 떠다니는 빛 · 색종이를 뺀다 */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const CONF_COLS = ['#FFD34D', '#FF8FA3', '#4AA8FF', '#4CB86A', '#FFFFFF'];
interface Conf { x: number; y: number; vx: number; vy: number; c: string; born: number; r: number }
interface Floater { x: number; y: number; text: string; color: string; born: number; big: boolean }
interface Shot { x0: number; y0: number; x1: number; y1: number; born: number; dur: number; kind: string; side: Side }
interface Puff { x: number; y: number; born: number; color: string; r: number }
interface Ring { x: number; y: number; born: number; color: string; r: number }

export interface ViewSides {
  /** 성 모양: 'zodiac' | 'yokai' */
  castle: [string, string];
}

export class FieldView {
  readonly cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  /** 화면 css px */
  w = 0;
  h = 0;
  /** 기준 → 화면 배율 */
  k = 1;
  /** 화면에 보이는 길 폭 (기준 px) */
  viewW = 1280;
  /** 카메라 왼쪽 끝 (보기 좌표 px) */
  camX = 0;
  mirror = false;
  bg = 'r01';
  sides: ViewSides = { castle: ['zodiac', 'yokai'] };
  /** 아래 HUD 가 덮는 높이 (화면 px) — 땅(발끝)이 그 위에 오게 배율을 줄인다 */
  hudBottom = 0;
  private prevX = new Map<number, number>();
  private meta = new Map<number, { type: string; side: Side; isBoss: boolean; isFoe: boolean; air: boolean }>();
  private hurtAt = new Map<number, number>();
  private floaters: Floater[] = [];
  private shots: Shot[] = [];
  private puffs: Puff[] = [];
  private rings: Ring[] = [];
  private flash = 0;
  private bolts: { x: number; born: number; art: number }[] = [];
  /** pixelfx 효과 (보기 좌표, 기준 px) */
  private pfx = new PixelFx(pfxUrl);
  private pfxLast = 0;
  private shake = 0;
  private castleHitAt: [number, number] = [-1e9, -1e9];
  private confs: Conf[] = [];
  private deaths: { u: { type: string; side: Side; isBoss: boolean; isFoe: boolean; air: boolean }; x: number; born: number }[] = [];

  constructor(cv: HTMLCanvasElement) {
    this.cv = cv;
    this.ctx = cv.getContext('2d')!;
    this.pfx.load(['bolt', 'hit', 'poof', 'boom', 'frost', 'blunt']);
    // 성 · 부적 · 번개 그림은 미리 (첫 프레임부터 그림 성이 보이게)
    preload([...['a', 'b', 'y'].flatMap((k) => [0, 1, 2, 3].map((i) => artUrl(`castle-${k}-${i}`))), artUrl('seal'), artUrl('bolt-1'), artUrl('bolt-2'), artUrl('bolt-3')]);
    // 투사체 그림도 미리 (첫 발부터 그림으로)
    preload([...Object.values(SHOT_ART).map((a) => artUrl(a.art)), artUrl('p-spark')]);
  }

  /** 효과 하나 (한꺼번에 너무 많으면 건너뛴다 — 유닛이 많은 판에서 느려지지 않게) */
  private fx(name: string, x: number, y: number, o: { scale?: number; flip?: boolean; delay?: number; center?: boolean } = {}) {
    if (this.pfx.list.length < 36) this.pfx.play(name, x, y, o);
  }

  resize() {
    const r = this.cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.cv.width = Math.round(this.w * dpr);
    this.cv.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.k = Math.min(this.h / BASE_H, Math.max(0.2, (this.h - this.hudBottom) / (GROUND_Y + 18)));
    this.viewW = this.w / this.k;
    this.clampCam();
  }

  /** 게임 x (px) → 보기 x */
  vx(px: number) {
    return this.mirror ? LANE_PX - px : px;
  }
  /** 편이 화면에서 가는 쪽 (+1 오른쪽) */
  dirOnScreen(side: Side) {
    const d = side === 0 ? 1 : -1;
    return this.mirror ? -d : d;
  }

  clampCam() {
    const min = -40;
    const max = LANE_PX + 40 - this.viewW;
    this.camX = max < min ? (LANE_PX - this.viewW) / 2 : Math.max(min, Math.min(max, this.camX));
  }
  /** 보기 x 를 화면 가운데로 */
  centerOn(vx: number) {
    this.camX = vx - this.viewW / 2;
    this.clampCam();
  }

  /** 판이 한 틱 나아가기 전: 위치를 기억해 두고 (보간용) */
  beforeStep(sim: Sim) {
    this.prevX.clear();
    this.meta.clear();
    for (const u of sim.units) {
      this.prevX.set(u.id, u.x);
      this.meta.set(u.id, { type: u.type, side: u.side, isBoss: u.isBoss, isFoe: u.isFoe, air: u.air });
    }
  }

  /** 판이 끝난 순간의 축하: 번쩍 + 흔들림 + 색종이 (화면만) */
  celebrate(now: number) {
    if (CALM) return;
    this.flash = now;
    this.shake = Math.max(this.shake, 9);
    for (let i = 0; i < 56; i++) {
      this.confs.push({ x: Math.random() * this.w, y: -20 - Math.random() * this.h * 0.5, vx: (Math.random() - 0.5) * 80, vy: 240 + Math.random() * 260, c: CONF_COLS[i % CONF_COLS.length], born: now, r: Math.random() * 6.28 });
    }
  }

  /** 틱 사건 → 연출 */
  onEvents(sim: Sim, evs: SimEvent[], now: number) {
    let hits = 0;
    for (const e of evs) {
      switch (e.t) {
        case 'hit': {
          // 투사체(화살 · 탄 · 토끼 포탄)가 날아가는 동안은 숫자 · 번쩍임을 미룬다 (피해는 같은 틱에 들어가지만 화면은 도착에 맞춘다)
          const delay = e.kind === 'shot' || e.kind === 'arrow' ? shotDur('') : e.kind === 'splash' ? shotDur('rabbit') : 0;
          this.hurtAt.set(e.id, now + delay);
          if (hits++ > 10 || this.floaters.length > 46) break;
          // 이번 틱에 쓰러진 유닛은 sim.units 에 없다 → 틱 전 정보(meta)로 높이를 잡는다
          const u = sim.units.find((x) => x.id === e.id) ?? this.meta.get(e.id);
          const y = u ? this.unitTop(u) : GROUND_Y - 80;
          const mine = e.side === (this.mirror ? 1 : 0);
          this.floaters.push({ x: this.vx(e.x / SUB) + (Math.random() - 0.5) * 16, y, text: String(e.dmg), color: e.kind === 'poison' ? '#7BD88F' : mine ? '#FFFFFF' : '#FFD34D', born: now + delay, big: e.dmg >= 60 });
          if (e.kind === 'melee' || e.kind === 'splash' || e.kind === 'stomp') this.fx('hit', this.vx(e.x / SUB), (u?.air ? AIR_Y : GROUND_Y) - 45, { center: true, scale: e.dmg >= 60 ? 1.1 : 0.75, flip: this.dirOnScreen(e.side) < 0, delay: delay / 1000 });
          break;
        }
        case 'shot': {
          const shooter = this.meta.get(e.from) ?? sim.units.find((x) => x.id === e.from);
          const x0 = this.vx(e.x0 / SUB);
          const x1 = this.vx(e.x1 / SUB);
          let y0 = GROUND_Y - 50;
          if (e.from === -1) y0 = GROUND_Y - 230;
          else if (shooter?.air) y0 = AIR_Y;
          // 요괴 성이 쏘는 화살은 뼈 화살
          const kind = e.from === -1 && this.sides.castle[e.side] === 'yokai' ? 'arrow-y' : e.type;
          const y1 = this.shotTargetAir(sim, e) ? AIR_Y - 45 : GROUND_Y - 45;
          if (this.shots.length < 60) this.shots.push({ x0, y0, x1, y1, born: now, dur: shotDur(kind), kind, side: e.side });
          break;
        }
        case 'death': {
          const u = this.meta.get(e.id) ?? sim.units.find((x) => x.id === e.id);
          if (u) this.deaths.push({ u: { type: u.type, side: u.side, isBoss: u.isBoss, isFoe: u.isFoe, air: u.air }, x: this.vx(e.x / SUB), born: now });
          this.puffs.push({ x: this.vx(e.x / SUB), y: u?.air ? AIR_Y : GROUND_Y - 30, born: now, color: CREAM, r: u?.isBoss ? 90 : 34 });
          this.fx('poof', this.vx(e.x / SUB), u?.air ? AIR_Y + 20 : GROUND_Y, { scale: u?.isBoss ? 2.6 : 1.2 });
          if (u?.isBoss) {
            // 보스가 쓰러질 때: 크게 흔들리고 번쩍, 폭발이 몇 번 이어진다
            const bx = this.vx(e.x / SUB);
            if (!CALM) this.shake = Math.max(this.shake, 18);
            this.flash = now;
            for (let i = 0; i < 4; i++) this.pfx.play('boom', bx + (Math.random() - 0.5) * 150, GROUND_Y - 30 - Math.random() * 110, { scale: 1.2 + Math.random() * 0.6, delay: i * 0.11, center: true });
            this.rings.push({ x: bx, y: GROUND_Y - 70, born: now, color: '#FFD34D', r: 200 }, { x: bx, y: GROUND_Y - 70, born: now + 120, color: '#FFFFFF', r: 280 });
            this.puffs.push({ x: bx - 60, y: GROUND_Y - 60, born: now + 80, color: '#B8A6FF', r: 70 }, { x: bx + 60, y: GROUND_Y - 90, born: now + 160, color: '#FFD34D', r: 70 });
          }
          break;
        }
        case 'heal':
          if (this.floaters.length < 46) this.floaters.push({ x: this.vx(e.x / SUB), y: GROUND_Y - 110, text: `+${e.amount}`, color: WIN, born: now, big: false });
          break;
        case 'castle': {
          const vxC = this.castleX(e.side);
          if (e.blocked) {
            this.rings.push({ x: vxC, y: GROUND_Y - 120, born: now, color: '#B8A6FF', r: 110 });
          } else {
            this.castleHitAt[this.screenSlot(e.side)] = now;
            this.shake = Math.max(this.shake, e.dmg >= 100 ? 10 : 4);
            if (e.dmg >= 60) this.fx('boom', vxC + (Math.random() - 0.5) * 80, GROUND_Y - 60, { scale: e.dmg >= 100 ? 1.4 : 1 });
            if (this.floaters.length < 50) this.floaters.push({ x: vxC + (Math.random() - 0.5) * 60, y: GROUND_Y - 260, text: String(e.dmg), color: '#FF8FA3', born: now, big: e.dmg >= 60 });
          }
          break;
        }
        case 'drum': {
          this.flash = now;
          const front = this.vx(e.side === 0 ? 200 : 2200);
          const dir = this.dirOnScreen(e.side);
          // pixelfx 번개 (주인 2026-12-08: 픽셀 효과로) — 그림을 못 읽었으면 예전 코드 번개
          const pfx = this.pfx.ready('bolt');
          for (let i = 0; i < 6; i++) {
            const bx = front + dir * (60 + i * 95 + Math.random() * 40);
            if (pfx) this.pfx.play('bolt', bx, GROUND_Y + 6, { scale: 2.2, delay: i * 0.06, flip: i % 2 === 1 });
            // 그림 번개(bolt-1..3)는 픽셀 효과와 번갈아 한 줄 걸러, 픽셀 효과가 없으면 줄마다 (그림도 없으면 예전 코드 번개)
            if (!pfx || i % 2 === 0) this.bolts.push({ x: bx, born: now + i * 40, art: 1 + (i % 3) });
          }
          this.shake = 12;
          break;
        }
        case 'skill': {
          // 얼음 종 · 보급 나팔 (코드 그림 + pixelfx frost; ASSETS.md)
          const front = this.vx(e.side === 0 ? 200 : 2200);
          const dir = this.dirOnScreen(e.side);
          if (e.kind === 'bell') {
            for (let i = 0; i < 5; i++) {
              const bx = front + dir * (90 + i * 200);
              this.rings.push({ x: bx, y: GROUND_Y - 20, born: now + i * 60, color: '#9FD6FF', r: 170 });
              this.fx('frost', bx, GROUND_Y, { scale: 2.2, delay: i * 0.06 });
            }
            this.shake = 5;
          } else {
            const cx = front - dir * 70;
            for (let i = 0; i < 3; i++) this.rings.push({ x: cx, y: GROUND_Y - 130, born: now + i * 140, color: '#FFD34D', r: 110 + i * 40 });
            this.floaters.push({ x: cx, y: GROUND_Y - 280, text: `기운 +${HORN.energy}`, color: '#FFD34D', born: now, big: true });
          }
          break;
        }
        case 'ability':
          this.rings.push({ x: this.vx(e.x / SUB), y: GROUND_Y - 20, born: now, color: e.kind === 'freeze' ? '#9FD6FF' : e.kind === 'burn' ? '#FF9A2E' : e.kind === 'trip' ? CREAM : '#FFD34D', r: e.kind === 'trip' ? 40 : 140 });
          if (e.kind === 'freeze') this.fx('frost', this.vx(e.x / SUB), GROUND_Y, { scale: 2 }); // 기준점 = 땅
          else if (e.kind === 'stomp') this.fx('blunt', this.vx(e.x / SUB), GROUND_Y - 10, { scale: 2.4 });
          break;
        case 'spawn':
          this.puffs.push({ x: this.vx(e.x / SUB), y: e.air ? AIR_Y : GROUND_Y - 20, born: now, color: e.boss ? '#B8A6FF' : '#FFFFFF', r: e.boss ? 80 : 26 });
          break;
        case 'revive':
          this.rings.push({ x: this.vx(e.x / SUB), y: GROUND_Y - 40, born: now, color: '#B8A6FF', r: 50 });
          break;
        default:
          break;
      }
    }
  }

  /** 편의 성 가운데 (보기 x) */
  castleX(side: Side) {
    return this.vx(side === 0 ? 100 : 2300);
  }
  /** 0 = 화면 왼쪽 성, 1 = 오른쪽 성 */
  screenSlot(side: Side): 0 | 1 {
    return (this.mirror ? 1 - side : side) as 0 | 1;
  }

  /** 투사체 과녁이 하늘 유닛인가 (쏜 유닛의 tgt, 성 화살은 도착 x 에 있는 적) */
  private shotTargetAir(sim: Sim, e: { from: number; side: Side; x1: number }): boolean {
    if (e.from >= 0) {
      const tid = sim.units.find((x) => x.id === e.from)?.tgt ?? -1;
      if (tid < 0) return false;
      return !!(sim.units.find((x) => x.id === tid) ?? this.meta.get(tid))?.air;
    }
    const t = sim.units.find((x) => x.side !== e.side && x.x === e.x1);
    if (t) return t.air;
    // 이번 틱에 쓰러진 과녁: 틱 전 위치로
    for (const [id, m] of this.meta) if (m.side !== e.side && this.prevX.get(id) === e.x1) return m.air;
    return false;
  }

  private unitTop(u: { type: string; isBoss: boolean; isFoe: boolean; air: boolean }) {
    const h = u.isBoss || u.isFoe ? foeH(u) : HERO_H[u.type] ?? 90;
    return (u.air ? AIR_Y : GROUND_Y) - h - 6;
  }

  /** 한 장 그리기. alpha = 지난 틱과 다음 틱 사이 (0..1) */
  draw(sim: Sim, alpha: number, now: number) {
    const c = this.ctx;
    const k = this.k;
    c.save();
    c.clearRect(0, 0, this.w, this.h);
    let sx = 0;
    let sy = 0;
    if (this.shake > 0.3) {
      sx = (Math.random() - 0.5) * this.shake;
      sy = (Math.random() - 0.5) * this.shake;
      this.shake *= 0.86;
    }
    c.scale(k, k);
    c.translate(sx, sy);
    this.drawBackground(c, now);
    c.translate(-this.camX, 0);
    // 성
    for (const side of [0, 1] as Side[]) this.drawCastle(c, sim, side, now);
    // 유닛: 땅 → 하늘, 같은 층은 깊이(아이디) 순
    const list = sim.units.slice().sort((a, b) => Number(a.air) - Number(b.air) || (a.id % 5) - (b.id % 5));
    for (const u of list) this.drawUnit(c, sim, u, alpha, now);
    this.drawDeaths(c, now);
    this.drawShots(c, now);
    this.pfx.update(this.pfxLast ? Math.min(0.1, (now - this.pfxLast) / 1000) : 0);
    this.pfxLast = now;
    this.pfx.draw(c);
    this.drawPuffs(c, now);
    this.drawFloaters(c, now);
    c.restore();
    // 천둥 북 번쩍
    const f = now - this.flash;
    if (f < 380) {
      c.save();
      c.globalAlpha = (1 - f / 380) * 0.55;
      c.fillStyle = '#FFF8C8';
      c.fillRect(0, 0, this.w, this.h);
      c.restore();
    }
    // 끝났을 때의 색종이 (화면 좌표)
    if (this.confs.length) {
      this.confs = this.confs.filter((p) => now - p.born < 2600);
      for (const p of this.confs) {
        const t = (now - p.born) / 1000;
        c.save();
        c.translate(p.x + p.vx * t + Math.sin(t * 5 + p.r) * 14, p.y + p.vy * t);
        c.rotate(p.r + t * 6);
        c.globalAlpha = t > 2 ? Math.max(0, 1 - (t - 2) / 0.6) : 1;
        c.fillStyle = p.c;
        c.fillRect(-5, -7, 10, 14);
        c.restore();
      }
    }
  }

  // ---------- 배경 ----------

  private drawBackground(c: CanvasRenderingContext2D, now = 0) {
    const look = LOOK[this.bg] ?? LOOK.r01;
    const im = img(regionUrl(this.bg));
    const vw = this.viewW;
    if (im) {
      // 그림의 땅 띠가 시작하는 곳을 길 높이에 맞춘다 (+ 조금 더 아래)
      const scale = (GROUND_Y + 10) / (look.horizon * im.naturalHeight);
      const iw = im.naturalWidth * scale;
      const ih = im.naturalHeight * scale;
      const par = this.camX * 0.45;
      let x0 = -(((par % iw) + iw) % iw);
      for (; x0 < vw; x0 += iw) c.drawImage(im, x0, 0, iw + 1, ih);
      // 위쪽이 남으면 하늘색
      if (ih < GROUND_Y) {
        c.fillStyle = '#9FD6FF';
        c.fillRect(0, ih, vw, GROUND_Y - ih);
      }
      // 살짝 흐리게 (유닛이 잘 보이게)
      c.fillStyle = 'rgba(255,248,232,0.16)';
      c.fillRect(0, 0, vw, GROUND_Y);
    } else {
      const g = c.createLinearGradient(0, 0, 0, GROUND_Y);
      g.addColorStop(0, '#4AA8FF');
      g.addColorStop(0.6, '#9FD6FF');
      g.addColorStop(1, '#FFE9B8');
      c.fillStyle = g;
      c.fillRect(0, 0, vw, GROUND_Y);
      // 먼 산
      c.fillStyle = look.grassDark;
      c.beginPath();
      c.moveTo(0, GROUND_Y);
      for (let x = 0; x <= vw + 200; x += 200) {
        const wx = x + this.camX * 0.45;
        c.lineTo(x - ((this.camX * 0.45) % 200), GROUND_Y - 80 - 50 * Math.abs(Math.sin(wx / 330)));
      }
      c.lineTo(vw, GROUND_Y);
      c.fill();
    }
    // 하늘에 천천히 떠다니는 빛 알갱이 (꾸밈 — 시간으로만 정해져 가볍다)
    if (!CALM) {
      c.fillStyle = '#FFFFFF';
      for (let i = 0; i < 12; i++) {
        const sp = 9 + (i % 4) * 5;
        const span = vw + 80;
        const x = ((((i * 197 + (now / 1000) * sp - this.camX * 0.6) % span) + span) % span) - 40;
        const y = 70 + ((i * 83) % (GROUND_Y - 200)) + Math.sin(now / 1400 + i * 1.7) * 14;
        c.globalAlpha = 0.16 + 0.14 * Math.sin(now / 900 + i * 2.3);
        c.beginPath();
        c.arc(x, y, 2.5 + (i % 3) * 1.3, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    this.drawGround(c, look);
  }

  /** 땅 띠: 지역 그림(ground-<지역>)을 카메라에 맞춰 이어 붙인다. 못 읽으면 예전 코드 띠 */
  private drawGround(c: CanvasRenderingContext2D, look: (typeof LOOK)[string]) {
    const vw = this.viewW;
    const bottom = Math.max(BASE_H, this.h / this.k) + 12;
    const tile = img(artUrl(`ground-${LOOK[this.bg] ? this.bg : 'r01'}`));
    if (tile) {
      const tw = tile.naturalWidth * GROUND_K;
      const th = tile.naturalHeight * GROUND_K;
      const top = GROUND_Y - GROUND_TOP - GROUND_HEAD;
      // 그림 아래는 그림 맨 아랫줄 색으로 (아래로 갈수록 조금 어둡게)
      c.fillStyle = look.under;
      c.fillRect(0, top + th - 2, vw, bottom - (top + th - 2));
      const sh = c.createLinearGradient(0, top + th - 2, 0, bottom);
      sh.addColorStop(0, 'rgba(42,26,16,0)');
      sh.addColorStop(1, 'rgba(42,26,16,0.16)');
      c.fillStyle = sh;
      c.fillRect(0, top + th - 2, vw, bottom - (top + th - 2));
      // 한 칸씩 정수 자리에 (칸 사이에 틈이 비치지 않게 0.5 겹친다)
      for (let x = -(((this.camX % tw) + tw) % tw); x < vw; x += tw) c.drawImage(tile, Math.floor(x), top, Math.ceil(tw) + 0.5, th);
      return;
    }
    // 코드 띠: 풀 → 흙길
    c.fillStyle = look.grass;
    c.fillRect(0, GROUND_Y - 14, vw, 24);
    c.fillStyle = look.dirt;
    c.fillRect(0, GROUND_Y + 8, vw, bottom - GROUND_Y);
    c.fillStyle = look.dirtDark;
    const off = -((this.camX % 120) + 120) % 120;
    for (let x = off; x < vw; x += 120) {
      c.fillRect(x, GROUND_Y + 40, 46, 7);
      c.fillRect(x + 64, GROUND_Y + 90, 30, 6);
    }
    c.fillStyle = look.grassDark;
    c.fillRect(0, GROUND_Y + 6, vw, 4);
    c.strokeStyle = INK;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, GROUND_Y - 14);
    c.lineTo(vw, GROUND_Y - 14);
    c.stroke();
  }

  // ---------- 성 ----------

  /**
   * 성 그림 (castle-a 파란 지붕 = 화면 왼쪽 편 · castle-b 빨간 지붕 = 오른쪽 편 · castle-y 요괴 성, 부서짐 0..3).
   * 그림은 성문이 오른쪽 → 화면 오른쪽 성은 뒤집는다. 아직 못 읽었으면 false (코드 그림으로).
   */
  private drawCastleArt(c: CanvasRenderingContext2D, sim: Sim, side: Side, now: number): boolean {
    const kind = this.sides.castle[side];
    const slot = this.screenSlot(side);
    const ratio = sim.castleMax[side] > 0 ? Math.max(0, sim.castle[side]) / sim.castleMax[side] : 1;
    const stage = ratio <= 0 ? 3 : ratio < 0.34 ? 2 : ratio < 0.67 ? 1 : 0;
    const key = kind === 'yokai' ? 'y' : slot === 0 ? 'a' : 'b';
    const im = img(artUrl(`castle-${key}-${stage}`));
    if (!im) return false;
    // 부서진 단계는 그림 폭이 좁다 → 멀쩡한 성과 성문 쪽 끝을 맞춘다 (단계가 바뀔 때 성문이 옆으로 튀지 않게)
    const whole = stage > 0 ? img(artUrl(`castle-${key}-0`)) : null;
    const face = slot === 0 ? 1 : -1;
    const hitT = now - this.castleHitAt[slot];
    const W = 256;
    const H = 320; // 그림 판 480×600 을 이 크기로
    const dx = whole ? (frontPad(im) - frontPad(whole)) * W : 0;
    c.save();
    c.translate(this.castleX(side), GROUND_Y + 10);
    if (hitT < 160) c.translate((Math.random() - 0.5) * 6, 0);
    c.save();
    c.scale(face, 1);
    c.drawImage(im, -W / 2 + dx, -H, W, H);
    if (hitT < 140) {
      const wh = whiteOf(im);
      if (wh) {
        c.globalAlpha = 0.45 * (1 - hitT / 140);
        c.drawImage(wh, -W / 2 + dx, -H, W, H);
      }
    }
    c.restore();
    // 보스 성: 성문에 걸린 부적 · 결계 (보스를 쓰러뜨릴 때까지)
    if (sim.boss && !sim.boss.killed && side === (this.mirror ? 0 : 1) && sim.mode === 'solo') {
      const p = 0.75 + 0.25 * Math.sin(now / 200);
      const gx = face * 66;
      const seal = img(artUrl('seal'));
      c.save();
      c.globalAlpha = p;
      if (seal) {
        const sz = 92 + 4 * Math.sin(now / 200);
        c.drawImage(seal, gx - sz / 2, -58 - sz / 2, sz, sz);
      } else {
        c.strokeStyle = '#B8A6FF';
        c.lineWidth = 6;
        c.beginPath();
        c.arc(gx, -58, 40, 0, Math.PI * 2);
        c.stroke();
      }
      c.restore();
    }
    // 연기 (많이 부서졌을 때)
    if (stage >= 2) {
      const top = stage >= 3 ? -90 : -210;
      for (let i = 0; i < 3; i++) {
        const t = (now / 1400 + i / 3) % 1;
        c.globalAlpha = 0.5 * (1 - t);
        c.fillStyle = '#9A8C7E';
        c.beginPath();
        c.arc(-20 + i * 24 + t * 10, top - t * 90, 14 + t * 18, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    c.restore();
    return true;
  }

  /** 성: 그림이 있으면 그림, 없으면 아래 코드 그림 */
  private drawCastle(c: CanvasRenderingContext2D, sim: Sim, side: Side, now: number) {
    const cx = this.castleX(side);
    if (cx < this.camX - 260 || cx > this.camX + this.viewW + 260) return;
    if (this.drawCastleArt(c, sim, side, now)) return;
    const kind = this.sides.castle[side];
    const slot = this.screenSlot(side);
    const ratio = sim.castleMax[side] > 0 ? Math.max(0, sim.castle[side]) / sim.castleMax[side] : 1;
    const stage = ratio <= 0 ? 3 : ratio < 0.34 ? 2 : ratio < 0.67 ? 1 : 0;
    const face = slot === 0 ? 1 : -1; // 성문이 길 쪽
    const hitT = now - this.castleHitAt[slot];
    c.save();
    c.translate(cx, GROUND_Y);
    if (hitT < 160) c.translate((Math.random() - 0.5) * 6, 0);
    c.lineJoin = 'round';
    c.lineWidth = 4;
    c.strokeStyle = INK;
    const yokai = kind === 'yokai';
    const roof = yokai ? YOKAI_ROOF : slot === 0 ? TEAM_A : TEAM_B;
    const stone = yokai ? '#9A8C7E' : '#E2D3B5';
    const stoneDark = yokai ? '#7E7266' : '#C9B48E';
    // 받침 돌
    c.fillStyle = stoneDark;
    c.beginPath();
    c.moveTo(-100, 0);
    c.lineTo(100, 0);
    c.lineTo(88, -46);
    c.lineTo(-88, -46);
    c.closePath();
    c.fill();
    c.stroke();
    // 벽
    const wallTop = stage >= 3 ? -70 : -150;
    c.fillStyle = stone;
    c.beginPath();
    c.rect(-80, wallTop, 160, -wallTop - 46);
    c.fill();
    c.stroke();
    // 벽돌 줄
    c.strokeStyle = 'rgba(42,26,16,0.25)';
    c.lineWidth = 2;
    for (let y = -70; y > wallTop; y -= 26) {
      c.beginPath();
      c.moveTo(-78, y);
      c.lineTo(78, y);
      c.stroke();
    }
    c.strokeStyle = INK;
    c.lineWidth = 4;
    // 성가퀴
    if (stage < 3) {
      c.fillStyle = stone;
      for (let i = -3; i <= 3; i++) {
        if (stage === 2 && (i === -1 || i === 2)) continue;
        c.beginPath();
        c.rect(i * 22 - 8, wallTop - 16, 16, 16);
        c.fill();
        c.stroke();
      }
    }
    // 성문 (길 쪽)
    const gx = face * 22;
    c.fillStyle = INK;
    c.beginPath();
    c.moveTo(gx - 26, -46);
    c.lineTo(gx - 26, -92);
    c.quadraticCurveTo(gx, -120, gx + 26, -92);
    c.lineTo(gx + 26, -46);
    c.closePath();
    c.fill();
    // 보스 성: 성문 봉인
    if (sim.boss && !sim.boss.killed && side === (this.mirror ? 0 : 1) && sim.mode === 'solo') {
      const p = 0.6 + 0.4 * Math.sin(now / 200);
      c.save();
      c.globalAlpha = p;
      c.strokeStyle = '#B8A6FF';
      c.lineWidth = 6;
      c.beginPath();
      c.arc(gx, -80, 44, 0, Math.PI * 2);
      c.stroke();
      c.font = '34px Jua, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#FFF8E8';
      c.fillText('封', gx, -78);
      c.restore();
    }
    // 망루 + 지붕
    if (stage < 3) {
      const towerTop = wallTop - 70;
      c.fillStyle = stone;
      c.beginPath();
      c.rect(-face * 30 - 34, towerTop, 68, wallTop - towerTop);
      c.fill();
      c.stroke();
      c.fillStyle = INK;
      c.fillRect(-face * 30 - 10, towerTop + 18, 20, 24);
      // 지붕 (처마가 휘어 오른 기와)
      const rx = -face * 30;
      const ry = towerTop;
      c.fillStyle = roof;
      c.beginPath();
      if (stage === 2) {
        // 부서진 지붕: 반쪽
        c.moveTo(rx - 56, ry + 4);
        c.quadraticCurveTo(rx - 30, ry - 6, rx - 4, ry - 40);
        c.lineTo(rx + 10, ry - 22);
        c.lineTo(rx + 4, ry + 4);
      } else {
        c.moveTo(rx - 62, ry - 2);
        c.quadraticCurveTo(rx - 34, ry - 8, rx - 18, ry - 46);
        c.lineTo(rx + 18, ry - 46);
        c.quadraticCurveTo(rx + 34, ry - 8, rx + 62, ry - 2);
        c.lineTo(rx + 50, ry + 6);
        c.lineTo(rx - 50, ry + 6);
      }
      c.closePath();
      c.fill();
      c.stroke();
      if (yokai) {
        // 요괴 성: 뿔 두 개 + 노란 눈
        c.fillStyle = '#E86A5A';
        for (const s of [-1, 1]) {
          c.beginPath();
          c.moveTo(rx + s * 14, ry - 44);
          c.lineTo(rx + s * 26, ry - 70);
          c.lineTo(rx + s * 4, ry - 46);
          c.closePath();
          c.fill();
          c.stroke();
        }
        c.fillStyle = '#FFD34D';
        c.fillRect(rx - 12, ry + 22, 8, 8);
        c.fillRect(rx + 4, ry + 22, 8, 8);
      } else if (stage === 0) {
        // 깃발
        c.beginPath();
        c.moveTo(rx, ry - 46);
        c.lineTo(rx, ry - 96);
        c.stroke();
        c.fillStyle = roof;
        const wave = Math.sin(now / 240) * 5;
        c.beginPath();
        c.moveTo(rx, ry - 96);
        c.quadraticCurveTo(rx + face * 22, ry - 92 + wave, rx + face * 40, ry - 86);
        c.lineTo(rx, ry - 72);
        c.closePath();
        c.fill();
        c.stroke();
      }
    }
    // 금 · 연기
    if (stage >= 1) {
      c.strokeStyle = INK;
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(-50, wallTop + 10);
      c.lineTo(-38, wallTop + 34);
      c.lineTo(-52, wallTop + 56);
      c.moveTo(40, wallTop + 20);
      c.lineTo(30, wallTop + 42);
      c.stroke();
    }
    if (stage >= 2) {
      for (let i = 0; i < 3; i++) {
        const t = ((now / 1400 + i / 3) % 1);
        c.globalAlpha = 0.5 * (1 - t);
        c.fillStyle = '#9A8C7E';
        c.beginPath();
        c.arc(-20 + i * 24 + t * 10, wallTop - 20 - t * 90, 14 + t * 18, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    if (hitT < 140) {
      // 맞음 번쩍: 받침 · 벽 · 성가퀴 · 망루 · 지붕 모양 안만 (하늘까지 하얗게 칠하지 않게)
      // 모든 조각을 같은 방향(화면에서 시계 방향)으로 그려 겹친 곳이 구멍 나지 않게 (nonzero)
      c.save();
      c.beginPath();
      c.moveTo(-100, 0);
      c.lineTo(-88, -46);
      c.lineTo(88, -46);
      c.lineTo(100, 0);
      c.closePath();
      c.rect(-80, wallTop, 160, -wallTop - 46);
      if (stage < 3) {
        for (let i = -3; i <= 3; i++) {
          if (stage === 2 && (i === -1 || i === 2)) continue;
          c.rect(i * 22 - 8, wallTop - 16, 16, 16);
        }
        const towerTop = wallTop - 70;
        const rx = -face * 30;
        c.rect(rx - 34, towerTop, 68, wallTop - towerTop);
        c.moveTo(rx - 62, towerTop - 2);
        c.lineTo(rx - 18, towerTop - 46);
        c.lineTo(rx + 18, towerTop - 46);
        c.lineTo(rx + 62, towerTop - 2);
        c.lineTo(rx + 50, towerTop + 6);
        c.lineTo(rx - 50, towerTop + 6);
        c.closePath();
      }
      c.clip('nonzero');
      c.globalAlpha = 0.45 * (1 - hitT / 140);
      c.fillStyle = '#FFFFFF';
      c.fillRect(-110, wallTop - 140, 220, -wallTop + 150);
      c.restore();
    }
    c.restore();
  }

  // ---------- 유닛 ----------

  private drawUnit(c: CanvasRenderingContext2D, sim: Sim, u: Unit, alpha: number, now: number) {
    const px = this.prevX.get(u.id);
    const xs = (px == null ? u.x : px + (u.x - px) * alpha) / SUB;
    let x = this.vx(xs);
    if (x < this.camX - 160 || x > this.camX + this.viewW + 160) return;
    const dir = this.dirOnScreen(u.side);
    const lane = ((u.id * 7) % 5) * 3 - 6; // 겹치지 않게 살짝 위아래
    let y = (u.air ? AIR_Y + Math.sin(now / 260 + u.id) * 8 : GROUND_Y) + lane;
    const hurtAge = now - (this.hurtAt.get(u.id) ?? -1e9);
    const hurt = hurtAge >= 0 && hurtAge < 140; // 투사체 도착 전(음수)은 아직
    const atkAge = u.atkAt >= 0 ? sim.tick - u.atkAt : 99;
    let a = u.act === 'hidden' || u.hidden ? 0.35 : 1;
    if (u.act === 'leap') {
      // leapT 는 틱마다 1씩 준다 → 지난 틱과 이번 틱 사이를 보간 (x 보간과 같은 alpha)
      const lt = (u.leapT ?? 0) + 1 - alpha;
      const p = Math.min(1, Math.max(0, lt / 12));
      y -= Math.sin(p * Math.PI) * 120;
    }
    // 그림자 (영웅은 편 색 고리를 두른다 — 예전의 발밑 막대 대신, 그림 땅 위에서도 편이 보이게)
    if (!u.air) {
      c.fillStyle = 'rgba(42,26,16,0.22)';
      c.beginPath();
      c.ellipse(x, GROUND_Y + lane + 2, u.isBoss ? 70 : 26, u.isBoss ? 12 : 6, 0, 0, Math.PI * 2);
      c.fill();
      if (!u.isFoe && !u.isBoss) {
        c.strokeStyle = this.screenSlot(u.side) === 0 ? TEAM_A : TEAM_B;
        c.lineWidth = 3;
        c.globalAlpha = 0.9;
        c.beginPath();
        c.ellipse(x, GROUND_Y + lane + 2, 28, 7, 0, 0, Math.PI * 2);
        c.stroke();
        c.globalAlpha = 1;
      }
    }
    let h: number;
    if (u.isFoe || u.isBoss) {
      h = foeH(u);
      const im = img(foeSideUrl(u.type, u.isBoss));
      // 걷기: 그림이 한 장뿐이라 몸짓으로 걷는다 — 발을 디딜 때마다 통 튀고(내려설 때 납작), 좌우로 뒤뚱, 가는 쪽으로 살짝 숙인다.
      // 나는 요괴는 날갯짓하듯 위아래로 늘었다 줄며 기운다. 보스는 무겁게 천천히.
      const walking = u.act === 'walk';
      const ph = now / (u.isBoss ? 230 : 135) + u.id * 1.9;
      const step = Math.abs(Math.sin(ph));
      const bob = walking ? (u.air ? 0 : step * (u.isBoss ? 9 : 7)) : 0;
      let sx = 1;
      let sy = 1;
      let tilt = 0;
      if (walking) {
        if (u.air) {
          sy = 1 + Math.sin(ph * 2) * 0.07;
          sx = 1 - Math.sin(ph * 2) * 0.05;
          tilt = 0.1 + Math.sin(ph) * 0.05;
        } else {
          const land = 1 - step; // 0 = 공중, 1 = 땅에 닿는 순간
          sy = 1 - land * land * 0.1 + step * 0.04;
          sx = 1 + land * land * 0.08 - step * 0.03;
          tilt = 0.05 + Math.sin(ph) * (u.isBoss ? 0.05 : 0.1);
        }
      }
      if (atkAge < 5) {
        sx = 1.14;
        sy = 0.88;
        x += dir * 8;
      }
      if (u.act === 'stun') sy *= 0.94;
      // 그림 아래 빈칸만큼 내려서 발이 그림자에 닿게
      const drop = im ? bottomPad(im) * h : 0;
      c.save();
      c.globalAlpha = a;
      c.translate(x, y - bob + drop);
      // 요괴 · 보스 그림은 오른쪽을 본다 → 왼쪽으로 가면(dir < 0) 뒤집어 늘 가는 쪽을 보게
      c.scale(sx * (dir < 0 ? -1 : 1), sy);
      if (tilt) c.rotate(tilt);
      if (im) {
        c.drawImage(im, -h / 2, -h, h, h);
        // 맞음: 그림 모양 그대로 흰 실루엣을 반투명으로 덧그린다
        const wh = hurt ? whiteOf(im) : null;
        if (wh) {
          c.globalAlpha = a * 0.5;
          c.drawImage(wh, -h / 2, -h, h, h);
        }
      } else {
        c.fillStyle = u.isBoss ? '#B8A6FF' : '#9A8C7E';
        c.strokeStyle = INK;
        c.lineWidth = 4;
        c.beginPath();
        c.ellipse(0, -h / 2, h * 0.38, h / 2, 0, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillStyle = '#FFD34D';
        c.fillRect(-h * 0.16, -h * 0.62, h * 0.08, h * 0.1);
        c.fillRect(h * 0.08, -h * 0.62, h * 0.08, h * 0.1);
        if (hurt) {
          c.globalAlpha = a * 0.5;
          c.fillStyle = '#FFFFFF';
          c.beginPath();
          c.ellipse(0, -h / 2, h * 0.38, h / 2, 0, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();
    } else {
      h = HERO_H[u.type] ?? 90;
      let frame: number = FRAME.idle;
      if (u.act === 'stun' || hurt) frame = FRAME.hurt;
      else if (u.act === 'leap') frame = FRAME.jumpUp;
      else if (atkAge < 6) frame = FRAME.attack;
      else if (u.act === 'walk') frame = FRAME.run1 + (Math.floor(now / 110 + u.id) % 4);
      if (u.air && frame !== FRAME.attack && frame !== FRAME.hurt) frame = FRAME.run1 + (Math.floor(now / 90 + u.id) % 4);
      drawHero(c, heroArt(u.type), x + (atkAge < 4 ? dir * 6 : 0), y, h, frame, dir, { alpha: a });
    }
    // 상태: 기절 별 · 독 · 느림
    if (u.act === 'stun' || u.stun > 0) {
      c.fillStyle = '#FFD34D';
      c.font = '20px Jua, sans-serif';
      c.textAlign = 'center';
      c.fillText('✦', x + Math.sin(now / 120) * 12, y - h - 10);
    }
    if (u.poisonT > 0) {
      c.fillStyle = '#7BD88F';
      c.beginPath();
      c.arc(x - 16, y - h + 10 + ((now / 30) % 10), 5, 0, Math.PI * 2);
      c.fill();
    }
    // 체력 막대 (다쳤을 때만)
    if (u.hp < u.maxHp && !u.isBoss) {
      const bw = u.isFoe ? 44 : Math.max(36, h * 0.5);
      const bx = x - bw / 2;
      const by = y - h - 12;
      c.fillStyle = INK;
      c.fillRect(bx - 2, by - 2, bw + 4, 9);
      c.fillStyle = '#EEE2C8';
      c.fillRect(bx, by, bw, 5);
      c.fillStyle = this.screenSlot(u.side) === 0 ? TEAM_A : TEAM_B;
      c.fillRect(bx, by, (bw * Math.max(0, u.hp)) / u.maxHp, 5);
    }
  }

  private drawDeaths(c: CanvasRenderingContext2D, now: number) {
    this.deaths = this.deaths.filter((d) => now - d.born < 450);
    for (const d of this.deaths) {
      const t = (now - d.born) / 450;
      const y = (d.u.air ? AIR_Y : GROUND_Y) + t * (d.u.air ? 140 : 0);
      c.save();
      c.globalAlpha = 1 - t;
      if (d.u.isFoe || d.u.isBoss) {
        const h = foeH(d.u);
        const im = img(foeSideUrl(d.u.type, d.u.isBoss));
        c.translate(d.x, y + (im ? bottomPad(im) * h : 0));
        c.scale((1 + t * 0.3) * (this.dirOnScreen(d.u.side) < 0 ? -1 : 1), 1 - t * 0.6);
        if (im) c.drawImage(im, -h / 2, -h, h, h);
      } else if (HERO[d.u.type]) {
        drawHero(c, heroArt(d.u.type), d.x, y, HERO_H[d.u.type] ?? 90, FRAME.hurt, this.dirOnScreen(d.u.side), { rot: -this.dirOnScreen(d.u.side) * t * 1.2, pivot: 0.3 });
      }
      c.restore();
    }
  }

  private drawShots(c: CanvasRenderingContext2D, now: number) {
    this.shots = this.shots.filter((s) => now - s.born < s.dur + SPARK_MS);
    const spark = img(artUrl('p-spark'));
    for (const s of this.shots) {
      const t = Math.max(0, (now - s.born) / s.dur);
      const art = SHOT_ART[s.kind];
      const im = art ? img(artUrl(art.art)) : null;
      const right = s.x1 >= s.x0;
      if (t >= 1) {
        // 닿은 자리의 불꽃 (그림이 있을 때만 — 코드 그림 때는 예전처럼 바로 사라진다)
        if (!im || !spark) continue;
        const q = Math.min(1, (now - s.born - s.dur) / SPARK_MS);
        const w = (s.kind === 'dragon' ? 72 : 50) * (0.6 + 0.5 * q);
        c.save();
        c.globalAlpha = 1 - q;
        c.translate(s.x1, s.kind === 'dragon' ? s.y0 - 10 : s.y1);
        if (!right) c.scale(-1, 1);
        c.drawImage(spark, -w * 0.62, -(w * spark.naturalHeight) / spark.naturalWidth / 2, w, (w * spark.naturalHeight) / spark.naturalWidth);
        c.restore();
        continue;
      }
      c.save();
      c.lineCap = 'round';
      if (s.kind === 'dragon') {
        const by = s.y0 - 10;
        if (im) {
          // 용 빛줄기: 머리(빛 구슬)가 끝까지 달려가고 뒤로 빛줄기가 남는다
          const hx = s.x0 + (s.x1 - s.x0) * Math.min(1, t * 1.6);
          const fade = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
          c.globalAlpha = fade;
          c.strokeStyle = INK;
          c.lineWidth = 18;
          c.beginPath();
          c.moveTo(s.x0, by);
          c.lineTo(hx, by);
          c.stroke();
          c.strokeStyle = '#FFB52E';
          c.lineWidth = 13;
          c.stroke();
          c.strokeStyle = '#FFE066';
          c.lineWidth = 8;
          c.stroke();
          c.strokeStyle = '#FFFFFF';
          c.lineWidth = 3;
          c.stroke();
          const w = art.w * (1 + 0.15 * Math.sin(t * Math.PI));
          const h = (w * im.naturalHeight) / im.naturalWidth;
          c.translate(hx, by);
          if (!right) c.scale(-1, 1);
          c.drawImage(im, -w * 0.68, -h / 2, w, h);
        } else {
          c.globalAlpha = 1 - t;
          c.strokeStyle = '#FFD34D';
          c.lineWidth = 16;
          c.beginPath();
          c.moveTo(s.x0, by);
          c.lineTo(s.x1, by);
          c.stroke();
          c.strokeStyle = '#FFFFFF';
          c.lineWidth = 6;
          c.stroke();
        }
      } else {
        const x = s.x0 + (s.x1 - s.x0) * t;
        const lob = s.kind === 'rabbit' ? 120 : 0;
        const y = s.y0 + (s.y1 - s.y0) * t - Math.sin(t * Math.PI) * lob;
        if (im) {
          // 그림은 오른쪽으로 날아간다 → 왼쪽으로 쏘면 뒤집고, 날아가는 기울기만큼 돌린다
          const w = art.w;
          const h = (w * im.naturalHeight) / im.naturalWidth;
          const slope = (s.y1 - s.y0 - Math.cos(t * Math.PI) * Math.PI * lob) / Math.max(1, Math.abs(s.x1 - s.x0));
          c.translate(x, y);
          if (!right) c.scale(-1, 1);
          if (art.spin) c.rotate(t * art.spin * Math.PI * 2);
          else if (art.nose) c.rotate(Math.atan(slope));
          c.drawImage(im, -w / 2, -h / 2, w, h);
        } else if (s.kind === 'arrow' || s.kind === 'arrow-y') {
          const ang = Math.atan2(s.y1 - s.y0, s.x1 - s.x0);
          c.translate(x, y);
          c.rotate(ang);
          c.strokeStyle = '#8A6A4A';
          c.lineWidth = 4;
          c.beginPath();
          c.moveTo(-18, 0);
          c.lineTo(12, 0);
          c.stroke();
          c.fillStyle = INK;
          c.beginPath();
          c.moveTo(16, 0);
          c.lineTo(8, -5);
          c.lineTo(8, 5);
          c.fill();
        } else {
          c.strokeStyle = INK;
          c.lineWidth = 3;
          const col: Record<string, string> = { rabbit: '#FFF8E8', snake: '#7BD88F', sheep: '#FFFFFF', water: '#8FD3F5', fox: '#FF9A2E', spirit: '#B8A6FF' };
          c.fillStyle = col[s.kind] ?? '#FFD34D';
          c.beginPath();
          c.arc(x, y, s.kind === 'rabbit' ? 11 : 8, 0, Math.PI * 2);
          c.fill();
          c.stroke();
        }
      }
      c.restore();
    }
    // 번개
    this.bolts = this.bolts.filter((b) => now - b.born < 320);
    for (const b of this.bolts) {
      const t = (now - b.born) / 320;
      if (t < 0) continue;
      const bim = img(artUrl(`bolt-${b.art}`));
      if (bim) {
        // 그림 번개: 하늘에서 땅까지 (그림 160×400), 처음에 살짝 크게
        const bh = GROUND_Y + 10;
        const bw = bh * 0.4 * (1 + 0.15 * (1 - t));
        c.save();
        c.globalAlpha = t < 0.5 ? 1 : 2 * (1 - t);
        c.drawImage(bim, b.x - bw / 2, 0, bw, bh);
        c.restore();
        continue;
      }
      c.save();
      c.globalAlpha = 1 - t;
      c.strokeStyle = '#FFE066';
      c.lineWidth = 10;
      c.lineJoin = 'round';
      c.beginPath();
      let x = b.x;
      c.moveTo(x, 0);
      for (let y = 80; y <= GROUND_Y; y += 80) {
        x += (y / 80) % 2 ? 22 : -22;
        c.lineTo(x, y);
      }
      c.stroke();
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = 4;
      c.stroke();
      c.restore();
    }
  }

  private drawPuffs(c: CanvasRenderingContext2D, now: number) {
    this.puffs = this.puffs.filter((p) => now - p.born < 360);
    for (const p of this.puffs) {
      // born 은 사건을 받은 때(performance.now)라 늦은 프레임에서는 그리기 시각보다 조금 앞설 수 있다 → 0 아래로 내려가지 않게
      const t = Math.max(0, (now - p.born) / 360);
      c.globalAlpha = 0.8 * (1 - t);
      c.fillStyle = p.color;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        c.beginPath();
        c.arc(p.x + Math.cos(a) * p.r * t, p.y + Math.sin(a) * p.r * 0.5 * t, p.r * 0.35 * (1 - t * 0.5), 0, Math.PI * 2);
        c.fill();
      }
    }
    this.rings = this.rings.filter((r) => now - r.born < 420);
    for (const r of this.rings) {
      const t = Math.max(0, (now - r.born) / 420); // 음수면 ellipse 반지름이 음수가 되어 예외 → 판이 멈췄다
      c.globalAlpha = 1 - t;
      c.strokeStyle = r.color;
      c.lineWidth = 6;
      c.beginPath();
      c.ellipse(r.x, r.y, r.r * (0.3 + t), r.r * 0.3 * (0.3 + t), 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  private drawFloaters(c: CanvasRenderingContext2D, now: number) {
    this.floaters = this.floaters.filter((f) => now - f.born < 700);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    for (const f of this.floaters) {
      const t = (now - f.born) / 700;
      if (t < 0) continue; // 투사체가 아직 날아가는 중
      c.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      // 처음에 크게 튀었다가 제 크기로 (큰 피해일수록 크게)
      const n = Number(f.text);
      const base = n >= 150 ? 40 : f.big ? 32 : 22;
      const pop = CALM || t > 0.2 ? 1 : 1 + (1 - t / 0.2) * (f.big ? 0.9 : 0.5);
      c.font = `${Math.round(base * pop)}px Jua, sans-serif`;
      c.strokeStyle = INK;
      c.lineWidth = 5;
      const y = f.y - t * 40;
      c.strokeText(f.text, f.x, y);
      c.fillStyle = f.color;
      c.fillText(f.text, f.x, y);
    }
    c.globalAlpha = 1;
  }
}

// ---------- 미니맵 (위 띠) ----------

export function drawMinimap(cv: HTMLCanvasElement, sim: Sim, view: FieldView, mySide: Side) {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * dpr));
  const h = Math.max(1, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  const c = cv.getContext('2d')!;
  c.clearRect(0, 0, w, h);
  const sx = w / LANE_PX;
  c.fillStyle = 'rgba(255,248,232,0.85)';
  c.fillRect(0, 0, w, h);
  // 성
  c.fillStyle = TEAM_A;
  c.fillRect(0, 0, 200 * sx, h);
  c.fillStyle = sim.mode === 'solo' ? YOKAI_ROOF : TEAM_B;
  c.fillRect(2200 * sx, 0, 200 * sx, h);
  for (const u of sim.units) {
    const x = view.vx(u.x / SUB) * sx;
    const mine = u.side === mySide;
    c.fillStyle = mine ? TEAM_A : u.isBoss ? '#B8A6FF' : TEAM_B;
    const s = (u.isBoss ? 5 : 3) * dpr;
    c.fillRect(x - s / 2, u.air ? h * 0.18 : h * 0.55, s, s);
  }
  // 보이는 곳
  c.strokeStyle = INK;
  c.lineWidth = 2 * dpr;
  c.strokeRect(Math.max(1, view.camX * sx), 1, Math.min(w - 2, view.viewW * sx), h - 2);
}
