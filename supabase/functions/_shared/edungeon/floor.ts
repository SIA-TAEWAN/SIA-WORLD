/**
 * 던전 한 층 만들기: 짜임새(갈래 · 계단 · 고리 · 별 · 벌판 · 쌍갈래 · 소용돌이)와 방 모양 · 방의 주제를 뽑아 방 10~13개를 잇고 몬스터를 놓는다. 씨앗이 같으면 기기와 서버에서 똑같다 (정수 난수만 쓴다).
 * 서버는 이 목록으로 '누구를 잡았나'(번호)를 확인하고, 떨어질 장비를 번호마다 정해 둔다.
 */
import { FIND, PACK, ROLES, WELL, TRAITS, type Role } from './data.ts';
import { KIN_PCT, RULES, RULE_PCT, type RuleId } from './foes.ts';
import { Rng } from './rng.ts';

/** 한 칸 = 1 (미터쯤) */
export interface Room { x: number; z: number; w: number; h: number; cx: number; cz: number; /** 방의 주제 (DECO 번호) */ deco: number }
/** 방의 주제: 앞 일곱은 기둥 · 조형물 · 못, 뒤는 숲 · 묘지 · 폐허 · 야영지 · 서고 · 연못 · 제단 · 섬 */
export const DECO = ['pillar', 'pillar', 'four', 'hall', 'statue', 'pond', 'canal', 'grove', 'graves', 'ruin', 'camp', 'archive', 'pools', 'altar', 'isle', 'bare'] as const;
/** 길을 막는 소품. 지역마다 다른 모델로 그린다 (gfx/stage.ts) */
export type SolidKind = 'tree' | 'rock' | 'grave' | 'shelf' | 'crate' | 'tent' | 'fire' | 'lamp';
export interface Solid { k: SolidKind; x: number; z: number }
export interface MobSpot { role: Role; x: number; z: number; room: number; /** 0 보통 · 1 … TRAITS 번호 */ trait: number; /** 변종 0 ~ 2 (foes.ts VARY) */ v?: number; /** 다른 지역에서 온 몬스터 */ kin?: number; /** 떼의 층: 작고 약하다 */ tiny?: boolean; /** 열쇠지기: 모두 잡아야 목표의 봉인이 풀린다 */ key?: boolean }
/** 상자(v: 0 나무 · 1 황금) · 성소(v: SHRINES 번호) · 봉인석 · 차원문(v: 짝의 spots 번호). curse: 저주받은 상자 (다가가면 몬스터가 몰려오고, 물리쳐야 열린다) */
export interface Spot { kind: 'chest' | 'shrine' | 'seal' | 'gate'; v: number; x: number; z: number; room: number; curse?: boolean }
/** 목표의 봉인을 푸는 법: 봉인석을 모두 깬다 · 열쇠지기를 모두 잡는다 · 몬스터를 need 마리 잡는다. '' 이면 봉인이 없다 */
export interface Seal { kind: '' | 'stones' | 'keys' | 'purge'; need: number }
/** 떠도는 원소 구슬: 두 점 사이를 오가며 닿으면 다친다 (off: 떠나는 때의 어긋남, 0 ~ 99) */
export interface Blade { x1: number; z1: number; x2: number; z2: number; off: number }
export type Layout = 'walk' | 'stair' | 'loop' | 'star' | 'field' | 'fork' | 'spiral';
export interface Floor {
  w: number; h: number;
  /** 0 벽 · 1 걸을 수 있다 · 2 가운데 조형물(막힘) · 3 못(용암 · 물 · 구덩이: 못 걷지만 화살과 눈길은 넘어간다) */ cells: Uint8Array;
  rooms: Room[]; mobs: MobSpot[]; spots: Spot[]; start: { x: number; z: number }; boss: boolean; seal: Seal; blades: Blade[];
  layout: Layout; /** 지역마다 두 가지 모습 (앞 두 층 · 뒤 세 층) */ look: number; /** 가운데 조형물 자리 */ decor: { x: number; z: number }[]; solid: Solid[]; /** 바닥에서 솟는 함정: 밟고 있으면 다친다 (off: 솟는 때의 어긋남, 0 ~ 9) */ traps: { x: number; z: number; off: number }[]; /** 특별 규칙 (RULES 번호) */ rule: number;
}
/** 첫 지역(보통) 2~4층은 무리가 작다: 갓 시작한 기사는 한 마리씩 잡아 오래 걸린다. 한 마리의 몫은 그만큼 크다 (shareOf) */
export const fewOf = (region: number, floor: number, wild: number, boss: boolean): number => (region || wild || floor < 2 || boss ? 1 : floor === 2 ? 0.5 : 0.65);
/** 두 무리가 몰리는 방의 비율(%): 첫 지역 1 ~ 4층 · 그 뒤 지역 1 ~ 4층 */
const TWO = [[35, 30, 25, 0], [80, 65, 60, 0]], TWO_WAS = [[30, 30, 60, 60], [60, 60, 60, 60]];
/** 한 마리의 몫 (경험치 · 골드 · 드롭): 몬스터가 줄어든 층은 그만큼 크다. 한 층에서 얻는 것은 줄이기 전과 같다 */
export const shareOf = (region: number, floor: number, wild: number, boss: boolean): number => { const a = region || wild ? 1 : 0, i = Math.min(3, floor - 1); return boss ? 1 : Math.max(1, (100 + TWO_WAS[a][i]) / (100 + TWO[a][i])) / fewOf(region, floor, wild, boss); };
/** 소탕 목표: 이만큼 잡아야 봉인이 풀린다 */
export const PURGE = 0.6;
const STEP = 23, LAYOUTS: Layout[] = ['walk', 'stair', 'loop', 'star', 'field', 'fork', 'spiral'];
type P = [number, number];

/** 방 자리와 이음: 0번이 들어온 방, 맨 뒤가 목표의 방 */
function plan(r: Rng, layout: Layout, boss: boolean, size: 'short' | 'first' | 'long', base = 11): { at: P[]; links: P[] } {
  const side = r.chance(50) ? 1 : -1, long = size === 'long', many = boss ? (size === 'short' ? 4 : 7) : long ? base + r.int(2) : size === 'first' ? 11 : 6 + r.int(3), row = (l: P[]): P[] => l.map(([x, z]): P => [x * side, z]), chain = (n: number): P[] => Array.from({ length: n - 1 }, (_, i): P => [i, i + 1]);
  if (layout === 'stair') { const at: P[] = [[0, 0]], n = many; while (at.length < n) { const [x, z] = at[at.length - 1]; at.push(at.length % 2 ? [x, z - 1] : [x + side, z]); } return { at, links: at.slice(1).map((_, i): P => [i, i + 1]) }; }
  // 두 갈래가 옆으로 벌어졌다가 다시 만난다. 가운데에는 곁방
  if (layout === 'fork') return { at: row([[1, 0], [0, 0], [0, -1], [0, -2], [2, 0], [2, -1], [2, -2], [1, -2], [1, -1], [1, -3], [1, -4]]), links: [[0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 7], [7, 8], [7, 9], [9, 10]] };
  // 바깥을 돌아 안으로 말려 들어간다
  if (layout === 'spiral') return { at: row([[0, 0], [1, 0], [2, 0], [2, -1], [2, -2], [2, -3], [1, -3], [0, -3], [0, -2], [0, -1], [1, -1], [1, -2]]), links: chain(12) };
  // 큰 고리: 어느 쪽으로 돌아도 맞은편에서 가운데로 들어간다
  if (layout === 'loop' && long) return { at: row([[0, 0], [1, 0], [2, 0], [2, -1], [2, -2], [2, -3], [1, -3], [0, -3], [0, -2], [0, -1], [1, -1], [1, -2]]), links: [...chain(10), [9, 0], [1, 10], [6, 11]] };
  if (layout === 'star' && long) { const at: P[] = [[0, 0]], links: P[] = []; let hub = 0; for (let z = 1; z < 5; z++) { at.push([0, -z]); links.push([hub, at.length - 1]); hub = at.length - 1; for (const s of z % 2 ? [-1, 1] : [z === 2 ? side : -side]) { at.push([s, -z]); links.push([hub, at.length - 1]); } } at.push([0, -5]); links.push([hub, at.length - 1]); return { at, links }; }
  if (layout === 'field' && long) { const at: P[] = [], links: P[] = []; for (let i = 0; i < 5; i++) { at.push([0, -i], [side, -i]); links.push([i * 2, i * 2 + 1]); if (i) links.push([i * 2 - 2, i * 2], [i * 2 - 1, i * 2 + 1]); } const g = r.int(2); at.push([g * side, -5]); links.push([8 + g, 10]); return { at, links }; }
  if (layout === 'loop') return { at: [[0, 0], [side, 0], [side, -1], [side, -2], [0, -2], [0, -1], [r.chance(50) ? 0 : side, -3]], links: [] };
  if (layout === 'star') { const at: P[] = [[0, 0], [0, -1], [-1, -1], [1, -1], [0, -2]], links: P[] = [[0, 1], [1, 2], [1, 3], [1, 4]]; at.push([side, -2]); links.push([4, 5]); if (r.chance(50)) { at.push([-side, -2]); links.push([4, 6]); } at.push([0, -3]); links.push([4, at.length - 1]); return { at, links }; }
  if (layout === 'field') return { at: [[0, 0], [side, 0], [0, -1], [side, -1], [0, -2], [side, -2], [r.chance(50) ? 0 : side, -3]], links: [[0, 1], [0, 2], [1, 3], [2, 3], [2, 4], [3, 5], [4, 5]] };
  // 바둑판 위를 되짚지 않고 걷는다. 막히면 지나온 방에서 갈라진다
  const n = many, at: P[] = [[0, 0]], links: P[] = [], used = new Set(['0,0']), D: P[] = [[1, 0], [0, -1], [-1, 0], [0, -1]];
  while (at.length < n) {
    let p = at.length - 1, ok = false;
    if (at.length > 2 && at.length < n - 1 && r.chance(25)) p = r.int(at.length);
    for (let t = 0; t < 12 && !ok; t++) { const [dx, dz] = D[r.int(4)], q: P = [at[p][0] + dx, at[p][1] + dz]; if (used.has(q.join())) continue; used.add(q.join()); links.push([p, at.length]); at.push(q); ok = true; }
    if (!ok) { p = at.length - 1; const q: P = [at[p][0], Math.min(...at.map((a) => a[1])) - 1]; used.add(q.join()); links.push([p, at.length]); at.push(q); }
  }
  return { at, links };
}

/** 이야기 층을 길게 (주인 요청 2026-12-27: 층이 짧다): 목표의 방 뒤로 방을 더 잇는다. 맨 뒤에 붙은 방이 새 목표의 방이 된다 */
export const MORE = 4;
function grow(r: Rng, at: P[], links: P[], more: number): void {
  const used = new Set(at.map((a) => a.join())), D: P[] = [[1, 0], [0, -1], [-1, 0], [0, -1]];
  for (let k = 0; k < more; k++) {
    const p = at.length - 1; let q: P | null = null;
    for (let t = 0; t < 12 && !q; t++) { const [dx, dz] = D[r.int(4)], c: P = [at[p][0] + dx, at[p][1] + dz]; if (!used.has(c.join())) q = c; }
    q ??= [at[p][0], Math.min(...at.map((a) => a[1])) - 1];
    used.add(q.join()); links.push([p, at.length]); at.push(q);
  }
}

/** region: 정예의 종류를 고른다 (첫 지역 앞 층은 쉬운 셋만). wild: 0 보통 · 1 악몽 · 2 지옥 (변종 · 섞임 · 특별 규칙). short: 심연 (제한 시간이 있어 짧다) */
export function genFloor(seed: number, floor: number, boss: boolean, region = 0, wild = 0, short = false): Floor {
  const r = new Rng(seed);
  const layout: Layout = !region && floor === 1 ? 'walk' : boss ? LAYOUTS[r.int(2)] : LAYOUTS[r.int(short ? 5 : LAYOUTS.length)];
  const { at, links } = plan(r, layout, boss, short ? 'short' : !region && floor === 1 ? 'first' : 'long', floor >= 4 ? 9 : 11); if (!short && !boss && (region || floor > 1)) grow(r, at, links, MORE); const n = at.length; if (layout === 'field' && short) links.push([at[6][0] ? 5 : 4, 6]);
  if (layout === 'loop' && short) { for (let i = 0; i < 6; i++) links.push([i, (i + 1) % 6]); links.push([at[6][0] ? 3 : 4, 6]); }
  const x0 = Math.min(...at.map((a) => a[0])), z0 = Math.min(...at.map((a) => a[1]));
  const w = (Math.max(...at.map((a) => a[0])) - x0 + 1) * STEP + 2, h = (Math.max(...at.map((a) => a[1])) - z0 + 1) * STEP + 2;
  let cells = new Uint8Array(w * h);
  const dig = (x: number, z: number, ww: number, hh: number) => { for (let j = z; j < z + hh; j++) for (let i = x; i < x + ww; i++) if (i > 0 && j > 0 && i < w - 1 && j < h - 1) cells[j * w + i] = 1; };
  const SIZE: P[] = [[13, 13], [15, 15], [17, 17], [19, 13], [13, 19], [17, 14], [14, 17], [19, 17]];
  const rooms = at.map(([gx, gz], i): Room => {
    const last = i === n - 1, [rw, rh]: P = i === 0 ? [11, 11] : boss && last ? [19, 19] : layout === 'field' ? [21, 21] : SIZE[r.int(SIZE.length)];
    const x = (gx - x0) * STEP + 1 + r.int(STEP - rw), z = (gz - z0) * STEP + 1 + r.int(STEP - rh);
    dig(x, z, rw, rh);
    // 방 모양: 네모 · 둥근 방 · 모서리를 깎은 방 · 십자 · 동굴 · 못 위의 마루
    const set = (i2: number, j: number, v: number) => { cells[(z + j) * w + x + i2] = v; }, shape = layout === 'field' ? 4 : boss && last ? [2, 5, 1, 2, 5][region] : i === 0 ? r.int(3) : r.int(6);
    if (shape === 1) { for (let j = 0; j < rh; j++) for (let q = 0; q < rw; q++) { const a = 2 * q + 1 - rw, b = 2 * j + 1 - rh; if (a * a * rh * rh + b * b * rw * rw > rw * rw * rh * rh * 1.04) set(q, j, 0); } }
    else if (shape === 2 || shape === 5) { const c = shape === 5 ? 5 : 3 + r.int(2); for (let j = 0; j < c; j++) for (let q = 0; q < c - j; q++) for (const [a, b] of [[q, j], [rw - 1 - q, j], [q, rh - 1 - j], [rw - 1 - q, rh - 1 - j]]) set(a, b, shape === 5 ? 3 : 0); }
    else if (shape === 3) { const c = Math.floor(rw / 4), d = Math.floor(rh / 4); for (let j = 0; j < d; j++) for (let q = 0; q < c; q++) for (const [a, b] of [[q, j], [rw - 1 - q, j], [q, rh - 1 - j], [rw - 1 - q, rh - 1 - j]]) set(a, b, 0); }
    else if (shape === 4) { const m = 3, go = (v: number) => Math.max(0, Math.min(m, v + r.int(3) - 1)); let a = r.int(3), b = r.int(3); for (let j = 0; j < rh; j++) { a = go(a); b = go(b); for (let q = 0; q < a; q++) set(q, j, 0); for (let q = 0; q < b; q++) set(rw - 1 - q, j, 0); } a = r.int(3); b = r.int(3); for (let q = 0; q < rw; q++) { a = go(a); b = go(b); for (let j = 0; j < a; j++) set(q, j, 0); for (let j = 0; j < b; j++) set(q, rh - 1 - j, 0); } }
    return { x, z, w: rw, h: rh, cx: x + (rw >> 1), cz: z + (rh >> 1), deco: 15 };
  });
  // 길: 너비 3~6 (벌판은 9), 가운데쯤에서 꺾이거나 한 번 더 굽는다
  for (const [ia, ib] of links) {
    const a = rooms[ia], b = rooms[ib], wide = layout === 'field' ? 9 : [3, 4, 4, 5, 6][r.int(5)], k = wide >> 1, up = at[ia][0] === at[ib][0];
    const line = (xa: number, za: number, xb: number, zb: number) => dig(Math.min(xa, xb) - k, Math.min(za, zb) - k, Math.abs(xa - xb) + wide, Math.abs(za - zb) + wide);
    const bend = layout !== 'field' && r.chance(35) ? (r.chance(50) ? 5 : -5) : 0;
    if (up) { const m = (a.cz + b.cz) >> 1, s = Math.max(k + 1, Math.min(w - k - 2, a.cx + bend)); line(a.cx, a.cz, a.cx, m + (bend ? 3 : 0)); if (bend) { line(a.cx, m + 3, s, m + 3); line(s, m + 3, s, m - 3); line(s, m - 3, b.cx, m - 3); line(b.cx, m - 3, b.cx, b.cz); } else { line(a.cx, m, b.cx, m); line(b.cx, m, b.cx, b.cz); } }
    else { const m = (a.cx + b.cx) >> 1; line(a.cx, a.cz, m, a.cz); line(m, a.cz, m, b.cz); line(m, b.cz, b.cx, b.cz); }
  }
  /** 몸이 지나갈 만한 칸 가운데 들어온 곳에서 못 가는 칸의 수 */
  const cut = (): number => {
    const ok = (c: number) => cells[c] === 1 && cells[c - 1] === 1 && cells[c + 1] === 1 && cells[c - w] === 1 && cells[c + w] === 1, seen = new Uint8Array(w * h), s = rooms[0].cz * w + rooms[0].cx, q = [s]; seen[s] = 1;
    for (let i = 0; i < q.length; i++) for (const c of [q[i] - 1, q[i] + 1, q[i] - w, q[i] + w]) if (!seen[c] && ok(c)) { seen[c] = 1; q.push(c); }
    let all = 0; for (let c = w; c < w * h - w; c++) if (ok(c)) all++; return all - q.length;
  };
  // 방 안: 기둥 · 조형물 · 못 · 물길. 길이 끊기면 그 방은 비워 둔다
  const decor: Floor['decor'] = [], solid: Solid[] = []; let base = cut(), lately = [-1, -1, -1, -1];
  rooms.forEach((o, i) => {
    if (i === 0 || (boss && i === n - 1)) return;
    const was = cells.slice(), old = base, dn = decor.length, sn = solid.length, fill = (x: number, z: number, ww: number, hh: number, v: number) => { for (let j = z; j < z + hh; j++) for (let q = x; q < x + ww; q++) if (cells[j * w + q] === 1) cells[j * w + q] = v; };
    // 같은 주제는 네 방 안에 되풀이하지 않는다
    let kind = 1 + r.int(14); while (lately.includes(kind)) kind = 1 + (kind % 14); lately = [...lately.slice(1), kind];
    const small = Math.min(o.w, o.h) < 15; o.deco = kind;
    /** 한 칸(size 2 면 두 칸)을 막는 소품. 둘레가 비어 있어야 한다 */
    const stand = (k: SolidKind, x: number, z: number, size = 1): boolean => { for (let j = -1; j <= size; j++) for (let q = -1; q <= size; q++) if (x + q < 1 || z + j < 1 || cells[(z + j) * w + x + q] !== 1) return false; fill(x, z, size, size, 2); const now = cut(); if (now > base) { for (let j = 0; j < size; j++) for (let q = 0; q < size; q++) cells[(z + j) * w + x + q] = 1; return false; } base = now; solid.push({ k, x: x + size / 2, z: z + size / 2 }); return true; };
    /** 가운데 길을 비우고 아무 데나 */
    const strew = (n: number, pick: () => SolidKind) => { for (let t = 0; t < n * 4 && n > 0; t++) { const x = o.x + 1 + r.int(o.w - 2), z = o.z + 1 + r.int(o.h - 2); if (Math.abs(x - o.cx) > 1 && Math.abs(z - o.cz) > 1 && stand(pick(), x, z)) n--; } };
    if (kind <= 1) for (let k = 1 + r.int(3); k > 0; k--) { const px = o.x + 2 + r.int(o.w - 5), pz = o.z + 2 + r.int(o.h - 5); if (Math.abs(px - o.cx) >= 4 && Math.abs(pz - o.cz) >= 4) fill(px, pz, 2, 2, 0); }
    else if (kind === 2) for (const [a, b] of [[-5, -5], [4, -5], [-5, 4], [4, 4]]) fill(o.cx + a, o.cz + b, 2, 2, 0);
    else if (kind === 3) for (let q = 2; q < o.w - 2; q += 4) for (const z of [o.cz - 4, o.cz + 4]) fill(o.x + q, z, 1, 1, 0);
    else if (kind === 4) { fill(o.cx - 1, o.cz - 1, 3, 3, 2); decor.push({ x: o.cx + 0.5, z: o.cz + 0.5 }); }
    else if (kind === 5) { const s = small ? 3 : 5 + r.int(2) * 2; for (let j = 0; j < s; j++) for (let q = 0; q < s; q++) if (s === 3 || !((q === 0 || q === s - 1) && (j === 0 || j === s - 1))) fill(o.cx - (s >> 1) + q, o.cz - (s >> 1) + j, 1, 1, 3); }
    else if (kind === 7) strew(8 + r.int(5), () => (r.chance(70) ? 'tree' : 'rock'));
    else if (kind === 8) { for (let z = o.z + 2; z < o.z + o.h - 2; z += 4) for (let x = o.x + 2; x < o.x + o.w - 2; x += 4) if (Math.abs(x - o.cx) > 1 && Math.abs(z - o.cz) > 1 && r.chance(80)) stand('grave', x, z); }
    else if (kind === 9) { for (let k = 4 + r.int(3); k > 0; k--) { const len = 2 + r.int(3), px = o.x + 2 + r.int(o.w - 6), pz = o.z + 2 + r.int(o.h - 6); if (Math.abs(px - o.cx) < 3 || Math.abs(pz - o.cz) < 3) continue; if (r.chance(50)) fill(px, pz, len, 1, 0); else fill(px, pz, 1, len, 0); } strew(3, () => 'rock'); }
    else if (kind === 10) { stand('fire', o.cx + (r.chance(50) ? 3 : -3), o.cz - 3); for (const [a, b] of [[-6, -6], [5, -6], [-6, 4]]) if (r.chance(75)) stand('tent', o.cx + a, o.cz + b, 2); strew(5, () => 'crate'); }
    else if (kind === 11) { for (let z = o.z + 2; z < o.z + o.h - 2; z += 3) for (const s of [-1, 1]) for (const d of [3, 5]) if (Math.abs(z - o.cz) > 1 && r.chance(85)) stand('shelf', o.cx + s * d, z); }
    else if (kind === 12) for (const [a, b] of [[-6, -6], [3, -6], [-6, 3], [3, 3]]) { if (r.chance(85)) fill(o.cx + a + r.int(2), o.cz + b + r.int(2), 2 + r.int(2), 2 + r.int(2), 3); }
    else if (kind === 13) for (const [a, b] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) stand('lamp', o.cx + a, o.cz + b);
    else if (kind === 14) { const R = small ? 4 : 5; for (let j = -R; j <= R; j++) for (let q = -R; q <= R; q++) if (Math.max(Math.abs(j), Math.abs(q)) >= R - 1 && Math.abs(j) > 1 && Math.abs(q) > 1) fill(o.cx + q, o.cz + j, 1, 1, 3); if (!small) stand('tree', o.cx, o.cz); }
    else { const off = (r.chance(50) ? 1 : -1) * 4; if (r.chance(50)) { fill(o.cx + off - 1, o.z, 2, o.cz - 2 - o.z, 3); fill(o.cx + off - 1, o.cz + 2, 2, o.z + o.h - o.cz - 2, 3); } else { fill(o.x, o.cz + off - 1, o.cx - 2 - o.x, 2, 3); fill(o.cx + 2, o.cz + off - 1, o.x + o.w - o.cx - 2, 2, 3); } }
    const now = cut(); if (now > base) { cells = was; decor.length = dn; solid.length = sn; o.deco = 15; base = old; } else base = now;
  });
  /** 둘레까지 빈 칸 */
  const roomy = (x: number, z: number): boolean => { for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (cells[(z + j) * w + x + i] !== 1) return false; return true; };
  /** 방 가운데에서 가장 가까운 빈 자리 */
  const middle = (o: Room): { x: number; z: number } => { let b = { x: o.cx, z: o.cz }, bd = 1e9; for (let z = o.z + 1; z < o.z + o.h - 1; z++) for (let x = o.x + 1; x < o.x + o.w - 1; x++) { const d = (x - o.cx) ** 2 + (z - o.cz) ** 2; if (d < bd && roomy(x, z)) { bd = d; b = { x, z }; } } return { x: b.x + 0.5, z: b.z + 0.5 }; };
  const mobs: MobSpot[] = [];
  const put = (role: Role, room: number, trait = 0) => {
    const o = rooms[room];
    for (let t = 0; t < 30; t++) { const x = o.x + 1 + r.int(o.w - 2), z = o.z + 1 + r.int(o.h - 2); if (roomy(x, z)) { mobs.push({ role, x: x + 0.5, z: z + 0.5, room, trait }); return; } }
    mobs.push({ role, ...middle(o), room, trait });
  };
  // 정예의 종류: 첫 지역에서 하나씩 만나고, 그 뒤로는 모두 나온다
  const kinds = region ? TRAITS.length - 1 : floor < 3 ? 3 : floor < 4 ? 5 : 7;
  const few = short ? 1 : fewOf(region, floor, wild, boss);
  const pack = (room: number) => {
    // 첫 층들은 한 가지씩 배운다: 1층 돌격형, 2층부터 원거리형, 3층부터 자폭형, 4층부터 방패형
    for (const role of ROLES) {
      if ((role === 'shoot' && floor < 2) || (role === 'bomb' && floor < 3) || (role === 'shield' && floor < 4)) continue;
      const [lo, hi] = PACK[role as 'rush'];
      for (let k = Math.ceil((lo + r.int(hi - lo + 1)) * few); k > 0; k--) put(role, room);
    }
  };
  const two = short ? 100 : TWO[region || wild ? 1 : 0][Math.min(3, floor - 1)], phase = r.int(100);
  for (let i = 1; i < n; i++) {
    const last = i === n - 1;
    if (last && boss) { mobs.push({ role: 'boss', ...middle(rooms[i]), room: i, trait: 0 }); continue; }
    // 두 무리가 한데 몰리는 방의 비율은 층마다 다르다: 한 층이 2~3분에 끝나게 (뒤 층일수록 몬스터 종류가 늘어 한 무리가 크다). 고르게 흩어 놓는다
    pack(i); if (!boss && (short || Math.floor(((i + 1) * two + phase) / 100) > Math.floor((i * two + phase) / 100))) pack(i);
    // 마지막 방은 반드시, 다른 방은 열에 넷꼴로 정예
    if (last || r.chance(floor < 3 && !region ? 20 : short ? 40 : 30)) put(ROLES[r.int(floor < 4 ? 2 : 3)], i, 1 + r.int(kinds));
  }
  // 상자 · 성소 · 고블린은 따로 뽑는다 (방과 몬스터의 난수를 건드리지 않게)
  const q = new Rng((seed ^ 0x5bd1e995) >>> 0), spots: Spot[] = [], mid = (): number => 1 + q.int(n - 1 - (boss ? 1 : 0));
  const place = (kind: Spot['kind'], v: number, room: number) => {
    // 상자는 벽 앞에, 성소는 방 안에
    const o = rooms[room], can: P[] = [];
    for (let z = o.z + 1; z < o.z + o.h - 1; z++) for (let x = o.x + 1; x < o.x + o.w - 1; x++) {
      if (!roomy(x, z) || (Math.abs(x - o.cx) < 3 && Math.abs(z - o.cz) < 3) || spots.some((s) => Math.abs(s.x - x) + Math.abs(s.z - z) < 4)) continue;
      const wall = !cells[z * w + x - 2] || !cells[z * w + x + 2] || !cells[(z - 2) * w + x]; if (wall === (kind === 'chest')) can.push([x, z]);
    }
    if (can.length) { const [x, z] = can[q.int(can.length)]; spots.push({ kind, v, x: x + 0.5, z: z + 0.5, room }); }
  };
  place('chest', 0, mid());
  if (!boss && q.chance(FIND.chest2)) place('chest', 0, mid());
  if (!boss && q.chance(FIND.gold)) place('chest', 1, mid());
  if (q.chance(FIND.shrine)) place('shrine', q.int(WELL), mid());
  // 회복의 샘: 긴 층의 가운데쯤에서 한 번 (보스 층은 보스 바로 앞 방)
  if (!short && n > 6) place('shrine', WELL, boss ? n - 2 : layout === 'fork' ? 7 : Math.round(n * 0.55));
  // 함정: 둘째 층부터 몇 방에
  const traps: Floor['traps'] = [];
  if (region || floor > 1) for (let i = 1; i < n - 1; i++) if (q.chance(35)) { const o = rooms[i]; for (let k = 3 + q.int(3), t = 0; k > 0 && t < 30; t++) { const x = o.x + 2 + q.int(o.w - 4), z = o.z + 2 + q.int(o.h - 4); if (!roomy(x, z) || traps.some((a) => Math.hypot(a.x - x, a.z - z) < 4) || spots.some((s) => Math.hypot(s.x - x, s.z - z) < 4)) continue; traps.push({ x: x + 0.5, z: z + 0.5, off: q.int(10) }); k--; } }
  // 목표(맨 뒤)의 바로 앞에 끼운다
  if (!boss && floor >= FIND.goblinFloor && q.chance(FIND.goblin)) { const room = 1 + q.int(n - 2); mobs.splice(mobs.length - 1, 0, { role: 'goblin', ...middle(rooms[room]), room, trait: 0 }); }
  // 특별 규칙과 변종도 따로 뽑는다. 첫 두 층은 배우는 층이라 그대로 둔다
  const e = new Rng((seed ^ 0x2f6e2b1d) >>> 0), learn = !region && !wild && floor < 3; let rule = 0;
  if (!boss && !learn && e.chance(RULE_PCT[wild])) rule = 1 + e.int(RULES.length - 1);
  const id: RuleId = RULES[rule].id, before = (m: MobSpot) => { mobs.splice(mobs.length - 1, 0, m); };
  /** 목표보다 앞 번호로 넣는다 */
  const add = (role: Role, room: number, trait: number, tiny = false) => { const o = rooms[room]; for (let t = 0; t < 30; t++) { const x = o.x + 1 + e.int(o.w - 2), z = o.z + 1 + e.int(o.h - 2); if (roomy(x, z)) { before({ role, x: x + 0.5, z: z + 0.5, room, trait, ...(tiny ? { tiny } : {}) }); return; } } };
  if (id === 'horde') for (let i = 1; i < n; i++) for (let k = 0; k < 10; k++) add('rush', i, 0, true);
  if (id === 'den') for (let i = 1; i < n - 1; i++) if (!mobs.some((m) => m.room === i && m.trait)) add(ROLES[e.int(3)], i, 1 + e.int(kinds));
  if (id === 'hoard') { for (let i = 1; i < n; i++) if (!spots.some((s) => s.room === i && s.kind === 'chest')) place('chest', i === n - 1 ? 1 : 0, i); if (!mobs.some((m) => m.role === 'goblin')) { const room = 1 + e.int(n - 2); before({ role: 'goblin', ...middle(rooms[room]), room, trait: 0 }); } }
  // 방마다 종류마다 한 무리가 같은 모습이다
  const alt = ROLES.map(() => (region + 1 + e.int(4)) % 5), top = !region && !wild ? floor - 2 : 2;
  for (let i = 1; i < n; i++) ROLES.forEach((role, k) => {
    const a = e.int(100), v = a < 40 ? 0 : a < 70 ? 1 : 2, far = e.chance(KIN_PCT[wild]);
    if (!learn) for (const m of mobs) if (m.room === i && m.role === role && !m.tiny) { if (v && v <= top) m.v = v; if (far) m.kin = alt[k]; }
  });
  // ── 장치 (맨 뒤에 따로 뽑는다) ── 심연과 맨 처음 층에는 없다
  const g = new Rng((seed ^ 0x7f4a7c15) >>> 0), seal: Seal = { kind: '', need: 0 }, blades: Blade[] = [];
  if (!short) {
    const first = !region && !wild && floor === 1; // 맨 처음 층: 봉인석 둘만
    const deg = rooms.map((_, i) => links.filter((l) => l[0] === i || l[1] === i).length), body = n - 2;
    /** 가운데 방들을 k 토막으로 나눠 토막마다 한 방: 막다른 방이 있으면 그 방 */
    const spread = (k: number): number[] => Array.from({ length: k }, (_, s) => { const a = 1 + Math.floor((s * body) / k), b = Math.max(a, Math.floor(((s + 1) * body) / k)), l = Array.from({ length: b - a + 1 }, (_, i) => a + i), end = l.filter((i) => deg[i] === 1); return end.length ? end[g.int(end.length)] : l[g.int(l.length)]; });
    const kind = boss || first ? 'stones' : (['stones', 'keys', 'purge'] as const)[g.int(3)];
    if (kind === 'stones') { const was = spots.length; for (const room of spread(boss || first ? 2 : 3)) place('seal', 0, room); seal.need = spots.length - was; if (seal.need) seal.kind = 'stones'; }
    else if (kind === 'keys') {
      for (const room of spread(2)) { const m = mobs.find((o, i) => o.room === room && o.trait && i < mobs.length - 1 && !o.key); if (m) m.key = true; else { const o = rooms[room]; let at = middle(o); for (let t = 0; t < 30; t++) { const x = o.x + 1 + g.int(o.w - 2), z = o.z + 1 + g.int(o.h - 2); if (roomy(x, z)) { at = { x: x + 0.5, z: z + 0.5 }; break; } } mobs.splice(mobs.length - 1, 0, { role: ROLES[g.int(floor < 4 ? 2 : 3)], ...at, room, trait: 1 + g.int(kinds), key: true }); } }
      seal.kind = 'keys'; seal.need = mobs.filter((o) => o.key).length;
    } else { seal.kind = 'purge'; seal.need = Math.round(mobs.filter((o, i) => i < mobs.length - 1 && o.role !== 'goblin').length * PURGE); }
    // 저주받은 상자: 황금 상자 하나
    if (!boss && !first && g.chance(55)) { const was = spots.length; place('chest', 1, 1 + g.int(body)); if (spots.length > was) spots[was].curse = true; }
    // 차원문: 앞쪽 방과 뒤쪽 방을 잇는다
    if (!boss && !first && n >= 9 && g.chance(50)) { const was = spots.length; place('gate', 0, 1 + g.int(2)); place('gate', 0, n - 2 - g.int(2)); if (spots.length === was + 2) { spots[was].v = was + 1; spots[was + 1].v = was; } else spots.length = was; }
    // 떠도는 구슬: 방을 가로지른다 (가장 긴 빈 줄)
    if (region || floor > 2) for (let i = 1; i < n - 1 && blades.length < 4; i++) {
      if (!g.chance(28)) continue; const o = rooms[i], across = g.chance(50), off = g.chance(50) ? 3 : -3, clear = (x: number, z: number) => roomy(x, z) && !spots.some((s) => Math.abs(s.x - x) + Math.abs(s.z - z) < 3);
      let a = -1, best: [number, number] = [0, -1];
      for (let q = 1, len = across ? o.w : o.h; q <= len; q++) { const x = across ? o.x + q : o.cx + off, z = across ? o.cz + off : o.z + q, ok = q < len - 1 && clear(x, z); if (ok && a < 0) a = q; if (!ok && a >= 0) { if (q - 1 - a > best[1] - best[0]) best = [a, q - 1]; a = -1; } }
      if (best[1] - best[0] >= 6) blades.push(across ? { x1: o.x + best[0] + 0.5, z1: o.cz + off + 0.5, x2: o.x + best[1] + 0.5, z2: o.cz + off + 0.5, off: g.int(100) } : { x1: o.cx + off + 0.5, z1: o.z + best[0] + 0.5, x2: o.cx + off + 0.5, z2: o.z + best[1] + 0.5, off: g.int(100) });
    }
  }
  return { rule, w, h, cells, rooms, mobs, spots, start: { x: rooms[0].cx + 0.5, z: rooms[0].cz + 0.5 }, boss, layout, look: floor > 2 ? 1 : 0, decor, solid, traps, seal, blades };
}
/** 이 층을 깨려면 잡아야 하는 몬스터: 보스, 보스가 없으면 마지막 방의 정예 */
export const goalOf = (f: Floor): number => f.mobs.length - 1;
/** 이 층의 목표에 가장 빨리 손이 닿는 시간(ms). 이보다 빨리 깼다는 결과만 거짓이다.
 * 넉넉하게 잡아 정직한 사람은 절대 걸리지 않는다: 가장 짧은 길을, 가장 빠른 직업이 이동 속도를 끝까지 올리고 모든 가속을 겹친 채 달린다 */
export function leastMs(f: Floor): number {
  const D = new Int32Array(f.w * f.h).fill(1e9), g = f.mobs[goalOf(f)], at = (p: { x: number; z: number }) => Math.floor(p.z) * f.w + Math.floor(p.x), ok = (i: number) => f.cells[i] === 1 || f.cells[i] === 3, q = [at(f.start)]; D[q[0]] = 0;
  // 칸 사이는 5, 비스듬히는 7. 여덟 방향으로만 걸은 길은 곧은 길보다 많아야 8% 길다
  for (let k = 0; k < q.length; k++) { const c = q[k]; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const n = c + dx + dz * f.w, d = D[c] + (dx && dz ? 7 : 5); if (d >= D[n] || !ok(n) || !ok(c + dx) || !ok(c + dz * f.w)) continue; D[n] = d; q.push(n); } }
  if (D[at(g)] === 1e9) return RUSH.least;
  const far = (D[at(g)] / 5) * 0.92 - RUSH.free, swift = f.spots.some((s) => s.kind === 'shrine') ? 1.25 : 1;
  return Math.max(RUSH.least, Math.round((far / (RUSH.speed * swift)) * 1000));
}
/** 바람 기사 5.7 × 신발 1.35 × 궁극기 1.2 × 전설 신발 1.25 × 질풍의 층 1.15. free = 돌진 두세 번(12) + 멀리서 닿는 공격(12) */
const RUSH = { speed: 5.7 * 1.35 * 1.2 * 1.25 * 1.15, free: 24, least: 2000 };
