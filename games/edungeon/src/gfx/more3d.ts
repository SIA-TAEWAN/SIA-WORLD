/**
 * 나중에 더한 3D 모델: 몬스터 변종 30종 · 악몽과 지옥의 보스 열 · 아기 보스(펫) 다섯. 그 층과 난이도에 나오는 것만 그때 받는다.
 * boss3d.ts · mob3d.ts 는 멈춘 종(games/ebell)도 빌려 쓰므로, 던전에만 필요한 파일이 그쪽 빌드에 딸려 가지 않게 따로 둔다.
 */
import { BODIES, ss, type Rig } from './boss3d';
import { FILES, LOOKS, tail, top, type Look } from './mob3d';

const name = (k: string): string => k.slice(k.lastIndexOf('/') + 1);
const SIDE = -Math.PI / 2;

// ── 몬스터 변종 ── 이름은 지역-역할 + 변종의 모델 끝 번호 (mob3d.ts 의 ALT)
for (const [k, v] of Object.entries(import.meta.glob<string>('../art/foe-*.{glb,webp}', { eager: true, query: '?url', import: 'default' }))) FILES[name(k).slice(4)] = v;
/** 멈춘 종의 적을 그대로 빌린다 (파일은 games/ebell 것) */
const KIN: Record<string, string> = { vwolf: '3-rush3', vlizard: '3-shoot3', sentinel: '3-shield2', spark: '3-bomb3', nrush: '4-rush3', nshoot: '4-shoot3', nshield: '4-shield2', nfly: '4-shield3' };
for (const [k, v] of Object.entries(import.meta.glob<string>('../../../ebell/src/art/foe/{vwolf,vlizard,sentinel,spark,nrush,nshoot,nshield,nfly}.{glb,webp}', { eager: true, query: '?url', import: 'default' }))) { const [n, x] = name(k).split('.'); FILES[`${KIN[n]}.${x}`] = v; }
/** 옆으로 벌린 것(날개 · 팔)이 흔들린다 */ const wing = (from: number, k: number) => (x: number): number => ss(from, from + 0.3, Math.abs(x)) * k;
const MORE: Record<string, Look> = {
  '0-rush3': { h: 1.3, hip: 0.4, four: true, sway: tail(-0.5) }, '0-shoot3': { h: 1.3, yaw: SIDE, hip: 0.3, four: true, sway: (_x, y) => ss(0.6, 1, y) * 0.05 },
  '0-shield2': { h: 1.85, hip: 0.3 }, '0-shield3': { h: 1.7, hip: 0.25 }, '0-bomb2': { h: 1.45, hip: 0.2, sway: top(0.75, 0.06) }, '0-bomb3': { h: 1.4, hip: 0.2, sway: top(0.72) },
  '1-rush3': { h: 1.15, yaw: SIDE, sway: tail(-0.3) }, '1-shoot3': { h: 1.6, hip: 0.25, four: true, sway: top(0.5, 0.05) },
  '1-shield2': { h: 1.2, hip: 0.25, four: true }, '1-shield3': { h: 1.55, hip: 0.32 }, '1-bomb2': { h: 1.35, yaw: SIDE, hip: 0.16, sway: top(0.8, 0.05) }, '1-bomb3': { h: 1.35, up: 0.2, sway: (_x, y) => ss(0.4, 0, y) * 0.09 },
  '2-rush3': { h: 1.45, hip: 0.35, four: true, sway: tail(-0.4) }, '2-shoot3': { h: 1.4, hip: 0.12, sway: wing(0.3, 0.06) },
  '2-shield2': { h: 1.45, hip: 0.32, four: true }, '2-shield3': { h: 1.25, hip: 0.25, four: true }, '2-bomb2': { h: 1.5, hip: 0.13, sway: top(0.85) }, '2-bomb3': { h: 1.2, hip: 0.25, four: true },
  '3-rush3': { h: 1.25, hip: 0.3, four: true, sway: tail(-0.3) }, '3-shoot3': { h: 1.15, hip: 0.3, four: true, sway: tail(-0.3) },
  '3-shield2': { h: 1.75, hip: 0.3 }, '3-shield3': { h: 1.75, hip: 0.3 }, '3-bomb2': { h: 1.5, yaw: SIDE, hip: 0.3 }, '3-bomb3': { h: 1.3, up: 0.25, sway: top(0.65, 0.06) },
  '4-rush3': { h: 1.3, hip: 0.3, four: true }, '4-shoot3': { h: 1.45, hip: 0.13 }, '4-shield2': { h: 1.75, hip: 0.3 }, '4-shield3': { h: 1.3, up: 0.2, sway: wing(0, 0.05) },
  '4-bomb2': { h: 1.3, up: 0.2, sway: top(0.75, 0.06) }, '4-bomb3': { h: 1.1, yaw: SIDE, up: 0.35, sway: wing(0.2, 0.12) },
};
for (const [n, L] of Object.entries(MORE)) if (FILES[n + '.glb']) LOOKS[n] = L;

// ── 보스와 펫 ──
const ART = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/{wild,pet}-*.{glb,webp}', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [name(k), v]));
/** 다리 하나의 몫: 높이 hi 아래 · 가운데에서 벌어진 쪽 */ const leg = (y: number, a: number, hi: number): number => ss(hi, hi - 0.08, y) * ss(0.02, 0.06, a);
/** 용 둘은 자세가 같다 */
const DRAGON: Omit<Rig, 'foot'> = { size: 5.6, mid: 0.2, yaw: SIDE, at: { head: [0, -0.06, 0.3], armR: [0.12, -0.14, 0.34], legR: [0.12, -0.14, 0.1], wingR: [0.08, -0.03, 0.18], tail: [0, -0.14, 0] },
  w: (_x, y, z, a) => { const wingR = z < 0.24 || y > 0.15 ? Math.max(ss(0.09, 0.14, a) * ss(-0.1, -0.02, y), y > -0.13 ? ss(0.15, 0.19, a) : 0, y > 0.2 && z < 0.21 ? ss(0.03, 0.05, a) : 0) : 0, zc = 0.24 - 0.1 * y;
    return { wingR, head: ss(-0.08, 0.04, y) * ss(zc - 0.04, zc + 0.04, z) * (1 - wingR), tail: y < 0.02 ? ss(0, -0.25, z) * (1 - wingR) : 0, armR: leg(y, a, -0.14) * ss(0.22, 0.28, z), legR: leg(y, a, -0.15) * ss(0.22, 0.18, z) * ss(-0.03, 0.02, z) }; } };
/** 슬라임의 팔: 앞에 붙은 둥근 덩어리 */ const blob = (a: number, y: number, z: number, [cx, cy, cz, r, rz]: number[]): number => ss(1.12, 0.95, Math.hypot((a - cx) / r, (y - cy) / r, (z - cz) / rz));
const RIGS: Record<string, Rig> = {
  'wild-0n': { size: 5.4, mid: 0.2, foot: 0.348, yaw: SIDE, at: { head: [0, 0, 0.3], armR: [0.12, -0.14, 0.37], legR: [0.11, -0.1, -0.02], tail: [0, -0.04, -0.12] },
    w: (_x, y, z, a) => { const tail = y > -0.2 ? ss(-0.11, -0.2, z) : 0; return { tail, head: ss(-0.02, 0.08, y) * ss(0.02, 0.14, z), armR: leg(y, a, -0.14) * ss(0.2, 0.27, z), legR: leg(y, a, -0.1) * ss(0.12, 0.05, z) * (1 - tail) }; } },
  'wild-0h': { size: 5.2, mid: 0.15, foot: 0.383, yaw: SIDE, at: { head: [0, 0, 0.28], armR: [0.11, -0.14, 0.34], legR: [0.11, -0.12, -0.06], tail: [0, -0.04, -0.12] },
    w: (_x, y, z, a) => { const tail = y > -0.19 ? ss(-0.11, -0.2, z) : 0; return { tail, head: ss(-0.04, 0.08, y) * ss(0.15, 0.26, z), armR: leg(y, a, -0.15) * ss(0.18, 0.26, z), legR: leg(y, a, -0.15) * ss(0.14, 0.08, z) * (1 - tail) }; } },
  'wild-1n': { size: 3.8, mid: 0, foot: 0.472, at: { head: [0, 0.14, 0.05], armR: [0.2, -0.17, 0.2] },
    w: (_x, y, z, a) => { const t = 0.115 + 0.12 * z; return { head: ss(t, t + 0.05, y) * ss(0.33, 0.29, a), armR: blob(a, y, z, [0.265, -0.185, 0.33, 0.1, 0.12]) }; } },
  'wild-1h': { size: 3.9, mid: 0, foot: 0.463, at: { head: [0, 0.14, -0.02], armR: [0.24, -0.17, 0.1] },
    w: (_x, y, z, a) => { const t = 0.12 + 0.1 * z; return { head: ss(t, t + 0.05, y) * ss(0.36, 0.33, a), armR: blob(a, y, z, [0.31, -0.18, 0.22, 0.1, 0.13]) }; } },
  'wild-2n': { ...DRAGON, foot: 0.359 }, 'wild-2h': { ...DRAGON, foot: 0.35 },
  'wild-3n': { size: 4.1, mid: 0.08, foot: 0.5, arm: [0.02, 0.24], at: { head: [0, 0.17, 0.05], armR: [0.2, 0.12, 0.05], legR: [0.12, -0.15, 0.05] },
    w: (_x, y, z, a) => { const head = ss(0.11, 0.17, y) * (a < 0.155 || y > 0.2 + a * 0.5 ? 1 : 0), armR = y > 0 ? ss(0.14, 0.19, a) * ss(-0.1, -0.04, z) * (1 - head) : 0; return { head, armR, legR: ss(-0.14, -0.22, y) * ss(0.035, 0.06, a) * ss(-0.1, -0.05, z) }; } },
  'wild-3h': { size: 4.1, mid: 0, foot: 0.5, at: { head: [0, 0.17, 0], armR: [0.2, 0.12, 0], legR: [0.12, -0.15, 0] },
    w: (_x, y, _z, a) => { const head = ss(0.11, 0.17, y) * (a < 0.15 || y > 0.235 ? 1 : 0); const k = 0.15 + 0.045 * ss(0.05, -0.05, y) + 0.05 * ss(-0.22, -0.3, y), armR = y > -0.325 ? ss(k, k + 0.03, a) * (1 - head) : 0; return { head, armR, legR: ss(-0.14, -0.22, y) * ss(0.035, 0.06, a) * (1 - armR) }; } },
  'wild-4n': { size: 4.7, mid: 0, foot: 0.5, arm: [0, 0.28, -0.29], at: { head: [0, 0.15, 0], armR: [0.22, 0.12, 0] },
    w: (_x, y, _z, a) => { const e = y * 0.6 - 0.02, head = ss(0.13, 0.18, y) * ss(e + 0.015, e - 0.015, a); return { head, armR: y > 0 ? ss(0.14, 0.2, a) * (1 - head) : 0 }; } },
  'wild-4h': { size: 4.7, mid: 0, foot: 0.5, arm: [0, 0.28, -0.26], at: { head: [0, 0.15, 0], armR: [0.22, 0.12, 0] },
    w: (_x, y, _z, a) => { const e = Math.min(0.212, 0.1 + (y - 0.2) * 1.1), head = ss(0.13, 0.18, y) * ss(e + 0.012, e - 0.012, a); return { head, armR: y > 0 ? ss(0.15, 0.2, a) * (1 - head) : 0 }; } },
  'pet-0': { size: 1.35, mid: 0.12, foot: 0.383, at: { head: [0, -0.1, 0.22], armR: [0.12, -0.2, 0.28], legR: [0.12, -0.2, -0.04], tail: [0, -0.09, -0.08] },
    w: (_x, y, z, a) => { const tail = y > -0.2 ? ss(-0.07, -0.16, z) : 0; return { tail, head: ss(-0.16, -0.04, y) * ss(0.01, 0.09, z), armR: leg(y, a, -0.2) * ss(0.13, 0.2, z), legR: leg(y, a, -0.2) * ss(0.1, 0.04, z) * (1 - tail) }; } },
  'pet-1': { size: 1.15, mid: 0, foot: 0.371, at: { head: [-0.13, 0.15, 0.04], armR: [0.36, -0.16, 0.05] },
    w: (x, y, _z, a) => { const t = 0.18 + 0.38 * x; return { head: x < 0.08 ? ss(t - 0.02, t + 0.02, y) : 0, armR: y < 0 ? ss(0.34, 0.4, a) : 0 }; } },
  'pet-2': { size: 1.35, mid: 0.15, foot: 0.351, yaw: SIDE, at: { head: [0, -0.06, 0.25], armR: [0.1, -0.2, 0.32], legR: [0.1, -0.2, 0.08], wingR: [0.12, -0.06, 0.2], tail: [0, -0.18, 0] },
    w: (_x, y, z, a) => { const wingR = z < 0.24 && y > -0.12 && y < 0.17 ? ss(0.13, 0.19, a) : 0; return { wingR, head: ss(-0.09, 0, y) * ss(0.08, 0.16, z) * (1 - wingR), tail: ss(0.02, -0.12, z), armR: leg(y, a, -0.2) * ss(0.2, 0.27, z), legR: leg(y, a, -0.2) * ss(0.2, 0.14, z) * ss(-0.02, 0.05, z) }; } },
  'pet-3': { size: 1.15, mid: 0.18, foot: 0.5, yaw: SIDE, at: { head: [0, 0, 0.2], armR: [0.22, -0.02, 0.18], legR: [0.13, -0.26, 0.18] },
    w: (_x, y, z, a) => { const armR = z > 0.04 && y > -0.35 && y < 0.09 ? ss(0.18, 0.23, a) : 0; return { armR, head: ss(-0.03, 0.03, y) * (1 - armR), legR: ss(-0.28, -0.35, y) * ss(0.02, 0.06, a) * ss(-0.1, -0.06, z) * (1 - armR) }; } },
  'pet-4': { size: 1.15, mid: 0, foot: 0.5, at: { head: [0, 0.06, 0], armR: [0.2, 0, 0], legR: [0.11, -0.36, 0] },
    w: (_x, y, _z, a) => { const head = ss(0.03, 0.1, y) * (a < 0.19 || y > 0.185 ? 1 : 0), k = 0.18 + 0.05 * ss(-0.08, -0.25, y); return { head, armR: y > -0.285 ? ss(k, k + 0.04, a) * (1 - head) : 0, legR: ss(-0.4, -0.43, y) * ss(0.01, 0.04, a) }; } },
};
for (const [n, rig] of Object.entries(RIGS)) if (ART[n + '.glb']) BODIES[n.startsWith('pet') ? n.replace('-', '') : n.slice(5)] = { files: [ART[n + '.glb'], ART[n + '.webp']], rig };
