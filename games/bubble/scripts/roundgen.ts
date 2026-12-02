/**
 * 96라운드 만들기 → supabase/functions/_shared/bubble/rounds.ts (만든 결과를 저장소에 넣는다. 엔진은 이 파일만 읽는다).
 *
 *   npm run rounds            다시 만들어 쓰기
 *   npm run rounds -- --dry   검사만 (파일 안 씀)
 *
 * 같은 스크립트는 언제나 같은 96라운드를 만든다 (라운드 번호가 시드). 내보낸 뒤에 라운드를 바꾸면 그 라운드의 예전 기록은
 * 다르게 돌므로 BUBBLE_RULES 를 올린다.
 *
 * 모양: 원작처럼 4~5줄 간격 발판, 거의 좌우 대칭 (반쪽 무늬를 뒤집어 붙임), 천장 · 바닥 구멍은 같은 자리.
 * 요괴: 지역이 커질수록 수 · 종류 · 속도가 는다. 걷는 요괴는 1P 가 갈 수 있는 발판 위에만 (validate.ts 가 확인).
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COLS, REGIONS, ROUNDS_PER_REGION, ROWS } from '../../../supabase/functions/_shared/bubble/config.ts';
import { nextU32 } from '../../../supabase/functions/_shared/bubble/rng.ts';
import type { EnemySpawn, EnemyType, RoundDef, SpecialKind } from '../../../supabase/functions/_shared/bubble/types.ts';
import { FLYERS, SPAWNS, bodyFree, checkRound, reachable } from '../../../supabase/functions/_shared/bubble/validate.ts';

const OUT = fileURLToPath(new URL('../../../supabase/functions/_shared/bubble/rounds.ts', import.meta.url));

class R {
  s: number;
  constructor(seed: number) { this.s = seed; }
  int(n: number) { const [v, s] = nextU32(this.s); this.s = s; return v % n; }
  pick<T>(a: readonly T[]): T { return a[this.int(a.length)]; }
}

/** 반쪽 무늬 (2~15열, 14칸). 16~29열은 뒤집어 붙인다 */
const HALVES = [
  '..########....', '######........', '....######....', '##....####....', '...####...####',
  '......########', '###..###..###.', '..####..####..', '##..........##', '....##....##..',
  '.#####...#####', '#####....#####', '..##########..', '...###....####', '.......#######',
  '###.......###.', '..###.###.###.', '####..####..##',
];
const BOSS_HALVES = ['####..........', '.....####.....', '###.......####', '..........####'];
/** 발판 줄 모음 */
const ROW_SETS = [[21, 17, 13, 9, 5], [20, 15, 10, 5], [22, 18, 14, 10, 6], [21, 16, 11, 6]];
/** 천장 · 바닥 구멍 */
const HOLES = [[13, 18], [12, 19], [14, 17]];

/** 지역마다 처음 나오는 요괴 (PRD 표) */
const FIRST: [number, Exclude<EnemyType, 'reaper'>][] = [[1, 'wisp'], [2, 'rock'], [3, 'ghost'], [4, 'spring'], [5, 'wing'], [6, 'fire'], [8, 'bottle'], [10, 'laser']];
const poolOf = (region: number) => FIRST.filter(([r]) => r <= region).map(([, t]) => t);

function layout(rng: R, region: number, boss: boolean): string[] {
  const g: string[][] = Array.from({ length: ROWS }, () => Array(COLS).fill('.'));
  for (let r = 0; r < ROWS; r++) for (const c of [0, 1, COLS - 2, COLS - 1]) g[r][c] = '#';
  const [h0, h1] = rng.pick(HOLES);
  for (const r of [0, ROWS - 1]) for (let c = 2; c < COLS - 2; c++) g[r][c] = c >= h0 && c <= h1 ? '.' : '#';
  const rowsSet = boss ? [21, 15, 9] : rng.pick(ROW_SETS);
  // 지역마다 즐겨 쓰는 무늬 (같은 지역은 비슷한 느낌)
  const fav = HALVES.filter((_, i) => (i + region) % 3 !== 0);
  for (const r of rowsSet) {
    const half = boss ? rng.pick(BOSS_HALVES) : rng.pick(fav);
    const shift = !boss && rng.int(4) === 0 ? 1 : 0; // 가끔 조금 비대칭
    for (let i = 0; i < 14; i++) {
      if (half[i] !== '#') continue;
      g[r][2 + i] = '#';
      const m = COLS - 3 - i + shift;
      if (m >= 2 && m < COLS - 2) g[r][m] = '#';
    }
  }
  // 시작 자리 위는 비워 둔다
  for (const s of SPAWNS) for (let r = s.y - 1; r <= s.y + 1; r++) for (let c = s.x - 1; c <= s.x + 2; c++) g[r][c] = '.';
  return g.map((l) => l.join(''));
}

function specialOf(region: number, k: number, rng: R): SpecialKind {
  if (region === 1) return k === 3 || k === 6 ? 'letter' : 'none';
  const t: SpecialKind[] = ['none', 'water', 'letter', 'fire', 'thunder', 'none'];
  return k === 1 ? 'none' : t[(k + region + rng.int(2)) % t.length];
}

function makeRound(n: number): RoundDef {
  const region = Math.ceil(n / ROUNDS_PER_REGION);
  const k = n - (region - 1) * ROUNDS_PER_REGION;
  const boss = k === ROUNDS_PER_REGION;
  for (let attempt = 0; attempt < 500; attempt++) {
    const rng = new R(n * 7919 + attempt * 104729 + 17);
    const rows = layout(rng, region, boss);
    const flow = { x: rng.pick([6, 10, 15, 20, 24]), y: rng.pick([2, 3]) };
    const def: RoundDef = { n, region, boss, rows, enemies: [], flow, special: boss ? 'thunder' : specialOf(region, k, rng), speed: 14 + region };
    if (!boss) {
      const count = Math.min(8, 3 + Math.floor((region - 1) / 2) + Math.floor((k - 1) / 3));
      const pool = poolOf(region);
      const recent = pool.slice(-3);
      const reach = [...reachable(rows)].map((s) => s.split(',').map(Number) as [number, number])
        .filter(([c, r]) => r <= 19 && SPAWNS.every((s) => Math.abs(c - s.x) >= 5 || Math.abs(r - s.y) >= 4));
      const used: [number, number][] = [];
      const far = (c: number, r: number) => used.every(([uc, ur]) => Math.abs(uc - c) >= 3 || Math.abs(ur - r) >= 3);
      const enemies: EnemySpawn[] = [];
      // 그 지역에서 처음 나오는 요괴는 첫 라운드에 꼭
      const newest = pool[pool.length - 1];
      for (let i = 0; i < count; i++) {
        const type = i === 0 && FIRST.some(([r, t]) => r === region && t === newest) ? newest : rng.int(3) ? rng.pick(recent) : rng.pick(pool);
        let spot: [number, number] | null = null;
        for (let tries = 0; tries < 60 && !spot; tries++) {
          let c: number;
          let r: number;
          if (FLYERS.includes(type)) { c = 2 + rng.int(COLS - 5); r = 2 + rng.int(15); if (!bodyFree(rows, c, r)) continue; }
          else { if (!reach.length) break; [c, r] = rng.pick(reach); }
          if (!far(c, r) || SPAWNS.some((s) => Math.abs(c - s.x) < 5 && Math.abs(r - s.y) < 4)) continue;
          spot = [c, r];
        }
        if (!spot) break;
        used.push(spot);
        enemies.push({ type, x: spot[0], y: spot[1], dir: spot[0] < 15 ? 1 : -1 });
      }
      if (enemies.length < count) continue;
      def.enemies = enemies;
    }
    if (checkRound(def).length === 0) return def;
  }
  throw new Error(`라운드 ${n} 을 못 만듦`);
}

const rounds = Array.from({ length: REGIONS * ROUNDS_PER_REGION }, (_, i) => makeRound(i + 1));
const body = rounds.map((d) => [
  `  { n: ${d.n}, region: ${d.region}, boss: ${d.boss}, special: '${d.special}', speed: ${d.speed}, flow: { x: ${d.flow.x}, y: ${d.flow.y} },`,
  `    enemies: [${d.enemies.map((e) => `{ type: '${e.type}', x: ${e.x}, y: ${e.y}, dir: ${e.dir} }`).join(', ')}],`,
  `    rows: [`,
  ...d.rows.map((l) => `      '${l}',`),
  `    ] },`,
].join('\n')).join('\n');
const text = `/**
 * 시아보글 96라운드 (12지역 × 8, 지역마다 8번째 = 대장전). games/bubble/scripts/roundgen.ts 가 만든 파일 — 손으로 고치지 말 것.
 * rows: 26줄 × 32칸 ('#' 발판 · '.' 빈칸), enemies: 칸 좌표 (몸 왼쪽 위), flow: 거품이 모이는 곳.
 */
import type { RoundDef } from './types.ts';

export const ROUNDS: RoundDef[] = [
${body}
];
`;
if (process.argv.includes('--dry')) console.log(`검사 통과: ${rounds.length}라운드 (쓰지 않음)`);
else {
  writeFileSync(OUT, text);
  console.log(`${rounds.length}라운드 → ${OUT}`);
}
