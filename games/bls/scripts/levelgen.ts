/**
 * 판 만들기: 판을 '아직 색을 안 정한 솜뭉치' 로 채우고 구덩이를 이리저리 끌면서, 덮은 솜뭉치를 그 구덩이 색으로 정한다
 * → 풀이가 있는 빽빽한 판이 나온다. 그 판을 풀이기(src/bot.ts)로 다시 풀어 기준 움직임(par)을 재고, 장마다 알맞은 어려움을 고른다.
 *
 *   npm run levels -- --pool <장> <나올 파일.json> [후보 수] [씨앗]     장 하나 후보 만들기 (장마다 따로 동시에)
 *   npm run levels -- --build <폴더>                                  폴더의 ch<장>.json 으로 levels.ts 를 처음부터 (아직 내보내기 전에만!)
 *   npm run levels -- --append <폴더> <첫 장> <끝 장>                   뒤에 덧붙이기 (BLS_LEVELS +1)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLORS, DIR_KEYS, DIRS, type Dir } from '../../../supabase/functions/_shared/bls/config.ts';
import { canStep, cover, endMove, parseLevel, shapeCells, stepIn, WILD, type BlsState, type GateDef, type LevelSpec, type PitDef } from '../../../supabase/functions/_shared/bls/engine.ts';
import { LEVELS, type LevelDef } from '../../../supabase/functions/_shared/bls/levels.ts';
import { naiveRun, solve } from '../src/bot.ts';

const here = dirname(fileURLToPath(import.meta.url));
const SHARED = join(here, '../../../supabase/functions/_shared/bls');

type Rnd = () => number;
const rng = (a: number): Rnd => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (R: Rnd, a: number, b: number) => a + Math.floor(R() * (b - a + 1));
const pick = <T>(R: Rnd, l: readonly T[]): T => l[Math.floor(R() * l.length)];
function weighted<T>(R: Rnd, list: readonly [T, number][]): T {
  let s = R() * list.reduce((a, [, w]) => a + w, 0);
  for (const [v, w] of list) { s -= w; if (s <= 0) return v; }
  return list[list.length - 1][0];
}

const S1 = ['x'], S2 = ['xx', 'x/x'], S3 = ['xxx', 'x/x/x'], L3 = ['x./xx', '.x/xx', 'xx/x.', 'xx/.x'], O4 = ['xx/xx'];
const T4 = ['xxx/.x.', '.x./xxx', 'x./xx/x.', '.x/xx/.x'], J4 = ['x./x./xx', '.x/.x/xx', 'xxx/x..', 'xxx/..x', 'x../xxx', '..x/xxx'], P5 = ['.x./xxx/.x.'];

interface Rule {
  w: [number, number]; h: [number, number]; pits: [number, number];
  /** 모양 묶음과 무게 */
  shapes: [string[], number][];
  par: [number, number];
  walls?: number; gates?: [number, number]; crates?: [number, number]; axis?: number; ice?: [number, number]; hide?: boolean; bars?: [number, number]; spikes?: boolean;
  /** 빈 칸 비율 상한 */
  empty?: number;
}
const EASY: Rule['shapes'] = [[S1, 2], [S2, 3]], MID: Rule['shapes'] = [[S1, 2], [S2, 4], [L3, 3]], BIG: Rule['shapes'] = [[S1, 2], [S2, 4], [S3, 2], [L3, 4], [O4, 1]], ALL: Rule['shapes'] = [[S1, 3], [S2, 4], [S3, 2], [L3, 4], [O4, 2], [T4, 1], [J4, 1], [P5, 0.5]];
/** 장(10판)마다: 새 장치는 나온 장에서 쉬운 판으로 먼저 보인다 */
export function chapterRule(ch: number): Rule {
  const R: Record<number, Rule> = {
    1: { w: [4, 5], h: [5, 6], pits: [2, 3], shapes: EASY, par: [2, 5], empty: 0.3 },
    2: { w: [5, 5], h: [6, 6], pits: [3, 4], shapes: MID, par: [4, 7], empty: 0.22 },
    3: { w: [5, 6], h: [6, 7], pits: [4, 4], shapes: BIG, par: [5, 9], empty: 0.2 },
    4: { w: [6, 7], h: [6, 7], pits: [4, 5], shapes: BIG, par: [5, 9], walls: 1 },
    5: { w: [5, 6], h: [6, 7], pits: [3, 5], shapes: BIG, par: [4, 9], gates: [1, 2] },
    6: { w: [6, 7], h: [7, 7], pits: [4, 5], shapes: BIG, par: [6, 11], walls: 0.6, gates: [1, 2] },
    7: { w: [5, 6], h: [6, 7], pits: [4, 5], shapes: BIG, par: [5, 10], crates: [2, 4] },
    8: { w: [6, 7], h: [7, 8], pits: [5, 6], shapes: BIG, par: [7, 13], walls: 0.6, gates: [0, 2], crates: [0, 4] },
    9: { w: [5, 6], h: [6, 7], pits: [4, 5], shapes: BIG, par: [6, 11], axis: 0.5 },
    10: { w: [6, 7], h: [7, 8], pits: [5, 6], shapes: ALL, par: [8, 14], axis: 0.3, walls: 0.5, gates: [0, 2] },
    11: { w: [5, 6], h: [7, 7], pits: [4, 5], shapes: BIG, par: [6, 11], ice: [1, 2] },
    12: { w: [6, 7], h: [7, 8], pits: [5, 6], shapes: ALL, par: [8, 15], ice: [1, 2], crates: [0, 4], walls: 0.5 },
    13: { w: [6, 6], h: [7, 8], pits: [4, 5], shapes: BIG, par: [7, 13], bars: [1, 2] },
    14: { w: [6, 7], h: [8, 8], pits: [5, 7], shapes: ALL, par: [8, 16], bars: [0, 1], gates: [0, 2], axis: 0.2, walls: 0.4 },
    15: { w: [6, 7], h: [7, 8], pits: [5, 6], shapes: BIG, par: [7, 14], ice: [1, 2], hide: true, gates: [0, 1] },
    16: { w: [6, 7], h: [7, 8], pits: [4, 6], shapes: BIG, par: [8, 15], spikes: true },
    17: { w: [7, 7], h: [8, 9], pits: [6, 7], shapes: ALL, par: [9, 18], walls: 0.6, gates: [0, 2], crates: [0, 4], ice: [0, 1] },
    18: { w: [7, 7], h: [8, 9], pits: [6, 7], shapes: ALL, par: [9, 19], spikes: true, bars: [0, 1], axis: 0.2, gates: [0, 2] },
    19: { w: [7, 8], h: [8, 9], pits: [6, 8], shapes: ALL, par: [10, 21], walls: 0.6, gates: [1, 3], crates: [0, 5], ice: [0, 2], hide: true, axis: 0.15 },
    20: { w: [7, 8], h: [9, 10], pits: [7, 8], shapes: ALL, par: [10, 24], walls: 0.6, gates: [1, 3], crates: [0, 6], ice: [1, 2], hide: true, axis: 0.15, bars: [0, 1] },
  };
  return R[Math.min(20, ch)];
}

/** 벽 무늬 (좌우 대칭) */
function wallMask(R: Rnd, w: number, h: number): boolean[] {
  const m = new Array<boolean>(w * h).fill(false);
  const set = (r: number, c: number) => { if (r >= 0 && c >= 0 && r < h && c < w) { m[r * w + c] = true; m[r * w + (w - 1 - c)] = true; } };
  const mid = w >> 1;
  switch (int(R, 0, 5)) {
    case 0: set(0, 0); set(h - 1, 0); if (R() < 0.5) { set(0, 1); set(1, 0); } break;
    case 1: if (w % 2) { set(0, mid); set(1, mid); if (R() < 0.5) set(h - 1, mid); } else set(0, 0); break;
    case 2: set(h >> 1, 0); if (R() < 0.5) set((h >> 1) - 1, 0); break;
    case 3: if (w % 2) { set(h >> 1, mid); if (h % 2 === 0) set((h >> 1) - 1, mid); } else { set(h >> 1, mid); } break;
    case 4: set(h - 1, 0); set(h - 1, 1); set(h - 2, 0); break;
    default: set(0, 0); set(0, 1); break;
  }
  return m;
}

/** 후보 하나 (실패하면 null) */
export function generate(R: Rnd, rule: Rule): LevelSpec | null {
  const w = int(R, ...rule.w), h = int(R, ...rule.h), n = w * h;
  const wall = rule.walls && R() < rule.walls ? wallMask(R, w, h) : new Array<boolean>(n).fill(false);
  const ch: string[] = wall.map(b => (b ? '#' : '.'));
  // 가시 줄
  if (rule.spikes) {
    const r = int(R, 2, h - 3);
    const half = int(R, 0, 2);
    for (let c = 0; c < w; c++) if (ch[r * w + c] === '.') ch[r * w + c] = half === 0 ? '^' : half === 1 ? (c < w >> 1 ? '^' : 'v') : 'v';
  }
  const taken = ch.map(c => c !== '.');
  const place = (shape: string): [number, number] | null => {
    const cs = shapeCells(shape);
    for (let t = 0; t < 40; t++) {
      const r = int(R, 0, h - 1), c = int(R, 0, w - 1);
      if (cs.every(([a, b]) => r + a < h && c + b < w && !taken[(r + a) * w + c + b])) { for (const [a, b] of cs) taken[(r + a) * w + c + b] = true; return [r, c]; }
    }
    return null;
  };
  const np = int(R, ...rule.pits);
  const cols = [...COLORS].sort(() => R() - 0.5);
  const pits: PitDef[] = [];
  const shapeOf = () => pick(R, weighted(R, rule.shapes));
  for (let i = 0; i < np; i++) {
    const shape = shapeOf(), at = place(shape);
    if (!at) return null;
    pits.push({ color: cols[i], shape, r: at[0], c: at[1], n: 1, ...(rule.axis && R() < rule.axis ? { axis: R() < 0.5 ? 'h' as const : 'v' as const } : {}) });
  }
  const nIce = rule.ice ? Math.min(int(R, ...rule.ice), np - 2) : 0;
  for (let i = 0; i < nIce; i++) { const p = pits[np - 1 - i]; p.ice = int(R, 1, Math.min(3, np - nIce)); if (rule.hide && R() < 0.7) p.hide = true; }
  const nBar = rule.bars ? int(R, ...rule.bars) : 0;
  for (let i = 0; i < nBar; i++) {
    const hz = R() < 0.5, shape = hz ? pick(R, ['xx', 'xxx']) : pick(R, ['x/x', 'x/x/x']), at = place(shape);
    if (!at) return null;
    pits.push({ color: 'z', shape, r: at[0], c: at[1], n: 0, axis: hz ? 'h' : 'v' });
  }
  const nCrate = rule.crates ? int(R, ...rule.crates) : 0;
  for (let i = 0; i < nCrate; i++) { const at = place('x'); if (at) ch[at[0] * w + at[1]] = R() < 0.2 ? '2' : '1'; }
  const gates: GateDef[] = [];
  const nGate = rule.gates ? int(R, ...rule.gates) : 0;
  for (let i = 0; i < nGate * 6 && gates.length < nGate; i++) {
    const side = pick(R, DIR_KEYS);
    const r = side === 'u' ? 0 : side === 'd' ? h - 1 : int(R, 0, h - 1), c = side === 'l' ? 0 : side === 'r' ? w - 1 : int(R, 0, w - 1);
    if (taken[r * w + c] || gates.some(g => Math.abs(g.r - r) + Math.abs(g.c - c) < 2)) continue;
    gates.push({ side, r, c, q: 'a'.repeat(int(R, 2, 4)) });
  }

  // 색을 안 정한 솜뭉치로 채운 판
  const rows = Array.from({ length: h }, (_, r) => ch.slice(r * w, r * w + w).join(''));
  const st: BlsState = parseLevel({ rows, pits, gates });
  const color = new Map<number, string>();
  let token = WILD;
  for (let i = 0; i < n; i++) if (!taken[i]) { st.cell[i] = token++; }
  const cellToken = st.cell.slice();
  st.board.gates.forEach(g => { g.q = g.q.map(() => token++); });
  const total = st.fluffs = token - WILD;
  st.solved = false;
  st.left = pits.map(p => (p.color === 'z' ? 0 : 999));
  // 구덩이마다 몫
  const weights = pits.map(p => (p.color === 'z' ? 0 : 0.5 + R() + shapeCells(p.shape).length * 0.15));
  const sumW = weights.reduce((a, b) => a + b, 0);
  const quota = weights.map(x => Math.max(2, Math.round((total * x) / sumW)));
  const ate = pits.map(() => 0);
  let last = -1;
  for (let drags = 0; drags < 70 && st.fluffs > 0; drags++) {
    const cov = cover(st);
    const can = pits.map((_, i) => i).filter(i => DIR_KEYS.some(d => canStep(st, i, d, cov)));
    if (!can.length) break;
    const p = weighted(R, can.map(i => [i, (i === last ? 0.15 : 1) * (pits[i].color === 'z' ? 0.5 : 1)] as [number, number]));
    last = p;
    const eatCap = int(R, 1, 7), len = int(R, 2, 16);
    let got = 0, prev: Dir | null = null;
    for (let k = 0; k < len && got < eatCap; k++) {
      const opts = DIR_KEYS.filter(d => canStep(st, p, d)).map(d => {
        const food = foodAt(st, p, d);
        const back = prev && DIRS[prev][0] === -DIRS[d][0] && DIRS[prev][1] === -DIRS[d][1];
        return [d, (food ? 4 : 1) * (d === prev ? 2 : 1) * (back ? 0.1 : 1)] as [Dir, number];
      });
      if (!opts.length) break;
      const d = weighted(R, opts), food = foodAt(st, p, d);
      if (food && ate[p] + food >= quota[p]) st.left[p] = food;
      const ev = stepIn(st, p, d)!;
      for (const e of ev.ate) color.set(e.color, pits[p].color);
      ate[p] += ev.ate.length; got += ev.ate.length; prev = d;
      if (st.pr[p] < 0) break;
      if (st.left[p] !== 0) st.left[p] = pits[p].color === 'z' ? 0 : 999;
    }
    endMove(st);
  }
  if (pits.some((p, i) => p.color !== 'z' && ate[i] < 2)) return null;
  const out = ch.slice();
  let empties = 0, floor = 0;
  for (let i = 0; i < n; i++) if (cellToken[i] >= WILD) { floor++; const c = color.get(cellToken[i]); if (c) out[i] = c; else empties++; }
  if (empties / Math.max(1, floor) > (rule.empty ?? 0.18)) return null;
  const gs: GateDef[] = [];
  for (let g = 0; g < gates.length; g++) {
    const q = st.board.gates[g].q.map(t => color.get(t)).filter(Boolean).join('');
    if (q) gs.push({ ...gates[g], q });
  }
  if (gates.length && !gs.length) return null;
  const ps = pits.map((p, i) => ({ ...p, n: p.color === 'z' ? 0 : ate[i] }));
  // 얼음이 풀릴 만큼 다른 구덩이가 있어야 한다 (풀이기가 마저 확인)
  return { rows: Array.from({ length: h }, (_, r) => out.slice(r * w, r * w + w).join('')), pits: ps, ...(gs.length ? { gates: gs } : {}) };
}
function foodAt(st: BlsState, p: number, d: Dir): number {
  const { w, cells } = st.board;
  return cells[p].filter(([r, c]) => st.cell[(st.pr[p] + DIRS[d][0] + r) * w + st.pc[p] + DIRS[d][1] + c] > 0).length;
}

type Cand = LevelSpec & { par: number; score: number };
/** 어려움: 기준 움직임 + 서툰 사람이 그보다 얼마나 더 헤매나 (naiveRun 30번 평균) */
function rate(spec: LevelSpec, par: number, R: Rnd): number {
  let t = 0;
  for (let i = 0; i < 30; i++) t += naiveRun(parseLevel(spec), R);
  return par + 4 * Math.log2(Math.max(1, t / 30 / par));
}
function pool(ch: number, count: number, seed: number): Cand[] {
  const R = rng(seed * 7919 + ch * 104729), rule = chapterRule(ch), out: Cand[] = [];
  let tries = 0, unsolved = 0;
  const t0 = Date.now();
  while (out.length < count && Date.now() - t0 < 8 * 60_000) {
    tries++;
    const spec = generate(R, rule);
    if (!spec) continue;
    const s = solve(parseLevel(spec), { beam: 12, maxMoves: rule.par[1] + 6 });
    if (!s) { unsolved++; continue; }
    if (s.moves.length < rule.par[0] || s.moves.length > rule.par[1] + 3) continue;
    // 정말 그만큼 필요한지 넓게 다시
    const s2 = solve(parseLevel(spec), { beam: 80, maxMoves: s.moves.length }) ?? s;
    const par = Math.min(s.moves.length, s2.moves.length);
    if (par < rule.par[0] || par > rule.par[1]) continue;
    // 새 장치가 있는 장은 그 장치가 꼭 있어야
    if (rule.ice && rule.ice[0] && !spec.pits.some(p => p.ice)) continue;
    if (rule.gates && rule.gates[0] && !spec.gates) continue;
    if (rule.axis && rule.axis >= 0.5 && !spec.pits.some(p => p.axis)) continue;
    out.push({ ...spec, par, score: Math.round(rate(spec, par, R) * 100) / 100 });
  }
  console.log(`장 ${ch}: 후보 ${out.length} (시도 ${tries} · 못 풂 ${unsolved}) ${((Date.now() - t0) / 1000).toFixed(0)}초 par ${Math.min(...out.map(c => c.par))}~${Math.max(...out.map(c => c.par))}`);
  return out;
}

/** 후보에서 10판: 아래에서 위로 고르게 (어려운 쪽으로 조금 기울여) */
function choose(list: Cand[]): Cand[] {
  const s = list.slice().sort((a, b) => a.score - b.score);
  const lo = Math.floor(s.length * 0.35), hi = Math.floor((s.length - 1) * 0.99);
  return Array.from({ length: 10 }, (_, i) => s[Math.round(lo + ((hi - lo) * i) / 9)]);
}

const line = (l: LevelDef) => `  ${JSON.stringify({ n: l.n, par: l.par, rows: l.rows, pits: l.pits, ...(l.gates ? { gates: l.gates } : {}) }).replace(/"(\w+)":/g, '$1:').replace(/"/g, "'")},`;
function write(levels: readonly LevelDef[]) {
  const f = join(SHARED, 'levels.ts');
  const head = readFileSync(f, 'utf8').split('export const LEVELS')[0];
  writeFileSync(f, `${head}export const LEVELS: readonly LevelDef[] = [\n${levels.map(line).join('\n')}\n];\n`);
}

/** 처음 세 판은 손으로 (배우는 판) */
const HAND: LevelSpec[] = [
  { rows: ['.....', '..aaa', '.....'], pits: [{ color: 'a', shape: 'x', r: 1, c: 0, n: 3 }] },
  { rows: ['.bbb', '...b', 'aabb', 'aa..', '....'], pits: [{ color: 'b', shape: 'xx', r: 4, c: 2, n: 6 }, { color: 'a', shape: 'x', r: 0, c: 0, n: 4 }] },
  { rows: ['dd..', 'ddd.', 'cccd', 'cc..', '....'], pits: [{ color: 'd', shape: 'x', r: 0, c: 3, n: 6 }, { color: 'c', shape: 'x./xx', r: 3, c: 2, n: 5 }] },
];

const argv = process.argv.slice(2).filter(a => a !== '--');
if (argv[0] === '--pool') {
  const ch = Number(argv[1]);
  writeFileSync(argv[2], JSON.stringify(pool(ch, Number(argv[3] ?? 60), Number(argv[4] ?? 1))));
} else if (argv[0] === '--build' || argv[0] === '--append') {
  const base: LevelDef[] = argv[0] === '--append' ? LEVELS.slice() : [];
  const [a, b] = argv[0] === '--append' ? [Number(argv[2]), Number(argv[3])] : [1, 20];
  for (let ch = a; ch <= b; ch++) {
    const ten: (LevelSpec & { par: number })[] = choose(JSON.parse(readFileSync(join(argv[1], `ch${ch}.json`), 'utf8')) as Cand[]);
    if (ch === 1) HAND.forEach((h, i) => { const s = solve(parseLevel(h), { beam: 200 }); if (!s) throw new Error(`손 판 ${i + 1} 못 풂`); ten[i] = { ...h, par: s.moves.length }; });
    for (const c of ten) base.push({ n: base.length + 1, par: c.par, rows: c.rows, pits: c.pits, ...(c.gates ? { gates: c.gates } : {}) });
  }
  write(base);
  if (argv[0] === '--append') {
    const f = join(SHARED, 'config.ts');
    writeFileSync(f, readFileSync(f, 'utf8').replace(/BLS_LEVELS = (\d+)/, (_, v) => `BLS_LEVELS = ${Number(v) + 1}`));
  }
  console.log(`${base.length}판 · par ${base.map(l => l.par).join(' ')}`);
}
