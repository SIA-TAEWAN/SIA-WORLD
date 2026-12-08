/**
 * 시아요괴행 맵: 글자 데이터(MapDef, 형식은 config.ts 맨 위) → 판 세계(World). 화면과 서버가 같이 쓴다.
 * 움직이는 발판의 자리는 판 틱 t 의 함수(platPos) — 화면도 같은 함수로 그린다. 가라앉는 발판만 상태(s.sink)를 더한다.
 */
import { ITEMS, ROOM_W, SUB, TILE, TS, sinWave, type ItemCode } from './config.ts';
import { BOSSES, FOE_BY_CH, HAZARD_BY_CH } from './enemies.ts';

/** 맵마다 정하는 발판 (legend 글자). 자리 = 그 글자 칸의 왼쪽 위 = 발판 윗면 왼쪽 */
export interface PlatSpec {
  /** h 좌우 · v 위아래(+ 위로) · c 원 · sink 밟으면 가라앉음 · bob 위아래 흔들림 (배 · 구름) */
  plat: 'h' | 'v' | 'c' | 'sink' | 'bob';
  /** 폭 (칸) */
  w: number;
  /** 움직이는 거리 (px): h 오른쪽으로 · v 위로 · c 반지름 · sink 가라앉는 깊이 · bob 흔들림 */
  range: number;
  /** 한 바퀴 틱 */
  period?: number;
  /** 시작 위치 (틱) */
  phase?: number;
  /** 양 끝에서 멈추는 틱 (h · v) */
  pause?: number;
}

export interface WindZone {
  /** 칸 범위 [c0, c1) */
  c0: number;
  c1: number;
  /** SUB/틱 (+ 오른쪽) */
  push: number;
  period?: number;
  on?: number;
}

export interface MapDef {
  id: number;
  name: string;
  theme: string;
  /** 배경 지역 번호 1~12 (shared/images/regions/rNN) */
  region: number;
  /** 제한 시간 (초) */
  limit: number;
  sections: readonly (readonly string[])[];
  legend?: Readonly<Record<string, PlatSpec>>;
  loot: string;
  bosses: readonly string[];
  zones?: readonly WindZone[];
  /** 등불 주변만 보임 (화면 연출만) */
  dark?: boolean;
}

/** 지형 번호 */
export const T = { empty: 0, solid: 1, oneway: 2, ladder: 3, spike: 4, water: 5, lava: 6, ice: 7, convL: 8, convR: 9, crumble: 10 } as const;
const TILE_OF: Record<string, number> = {
  '.': T.empty, '#': T.solid, '=': T.oneway, H: T.ladder, '^': T.spike, '~': T.water, L: T.lava, I: T.ice, '<': T.convL, '>': T.convR, '%': T.crumble,
};

export interface Pt { x: number; y: number }
export interface FoeSpawn { k: number; x: number; y: number }
export interface HazSpawn { k: number; x: number; y: number }
/** kind 0 항아리 · 1 궤짝 · 2 숨은 궤짝 */
export interface BoxSpawn { kind: 0 | 1 | 2; x: number; y: number; item: ItemCode }
export interface Plat extends PlatSpec { x: number; y: number; ch: string }

export interface World {
  def: MapDef;
  /** 칸 수 · px 크기 */
  W: number;
  H: number;
  wpx: number;
  hpx: number;
  tiles: Uint8Array;
  /** 무너지는 칸 번호 (칸 index → crumble 번호, 없으면 -1) */
  crumbleOf: Int16Array;
  crumbles: number[];
  start: Pt;
  /** 중간 지점 (x 순서) */
  cps: Pt[];
  /** 보스 방 [x0, x1) px · 바닥 y */
  room: { x0: number; x1: number; floor: number } | null;
  bossAt: Pt | null;
  door: Pt | null;
  foes: FoeSpawn[];
  hazards: HazSpawn[];
  boxes: BoxSpawn[];
  plats: Plat[];
  limitTicks: number;
}

export class MapError extends Error {}

/** 글자 줄 묶음 → 한 장의 줄 (가로로 이어 붙임) */
export function joinRows(def: MapDef): string[] {
  const n = def.sections[0]?.length ?? 0;
  const rows: string[] = [];
  for (let r = 0; r < n; r++) rows.push(def.sections.map(sec => sec[r] ?? '').join(''));
  return rows;
}

/** 맵 검사: 문제 목록 (빈 목록 = 괜찮음). buildWorld 는 이 검사가 통과해야 만든다 */
export function checkMap(def: MapDef): string[] {
  const bad: string[] = [];
  const n = def.sections[0]?.length ?? 0;
  def.sections.forEach((sec, i) => {
    if (sec.length !== n) bad.push(`section ${i}: ${sec.length} rows (want ${n})`);
    const w = sec[0]?.length ?? 0;
    sec.forEach((row, r) => { if (row.length !== w) bad.push(`section ${i} row ${r}: width ${row.length} (want ${w})`); });
  });
  const rows = joinRows(def);
  const count: Record<string, number> = {};
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      count[ch] = (count[ch] ?? 0) + 1;
      if (TILE_OF[ch] !== undefined || 'PKRBDjch'.includes(ch) || FOE_BY_CH[ch] !== undefined || HAZARD_BY_CH[ch] !== undefined || def.legend?.[ch]) continue;
      bad.push(`unknown '${ch}' at col ${c} row ${r}`);
    }
  });
  if (count.P !== 1) bad.push(`need one P (have ${count.P ?? 0})`);
  if ((count.K ?? 0) < 2) bad.push(`need 2 K checkpoints (have ${count.K ?? 0})`);
  if (count.R !== 1 || count.B !== 1 || count.D !== 1) bad.push('need one R, B, D');
  if (!def.bosses.length || def.bosses.some(b => !BOSSES[b])) bad.push(`bad bosses ${def.bosses.join(',')}`);
  for (const code of def.loot) if (!(code in ITEMS)) bad.push(`bad loot '${code}'`);
  return bad;
}

const cache = new Map<MapDef, World>();

export function buildWorld(def: MapDef): World {
  const hit = cache.get(def);
  if (hit) return hit;
  const bad = checkMap(def);
  if (bad.length) throw new MapError(`map ${def.id}: ${bad.slice(0, 5).join('; ')}`);
  const rows = joinRows(def);
  const H = rows.length;
  const W = rows[0].length;
  const tiles = new Uint8Array(W * H);
  const crumbleOf = new Int16Array(W * H).fill(-1);
  const crumbles: number[] = [];
  const w: World = {
    def, W, H, wpx: W * TILE, hpx: H * TILE, tiles, crumbleOf, crumbles, start: { x: 0, y: 0 }, cps: [], room: null, bossAt: null, door: null,
    foes: [], hazards: [], boxes: [], plats: [], limitTicks: def.limit * 60,
  };
  const boxes: { kind: 0 | 1 | 2; c: number; r: number }[] = [];
  let roomC = -1;
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const ch = rows[r][c];
      const at = { x: c * TILE + TILE / 2, y: (r + 1) * TILE };
      const t = TILE_OF[ch];
      if (t !== undefined) {
        tiles[r * W + c] = t;
        if (t === T.crumble) { crumbleOf[r * W + c] = crumbles.length; crumbles.push(r * W + c); }
        continue;
      }
      if (ch === 'P') w.start = at;
      else if (ch === 'K') w.cps.push(at);
      else if (ch === 'R') roomC = c;
      else if (ch === 'B') w.bossAt = at;
      else if (ch === 'D') w.door = at;
      else if (ch === 'j') boxes.push({ kind: 0, c, r });
      else if (ch === 'c') boxes.push({ kind: 1, c, r });
      else if (ch === 'h') boxes.push({ kind: 2, c, r });
      else if (FOE_BY_CH[ch] !== undefined) w.foes.push({ k: FOE_BY_CH[ch], ...at });
      else if (HAZARD_BY_CH[ch] !== undefined) w.hazards.push({ k: HAZARD_BY_CH[ch], ...at });
      else if (def.legend?.[ch]) w.plats.push({ ...def.legend[ch], x: c * TILE, y: r * TILE, ch });
    }
  }
  w.cps.sort((a, b) => a.x - b.x || b.y - a.y);
  boxes.sort((a, b) => a.c - b.c || a.r - b.r);
  w.boxes = boxes.map((b, i) => ({ kind: b.kind, x: b.c * TILE + TILE / 2, y: (b.r + 1) * TILE, item: (def.loot[i] ?? 'c') as ItemCode }));
  w.foes.sort((a, b) => a.x - b.x || a.y - b.y);
  w.hazards.sort((a, b) => a.x - b.x || a.y - b.y);
  if (roomC >= 0 && w.bossAt) {
    // 바닥 = 보스 자리 아래로 처음 만나는 땅
    let floor = w.bossAt.y;
    for (let r = Math.floor(w.bossAt.y / TILE); r < H; r++) {
      const t = tiles[r * W + Math.floor(w.bossAt.x / TILE)];
      if (t !== T.empty && t !== T.ladder && t !== T.water && t !== T.lava && t !== T.spike) { floor = r * TILE; break; }
    }
    w.room = { x0: roomC * TILE, x1: Math.min(W * TILE, roomC * TILE + ROOM_W), floor };
  }
  cache.set(def, w);
  return w;
}

/** 칸 번호 (맵 밖: 양옆은 땅, 위 · 아래는 빈칸) */
export function tileAt(w: World, c: number, r: number): number {
  if (c < 0 || c >= w.W) return T.solid;
  if (r < 0 || r >= w.H) return T.empty;
  return w.tiles[r * w.W + c];
}

/** 0 → 1 → 0 으로 오가는 값 (SUB, 0 ~ range·SUB), 양 끝에서 pause 틱 멈춤 */
function shuttle(t: number, period: number, pause: number, range: number, phase: number): number {
  const p = Math.max(2, period);
  const c = (((t + phase) % p) + p) % p;
  const move = Math.max(1, Math.floor((p - 2 * pause) / 2));
  const R = range * SUB;
  if (c < pause) return 0;
  if (c < pause + move) return Math.floor((R * (c - pause)) / move);
  if (c < 2 * pause + move) return R;
  return Math.max(0, Math.floor((R * (p - c)) / move));
}

/** 움직이는 발판의 왼쪽 윗면 자리 (SUB), 판 틱 t. sink = 가라앉은 깊이 (SUB, s.sink) */
export function platPos(p: Plat, t: number, sink = 0): Pt {
  const x = p.x * SUB;
  const y = p.y * SUB;
  const per = p.period ?? 240;
  const ph = p.phase ?? 0;
  switch (p.plat) {
    case 'h': return { x: x + shuttle(t, per, p.pause ?? 0, p.range, ph), y };
    case 'v': return { x, y: y - shuttle(t, per, p.pause ?? 0, p.range, ph) };
    case 'c': return { x: x + sinWave(t + ph + Math.floor(per / 4), per, p.range * SUB), y: y + sinWave(t + ph, per, p.range * SUB) };
    case 'bob': return { x, y: y + sinWave(t + ph, per, p.range * SUB) };
    case 'sink': return { x, y: y + sink };
  }
}

/** 바람 구간 밀기 (SUB/틱) */
export function windAt(w: World, xpx: number, t: number): number {
  const zs = w.def.zones;
  if (!zs) return 0;
  let push = 0;
  for (const z of zs) {
    if (xpx < z.c0 * TILE || xpx >= z.c1 * TILE) continue;
    if (z.period && (t % z.period) >= (z.on ?? z.period)) continue;
    push += z.push;
  }
  return push;
}

export { TS };
