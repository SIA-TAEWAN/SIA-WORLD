/**
 * 시아트래픽 판 만들기 (PRD 14).  npm run levels -- <개수> [--dry]
 *
 * 1. 장(10판)마다 정한 판 크기에 바위를 놓고(3장부터), 조각을 '나가는 차례대로' 하나씩 놓는다 (= 나가는 순서를 거꾸로 쌓기의 다른 말):
 *    - 새 조각은 이미 놓인 조각이 나갈 길(머리 앞 ~ 판 끝)을 막지 않는 곳에만 놓는다 → 이미 놓인 조각은 새 조각보다 먼저 나갈 수 있다.
 *    - 새 조각이 나갈 길에는 바위가 없어야 한다 (바위는 사라지지 않는다). 이미 놓인 조각은 있어도 된다 (그 조각들이 먼저 나가면 열린다).
 *    - 되도록 이미 놓인 조각에 막히는 자리 (그것도 깊이 막힌 조각 뒤)를 고른다 → 막힘 사슬이 길어진다.
 *    그래서 놓은 차례대로 빼면 늘 풀리는 판만 나온다. 풀이기(src/bot.ts)로 다시 확인한다.
 * 2. 고르기: 조각 수 범위, 처음부터 절반 넘게 바로 나갈 수 있는 판 · 빈칸이 너무 많은 판 · 같은 모양(뒤집기 포함) 버림,
 *    바위(3장~) · 양쪽 캐릭터(6장~)가 있어야 함. 꽉 찬 판(빈칸 비율 낮음)을 먼저.
 * 3. 난이도 점수(bot.ts scoreOf: 조각 수 · 막힘 사슬 깊이 · 나갈 수 있는 비율 · 함정 조각 · 바위)로 장 안에서 쉬운 판부터 늘어놓는다.
 * 4. supabase/functions/_shared/traffic/levels.ts 맨 뒤에만 덧붙이고 config.ts 의 TRAFFIC_LEVELS 를 올린다. 이미 있는 판은 건드리지 않는다.
 *
 * 난수는 이 스크립트 안의 시드 난수(판 번호에서 시작)라서 같은 파일에서 돌리면 늘 같은 판이 나온다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DIRS, LEVELS, MAX_H, MAX_W, parseLevel, toRows, type Dir, type LevelDef } from '../src/rules.ts';
import { levelStats } from '../src/bot.ts';

const SHARED = fileURLToPath(new URL('../../../supabase/functions/_shared/traffic/', import.meta.url));
const LEVELS_FILE = SHARED + 'levels.ts';
const CONFIG_FILE = SHARED + 'config.ts';
const MARK = '  // ↑ 새 판은 이 줄 위에 덧붙는다 (npm run levels)';

/**
 * 장(10판)마다 조건 (PRD 14 장별 난이도). w × h = 가로 × 세로 칸, pieces = 조각 수 범위, big = 3칸 조각 비율,
 * both = 양쪽 캐릭터 비율 (있으면 한 판에 1개 이상), rocks = 바위 수 범위, maxEmpty = 빈칸 비율 상한, minDepth = 막힘 사슬 깊이 하한.
 */
export interface ChapterRule {
  w: number; h: number; pieces: [number, number]; big: number; both: number; rocks: [number, number]; maxEmpty: number; minDepth: number;
  /** 새 조각이 다른 조각 길을 막는 칸이 늘수록 덜 고른다 (클수록 꽉 찬 판) */
  protPow: number;
  /** 깊이 막힌 자리를 얼마나 더 좋아하나 (없으면 2.2, 클수록 막힘 사슬이 길다) */
  depthPow?: number;
}
export function chapterRule(ch: number): ChapterRule {
  if (ch === 1) return { w: 5, h: 5, pieces: [4, 7], big: 0, both: 0, rocks: [0, 0], maxEmpty: 0.55, minDepth: 2, protPow: 1 };
  if (ch === 2) return { w: 6, h: 6, pieces: [7, 10], big: 0.35, both: 0, rocks: [0, 0], maxEmpty: 0.45, minDepth: 3, protPow: 1 };
  if (ch === 3) return { w: 6, h: 7, pieces: [9, 12], big: 0.35, both: 0, rocks: [1, 2], maxEmpty: 0.42, minDepth: 3, protPow: 1 };
  if (ch <= 5) return { w: 6, h: 8, pieces: [11, 15], big: 0.35, both: 0, rocks: [1, 3], maxEmpty: 0.4, minDepth: ch === 4 ? 4 : 5, protPow: 1 };
  if (ch === 6) return { w: 7, h: 8, pieces: [12, 16], big: 0.35, both: 0.15, rocks: [1, 3], maxEmpty: 0.4, minDepth: 5, protPow: 1 };
  if (ch <= 12) return { w: 7, h: 9, pieces: [15, 20], big: 0.35, both: 0.12, rocks: [1, 4], maxEmpty: 0.4 - (ch - 7) * 0.012, minDepth: Math.min(8, 5 + Math.floor((ch - 7) / 2)), protPow: 1 };
  if (ch > 20) {
    // 21~30장 (201~300판): 판은 8 × 10 그대로 (휴대폰 상한). 조각을 조금 더 · 양쪽 캐릭터 · 바위를 조금 더,
    // 그리고 깊이 막힌 자리 · 다른 길을 덜 막는 자리를 더 세게 골라 막힘 사슬을 길게 (장마다 점수 하한이 앞 장을 따라 오른다).
    const k = ch - 21; // 0~9
    return {
      w: 8, h: 10, pieces: [20, 27 + Math.floor(k / 4)], big: 0.4, both: 0.14 + k * 0.004,
      rocks: [k < 5 ? 2 : 3, k < 5 ? 5 : 6], maxEmpty: 0.31 - k * 0.002, minDepth: Math.min(12, 10 + Math.floor(k / 4)),
      protPow: 2 + k * 0.1, depthPow: 3 + k * 0.2,
    };
  }
  return { w: 8, h: 10, pieces: [18, 26], big: 0.38, both: 0.12, rocks: [2, 5], maxEmpty: 0.38 - Math.min(7, ch - 13) * 0.01, minDepth: Math.min(10, 6 + Math.floor((ch - 13) / 2)), protPow: 1 };
}

/* ---------- 시드 난수 ---------- */
export function rngOf(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), pick: <T>(a: readonly T[]) => a[Math.floor(next() * a.length)] };
}
type Rng = ReturnType<typeof rngOf>;

interface Placed { x: number; y: number; len: number; axis: 'h' | 'v'; ch: string; cells: number[]; path: number[]; depth: number }

/** 머리에서 dir 쪽으로 판 끝까지의 칸 */
function pathOf(W: number, H: number, cells: number[], dir: Dir): number[] {
  const head = dir === 'l' || dir === 'u' ? cells[0] : cells[cells.length - 1];
  const [dx, dy] = DIRS[dir];
  const out: number[] = [];
  let x = head % W + dx, y = Math.floor(head / W) + dy;
  while (x >= 0 && y >= 0 && x < W && y < H) { out.push(y * W + x); x += dx; y += dy; }
  return out;
}

/** 조각 하나를 놓을 모든 자리 (칸 · 방향 · 길이) 중 놓을 수 있는 것 */
function candidates(W: number, H: number, occ: number[], prot: boolean[], rock: boolean[], rule: ChapterRule, placed: Placed[], rng: Rng): Placed[] {
  const out: Placed[] = [];
  const wantBig = rng.next() < rule.big;
  const wantBoth = rng.next() < rule.both;
  for (const len of wantBig ? [3, 2] : [2]) {
  if (out.length) break; // 큰 조각 자리가 없을 때만 작은 조각으로
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    for (const axis of ['h', 'v'] as const) {
      const cells: number[] = [];
      for (let k = 0; k < len; k++) {
        const cx = axis === 'h' ? x + k : x, cy = axis === 'v' ? y + k : y;
        if (cx >= W || cy >= H) break;
        const i = cy * W + cx;
        if (occ[i] !== -1 || prot[i]) break;
        cells.push(i);
      }
      if (cells.length !== len) continue;
      const dirs: Dir[] = axis === 'h' ? ['l', 'r'] : ['u', 'd'];
      for (const d of dirs) {
        const path = pathOf(W, H, cells, d);
        if (path.some(i => rock[i])) continue;
        // 막는 조각 (이미 놓인 조각 = 먼저 나감) 중 가장 깊은 것 + 1
        let depth = 1;
        for (const i of path) if (occ[i] >= 0) depth = Math.max(depth, placed[occ[i]].depth + 1);
        const ch = wantBoth ? axis : d;
        out.push({ x, y, len, axis, ch, cells, path, depth });
      }
    }
  }
  }
  return out;
}

/** 판 하나 만들어 보기 → 판 글자 (조각은 자리 순서로) 또는 null */
function build(rng: Rng, rule: ChapterRule): string | null {
  const { w: W, h: H } = rule;
  const occ = new Array<number>(W * H).fill(-1);
  const rock = new Array<boolean>(W * H).fill(false);
  const prot = new Array<boolean>(W * H).fill(false);
  const nRocks = rng.int(rule.rocks[0], rule.rocks[1]);
  for (let k = 0; k < nRocks; k++) {
    // 바위는 가장자리 한 줄 안쪽에 (가장자리 바위는 길을 거의 막지 못한다)
    const i = rng.int(1, H - 2) * W + rng.int(1, W - 2);
    if (rock[i]) continue;
    rock[i] = true; occ[i] = -2;
  }
  const target = rng.int(rule.pieces[0], rule.pieces[1]);
  const placed: Placed[] = [];
  let bothCount = 0;
  for (let guard = 0; placed.length < target && guard < target * 4; guard++) {
    const cands = candidates(W, H, occ, prot, rock, rule, placed, rng);
    if (!cands.length) {
      // 큰 조각 · 양쪽 자리가 없으면 다른 종류로 다시
      continue;
    }
    // 막힌 자리를 좋아한다: 깊이가 깊을수록, 그리고 다른 조각 길을 적게 막는 (prot 를 덜 늘리는) 자리
    const weight = (c: Placed) => {
      const newProt = c.path.filter(i => !prot[i] && occ[i] === -1).length;
      return Math.pow(c.depth, rule.depthPow ?? 2.2) * (placed.length < 2 ? 1 : c.depth > 1 ? 3 : 0.35) / Math.pow(1 + newProt, rule.protPow);
    };
    const ws = cands.map(weight);
    let r = rng.next() * ws.reduce((a, b) => a + b, 0);
    let pick = cands[cands.length - 1];
    for (let k = 0; k < cands.length; k++) { r -= ws[k]; if (r <= 0) { pick = cands[k]; break; } }
    const idx = placed.length;
    placed.push(pick);
    if (pick.ch === 'h' || pick.ch === 'v') bothCount++;
    for (const c of pick.cells) occ[c] = idx;
    for (const i of pick.path) prot[i] = true;
  }
  if (placed.length < rule.pieces[0]) return null;
  if (rule.both > 0 && bothCount === 0) return null;
  const toks = placed.slice().sort((a, b) => a.y - b.y || a.x - b.x).map(p => `${p.x}${p.y}${p.ch}${p.len}`);
  for (let i = 0; i < W * H; i++) if (rock[i]) toks.push(`${i % W}${Math.floor(i / W)}#`);
  return toks.join(' ');
}

/** 같은 모양 (좌우 · 상하 뒤집기 포함) 을 알아보는 열쇠 */
export function shapeKey(map: string, w: number, h: number): string {
  const st = parseLevel(map, w, h);
  const keyOf = (fx: boolean, fy: boolean) => {
    const cells: string[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = fx ? w - 1 - x : x, sy = fy ? h - 1 - y : y;
      const v = st.occ[sy * w + sx];
      if (v === -2) { cells.push('#'); continue; }
      if (v < 0) { cells.push('.'); continue; }
      const p = st.board.pieces[v];
      let d: string = p.dir;
      if (fx && (d === 'l' || d === 'r')) d = d === 'l' ? 'r' : 'l';
      if (fy && (d === 'u' || d === 'd')) d = d === 'u' ? 'd' : 'u';
      if (d === 'both') d = p.axis;
      cells.push(`${d}${p.len}`);
    }
    return cells.join('');
  };
  return [keyOf(false, false), keyOf(true, false), keyOf(false, true), keyOf(true, true)].sort()[0];
}

export interface Candidate { map: string; w: number; h: number; pieces: number; rocks: number; depth: number; score: number; empty: number; key: string }

export const REJECT: Record<string, number> = { build: 0, solve: 0, free: 0, empty: 0, depth: 0, count: 0 };
export function tryOne(rng: Rng, rule: ChapterRule): Candidate | null {
  const map = build(rng, rule);
  if (!map) { REJECT.build++; return null; }
  const st = parseLevel(map, rule.w, rule.h);
  const s = levelStats(st);
  if (!s) { REJECT.solve++; return null; }
  if (s.pieces < rule.pieces[0] || s.pieces > rule.pieces[1]) { REJECT.count++; return null; }
  if (s.startFree * 2 > s.pieces) { REJECT.free++; return null; }
  if (s.emptyRatio > rule.maxEmpty) { REJECT.empty++; return null; }
  if (s.depth < rule.minDepth) { REJECT.depth++; return null; }
  return { map, w: rule.w, h: rule.h, pieces: s.pieces, rocks: s.rocks, depth: s.depth, score: s.score, empty: s.emptyRatio, key: shapeKey(map, rule.w, rule.h) };
}

/** 점수 순으로 늘어놓은 후보에서 lo~hi 몫 사이를 고르게 want 개 */
function pickSpread(cands: Candidate[], want: number, lo: number, hi: number): Candidate[] {
  const sorted = cands.slice().sort((a, b) => a.score - b.score || a.empty - b.empty);
  if (sorted.length <= want) return sorted;
  const out: Candidate[] = [];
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
    `    n: ${lv.n}, w: ${lv.w}, h: ${lv.h}, pieces: ${lv.pieces}, rocks: ${lv.rocks}, depth: ${lv.depth}, score: ${lv.score},`,
    `    map: '${lv.map}',`,
    '  },',
  ].join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const count = Number(args.find(a => /^\d+$/.test(a)) ?? 10);
  const dry = args.includes('--dry');
  const have = LEVELS.slice();
  const keys = new Set(have.map(l => shapeKey(l.map, l.w, l.h)));
  const added: LevelDef[] = [];
  const all = () => [...have, ...added];
  const t0 = Date.now();

  while (added.length < count) {
    const n = all().length + 1;
    const ch = Math.ceil(n / 10);
    const need = Math.min(ch * 10 - n + 1, count - added.length);
    const rule = chapterRule(ch);
    if (rule.w > MAX_W || rule.h > MAX_H) throw new Error(`${ch}장 판이 너무 커요`);
    const rng = rngOf(0x7a1f + n * 7919);
    // 장 안에서는 쉬운 판부터 (이미 있는 판보다 쉬운 후보는 버림), 새 장은 앞 장 아래쪽 30% 판보다 쉽지 않게
    const prev = all().filter(l => Math.ceil(l.n / 10) === ch - 1).map(l => l.score).sort((x, y) => x - y);
    const floorScore = Math.max(0, ...all().filter(l => Math.ceil(l.n / 10) === ch).map(l => l.score), prev.length ? prev[Math.floor(prev.length * 0.3)] : 0);
    const cands: Candidate[] = [];
    const local = new Set<string>();
    let tries = 0;
    for (const k in REJECT) REJECT[k] = 0;
    while (cands.length < need * 12 && tries < 40000) {
      tries++;
      const c = tryOne(rng, rule);
      if (!c || keys.has(c.key) || local.has(c.key) || c.score < floorScore) continue;
      local.add(c.key); cands.push(c);
    }
    if (cands.length < need) throw new Error(`${ch}장: 후보 ${cands.length}개뿐 (필요 ${need}, 시도 ${tries}) ${JSON.stringify(REJECT)}`);
    // 꽉 찬 판 먼저: 빈칸 비율 아래쪽 절반에서 고른다
    const dense = cands.slice().sort((a, b) => a.empty - b.empty).slice(0, Math.max(need, Math.ceil(cands.length / 2)));
    for (const c of pickSpread(dense, need, ch === 1 ? 0 : 0.05, 0.95)) {
      const lv: LevelDef = { n: all().length + 1, w: c.w, h: c.h, map: c.map, pieces: c.pieces, rocks: c.rocks, depth: c.depth, score: c.score };
      added.push(lv); keys.add(c.key);
    }
    console.error(`${ch}장: 후보 ${cands.length}개 (시도 ${tries}) → ${need}판 ${JSON.stringify(REJECT)}`);
  }

  for (const lv of added) {
    console.log(`${String(lv.n).padStart(3)}판 ${Math.ceil(lv.n / 10)}장 ${lv.w}×${lv.h} 조각 ${lv.pieces} 바위 ${lv.rocks} 깊이 ${lv.depth} 점수 ${lv.score}`);
    console.log(toRows(parseLevel(lv.map, lv.w, lv.h)).map(r => '      ' + r).join('\n'));
  }
  console.error(`${added.length}판 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
  if (dry || !added.length) return;

  const src = readFileSync(LEVELS_FILE, 'utf8');
  if (!src.includes(MARK)) throw new Error('levels.ts 에 덧붙일 자리 표시가 없어요');
  writeFileSync(LEVELS_FILE, src.replace(MARK, () => added.map(fmt).join('\n') + '\n' + MARK));
  const cfg = readFileSync(CONFIG_FILE, 'utf8');
  const m = /export const TRAFFIC_LEVELS = (\d+);/.exec(cfg);
  if (!m) throw new Error('config.ts 에 TRAFFIC_LEVELS 가 없어요');
  // 처음 판을 넣을 때는 1 그대로 (아직 내보낸 판이 없다)
  const next = have.length ? Number(m[1]) + 1 : Number(m[1]);
  writeFileSync(CONFIG_FILE, cfg.replace(m[0], () => `export const TRAFFIC_LEVELS = ${next};`));
  console.error(`levels.ts 에 ${added.length}판 덧붙임 (모두 ${all().length}판, TRAFFIC_LEVELS ${next})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
