/**
 * 5단계 꾸미기 (PRD 7 · 8장): 방에 놓인 가구 그리기 · 벽지 · 바닥 · 창문(커튼) 무늬 · 꾸미기 모드.
 * 가구 그림은 4단계 SpriteCook 그림(public/art/world/furniture-*) — 선물 가구(발바닥 러그 · 털실 바구니)는 코드 그림.
 * 벽지 · 바닥 · 커튼은 그림을 새로 그리지 않고 CSS 색 · 무늬로 (style.css 의 [data-wall] · [data-floor] · [data-window]).
 * 꾸미기 모드: 방이 격자로 바뀌고, 아래 띠의 가구를 끌어다 놓기 · 놓인 가구를 끌어 옮기기 · 아래 띠로 끌어 치우기,
 * 벽지 · 바닥 · 창문 고르기(없는 것은 그 자리에서 엽전으로 사기) → [저장] 을 누르면 서버 nyang_place 가 확인하고 저장한다.
 */
import { ATTIC_BLOCKED, BLOCKED, CONST, FURNITURE_NAME, FURNITURE_OF, SEED_NAME, SHOP_ITEM, STYLES, VASE_FLOWERS, type Furniture, type RoomStyle } from '../data/balance';
import type { WorldArt } from '../data/world.gen';
import { atticItems, itemCount, layoutItems, layoutStyle, ownsFurniture, ownsStyle, type Placed } from '../game/rules';
import { errorText } from '../net/api';
import { artImg, ratioOf } from './art';
import { ATTIC_ART } from './attic';
import type { Spot2 } from './cat';
import { buzz, esc, josa, sfx, toast } from './common';
import type { FurnView, RoomCtx } from './ctx';
import { boxFront, cup, cushion, sideTable } from './props';
import { FURN_PROFILE } from '../data/furn-profile.gen';
import { ART_TOL, MIN_POCKET, artClashes, type ArtShape, cellAt, checkReach, footRect, type ReachResult } from './furn-geo';
import type { Rect } from './path';

// ---------- 가구 그림 ----------

const rugSvg = `<svg viewBox="0 0 120 50" aria-hidden="true"><ellipse cx="60" cy="25" rx="56" ry="21" fill="#F7C1A8" stroke="var(--outline)" stroke-width="4"/>
  <ellipse cx="60" cy="25" rx="44" ry="14" fill="none" stroke="#FFF8E8" stroke-width="3" stroke-dasharray="6 5"/>
  <g fill="var(--pink)" stroke="var(--outline)" stroke-width="2"><ellipse cx="60" cy="29" rx="9" ry="6"/><circle cx="48" cy="20" r="3.6"/><circle cx="55" cy="16" r="3.6"/><circle cx="65" cy="16" r="3.6"/><circle cx="72" cy="20" r="3.6"/></g></svg>`;
const basketSvg = `<svg viewBox="0 0 100 80" aria-hidden="true"><g stroke="var(--outline)" stroke-width="4" stroke-linejoin="round">
  <circle cx="38" cy="30" r="15" fill="var(--pink)"/><circle cx="62" cy="28" r="14" fill="#9CC7F2"/><circle cx="50" cy="22" r="13" fill="var(--primary)"/>
  <path d="M8 34 H92 L82 76 H18 Z" fill="#D9A05B"/></g>
  <path d="M14 46 H86 M17 58 H83 M20 68 H80" stroke="#9A6A3A" stroke-width="3"/><path d="M8 34 H92" stroke="var(--outline)" stroke-width="5"/></svg>`;
const pillowSvg = `<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M10 30 Q30 6 66 14 L90 4 L84 30 L90 56 L66 46 Q30 54 10 30 Z" fill="#9CC7F2" stroke="var(--outline)" stroke-width="4" stroke-linejoin="round"/><circle cx="28" cy="26" r="4" fill="var(--outline)"/></svg>`;

/** 가구 → 그림 (없으면 코드 그림) · 방 너비에 대한 그림 너비 */
const ART: Record<string, { art: WorldArt | null; svg: string; w: number; ratio?: number }> = {
  desk: { art: 'furniture-desk', svg: sideTable, w: 0.22 },
  // 잠든 고양이가 안에 쏙 들어가는 크기 (0.27 이면 고양이가 방석을 다 가렸다)
  cushion: { art: 'furniture-cushion', svg: cushion, w: 0.3 },
  box: { art: 'objects-box', svg: boxFront, w: 0.24 },
  vase: { art: 'furniture-vase', svg: '🏺', w: 0.11 },
  scratcher: { art: 'furniture-scratcher', svg: '🪵', w: 0.15 },
  hideaway: { art: 'furniture-hideaway', svg: '🏠', w: 0.28 },
  cat_tower: { art: 'furniture-cat-tower', svg: '🗼', w: 0.35 },
  moon_lamp: { art: 'furniture-moon-lamp', svg: '🌕', w: 0.15 },
  paw_rug: { art: null, svg: rugSvg, w: 0.3, ratio: 50 / 120 },
  // 고양이가 올라가 자는 크기 (0.15 이면 잠든 고양이(≈0.22)에 통째로 가려졌다)
  fish_pillow: { art: 'objects-fish-toy', svg: pillowSvg, w: 0.2 },
  yarn_basket: { art: null, svg: basketSvg, w: 0.2, ratio: 0.8 },
  zodiac_shelf: { art: 'furniture-zodiac-shelf', svg: '🧸', w: 0.26 },
  ...ATTIC_ART,
};
export const furnRatio = (id: string) => ART[id]?.ratio ?? (ART[id]?.art ? ratioOf(ART[id].art!) : 1);
export const furnArt = (id: string, cls = 'art') => (ART[id]?.art ? artImg(ART[id].art!, ART[id].svg, cls) : ART[id]?.svg ?? '🎁');

/** 꽃병의 꽃 (수확한 꽃 그림의 윗부분만) */
const vaseFlower = (flower: string | undefined) =>
  flower ? `<span class="vase-flower vf-${flower}">${artImg(`plants-${flower}-3` as WorldArt, '', 'art')}</span>` : '';

export { cellAt };
/** 가구 그림 너비 (방 너비 비율, 바닥 가구 — 원근 전) */
export const furnWidth = (id: string) => ART[id]?.w ?? 0.2;
/** 가구 그림 모양 (그림 겹침 검사): 너비 · 높이/너비 · 가로 윤곽 (scripts/furn-profile.py) */
export const furnShape = (id: string): ArtShape => ({ w: furnWidth(id), ratio: furnRatio(id), prof: ART[id]?.art ? FURN_PROFILE[ART[id].art!] : undefined });
/** 뒤집으면 어색한 가구 (십이지 인형 순서가 거꾸로 된다) — 꾸미기에서 ↔ 단추를 내지 않는다 */
export const NO_FLIP: ReadonlySet<string> = new Set(['zodiac_shelf']);

/** 바닥 가구가 바닥에서 차지하는 자리 (길 찾기의 막힌 네모, furn-geo.ts 의 footRect) — 러그 · 벽 가구 · 치운 상자는 없음 */
export function furnFoot(v: FurnView): import('./path').Rect | null {
  if (v.el.classList.contains('away') || !ART[v.id]) return null;
  return footRect(v.f, v.at, ART[v.id].w);
}

export interface Geo {
  W: number;
  H: number;
  toScreen(p: Spot2): { x: number; y: number };
  floor: { left: number; top: number; width: number; height: number };
  wallH: number;
}
/** 벽 격자: 벽 높이의 6% ~ 90% 를 두 줄로 */
const wallCell = (g: Geo, x: number, y: number) => ({
  left: (x * g.W) / CONST.wall_cols,
  top: g.wallH * (0.06 + y * 0.42),
  width: g.W / CONST.wall_cols,
  height: g.wallH * 0.42,
});
const floorCell = (g: Geo, x: number, y: number) => ({
  left: g.floor.left + (x / CONST.grid_cols) * g.floor.width,
  top: g.floor.top + (y / CONST.grid_rows) * g.floor.height,
  width: g.floor.width / CONST.grid_cols,
  height: g.floor.height / CONST.grid_rows,
});

/** 방에 놓인 가구 (el 을 만들고 자리를 잡는다) */
export class Furnishing {
  views: FurnView[] = [];
  private key = '';
  constructor(private room: HTMLElement) {}

  /** 배치가 바뀌었으면 그림을 다시 만든다 */
  sync(items: Placed[], vase: string | undefined, force = false): boolean {
    const key = JSON.stringify([items, vase]);
    if (key === this.key && !force) return false;
    this.key = key;
    const old = new Map(this.views.map((v) => [v.id, v]));
    this.views = [];
    for (const it of items) {
      const f = FURNITURE_OF[it.id];
      if (!f) continue;
      let v = old.get(it.id);
      old.delete(it.id);
      if (!v) {
        const el = document.createElement('div');
        el.className = `prop furn furn-${f.id} use-${f.use}`;
        el.dataset.furn = f.id;
        el.innerHTML = `<div class="pic">${furnArt(f.id)}</div>${f.id === 'desk' ? `<span class="cup">${artImg('objects-mug', cup)}</span>` : ''}${f.id === 'hideaway' ? '<span class="peek"><i></i><i></i></span>' : ''}`;
        this.room.append(el);
        v = { id: f.id, f, el, at: { x: 0, y: 0 } };
        if (f.use === 'box') {
          // 상자 안 고양이: 그림 전체(el)는 고양이 뒤, 앞판만 오린 같은 그림(front)은 고양이 앞 (놀이 상자 play.ts 와 같은 방식)
          const fr = document.createElement('div');
          fr.className = `prop furn-front furn-front-${f.id}`;
          fr.innerHTML = `<div class="pic">${furnArt(f.id)}</div>`;
          this.room.append(fr);
          v.front = fr;
        }
      }
      v.at = f.kind === 'floor' ? cellAt(f, it.x, it.y) : { x: it.x, y: it.y };
      // 좌우 뒤집기 (136): 그림만 거울로 (.mirror .pic), 고양이 자리는 behavior.ts 가 v.flip 으로 뒤집는다
      v.flip = !!it.flip;
      v.el.classList.toggle('mirror', v.flip);
      v.front?.classList.toggle('mirror', v.flip);
      (v as FurnView & { cell?: Placed }).el.dataset.x = String(it.x);
      v.el.dataset.y = String(it.y);
      if (f.id === 'vase') {
        const cur = v.el.querySelector('.vase-flower');
        if (cur?.getAttribute('data-f') !== (vase ?? '')) {
          cur?.remove();
          v.el.insertAdjacentHTML('beforeend', vaseFlower(vase));
          v.el.querySelector('.vase-flower')?.setAttribute('data-f', vase ?? '');
        }
      }
      this.views.push(v);
    }
    for (const v of old.values()) v.el.remove(), v.front?.remove();
    return true;
  }

  layout(g: Geo) {
    for (const v of this.views) {
      const a = ART[v.id];
      const ratio = furnRatio(v.id);
      const x = Number(v.el.dataset.x);
      const y = Number(v.el.dataset.y);
      if (v.f.kind === 'wall') {
        const c0 = wallCell(g, x, y);
        const w = c0.width * v.f.w * 0.96;
        const bottom = c0.top + c0.height * v.f.h;
        v.el.style.width = `${w}px`;
        v.el.style.height = `${w * ratio}px`;
        v.el.style.transform = `translate(${c0.left + (c0.width * v.f.w - w) / 2}px, ${bottom - w * ratio}px)`;
        v.el.style.zIndex = '3';
        continue;
      }
      const s = g.toScreen(v.at);
      const w = g.W * a.w * (0.9 + 0.2 * v.at.y);
      v.el.style.width = `${w}px`;
      v.el.style.height = `${w * ratio}px`;
      v.el.style.transform = `translate(${s.x - w / 2}px, ${s.y - w * ratio}px)`;
      if (v.front) {
        v.front.style.width = v.el.style.width;
        v.front.style.height = v.el.style.height;
        v.front.style.transform = v.el.style.transform;
      }
      // 러그는 늘 바닥에 깔린다 (고양이 · 물건 아래)
      v.el.style.zIndex = v.f.use === 'rug' ? '1' : String(Math.round(s.y));
    }
  }
}

// ---------- 벽지 · 바닥 · 창문 ----------

export function applyStyles(room: HTMLElement, l: { wall?: string; floor?: string; window?: string }) {
  room.dataset.wall = l.wall ?? 'wall_cream';
  room.dataset.floor = l.floor ?? 'floor_wood';
  room.dataset.window = l.window ?? 'window_basic';
}
/** 무늬 견본 (꾸미기 띠) */
const swatch = (st: RoomStyle) => `<span class="swatch sw-${st.id}"></span>`;

// ---------- 꽃병 ----------

/** 꽃병 누르기: 해바라기 · 장미 꽂기 / 빼기 (꾸미기 밖에서도) */
/** 꽃병 요청 중 (연타 막기) */
let vasing = false;
export function chooseVase(ctx: RoomCtx) {
  if (vasing) return;
  const s = ctx.state();
  const cur = s.profile.layout.vase;
  const dim = document.createElement('div');
  dim.className = 'dim';
  dim.innerHTML = `<div class="summary panel vase-pick" role="dialog" aria-label="꽃병">
    <h3>🏺 꽃병에 꽃 꽂기</h3><p class="away">수확한 꽃을 하나 꽂아요. 시들지 않아요</p>
    <div class="choices three">${VASE_FLOWERS.map((f) => {
      const n = itemCount(s.profile, `plant:${f}`);
      return `<button class="btn choice ${n ? '' : 'locked'}" type="button" ${n ? `data-flower="${f}"` : 'disabled'}><span class="cico">${artImg(`plants-${f}-3` as WorldArt, '🌼', 'art')}</span><b>${SEED_NAME[f]}</b><small>${n}송이</small></button>`;
    }).join('')}
    ${cur ? '<button class="btn choice" type="button" data-flower=""><span class="cico">🫗</span><b>빼기</b><small>꽃은 사라져요</small></button>' : ''}</div>
    <button class="btn wide" type="button" data-close>닫기</button></div>`;
  document.body.append(dim);
  dim.addEventListener('click', async (e) => {
    const el = e.target as HTMLElement;
    if (el === dim || el.closest('[data-close]')) return dim.remove();
    const b = el.closest<HTMLElement>('[data-flower]');
    if (!b || vasing) return;
    vasing = true;
    dim.remove();
    try {
      ctx.apply(await ctx.api.vase(b.dataset.flower ?? ''));
      sfx(b.dataset.flower ? 'nyangGift' : 'click');
      buzz(15);
      if (b.dataset.flower) toast(`꽃병에 ${SEED_NAME[b.dataset.flower as 'rose']}를 꽂았어요`);
    } catch (er) {
      toast(errorText(er));
    } finally {
      vasing = false;
    }
  });
}

// ---------- 꾸미기 모드 ----------

export interface DecoHost {
  ctx: RoomCtx;
  /** 꾸밀 방: 거실(가구 · 벽지 · 바닥 · 창문) · 다락방(가구만) */
  where: 'living' | 'attic';
  room: HTMLElement;
  stage: HTMLElement;
  furnish: Furnishing;
  geo(): Geo;
  /** 거실의 그릇 줄 · 화장실 발자리 (닿기 검사 — 다락방이면 null) */
  care?(): { bowls: Rect[]; litter: Rect } | null;
  /** 꾸미기 중 (가구 · 무늬를 미리 보여 준다) / 끝 (state 대로 다시 그린다) */
  preview(items: Placed[], styles: { wall: string; floor: string; window: string }): void;
  done(): void;
}

type Tab = 'furn' | 'wall' | 'floor' | 'window';

/** 고양이가 쓰러 가는 가구 (닿기 검사) — 러그(위를 걷는다) · 스탠드(장식)는 빼고 */
const USED = new Set(['bed', 'box', 'desk', 'vase', 'scratch', 'hide', 'tower', 'wheel', 'watch', 'shelf']);
/** 꼭 닿아야 하는 곳: 거실 문 앞(room.ts 마중의 DOOR 첫 자리) · 다락방에 올라와 모이는 자리(attic.ts ARRIVE 첫 자리) */
const DOOR_SPOT: Spot2 = { x: 0.86, y: 0.06 };
const ATTIC_ARRIVE: Spot2 = { x: 0.5, y: 0.86 };

/** 꾸미기 배치 확인 (그림 겹침 · 고양이 닿기) — 순수 계산은 furn-geo.ts */
export function decoIssues(items: Placed[], attic: boolean, care: { bowls: Rect[]; litter: Rect } | null) {
  const clash = artClashes(items, (id) => FURNITURE_OF[id], furnShape, ART_TOL);
  const feet = items
    .map((it) => {
      const f = FURNITURE_OF[it.id];
      return { id: it.id, f, foot: f ? footRect(f, cellAt(f, it.x, it.y), furnWidth(it.id)) : null };
    })
    .filter((e): e is { id: string; f: Furniture; foot: Rect } => !!e.foot);
  const reach: ReachResult = checkReach({
    blocked: feet.map((e) => e.foot),
    furn: feet.filter((e) => USED.has(e.f.use)),
    care: attic ? undefined : care ?? undefined,
    anchors: [attic ? ATTIC_ARRIVE : DOOR_SPOT],
    minPocket: MIN_POCKET,
  });
  return { clash, reach };
}

export function openDeco(h: DecoHost) {
  const { ctx, room } = h;
  const s0 = ctx.state();
  const attic = h.where === 'attic';
  const blocked = attic ? ATTIC_BLOCKED : BLOCKED;
  let items: Placed[] = (attic ? atticItems(s0.profile) : layoutItems(s0.profile)).map((i) => ({ ...i }));
  /** 다른 방에 놓인 가구 (끌어 오면 이 방으로 옮겨진다 — 저장하면 서버가 그 방 배치에서 뺀다) */
  const elsewhere = new Set((attic ? layoutItems(s0.profile) : atticItems(s0.profile)).map((i) => i.id));
  const styles = { wall: layoutStyle(s0.profile, 'wall'), floor: layoutStyle(s0.profile, 'floor'), window: layoutStyle(s0.profile, 'window') };
  let tab: Tab = 'furn';
  let armed = '';
  let saving = false;
  /** 고른 가구 (↔ 뒤집기 단추) */
  let sel = '';
  /** 고양이가 못 가는 곳이 있다고 한 번 알렸다 (한 번 더 누르면 저장) */
  let warned = false;
  let issues = decoIssues(items, attic, h.care?.() ?? null);
  let offRoom = () => {};
  ctx.setBusy(true);
  room.classList.add('deco');
  sfx('click');
  const grid = document.createElement('div');
  grid.className = 'deco-grid';
  room.append(grid);
  const flipBtn = document.createElement('button');
  flipBtn.type = 'button';
  flipBtn.className = 'btn iconbtn deco-flip hidden';
  flipBtn.setAttribute('aria-label', '좌우 뒤집기');
  flipBtn.textContent = '↔';
  room.append(flipBtn);
  const bar = document.createElement('div');
  bar.className = 'deco-bar';
  bar.innerHTML = `<button class="btn small" type="button" data-cancel>✕ 취소</button><b>${attic ? '🪜 다락방 꾸미기' : '🛋️ 꾸미기'}</b><button class="btn small primary" type="button" data-save>✓ 저장</button>`;
  h.stage.append(bar);
  const tray = ctx.tray(`<div class="deco-tray"><div class="deco-tabs">
      <button type="button" data-tab="furn">가구</button>${attic ? '' : '<button type="button" data-tab="wall">벽지</button><button type="button" data-tab="floor">바닥</button><button type="button" data-tab="window">창문</button>'}</div>
    <div class="deco-list"></div><p class="deco-hint"></p></div>`);
  const list = tray.querySelector<HTMLElement>('.deco-list')!;
  const hint = tray.querySelector<HTMLElement>('.deco-hint')!;

  const owned = () => {
    const p = ctx.state().profile;
    return Object.keys(FURNITURE_OF).filter((id) => ownsFurniture(p, id));
  };
  function paintGrid() {
    const g = h.geo();
    const used = new Set<string>();
    for (const it of items) {
      const f = FURNITURE_OF[it.id];
      for (let dx = 0; dx < f.w; dx++) for (let dy = 0; dy < f.h; dy++) used.add(`${f.kind === 'wall' ? 'w' : 'f'}${it.x + dx}_${it.y + dy}`);
    }
    const cells: string[] = [];
    for (let y = 0; y < CONST.grid_rows; y++)
      for (let x = 0; x < CONST.grid_cols; x++) {
        const c = floorCell(g, x, y);
        const k = `f${x}_${y}`;
        cells.push(`<i class="${blocked.includes(k) ? 'blk' : used.has(k) ? 'use' : ''}" data-c="${k}" style="left:${c.left}px;top:${c.top}px;width:${c.width}px;height:${c.height}px"></i>`);
      }
    for (let y = 0; y < CONST.wall_rows; y++)
      for (let x = 0; x < CONST.wall_cols; x++) {
        const k = `w${x}_${y}`;
        if (blocked.includes(k)) continue;
        const c = wallCell(g, x, y);
        cells.push(`<i class="wall ${used.has(k) ? 'use' : ''}" data-c="${k}" style="left:${c.left}px;top:${c.top}px;width:${c.width}px;height:${c.height}px"></i>`);
      }
    // 그림이 옆 가구와 겹친 가구의 칸 (빨강) · 고양이가 들어갈 수 없는 빈 바닥 (빨간 빗금)
    const bad = new Set<string>();
    for (const it of items) {
      if (!issues.clash.has(it.id)) continue;
      const f = FURNITURE_OF[it.id];
      for (let dx = 0; dx < f.w; dx++) for (let dy = 0; dy < f.h; dy++) bad.add(`${f.kind === 'wall' ? 'w' : 'f'}${it.x + dx}_${it.y + dy}`);
    }
    const pg = issues.reach.grid;
    const pw = g.floor.width / pg.cols;
    const ph = (g.floor.height * pg.ymax) / pg.rows;
    for (const cellsOf of issues.reach.pockets)
      for (const c of cellsOf)
        cells.push(`<b class="pocket" style="left:${g.floor.left + (c % pg.cols) * pw}px;top:${g.floor.top + Math.floor(c / pg.cols) * ph}px;width:${pw + 0.5}px;height:${ph + 0.5}px"></b>`);
    grid.innerHTML = cells.join('');
    for (const k of bad) grid.querySelector(`[data-c="${k}"]`)?.classList.add('no');
    placeFlip();
  }
  /** 겹침 · 닿기 표시: 가구 테두리 (빨강 = 그림 겹침, 주황 = 고양이가 쓰러 못 감) · 아래 안내 글 · 저장 단추 */
  function paintIssues() {
    const { clash, reach } = issues;
    for (const v of h.furnish.views) {
      v.el.classList.toggle('clash', clash.has(v.id));
      v.el.classList.toggle('unreach', !clash.has(v.id) && reach.furn.includes(v.id));
      v.el.classList.toggle('sel', v.id === sel);
    }
    const msg = issueText();
    hint.classList.toggle('warn', !!msg);
    if (msg && tab === 'furn') hint.textContent = msg;
    bar.querySelector('[data-save]')?.classList.toggle('warn', !!msg);
  }
  function issueText(): string {
    const { clash, reach } = issues;
    if (clash.size) return '⚠ 빨간 가구는 옆 가구와 그림이 겹쳐요 — 한 칸 더 띄워 놓아요';
    if (reach.bowls || reach.litter) return `⚠ 고양이가 ${reach.bowls ? '밥 자리' : '화장실'}에 못 가요 — 길을 막은 가구를 옮겨요`;
    if (reach.furn.length) return '⚠ 주황 가구는 고양이가 쓰러 갈 수 없어요 (둘레가 막혔어요)';
    if (reach.pockets.length) return '⚠ 빨간 바닥은 가구에 갇혀 고양이가 못 가요';
    if (reach.anchor) return attic ? '⚠ 다락방 앞쪽이 막혀 고양이가 올라올 자리가 없어요' : '⚠ 문 앞이 막혀 고양이가 마중을 못 나가요';
    return '';
  }
  /** ↔ 단추: 고른 가구 그림 위 가운데 (뒤집을 수 없는 가구 · 고르지 않았으면 숨김) */
  function placeFlip() {
    const v = sel && !NO_FLIP.has(sel) ? h.furnish.views.find((x) => x.id === sel) : undefined;
    flipBtn.classList.toggle('hidden', !v);
    if (!v) return;
    const r = v.el.getBoundingClientRect();
    const r0 = room.getBoundingClientRect();
    const x = Math.max(4, Math.min(r0.width - 48, r.left - r0.left + r.width / 2 - 22));
    const y = Math.max(4, r.top - r0.top - 50);
    flipBtn.style.transform = `translate(${x}px, ${y}px)`;
  }
  flipBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  flipBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const it = items.find((i) => i.id === sel);
    if (!it) return;
    if (it.flip) delete it.flip;
    else it.flip = true;
    sfx('toggle');
    buzz(8);
    refresh();
  });
  function paintTray() {
    for (const b of tray.querySelectorAll<HTMLElement>('[data-tab]')) b.classList.toggle('sel', b.dataset.tab === tab);
    const p = ctx.state().profile;
    if (tab === 'furn') {
      const mine = owned();
      list.innerHTML = mine
        .map((id) => {
          const on = items.some((i) => i.id === id);
          const away = !on && elsewhere.has(id);
          return `<div class="dcard ${on ? 'on' : ''} ${away ? 'away' : ''}" data-f="${id}"><div class="dico">${furnArt(id)}</div><small>${esc(FURNITURE_NAME[id] ?? (id === 'box' ? '상자' : id))}</small>${on ? '<em>놓음</em>' : away ? `<em class="where">${attic ? '거실' : '다락방'}</em>` : ''}</div>`;
        })
        .join('') + (mine.length < Object.keys(FURNITURE_OF).length ? '<div class="dcard shopcard" data-shop="furniture"><div class="dico">🛒</div><small>가구 사기</small></div>' : '');
      hint.textContent = [...elsewhere].some((id) => !items.some((i) => i.id === id))
        ? `가구를 끌어다 놓아요 · ${attic ? '거실' : '다락방'}에 있는 가구를 놓으면 이쪽으로 옮겨져요`
        : '가구를 끌어다 놓아요 · 놓인 가구를 누르면 ↔ 로 좌우 뒤집기 · 아래로 끌어 오면 치워요';
    } else {
      list.innerHTML = STYLES.filter((x) => x.kind === tab)
        .map((st) => {
          const own = ownsStyle(p, st.id);
          const sel = styles[st.kind] === st.id;
          return `<div class="dcard style ${sel ? 'sel' : ''} ${own ? '' : 'lock'}" data-style="${st.id}">${swatch(st)}<small>${esc(st.name)}</small>${
            own ? (sel ? '<em>고름</em>' : '') : `<em class="price">${armed === st.id ? '한 번 더!' : `<i class="coin-ico"></i>${st.price.toLocaleString('ko-KR')}`}</em>`
          }</div>`;
        })
        .join('');
      hint.textContent = '눌러서 바꿔 봐요 · 없는 것은 두 번 눌러 엽전으로 사요';
    }
  }
  const refresh = () => {
    issues = decoIssues(items, attic, h.care?.() ?? null);
    warned = false;
    if (sel && !items.some((i) => i.id === sel)) sel = '';
    h.preview(items, styles);
    paintGrid();
    paintTray();
    paintIssues();
  };
  refresh();
  const ro = new ResizeObserver(() => paintGrid());
  ro.observe(room);

  function close(save: boolean) {
    if (saving) return;
    if (!save) return finish();
    // 그림이 겹친 가구 · 밥 자리 · 화장실에 못 가는 배치는 저장하지 않는다. 그 밖에 못 가는 곳은 한 번 알리고, 한 번 더 누르면 저장
    const { clash, reach } = issues;
    if (clash.size || reach.bowls || reach.litter) {
      sfx('click', { rate: 0.7 });
      buzz(15);
      paintIssues();
      return toast(clash.size ? '빨간 가구가 옆 가구와 겹쳐요 — 옮긴 뒤 저장해요' : `고양이가 ${reach.bowls ? '밥 자리' : '화장실'}에 못 가요 — 가구를 옮겨요`, 2400);
    }
    if (issueText() && !warned) {
      warned = true;
      sfx('click');
      return toast('고양이가 못 가는 곳이 있어요 — 그래도 저장하려면 ✓ 를 한 번 더', 2600);
    }
    saving = true;
    const out = items.map((i) => (i.flip ? { id: i.id, x: i.x, y: i.y, flip: true } : { id: i.id, x: i.x, y: i.y }));
    void (attic ? ctx.api.placeAttic({ items: out }) : ctx.api.place({ items: out, ...styles }))
      .then((r) => {
        ctx.apply(r);
        sfx('nyangGift');
        buzz([10, 30, 10]);
        toast(attic ? '다락방을 꾸몄어요!' : '방을 꾸몄어요!');
        finish();
      })
      .catch((e) => {
        toast(errorText(e));
        saving = false;
      });
  }
  /** 꾸미기가 끝났는지 · 진행 중인 끌기 정리 (끌던 손가락이 남아 있어도 창 전체 리스너를 푼다) */
  let closed = false;
  let dragStop: (() => void) | null = null;
  function finish() {
    closed = true;
    dragStop?.();
    offRoom();
    ro.disconnect();
    grid.remove();
    flipBtn.remove();
    for (const v of h.furnish.views) v.el.classList.remove('clash', 'unreach', 'sel');
    bar.remove();
    room.classList.remove('deco');
    ctx.tray(null);
    ctx.setBusy(false);
    h.done();
  }
  bar.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-cancel]')) close(false);
    else if (t.closest('[data-save]')) close(true);
  });

  tray.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const tb = t.closest<HTMLElement>('[data-tab]');
    if (tb) {
      tab = tb.dataset.tab as Tab;
      armed = '';
      sfx('toggle');
      return paintTray();
    }
    if (t.closest('[data-shop]')) return ctx.openShop('furniture');
    const sc = t.closest<HTMLElement>('[data-style]');
    if (sc) {
      const st = STYLES.find((x) => x.id === sc.dataset.style)!;
      const p = ctx.state().profile;
      if (!ownsStyle(p, st.id)) {
        if (p.coins < st.price) return toast(`엽전이 모자라요 (${st.price.toLocaleString('ko-KR')}냥) — 꽃을 키워 팔아 보세요`);
        if (armed !== st.id) {
          armed = st.id;
          sfx('click');
          return paintTray();
        }
        armed = '';
        try {
          const it = SHOP_ITEM[`style:${st.id}`];
          ctx.apply(await ctx.api.buy(it.id, 1));
          sfx('nyangCoin');
          toast(`${josa(st.name, '을', '를')} 샀어요`);
        } catch (er) {
          toast(errorText(er));
          return paintTray();
        }
      }
      styles[st.kind] = st.id;
      sfx('toggle');
      return refresh();
    }
    const fc = t.closest<HTMLElement>('.dcard.on[data-f]');
    if (fc) toast('방에 놓여 있어요 — 끌어서 옮기거나 아래 띠로 끌어 와 치워요');
  });

  // ---------- 끌기: 띠의 가구 → 방 · 방의 가구 → 옮기기 / 띠로 치우기 ----------
  function drag(id: string, e: PointerEvent, from: HTMLElement) {
    // 끌기는 한 번에 하나 (두 번째 손가락이 첫 끌기를 버리지 않게)
    if (dragStop) return;
    const f = FURNITURE_OF[id];
    e.preventDefault();
    const ghost = document.createElement('div');
    ghost.className = 'deco-ghost';
    const g = h.geo();
    const fw = f.kind === 'wall' ? ((g.W / CONST.wall_cols) * f.w * 0.96) : g.W * ART[id].w;
    ghost.style.width = `${fw}px`;
    ghost.style.height = `${fw * furnRatio(id)}px`;
    ghost.innerHTML = furnArt(id);
    document.body.append(ghost);
    const was = items.find((i) => i.id === id);
    if (was?.flip) ghost.classList.add('mirror');
    const elOld = h.furnish.views.find((v) => v.id === id)?.el;
    elOld?.classList.add('lifting');
    let target: { x: number; y: number } | null = null;
    let toTray = false;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    /** 그 칸에 놓으면 그림이 같은 줄 옆 가구 그림과 겹치지 않는지 (칸이 비어도 그림이 칸보다 넓은 가구가 있다) */
    const artFree = (x: number, y: number) =>
      !artClashes([...items.filter((i) => i.id !== id), { id, x, y }], (q) => FURNITURE_OF[q], furnShape, ART_TOL).has(id);
    /** 칸은 비었는데 그림만 겹친다 (안내 글을 다르게) */
    let artOnly = false;
    const cellFree = (x: number, y: number) => {
      const cols = f.kind === 'wall' ? CONST.wall_cols : CONST.grid_cols;
      const rows = f.kind === 'wall' ? CONST.wall_rows : CONST.grid_rows;
      if (x < 0 || y < 0 || x + f.w > cols || y + f.h > rows) return false;
      const k = f.kind === 'wall' ? 'w' : 'f';
      const used = new Set<string>(blocked);
      for (const it of items) {
        if (it.id === id) continue;
        const o = FURNITURE_OF[it.id];
        for (let dx = 0; dx < o.w; dx++) for (let dy = 0; dy < o.h; dy++) used.add(`${o.kind === 'wall' ? 'w' : 'f'}${it.x + dx}_${it.y + dy}`);
      }
      for (let dx = 0; dx < f.w; dx++) for (let dy = 0; dy < f.h; dy++) if (used.has(`${k}${x + dx}_${y + dy}`)) return false;
      return true;
    };
    const free = (x: number, y: number) => cellFree(x, y) && artFree(x, y);
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) moved = true;
      const gw = parseFloat(ghost.style.width);
      const gh = parseFloat(ghost.style.height);
      // 손가락이 가구 아래 가운데 (가구가 손가락에 가리지 않게 조금 위로)
      ghost.style.transform = `translate(${ev.clientX - gw / 2}px, ${ev.clientY - gh - 18}px)`;
      const r = room.getBoundingClientRect();
      const gg = h.geo();
      const px = ev.clientX - r.left;
      const py = ev.clientY - r.top - 18;
      toTray = ev.clientY > r.bottom + 4;
      target = null;
      if (!toTray && px >= 0 && px <= r.width) {
        if (f.kind === 'floor') {
          const fx = (px - gg.floor.left) / gg.floor.width;
          const fy = (py - gg.floor.top) / gg.floor.height;
          if (fy > -0.1 && fy < 1.15) {
            const cx = Math.round(fx * CONST.grid_cols - f.w / 2);
            const cy = Math.min(CONST.grid_rows - f.h, Math.max(0, Math.floor(fy * CONST.grid_rows) - (f.h - 1)));
            target = { x: cx, y: cy };
          }
        } else {
          const cx = Math.round((px / gg.W) * CONST.wall_cols - f.w / 2);
          const cy = Math.floor((py / gg.wallH - 0.06) / 0.42) - (f.h - 1);
          if (py < gg.wallH) target = { x: cx, y: Math.max(0, Math.min(CONST.wall_rows - f.h, cy)) };
        }
      }
      const ok = target != null && free(target.x, target.y);
      artOnly = !ok && target != null && cellFree(target.x, target.y);
      ghost.classList.toggle('bad', !toTray && !ok);
      ghost.classList.toggle('away', toTray);
      for (const c of grid.querySelectorAll<HTMLElement>('i')) c.classList.remove('hot', 'no');
      if (target) {
        const k = f.kind === 'wall' ? 'w' : 'f';
        for (let dx = 0; dx < f.w; dx++)
          for (let dy = 0; dy < f.h; dy++) grid.querySelector(`[data-c="${k}${target.x + dx}_${target.y + dy}"]`)?.classList.add(ok ? 'hot' : 'no');
      }
    };
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      ghost.remove();
      elOld?.classList.remove('lifting');
      if (dragStop === stop) dragStop = null;
    };
    const up = (ev?: PointerEvent) => {
      if (ev && ev.pointerId !== pid) return;
      stop();
      // 끄는 사이 다른 손가락으로 취소 · 저장해 꾸미기가 끝났으면 방에 미리 보기를 다시 그리지 않는다
      if (closed) return;
      if (!moved) {
        // 놓인 가구를 누르면 고른다 (↔ 뒤집기) · 꽃병은 꽃 고르기도
        if (was) sel = sel === id && id !== 'vase' ? '' : id;
        if (id === 'vase' && was) chooseVase(ctx);
        return refresh();
      }
      if (toTray && was) {
        items = items.filter((i) => i.id !== id);
        sfx('nyangDrop');
        buzz(10);
      } else if (target && free(target.x, target.y)) {
        const t = target;
        if (was) Object.assign(was, t);
        else items.push({ id, x: t.x, y: t.y });
        sel = id;
        sfx('nyangDrop', { rate: 1.3 });
        buzz(12);
      } else if (!toTray && artOnly) toast('옆 가구와 그림이 겹쳐요 — 한 칸 더 띄워 놓아요');
      else if (!toTray)
        toast(attic ? (f.kind === 'wall' ? '벽 가구는 창을 피해 걸어요' : '빈 칸에 놓아요') : f.kind === 'wall' ? '벽 가구는 창 왼쪽 벽에 걸어요' : '빈 칸에 놓아요 (밥 자리 · 화장실 자리는 비워 둬요)');
      refresh();
    };
    // 손가락(마우스)이 누른 가구 밖으로 나가도 계속 따라가게 화면 전체에서 듣는다 (좌우로 끌다 놓치던 것)
    const pid = e.pointerId;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId === pid) move(ev);
    };
    try {
      // 터치는 누른 요소에 저절로 잡힌다 — 그 요소가 다시 그려지면 움직임을 놓치므로 풀어 둔다
      from.releasePointerCapture(pid);
    } catch {
      /* 잡혀 있지 않으면 그대로 */
    }
    dragStop = stop;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    move(e);
  }
  list.addEventListener('pointerdown', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('.dcard[data-f]');
    if (!c || c.classList.contains('on')) return;
    drag(c.dataset.f!, e, c);
  });
  const onRoom = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.furn');
    if (!el || !room.classList.contains('deco')) return;
    e.stopPropagation();
    drag(el.dataset.furn!, e, el);
  };
  room.addEventListener('pointerdown', onRoom, true);
  offRoom = () => room.removeEventListener('pointerdown', onRoom, true);
}
