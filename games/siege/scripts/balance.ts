/**
 * 시아공성전 밸런스 시뮬레이션 — `npm run balance` (부분만: `-- --pvp-only` · `--mono-only` · `--pairs-only` · `--solo-only`,
 * 판 수: `--pvp 600 --mono 2 --pairs 4 --solo-seeds 3`, `--threads N`).
 *
 * 1. 대전: AI(어려움) 둘이 무작위 덱으로 싸운다 → 영웅별 '덱에 넣었을 때 승률' (무승부 = 반 승, 목표 40–60 %)
 * 2. 단일 영웅 대결: 양쪽이 한 영웅만 계속 낸다 → 영웅 대 영웅 표 + PRD '강한 상대' 관계가 보이는지
 * 3. 상성: 'X 위주 덱'(AI 가 X 를 먼저 낸다) 대 'Y 위주 덱' → 같은 표 (덱 전체가 섞인 실전에 가까움)
 * 4. 혼자하기: 봇(어려움 AI, 강화 없음)이 영웅 레벨 L 로 판마다 → 지역을 깨는 가장 낮은 레벨 (목표 ≈ 지역 번호)
 *
 * 판마다 따로 계산하므로 worker_threads 로 나눠 돌린다 (기본 CPU 수 − 1).
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import {
  createSim, stepSim, summonBlock, SiegeAi, playAi, resultOf, HERO, HEROES, HERO_IDS, STAGES, mixSeed, Rng,
  type MatchConfig, type AiLevel, type Input,
} from '../../../supabase/functions/_shared/siege/index.ts';
import { soloDeckFor } from './solo-deck.ts';

interface Job {
  kind: 'pvp' | 'solo' | 'mono';
  cfg: MatchConfig;
  ai: [AiLevel, AiLevel];
  favor?: [string | null, string | null];
  tag: string;
}
interface Done {
  tag: string;
  winner: 0 | 1 | -1;
  stars: number;
  ticks: number;
}

function runJob(j: Job): Done {
  const sim = createSim(j.cfg);
  if (j.kind === 'mono') {
    // 단일 영웅 대결: 양쪽 다 0번 칸(그 영웅)만, 낼 수 있을 때마다 — 단지 · 북 없음
    while (!sim.over) {
      const ins: Input[] = [];
      for (const s of [0, 1] as const) if (!summonBlock(sim, s, 0)) ins.push([sim.tick, s, 'summon', 0]);
      stepSim(sim, ins);
    }
  } else {
    const ais =
      j.kind === 'pvp'
        ? [
            new SiegeAi(0, j.ai[0], j.cfg.seed, { favor: j.favor?.[0] ?? undefined }),
            new SiegeAi(1, j.ai[1], j.cfg.seed, { favor: j.favor?.[1] ?? undefined }),
          ]
        : [new SiegeAi(0, j.ai[0], j.cfg.seed)];
    playAi(sim, ais, (s, i) => {
      stepSim(s, i);
    });
  }
  const r = resultOf(sim);
  return { tag: j.tag, winner: r.winner, stars: r.stars, ticks: r.ticks };
}

function arg(name: string, def: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
}
const has = (name: string) => process.argv.includes(`--${name}`);

async function runAll(jobs: Job[]): Promise<Done[]> {
  const threads = Math.max(1, arg('threads', Math.max(1, availableParallelism() - 1)));
  const chunks: Job[][] = Array.from({ length: threads }, () => []);
  jobs.forEach((j, i) => chunks[i % threads].push(j));
  const parts = await Promise.all(
    chunks
      .filter((c) => c.length)
      .map(
        (c) =>
          new Promise<Done[]>((res, rej) => {
            const w = new Worker(new URL(import.meta.url), { workerData: c });
            w.once('message', res);
            w.once('error', rej);
          }),
      ),
  );
  return parts.flat();
}

const pct = (n: number, d: number) => (d ? `${Math.round((n * 100) / d)}`.padStart(3) : '  -');
const nm = (h: string) => HERO[h].name;

function randomDeck(rng: Rng, must?: string, not?: string): string[] {
  const pool = HERO_IDS.filter((h) => h !== must && h !== not);
  const out = must ? [must] : [];
  while (out.length < 6) out.push(pool.splice(rng.u32() % pool.length, 1)[0]);
  return out;
}

type Matrix = Record<string, Record<string, number>>;

function tally(res: Done[]): { m: Matrix; g: Matrix } {
  const m: Matrix = {};
  const g: Matrix = {};
  for (const a of HERO_IDS) {
    m[a] = {};
    g[a] = {};
  }
  for (const r of res) {
    const [a, b, sw] = r.tag.split('|');
    const aSide = sw === '1' ? 1 : 0;
    const v = r.winner === -1 ? 0.5 : r.winner === aSide ? 1 : 0;
    m[a][b] = (m[a][b] ?? 0) + v;
    m[b][a] = (m[b][a] ?? 0) + (1 - v);
    g[a][b] = (g[a][b] ?? 0) + 1;
    g[b][a] = (g[b][a] ?? 0) + 1;
  }
  return { m, g };
}

function printMatrix(title: string, m: Matrix, g: Matrix) {
  const ids = HERO_IDS;
  console.log(`\n== ${title} ==`);
  console.log('      ' + ids.map((h) => nm(h).slice(0, 2).padStart(3, '　')).join('') + '  평균');
  for (const a of ids) {
    let sum = 0;
    let n = 0;
    for (const b of ids) {
      if (a === b) continue;
      sum += m[a][b] / g[a][b];
      n++;
    }
    console.log(nm(a).slice(0, 2).padEnd(3, '　') + ids.map((b) => (a === b ? '  ·' : pct(m[a][b], g[a][b])).padStart(4)).join('') + `  ${Math.round((sum * 100) / n)}`.padStart(5));
  }
  let ok = 0;
  let all = 0;
  const miss: string[] = [];
  for (const h of HEROES) {
    for (const y of h.strong) {
      all++;
      const r = m[h.id][y] / g[h.id][y];
      if (r > 0.5) ok++;
      else miss.push(`${h.name}>${nm(y)} ${Math.round(r * 100)}%`);
    }
  }
  console.log(`PRD '강한 상대' 관계가 보임: ${ok}/${all}${miss.length ? `  (안 보임: ${miss.join(', ')})` : ''}`);
}

async function pvpRandom(n: number) {
  const rng = new Rng(12345);
  const jobs: Job[] = [];
  for (let i = 0; i < n; i++) {
    jobs.push({ kind: 'pvp', cfg: { mode: 'pvp', seed: mixSeed(777, i), decks: [randomDeck(rng), randomDeck(rng)] }, ai: ['hard', 'hard'], tag: `${i}` });
  }
  const res = await runAll(jobs);
  const score: Record<string, { g: number; w: number; d: number }> = {};
  for (const h of HERO_IDS) score[h] = { g: 0, w: 0, d: 0 };
  let draws = 0;
  let ticks = 0;
  for (const r of res) {
    const j = jobs[Number(r.tag)];
    if (r.winner === -1) draws++;
    ticks += r.ticks;
    for (const s of [0, 1] as const) {
      for (const h of j.cfg.decks[s]) {
        if (j.cfg.decks[1 - s].includes(h)) continue; // 양쪽 덱에 다 있으면 비교가 안 된다
        score[h].g++;
        if (r.winner === s) score[h].w++;
        else if (r.winner === -1) score[h].d++;
      }
    }
  }
  console.log(`\n== 대전: 무작위 덱 AI(어려움) ${n}판 — 무승부 ${pct(draws, n)}%, 평균 ${Math.round(ticks / n / 20)}초 ==`);
  console.log('영웅      판수  승률(무=반)   승   무');
  const rows = HERO_IDS.map((h) => {
    const s = score[h];
    return { h, s, rate: s.g ? (s.w + s.d / 2) / s.g : 0 };
  }).sort((a, b) => b.rate - a.rate);
  for (const { h, s, rate } of rows) {
    const flag = rate < 0.4 || rate > 0.6 ? '  ← 범위 밖' : '';
    console.log(`${nm(h).padEnd(5, '　')} ${String(s.g).padStart(5)}  ${(rate * 100).toFixed(1).padStart(6)}%    ${String(s.w).padStart(4)} ${String(s.d).padStart(4)}${flag}`);
  }
}

/** 단일 영웅 대결: 0번 칸 영웅만 계속 소환 (나머지 칸은 채우기용) */
async function monoDuels(seeds: number) {
  const ids = HERO_IDS;
  const jobs: Job[] = [];
  let k = 0;
  for (const a of ids) {
    for (const b of ids) {
      if (a >= b) continue;
      const fill = ids.filter((h) => h !== a && h !== b).slice(0, 5);
      for (let i = 0; i < seeds * 2; i++) {
        const swap = i % 2 === 1;
        const da = [a, ...fill];
        const db = [b, ...fill];
        jobs.push({ kind: 'mono', cfg: { mode: 'pvp', seed: mixSeed(55, k++), decks: swap ? [db, da] : [da, db] }, ai: ['hard', 'hard'], tag: `${a}|${b}|${swap ? 1 : 0}` });
      }
    }
  }
  const { m, g } = tally(await runAll(jobs));
  printMatrix(`단일 영웅 대결 (그 영웅만 계속 소환, 칸 = 가로줄 영웅 승률 %, 짝마다 ${seeds * 2}판)`, m, g);
}

async function pvpPairs(perPair: number) {
  const rng = new Rng(999);
  const jobs: Job[] = [];
  let k = 0;
  for (const a of HERO_IDS) {
    for (const b of HERO_IDS) {
      if (a >= b) continue;
      for (let i = 0; i < perPair; i++) {
        const da = randomDeck(rng, a, b);
        const db = randomDeck(rng, b, a);
        const swap = i % 2 === 1;
        jobs.push({
          kind: 'pvp',
          cfg: { mode: 'pvp', seed: mixSeed(4242, k++), decks: swap ? [db, da] : [da, db] },
          ai: ['hard', 'hard'],
          favor: swap ? [b, a] : [a, b],
          tag: `${a}|${b}|${swap ? 1 : 0}`,
        });
      }
    }
  }
  const { m, g } = tally(await runAll(jobs));
  printMatrix(`상성: 'X 위주 덱' 대 'Y 위주 덱' (AI 어려움, 짝마다 ${perPair}판, 칸 = 가로줄 영웅 승률 %)`, m, g);
}

async function soloSweep(seeds: number) {
  const jobs: Job[] = [];
  const levels = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  for (const st of STAGES) {
    for (const lv of levels) {
      if (lv > st.region + 3) continue;
      const deck = soloDeckFor(st.region);
      for (let s = 0; s < seeds; s++) {
        jobs.push({
          kind: 'solo',
          cfg: { mode: 'solo', seed: mixSeed(31337 + s, st.index), stage: st.id, decks: [deck, []], levels: Object.fromEntries(deck.map((h) => [h, lv])) },
          ai: ['hard', 'hard'],
          tag: `${st.id}|${lv}|${s}`,
        });
      }
    }
  }
  const res = await runAll(jobs);
  const win: Record<string, number> = {};
  const stars: Record<string, number> = {};
  for (const r of res) {
    const [id, lv] = r.tag.split('|');
    const k = `${id}|${lv}`;
    if (r.winner === 0) win[k] = (win[k] ?? 0) + 1;
    stars[k] = Math.max(stars[k] ?? 0, r.stars);
  }
  console.log(`\n== 혼자하기: 봇(어려움 AI, 강화 없음, 지역에서 쓸 수 있는 영웅) 판마다 씨앗 ${seeds}개 — 칸 = 이긴 수(최고 별) ==`);
  console.log('판    ' + levels.map((l) => `Lv${l}`.padStart(6)).join(''));
  const need: Record<number, number> = {};
  for (const st of STAGES) {
    let line = st.id.padEnd(6);
    let first = 0;
    for (const lv of levels) {
      if (lv > st.region + 3) {
        line += '     ·';
        continue;
      }
      const k = `${st.id}|${lv}`;
      const w = win[k] ?? 0;
      if (!first && w * 2 > seeds) first = lv;
      line += `${w}(${stars[k] ?? 0})`.padStart(6);
    }
    need[st.region] = Math.max(need[st.region] ?? 0, first || 99);
    console.log(line);
  }
  console.log('\n지역의 세 판을 모두(씨앗 과반) 깨는 가장 낮은 레벨 (목표 ≈ 지역 번호):');
  console.log(Object.entries(need).map(([r, l]) => `  ${r}지역: ${l === 99 ? `Lv${Number(r) + 3}까지 못 깸` : `Lv${l}`}`).join('\n'));
}

async function main() {
  const t0 = Date.now();
  const any = ['pvp', 'mono', 'pairs', 'solo'].some((x) => has(`${x}-only`));
  const on = (k: string) => !any || has(`${k}-only`);
  if (on('pvp')) await pvpRandom(arg('pvp', 600));
  if (on('mono')) await monoDuels(arg('mono', 2));
  if (on('pairs')) await pvpPairs(arg('pairs', 4));
  if (on('solo')) await soloSweep(arg('solo-seeds', 3));
  console.log(`\n(${((Date.now() - t0) / 1000).toFixed(1)}초)`);
}

if (!isMainThread) {
  parentPort!.postMessage((workerData as Job[]).map(runJob));
} else {
  await main();
}
