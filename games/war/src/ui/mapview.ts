/**
 * 지도 그리기 · 누르기: 17지역(가까운 지역으로 나눈 땅, 진영 색), 길 · 철도, 수도 👑 · 요새 🏰 · 철도역 🚉 · 광산 ⛏️, 부대 말(장군 얼굴 + 진영 색 + 병력 수).
 * 내 부대를 누르면 고르고, 갈 수 있는 곳이 빛난다 → 그곳을 누르면 hooks.move (바닷가 부대는 다른 바닷가가 파랗게 → hooks.ship). 부대 말은 자리를 옮길 때 미끄러지듯 움직인다.
 * 그 밖에: 다음 적 열차 길(적 색 띠 + 🚂), 바다 위 배(⛵ + 병력, 떠난 곳에서 점선), 보급이 끊긴 부대(흐리게 + ⚠️), 겨울 산(❄️).
 */
import {
  ADJ, REGIONS, RAIL_LINE, SIDE_ZODIAC, linked, nextTrain, reachable, seasonOf, shipTargets, total, type Army, type MapState, type Side,
} from '../rules.ts';
import { FONT, H, INK, TEAM, TEAM_DARK, Ticker, W, beginFrame, drawHero, fitCanvas, outlineText, roundRect, toWorld, type View } from './draw.ts';
import { ART, MAP_ART, faceUrl, img, propUrl, tinted, type PropArt } from '../assets.ts';

export interface MapHooks {
  /** 고른 부대가 바뀜 (null = 없음) */
  onSelect(army: Army | null): void;
  move(army: number, to: number): void;
  /** 배 타기 (바닷가 → 다른 바닷가) */
  ship(army: number, to: number): void;
  /** 고르지 못하는 것을 누름 (안내) */
  hint(msg: string): void;
  sfx(name: string): void;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const R = 36;
const TOKEN = 28;
const LAND_R = 125;
const SOFT: Record<number, [number, number, number]> = { 0: [169, 204, 255], 1: [255, 184, 198], [-1]: [243, 230, 196] };
/** 지도 그림 위에 얹는 진영 색 (r, g, b) · 가장 진한 불투명도 (0~255) */
const TINT: Record<number, [number, number, number]> = { 0: [40, 110, 255], 1: [255, 50, 90] };
const TINT_A = 96;

export class MapView {
  /** 지역 r 에 있는 부대 말 자리 (테스트용) */
  tokenAt(id: number): { x: number; y: number; sx: number; sy: number } | null {
    const a = this.s.armies.find(x => x.id === id);
    if (!a) return null;
    const q = this.slot(a);
    const v = this.view;
    return { x: q.x, y: q.y, sx: v.ox + q.x * v.s, sy: v.oy + q.y * v.s };
  }
  regionAt(r: number): { sx: number; sy: number } {
    const v = this.view;
    return { sx: v.ox + REGIONS[r].cx * v.s, sy: v.oy + REGIONS[r].cy * v.s };
  }
  private cv = $<HTMLCanvasElement>('mapCv');
  private ctx = this.cv.getContext('2d')!;
  private view: View = { s: 1, ox: 0, oy: 0, dpr: 1, cw: W, ch: H };
  private ticker: Ticker;
  private land: HTMLCanvasElement | null = null;
  private landKey = '';
  private pos = new Map<number, { x: number; y: number }>();
  private time = 0;
  /** 방금 차지한 지역의 번쩍 고리 (그리기만) */
  private caps: { r: number; side: number; t: number }[] = [];
  /** 지역을 차지한 순간: 그 자리에 진영 색 고리가 퍼지고 번쩍인다 */
  flashRegion(r: number, side: number): void {
    if (!REGIONS[r] || this.caps.length > 8) return;
    this.caps.push({ r, side, t: 0 });
  }
  sel: number | null = null;
  /** 입력 막기 (AI 차례 연출 · 팝업) */
  locked = false;
  private s: MapState;
  private off: (() => void)[] = [];

  constructor(s: MapState, private human: Side, private general: string, private hooks: MapHooks) {
    this.s = s;
    this.ticker = new Ticker(() => {}, dt => this.frame(dt));
    this.resize();
    const tap = (e: PointerEvent) => this.tap(e);
    this.cv.addEventListener('pointerdown', tap);
    window.addEventListener('resize', this.resize);
    this.off.push(() => this.cv.removeEventListener('pointerdown', tap), () => window.removeEventListener('resize', this.resize));
    this.ticker.start();
  }

  resize = (): void => {
    // 낮은 가로 화면(667×375 등)에서는 아래를 비워 왼쪽 아래 모병 버튼(#mBuy)이 서남 들 부대를 덮지 않게
    this.view = fitCanvas(this.cv, 34, window.innerHeight < 400 ? 40 : 0);
  };

  setState(s: MapState): void {
    this.s = s;
    const a = this.sel == null ? null : s.armies.find(x => x.id === this.sel);
    if (!a || a.side !== this.human) this.select(null);
    else this.hooks.onSelect(a);
  }

  private gone = false;
  dispose(): void {
    this.gone = true;
    this.ticker.stop();
    this.off.forEach(f => f());
    this.off = [];
  }

  /**
   * 지도 화면이 가려진 동안(전투 · 액션 화면)은 그리지 않는다 — 안 그러면 전투 내내 보이지 않는 지도 전체를 매 프레임 그린다.
   * 다시 켜면 크기를 다시 맞추고 다음 프레임에 지금 상태로 새로 그린다
   */
  setActive(on: boolean): void {
    if (this.gone) return;
    if (!on) return this.ticker.stop();
    this.resize();
    this.ticker.start();
  }

  select(id: number | null): void {
    this.sel = id;
    this.hooks.onSelect(id == null ? null : this.s.armies.find(a => a.id === id) ?? null);
  }

  /** 부대 말이 놓일 자리 (같은 지역에 여럿이면 둘레에) */
  private slot(a: Army): { x: number; y: number } {
    const r = REGIONS[a.region];
    const here = this.s.armies.filter(x => x.region === a.region);
    const i = here.indexOf(a);
    if (here.length === 1) return { x: r.cx, y: r.cy - 6 };
    // 여럿이면 옆으로 나란히 (이름표를 가리지 않게), 넷부터는 두 줄
    const cols = Math.min(3, here.length);
    const row = Math.floor(i / 3);
    const col = i % 3;
    const inRow = row < Math.floor(here.length / 3) ? 3 : here.length - row * 3 || cols;
    // 맨 위 줄(규칙 6)은 위로 올리지 않는다 (안내 줄 #mInfo 에 가리지 않게)
    return { x: r.cx + (col - (inRow - 1) / 2) * 46, y: r.cy - 10 + row * 26 - (here.length > 3 && r.cy > 100 ? 12 : 0) };
  }

  /** 1:1 대전: 상대 장군 (있으면 상대 부대 말도 그 얼굴) */
  foeGeneral: string | null = null;
  armyZodiac(a: Army): string {
    return a.side === this.human ? this.general : this.foeGeneral ?? SIDE_ZODIAC[a.side][a.id % 6];
  }

  private targets(): Map<number, 'move' | 'fight' | 'fort' | 'ship'> {
    const out = new Map<number, 'move' | 'fight' | 'fort' | 'ship'>();
    if (this.sel == null || this.s.pending.k !== 'orders' || this.s.pending.side !== this.human) return out;
    const a = this.s.armies.find(x => x.id === this.sel);
    if (!a || a.moved) return out;
    const enemy = 1 - a.side;
    for (const [to] of reachable(this.s, a)) {
      const fight = this.s.armies.some(x => x.region === to && x.side === enemy);
      out.set(to, fight ? 'fight' : this.s.owner[to] === enemy && REGIONS[to].fort ? 'fort' : 'move');
    }
    for (const to of shipTargets(this.s, a)) if (!out.has(to)) out.set(to, 'ship');
    return out;
  }

  private tap(e: PointerEvent): void {
    e.preventDefault();
    if (this.locked) return;
    const r = this.cv.getBoundingClientRect();
    const p = toWorld(this.view, e.clientX - r.left, e.clientY - r.top);
    const s = this.s;
    const myTurn = s.pending.k === 'orders' && s.pending.side === this.human;
    // 1) 갈 수 있는 지역 (고른 부대가 있을 때 먼저)
    const tg = this.targets();
    const regionAt = REGIONS.find(rg => Math.hypot(rg.cx - p.x, rg.cy - p.y) < R + 22);
    // 2) 부대 말
    let best: Army | null = null;
    let bd = TOKEN + 8;
    for (const a of s.armies) {
      const q = this.pos.get(a.id) ?? this.slot(a);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bd) { bd = d; best = a; }
    }
    if (regionAt && tg.has(regionAt.id) && this.sel != null) {
      if (tg.get(regionAt.id) === 'ship') this.hooks.ship(this.sel, regionAt.id);
      else this.hooks.move(this.sel, regionAt.id);
      return;
    }
    if (best && best.side === this.human) {
      if (!myTurn) return this.hooks.hint('지금은 상대 차례예요');
      this.hooks.sfx('click');
      this.select(best.id === this.sel ? null : best.id);
      return;
    }
    if (best && best.side !== this.human) {
      this.hooks.hint(`적 부대 — 보병 ${best.inf} · 기병 ${best.cav} · 포병 ${best.art}${linked(s, best.side)[best.region] ? '' : ' · 보급 끊김'}`);
      return;
    }
    if (regionAt) {
      const mine = s.armies.filter(a => a.region === regionAt.id && a.side === this.human);
      if (mine.length && myTurn) {
        const i = mine.findIndex(a => a.id === this.sel);
        this.hooks.sfx('click');
        this.select(mine[(i + 1) % mine.length].id);
        return;
      }
      if (this.sel != null) {
        const a = s.armies.find(x => x.id === this.sel);
        this.hooks.hint(a?.moved ? '이 부대는 이번 턴에 이미 움직였어요'
          : seasonOf(s.turn) === 3 ? '겨울에는 이웃한 지역으로 한 칸만 (산 지역은 못 가요)' : '이웃한 지역(철도는 두 칸)으로만 갈 수 있어요');
      }
      return;
    }
    this.select(null);
  }

  // ---------------------------------------------------------------- 땅 (지역 나누기)

  /** 지도 바탕 그림 (assets.ts MAP_ART, 코드 지도와 같은 땅 모양으로 그린 것). 없거나 꺼져 있으면 null → 코드 땅 */
  private pic: HTMLImageElement | null = null;
  /** 그림의 바다 색 (960 밖 양옆을 채운다) */
  private sea = '#4FAEFF';

  /**
   * 그림 위에 얹는 진영 색 막: 가까운 지역의 주인 색을 반투명으로 (바다 · 강처럼 파란 곳은 비움).
   * 그림의 지역 경계와 계산한 경계가 몇 px 다를 수 있어, 경계 쪽으로 갈수록 옅어지게 해서 어긋남이 안 보이게 한다. 중립은 그림 그대로.
   */
  private buildTint(pic: HTMLImageElement): void {
    const sw = 480;
    const sh = 270;
    const c = this.land ?? document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(pic, 0, 0, sw, sh);
    let src: ImageData;
    try {
      src = x.getImageData(0, 0, sw, sh);
    } catch {
      // 그림 픽셀을 못 읽으면 (다른 출처) 색 막 없이 그림만
      x.clearRect(0, 0, sw, sh);
      this.land = c;
      return;
    }
    const e = src.data;
    this.sea = `rgb(${e[(135 * sw + 2) * 4]},${e[(135 * sw + 2) * 4 + 1]},${e[(135 * sw + 2) * 4 + 2]})`;
    const im = x.createImageData(sw, sh);
    for (let py = 0; py < sh; py++) {
      for (let px = 0; px < sw; px++) {
        const o = (py * sw + px) * 4;
        // 바다 · 강 (파랑이 뚜렷한 곳)은 물들이지 않는다
        if (e[o + 2] > e[o] + 50 && e[o + 2] > 150) continue;
        const wx = px * 2 + 1;
        const wy = py * 2 + 1;
        let bi = -1;
        let b1 = 1e9;
        let b2 = 1e9;
        for (const r of REGIONS) {
          const d = (r.cx - wx) ** 2 + (r.cy - wy) ** 2;
          if (d < b1) { b2 = b1; b1 = d; bi = r.id; } else if (d < b2) b2 = d;
        }
        const own = this.s.owner[bi];
        if (own < 0) continue;
        // 경계에서 0, 안쪽 26px 부터 다 진하게
        const edge = Math.min(1, (Math.sqrt(b2) - Math.sqrt(b1)) / 26);
        const t = TINT[own];
        im.data[o] = t[0];
        im.data[o + 1] = t[1];
        im.data[o + 2] = t[2];
        im.data[o + 3] = Math.round(TINT_A * (0.35 + 0.65 * edge));
      }
    }
    x.putImageData(im, 0, 0);
    this.land = c;
  }

  private buildLand(): void {
    const pic = MAP_ART ? img(propUrl(MAP_ART)) : null;
    const key = (pic ? 'p' : 'c') + this.s.owner.join(',');
    if (key === this.landKey && this.land) return;
    this.landKey = key;
    this.pic = pic;
    if (pic) return this.buildTint(pic);
    const sw = 480;
    const sh = 270;
    const c = this.land ?? document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const x = c.getContext('2d')!;
    const im = x.createImageData(sw, sh);
    const near = new Int8Array(sw * sh).fill(-1);
    for (let py = 0; py < sh; py++) {
      for (let px = 0; px < sw; px++) {
        const wx = px * 2 + 1;
        const wy = py * 2 + 1;
        let bi = -1;
        let bd = 1e9;
        for (const r of REGIONS) {
          const d = (r.cx - wx) ** 2 + (r.cy - wy) ** 2;
          if (d < bd) { bd = d; bi = r.id; }
        }
        // 바다: 가장 가까운 지역에서 멀거나 가장자리 (물결 모양 해안)
        const wob = Math.sin(wx / 37) * 9 + Math.cos(wy / 29) * 9;
        if (Math.sqrt(bd) > LAND_R + wob || wx < 14 + wob / 2 || wx > W - 14 - wob / 2 || wy < 14 || wy > H - 10) continue;
        near[py * sw + px] = bi;
      }
    }
    for (let py = 0; py < sh; py++) {
      for (let px = 0; px < sw; px++) {
        const i = py * sw + px;
        const r = near[i];
        const o = i * 4;
        if (r < 0) {
          // 바다
          im.data[o] = 79;
          im.data[o + 1] = 174;
          im.data[o + 2] = 255;
          im.data[o + 3] = 255;
          continue;
        }
        let edge = false;
        let coast = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= sw || ny >= sh) continue;
          const n = near[ny * sw + nx];
          if (n < 0) coast = true;
          else if (n !== r) edge = true;
        }
        const col = coast ? [42, 26, 16] : edge ? [120, 96, 70] : SOFT[this.s.owner[r]];
        im.data[o] = col[0];
        im.data[o + 1] = col[1];
        im.data[o + 2] = col[2];
        im.data[o + 3] = 255;
      }
    }
    x.putImageData(im, 0, 0);
    this.land = c;
  }

  // ---------------------------------------------------------------- 그리기

  private frame(dt: number): void {
    this.time += dt;
    const ctx = this.ctx;
    const s = this.s;
    this.buildLand();
    beginFrame(ctx, this.view, this.pic ? this.sea : '#4FAEFF');
    ctx.imageSmoothingEnabled = true;
    if (this.pic) {
      // 그림 지도 (숲 · 산 · 강 · 들이 그려져 있다) + 진영 색 막
      ctx.drawImage(this.pic, 0, 0, W, H);
      // 색 막은 'color' 로 섞는다: 그림의 밝기(나무 · 산 무늬)는 그대로, 색만 진영 색 쪽으로
      ctx.globalCompositeOperation = 'color';
      ctx.drawImage(this.land!, 0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      // 그 위에 옅은 색 한 겹 (붉은 쪽 숲이 갈색으로 죽지 않게)
      ctx.globalAlpha = 0.5;
      ctx.drawImage(this.land!, 0, 0, W, H);
      ctx.globalAlpha = 1;
    } else {
      ctx.drawImage(this.land!, 0, 0, W, H);
      // 지형 무늬
      for (const r of REGIONS) this.terrain(r.terrain, r.cx, r.cy);
    }
    // 길 · 철도 · 지역 표시: SpriteCook 3차 그림 (돌길 조각 · 선로 조각 · 받침 · 왕관 / 성 / 역), 하나라도 아직이면 예전 코드 그림.
    // 땅 모양과 상관없는 조각이라 바탕 그림이 꺼진 코드 지도(규칙 6)에서도 쓴다
    const road = img(propUrl('road'));
    const rail = img(propUrl('rail'));
    const plate = img(propUrl('plate'));
    const badge = (k: PropArt) => img(propUrl(k));
    const marks = { crown: badge('icon-crown'), fort: badge('icon-fort'), station: badge('icon-station'), battle: badge('icon-battle'), train: badge('icon-train') };
    /** 조각 그림을 a → b 줄을 따라 step 마다 놓는다 (조각 폭 w, 양 끝 pad 는 비움) */
    const along = (im: HTMLImageElement, ax: number, ay: number, bx: number, by: number, w: number, step: number, pad: number) => {
      const len = Math.hypot(bx - ax, by - ay);
      const hh = (w * im.naturalHeight) / im.naturalWidth;
      const n = Math.max(1, Math.floor((len - pad * 2) / step));
      const off = (len - n * step) / 2 + step / 2;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(Math.atan2(by - ay, bx - ax));
      for (let i = 0; i < n; i++) ctx.drawImage(im, off + i * step - w / 2, -hh / 2, w, hh);
      ctx.restore();
    };
    if (road) {
      for (const r of REGIONS) {
        for (const n of ADJ[r.id]) {
          if (n < r.id) continue;
          along(road, r.cx, r.cy, REGIONS[n].cx, REGIONS[n].cy, 19, 23, R - 4);
        }
      }
    }
    if (rail) {
      for (let i = 0; i < RAIL_LINE.length - 1; i++) {
        const a = REGIONS[RAIL_LINE[i]];
        const b = REGIONS[RAIL_LINE[i + 1]];
        along(rail, a.cx, a.cy + 18, b.cx, b.cy + 18, 30, 27, 0);
      }
    }
    if (!road) this.codeRoads();
    if (!rail) this.codeRail();
    const pulse = 0.5 + Math.sin(this.time * 5) * 0.5;
    this.enemyTrain(pulse);
    // 갈 수 있는 곳 (노랑 = 이동, 빨강 = 전투 · 요새, 파랑 = 배)
    const tg = this.targets();
    for (const [id, k] of tg) {
      const r = REGIONS[id];
      const al = 0.6 + pulse * 0.4;
      if (k === 'ship') {
        // 배: 흰 테 위에 진한 파랑 점선 (파란 청군 땅에서도 보이게)
        ctx.strokeStyle = `rgba(255,255,255,${al})`;
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.arc(r.cx, r.cy, R + 12 + pulse * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = k === 'move' ? `rgba(255,211,77,${al})` : k === 'ship' ? `rgba(20,110,230,${al})` : `rgba(255,77,109,${al})`;
      ctx.lineWidth = 5;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(r.cx, r.cy, R + 12 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (k === 'ship') {
        ctx.font = '24px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⛵', r.cx - R - 10, r.cy - R + 4);
      }
    }
    // 지역 표시
    for (const r of REGIONS) {
      const own = s.owner[r.id];
      const disc = !plate ? null : own < 0 ? plate : tinted('plate', own === 0 ? '#9CC4FF' : '#FFA3B4');
      if (disc) {
        // SpriteCook 받침 (흰 접시 → 주인 색), 지도 그림이 비치게 살짝 투명
        const d = R * 2 + 8;
        ctx.globalAlpha = own < 0 ? 0.66 : 0.7;
        ctx.drawImage(disc, r.cx - d / 2, r.cy - d / 2, d, d);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = own < 0 ? 'rgba(255,248,232,.85)' : own === 0 ? 'rgba(61,139,255,.35)' : 'rgba(255,77,109,.35)';
        ctx.strokeStyle = own === -1 ? '#8A6A4A' : TEAM_DARK[own];
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(r.cx, r.cy, R, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      const pics = [r.capital !== undefined ? marks.crown : undefined, r.fort ? marks.fort : undefined, r.station ? marks.station : undefined].filter(v => v !== undefined);
      if (pics.length && pics.every(Boolean)) {
        // 왕관 · 성 · 역 그림 (지역 위쪽에 나란히)
        const sz = 26;
        pics.forEach((im, i) => ctx.drawImage(im!, r.cx - (pics.length * sz) / 2 + i * sz, r.cy - R - 6 - sz / 2, sz, sz));
        continue;
      }
      const icons = `${r.capital !== undefined ? '👑' : ''}${r.fort ? '🏰' : ''}${r.station ? '🚉' : ''}`;
      if (icons) {
        ctx.font = '22px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(icons, r.cx, r.cy - R - 6);
      }
    }
    // 겨울: 산 지역은 못 들어간다
    if (seasonOf(s.turn) === 3) {
      ctx.font = '26px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const r of REGIONS) if (r.terrain === 'mountain') ctx.fillText('❄️', r.mine ? r.cx - R - 2 : r.cx + R + 2, r.cy - R + 6);
    }
    // 이번 지역 전투 표시
    const p = s.pending;
    if (p.k === 'battle' || p.k === 'fort') {
      const r = REGIONS[p.region];
      ctx.font = '30px sans-serif';
      ctx.textAlign = 'center';
      const im = p.k === 'battle' ? marks.battle : marks.fort;
      if (im) ctx.drawImage(im, r.cx + 30 - 19, r.cy - 30 - pulse * 4 - 19, 38, 38);
      else ctx.fillText(p.k === 'battle' ? '⚔️' : '🏰', r.cx + 30, r.cy - 30 - pulse * 4);
    }
    if (p.k === 'raid' || p.k === 'train') {
      const r = REGIONS[p.region];
      ctx.font = '28px sans-serif';
      ctx.textAlign = 'center';
      if (marks.train) ctx.drawImage(marks.train, r.cx + 34 - 18, r.cy + 26 - 18, 36, 36);
      else ctx.fillText('🚂', r.cx + 34, r.cy + 26);
    }
    // 부대 말
    // 지도 말은 천천히 미끄러진다 (약 1.5초에 도착, 사용자 12-02 "지도 이동 천천히")
    const k = Math.min(1, dt * 2.2);
    const seen = new Set<number>();
    for (const a of s.armies) {
      seen.add(a.id);
      const want = this.slot(a);
      const cur = this.pos.get(a.id) ?? want;
      const q = { x: cur.x + (want.x - cur.x) * k, y: cur.y + (want.y - cur.y) * k };
      this.pos.set(a.id, q);
    }
    for (const id of [...this.pos.keys()]) if (!seen.has(id)) this.pos.delete(id);
    const order = [...s.armies].sort((a, b) => (a.id === this.sel ? 1 : 0) - (b.id === this.sel ? 1 : 0));
    const link = [linked(s, 0), linked(s, 1)];
    for (const a of order) this.token(a, this.pos.get(a.id)!, !link[a.side][a.region]);
    this.ships();
    // 차지한 지역: 흰 번쩍 + 진영 색 고리 두 겹이 퍼진다 (0.9초)
    if (this.caps.length) {
      for (const c of this.caps) c.t += dt;
      this.caps = this.caps.filter(c => c.t < 0.9);
      const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      for (const c of this.caps) {
        const r = REGIONS[c.r];
        const k = c.t / 0.9;
        ctx.save();
        if (!calm && k < 0.35) {
          ctx.globalAlpha = (1 - k / 0.35) * 0.7;
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(r.cx, r.cy, 46, 0, Math.PI * 2);
          ctx.fill();
        }
        for (const d of [0, 0.18]) {
          const q = calm ? 0.5 : Math.max(0, (k - d) / (1 - d));
          if (k < d) continue;
          ctx.globalAlpha = 1 - (calm ? k : q);
          ctx.strokeStyle = TEAM[c.side] ?? '#FFFFFF';
          ctx.lineWidth = 7 * (1 - q) + 2;
          ctx.beginPath();
          ctx.arc(r.cx, r.cy, 24 + q * 70, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    // 지역 이름은 부대 말 위에 (말이 이름을 가리지 않게): 반투명 띠 + 테두리 글자
    for (const r of REGIONS) {
      const own = s.owner[r.id];
      const y = r.cy + R + 14;
      ctx.font = `18px ${FONT}`;
      const w = ctx.measureText(r.name).width + 16;
      ctx.fillStyle = 'rgba(42,26,16,.45)';
      roundRect(ctx, r.cx - w / 2, y - 13, w, 26, 13);
      ctx.fill();
      outlineText(ctx, r.name, r.cx, y, 18, own < 0 ? '#FFF8E8' : own === 0 ? '#D8E8FF' : '#FFE0E6');
      if (r.mine) {
        // 광산 (규칙 6): 이름표 오른쪽 끝에 ⛏️ (맨 위 줄이라 받침 위쪽은 안내 줄 #mInfo 에, 옆은 부대 말에 가린다)
        ctx.font = '22px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⛏️', r.cx + w / 2 + 12, y);
      }
    }
  }

  /** 길 그림이 없을 때: 코드 점선 */
  private codeRoads(): void {
    const ctx = this.ctx;
    ctx.setLineDash([7, 7]);
    ctx.strokeStyle = this.pic ? 'rgba(255,248,232,.9)' : 'rgba(138,90,51,.75)';
    ctx.lineWidth = 4;
    for (const r of REGIONS) {
      for (const n of ADJ[r.id]) {
        if (n < r.id) continue;
        ctx.beginPath();
        ctx.moveTo(r.cx, r.cy);
        ctx.lineTo(REGIONS[n].cx, REGIONS[n].cy);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }

  /** 선로 그림이 없을 때: 코드 철도 */
  private codeRail(): void {
    const ctx = this.ctx;
    ctx.strokeStyle = '#5A4632';

    ctx.lineWidth = 7;
    ctx.beginPath();
    RAIL_LINE.forEach((id, i) => ctx[i ? 'lineTo' : 'moveTo'](REGIONS[id].cx, REGIONS[id].cy + 18));
    ctx.stroke();
    ctx.strokeStyle = '#C9B48E';
    ctx.lineWidth = 2;
    for (let i = 0; i < RAIL_LINE.length - 1; i++) {
      const a = REGIONS[RAIL_LINE[i]];
      const b = REGIONS[RAIL_LINE[i + 1]];
      const len = Math.hypot(b.cx - a.cx, b.cy - a.cy);
      const nx = (b.cy - a.cy) / len;
      const ny = -(b.cx - a.cx) / len;
      for (let t = 10; t < len; t += 14) {
        const px = a.cx + ((b.cx - a.cx) * t) / len;
        const py = a.cy + 18 + ((b.cy - a.cy) * t) / len;
        ctx.beginPath();
        ctx.moveTo(px + nx * 6, py + ny * 6);
        ctx.lineTo(px - nx * 6, py - ny * 6);
        ctx.stroke();
      }
    }
  }

  private terrain(t: string, cx: number, cy: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(42,26,16,.45)';
    ctx.lineWidth = 2;
    const spots = [[-58, -34], [52, -40], [-50, 40], [56, 34]];
    for (const [dx, dy] of spots) {
      const x = cx + dx;
      const y = cy + dy;
      if (t === 'forest') {
        ctx.fillStyle = '#4C9F64';
        ctx.beginPath();
        ctx.moveTo(x - 9, y + 6);
        ctx.lineTo(x, y - 12);
        ctx.lineTo(x + 9, y + 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (t === 'mountain') {
        ctx.fillStyle = '#B7A58A';
        ctx.beginPath();
        ctx.moveTo(x - 13, y + 7);
        ctx.lineTo(x - 2, y - 12);
        ctx.lineTo(x + 12, y + 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(x - 6, y - 4);
        ctx.lineTo(x - 2, y - 12);
        ctx.lineTo(x + 3, y - 4);
        ctx.closePath();
        ctx.fill();
      } else if (t === 'river') {
        ctx.strokeStyle = '#3C8FD0';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x - 14, y);
        ctx.quadraticCurveTo(x - 5, y - 8, x, y);
        ctx.quadraticCurveTo(x + 5, y + 8, x + 14, y);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(42,26,16,.45)';
        ctx.lineWidth = 2;
      } else {
        ctx.beginPath();
        ctx.moveTo(x - 6, y + 4);
        ctx.lineTo(x - 3, y - 4);
        ctx.moveTo(x, y + 4);
        ctx.lineTo(x + 1, y - 6);
        ctx.moveTo(x + 6, y + 4);
        ctx.lineTo(x + 4, y - 4);
        ctx.stroke();
      }
    }
  }

  /** 바다 위 배 자리: 내릴 바닷가 옆 (지도 가장자리) 바다, 위 · 아래 안내 줄을 피해서 */
  private shipAt(to: number, i: number): { x: number; y: number } {
    const r = REGIONS[to];
    return { x: r.cx + (r.cx < W / 2 ? -1 : 1) * 80, y: r.cy + (r.cy < H / 2 ? 1 : -1) * (14 + i * 40) };
  }

  /** 바다 위 배: 떠난 바닷가에서 점선 + ⛵ 진영 색 원 + 병력 */
  private ships(): void {
    const ctx = this.ctx;
    const seen = new Map<number, number>();
    for (const a of this.s.sea) {
      const i = seen.get(a.to) ?? 0;
      seen.set(a.to, i + 1);
      const q = this.shipAt(a.to, i);
      const from = REGIONS[a.region];
      const bob = Math.sin(this.time * 2.4 + a.id) * 2;
      ctx.save();
      ctx.strokeStyle = TEAM[a.side];
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.moveTo(from.cx, from.cy);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#FFF8E8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(q.x, q.y + bob, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = '24px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⛵', q.x, q.y + bob + 1);
      outlineText(ctx, String(total(a)), q.x + 18, q.y + bob + 14, 15, '#FFF8E8');
      ctx.restore();
    }
  }

  /** 다음 적 열차 길: 적 색 띠 + 🚂 (이번 턴에 오면 깜빡) */
  private enemyTrain(pulse: number): void {
    const enemy = (1 - this.human) as Side;
    const t = nextTrain(this.s, enemy);
    if (!t || t.route.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = TEAM[enemy];
    ctx.globalAlpha = t.turns === 0 ? 0.35 + pulse * 0.35 : 0.35;
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    t.route.forEach((id, i) => ctx[i ? 'lineTo' : 'moveTo'](REGIONS[id].cx, REGIONS[id].cy + 18));
    ctx.stroke();
    ctx.globalAlpha = 1;
    const far = REGIONS[t.route[0] === REGIONS.findIndex((r) => r.capital === enemy) ? t.route[t.route.length - 1] : t.route[0]];
    ctx.font = '22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🚂', far.cx + (far.cx < W / 2 ? 30 : -30), far.cy + 34);
    ctx.restore();
  }

  private token(a: Army, q: { x: number; y: number }, cut = false): void {
    const ctx = this.ctx;
    const mine = a.side === this.human;
    const myTurn = this.s.pending.k === 'orders' && this.s.pending.side === this.human;
    const tired = mine && a.moved;
    const selected = a.id === this.sel;
    ctx.save();
    ctx.globalAlpha = tired || cut ? 0.7 : 1;
    if (selected) {
      ctx.fillStyle = 'rgba(255,211,77,.55)';
      ctx.beginPath();
      ctx.arc(q.x, q.y, TOKEN + 9 + Math.sin(this.time * 6) * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    const base = tinted('token', TEAM[a.side]);
    const face = img(faceUrl(this.armyZodiac(a)));
    if (base) {
      // SpriteCook 말 받침 (흰 메달 → 진영 색) + 기존 얼굴 그림 (공용 얼굴, 아직이면 열두길 앞모습)
      const T = ART.token;
      const sc = (TOKEN + 4) / T.outer;
      const ir = T.inner * sc - 1;
      ctx.fillStyle = 'rgba(42,26,16,.28)';
      ctx.beginPath();
      ctx.ellipse(q.x, q.y + (T.h - T.c[1]) * sc - 2, TOKEN * 0.9, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.drawImage(base, q.x - T.c[0] * sc, q.y - T.c[1] * sc, T.w * sc, T.h * sc);
      ctx.save();
      ctx.beginPath();
      ctx.arc(q.x, q.y, ir, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#FFF8E8';
      ctx.fillRect(q.x - ir, q.y - ir, ir * 2, ir * 2);
      if (face) {
        // 홍군은 예전처럼 왼쪽(청군 쪽)을 보게 뒤집는다
        if (a.side === 1) {
          ctx.translate(q.x * 2, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(face, q.x - ir * 1.12, q.y - ir * 1.06, ir * 2.24, ir * 2.24);
      }
      else drawHero(ctx, this.armyZodiac(a), q.x, q.y + ir * 1.9, ir * 3.6, 0, 0, a.side === 1);
      ctx.restore();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(q.x, q.y, ir, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = TEAM[a.side];
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(q.x, q.y, TOKEN, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.beginPath();
      ctx.arc(q.x, q.y, TOKEN - 3, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#FFF8E8';
      ctx.fillRect(q.x - TOKEN, q.y - TOKEN, TOKEN * 2, TOKEN * 2);
      drawHero(ctx, this.armyZodiac(a), q.x, q.y + TOKEN * 1.7, TOKEN * 3.2, 0, 0, a.side === 1);
      ctx.restore();
      ctx.strokeStyle = TEAM[a.side];
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(q.x, q.y, TOKEN - 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 병력 수
    const n = total(a);
    ctx.fillStyle = mine ? '#FFD34D' : '#FFF8E8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(q.x + TOKEN * 0.8, q.y + TOKEN * 0.7, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = `16px 'Jua', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), q.x + TOKEN * 0.8, q.y + TOKEN * 0.72);
    if (cut) {
      // 보급 끊김: 왼쪽 아래 ⚠️
      ctx.globalAlpha = 1;
      ctx.font = '17px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚠️', q.x - TOKEN * 0.82, q.y + TOKEN * 0.7);
    }
    if (tired) {
      const zz = img(propUrl('icon-sleep'));
      ctx.font = '13px sans-serif';
      if (zz) ctx.drawImage(zz, q.x - TOKEN * 0.8 - 10, q.y - TOKEN * 0.8 - 10, 20, 20);
      else ctx.fillText('💤', q.x - TOKEN * 0.8, q.y - TOKEN * 0.8);
    } else if (mine && myTurn && !selected) {
      // 움직일 수 있는 부대: 통통
      ctx.fillStyle = '#FFD34D';
      ctx.beginPath();
      const by = q.y - TOKEN - 8 + Math.sin(this.time * 5 + a.id) * 2;
      ctx.moveTo(q.x - 6, by - 6);
      ctx.lineTo(q.x + 6, by - 6);
      ctx.lineTo(q.x, by + 1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}
