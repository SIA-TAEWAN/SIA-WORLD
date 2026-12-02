/**
 * 시아산책 36판 만들기: supabase/functions/_shared/walk/levels/stages.ts 와 tests/fixtures/bot.json (봇 기록) 을 다시 쓴다.
 *
 *   npm run levels                 36판 모두 (판마다 따로 프로세스, 8개씩)
 *   npm run levels -- --one <n>    한 판만 만들어 JSON 으로 찍는다 (안에서 쓴다)
 *   npm run levels -- --check      지금 판으로 봇만 다시 돌려 시간 여유를 찍는다
 *
 * 판 하나: 지역 표(INTRO)의 새 장애물 + 앞 지역 장애물로 조각 목록을 고르고 → 봇(src/bot.ts)이 노미스로 가장 빨리 깬 시간이
 * '제한시간 − 여유(PRD 25/18/12초)' 에 맞을 때까지 조각을 더하거나 빼고 평지를 끼워 넣는다 →
 * 봇이 지나간 길 위에 아이템을 놓는다 (금 복주머니 = 가장 길게 · 높이 나는 점프의 꼭대기, 복주머니 = 점프 꼭대기 몇 곳,
 * 방울 · 모래시계 = 난이도 표대로). 그래서 모든 판은 노미스 + 금 복주머니(★★★)로 깰 수 있다.
 * 이미 내보낸 판을 바꾸면 tests/levels.test.ts 지문이 깨진다 — 판을 고치려면 WALK_RULES 를 올리고 지문도 새로 적는다.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BODY_H, GROUND_Y, MODE, REGION_LIMIT, Rng, STAGES, TIER, buildStage, makeChunk, minLead, tierOf, verifyRun, WALK_RULES,
  type ChunkKind, type ChunkSpec, type ItemSpec, type StageDef,
} from '../src/rules.ts';
import { solveHard, trace } from '../src/bot.ts';

/** 지역마다 새로 나오는 것 (PRD 지역 표) */
export const INTRO: Record<number, ChunkKind[]> = {
  1: ['pond', 'fence', 'stones'],
  2: ['wall', 'wallpond'],
  3: ['yokai', 'yokaipond'],
  4: ['drum', 'drumwall'],
  5: ['vine'],
  6: ['logs'],
  7: ['longpond'],
  8: ['movers', 'lift'],
  9: ['balls'],
  10: ['moveryokai'],
  11: [],
  12: [],
};

/** 판 n 의 연못 최대 비율 (%): 묶음 상한 (80 / 88 / 92) 안에서 지역 · 스테이지마다 오른다 */
export function ratioMax(region: number, stage: number): number {
  const tier = tierOf(region);
  const cap = TIER[tier].pondRatio * 100;
  const v = tier === 1 ? 55 + Math.floor((region - 1) * 6.5) + (stage - 1) * 4
    : tier === 2 ? 72 + (region - 5) * 4 + (stage - 1) * 3
    : 80 + (region - 9) * 3 + (stage - 1) * 2;
  return Math.min(cap, v);
}

const known = (region: number): ChunkKind[] => [...new Set(Object.entries(INTRO).filter(([r]) => Number(r) <= region).flatMap(([, k]) => k))];

function pickKinds(region: number, stage: number, count: number, rng: Rng): ChunkKind[] {
  const fresh = INTRO[region];
  const all = known(region);
  const weights: [ChunkKind, number][] = all.map(k => {
    const isNew = fresh.includes(k);
    if (region >= 11) return [k, 2];
    if (stage === 1) return [k, isNew ? 8 : k === 'stones' ? 1 : 2];
    if (stage === 2) return [k, isNew ? 6 : 2];
    return [k, isNew ? 3 : 2];
  });
  const total = weights.reduce((a, [, w]) => a + w, 0);
  const out: ChunkKind[] = [];
  while (out.length < count) {
    let r = rng.int(0, total - 1);
    let k = weights[0][0];
    for (const [kk, w] of weights) { if (r < w) { k = kk; break; } r -= w; }
    if (out.length >= 2 && out[out.length - 1] === k && out[out.length - 2] === k) continue;
    out.push(k);
  }
  if (!out.includes('stones')) out[Math.floor(count / 3)] = 'stones';
  for (const f of fresh) if (!out.includes(f)) out[Math.min(count - 1, 1 + fresh.indexOf(f))] = f;
  return out;
}

interface Made { def: StageDef; log: string; ticks: number; margin: number; score: number }

/** 판 하나 만들기 */
export function makeStage(n: number): Made {
  const region = Math.ceil(n / 3);
  const stage = n - (region - 1) * 3;
  const tier = tierOf(region);
  const limit = REGION_LIMIT[region - 1];
  const margin = TIER[tier].marginSec;
  const target = (limit - margin) * 60;
  const L = { ratio: ratioMax(region, stage), lead: minLead(tier), heat: Math.floor(((n - 1) * 100) / 35), spread: region >= 11 ? 2 : 6 };
  const withFlag = !(tier === 3 && stage === 3);

  for (let attempt = 0; attempt < 40; attempt++) {
    const rng = new Rng(n * 7919 + attempt * 104729);
    let count = 14;
    let pads: number[] = [];
    let kinds = pickKinds(region, stage, 40, rng);
    const specs = kinds.map(k => makeChunk(k, L, rng));
    const assemble = (): ChunkSpec[] => {
      const list: ChunkSpec[] = [];
      for (let i = 0; i < count; i++) {
        if (withFlag && i === Math.floor(count / 2)) list.push(['flag']);
        if (pads[i]) list.push(['run', pads[i]]);
        list.push(specs[i]);
      }
      return list;
    };
    let best: { chunks: ChunkSpec[]; log: string; bits: number[]; ticks: number } | null = null;
    for (let it = 0; it < 14; it++) {
      if (count > specs.length) { kinds = [...kinds, ...pickKinds(region, stage, 20, rng)]; specs.push(...kinds.slice(specs.length).map(k => makeChunk(k, L, rng))); }
      const chunks = assemble();
      const w = buildStage({ n, region, stage, limit, chunks, items: [] });
      const r = solveHard(w, { maxTicks: limit * 60 });
      if (!r) break;
      const d = target - r.ticks;
      if (Math.abs(d) <= 60) { best = { chunks, log: r.log, bits: r.bits, ticks: r.ticks }; break; }
      if (d > 600) count += Math.max(1, Math.floor(d / Math.max(60, r.ticks / count)));
      else if (d < -60) { count--; pads = []; }
      else {
        // 남은 시간만큼 평지를 조각 사이에 나눠 끼운다 (한 곳 240px 까지)
        const px = d * 6;
        const k = Math.min(count, Math.ceil(px / 240));
        pads = pads.length ? pads : [];
        for (let j = 0; j < k; j++) {
          const at = Math.floor(((j + 1) * count) / (k + 1));
          pads[at] = (pads[at] ?? 0) + Math.floor(px / k / 16) * 16;
        }
      }
    }
    if (!best) continue;
    const items = placeItems(n, region, stage, best.chunks, best.bits);
    const def: StageDef = { n, region, stage, limit, chunks: best.chunks, items };
    const v = verifyRun({ stage: n, seed: 0 }, { log: best.log, rules: WALK_RULES }, [...Array(n - 1).fill(def), def]);
    if (v.result !== 'clear' || v.misses || v.stars !== 3) continue;
    return { def, log: best.log, ticks: best.ticks, margin: limit - best.ticks / 60, score: v.score };
  }
  throw new Error(`stage ${n}: 못 만듦`);
}

/** 봇이 지나간 길 위에 아이템 */
function placeItems(n: number, region: number, stage: number, chunks: ChunkSpec[], bits: number[]): ItemSpec[] {
  const w = buildStage({ n, region, stage, limit: 999, chunks, items: [] });
  const tr = trace(w, bits);
  // 비행 (점프 · 북 · 덩굴 놓기 ~ 착지): 꼭대기와 가로 거리
  const flights: { apexX: number; apexY: number; dist: number; i0: number }[] = [];
  let start = -1;
  for (let i = 0; i < tr.length; i++) {
    const air = tr[i].mode === MODE.air;
    if (air && start < 0) start = i;
    if (!air && start >= 0) {
      let a = start;
      for (let j = start; j < i; j++) if (tr[j].y < tr[a].y) a = j;
      if (tr[i].mode === MODE.ground && GROUND_Y - tr[a].y > 30) flights.push({ apexX: tr[a].x, apexY: tr[a].y, dist: tr[i].x - tr[start].x, i0: start });
      start = -1;
    }
  }
  const center = (f: { apexX: number; apexY: number }): [number, number] => [f.apexX, f.apexY - Math.floor(BODY_H / 2)];
  const items: ItemSpec[] = [];
  const used = new Set<number>();
  const half = flights.filter(f => f.i0 > tr.length / 3);
  const goldF = [...(half.length ? half : flights)].sort((a, b) => b.dist + (GROUND_Y - b.apexY) - (a.dist + (GROUND_Y - a.apexY)))[0];
  used.add(flights.indexOf(goldF));
  items.push(['gold', ...center(goldF)]);
  const tier = tierOf(region);
  const want: ('bell' | 'hourglass')[] = tier === 1 ? ['hourglass', 'bell'] : tier === 2 ? [stage % 2 ? 'bell' : 'hourglass'] : ['bell'];
  for (const kind of want) {
    if (kind === 'hourglass') {
      // 땅 위, 판 30% 쯤
      let i = Math.floor(tr.length * 0.3);
      while (i < tr.length - 1 && tr[i].mode !== MODE.ground) i++;
      items.push(['hourglass', tr[i].x, tr[i].y - Math.floor(BODY_H / 2)]);
    } else {
      // 위험한 길: 판 55% 뒤에서 가장 높이 나는 점프의 꼭대기
      const cand = flights.map((f, i) => ({ f, i })).filter(({ f, i }) => !used.has(i) && f.i0 > tr.length * 0.55);
      const pick = cand.sort((a, b) => a.f.apexY - b.f.apexY)[0] ?? { f: flights[flights.length - 1], i: flights.length - 1 };
      used.add(pick.i);
      items.push(['bell', ...center(pick.f)]);
    }
  }
  // 복주머니: 점프 꼭대기 몇 곳 (고르게)
  const free = flights.map((f, i) => ({ f, i })).filter(({ i }) => !used.has(i));
  const pouches = Math.min(12, free.length);
  for (let j = 0; j < pouches; j++) {
    const { f } = free[Math.floor((j * free.length) / pouches)];
    items.push(['pouch', ...center(f)]);
  }
  return items.sort((a, b) => a[1] - b[1]);
}

// ---------- 실행 ----------

const here = fileURLToPath(new URL('.', import.meta.url));
const outLevels = fileURLToPath(new URL('../../../supabase/functions/_shared/walk/levels/stages.ts', import.meta.url));
const outBot = fileURLToPath(new URL('../tests/fixtures/bot.json', import.meta.url));
const argv = process.argv.slice(2).filter(a => a !== '--');

function fmtStage(d: StageDef): string {
  const c = d.chunks.map(s => `[${s.map(v => (typeof v === 'string' ? `'${v}'` : v)).join(', ')}]`).join(', ');
  const it = d.items.map(([k, x, y]) => `['${k}', ${x}, ${y}]`).join(', ');
  return `  {\n    n: ${d.n}, region: ${d.region}, stage: ${d.stage}, limit: ${d.limit},\n    chunks: [${c}],\n    items: [${it}],\n  },`;
}

async function runAll(): Promise<void> {
  const ns = Array.from({ length: 36 }, (_, i) => i + 1);
  const made: Made[] = [];
  let next = 0;
  const worker = async () => {
    while (next < ns.length) {
      const n = ns[next++];
      const t0 = Date.now();
      const out = await new Promise<string>((res, rej) => {
        const p = spawn(process.execPath, ['--experimental-strip-types', `${here}levelgen.ts`, '--one', String(n)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = '';
        p.stdout.on('data', d => (buf += d));
        p.on('exit', code => (code === 0 ? res(buf) : rej(new Error(`stage ${n} exit ${code}`))));
      });
      const m = JSON.parse(out.trim().split('\n').pop()!) as Made;
      made[n - 1] = m;
      console.log(`${n}판 (${m.def.region}-${m.def.stage}) 조각 ${m.def.chunks.length} · 봇 ${(m.ticks / 60).toFixed(1)}초 / ${m.def.limit}초 → 여유 ${m.margin.toFixed(1)}초 · 점수 ${m.score} · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  const src = `/**
 * 시아산책 36판 (12지역 × 3). games/walk 의 npm run levels (scripts/levelgen.ts) 가 만든다 — 손으로 고치지 않는다.
 * 이미 내보낸 판은 바꾸지 않는다 (games/walk/tests/levels.test.ts 지문). 형식은 ../config.ts 맨 위 설명.
 */
import type { StageDef } from '../world.ts';

export const STAGES: readonly StageDef[] = [
${made.map(m => fmtStage(m.def)).join('\n')}
];
`;
  writeFileSync(outLevels, src);
  writeFileSync(outBot, JSON.stringify(made.map(m => ({ n: m.def.n, ticks: m.ticks, score: m.score, log: m.log })), null, 0).replace(/\},\{/g, '},\n{') + '\n');
  console.log('다 씀:', outLevels);
}

const isMain = !!process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase();
if (!isMain) {
  // 시험이 INTRO · ratioMax 만 가져다 쓴다
} else if (argv[0] === '--one') {
  const m = makeStage(Number(argv[1]));
  process.stdout.write(JSON.stringify(m) + '\n');
} else if (argv[0] === '--check') {
  for (const d of STAGES) {
    const r = solveHard(buildStage(d), { maxTicks: d.limit * 60 });
    console.log(`${d.n}판 봇 ${r ? (r.ticks / 60).toFixed(1) : '실패'}초 / ${d.limit}초`);
  }
} else {
  await runAll();
}
