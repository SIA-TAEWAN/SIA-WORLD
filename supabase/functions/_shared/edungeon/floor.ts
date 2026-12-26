/**
 * 던전 한 층 만들기: 방 5~7개를 무작위로 잇고 몬스터를 놓는다. 씨앗이 같으면 기기와 서버에서 똑같다 (정수 난수만 쓴다).
 * 서버는 이 목록으로 '누구를 잡았나'(번호)를 확인하고, 떨어질 장비를 번호마다 정해 둔다.
 */
import { PACK, ROLES, type Role } from './data.ts';
import { Rng } from './rng.ts';

/** 한 칸 = 1 (미터쯤) */
export interface Room { x: number; z: number; w: number; h: number; cx: number; cz: number }
export interface MobSpot { role: Role; x: number; z: number; room: number; /** 0 보통 · 1 빠름 · 2 단단함 · 3 원소 폭발 */ trait: number }
export interface Floor { w: number; h: number; /** 1 = 걸을 수 있다 */ cells: Uint8Array; rooms: Room[]; mobs: MobSpot[]; start: { x: number; z: number }; boss: boolean }
const STEP = 23;

export function genFloor(seed: number, floor: number, boss: boolean): Floor {
  const r = new Rng(seed);
  const n = boss ? 4 : 5 + r.int(3);
  // 방 자리: 바둑판 위를 되짚지 않고 걷는다. 막히면 지나온 방에서 갈라진다
  const at: [number, number][] = [[0, 0]];
  const from = [-1];
  const used = new Set(['0,0']);
  const D: [number, number][] = [[1, 0], [0, -1], [-1, 0], [0, -1]];
  while (at.length < n) {
    let p = at.length - 1;
    if (at.length > 2 && at.length < n - 1 && r.chance(25)) p = r.int(at.length);
    let ok = false;
    for (let t = 0; t < 12 && !ok; t++) {
      const [dx, dz] = D[r.int(4)];
      const q: [number, number] = [at[p][0] + dx, at[p][1] + dz];
      if (used.has(q.join())) continue;
      used.add(q.join()); at.push(q); from.push(p); ok = true;
    }
    if (!ok) { const q: [number, number] = [at[p][0], Math.min(...at.map((a) => a[1])) - 1]; used.add(q.join()); at.push(q); from.push(at.length - 2); }
  }
  const x0 = Math.min(...at.map((a) => a[0])), z0 = Math.min(...at.map((a) => a[1]));
  const w = (Math.max(...at.map((a) => a[0])) - x0 + 1) * STEP + 2, h = (Math.max(...at.map((a) => a[1])) - z0 + 1) * STEP + 2;
  const cells = new Uint8Array(w * h);
  const dig = (x: number, z: number, ww: number, hh: number) => { for (let j = z; j < z + hh; j++) for (let i = x; i < x + ww; i++) if (i > 0 && j > 0 && i < w - 1 && j < h - 1) cells[j * w + i] = 1; };
  const rooms = at.map(([gx, gz], i): Room => {
    const big = boss && i === n - 1;
    const rw = i === 0 ? 11 : big ? 19 : 13 + r.int(5), rh = i === 0 ? 11 : big ? 19 : 13 + r.int(5);
    const x = (gx - x0) * STEP + 1 + ((STEP - rw) >> 1), z = (gz - z0) * STEP + 1 + ((STEP - rh) >> 1);
    dig(x, z, rw, rh);
    return { x, z, w: rw, h: rh, cx: x + (rw >> 1), cz: z + (rh >> 1) };
  });
  // 길: 너비 4, ㄱ자
  for (let i = 1; i < n; i++) {
    const a = rooms[from[i]], b = rooms[i];
    dig(Math.min(a.cx, b.cx) - 2, a.cz - 2, Math.abs(a.cx - b.cx) + 4, 4);
    dig(b.cx - 2, Math.min(a.cz, b.cz) - 2, 4, Math.abs(a.cz - b.cz) + 4);
  }
  // 기둥: 방 안쪽에 2×2 (가운데 · 가장자리 · 길목은 비운다)
  rooms.forEach((o, i) => {
    if (i === 0 || (boss && i === n - 1)) return;
    for (let k = r.int(3); k > 0; k--) {
      const px = o.x + 2 + r.int(o.w - 5), pz = o.z + 2 + r.int(o.h - 5);
      if (Math.abs(px - o.cx) < 4 || Math.abs(pz - o.cz) < 4) continue;
      for (let j = 0; j < 2; j++) for (let q = 0; q < 2; q++) cells[(pz + j) * w + px + q] = 0;
    }
  });
  const mobs: MobSpot[] = [];
  const put = (role: Role, room: number, trait = 0) => {
    const o = rooms[room];
    for (let t = 0; t < 20; t++) {
      const x = o.x + 2 + r.int(o.w - 4), z = o.z + 2 + r.int(o.h - 4);
      if (cells[z * w + x]) { mobs.push({ role, x: x + 0.5, z: z + 0.5, room, trait }); return; }
    }
    mobs.push({ role, x: o.cx + 0.5, z: o.cz + 0.5, room, trait });
  };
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
    if (last && boss) { mobs.push({ role: 'boss', x: rooms[i].cx + 0.5, z: rooms[i].cz + 0.5, room: i, trait: 0 }); continue; }
    // 한 방에 두 무리: 20~30마리가 한데 몰린다 (한 층 3~5분). 보스 층은 길을 짧게
    pack(i); if (!boss) pack(i);
    // 마지막 방은 반드시, 다른 방은 넷에 하나꼴로 정예
    if (last || r.chance(25)) put(ROLES[r.int(floor < 4 ? 2 : 3)], i, 1 + r.int(3));
  }
  return { w, h, cells, rooms, mobs, start: { x: rooms[0].cx + 0.5, z: rooms[0].cz + 0.5 }, boss };
}
/** 이 층을 깨려면 잡아야 하는 몬스터: 보스, 보스가 없으면 마지막 방의 정예 */
export const goalOf = (f: Floor): number => f.mobs.length - 1;
