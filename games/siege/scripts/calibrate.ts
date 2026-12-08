/**
 * 혼자하기 판 세기 맞추기 — `node --experimental-strip-types scripts/calibrate.ts [--seeds 6] [--target 4] [--lv-offset 0]`
 * 판마다 '봇(어려움 AI, 강화 없음)이 영웅 레벨 = 지역 번호일 때 씨앗 target/seeds 이상 이기는 가장 센 pow' 를 이분 탐색으로 찾아
 * data.ts 의 STAGE_POW 에 붙여 넣을 배열을 찍는다. (pow = 요괴 · 보스 체력 · 공격 배율 %)
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { createSim, stepSim, SiegeAi, playAi, STAGES, STAGE, mixSeed } from '../../../supabase/functions/_shared/siege/index.ts';
import { soloDeckFor } from './solo-deck.ts';

interface Job {
  stage: string;
  pow: number;
  lv: number;
  seed: number;
}

function run(j: Job): boolean {
  (STAGE[j.stage] as { pow: number }).pow = j.pow;
  const deck = soloDeckFor(STAGE[j.stage].region);
  const sim = createSim({ mode: 'solo', seed: j.seed, stage: j.stage, decks: [deck, []], levels: Object.fromEntries(deck.map((h) => [h, j.lv])) });
  playAi(sim, [new SiegeAi(0, 'hard', j.seed)], (s, i) => {
    stepSim(s, i);
  });
  return sim.winner === 0;
}

function arg(name: string, def: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
}

async function runAll(jobs: Job[]): Promise<boolean[]> {
  const threads = Math.max(1, arg('threads', availableParallelism() - 1));
  const chunks: { i: number; j: Job }[][] = Array.from({ length: threads }, () => []);
  jobs.forEach((j, i) => chunks[i % threads].push({ i, j }));
  const out: boolean[] = new Array(jobs.length);
  await Promise.all(
    chunks
      .filter((c) => c.length)
      .map(
        (c) =>
          new Promise<void>((res, rej) => {
            const w = new Worker(new URL(import.meta.url), { workerData: c.map((x) => x.j) });
            w.once('message', (r: boolean[]) => {
              r.forEach((v, k) => (out[c[k].i] = v));
              res();
            });
            w.once('error', rej);
          }),
      ),
  );
  return out;
}

async function main() {
  const seeds = arg('seeds', 6);
  const target = arg('target', 4);
  const off = arg('lv-offset', 0);
  const lo: Record<string, number> = {};
  const hi: Record<string, number> = {};
  for (const s of STAGES) {
    lo[s.id] = 40;
    hi[s.id] = 400;
  }
  // 이분 탐색: lo 는 '이긴다', hi 는 '못 이긴다'
  for (let step = 0; step < 8; step++) {
    const jobs: Job[] = [];
    const mid: Record<string, number> = {};
    for (const s of STAGES) {
      mid[s.id] = Math.floor((lo[s.id] + hi[s.id]) / 2);
      const lv = Math.max(1, Math.min(12, s.region + off));
      for (let k = 0; k < seeds; k++) jobs.push({ stage: s.id, pow: mid[s.id], lv, seed: mixSeed(9000 + k, s.index) });
    }
    const res = await runAll(jobs);
    for (const s of STAGES) {
      let w = 0;
      res.forEach((v, i) => {
        if (v && jobs[i].stage === s.id) w++;
      });
      if (w >= target) lo[s.id] = mid[s.id];
      else hi[s.id] = mid[s.id];
    }
    console.error(`step ${step}`);
  }
  console.log(JSON.stringify(STAGES.map((s) => lo[s.id])));
}

if (!isMainThread) {
  parentPort!.postMessage((workerData as Job[]).map(run));
} else {
  await main();
}
