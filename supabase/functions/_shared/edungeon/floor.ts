/**
 * 던전 한 층 만들기: 짜임새(갈래 · 계단 · 고리 · 별 · 벌판)와 방 모양을 뽑아 방 6~8개를 잇고 몬스터를 놓는다. 씨앗이 같으면 기기와 서버에서 똑같다 (정수 난수만 쓴다).
 * 서버는 이 목록으로 '누구를 잡았나'(번호)를 확인하고, 떨어질 장비를 번호마다 정해 둔다.
 */
import { FIND, PACK, ROLES, SHRINES, TRAITS, type Role } from './data.ts';
import { KIN_PCT, RULES, RULE_PCT, type RuleId } from './foes.ts';
import { Rng } from './rng.ts';

/** 한 칸 = 1 (미터쯤) */
export interface Room { x: number; z: number; w: number; h: number; cx: number; cz: number }
export interface MobSpot { role: Role; x: number; z: number; room: number; /** 0 보통 · 1 … TRAITS 번호 */ trait: number; /** 변종 0 ~ 2 (foes.ts VARY) */ v?: number; /** 다른 지역에서 온 몬스터 */ kin?: number; /** 떼의 층: 작고 약하다 */ tiny?: boolean }
/** 상자(v: 0 나무 · 1 황금)와 성소(v: SHRINES 번호) */
export interface Spot { kind: 'chest' | 'shrine'; v: number; x: number; z: number; room: number }
export type Layout = 'walk' | 'stair' | 'loop' | 'star' | 'field';
export interface Floor {
  w: number; h: number;
  /** 0 벽 · 1 걸을 수 있다 · 2 가운데 조형물(막힘) · 3 못(용암 · 물 · 구덩이: 못 걷지만 화살과 눈길은 넘어간다) */ cells: Uint8Array;
  rooms: Room[]; mobs: MobSpot[]; spots: Spot[]; start: { x: number; z: number }; boss: boolean;
  layout: Layout; /** 지역마다 두 가지 모습 (앞 두 층 · 뒤 세 층) */ look: number; /** 가운데 조형물 자리 */ decor: { x: number; z: number }[]; /** 특별 규칙 (RULES 번호) */ rule: number;
}
const STEP = 23, LAYOUTS: Layout[] = ['walk', 'stair', 'loop', 'star', 'field'];
type P = [number, number];

/** 방 자리와 이음: 0번이 들어온 방, 맨 뒤가 목표의 방 */
function plan(r: Rng, layout: Layout, boss: boolean): { at: P[]; links: P[] } {
  const side = r.chance(50) ? 1 : -1;
  if (layout === 'stair') { const at: P[] = [[0, 0]], n = boss ? 4 : 7 + r.int(2); while (at.length < n) { const [x, z] = at[at.length - 1]; at.push(at.length % 2 ? [x, z - 1] : [x + side, z]); } return { at, links: at.slice(1).map((_, i): P => [i, i + 1]) }; }
  if (layout === 'loop') return { at: [[0, 0], [side, 0], [side, -1], [side, -2], [0, -2], [0, -1], [r.chance(50) ? 0 : side, -3]], links: [] };
  if (layout === 'star') { const at: P[] = [[0, 0], [0, -1], [-1, -1], [1, -1], [0, -2]], links: P[] = [[0, 1], [1, 2], [1, 3], [1, 4]]; at.push([side, -2]); links.push([4, 5]); if (r.chance(50)) { at.push([-side, -2]); links.push([4, 6]); } at.push([0, -3]); links.push([4, at.length - 1]); return { at, links }; }
  if (layout === 'field') return { at: [[0, 0], [side, 0], [0, -1], [side, -1], [0, -2], [side, -2], [r.chance(50) ? 0 : side, -3]], links: [[0, 1], [0, 2], [1, 3], [2, 3], [2, 4], [3, 5], [4, 5]] };
  // 바둑판 위를 되짚지 않고 걷는다. 막히면 지나온 방에서 갈라진다
  const n = boss ? 4 : 6 + r.int(3), at: P[] = [[0, 0]], links: P[] = [], used = new Set(['0,0']), D: P[] = [[1, 0], [0, -1], [-1, 0], [0, -1]];
  while (at.length < n) {
    let p = at.length - 1, ok = false;
    if (at.length > 2 && at.length < n - 1 && r.chance(25)) p = r.int(at.length);
    for (let t = 0; t < 12 && !ok; t++) { const [dx, dz] = D[r.int(4)], q: P = [at[p][0] + dx, at[p][1] + dz]; if (used.has(q.join())) continue; used.add(q.join()); links.push([p, at.length]); at.push(q); ok = true; }
    if (!ok) { p = at.length - 1; const q: P = [at[p][0], Math.min(...at.map((a) => a[1])) - 1]; used.add(q.join()); links.push([p, at.length]); at.push(q); }
  }
  return { at, links };
}

/** region: 정예의 종류를 고른다 (첫 지역 앞 층은 쉬운 셋만). wild: 0 보통 · 1 악몽 · 2 지옥 (변종 · 섞임 · 특별 규칙) */
export function genFloor(seed: number, floor: number, boss: boolean, region = 0, wild = 0): Floor {
  const r = new Rng(seed);
  const layout: Layout = !region && floor === 1 ? 'walk' : boss ? LAYOUTS[r.int(2)] : LAYOUTS[r.int(5)];
  const { at, links } = plan(r, layout, boss), n = at.length; if (layout === 'field') links.push([at[6][0] ? 5 : 4, 6]);
  if (layout === 'loop') { for (let i = 0; i < 6; i++) links.push([i, (i + 1) % 6]); links.push([at[6][0] ? 3 : 4, 6]); }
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
    return { x, z, w: rw, h: rh, cx: x + (rw >> 1), cz: z + (rh >> 1) };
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
  const decor: Floor['decor'] = []; let base = cut();
  rooms.forEach((o, i) => {
    if (i === 0 || (boss && i === n - 1)) return;
    const was = cells.slice(), dn = decor.length, fill = (x: number, z: number, ww: number, hh: number, v: number) => { for (let j = z; j < z + hh; j++) for (let q = x; q < x + ww; q++) if (cells[j * w + q] === 1) cells[j * w + q] = v; };
    const kind = r.int(7), small = Math.min(o.w, o.h) < 15;
    if (kind <= 1) for (let k = 1 + r.int(3); k > 0; k--) { const px = o.x + 2 + r.int(o.w - 5), pz = o.z + 2 + r.int(o.h - 5); if (Math.abs(px - o.cx) >= 4 && Math.abs(pz - o.cz) >= 4) fill(px, pz, 2, 2, 0); }
    else if (kind === 2) for (const [a, b] of [[-5, -5], [4, -5], [-5, 4], [4, 4]]) fill(o.cx + a, o.cz + b, 2, 2, 0);
    else if (kind === 3) for (let q = 2; q < o.w - 2; q += 4) for (const z of [o.cz - 4, o.cz + 4]) fill(o.x + q, z, 1, 1, 0);
    else if (kind === 4) { fill(o.cx - 1, o.cz - 1, 3, 3, 2); decor.push({ x: o.cx + 0.5, z: o.cz + 0.5 }); }
    else if (kind === 5) { const s = small ? 3 : 5 + r.int(2) * 2; for (let j = 0; j < s; j++) for (let q = 0; q < s; q++) if (s === 3 || !((q === 0 || q === s - 1) && (j === 0 || j === s - 1))) fill(o.cx - (s >> 1) + q, o.cz - (s >> 1) + j, 1, 1, 3); }
    else { const off = (r.chance(50) ? 1 : -1) * 4; if (r.chance(50)) { fill(o.cx + off - 1, o.z, 2, o.cz - 2 - o.z, 3); fill(o.cx + off - 1, o.cz + 2, 2, o.z + o.h - o.cz - 2, 3); } else { fill(o.x, o.cz + off - 1, o.cx - 2 - o.x, 2, 3); fill(o.cx + 2, o.cz + off - 1, o.x + o.w - o.cx - 2, 2, 3); } }
    const now = cut(); if (now > base) { cells = was; decor.length = dn; } else base = now;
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
  const pack = (room: number) => {
    // 첫 층들은 한 가지씩 배운다: 1층 돌격형, 2층부터 원거리형, 3층부터 자폭형, 4층부터 방패형
    for (const role of ROLES) {
      if ((role === 'shoot' && floor < 2) || (role === 'bomb' && floor < 3) || (role === 'shield' && floor < 4)) continue;
      const [lo, hi] = PACK[role as 'rush'];
      for (let k = lo + r.int(hi - lo + 1); k > 0; k--) put(role, room);
    }
  };
  for (let i = 1; i < n; i++) {
    const last = i === n - 1;
    if (last && boss) { mobs.push({ role: 'boss', ...middle(rooms[i]), room: i, trait: 0 }); continue; }
    // 한 방에 두 무리: 20~30마리가 한데 몰린다 (한 층 4~6분). 보스 층은 길을 짧게
    // 처음 두 층은 한 방 걸러 한 무리만
    pack(i); if (!boss && (region || floor > 2 || i % 2 === 0)) pack(i);
    // 마지막 방은 반드시, 다른 방은 열에 넷꼴로 정예
    if (last || r.chance(floor < 3 && !region ? 25 : 40)) put(ROLES[r.int(floor < 4 ? 2 : 3)], i, 1 + r.int(kinds));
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
  if (q.chance(FIND.shrine)) place('shrine', q.int(SHRINES.length), mid());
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
  return { rule, w, h, cells, rooms, mobs, spots, start: { x: rooms[0].cx + 0.5, z: rooms[0].cz + 0.5 }, boss, layout, look: floor > 2 ? 1 : 0, decor };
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
