/**
 * 시아벌집 판 만들기 (PRD 13).  npm run levels -- <개수> [--dry] [--pools <폴더>]
 *
 * 1. 판 모양 틀: 네모 · 육각형 · 띠 · 섬(작은 육각형 몇 개를 한 칸 다리로 이음) · 구멍 뚫린 판. 가로 7칸 · 세로 11줄 안.
 * 2. 장(10판)마다 정한 수만큼 내 편 · 요괴 · 돌장승 · 도깨비불 · 바위를 흩어 놓는다 (chapterRule).
 * 3. 풀이기(src/bot.ts)로 최소 턴을 구하고 (못 풀거나 너무 오래 걸리면 버림) 최대 턴 = 최소 턴 × 2 + 4 로 다시 분석:
 *    첫 수 중 지는 수 비율 · 위험 칸 비율 · 욕심쟁이(가장 많이 뺏기)로 이기는지 · 아무렇게나 둬서 이기는 비율.
 * 4. 버림: 최소 턴이 장 범위 밖, 첫 수 대부분이 바로 이김, 아무렇게나 둬도 자주 이김, 지는 첫 수가 너무 적음, 같은 판.
 * 5. 난이도 점수로 장 안에서 쉬운 판부터, 장마다 점수 구간을 고르게 뽑는다.
 * 6. supabase/functions/_shared/hive/levels.ts 맨 뒤에만 덧붙이고 config.ts 의 HIVE_LEVELS 를 올린다. 이미 있는 판은 건드리지 않는다.
 *
 * 뒤쪽 장은 느리다: 장마다 '--pool <장> <폴더>/ch<장>.json [개수] [시드]' 를 여러 프로세스로 함께 돌린 뒤 '--pools <폴더>' 로 고른다.
 * 난수는 시드 난수라서 같은 파일에서 돌리면 늘 같은 판이 나온다.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ALLY, CHAR_OF, EMPTY, FOE, LEVELS, MAX_H, MAX_W, OFF, ROCK, TOTEM, WISP, checkLevel, hexDist, isFoe, legalMoves, makeGeo, parseLevel, step, type LevelDef } from '../src/rules.ts';
import { levelStats, rng as rngOf, solveAny, type LevelStats } from '../src/bot.ts';

const SHARED = fileURLToPath(new URL('../../../supabase/functions/_shared/hive/', import.meta.url));
const LEVELS_FILE = SHARED + 'levels.ts';
const CONFIG_FILE = SHARED + 'config.ts';
const MARK = '  // ↑ 새 판은 이 줄 위에 덧붙는다 (npm run levels)';

type Shape = 'rect' | 'hex' | 'band' | 'islands' | 'holes';

/** 장(10판)마다 조건: 칸 수 · 내 편 · 요괴 · 돌장승 · 도깨비불 · 바위 · 최소 턴 · 모양 · 지는 첫 수 비율 하한 */
export interface ChapterRule {
  cells: [number, number]; ally: [number, number]; foe: [number, number];
  totem: [number, number]; wisp: [number, number]; rock: [number, number];
  turns: [number, number]; shapes: Shape[]; loseMin: number;
}
export function chapterRule(ch: number): ChapterRule {
  const T: ChapterRule[] = [
    { cells: [10, 15], ally: [1, 2], foe: [1, 4], totem: [0, 0], wisp: [0, 0], rock: [0, 0], turns: [1, 4], shapes: ['rect', 'hex'], loseMin: 0 },
    { cells: [13, 20], ally: [1, 3], foe: [3, 6], totem: [0, 0], wisp: [0, 0], rock: [0, 0], turns: [2, 6], shapes: ['rect', 'hex', 'holes'], loseMin: 0.2 },
    { cells: [16, 24], ally: [2, 3], foe: [4, 8], totem: [0, 0], wisp: [0, 0], rock: [1, 3], turns: [3, 8], shapes: ['rect', 'hex', 'holes'], loseMin: 0.3 },
    { cells: [18, 26], ally: [2, 4], foe: [5, 9], totem: [1, 2], wisp: [0, 0], rock: [0, 3], turns: [3, 9], shapes: ['rect', 'hex', 'holes'], loseMin: 0.3 },
    { cells: [20, 30], ally: [2, 4], foe: [6, 11], totem: [0, 2], wisp: [0, 0], rock: [0, 3], turns: [4, 10], shapes: ['band', 'islands', 'holes'], loseMin: 0.3 },
    { cells: [22, 32], ally: [2, 5], foe: [7, 12], totem: [0, 2], wisp: [0, 0], rock: [1, 4], turns: [4, 11], shapes: ['band', 'islands', 'hex', 'holes'], loseMin: 0.3 },
    { cells: [24, 34], ally: [3, 5], foe: [8, 13], totem: [0, 1], wisp: [1, 2], rock: [0, 3], turns: [5, 12], shapes: ['rect', 'hex', 'holes', 'band'], loseMin: 0.3 },
    { cells: [26, 36], ally: [3, 6], foe: [9, 15], totem: [0, 2], wisp: [0, 2], rock: [0, 4], turns: [5, 13], shapes: ['rect', 'hex', 'holes', 'islands', 'band'], loseMin: 0.35 },
    { cells: [28, 38], ally: [3, 6], foe: [10, 16], totem: [0, 2], wisp: [0, 2], rock: [1, 4], turns: [6, 14], shapes: ['rect', 'hex', 'holes', 'islands', 'band'], loseMin: 0.35 },
    { cells: [30, 40], ally: [3, 7], foe: [11, 18], totem: [0, 2], wisp: [1, 2], rock: [0, 4], turns: [6, 15], shapes: ['rect', 'hex', 'holes', 'islands'], loseMin: 0.35 },
    { cells: [32, 42], ally: [3, 7], foe: [12, 20], totem: [0, 3], wisp: [0, 2], rock: [1, 5], turns: [7, 16], shapes: ['rect', 'hex', 'holes', 'islands', 'band'], loseMin: 0.4 },
    { cells: [34, 44], ally: [3, 8], foe: [14, 22], totem: [1, 3], wisp: [1, 3], rock: [1, 5], turns: [7, 17], shapes: ['rect', 'hex', 'holes', 'islands'], loseMin: 0.4 },
  ];
  return T[Math.min(ch, T.length) - 1];
}

export interface Rng { next(): number; int(a: number, b: number): number; pick<T>(a: readonly T[]): T }
export function makeRng(seed: number): Rng {
  const r = rngOf(seed);
  return { next: r, int: (a, b) => a + Math.floor(r() * (b - a + 1)), pick: a => a[Math.floor(r() * a.length)] };
}

/* ---------- 판 모양 ---------- */

/** 칸 grid (w × h, true = 판) */
function makeShape(rng: Rng, shape: Shape, want: number): { w: number; h: number; on: boolean[] } | null {
  const full = (w: number, h: number) => ({ w, h, on: Array<boolean>(w * h).fill(true) });
  const geoAll = (w: number, h: number) => makeGeo(w, h, Array<number>(w * h).fill(EMPTY));
  if (shape === 'rect') {
    const w = rng.int(4, MAX_W);
    const h = Math.max(3, Math.min(MAX_H, Math.ceil(want / w) + 1));
    return full(w, h);
  }
  if (shape === 'hex' || shape === 'holes') {
    const w = rng.int(5, MAX_W), h = rng.int(5, MAX_H);
    const g = geoAll(w, h);
    const s = full(w, h);
    if (shape === 'hex') {
      // 가운데 세로줄의 칸들(위아래로 stretch 만큼)에서 거리 R 안 = 위아래로 늘인 육각형
      const cr = h >> 1, cc = w >> 1;
      const R = want > 22 ? 3 : 2, stretch = rng.int(0, want > 30 ? 3 : 1);
      const cs: number[] = [];
      for (let r = Math.max(0, cr - stretch); r <= Math.min(h - 1, cr + stretch); r++) cs.push(r * w + cc);
      for (let i = 0; i < w * h; i++) s.on[i] = cs.some(c => hexDist(g, i, c) <= R);
    } else {
      // 네모에 구멍 몇 개
      const holes = rng.int(2, Math.max(2, Math.floor((w * h) / 8)));
      for (let k = 0; k < holes; k++) s.on[rng.int(0, w * h - 1)] = false;
    }
    return s;
  }
  if (shape === 'band') {
    // 비스듬하거나 곧은 띠: 줄마다 시작 칸이 조금씩 밀린다
    const w = MAX_W, h = rng.int(7, MAX_H);
    const s = { w, h, on: Array<boolean>(w * h).fill(false) };
    const wid = rng.int(2, 4);
    let start = rng.int(0, w - wid);
    const drift = rng.pick([-1, 0, 1]);
    for (let r = 0; r < h; r++) {
      for (let c = start; c < start + wid; c++) if (c >= 0 && c < w) s.on[r * w + c] = true;
      if (r % 2 === 1) start = Math.max(0, Math.min(w - wid, start + (rng.next() < 0.7 ? drift : rng.pick([-1, 0, 1]))));
    }
    return s;
  }
  // islands: 작은 육각형 2~3개를 다리로
  const w = MAX_W, h = rng.int(8, MAX_H);
  const g = geoAll(w, h);
  const s = { w, h, on: Array<boolean>(w * h).fill(false) };
  const n = rng.int(2, 3);
  const centers: number[] = [];
  for (let k = 0; k < n; k++) {
    let c = -1;
    for (let t = 0; t < 30; t++) {
      const cand = rng.int(1, h - 2) * w + rng.int(1, w - 2);
      if (centers.every(x => hexDist(g, x, cand) >= (want > 30 ? 5 : 4))) { c = cand; break; }
    }
    if (c < 0) return null;
    centers.push(c);
    const rad = want > 30 ? 2 : 1;
    for (let i = 0; i < w * h; i++) if (hexDist(g, i, c) <= rad) s.on[i] = true;
  }
  // 다리: 앞 섬 가운데에서 다음 섬 가운데로 한 칸씩 (거리가 줄어드는 이웃 중 첫째)
  for (let k = 1; k < centers.length; k++) {
    let at = centers[k - 1];
    const to = centers[k];
    while (at !== to) {
      let nxt = -1;
      for (let d = 0; d < 6; d++) {
        const j = g.nb[at * 6 + d];
        if (j >= 0 && hexDist(g, j, to) < hexDist(g, at, to) && (nxt < 0 || rng.next() < 0.5)) nxt = j;
      }
      at = nxt;
      s.on[at] = true;
    }
  }
  return s;
}

/** 판 칸이 하나로 이어졌나 */
function connected(w: number, h: number, on: boolean[]): boolean {
  const g = makeGeo(w, h, on.map(x => (x ? EMPTY : OFF)));
  const start = on.indexOf(true);
  if (start < 0) return false;
  const seen = new Set([start]);
  const q = [start];
  while (q.length) {
    const i = q.pop()!;
    for (let d = 0; d < 6; d++) { const j = g.nb[i * 6 + d]; if (j >= 0 && !seen.has(j)) { seen.add(j); q.push(j); } }
  }
  return seen.size === on.filter(Boolean).length;
}

/** 칸이 많으면 가장자리 칸(이웃이 적은 칸)부터 하나씩 떼어 want 개로 (이어진 채로) */
function shrink(rng: Rng, w: number, h: number, on: boolean[], want: number) {
  let n = on.filter(Boolean).length;
  let guard = 0;
  while (n > want && guard++ < 400) {
    const g = makeGeo(w, h, on.map(x => (x ? EMPTY : OFF)));
    const edge: number[] = [];
    for (let i = 0; i < on.length; i++) {
      if (!on[i]) continue;
      let k = 0;
      for (let d = 0; d < 6; d++) if (g.nb[i * 6 + d] >= 0) k++;
      if (k <= 4) edge.push(i);
    }
    if (!edge.length) return;
    const i = rng.pick(edge);
    on[i] = false;
    if (!connected(w, h, on)) { on[i] = true; continue; }
    n--;
  }
}

/** 쓰지 않는 바깥 줄 · 칸 잘라 내기 (위쪽 줄은 홀짝이 바뀌지 않게 두 줄씩) */
function trim(w: number, h: number, cells: number[]): string[] {
  const rowOn = (r: number) => cells.slice(r * w, r * w + w).some(c => c !== OFF);
  let r0 = 0; while (r0 + 2 <= h && !rowOn(r0) && !rowOn(r0 + 1)) r0 += 2;
  let r1 = h - 1; while (r1 > r0 && !rowOn(r1)) r1--;
  let c0 = w, c1 = 0;
  for (let r = r0; r <= r1; r++) for (let c = 0; c < w; c++) if (cells[r * w + c] !== OFF) { c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
  const rows: string[] = [];
  for (let r = r0; r <= r1; r++) {
    let s = '';
    for (let c = c0; c <= c1; c++) s += CHAR_OF[cells[r * w + c] as typeof OFF];
    rows.push(s.replace(/\s+$/, ''));
  }
  return rows;
}

/* ---------- 한 판 만들어 보기 ---------- */
export interface Candidate extends Omit<LevelDef, 'n'> { key: string; stats: LevelStats; allies: number; foes: number }

export function scoreOf(s: LevelStats, specials: number): number {
  return Math.round(s.minTurns * 8 + s.loseFirst * 20 + (s.greedyWins ? 0 : 12) + (1 - s.randomWins) * 8 + specials * 4 + 2 * Math.log2(1 + s.nodes));
}
export const maxTurnsOf = (min: number) => min * 2 + 4;

export const REJECT: Record<string, number> = {};
const no = (why: string) => { REJECT[why] = (REJECT[why] ?? 0) + 1; return null; };

export function tryOne(rng: Rng, rule: ChapterRule, maxNodes = 60_000): Candidate | null {
  const want = rng.int(rule.cells[0], rule.cells[1]);
  const sh = makeShape(rng, rng.pick(rule.shapes), want);
  if (!sh) return no('shape');
  if (!connected(sh.w, sh.h, sh.on)) return no('apart');
  shrink(rng, sh.w, sh.h, sh.on, want);
  const n = sh.on.filter(Boolean).length;
  if (n < rule.cells[0] || n > rule.cells[1]) return no('cells');
  const cells: number[] = sh.on.map(x => (x ? EMPTY : OFF));
  const free = () => cells.map((c, i) => (c === EMPTY ? i : -1)).filter(i => i >= 0);
  const put = (kind: number, k: number) => { for (let t = 0; t < k; t++) { const f = free(); if (!f.length) return false; cells[rng.pick(f)] = kind; } return true; };
  const g0 = makeGeo(sh.w, sh.h, cells);
  /** 무리 지어 놓기: 씨앗 칸 groups 개에서 이웃으로 번져 k 개 */
  const putGroups = (kind: number, k: number, groups: number) => {
    const mine: number[] = [];
    for (let t = 0; t < k; t++) {
      let cand: number[] = [];
      if (mine.length >= groups) {
        for (const i of mine) for (let d = 0; d < 6; d++) { const j = g0.nb[i * 6 + d]; if (j >= 0 && cells[j] === EMPTY) cand.push(j); }
      }
      if (!cand.length) cand = free();
      if (!cand.length) return false;
      const c = rng.pick(cand);
      cells[c] = kind; mine.push(c);
    }
    return true;
  };
  const rocks = rng.int(rule.rock[0], rule.rock[1]), totems = rng.int(rule.totem[0], rule.totem[1]), wisps = rng.int(rule.wisp[0], rule.wisp[1]);
  const allies = rng.int(rule.ally[0], rule.ally[1]), foes = rng.int(rule.foe[0], rule.foe[1]);
  if (!put(ROCK, rocks) || !putGroups(ALLY, allies, rng.int(1, 2)) || !put(TOTEM, totems) || !put(WISP, wisps)
    || !putGroups(FOE, Math.max(1, foes - totems - wisps), rng.int(1, 4))) return no('full');
  if (free().length < 3) return no('crowded');
  const rows = trim(sh.w, sh.h, cells);
  let st;
  try { st = parseLevel(rows, 30); } catch { return no('size'); }
  if (checkLevel(st)) return no('bad');
  // 첫 수에 바로 이기는 수가 많으면 버림
  const first = legalMoves(st);
  const instant = first.filter(m => step(st, m)!.state.status === 'won').length;
  if (rule.turns[0] > 1 && instant > 0) return no('instant');
  const s0 = solveAny(st, maxNodes, 1500, rule.turns[1]);
  if (!s0) return no('solver');
  if (s0.turns < rule.turns[0]) return no('short');
  if (s0.turns > rule.turns[1]) return no('long');
  const maxTurns = maxTurnsOf(s0.turns);
  const s = levelStats(parseLevel(rows, maxTurns), maxNodes, 40);
  if (!s) return no('solver2');
  if (s.loseFirst < rule.loseMin) return no('forgiving');
  if (rule.turns[0] > 1 && s.randomWins > 0.3) return no('random');
  const specials = (totems ? 1 : 0) + (wisps ? 1 : 0) + (rocks ? 1 : 0);
  return {
    rows, maxTurns, minTurns: s.minTurns, score: scoreOf(s, specials), key: rows.join('/'), stats: s,
    allies, foes: rows.join('').split('').filter(ch => isFoe(ch === 'y' ? FOE : ch === 's' ? TOTEM : ch === 'w' ? WISP : 0)).length,
  };
}

/** 후보 가운데 want 개를 골라 쉬운 순으로 (점수 백분위 [lo, hi] 구간에서 고르게) */
function pickSpread<T extends { score: number; minTurns: number }>(cands: T[], want: number, lo: number, hi: number): T[] {
  const sorted = cands.slice().sort((a, b) => a.score - b.score || a.minTurns - b.minTurns);
  if (sorted.length <= want) return sorted;
  const out: T[] = [];
  const last = sorted.length - 1;
  let at = -1;
  for (let k = 0; k < want; k++) {
    const p = lo + ((hi - lo) * k) / Math.max(1, want - 1);
    at = Math.max(at + 1, Math.round(p * last));
    out.push(sorted[Math.min(last - (want - 1 - k), at)]);
  }
  return out;
}

function fmt(lv: LevelDef): string {
  return [
    '  {',
    `    n: ${lv.n}, maxTurns: ${lv.maxTurns}, minTurns: ${lv.minTurns}, score: ${lv.score},`,
    '    rows: [',
    ...lv.rows.map(r => `      '${r}',`),
    '    ],',
    '  },',
  ].join('\n');
}

/** 1 · 2판 (안내 판): 1판 = 친구 하나가 한 수로 요괴 둘 이상을 한꺼번에 · 2판 = 두 수, 첫 수에 빨간 칸(되뺏김)과 안전한 칸이 섞인 판 */
function tutorialPick(n: number, cands: Candidate[]): Candidate | undefined {
  const sorted = cands.slice().sort((a, b) => a.score - b.score);
  if (n === 1) return sorted.find(c => c.minTurns === 1 && c.allies === 1 && c.foes >= 2 && c.foes <= 3);
  if (n === 2) return sorted.find(c => c.minTurns === 2 && c.stats.dangerFirst > 0 && c.stats.dangerFirst < 1 && c.allies <= 2);
  return undefined;
}

function poolOf(ch: number, want: number, seed: number, keys: Set<string>, floorScore = 0): Candidate[] {
  const rule = chapterRule(ch);
  const rng = makeRng(0x4e1e + ch * 104729 + seed * 7);
  const cands: Candidate[] = [];
  const local = new Set<string>();
  let tries = 0;
  while (cands.length < want && tries < 40000) {
    tries++;
    const c = tryOne(rng, rule);
    if (!c || keys.has(c.key) || local.has(c.key) || c.score < floorScore) continue;
    local.add(c.key); cands.push(c);
  }
  console.error(`${ch}장 후보 ${cands.length}개 (시도 ${tries}) ${JSON.stringify(REJECT)}`);
  return cands;
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--pool') {
    const ch = Number(args[1]), out = args[2], want = Number(args[3] ?? 40);
    writeFileSync(out, JSON.stringify(poolOf(ch, want, Number(args[4] ?? 0), new Set())));
    return;
  }
  const count = Number(args.find(a => /^\d+$/.test(a)) ?? 10);
  const dry = args.includes('--dry');
  const pi = args.indexOf('--pools');
  const pools = pi >= 0 ? args[pi + 1] : '';
  const have = LEVELS.slice();
  const keys = new Set(have.map(l => l.rows.join('/')));
  const added: LevelDef[] = [];
  const all = () => [...have, ...added];
  const t0 = Date.now();

  while (added.length < count) {
    const n = all().length + 1;
    const ch = Math.ceil(n / 10);
    const need = Math.min(ch * 10 - n + 1, count - added.length);
    const prev = all().filter(l => Math.ceil(l.n / 10) === ch - 1 && l.n > 2).map(l => l.score).sort((x, y) => x - y);
    const floorScore = Math.max(0, ...all().filter(l => Math.ceil(l.n / 10) === ch && l.n > 2).map(l => l.score), prev.length ? prev[Math.floor(prev.length * 0.3)] : 0);
    let cands: Candidate[] = [];
    const poolFiles = pools ? readdirSync(pools).filter(f => f === `ch${ch}.json` || f.startsWith(`ch${ch}-`)).map(f => `${pools}/${f}`) : [];
    const local = new Set<string>();
    for (const f of poolFiles) {
      for (const c of JSON.parse(readFileSync(f, 'utf8')) as Candidate[]) {
        if (keys.has(c.key) || local.has(c.key)) continue;
        local.add(c.key); cands.push(c);
      }
    }
    if (cands.length < need * 2) cands = cands.concat(poolOf(ch, need * 4, n, new Set([...keys, ...local])));
    const take: Candidate[] = [];
    for (let k = n; k <= 2 && take.length < need; k++) {
      const t = tutorialPick(k, cands.filter(c => !take.includes(c)));
      if (!t) throw new Error(`${k}판 안내 판 후보가 없어요`);
      take.push(t);
    }
    const rest = cands.filter(c => !take.includes(c) && (c.score >= floorScore || ch === 1));
    if (rest.length < need - take.length) throw new Error(`${ch}장: 후보 ${rest.length}개뿐 (필요 ${need - take.length})`);
    take.push(...pickSpread(rest, need - take.length, ch === 1 ? 0 : 0.1, 0.9));
    for (const c of take) {
      added.push({ n: all().length + 1, rows: c.rows, maxTurns: c.maxTurns, minTurns: c.minTurns, score: c.score });
      keys.add(c.key);
    }
    console.error(`${ch}장: 후보 ${cands.length}개 → ${need}판`);
  }

  for (const lv of added) {
    console.log(`${String(lv.n).padStart(3)}판 ${Math.ceil(lv.n / 10)}장 최소 ${lv.minTurns}턴 / 최대 ${lv.maxTurns} 점수 ${lv.score}`);
    console.log(lv.rows.map((r, i) => '      ' + (i % 2 ? ' ' : '') + r.split('').join(' ')).join('\n'));
  }
  console.error(`${added.length}판 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
  if (dry || !added.length) return;

  const src = readFileSync(LEVELS_FILE, 'utf8');
  if (!src.includes(MARK)) throw new Error('levels.ts 에 덧붙일 자리 표시가 없어요');
  writeFileSync(LEVELS_FILE, src.replace(MARK, () => added.map(fmt).join('\n') + '\n' + MARK));
  const cfg = readFileSync(CONFIG_FILE, 'utf8');
  const m = /export const HIVE_LEVELS = (\d+);/.exec(cfg);
  if (!m) throw new Error('config.ts 에 HIVE_LEVELS 가 없어요');
  const next = have.length ? Number(m[1]) + 1 : Number(m[1]);
  writeFileSync(CONFIG_FILE, cfg.replace(m[0], () => `export const HIVE_LEVELS = ${next};`));
  console.error(`levels.ts 에 ${added.length}판 덧붙임 (모두 ${all().length}판, HIVE_LEVELS ${next})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
