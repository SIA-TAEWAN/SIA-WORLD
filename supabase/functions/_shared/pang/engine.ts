// 시아팡팡 규칙 엔진: 판 만들기·매치·특수 블록·장애물·목표·보너스 타임·자동 플레이.
// DOM 없이 돌아서 브라우저(games/pang) · 밸런스 스크립트 · Edge Function pang-finish(판 끝 다시 돌리기)가 같은 파일을 쓴다.
// 같은 시드 + 같은 바꾸기 순서면 어디서 돌려도 같은 판이 된다 (모든 무작위는 G.R — 시드 mulberry32).
// 규칙을 바꿔 같은 기록이 다른 결과를 내면 verify.ts 의 PANG_RULES 를 올린다.
export const KINDS = ['fire', 'water', 'wind', 'bolt', 'leaf', 'earth', 'light', 'dark', 'heart'];
export const NAME: Record<string, string> = { fire: '불', water: '물', wind: '바람', bolt: '번개', leaf: '풀', earth: '땅', light: '빛', dark: '어둠', heart: '마음' };

export type Pos = [number, number];
export type Special = 'line' | 'orb' | null;
export interface Tile { id: number; k: string; sp: Special; bomb?: number; fresh?: boolean }
export interface Cell { hole: boolean; ice: number; box: number; vine: boolean; lock: string | null; fog: boolean; paint: boolean; t: Tile | null }
export interface GoalDef { t: string; k?: string; n?: number }
export interface Goal { t: string; k?: string; n: number; left: number }
/** 스테이지 (levels.json 한 줄) */
export interface Level {
  id?: number; chapter?: number; name?: string; boss?: boolean; intro?: string;
  map: string[]; kinds: string[]; goals: GoalDef[]; moves: number; stars?: number[];
  bombTimer?: number; nutCap?: number; bombCap?: number; portals?: number[][];
}
export interface OrbVis { r: number; c: number; k: string | null; cells: Pos[]; line?: boolean }
export type GameState = 'play' | 'bonus' | 'done' | 'lose';
export interface Game {
  L: Level; R: () => number; rows: number; cols: number; cells: Cell[][]; score: number; moves: number; nextId: number; combo: number;
  goals: Goal[]; forced: Pos[] | null; lastSwap: [Pos, Pos] | null; state: GameState;
  turnDone: boolean; fogHit: boolean; nutQueue: number; bombQueue: number; lanes: Pos[][]; teleports: number[] | null;
  fogSpread: [number, number, number, number] | null; boom: Pos | null; loseWhy: string | null; paintOn: boolean; orbVis?: OrbVis | null;
}
export interface Blast { k: string; r: number; c: number; cells: Pos[]; target?: string | null; targets?: Pos[] }
export interface ClearEvent {
  combo: number; cleared: { r: number; c: number; k: string; sp: Special; id: number }[]; blasts: Blast[];
  created: { r: number; c: number; k: string; sp: Special; id: number }[]; boxHits: number[][]; iceHits: number[][]; vines: Pos[];
  gain: number; movesAdded: number; quake: boolean; nuts: number[][]; locks: [number, number, string][]; fogs: Pos[]; painted: Pos[]; bombs: Pos[];
}
export type SwapResult = { ok: false; bounce?: boolean } | { ok: true; kind: 'match' | 'orb' | 'combo' };
export type SettleResult = 'win' | 'lose' | 'shuffle' | 'idle' | 'bonus' | 'done' | GameState;

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseLevel(L: Level) {
  const rows = L.map.length, cols = L.map[0].length;
  return { rows, cols };
}

// 시즌2 장애물 (101판~) — 판 글자
//   n 열매 (정령이 아닌 타일: 맞출 수 없고, 길의 맨 아래 칸에 닿으면 모인다)
//   F W N T L E G D H  색 자물쇠 (칸을 막는다. 옆에서 그 색 정령이 터지거나 강화 효과에 맞으면 풀린다)
//   f 어둠 안개 (그 칸 정령이 터지면 걷힌다. 한 수 동안 안개를 하나도 못 걷으면 옆 칸으로 하나 번진다)
//   p 빛 바닥 (처음부터 칠해진 칸. 칠해진 칸이 낀 매치는 그 매치 칸을 모두 칠한다)
//   m 시한 정령 (L.bombTimer 수 안에 터뜨려야 한다. 0이 되면 그 판은 실패)
//   L.portals [[a, b], ...] 정령 문: a 줄 맨 아래로 떨어진 정령이 b 줄 맨 위로 나온다
export const LOCK_CH: Record<string, string> = { F: 'fire', W: 'water', N: 'wind', T: 'bolt', L: 'leaf', E: 'earth', G: 'light', D: 'dark', H: 'heart' };
export const NUT = 'nut';

export function createGame(L: Level, seed: number): Game {
  const { rows, cols } = parseLevel(L);
  const G: Game = {
    L, R: rng(seed), rows, cols, cells: [], score: 0, moves: L.moves, nextId: 1, combo: 0,
    goals: [], forced: null, lastSwap: null, state: 'play',
    turnDone: true, fogHit: false, nutQueue: 0, bombQueue: 0, lanes: [], teleports: null, fogSpread: null, boom: null, loseWhy: null, paintOn: false,
  };
  let ice = 0, box = 0, vine = 0, lock = 0, fog = 0, nuts = 0, bombs = 0;
  const hasGoal = (t: string) => L.goals.some(g => g.t === t);
  G.paintOn = hasGoal('paint');
  for (let r = 0; r < rows; r++) {
    const row: Cell[] = [];
    for (let c = 0; c < cols; c++) {
      const ch = L.map[r][c];
      const cell: Cell = { hole: ch === 'x', ice: 0, box: 0, vine: false, lock: null, fog: false, paint: false, t: null };
      if (ch === '1') cell.ice = 1;
      if (ch === '2') cell.ice = 2;
      if (ch === 'b') cell.box = 1;
      if (ch === 'B') cell.box = 2;
      if (ch === 'v') cell.vine = true;
      if (ch === 'V') { cell.vine = true; cell.ice = 1; }
      if (LOCK_CH[ch]) { cell.lock = LOCK_CH[ch]; lock++; }
      if (ch === 'f') { cell.fog = true; fog++; }
      if (ch === 'p') cell.paint = true;
      if (ch === 'n') nuts++;
      if (ch === 'm') bombs++;
      ice += cell.ice; box += cell.box; vine += cell.vine ? 1 : 0;
      row.push(cell);
    }
    G.cells.push(row);
  }
  G.lanes = makeLanes(G, L.portals);
  for (const g of L.goals) {
    if (g.t === 'score') G.goals.push({ t: 'score', n: g.n!, left: g.n! });
    if (g.t === 'collect') G.goals.push({ t: 'collect', k: g.k, n: g.n!, left: g.n! });
    if (g.t === 'ice') G.goals.push({ t: 'ice', n: ice, left: ice });
    if (g.t === 'box') G.goals.push({ t: 'box', n: box, left: box });
    if (g.t === 'vine') G.goals.push({ t: 'vine', n: vine, left: vine });
    if (g.t === 'lock') G.goals.push({ t: 'lock', n: lock, left: lock });
    if (g.t === 'fog') G.goals.push({ t: 'fog', n: fog, left: fog });
    if (g.t === 'nut') { const n = Math.max(nuts, g.n || 0); G.nutQueue = n - nuts; G.goals.push({ t: 'nut', n, left: n }); }
    if (g.t === 'bomb') { const n = Math.max(bombs, g.n || 0); G.bombQueue = n - bombs; G.goals.push({ t: 'bomb', n, left: n }); }
    if (g.t === 'paint') G.goals.push({ t: 'paint', n: 0, left: 0 });
  }
  let tries = 0;
  do { fillFresh(G); tries++; } while (!hasMoves(G) && tries < 50);
  const pg = G.goals.find(g => g.t === 'paint');
  if (pg) { pg.n = pg.left = unpainted(G); }
  return G;
}

/** 정령이 떨어지는 길: 보통은 줄마다 위→아래. 정령 문이 있으면 a 줄 다음에 b 줄이 이어진다 (b 줄은 따로 채우지 않는다) */
function makeLanes(G: Game, portals: number[][] | undefined): Pos[][] {
  const next = new Map<number, number>(), into = new Set<number>();
  for (const [a, b] of portals || []) { next.set(a, b); into.add(b); }
  const lanes: Pos[][] = [];
  for (let c = 0; c < G.cols; c++) {
    if (into.has(c)) continue;
    const lane: Pos[] = [];
    let cc: number | undefined = c, guard = 0;
    while (cc != null && guard++ < G.cols) { for (let r = 0; r < G.rows; r++) lane.push([r, cc]); cc = next.get(cc); }
    lanes.push(lane);
  }
  return lanes;
}

function newTile(G: Game, k: string, sp?: Special): Tile { return { id: G.nextId++, k, sp: sp || null }; }
function randKind(G: Game): string { return G.L.kinds[Math.floor(G.R() * G.L.kinds.length)]; }
function holdsTile(cell: Cell): boolean { return !cell.hole && cell.box === 0 && !cell.lock; }
export function movable(cell: Cell | null | undefined): cell is Cell & { t: Tile } { return !!cell && holdsTile(cell) && !!cell.t && !cell.vine; }
function cellAt(G: Game, r: number, c: number): Cell | null { return r >= 0 && c >= 0 && r < G.rows && c < G.cols ? G.cells[r][c] : null; }
function kindAt(G: Game, r: number, c: number): string | null { const e = cellAt(G, r, c); return e && e.t && e.t.k !== 'orb' && e.t.k !== NUT ? e.t.k : null; }
export function isNut(t: Tile | null | undefined): boolean { return !!t && t.k === NUT; }
/** 정령(열매·구슬이 아닌 것) */
function spiritTile(t: Tile | null): t is Tile { return !!t && t.k !== NUT && t.k !== 'orb'; }
/** 칠할 칸: 구멍·상자가 아닌 칸 (색 자물쇠 칸도 — 풀리면 정령이 놓이니 처음부터 센다) */
function paintable(e: Cell): boolean { return !e.hole && e.box === 0; }
function unpainted(G: Game): number { let n = 0; for (const row of G.cells) for (const e of row) if (paintable(e) && !e.paint) n++; return n; }
function countTiles(G: Game, f: (t: Tile) => boolean): number { let n = 0; for (const row of G.cells) for (const e of row) if (e.t && f(e.t)) n++; return n; }

function fillFresh(G: Game) {
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
    const e = G.cells[r][c];
    if (!holdsTile(e)) { e.t = null; continue; }
    const ch = G.L.map[r][c];
    if (ch === 'n') { e.t = newTile(G, NUT); continue; }
    let k: string, n = 0;
    do { k = randKind(G); n++; } while (n < 30 && ((kindAt(G, r, c - 1) === k && kindAt(G, r, c - 2) === k) || (kindAt(G, r - 1, c) === k && kindAt(G, r - 2, c) === k)));
    e.t = newTile(G, k);
    if (ch === 'm') e.t.bomb = G.L.bombTimer || 8;
  }
}

export interface Group { k: string; cells: Pos[]; sp: Special; longest: Pos[] }
export function findGroups(G: Game): Group[] {
  const runs: { cells: Pos[]; k: string }[] = [];
  for (let r = 0; r < G.rows; r++) {
    let s = 0;
    for (let c = 1; c <= G.cols; c++) {
      const k0 = kindAt(G, r, s);
      if (c < G.cols && k0 && kindAt(G, r, c) === k0) continue;
      if (k0 && c - s >= 3) { const cells: Pos[] = []; for (let i = s; i < c; i++) cells.push([r, i]); runs.push({ cells, k: k0 }); }
      s = c;
    }
  }
  for (let c = 0; c < G.cols; c++) {
    let s = 0;
    for (let r = 1; r <= G.rows; r++) {
      const k0 = kindAt(G, s, c);
      if (r < G.rows && k0 && kindAt(G, r, c) === k0) continue;
      if (k0 && r - s >= 3) { const cells: Pos[] = []; for (let i = s; i < r; i++) cells.push([i, c]); runs.push({ cells, k: k0 }); }
      s = r;
    }
  }
  if (!runs.length) return [];
  const parent = runs.map((_, i) => i);
  const find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]));
  const owner = new Map<number, number>();
  runs.forEach((run, i) => {
    for (const [r, c] of run.cells) {
      const key = r * 64 + c;
      if (owner.has(key)) parent[find(i)] = find(owner.get(key)!); else owner.set(key, i);
    }
  });
  const groups = new Map<number, { k: string; cells: Map<number, Pos>; longest: { cells: Pos[]; k: string }; maxLen: number }>();
  runs.forEach((run, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, { k: run.k, cells: new Map(), longest: run, maxLen: 0 });
    const g = groups.get(root)!;
    for (const [r, c] of run.cells) g.cells.set(r * 64 + c, [r, c]);
    if (run.cells.length > g.maxLen) { g.maxLen = run.cells.length; g.longest = run; }
  });
  const out: Group[] = [];
  for (const g of groups.values()) {
    const cells = [...g.cells.values()];
    let sp: Special = null;
    if (g.maxLen >= 5) sp = 'orb';
    else if (g.maxLen === 4 || cells.length >= 5) sp = 'line';
    out.push({ k: g.k, cells, sp, longest: g.longest.cells });
  }
  return out;
}

function adjacent(a: Pos, b: Pos): boolean { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1; }

function swapTiles(G: Game, a: Pos, b: Pos) {
  const A = G.cells[a[0]][a[1]], B = G.cells[b[0]][b[1]];
  const t = A.t; A.t = B.t; B.t = t;
}

export function canSwap(G: Game, a: Pos, b: Pos): boolean {
  return adjacent(a, b) && movable(cellAt(G, a[0], a[1])) && movable(cellAt(G, b[0], b[1]));
}

// returns {ok, kind:'match'|'orb'|'combo'}
export function swap(G: Game, a: Pos, b: Pos): SwapResult {
  if (G.state !== 'play' || !canSwap(G, a, b)) return { ok: false };
  const A = G.cells[a[0]][a[1]].t!, B = G.cells[b[0]][b[1]].t!;
  G.combo = 0;
  G.turnDone = false; G.fogHit = false; G.fogSpread = null; G.boom = null;
  if (A.sp === 'orb' || B.sp === 'orb') {
    G.moves--;
    G.lastSwap = [a, b];
    const forced: Pos[] = [];
    if (A.sp === 'orb' && B.sp === 'orb') {
      A.sp = null; B.sp = null;
      for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) { const e = G.cells[r][c]; if (holdsTile(e) && e.t) forced.push([r, c]); else if (e.box || e.lock) forced.push([r, c]); }
      G.orbVis = { r: b[0], c: b[1], k: 'all', cells: forced.slice() };
    } else {
      const orbPos = A.sp === 'orb' ? a : b, other = A.sp === 'orb' ? B : A;
      G.cells[orbPos[0]][orbPos[1]].t!.sp = null;
      // 열매와 바꾸면 판에 가장 많은 정령을 없앤다 (열매는 터지지 않는다)
      const k = isNut(other) ? mostKind(G) : other.k, toLine = other.sp === 'line';
      forced.push(orbPos);
      const targets: Pos[] = [];
      for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
        const e = G.cells[r][c];
        if (holdsTile(e) && e.t && e.t.k === k) { if (toLine && !e.t.sp) e.t.sp = 'line'; forced.push([r, c]); targets.push([r, c]); }
      }
      G.orbVis = { r: orbPos[0], c: orbPos[1], k, cells: targets, line: toLine };
    }
    G.forced = forced;
    return { ok: true, kind: 'orb' };
  }
  if (A.sp && B.sp) {
    G.moves--; G.lastSwap = [a, b];
    swapTiles(G, a, b);
    G.forced = [a, b];
    return { ok: true, kind: 'combo' };
  }
  swapTiles(G, a, b);
  if (!findGroups(G).length) { swapTiles(G, a, b); return { ok: false, bounce: true }; }
  G.moves--; G.lastSwap = [a, b];
  return { ok: true, kind: 'match' };
}

/** 판에 가장 많은 정령 종류 (구슬·열매 빼고) */
function mostKind(G: Game): string | null {
  const count: Record<string, number> = {};
  for (const row of G.cells) for (const e of row) if (spiritTile(e.t)) count[e.t.k] = (count[e.t.k] || 0) + 1;
  let best: string | null = null, bn = -1;
  for (const kk in count) if (count[kk] > bn) { bn = count[kk]; best = kk; }
  return best;
}

function effectCells(G: Game, r: number, c: number, k: string, sp: Special): { cells: Pos[]; extra: { k?: string | null; quake?: boolean; targets?: Pos[] } } {
  const out: Pos[] = [];
  const add = (rr: number, cc: number) => { if (cellAt(G, rr, cc) && !G.cells[rr][cc].hole) out.push([rr, cc]); };
  const extra: { k?: string | null; quake?: boolean; targets?: Pos[] } = {};
  if (sp === 'orb') {
    const best = mostKind(G);
    for (let rr = 0; rr < G.rows; rr++) for (let cc = 0; cc < G.cols; cc++) { const e = G.cells[rr][cc]; if (e.t && e.t.k === best) out.push([rr, cc]); }
    extra.k = best;
    return { cells: out, extra };
  }
  switch (k) {
    case 'fire': for (let cc = 0; cc < G.cols; cc++) add(r, cc); break;
    case 'water': for (let rr = 0; rr < G.rows; rr++) add(rr, c); break;
    case 'bolt': for (let cc = 0; cc < G.cols; cc++) add(r, cc); for (let rr = 0; rr < G.rows; rr++) if (rr !== r) add(rr, c); break;
    case 'leaf': for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) add(r + dr, c + dc); break;
    case 'dark': for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) add(r + dr, c + dc); break;
    case 'light': for (let d = -Math.max(G.rows, G.cols); d <= Math.max(G.rows, G.cols); d++) { add(r + d, c + d); if (d) add(r + d, c - d); } break;
    case 'heart': for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) if (Math.abs(dr) + Math.abs(dc) <= 2) add(r + dr, c + dc); break;
    case 'earth': for (let d = -2; d <= 2; d++) { add(r + d, c); if (d) add(r, c + d); } extra.quake = true; break;
    case 'wind': {
      add(r, c);
      const pri: Pos[] = [], rest: Pos[] = [];
      for (let rr = 0; rr < G.rows; rr++) for (let cc = 0; cc < G.cols; cc++) {
        if (rr === r && cc === c) continue;
        const e = G.cells[rr][cc];
        if (e.hole) continue;
        if (isNut(e.t)) continue;
        const want = e.box > 0 || e.ice > 0 || e.vine || e.lock || e.fog || (G.paintOn && holdsTile(e) && !e.paint) || (e.t && e.t.bomb) || (e.t && G.goals.some(g => g.t === 'collect' && g.left > 0 && g.k === e.t!.k));
        if (want) pri.push([rr, cc]); else if (e.t) rest.push([rr, cc]);
      }
      const pick = (arr: Pos[]) => arr.splice(Math.floor(G.R() * arr.length), 1)[0];
      let n = 8;
      while (n > 0 && pri.length) { out.push(pick(pri)); n--; }
      while (n > 0 && rest.length) { out.push(pick(rest)); n--; }
      extra.targets = out.slice(1);
      break;
    }
  }
  return { cells: out, extra };
}

function goal(G: Game, t: string, k: string | null, n: number) {
  for (const g of G.goals) if (g.t === t && (t !== 'collect' || g.k === k)) g.left = Math.max(0, g.left - n);
}

export function stepClear(G: Game): ClearEvent | null {
  const forced = G.forced || [];
  G.forced = null;
  const nuts = collectNuts(G);
  const groups = findGroups(G);
  if (!groups.length && !forced.length && !nuts.length) { G.lastSwap = null; return null; }
  G.combo++;
  const ev: ClearEvent = { combo: G.combo, cleared: [], blasts: [], created: [], boxHits: [], iceHits: [], vines: [], gain: 0, movesAdded: 0, quake: false, nuts, locks: [], fogs: [], painted: [], bombs: [] };
  ev.gain += nuts.length * 300;
  // 빛 바닥: 칠해진 칸이 낀 매치는 그 매치 칸을, 칠해진 칸의 강화 효과는 효과 칸을 모두 칠한다
  const paint = (cells: Pos[]) => {
    if (!G.paintOn) return;
    for (const [r, c] of cells) { const e = G.cells[r][c]; if (paintable(e) && !e.paint) { e.paint = true; ev.painted.push([r, c]); ev.gain += 10; } }
  };
  const painted = (r: number, c: number) => G.paintOn && G.cells[r][c].paint;
  if (G.orbVis) {
    ev.blasts.push({ k: 'orb', r: G.orbVis.r, c: G.orbVis.c, cells: G.orbVis.cells, target: G.orbVis.k });
    if (painted(G.orbVis.r, G.orbVis.c) || (G.lastSwap && G.lastSwap.some(p => painted(p[0], p[1])))) paint(G.orbVis.cells.concat(G.lastSwap || []));
    G.orbVis = null;
  }
  const set = new Map<number, Pos>();
  const matched = new Map<number, string>();   // 매치된 칸 → 정령 종류 (색 자물쇠는 옆에서 같은 색이 터져야 풀린다)
  const addCell = (r: number, c: number) => { const key = r * 64 + c; if (!set.has(key)) set.set(key, [r, c]); };
  const creates: { r: number; c: number; k: string; sp: Special }[] = [];
  for (const g of groups) {
    for (const [r, c] of g.cells) { addCell(r, c); matched.set(r * 64 + c, g.k); }
    if (g.cells.some(p => painted(p[0], p[1]))) paint(g.cells);
    if (g.sp) {
      let pos: Pos | null = null;
      if (G.lastSwap) for (const p of [G.lastSwap[1], G.lastSwap[0]]) if (g.cells.some(q => q[0] === p[0] && q[1] === p[1])) { pos = p; break; }
      if (!pos) {
        // 가운데에서 가까운 칸부터, 덩굴 없는 칸 (덩굴 칸은 타일이 남아 특수 블록이 생기지 못한다)
        const mid = Math.floor(g.longest.length / 2);
        const order = g.longest.map((p, i) => [p, Math.abs(i - mid)] as [Pos, number]).sort((a, b) => a[1] - b[1]).map(q => q[0]);
        pos = order.find(p => !G.cells[p[0]][p[1]].vine) || g.longest[mid];
      }
      creates.push({ r: pos[0], c: pos[1], k: g.sp === 'orb' ? 'orb' : g.k, sp: g.sp });
    }
  }
  for (const [r, c] of forced) addCell(r, c);
  // expand specials
  const triggered = new Set<number>();
  const queue = [...set.values()];
  while (queue.length) {
    const [r, c] = queue.shift()!;
    const e = G.cells[r][c];
    if (!e.t || !e.t.sp || triggered.has(e.t.id)) continue;
    triggered.add(e.t.id);
    const { cells, extra } = effectCells(G, r, c, e.t.k, e.t.sp);
    ev.blasts.push({ k: e.t.sp === 'orb' ? 'orb' : e.t.k, r, c, cells, target: extra.k, targets: extra.targets });
    if (painted(r, c)) paint(cells);
    if (e.t.k === 'heart' && e.t.sp === 'line' && G.state === 'play') { G.moves++; ev.movesAdded++; }
    if (extra.quake) ev.quake = true;
    for (const [rr, cc] of cells) { const key = rr * 64 + cc; if (!set.has(key)) { set.set(key, [rr, cc]); queue.push([rr, cc]); } }
  }
  const hitBox = new Set<number>(), hitIce = new Set<number>();
  const doBox = (r: number, c: number) => {
    const key = r * 64 + c, e = G.cells[r][c];
    if (e.box <= 0 || hitBox.has(key)) return;
    hitBox.add(key); e.box--; goal(G, 'box', null, 1); ev.gain += 40; ev.boxHits.push([r, c, e.box]);
  };
  const doIce = (r: number, c: number) => {
    const key = r * 64 + c, e = G.cells[r][c];
    if (e.ice <= 0 || hitIce.has(key)) return;
    hitIce.add(key); e.ice--; goal(G, 'ice', null, 1); ev.gain += 40; ev.iceHits.push([r, c, e.ice]);
  };
  const doLock = (r: number, c: number) => {
    const e = G.cells[r][c];
    if (!e.lock) return;
    ev.locks.push([r, c, e.lock]); e.lock = null; goal(G, 'lock', null, 1); ev.gain += 60;
  };
  if (ev.quake) {
    // 땅 강화: 판의 상자·얼음 한 번씩 + 색 자물쇠 · 어둠 안개도 (시즌1 판에는 없어 예전과 같다)
    for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
      doBox(r, c); doIce(r, c); doLock(r, c);
      const e = G.cells[r][c]; if (e.fog) { e.fog = false; G.fogHit = true; ev.fogs.push([r, c]); ev.gain += 40; }
    }
  }
  for (const [r, c] of set.values()) {
    const e = G.cells[r][c];
    if (e.hole) continue;
    if (e.box > 0) { doBox(r, c); continue; }
    if (e.lock) { doLock(r, c); continue; }
    if (!e.t || isNut(e.t)) continue;
    if (e.vine) {
      e.vine = false; goal(G, 'vine', null, 1); ev.gain += 60; ev.vines.push([r, c]);
      if (e.t.sp && triggered.has(e.t.id)) e.t.sp = null;
      continue;
    }
    ev.cleared.push({ r, c, k: e.t.k, sp: e.t.sp, id: e.t.id });
    ev.gain += 20 * (G.state === 'bonus' ? 1 : G.combo);
    if (e.t.k !== 'orb') goal(G, 'collect', e.t.k, 1);
    if (e.t.bomb) { ev.bombs.push([r, c]); goal(G, 'bomb', null, 1); ev.gain += 100; }
    doIce(r, c);
    if (e.fog) { e.fog = false; G.fogHit = true; ev.fogs.push([r, c]); ev.gain += 40; }
    e.t = null;
  }
  for (const [key, k] of matched) {
    const r = Math.floor(key / 64), c = key % 64;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = cellAt(G, r + dr, c + dc);
      if (n && n.box > 0) doBox(r + dr, c + dc);
      if (n && n.lock === k) doLock(r + dr, c + dc);
    }
  }
  if (ev.fogs.length) fogGoal(G);
  if (G.paintOn) paintGoal(G);
  for (const cr of creates) {
    const e = G.cells[cr.r][cr.c];
    if (e.t || !holdsTile(e)) continue;
    e.t = newTile(G, cr.k, cr.sp);
    ev.created.push({ r: cr.r, c: cr.c, k: cr.k, sp: cr.sp, id: e.t.id });
    ev.gain += cr.sp === 'orb' ? 300 : 100;
  }
  G.score += ev.gain;
  goalScore(G);
  G.lastSwap = null;
  return ev;
}

function goalScore(G: Game) { for (const g of G.goals) if (g.t === 'score') g.left = Math.max(0, g.n - G.score); }
function fogGoal(G: Game) { let n = 0; for (const row of G.cells) for (const e of row) if (e.fog) n++; for (const g of G.goals) if (g.t === 'fog') g.left = n; }
function paintGoal(G: Game) { const n = unpainted(G); for (const g of G.goals) if (g.t === 'paint') g.left = n; }

/** 길의 맨 아래 칸에 닿은 열매를 모은다 → [[r, c, id]] */
function collectNuts(G: Game): number[][] {
  const out: number[][] = [];
  if (!G.goals.some(g => g.t === 'nut')) return out;
  for (const lane of G.lanes) {
    for (let i = lane.length - 1; i >= 0; i--) {
      const [r, c] = lane[i], e = G.cells[r][c];
      if (!holdsTile(e)) continue;
      if (isNut(e.t)) { out.push([r, c, e.t!.id]); e.t = null; goal(G, 'nut', null, 1); }
      break;
    }
  }
  return out;
}

/** 떨어뜨리고 위에서 채운다. 정령 문을 지난 타일은 G.teleports (화면이 문 위에서 다시 떨어뜨린다) */
export function gravity(G: Game): number[] {
  const spawned: number[] = [];
  G.teleports = [];
  for (const lane of G.lanes) {
    const slots: Pos[] = [];
    for (const [r, c] of lane) { const e = G.cells[r][c]; if (holdsTile(e) && !(e.t && e.vine)) slots.push([r, c]); }
    const tiles = slots.map(([r, c]) => G.cells[r][c].t).filter((t): t is Tile => !!t);
    const from = new Map<number, number>();
    for (const [r, c] of slots) { const t = G.cells[r][c].t; if (t) from.set(t.id, c); }
    let ti = tiles.length - 1;
    for (let i = slots.length - 1; i >= 0; i--) G.cells[slots[i][0]][slots[i][1]].t = ti >= 0 ? tiles[ti--] : null;
    let n = 0, top: Tile | null = null;
    const fresh: Tile[] = [];
    for (let i = slots.length - 1; i >= 0; i--) {
      const e = G.cells[slots[i][0]][slots[i][1]];
      if (!e.t) { e.t = newTile(G, randKind(G)); n++; top = e.t; fresh.push(e.t); }
    }
    // 열매 · 시한 정령은 정해진 수만큼 위에서 새로 나온다 (판에 너무 많지 않게)
    if (top && G.nutQueue > 0 && countTiles(G, isNut) < (G.L.nutCap || 2) && G.R() < 0.35) { top.k = NUT; G.nutQueue--; }
    if (fresh.length && G.bombQueue > 0 && countTiles(G, t => !!t.bomb) < (G.L.bombCap || 2) && G.R() < 0.3) {
      const t = fresh.find(t => !isNut(t));
      if (t) { t.bomb = G.L.bombTimer || 8; t.fresh = true; G.bombQueue--; }   // 새로 나온 수에는 줄지 않는다
    }
    if (G.lanes.length !== G.cols || lane.length > G.rows) {
      for (const [r, c] of slots) { const t = G.cells[r][c].t; if (t && from.has(t.id) && from.get(t.id) !== c) G.teleports.push(t.id); }
    }
    spawned.push(n);
  }
  return spawned;
}

export function goalsDone(G: Game): boolean { return G.goals.every(g => g.left <= 0); }

export function hasMoves(G: Game): boolean {
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
    const e = G.cells[r][c];
    if (!movable(e)) continue;
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const n = cellAt(G, r + dr, c + dc);
      if (!movable(n)) continue;
      if (e.t.sp === 'orb' || n.t.sp === 'orb' || (e.t.sp && n.t.sp)) return true;
      swapTiles(G, [r, c], [r + dr, c + dc]);
      const ok = findGroups(G).length > 0;
      swapTiles(G, [r, c], [r + dr, c + dc]);
      if (ok) return true;
    }
  }
  return false;
}

export function shuffle(G: Game): boolean {
  const pos: Pos[] = [];
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) if (movable(G.cells[r][c]) && !G.cells[r][c].t!.sp && !isNut(G.cells[r][c].t)) pos.push([r, c]);
  for (let tries = 0; tries < 60; tries++) {
    for (const [r, c] of pos) {
      let k: string, n = 0;
      do { k = randKind(G); n++; } while (n < 30 && ((kindAt(G, r, c - 1) === k && kindAt(G, r, c - 2) === k) || (kindAt(G, r - 1, c) === k && kindAt(G, r - 2, c) === k)));
      G.cells[r][c].t!.k = k;
    }
    if (!findGroups(G).length && hasMoves(G)) return true;
  }
  return false;
}

/** 한 수가 끝난 뒤 (연쇄가 멈춘 뒤 한 번): 시한 정령 숫자 줄이기 · 안개 번지기 */
function turnEnd(G: Game) {
  G.fogSpread = null; G.boom = null;
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
    const t = G.cells[r][c].t;
    if (t && t.bomb) { if (t.fresh) { t.fresh = false; continue; } t.bomb--; if (t.bomb <= 0 && !G.boom) G.boom = [r, c]; }
  }
  if (G.boom) { G.state = 'lose'; G.loseWhy = 'bomb'; return; }
  if (!G.fogHit && G.goals.some(g => g.t === 'fog')) {
    const from: [number, number, Pos[]][] = [];
    for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
      if (!G.cells[r][c].fog) continue;
      const to: Pos[] = [];
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = cellAt(G, r + dr, c + dc); if (n && holdsTile(n) && !n.fog && !isNut(n.t)) to.push([r + dr, c + dc]); }
      if (to.length) from.push([r, c, to]);
    }
    if (from.length) {
      const [r, c, to] = from[Math.floor(G.R() * from.length)];
      const [tr, tc] = to[Math.floor(G.R() * to.length)];
      G.cells[tr][tc].fog = true;
      G.fogSpread = [r, c, tr, tc];
      fogGoal(G);
    }
  }
  G.fogHit = false;
}

// after cascade settles: decide state
export function settle(G: Game): SettleResult {
  if (G.state === 'play') {
    if (goalsDone(G)) { G.state = 'bonus'; return 'win'; }
    if (!G.turnDone) { G.turnDone = true; turnEnd(G); if ((G.state as GameState) === 'lose') return 'lose'; }
    if (G.moves <= 0) { G.state = 'lose'; return 'lose'; }
    if (!hasMoves(G)) { shuffle(G); return 'shuffle'; }
    return 'idle';
  }
  if (G.state === 'bonus') {
    if (G.moves > 0) return 'bonus';
    G.state = 'done';
    return 'done';
  }
  return G.state;
}

export function bonusStep(G: Game, n?: number): { r: number; c: number; k: string; id: number }[] | null {
  if (G.moves <= 0) return null;
  n = Math.max(1, Math.min(n || 1, G.moves));
  const pos: Pos[] = [];
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) { const e = G.cells[r][c]; if (movable(e) && !e.t.sp && !isNut(e.t)) pos.push([r, c]); }
  const out: { r: number; c: number; k: string; id: number }[] = [];
  G.forced = [];
  for (let i = 0; i < n; i++) {
    G.moves--; G.score += 200;
    if (!pos.length) continue;
    const p = pos.splice(Math.floor(G.R() * pos.length), 1)[0];
    const e = G.cells[p[0]][p[1]];
    e.t!.sp = 'line';
    G.forced.push(p);
    out.push({ r: p[0], c: p[1], k: e.t!.k, id: e.t!.id });
  }
  goalScore(G);
  return out.length ? out : null;
}

/** 보너스 타임 한 번에 바꾸는 정령 수 (화면 · 다시 돌리기가 같아야 한다) */
export function bonusCount(moves: number): number { return moves > 8 ? 3 : moves > 3 ? 2 : 1; }

export function stars(G: Game): number {
  if (G.state !== 'done' && G.state !== 'bonus') return 0;
  const s = G.L.stars || [0, 0];
  return G.score >= s[1] ? 3 : G.score >= s[0] ? 2 : 1;
}

export function resolveAll(G: Game, onEvent?: (ev: ClearEvent) => void) {
  let ev: ClearEvent | null, n = 0;
  while ((ev = stepClear(G))) { gravity(G); if (onEvent) onEvent(ev); if (++n > 200) break; }
}

// ---- bot (heuristic) ----
function evalSwap(G: Game, a: Pos, b: Pos): number {
  const A = G.cells[a[0]][a[1]].t!, B = G.cells[b[0]][b[1]].t!;
  if (A.sp === 'orb' && B.sp === 'orb') return 60;
  if (A.sp === 'orb' || B.sp === 'orb') {
    const o = A.sp === 'orb' ? B : A;
    const k = isNut(o) ? mostKind(G) : o.k;
    let n = 0;
    for (const row of G.cells) for (const e of row) if (e.t && e.t.k === k) n++;
    return n * (o.sp ? 3 : 1.4) + 8;
  }
  if (A.sp && B.sp) return 30;
  swapTiles(G, a, b);
  const groups = findGroups(G);
  let v = 0;
  const nutGoal = G.goals.some(q => q.t === 'nut' && q.left > 0);
  for (const g of groups) {
    const lit = G.paintOn && g.cells.some(([r, c]) => G.cells[r][c].paint);
    for (const [r, c] of g.cells) {
      const e = G.cells[r][c], t = e.t!;
      v += 1;
      if (e.ice) v += 1.6;
      if (e.vine) v += 2.2;
      if (t.sp) v += 7;
      if (G.goals.some(q => q.t === 'collect' && q.left > 0 && q.k === t.k)) v += 1.4;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = cellAt(G, r + dr, c + dc); if (n && n.box > 0) v += 1.8; if (n && n.lock === g.k) v += 2.5; }
      if (e.fog) v += 1.8;
      if (t.bomb) v += t.bomb <= 3 ? 30 : 6 + Math.max(0, 10 - t.bomb) * 2;
      if (lit && !e.paint) v += 1.2;
      if (nutGoal) for (let rr = r - 1; rr >= 0; rr--) if (isNut(G.cells[rr][c].t)) { v += rr === r - 1 ? 6 : 3.5; break; }
      v += r * 0.04;
    }
    if (g.sp === 'line') v += 5;
    if (g.sp === 'orb') v += 12;
  }
  swapTiles(G, a, b);
  // 열매를 아래로 내리는 이동
  if (groups.length && nutGoal && a[1] === b[1]) { if (isNut(A) && b[0] > a[0]) v += 8; if (isNut(B) && a[0] > b[0]) v += 8; }
  return groups.length ? v : -1;
}

export function botMove(G: Game, noise?: number): [Pos, Pos] | null {
  let best: [Pos, Pos] | null = null, bv = -1;
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) for (const [dr, dc] of [[0, 1], [1, 0]]) {
    const a: Pos = [r, c], b: Pos = [r + dr, c + dc];
    if (!canSwap(G, a, b)) continue;
    const v = evalSwap(G, a, b);
    if (v < 0) continue;
    const vv = v + (noise ? G.R() * noise : 0);
    if (vv > bv) { bv = vv; best = [a, b]; }
  }
  return best;
}

export function hint(G: Game): [Pos, Pos] | null { return botMove(G, 0); }

export function playBot(L: Level, seed: number, opts?: { moves?: number; noise?: number }) {
  opts = opts || {};
  const G = createGame(Object.assign({}, L, { moves: opts.moves || L.moves }), seed);
  let used = 0;
  while (G.state === 'play') {
    const m = botMove(G, opts.noise == null ? 1.5 : opts.noise);
    if (!m) { shuffle(G); continue; }
    const res = swap(G, m[0], m[1]);
    if (!res.ok) { shuffle(G); continue; }
    used++;
    resolveAll(G);
    const s = settle(G);
    if (s === 'win') break;
    if (s === 'lose') break;
    if (used > 400) break;
  }
  const won = G.state === 'bonus';
  const preBonus = G.score;
  if (won) {
    while (G.moves > 0) { bonusStep(G); resolveAll(G); }
    G.state = 'done';
  }
  return { won, used, score: G.score, preBonus, goals: G.goals };
}

const api = { KINDS, NAME, NUT, LOCK_CH, rng, createGame, swap, canSwap, stepClear, gravity, settle, bonusStep, bonusCount, goalsDone, hasMoves, shuffle, stars, hint, botMove, playBot, resolveAll, findGroups, movable, isNut };
export default api;
