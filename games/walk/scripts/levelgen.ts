/**
 * 시아산책 36판 만들기: supabase/functions/_shared/walk/levels/stages.ts 와 tests/fixtures/bot.json (봇 기록) 을 다시 쓴다.
 *
 *   npm run levels                 36판 모두 (판마다 따로 프로세스, 8개씩)
 *   npm run levels -- --one <n>    한 판만 만들어 JSON 으로 찍는다 (안에서 쓴다)
 *   npm run levels -- --only 3,13  그 판들만 다시 만들고 나머지는 지금 것 그대로 쓴다
 *   npm run levels -- --check      지금 판으로 봇만 다시 돌려 시간 여유를 찍는다
 *   npm run levels -- --stats      판 길이 · 봇 시간 · 가장 긴 빈 땅 · 빈 땅 비율 (장애물 앞 최소 평지도 빈 땅에 넣어 잰다)
 *
 * 판 하나: 지역 표(INTRO)의 새 장애물 + 앞 지역 장애물로 조각 목록을 고르고 → 봇(src/bot.ts)이 노미스로 가장 빨리 깬 시간이
 * '제한시간 − 여유(PRD 25/18/12초)' 에 맞을 때까지 조각을 더하거나 빼고 평지를 끼워 넣는다 →
 * 봇이 지나간 길 위에 아이템을 놓는다 (금 복주머니 = 가장 길게 · 높이 나는 점프의 꼭대기, 복주머니 = 점프 꼭대기 몇 곳,
 * 방울 · 모래시계 = 난이도 표대로). 그래서 모든 판은 노미스 + 금 복주머니(★★★)로 깰 수 있다.
 * 이미 내보낸 판을 바꾸면 tests/levels.test.ts 지문이 깨진다 — 판을 고치려면 WALK_RULES 를 올리고 지문도 새로 적는다.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BODY_H, GROUND_Y, MODE, REGION_LIMIT, Rng, STAGES, TIER, buildStage, makeChunk, minLead, tierOf, verifyRun, WALK_RULES,
  type ChunkKind, type ChunkSpec, type ItemSpec, type StageDef,
} from '../src/rules.ts';
import { solveHard, trace } from '../src/bot.ts';
import { RUN_PX, needFlat, stoneNeed } from './gaps.ts';

/** 지역마다 새로 나오는 것 (PRD 지역 표) */
export const INTRO: Record<number, ChunkKind[]> = {
  1: ['pond', 'fence', 'stones'],
  2: ['wall', 'wallpond'],
  3: ['yokai', 'yokaipond', 'stairs'],
  4: ['drum', 'drumwall'],
  5: ['vine'],
  6: ['logs', 'vine2'],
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

/** 시간 맞추기로 조각 앞에 더하는 평지 한 곳 상한 (px, 규칙 3: 걷는 속도라 64 → 32) */
const PAD_MAX = 32;

interface Made { def: StageDef; log: string; ticks: number; margin: number; score: number }

/** 판 하나 만들기 */
export function makeStage(n: number): Made {
  const region = Math.ceil(n / 3);
  const stage = n - (region - 1) * 3;
  const tier = tierOf(region);
  const limit = REGION_LIMIT[region - 1];
  const margin = TIER[tier].marginSec;
  const target = (limit - margin) * 60;
  // 앞평지는 아래 assemble 에서 다시 정한다 (gaps.ts: 앞 장애물 착지 → 다음 점프까지 PRD 최소 간격) + 0~8px (규칙 3: 덤을 줄여 촘촘하게)
  const L = { ratio: ratioMax(region, stage), lead: minLead(tier), heat: Math.floor(((n - 1) * 100) / 35), spread: region >= 11 ? 1 : 3 };
  const spread = 1;
  /** 조각 하나 + 앞평지에 더할 몫 (돌다리는 돌 폭도 최소 간격대로) */
  const mk = (k: ChunkKind, rng: Rng): { spec: ChunkSpec; extra: number } => {
    let spec = makeChunk(k, L, rng);
    if (spec[0] === 'stones') spec = ['stones', spec[1], spec[2], stoneNeed(spec[4], tier) + rng.int(0, 3) * 8, spec[4]];
    return { spec, extra: rng.int(0, spread) * 8 };
  };
  const withFlag = !(tier === 3 && stage === 3);

  for (let attempt = 0; attempt < 40; attempt++) {
    const rng = new Rng(n * 7919 + attempt * 104729);
    let count = 24;
    let pads: number[] = [];
    let kinds = pickKinds(region, stage, 40, rng);
    const specs = kinds.map(k => mk(k, rng));
    const assemble = (): ChunkSpec[] => {
      const list: ChunkSpec[] = [];
      for (let i = 0; i < count; i++) {
        if (withFlag && i === Math.floor(count / 2)) list.push(['flag']);
        if (pads[i]) list.push(['run', pads[i]]);
        // 첫 조각은 출발 땅 (바닥값), 그다음은 앞 조각 착지 → 이 조각 점프까지 최소 간격
        const { spec, extra } = specs[i];
        const lead = i === 0 ? minLead(tier) : needFlat(specs[i - 1].spec, spec, tier);
        list.push([spec[0], lead + extra, ...spec.slice(2)] as ChunkSpec);
      }
      return list;
    };
    let best: { chunks: ChunkSpec[]; log: string; bits: number[]; ticks: number } | null = null;
    for (let it = 0; it < 16; it++) {
      if (count > specs.length) { kinds = [...kinds, ...pickKinds(region, stage, 20, rng)]; specs.push(...kinds.slice(specs.length).map(k => mk(k, rng))); }
      const chunks = assemble();
      const w = buildStage({ n, region, stage, limit, chunks, items: [] });
      const r = solveHard(w, { maxTicks: limit * 60 });
      // 제한시간 안에 못 깨면 조각을 줄여 다시 (규칙 4: 덩굴 두 번은 조각 하나가 4~5초라 처음 24조각이 제한시간을 넘기도 한다)
      if (!r) { if (count > 12) { count -= 4; pads = []; continue; } break; }
      const d = target - r.ticks;
      if (Math.abs(d) <= 60) { best = { chunks, log: r.log, bits: r.bits, ticks: r.ticks }; break; }
      const per = r.ticks / count;
      if (d > per) { count += Math.max(1, Math.floor(d / per)); pads = []; }
      else if (d < -60) { count--; pads = []; }
      else {
        // 한 조각보다 적게 모자라면: 평지를 조각마다 조금씩 (한 곳 PAD_MAX 까지) 나눠 끼운다 — 긴 빈 땅을 만들지 않게
        let px = Math.ceil((d * RUN_PX) / 16) * 16;
        // 건너뛰는 칸 수는 count 와 서로소여야 모든 조각에 고루 돈다 (count 가 7의 배수면 7 대신 다음 소수)
        const stride = [7, 5, 11, 13].find(s => count % s !== 0) ?? 1;
        for (let j = 0; px > 0 && j < count * 4; j++) {
          const at = Math.floor(((j % count) * stride + Math.floor(j / count)) % count);
          if ((pads[at] ?? 0) >= PAD_MAX) continue;
          pads[at] = (pads[at] ?? 0) + 16;
          px -= 16;
        }
        if (px > 0) { count++; pads = []; }
      }
    }
    // 모든 판에 돌다리 (조각 수가 줄어 pickKinds 가 넣은 돌다리가 잘려 나가면 다시)
    if (!best || !best.chunks.some(c => c[0] === 'stones')) continue;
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

/**
 * 빈 땅 재기: 장애물 구간 · 아이템 · 깃발 · 결승이 하나도 없는 평지 구간 (px). 가장 긴 것과, 판 전체(출발 ~ 결승)에서 빈 땅이 차지하는 비율.
 * minLead (PRD 최소 간격) 는 바닥값일 뿐이라 빈 땅에 그대로 넣어 잰다.
 */
export function emptyStats(d: StageDef): { longest: number; share: number } {
  const w = buildStage(d);
  const marks: [number, number][] = w.obstacles.map(o => [o.x0, o.x1]);
  for (const it of w.items) marks.push([it.x - 24, it.x + 24]);
  for (const f of w.flags) marks.push([f, f]);
  marks.push([w.goal, w.goal]);
  marks.sort((a, b) => a[0] - b[0]);
  let at = w.startX;
  let longest = 0;
  let empty = 0;
  for (const [a, b] of marks) {
    const gap = Math.max(0, a - at);
    longest = Math.max(longest, gap);
    empty += gap;
    at = Math.max(at, b);
  }
  return { longest, share: empty / (w.goal - w.startX) };
}

/** 장애물 조각 사이 평지 − 필요한 평지 (gaps.ts) 의 가장 작은 값 (px, 0 이상이어야 한다) */
export function minSpare(d: StageDef): number {
  const tier = tierOf(d.region);
  let prev: ChunkSpec | null = null;
  let flat = 0;
  let min = Infinity;
  for (const c of d.chunks) {
    if (c[0] === 'run') { flat += c[1] as number; continue; }
    if (c[0] === 'flag') { flat += 224; continue; }
    flat += c[1] as number;
    if (prev) min = Math.min(min, flat - needFlat(prev, c, tier));
    prev = c;
    flat = 0;
  }
  return min;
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

async function runAll(only: number[] | null = null): Promise<void> {
  const ns = only ?? Array.from({ length: 36 }, (_, i) => i + 1);
  const made: Made[] = [];
  if (only) {
    if (!only.length || only.some(n => !Number.isInteger(n) || n < 1 || n > 36)) throw new Error(`--only 판 번호가 잘못됨: ${only.join(',')}`);
    // 나머지 판은 지금 것 그대로
    const bot = JSON.parse(readFileSync(outBot, 'utf8')) as { n: number; ticks: number; score: number; log: string }[];
    for (const b of bot) if (!only.includes(b.n)) {
      const def = STAGES[b.n - 1];
      made[b.n - 1] = { def, log: b.log, ticks: b.ticks, margin: def.limit - b.ticks / 60, score: b.score };
    }
    // 봇 기록이 빠진 판이 있으면 stages.ts 가 구멍 난 채 써진다
    const missing = Array.from({ length: 36 }, (_, i) => i + 1).filter(n => !only.includes(n) && !made[n - 1]);
    if (missing.length) throw new Error(`봇 기록에 없는 판: ${missing.join(',')} — 그 판도 --only 에 넣거나 전부 다시 만드세요`);
  }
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
} else if (argv[0] === '--stats') {
  const bot = JSON.parse(readFileSync(outBot, 'utf8')) as { n: number; ticks: number }[];
  const sum: Record<number, { share: number; longest: number; k: number }> = {};
  for (const d of STAGES) {
    const e = emptyStats(d);
    const b = bot.find(x => x.n === d.n)!;
    const w = buildStage(d);
    const t = tierOf(d.region);
    const g = (sum[t] ??= { share: 0, longest: 0, k: 0 });
    g.share += e.share; g.longest = Math.max(g.longest, e.longest); g.k++;
    console.log(`${d.n}판 (${d.region}-${d.stage}) 길이 ${((w.goal - w.startX) / 960).toFixed(1)}화면 · 봇 ${(b.ticks / 60).toFixed(1)}초 / ${d.limit}초 · 가장 긴 빈 땅 ${e.longest}px (${(e.longest / (RUN_PX * 60)).toFixed(2)}초) · 빈 땅 ${(e.share * 100).toFixed(0)}% · 간격 남는 땅 최소 ${minSpare(d)}px`);
  }
  for (const [t, g] of Object.entries(sum)) console.log(`묶음 ${t}: 빈 땅 평균 ${((g.share / g.k) * 100).toFixed(0)}% · 가장 긴 빈 땅 ${g.longest}px (${(g.longest / (RUN_PX * 60)).toFixed(2)}초)`);
} else if (argv[0] === '--check') {
  for (const d of STAGES) {
    const r = solveHard(buildStage(d), { maxTicks: d.limit * 60 });
    console.log(`${d.n}판 봇 ${r ? (r.ticks / 60).toFixed(1) : '실패'}초 / ${d.limit}초`);
  }
} else if (argv[0] === '--only') {
  await runAll((argv[1] ?? '').split(',').filter(Boolean).map(Number));
} else {
  await runAll();
}
