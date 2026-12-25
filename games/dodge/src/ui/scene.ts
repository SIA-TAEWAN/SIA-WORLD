/**
 * 시아피구 경기 화면 (Canvas 2D). 시뮬레이션 상태(Match)를 그대로 그린다 — 상태를 바꾸지 않는다.
 * 옆에서 비스듬히 내려다보는 코트: 먼 쪽(y 0)이 조금 좁은 사다리꼴. 화면이 길면 양옆 관중석만 더 보인다.
 * 체육관 · 요괴 경기장 · 공 · 필살슛 꼬리 · 컷인 집중선 · 요괴 주장 동작은 src/art 그림(SpriteCook)으로 그리고, 그림을 못 부르면
 * 예전 코드 그림으로 그린다. 목록은 ASSETS.md.
 */
import { CHARS, COURT, YOKAI, playerDef } from '../game/data.ts';
import { ballVisible, flightPos, specialNow, type Match, type Player, type SimEvent } from '../game/sim.ts';
import { ACT, BG_HORIZON, BG_STANDS, CAP, HIT_FX, SHOT_FX, SIDE, SIDE_CELL, SIDE_FEET, SP_FX, WALK, actUrl, artUrl, capUrl, faceUrl, img, loadImg, pfxUrl, sideUrl, walkUrl, yokaiUrl } from '../assets.ts';
import { PixelFx, type FxItem } from '../../../../shared/pixelfx.js';
import type { ShotEffect } from '../game/data.ts';

const TEAM_COL = ['#3D8BFF', '#FF4D6D'];
/** 움직임 줄이기 설정: 멈칫 · 당겨 보기 · 번쩍임을 뺀다 */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const INK = '#2A1A10';
/** 선수 그림 크기 배수 (주인 2026-12-08: "캐릭터가 더 크게 보이고 싶어"). 맞는 범위 · 코트는 그대로, 그림만 */
const BODY_K = 1.3;

const boxes = new WeakMap<HTMLImageElement, { x: number; y: number; w: number; h: number }>();
/** 그림에서 실제로 보이는 부분 (투명 여백을 뺀 상자, 그림 px) — 한 번 재고 기억한다 */
function inkBox(im: HTMLImageElement) {
  let b = boxes.get(im);
  if (b) return b;
  const N = 64; // 줄여서 잰다 (오차 1/64 — 크기 맞추기에는 충분)
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) { b = { x: 0, y: 0, w: im.width, h: im.height }; boxes.set(im, b); return b; } // 캔버스를 못 만들면 그림 전체로 (매 프레임 다시 시도하지 않게)
  g.drawImage(im, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data;
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (d[(y * N + x) * 4 + 3] < 40) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) { x0 = y0 = 0; x1 = y1 = N - 1; }
  const sx = im.width / N, sy = im.height / N;
  b = { x: x0 * sx, y: y0 * sy, w: (x1 - x0 + 1) * sx, h: (y1 - y0 + 1) * sy };
  boxes.set(im, b);
  return b;
}
/**
 * 팀 색 테두리를 두른 선수 그림 한 칸 (2026-12-18 유니폼 대신: 내 팀 파랑 · 상대 빨강이 몸 둘레에서 바로 보이게).
 * 그림의 한 칸을 팀 색 실루엣으로 둘레 t px 만큼 번지게 깔고 그 위에 원래 그림을 얹어 기억해 둔다. 못 만들면 null → 원래 그림 그대로
 */
const rimCache = new Map<string, HTMLCanvasElement | null>();
const RIM_MAX = 96;
function rimmed(im: HTMLImageElement, sx: number, sy: number, sw: number, sh: number, color: string, t: number): HTMLCanvasElement | null {
  const key = `${im.src}|${sx}|${sy}|${sw}|${sh}|${color}|${t}`;
  const hit = rimCache.get(key);
  if (hit !== undefined) return hit;
  let out: HTMLCanvasElement | null = null;
  try {
    const sil = document.createElement('canvas');
    sil.width = sw; sil.height = sh;
    const g = sil.getContext('2d')!;
    g.drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, sw, sh);
    out = document.createElement('canvas');
    out.width = sw + t * 2; out.height = sh + t * 2;
    const o = out.getContext('2d')!;
    for (let i = 0; i < 12; i++) o.drawImage(sil, t + Math.cos((i / 12) * Math.PI * 2) * t, t + Math.sin((i / 12) * Math.PI * 2) * t);
    o.drawImage(im, sx, sy, sw, sh, t, t, sw, sh);
  } catch { out = null; }
  if (rimCache.size >= RIM_MAX) rimCache.delete(rimCache.keys().next().value!);
  rimCache.set(key, out);
  return out;
}
// 오래 숨어 있던 탭은 캔버스 그림이 지워질 수 있다 → 돌아오면 다시 만든다
document.addEventListener('visibilitychange', () => { if (!document.hidden) rimCache.clear(); });

/** 공 그림 반지름 (주인 2026-12-08: "공을 더 크게" — 11 → 15). 맞는 범위는 sim.ts 그대로 */
const BALL_R = 15;
/** 코트를 맞추고 남는 세로 자리 중 위쪽 몫 (나머지는 아래 = 현수막 · 버튼 쪽) */
const SPARE_TOP = 0.62;
/** 탈락했다가 외야로 다시 선 선수가 보이게 되는 시간 (화면 시계 틱) */
const APPEAR_TICKS = 20;
/** pixelfx 효과 (shared/images/pixelfx): 맞음 · 필살 효과별 · 받기 · 탈락 · 필살 불꽃 꼬리. 크기는 세계 단위 배수 */
const PFX = ['hit', 'crit', 'boom', 'zap', 'frost', 'splash', 'blunt', 'collect', 'poof', 'fireball', 'nova'];
const PFX_HIT: Record<ShotEffect, [string, number]> = {
  none: ['crit', 1.5], blast: ['boom', 1.6], quake: ['crit', 1.5], stun: ['zap', 1.8], freeze: ['frost', 1.8], slow: ['splash', 1.8], pierce: ['crit', 1.7],
};
/** 필살 효과 → 그린 그림 (spfx.webp) 의 줄 · 크기 배수 · 그림 한가운데의 높이 (세계 z: 땅에 깔리는 것은 낮게). 없는 효과는 별만 */
const SP_HIT: Partial<Record<ShotEffect, [number, number, number]>> = {
  blast: [SP_FX.boom, 1.9, 48], stun: [SP_FX.zap, 1.8, 52], freeze: [SP_FX.frost, 1.8, 50], slow: [SP_FX.splash, 1.7, 36],
};

/** 필살슛 이름 → 꼬리 그림 칸 (십이지 · 고양이 13명 × 걸음슛 · 점프슛 = 0~25, 그 밖의 요괴 필살은 SHOT_FX.yokai) */
const SHOT_FX_OF = new Map<string, number>();
Object.values(CHARS).forEach((d, i) => { SHOT_FX_OF.set(d.stepShot.name, i * 2); SHOT_FX_OF.set(d.jumpShot.name, i * 2 + 1); });
/** 요괴 필살슛 이름 → 요괴 꼬리 그림(shotfx2) 칸: YOKAI 순서 × 걸음슛 · 점프슛 (art/build.py YFX 와 같은 순서). 십이지와 이름이 같은 것(번개 발톱슛)은 십이지 꼬리를 쓴다 */
const SHOT_FX2_OF = new Map<string, number>();
Object.values(YOKAI).forEach((d, i) => {
  if (!SHOT_FX_OF.has(d.stepShot.name)) SHOT_FX2_OF.set(d.stepShot.name, i * 2);
  if (!SHOT_FX_OF.has(d.jumpShot.name)) SHOT_FX2_OF.set(d.jumpShot.name, i * 2 + 1);
});

/**
 * 머리에 물건이 그려진 꼬리 (도토리 · 바퀴 · 해골 · 열쇠 …): 공이 그 물건을 가리지 않게 공 바로 뒤에 붙여 그린다.
 * 나머지(불꽃 · 물결 · 회오리 · 구름)는 공이 머리 속에 들어간다. 2026-12-18 판 캡처로 고름
 */
const SHOT_FX_LEAD = new Set([
  '찍찍 낙하슛', '뱀꼬리슛',
  '방망이슛', '뚝딱슛', '데굴슛', '꿀밤슛', '뚝딱 방망이슛', '불바퀴슛', '펑펑슛', '개굴 점프슛', '노 젓기슛', '여우불슛', '덮치기슛', '여우 분신슛',
  '뼈다귀슛', '해골 대포슛', '그림자슛', '하품슛', '성벽슛', '문지기슛', '철벽슛', '야차 연타슛', '맹수 덮치기슛', '저승 심판슛', '명부슛', '저승길슛',
]);

interface Fx { kind: 'star' | 'ring' | 'num' | 'dust' | 'catch' | 'text'; x: number; y: number; z: number; t: number; life: number; text?: string; color?: string }

/** 화면에 쓸 그림을 미리 부른다 */
export async function preloadTeams(ids: string[]): Promise<void> {
  const urls: (string | null)[] = [];
  for (const id of ids) {
    const d = playerDef(id);
    if (d.art === 'zodiac') { urls.push(sideUrl(id), faceUrl(id)); } else urls.push(yokaiUrl(d.img!), capUrl(id), actUrl(id), walkUrl(id));
  }
  // 요괴 필살슛 꼬리 시트(490 KB)는 요괴가 뛰는 경기에만
  if (ids.some((id) => playerDef(id).art !== 'zodiac')) urls.push(artUrl('shotfx2'));
  await Promise.all(urls.map(loadImg));
}

export class Scene {
  private ctx: CanvasRenderingContext2D;
  private W = 0;
  private H = 0;
  private S = 1;
  private cx = 0;
  private top = 0;
  private bg: HTMLCanvasElement | null = null;
  private fx: Fx[] = [];
  private trail: { x: number; y: number; z: number }[] = [];
  /** 필살 꼬리를 마지막으로 늘린 화면 시계 (주사율이 높아도 1틱마다 한 칸) */
  private trailAt = -1;
  /** 지난 프레임에 탈락 상태였는지 (선수 번호별) · 외야로 다시 선 시각 (화면 시계) */
  private wasOut: boolean[] = [];
  private appearAt = new Map<number, number>();
  private shake = 0;
  /** 맞는 순간의 손맛 (화면만 — 계산의 m.freeze 와는 따로): 멈칫 남은 프레임 · 당겨 보기 세기와 자리 · 번쩍임 */
  private hold = 0;
  private punch = 0;
  private punchAt: [number, number] = [0, 0];
  private flashA = 0;
  /** 그린 효과 (hitfx.webp · spfx.webp 의 한 줄을 차례로): 맞음 별 · 탈락 먼지 · 받기 반짝 · 필살 효과별 그림. 그림을 못 부르면 pixelfx 로 */
  private afx: { sheet: 'hitfx' | 'spfx'; row: number; x: number; y: number; z: number; t: number; scale: number }[] = [];
  /** pixelfx 효과 (세계 좌표 x, y, z) */
  private pfx = new PixelFx(pfxUrl);
  private pfxAt = (it: FxItem) => { const [x, y, f] = this.proj(it.x, it.y, it.z ?? 0); return [x, y, f]; };
  private pfxLast = 0;
  /** 화면 시계 (60분의 1초 단위). 효과 수명 · 흔들림 · 깜빡임을 화면 주사율(90/120Hz)이 아니라 실제 시간으로 센다. 멈춤 동안은 서 있다 */
  private clock = 0;
  /** 손님이 컷인을 껐으면 그리지 않는다 (대전 컷인 길이는 방장 설정 — 멈추는 시간은 같다) */
  hideCut = false;
  /** 날아가는 필살슛의 불꽃 꼬리 (pixelfx fireball, 공을 따라간다) */
  private flame: FxItem | null = null;
  /** 마지막 필살슛의 효과 (맞았을 때 무엇을 터뜨릴지) */
  private lastEffect: ShotEffect = 'none';
  /** 결승(요괴 경기장) 꾸미기 */
  arena = false;
  /** 내가 조종하는 팀 (화살표 · 빛나는 원) */
  myTeam: 0 | 1 | -1 = 0;
  /** 손님 화면: 좌우를 뒤집어 내 팀이 왼쪽에 오게 */
  mirror = false;
  /** 유니폼 색 [팀 0, 팀 1] — 없으면 내 팀 파랑 · 상대 빨강 */
  colors: [string, string] | null = null;
  /** 팀 색: 유니폼 색, 없으면 내 팀 파랑 · 상대 빨강 */
  private col(team: number) {
    if (this.colors && (team === 0 || team === 1)) return this.colors[team];
    return TEAM_COL[team === (this.myTeam < 0 ? 0 : this.myTeam) ? 0 : 1];
  }

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.pfx.load(PFX);
    // shotfx2(요괴 꼬리)는 preloadTeams 가 요괴 있는 경기에만 부른다
    for (const n of ['ball', 'shotfx', 'cutin', 'hitfx', 'spfx']) void loadImg(artUrl(n));
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.W = w;
    this.H = h;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 보여야 하는 세계 범위: 가로 = 양쪽 외야 벽 + 선수 반 몸, 세로 = 먼 쪽 외야 선수 머리(화살표) ~ 가까운 쪽 외야 발
    const halfW = (COURT.wallX1 - COURT.wallX0) / 2 + 25;
    const yTop = (COURT.wallY0 + 14) * 0.6 - (25 + 90 * BODY_K) * 0.9;
    const yBot = (COURT.wallY1 - 6) * 0.6;
    const hud = 46;
    // 터치 조작 버튼(달리기 · 점프 · 패스 · 던지기/받기) 윗선: 코트 · 외야 전체를 그 위에 맞춘다.
    // (가로 휴대폰에서 코트 오른쪽 아래 · 오른쪽 외야 선수가 버튼 밑에 깔리던 것. 버튼이 없는 화면 = 아래 끝까지)
    const padTop = this.padTop(h);
    const bottom = padTop < h ? padTop - 6 : h;
    this.S = Math.min(w / (halfW * 2), (bottom - hud) / (yBot - yTop));
    this.cx = w / 2;
    // 남는 세로 자리는 위 SPARE_TOP · 아래 나머지 (주인 2026-12-08: "경기장이 너무 위쪽" → 30 % 에서 높임; 아래 끝은 여전히 버튼 위)
    const spare = bottom - hud - (yBot - yTop) * this.S;
    this.top = hud + spare * SPARE_TOP - yTop * this.S;
    this.yBotPx = hud + spare * SPARE_TOP + (yBot - yTop) * this.S;
    this.bg = null;
  }

  /** 경기 자리(가까운 쪽 외야 발)의 화면 아래 끝 (CSS px) — 현수막 자리 */
  private yBotPx = 0;

  /** 화면에 보이는 터치 버튼 묶음의 윗선 (CSS px), 없으면 h */
  private padTop(h: number): number {
    const pad = document.querySelector<HTMLElement>('#controls .pad');
    if (!pad) return h;
    let top = h;
    // 작은 [패스] 버튼(오른쪽 끝, 던지기/받기 위)은 빼고 본다 — 넣으면 코트가 화면 위쪽으로 몰린다 (주인 2026-12-08)
    for (const el of pad.querySelectorAll<HTMLElement>('.cbtn:not(.pass)')) {
      const r = el.getBoundingClientRect();
      if (r.height > 0) top = Math.min(top, r.top);
    }
    return top;
  }

  /** 세계 좌표 → 화면 */
  proj(x: number, y: number, z = 0): [number, number, number] {
    const f = 0.84 + 0.16 * (y / COURT.h);
    if (this.mirror) x = COURT.w - x;
    return [this.cx + (x - COURT.mid) * f * this.S, this.top + y * 0.6 * this.S - z * 0.9 * this.S, f * this.S];
  }

  onEvents(ev: SimEvent[], m: Match) {
    for (const e of ev) {
      if (e.k === 'special') {
        const d = playerDef(m.p[e.p].id);
        this.lastEffect = (e.jump ? d.jumpShot : d.stepShot).effect;
      } else if (e.k === 'hit') {
        const [name, k] = e.special ? PFX_HIT[this.lastEffect] : ['hit', 1.4];
        const away = m.p[e.by] ? m.p[e.by].x > e.x : false;
        const ground = name === 'blunt' || name === 'boom';
        // 땅 효과는 기준점(아래)을 발밑에, 나머지는 그림 한가운데를 몸 한가운데(z 50, ★ 자리)에
        // 맞음 별 · 필살 별은 그린 그림 (hitfx), 필살 효과별 그림(폭발 · 기절 · 얼음 · 물보라)도 그린 그림 (spfx) — 못 부르면 예전처럼 코드 별 + pixelfx
        const flip = name === 'hit' || name === 'crit' ? away !== this.mirror : false;
        const sp = e.special ? SP_HIT[this.lastEffect] : undefined;
        const drawn = !!sp && this.artFx(sp[0], e.x, e.y, sp[2], sp[1], 0, 'spfx');
        // 효과 그림이 있으면 그것만 (별을 얹으면 효과가 가려진다)
        if (!drawn && !((name === 'hit' || name === 'crit') && this.artFx(HIT_FX.hit, e.x, e.y, 50, e.special ? 1.8 : 1.25))) {
          this.fx.push({ kind: 'star', x: e.x, y: e.y, z: 50, t: 0, life: 36 });
          this.pfx.play(name, e.x, e.y, { z: ground ? 0 : 50, center: !ground, scale: k, flip });
        }
        if (e.special && name !== 'crit' && !drawn && !this.artFx(HIT_FX.hit, e.x, e.y, 50, 1.8)) this.pfx.play('crit', e.x, e.y, { z: 50, center: true, scale: 1.3, flip: away !== this.mirror });
        this.shake = e.special ? 12 : 6;
        if (!CALM) {
          // 맞는 순간: 그림이 잠깐 멈칫 + 맞은 자리로 살짝 당겨 보기 + 번쩍 + 더 센 흔들림
          this.shake = e.special ? 16 : 10;
          this.hold = Math.max(this.hold, e.special ? 4 : 3);
          this.punch = e.special ? 1.4 : 1;
          const [px, py] = this.proj(e.x, e.y, 50);
          this.punchAt = [px, py];
          this.flashA = Math.max(this.flashA, e.special ? 0.45 : 0.28);
        }
      } else if (e.k === 'catch') {
        const q = m.p[e.p];
        if (e.just) {
          // 저스트 캐치: 빛 고리가 퍼지고 글자가 뜬다 (pixelfx nova — 그림을 못 부르면 코드 고리만)
          this.fx.push({ kind: 'text', x: q.x, y: q.y, z: 128, t: 0, life: 70, text: e.special ? '저스트! 필살 받기!' : '저스트 캐치!', color: '#7FF3FF' });
          this.fx.push({ kind: 'catch', x: q.x, y: q.y, z: 40, t: 0, life: 34, color: '#7FF3FF' });
          this.pfx.play('nova', q.x, q.y, { z: 46, center: true, scale: 1.7 });
          this.shake = Math.max(this.shake, 5);
        } else if (e.special) this.fx.push({ kind: 'text', x: q.x, y: q.y, z: 110, t: 0, life: 60, text: '필살 받기!', color: '#FFD34D' });
        if (!this.artFx(HIT_FX.catch, q.x, q.y, 46, e.special ? 1.25 : 0.9)) {
          this.fx.push({ kind: 'catch', x: q.x, y: q.y, z: 40, t: 0, life: 26, color: e.special ? '#FFD34D' : '#FFFFFF' });
          this.pfx.play('collect', q.x, q.y, { z: 0, scale: e.special ? 2 : 1.4 });
        }
      } else if (e.k === 'throw' && e.just) {
        const q = m.p[e.p];
        this.fx.push({ kind: 'text', x: q.x, y: q.y, z: 120, t: 0, life: 50, text: '반격슛!', color: '#7FF3FF' });
      } else if (e.k === 'quake') {
        // 땅울림: 그린 먼지 고리 (spfx) — 못 부르면 코드 고리 + pixelfx
        if (!this.artFx(SP_FX.quake, e.x, e.y, 14, 2.2, 0, 'spfx')) {
          this.fx.push({ kind: 'ring', x: e.x, y: e.y, z: 0, t: 0, life: 30 });
          this.pfx.play('blunt', e.x, e.y, { z: 0, scale: 2.1 });
        }
        this.shake = 10;
      } else if (e.k === 'bounce') {
        this.fx.push({ kind: 'dust', x: e.x, y: e.y, z: 0, t: 0, life: 18 });
      } else if (e.k === 'out') {
        const q = m.p[e.p];
        this.fx.push({ kind: 'text', x: q.x, y: q.y, z: 120, t: 0, life: 70, text: '탈락!', color: '#FF4D6D' });
        // 먼지는 쓰러진 몸 한가운데에 (몸은 발을 축으로 보던 쪽의 반대로 눕는다 — 발 자리에 터뜨리면 다리만 가리고 몸은 옆에 그대로 보였다)
        if (!this.artFx(HIT_FX.out, q.x - q.face * 50, q.y, 26, 1.5, -15)) this.pfx.play('poof', q.x, q.y, { z: 0, scale: 1.7, delay: 0.25 });
        // 경기를 끝낸 마지막 탈락: 더 길게 멈칫 · 크게 당겨 보기 · 환한 번쩍 + 퍼지는 고리
        if (m.over && !CALM) {
          this.hold = 9;
          this.punch = 2.4;
          const [px, py] = this.proj(q.x, q.y, 50);
          this.punchAt = [px, py];
          this.flashA = 0.7;
          this.shake = 18;
          this.fx.push({ kind: 'ring', x: q.x, y: q.y, z: 0, t: 0, life: 40 }, { kind: 'catch', x: q.x, y: q.y, z: 50, t: 0, life: 44, color: '#FFFFFF' });
        }
      } else if (e.k === 'sub') {
        const q = m.p[e.p];
        this.fx.push({ kind: 'text', x: q.x, y: q.y, z: 120, t: 0, life: 90, text: '외야 선수 투입!', color: '#FFD34D' });
      } else if (e.k === 'revive') {
        const q = m.p[e.p];
        this.fx.push({ kind: 'text', x: q.x, y: q.y, z: 110, t: 0, life: 70, text: '되살아났다!', color: '#C9D1DD' });
      } else if (e.k === 'whistle' && (e.why === 'foul' || e.why === 'hold' || e.why === 'team')) {
        const q = m.ball.owner >= 0 ? m.p[m.ball.owner] : null;
        this.fx.push({ kind: 'text', x: q?.x ?? COURT.mid, y: q?.y ?? COURT.h / 2, z: 120, t: 0, life: 70, text: e.why === 'foul' ? '선 넘음! 공 넘어감' : e.why === 'hold' ? '5초! 공 넘어감' : '패스만 15초! 공 넘어감', color: '#FFFFFF' });
      }
    }
  }

  /** 그린 효과를 튼다 (t0 < 0 = 그만큼 늦게 시작). 그림이 없으면 false → 부른 쪽이 pixelfx 로 */
  private artFx(row: number, x: number, y: number, z: number, scale: number, t0 = 0, sheet: 'hitfx' | 'spfx' = 'hitfx'): boolean {
    if (!img(artUrl(sheet))) return false;
    this.afx.push({ sheet, row, x, y, z, t: t0, scale });
    return true;
  }

  /** 그린 효과: 칸마다 5틱, 마지막 칸은 흐려지며 끝난다 */
  private drawArtFx(k: number) {
    const c = this.ctx;
    const T = 5;
    for (const e of this.afx) e.t += k;
    this.afx = this.afx.filter((e) => e.t < T * HIT_FX.frames);
    for (const e of this.afx) {
      const im = img(artUrl(e.sheet));
      if (e.t < 0 || !im) continue;
      const fr = Math.floor(e.t / T);
      const [x, y, f] = this.proj(e.x, e.y, e.z);
      // 첫 칸은 작게 시작해 톡 커진다
      const s = 100 * f * e.scale * (fr === 0 ? 0.8 + 0.2 * (e.t / T) : 1);
      c.globalAlpha = fr === HIT_FX.frames - 1 ? 1 - (e.t - T * fr) / T : 1;
      c.drawImage(im, fr * HIT_FX.cell, e.row * HIT_FX.cell, HIT_FX.cell, HIT_FX.cell, x - s / 2, y - s / 2, s, s);
    }
    c.globalAlpha = 1;
  }

  draw(m: Match, paused = false) {
    const c = this.ctx;
    if (!this.bg) this.bg = this.paintBg();
    const now = performance.now();
    const dt = paused || !this.pfxLast ? 0 : Math.min(0.1, (now - this.pfxLast) / 1000);
    this.pfxLast = now;
    const k = dt * 60;
    // 멈칫: 앞 프레임 그림을 그대로 둔다 (화면만 — 계산은 계속 돌고, 풀리면 지금 상태로 이어진다)
    if (this.hold > 0 && !paused && this.bg) {
      this.hold -= Math.max(k, 0.5);
      return;
    }
    this.clock += k;
    const frame = this.clock;
    const still = m.freeze > 0 && !!m.cut; // 필살 컷인으로 멈춘 동안만 효과도 선다 (저스트 캐치의 짧은 멈춤에는 효과가 그대로 간다)
    if (!still) this.pfx.update(dt);
    c.save();
    if (this.shake > 0 && !still && !paused) {
      c.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
      this.shake *= Math.pow(0.85, k);
      if (this.shake < 0.5) this.shake = 0;
    }
    if (this.punch > 0.02 && !paused) {
      const s = 1 + 0.035 * this.punch;
      c.translate(this.punchAt[0], this.punchAt[1]);
      c.scale(s, s);
      c.translate(-this.punchAt[0], -this.punchAt[1]);
      this.punch *= Math.pow(0.86, k);
    } else if (!paused) this.punch = 0;
    c.drawImage(this.bg, 0, 0, this.W, this.H);
    this.drawGlow(m, frame);
    // 탈락했다가 외야로 다시 서는 선수: 순간이동한 자리에서 갑자기 불투명하게 나타나지 않게 천천히 보이게 한다
    for (const q of m.p) {
      const out = q.st === 'out';
      if (this.wasOut[q.i] && !out && q.slot === 3) this.appearAt.set(q.i, this.clock);
      this.wasOut[q.i] = out;
    }
    // 그림자 (탈락한 선수는 몸과 같이 90틱에 걸쳐 흐려진다)
    for (const q of m.p) {
      if (q.st === 'out' && q.outT >= 90) continue;
      const a = q.st === 'out' ? 0.3 * (1 - q.outT / 90) : this.appearK(q);
      this.shadow(q.x, q.y, 26, q.team, a);
    }
    const b = m.ball;
    if (b.mode !== 'held' && ballVisible(b)) this.shadow(b.x, b.y, 10, -1, Math.max(0.25, 1 - b.z / 300));
    // 먼 쪽부터
    const items: { y: number; draw: () => void }[] = [];
    for (const q of m.p) {
      if (q.st === 'out' && q.outT > 90) continue;
      items.push({ y: q.y, draw: () => this.player(m, q, frame) });
    }
    items.push({ y: b.mode === 'held' ? m.p[b.owner].y + 0.5 : b.y, draw: () => this.ball(m, frame) });
    items.sort((a, d) => a.y - d.y);
    for (const it of items) it.draw();
    this.pfx.draw(c, this.pfxAt, (it) => it !== this.flame && !it.stop);
    this.drawArtFx(still ? 0 : k);
    this.drawFx(k);
    c.restore();
    if (this.flashA > 0.02) {
      c.fillStyle = `rgba(255,255,255,${this.flashA.toFixed(3)})`;
      c.fillRect(0, 0, this.W, this.H);
      if (!paused) this.flashA *= Math.pow(0.8, k);
    } else this.flashA = 0;
    if (m.cut && !this.hideCut) this.cutin(m);
  }

  // ---------------------------------------------------------------- 배경

  private paintBg(): HTMLCanvasElement {
    const cv = document.createElement('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(this.W * dpr);
    cv.height = Math.round(this.H * dpr);
    const c = cv.getContext('2d')!;
    c.scale(dpr, dpr);
    const [, wallY] = this.proj(0, COURT.wallY0 - 30);
    // 배경 그림 (체육관 / 결승 요괴 경기장): 벽 · 관중석은 바닥선(wallY)에 맞춰 위로, 바닥은 그 아래를 채운다. 아직 못 불렀으면 코드 그림으로 그리고 오면 다시 칠한다
    const bgUrl = artUrl(this.arena ? 'bg-arena' : 'bg-gym');
    const pic = img(bgUrl);
    if (!pic && bgUrl) void loadImg(bgUrl).then((im) => { if (im) this.bg = null; });
    if (pic) {
      const hy = Math.round(pic.height * BG_HORIZON);
      // 벽 띠가 낮아도(가로 휴대폰 약 130px) 관중이 보이게: 관중석 윗줄(BG_STANDS)부터 바닥선까지를 띠 높이에 맞추고, 폭이 모자라면 좌우로 뒤집어 가며 잇는다
      const sy0 = Math.round(pic.height * BG_STANDS);
      const s = wallY / (hy - sy0);
      const dw = pic.width * s;
      for (let i = 0, x = (this.W - dw) / 2; x > -dw; i++, x -= dw) this.tile(c, pic, sy0, hy, x, dw, wallY, i % 2 === 1);
      for (let i = 1, x = (this.W + dw) / 2; x < this.W; i++, x += dw) this.tile(c, pic, sy0, hy, x, dw, wallY, i % 2 === 1);
      c.drawImage(pic, 0, hy, pic.width, pic.height - hy, 0, wallY - 1, this.W, this.H - wallY + 1);
    }
    // 벽 · 관중석
    const g = c.createLinearGradient(0, 0, 0, wallY);
    g.addColorStop(0, this.arena ? '#3A1A2A' : '#5A7FC0');
    g.addColorStop(1, this.arena ? '#6A2A3A' : '#9FC0E8');
    c.fillStyle = g;
    if (!pic) c.fillRect(0, 0, this.W, wallY + 2);
    // 관중 (줄마다 동그라미)
    const rows = pic ? 0 : 5;
    const rowH = (wallY - 10) / 6;
    const cols = ['#FFD34D', '#FF9AD5', '#7FD3FF', '#9BE27A', '#FFB347', '#D9C7FF', '#FFFFFF'];
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let r = 0; r < rows; r++) {
      const y = 10 + rowH * (r + 0.8);
      c.fillStyle = this.arena ? 'rgba(0,0,0,.25)' : 'rgba(42,26,16,.18)';
      c.fillRect(0, y + rowH * 0.35, this.W, rowH * 0.3);
      const step = Math.max(10, rowH * 0.9);
      for (let x = (r % 2) * step * 0.5; x < this.W + step; x += step) {
        if (rnd() < 0.12) continue;
        const col = this.arena ? (rnd() < 0.5 ? '#9A5A7A' : '#5A3A6A') : cols[Math.floor(rnd() * cols.length)];
        c.fillStyle = col;
        c.beginPath();
        c.arc(x + rnd() * 4, y, step * 0.36, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgba(42,26,16,.55)';
        c.fillRect(x - step * 0.12, y - step * 0.06, step * 0.06, step * 0.06);
        c.fillRect(x + step * 0.08, y - step * 0.06, step * 0.06, step * 0.06);
      }
    }
    // 현수막: 먼 쪽 벽 위(관중석 아래)에 걸면 뒷줄 선수 머리 · ▼ 표시와 겹친다. 경기 자리 아래(가까운 쪽 바닥, 버튼 사이)에
    // 자리가 있으면 거기에 코트 옆 광고판처럼 (바닥을 칠한 뒤), 없으면 예전처럼 먼 쪽 벽 위에 건다.
    const bw = Math.min(this.W * 0.5, 520 * this.S * 1.4);
    const bh = Math.max(rowH * 0.95, 22);
    const nearY = this.yBotPx + 10;
    const onFloor = nearY + bh <= this.H - 6;
    const banner = (by: number, h: number) => {
      c.fillStyle = this.arena ? '#2A1A2A' : '#FFF8E8';
      c.strokeStyle = INK;
      c.lineWidth = 3;
      const bx = this.W / 2 - bw / 2;
      c.beginPath();
      c.roundRect(bx, by, bw, h, 8);
      c.fill();
      c.stroke();
      c.fillStyle = this.arena ? '#FF7070' : INK;
      c.font = `${Math.round(h * 0.63)}px Jua, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(this.arena ? '👑 요괴 경기장 결승전 👑' : 'HAPPY WORLD 피구 대회', this.W / 2, by + h * 0.53);
    };
    if (!onFloor) banner(wallY - rowH * 1.1, rowH * 0.95);
    // 바닥 (나무)
    const fg = c.createLinearGradient(0, wallY, 0, this.H);
    fg.addColorStop(0, this.arena ? '#7A4A3A' : '#D9A45E');
    fg.addColorStop(1, this.arena ? '#9A5A3A' : '#E8B878');
    c.fillStyle = fg;
    if (!pic) c.fillRect(0, wallY, this.W, this.H - wallY);
    c.strokeStyle = 'rgba(120,70,30,.18)';
    c.lineWidth = 1;
    for (let x = COURT.mid - 1800; !pic && x < COURT.mid + 1800; x += 40) {
      const [x0, y0] = this.proj(x, COURT.wallY0 - 30);
      const [x1, y1] = this.proj(x, COURT.h + 400);
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      c.stroke();
    }
    // 코트 (두 칸) · 외야 띠
    const quad = (x0: number, y0: number, x1: number, y1: number) => {
      const a = this.proj(x0, y0);
      const b = this.proj(x1, y0);
      const d = this.proj(x1, y1);
      const e = this.proj(x0, y1);
      c.beginPath();
      c.moveTo(a[0], a[1]);
      c.lineTo(b[0], b[1]);
      c.lineTo(d[0], d[1]);
      c.lineTo(e[0], e[1]);
      c.closePath();
    };
    quad(COURT.wallX0 + 10, COURT.wallY0 + 6, COURT.wallX1 - 10, COURT.wallY1 - 10);
    c.fillStyle = 'rgba(255,248,232,.12)';
    c.fill();
    quad(0, 0, COURT.mid, COURT.h);
    c.fillStyle = this.arena ? 'rgba(80,120,255,.12)' : 'rgba(61,139,255,.16)';
    c.fill();
    quad(COURT.mid, 0, COURT.w, COURT.h);
    c.fillStyle = this.arena ? 'rgba(255,60,60,.14)' : 'rgba(255,77,109,.14)';
    c.fill();
    quad(0, 0, COURT.w, COURT.h);
    c.strokeStyle = '#FFFFFF';
    c.lineWidth = Math.max(2, 4 * this.S);
    c.stroke();
    const m0 = this.proj(COURT.mid, 0);
    const m1 = this.proj(COURT.mid, COURT.h);
    c.beginPath();
    c.moveTo(m0[0], m0[1]);
    c.lineTo(m1[0], m1[1]);
    c.stroke();
    // 가운데 원
    const [ccx, ccy, cf] = this.proj(COURT.mid, COURT.h / 2);
    c.beginPath();
    c.ellipse(ccx, ccy, 46 * cf, 28 * cf, 0, 0, Math.PI * 2);
    c.stroke();
    // 외야 줄 (점선)
    c.setLineDash([8, 8]);
    c.lineWidth = Math.max(1, 2 * this.S);
    c.strokeStyle = 'rgba(255,255,255,.55)';
    quad(-22, -22, COURT.w + 22, COURT.h + 22);
    c.stroke();
    c.setLineDash([]);
    if (onFloor) banner(nearY, bh);
    return cv;
  }

  /** 배경 그림의 벽 띠 한 장 (flip = 좌우 뒤집기 — 이웃 장과 이음매가 맞는다) */
  private tile(c: CanvasRenderingContext2D, pic: HTMLImageElement, sy0: number, sy1: number, x: number, dw: number, wallY: number, flip: boolean) {
    c.save();
    if (flip) { c.translate(x * 2 + dw, 0); c.scale(-1, 1); }
    c.drawImage(pic, 0, sy0, pic.width, sy1 - sy0, x - 0.5, 0, dw + 1, wallY);
    c.restore();
  }

  /** 탈락 → 외야로 다시 선 선수의 나타남 정도 (0~1, 화면 시계 20틱 동안) */
  private appearK(q: Player): number {
    const t0 = this.appearAt.get(q.i);
    if (t0 === undefined) return 1;
    const u = (this.clock - t0) / APPEAR_TICKS;
    if (u >= 1) { this.appearAt.delete(q.i); return 1; }
    return Math.max(0, u);
  }

  private shadow(x: number, y: number, r: number, team: number, a: number) {
    const c = this.ctx;
    const [sx, sy, f] = this.proj(x, y);
    c.fillStyle = `rgba(42,26,16,${0.28 * a})`;
    c.beginPath();
    c.ellipse(sx, sy, r * f, r * 0.42 * f, 0, 0, Math.PI * 2);
    c.fill();
    if (team >= 0) {
      c.strokeStyle = this.col(team);
      c.globalAlpha = 0.85 * a;
      c.lineWidth = Math.max(1.5, 3 * f);
      c.beginPath();
      c.ellipse(sx, sy, r * f, r * 0.42 * f, 0, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    }
  }

  /** 필살 걸음 · 점프 꼭대기: 발밑에 빛나는 원 */
  private drawGlow(m: Match, frame: number) {
    const c = this.ctx;
    for (const q of m.p) {
      if (m.ball.mode !== 'held' || m.ball.owner !== q.i) continue;
      const sp = specialNow(q);
      if (!sp || q.counter) continue;
      const [sx, sy, f] = this.proj(q.x, q.y);
      const pulse = 1 + 0.15 * Math.sin(frame * 0.8);
      const g = c.createRadialGradient(sx, sy, 2, sx, sy, 60 * f * pulse);
      g.addColorStop(0, 'rgba(255,255,200,.95)');
      g.addColorStop(0.5, 'rgba(255,211,77,.7)');
      g.addColorStop(1, 'rgba(255,211,77,0)');
      c.fillStyle = g;
      c.beginPath();
      c.ellipse(sx, sy, 60 * f * pulse, 26 * f * pulse, 0, 0, Math.PI * 2);
      c.fill();
    }
  }

  // ---------------------------------------------------------------- 선수

  private player(m: Match, q: Player, frame: number) {
    const c = this.ctx;
    const def = playerDef(q.id);
    const face = this.mirror ? -q.face : q.face;
    const [sx, sy, f] = this.proj(q.x, q.y, q.z);
    const H = 90 * BODY_K * f; // 서 있는 키 (그림만 크게 — 맞는 범위는 sim.ts 그대로)
    const appear = this.appearK(q);
    let alpha = appear;
    if (q.st === 'out') alpha = Math.max(0, 1 - q.outT / 90);
    if (q.st === 'down' && q.lock > 0 && Math.floor(frame) % 8 < 3) alpha *= 0.7;
    c.save();
    c.globalAlpha = alpha;
    let rot = 0;
    if (q.st === 'down' || q.st === 'out') rot = -face * Math.min(1.2, q.t * 0.12);
    if (q.st === 'skid') rot = -face * 0.25;
    const holding = m.ball.mode === 'held' && m.ball.owner === q.i;
    if (def.art === 'zodiac') {
      const sheet = img(sideUrl(q.id));
      let cell: number = SIDE.idle;
      let sy2 = 1;
      if (q.st === 'down' || q.st === 'out' || q.st === 'skid') cell = SIDE.hurt;
      else if (q.st === 'throw') cell = SIDE.attack;
      else if (q.catchT > 0) cell = SIDE.hang;
      else if (q.st === 'duck') { cell = SIDE.run[3]; sy2 = 0.62; }
      else if (q.z > 0) cell = q.vz > 0 ? SIDE.jumpUp : SIDE.jumpDown;
      else if (q.st === 'dash') cell = SIDE.run[Math.floor(q.t / 4) % 4];
      else if (q.st === 'walk') cell = SIDE.run[Math.floor(q.t / 7) % 4];
      if (sheet) {
        const k = H / 168;
        const w = SIDE_CELL * k;
        const h = SIDE_CELL * k * sy2;
        c.translate(sx, sy);
        c.rotate(rot);
        if (face < 0) c.scale(-1, 1);
        this.sprite(sheet, (cell % 5) * SIDE_CELL, Math.floor(cell / 5) * SIDE_CELL, SIDE_CELL, SIDE_CELL, -w / 2, -SIDE_FEET * k * sy2, w, h, q.team);
      } else {
        c.translate(sx, sy);
        c.rotate(rot);
        this.blob(H, def.emoji, q.team, sy2);
      }
    } else {
      const im = img(yokaiUrl(def.img!));
      // 동작 시트가 있으면 달리기 · 던지기 · 맞음은 cap 칸, 서기 · 받기 · 점프 · 숙이기는 act 칸으로 (없으면 원래 한 장 그림을 기울이고 눌러서)
      const cap = img(capUrl(q.id));
      let capCell = -1;
      if (cap) {
        if (q.st === 'down' || q.st === 'out' || q.st === 'skid') capCell = CAP.hurt;
        else if (q.st === 'throw') capCell = CAP.attack;
        else if (q.z <= 0 && q.catchT <= 0 && (q.st === 'dash' || q.st === 'walk')) capCell = CAP.run[Math.floor(q.t / (q.st === 'dash' ? 5 : 8)) % 2];
      }
      // 걷기는 걷기 시트 4칸 (없으면 위의 달리기 2칸을 천천히)
      const walk = q.st === 'walk' && q.z <= 0 && q.catchT <= 0 ? img(walkUrl(q.id)) : null;
      const act = img(actUrl(q.id));
      let actCell = -1;
      if (act && capCell < 0) actCell = q.catchT > 0 ? ACT.catch : q.st === 'duck' ? ACT.duck : q.z > 0 ? ACT.jump : ACT.stand;
      // 요괴 그림은 장마다 여백이 달라 보이는 크기가 제각각이었다 → 보이는 부분의 키를 십이지와 같은 H 로 맞춘다 (주인 2026-12-09: 모두 같은 크기)
      const b = im ? inkBox(im) : null;
      const k = b ? Math.min(H / b.h, (H * 1.2) / b.w) : 0; // 옆으로 퍼진 요괴는 폭 1.2H 까지
      let bob = 0;
      let sq = 1;
      if (q.st === 'walk' || q.st === 'dash') bob = Math.abs(Math.sin(q.t * (q.st === 'dash' ? 0.5 : 0.3))) * 6 * f;
      if (q.st === 'duck') sq = 0.62;
      if (q.st === 'throw' && capCell < 0 && actCell < 0) rot += face * 0.25;
      if (q.catchT > 0) sq = 1.08;
      if (capCell >= 0 || actCell >= 0) bob *= 0.5;
      c.translate(sx, sy - bob);
      c.rotate(rot);
      if (face > 0) c.scale(-1, 1);
      if (walk) {
        const ck = H / WALK.unit;
        this.sprite(walk, (Math.floor(q.t / 8) % WALK.frames) * WALK.w, 0, WALK.w, WALK.h, (-WALK.w / 2) * ck, -WALK.feet * ck, WALK.w * ck, WALK.h * ck, q.team);
      } else if (cap && capCell >= 0) {
        const ck = H / CAP.unit;
        this.sprite(cap, capCell * CAP.w, 0, CAP.w, CAP.h, (-CAP.w / 2) * ck, -CAP.feet * ck, CAP.w * ck, CAP.h * ck, q.team);
      } else if (act && actCell >= 0) {
        const ck = H / ACT.unit;
        this.sprite(act, actCell * ACT.w, 0, ACT.w, ACT.h, (-ACT.w / 2) * ck, -ACT.feet * ck, ACT.w * ck, ACT.h * ck, q.team);
      } else if (im && b) this.sprite(im, 0, 0, im.width, im.height, -(b.x + b.w / 2) * k, -(b.y + b.h) * k * sq, im.width * k, im.height * k * sq, q.team);
      else this.blob(H, '👹', q.team, sq);
    }
    c.restore();
    // 머리 위: 외야 표시 · 조종 화살표 · 필살 대기 (체력은 없다 — 한 번 맞으면 탈락)
    if (q.st === 'out') return;
    c.save();
    c.globalAlpha = appear;
    this.headMarks(m, q, frame, f, holding);
    c.restore();
  }

  /** 선수 그림 한 칸을 팀 색 테두리와 함께 그린다 (테두리 그림을 못 만들면 그림만) */
  private sprite(im: HTMLImageElement, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, team: number) {
    const c = this.ctx;
    const kx = dw / sw;
    // 화면에서 약 2.6px 두께 (그림 px 로 바꿔 정수로 — 원근으로 배율이 조금 달라도 같은 값이 나와 기억해 둔 그림을 다시 쓴다)
    const rim = rimmed(im, sx, sy, sw, sh, this.col(team), Math.max(2, Math.min(14, Math.round(2.6 / (kx || 1)))));
    if (!rim) { c.drawImage(im, sx, sy, sw, sh, dx, dy, dw, dh); return; }
    const t = (rim.width - sw) / 2;
    const ky = dh / sh;
    c.drawImage(rim, dx - t * kx, dy - t * ky, rim.width * kx, rim.height * ky);
  }

  /** 머리 위 표시 (외야 · 조종 화살표 · 필살 준비) */
  private headMarks(m: Match, q: Player, frame: number, f: number, holding: boolean) {
    const c = this.ctx;
    const [hx, hy] = this.proj(q.x, q.y, q.z + 16 + 90 * BODY_K);
    if (q.slot === 3) {
      c.fillStyle = this.col(q.team);
      c.font = `${Math.round(13 * f)}px Jua, sans-serif`;
      c.textAlign = 'center';
      c.strokeStyle = INK;
      c.lineWidth = 3;
      c.lineJoin = 'round';
      c.strokeText('외야', hx, hy + 4);
      c.fillText('외야', hx, hy + 4);
    }
    if (this.myTeam === q.team && m.ctrl[q.team] === q.i && m.human[q.team]) {
      const ay = hy - 8 * f - Math.abs(Math.sin(frame * 0.15)) * 5 * f;
      c.fillStyle = holding ? '#FFD34D' : this.col(q.team);
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(hx - 9 * f, ay - 12 * f);
      c.lineTo(hx + 9 * f, ay - 12 * f);
      c.lineTo(hx, ay);
      c.closePath();
      c.fill();
      c.stroke();
    }
    if (q.just > 0 && !q.counter && q.st !== 'out') {
      c.fillStyle = '#7FF3FF';
      c.strokeStyle = INK;
      c.lineWidth = 3;
      c.font = `${Math.round(14 * f)}px Jua, sans-serif`;
      c.textAlign = 'center';
      c.strokeText('반격 준비!', hx, hy - 24 * f);
      c.fillText('반격 준비!', hx, hy - 24 * f);
    }
    if (q.counter) {
      c.fillStyle = '#FF4D6D';
      c.font = `${Math.round(14 * f)}px Jua, sans-serif`;
      c.textAlign = 'center';
      c.strokeStyle = INK;
      c.lineWidth = 3;
      c.lineJoin = 'round';
      c.strokeText('필살 준비!', hx, hy - 24 * f);
      c.fillText('필살 준비!', hx, hy - 24 * f);
    }
  }

  /** 그림을 못 불렀을 때: 팀 색 동그라미 + 이모지 */
  private blob(H: number, emoji: string, team: number, sq: number) {
    const c = this.ctx;
    c.fillStyle = this.col(team);
    c.strokeStyle = INK;
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(0, -H * 0.45 * sq, H * 0.32, H * 0.45 * sq, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.font = `${Math.round(H * 0.42)}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(emoji, 0, -H * 0.6 * sq);
  }

  // ---------------------------------------------------------------- 공

  private ball(m: Match, frame: number) {
    const c = this.ctx;
    const b = m.ball;
    const f = b.fly;
    // 유성슛: 떨어질 자리 표시
    if (f?.kind === 'meteor' && !f.free) {
      const [mx, my, mf] = this.proj(f.tx, f.ty);
      const u = f.t / f.T;
      this.ctx.fillStyle = `rgba(255,77,109,${0.2 + 0.4 * Math.min(1, u)})`;
      this.ctx.beginPath(); this.ctx.ellipse(mx, my, 26 * mf, 10 * mf, 0, 0, Math.PI * 2); this.ctx.fill();
    }
    if (!ballVisible(b)) { this.trail.length = 0; this.stopFlame(); return; }
    let r = BALL_R;
    if (f?.kind === 'cannon') r = BALL_R * 1.55;
    if (f?.kind === 'grow' && !f.free) r = BALL_R * (1 + 0.9 * Math.min(1, f.t / f.T));
    if (f?.kind === 'pulse' && !f.free) r = BALL_R * (1 + 0.6 * Math.sin((f.t / f.T) * Math.PI * 6));
    const sp = f?.special;
    // 반격슛: 하늘색 잔상
    if (b.mode === 'fly' && f?.just && !sp) {
      for (let i = 1; i <= 3; i++) {
        const u = Math.max(0, (f.t - i * 1.5) / f.T);
        if (f.free || u <= 0) break;
        const g = flightPos(f, u);
        this.ballAt(g[0], g[1], g[2], r * (1 - i * 0.12), '#7FF3FF', 0.5 - i * 0.12, frame);
      }
    }
    // 필살 꼬리
    if (b.mode === 'fly' && sp) {
      // 화면 시계가 1틱 이상 갔을 때만 한 칸 (120Hz 화면에서 꼬리가 반 길이로 짧아지지 않게 · 멈춤 중엔 그대로)
      if (!this.trail.length || frame - this.trailAt >= 1) {
        this.trail.push({ x: b.x, y: b.y, z: b.z });
        this.trailAt = frame;
        if (this.trail.length > 12) this.trail.shift();
      }
      for (let i = 0; i < this.trail.length; i++) {
        const t = this.trail[i];
        const [tx, ty, tf] = this.proj(t.x, t.y, t.z);
        c.globalAlpha = (i / this.trail.length) * 0.55;
        c.fillStyle = sp.color;
        c.beginPath();
        c.arc(tx, ty, r * tf * (0.5 + i / this.trail.length), 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
      if (this.drawShotFx(m, sp.name, r)) this.stopFlame();
      else this.drawFlame(b.x, b.y, b.z, r);
      // 분신 · 연타: 가짜 공
      if (f && !f.free && (f.kind === 'decoy' || f.kind === 'rapid' || f.kind === 'split')) {
        const u = f.t / f.T;
        const ghosts = f.kind === 'rapid' ? [flightPos(f, Math.max(0, u - 0.07)), flightPos(f, Math.max(0, u - 0.14))] : [-1, 0, 1].filter((l) => l !== f.lane).map((l) => flightPos(f, u, l));
        for (const g of ghosts) this.ballAt(g[0], g[1], g[2], f.kind === 'rapid' ? BALL_R * 0.73 : r, sp.color, 0.85, frame);
      }
    } else { this.trail.length = 0; this.stopFlame(); }
    this.ballAt(b.x, b.y, b.z, r, sp?.color ?? (b.mode === 'fly' && f?.just ? '#7FF3FF' : null), 1, frame);
  }

  /** 필살슛 불꽃 꼬리: 공 자리에 머리, 날아온 쪽으로 꼬리 (주인 2026-12-08: 시안의 불꽃이 작다 → 공 지름의 약 4배, 길이는 선수 키 정도) */
  private drawFlame(x: number, y: number, z: number, r: number) {
    if (!this.flame) this.flame = this.pfx.play('fireball', x, y, { z, loop: true });
    const it = this.flame;
    if (!it) return;
    const t = this.trail;
    if (t.length >= 2) {
      const [ax, ay] = this.proj(t[0].x, t[0].y, t[0].z);
      const [bx, by] = this.proj(x, y, z);
      if (Math.hypot(bx - ax, by - ay) > 2) it.angle = Math.atan2(by - ay, bx - ax);
    }
    it.x = x; it.y = y; it.z = z;
    it.scale = (r / BALL_R) * 2.1;
    this.pfx.draw(this.ctx, this.pfxAt, (q) => q === it);
  }

  /** 필살슛마다 다른 꼬리 그림 (shotfx 시트): 공 자리에 머리, 날아온 쪽으로 꼬리. 그림을 못 불렀으면 false → 불꽃 꼬리 */
  private drawShotFx(m: Match, name: string, r: number): boolean {
    const im = img(artUrl('shotfx'));
    if (!im) return false;
    const b = m.ball;
    const c = this.ctx;
    const [bx, by, f] = this.proj(b.x, b.y, b.z);
    const t = this.trail;
    let ang = b.fly && this.proj(b.fly.tx, b.fly.ty)[0] < bx ? Math.PI : 0;
    if (t.length >= 2) {
      const [ax, ay] = this.proj(t[0].x, t[0].y, t[0].z);
      if (Math.hypot(bx - ax, by - ay) > 2) ang = Math.atan2(by - ay, bx - ax);
    }
    // 요괴 필살은 요괴 꼬리 시트에서 (못 불렀으면 예전처럼 공용 도깨비불 칸)
    const im2 = img(artUrl('shotfx2'));
    // 아직 안 불렀는데 요괴 필살이 나오면 지금 부른다 (오기 전까지는 공용 도깨비불 칸)
    if (!im2 && SHOT_FX2_OF.has(name)) void loadImg(artUrl('shotfx2'));
    const i2 = im2 ? SHOT_FX2_OF.get(name) : undefined;
    const sheet = i2 !== undefined && im2 ? im2 : im;
    const idx = i2 ?? SHOT_FX_OF.get(name) ?? SHOT_FX.yokai;
    const size = r * f * 9;
    c.save();
    c.translate(bx, by);
    c.rotate(ang);
    if (Math.cos(ang) < 0) c.scale(1, -1); // 왼쪽으로 날아갈 때 그림이 뒤집혀 보이지 않게
    c.drawImage(sheet, (idx % SHOT_FX.cols) * SHOT_FX.cell, Math.floor(idx / SHOT_FX.cols) * SHOT_FX.cell, SHOT_FX.cell, SHOT_FX.cell, -size * (SHOT_FX_LEAD.has(name) ? SHOT_FX.lead : SHOT_FX.head), -size / 2, size, size);
    c.restore();
    return true;
  }

  private stopFlame() {
    if (this.flame) { this.flame.stop = true; this.flame = null; }
  }

  private ballAt(x: number, y: number, z: number, r: number, glow: string | null, a: number, frame: number) {
    const c = this.ctx;
    const [bx, by, f] = this.proj(x, y, z);
    const R = r * f;
    c.globalAlpha = a;
    if (glow) {
      const g = c.createRadialGradient(bx, by, R * 0.5, bx, by, R * 2.4);
      g.addColorStop(0, glow);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(bx, by, R * 2.4, 0, Math.PI * 2);
      c.fill();
    }
    const pic = img(artUrl('ball'));
    if (pic) {
      // 공 그림 (테두리까지 그림 안에 있다 → 반지름을 조금 키워 코드 공과 같은 크기로)
      c.save();
      c.translate(bx, by);
      c.rotate(frame * 0.3);
      c.drawImage(pic, -R * 1.08, -R * 1.08, R * 2.16, R * 2.16);
      c.restore();
      c.globalAlpha = 1;
      return;
    }
    c.fillStyle = '#E8473A';
    c.strokeStyle = INK;
    c.lineWidth = Math.max(1.5, 2.5 * f);
    c.beginPath();
    c.arc(bx, by, R, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.strokeStyle = '#FFF8E8';
    c.lineWidth = Math.max(1, 2 * f);
    c.beginPath();
    const rot = frame * 0.3;
    c.ellipse(bx, by, R * 0.85, R * 0.35, rot, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,.6)';
    c.beginPath();
    c.arc(bx - R * 0.35, by - R * 0.35, R * 0.25, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- 효과

  private drawFx(k: number) {
    const c = this.ctx;
    for (const e of this.fx) e.t += k;
    this.fx = this.fx.filter((e) => e.t < e.life);
    for (const e of this.fx) {
      const k = e.t / e.life;
      const [x, y, f] = this.proj(e.x, e.y, e.z + (e.kind === 'num' || e.kind === 'text' ? k * 40 : 0));
      c.globalAlpha = 1 - k;
      if (e.kind === 'star') {
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 + e.t * 0.2;
          this.star(x + Math.cos(a) * 30 * f * (0.5 + k), y + Math.sin(a) * 14 * f * (0.5 + k), 7 * f);
        }
      } else if (e.kind === 'ring' || e.kind === 'catch') {
        c.strokeStyle = e.kind === 'ring' ? '#FFF8E8' : (e.color ?? '#FFF');
        c.lineWidth = 4 * f;
        c.beginPath();
        c.ellipse(x, y, (30 + k * 110) * f, (12 + k * 44) * f, 0, 0, Math.PI * 2);
        c.stroke();
      } else if (e.kind === 'dust') {
        c.fillStyle = 'rgba(255,248,232,.8)';
        for (let i = -1; i <= 1; i++) {
          c.beginPath();
          c.arc(x + i * 10 * f * (1 + k), y - 4 * f * k, 5 * f * (1 - k * 0.5), 0, Math.PI * 2);
          c.fill();
        }
      } else if (e.text) {
        c.font = `${Math.round((e.kind === 'num' ? 26 : 30) * f)}px Jua, sans-serif`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.lineWidth = 4;
        c.strokeStyle = INK;
        c.strokeText(e.text, x, y);
        c.fillStyle = e.color ?? '#FFF';
        c.fillText(e.text, x, y);
      }
    }
    c.globalAlpha = 1;
  }

  private star(x: number, y: number, r: number) {
    const c = this.ctx;
    c.fillStyle = '#FFE066';
    c.strokeStyle = INK;
    c.lineWidth = 1.5;
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const rr = i % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath();
    c.fill();
    c.stroke();
  }

  // ---------------------------------------------------------------- 컷인

  private cutin(m: Match) {
    const cut = m.cut!;
    const c = this.ctx;
    const q = m.p[cut.p];
    const def = playerDef(q.id);
    const k = 1 - m.freeze / cut.len; // 0 → 1
    const inK = Math.min(1, k * 5);
    const outK = k > 0.85 ? (k - 0.85) / 0.15 : 0;
    const bandH = Math.min(this.H * 0.5, 260);
    const cy = this.H / 2;
    const left = q.team === (this.myTeam < 0 ? 0 : this.myTeam);
    c.save();
    c.fillStyle = `rgba(42,26,16,${0.35 * (1 - outK)})`;
    c.fillRect(0, 0, this.W, this.H);
    const slide = (1 - inK) * this.W * (left ? -1 : 1) + outK * this.W * (left ? 1 : -1);
    c.translate(slide, 0);
    c.beginPath();
    c.moveTo(0, cy - bandH / 2 + 20);
    c.lineTo(this.W, cy - bandH / 2 - 20);
    c.lineTo(this.W, cy + bandH / 2 - 20);
    c.lineTo(0, cy + bandH / 2 + 20);
    c.closePath();
    c.fillStyle = cut.color;
    c.fill();
    c.lineWidth = 5;
    c.strokeStyle = INK;
    c.stroke();
    c.save();
    c.clip();
    // 집중선: 그림(검정 바탕 흰 선)을 'screen' 으로 얹어 띠 색 위에 흰 선만 남긴다. 못 불렀으면 코드 집중선
    c.strokeStyle = 'rgba(255,255,255,.65)';
    const ox = left ? this.W * 0.28 : this.W * 0.72;
    const lines = img(artUrl('cutin'));
    if (lines) {
      const s = Math.max(this.W / lines.width, (bandH + 60) / lines.height) * (1.12 + 0.03 * Math.sin(m.freeze * 0.5));
      c.save();
      c.translate(ox, cy);
      if (!left) c.scale(-1, 1);
      c.globalCompositeOperation = 'screen';
      c.globalAlpha = 0.7;
      c.drawImage(lines, -0.28 * lines.width * s, -0.5 * lines.height * s, lines.width * s, lines.height * s);
      c.restore();
    }
    for (let i = 0; !lines && i < 48; i++) {
      const a = (i / 48) * Math.PI * 2 + m.freeze * 0.02;
      c.lineWidth = 2 + (i % 3) * 2;
      c.beginPath();
      c.moveTo(ox + Math.cos(a) * 90, cy + Math.sin(a) * 60);
      c.lineTo(ox + Math.cos(a) * 1400, cy + Math.sin(a) * 1400);
      c.stroke();
    }
    // 얼굴 (십이지 = 얼굴 그림, 요괴 = 몸 그림)
    const face = def.art === 'zodiac' ? img(faceUrl(q.id)) : img(yokaiUrl(def.img!));
    const fs = bandH * 1.05;
    if (face) {
      c.save();
      c.translate(ox, cy);
      if ((def.art === 'zodiac' && !left) || (def.art === 'yokai' && left)) c.scale(-1, 1);
      c.drawImage(face, -fs / 2, -fs / 2, fs, fs);
      c.restore();
    }
    c.restore();
    // 기술 이름
    const tx = left ? this.W * 0.66 : this.W * 0.34;
    // 글자 가운데가 0.66W(또는 0.34W)라 쓸 수 있는 반쪽 폭은 0.34W — 처음 커지는 1.15배까지 넣어 화면 밖으로 안 나가게
    const size = Math.min(72, (this.W * 0.6) / (cut.name.length + 1) / 1.15);
    c.font = `${Math.round(size)}px Jua, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = 8;
    c.strokeStyle = INK;
    c.lineJoin = 'round';
    const scale = 1 + Math.max(0, 0.4 - k) * 0.375;
    c.save();
    c.translate(tx, cy);
    c.scale(scale, scale);
    c.strokeText(cut.name + '!', 0, 0);
    c.fillStyle = '#FFFFFF';
    c.fillText(cut.name + '!', 0, 0);
    c.font = `${Math.round(size * 0.4)}px Jua, sans-serif`;
    c.lineWidth = 5;
    c.strokeText(def.name, 0, size * 0.85);
    c.fillStyle = '#FFE066';
    c.fillText(def.name, 0, size * 0.85);
    c.restore();
    c.restore();
  }
}
