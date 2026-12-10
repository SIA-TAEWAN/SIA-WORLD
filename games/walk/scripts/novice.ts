/**
 * 서툰 사람 봇 — 첫 판들이 처음 하는 친구에게 얼마나 깨지는지 잰다 (화면 · 서버에는 안 들어간다).
 *
 *   npm run novice                         1~3판, 사람 종류마다 60번
 *   npm run novice -- --stages 1,2,4 --n 100
 *
 * 사람 모델 (앞만 보고 걷는 사람): 계속 → 를 누르고 걷는다 (기다리지 않는다 — 시간이 맞아야 하는 장애물이 없는 1~2지역용).
 * 땅에 있을 때 그대로 걸으면 걸리거나 빠지는 곳이 1초 안에 있으면, '몇 틱 뒤에 h 틱 눌러 뛰면 넘는가'를 시뮬레이션으로
 * 찾아 되는 구간의 가운데를 노린다 (= 장애물을 보고 뛸 줄은 안다). 그런데 손이 ±err 틱 어긋나고, 누르는 길이도
 * [−holdLess, +holdMore] 틱 어긋난다. 빠지면 깃발에서, 울타리에 걸리면 밀려난 자리에서 다시 같은 식으로.
 *   decent = ±3 틱(50ms) · 누르기 −4…+3,  novice = ±6 틱(100ms) · −8…+3,  clumsy = ±8 틱(133ms) · −10…+2
 * 되는 구간 폭(틱)도 센다: 첫 판이 손에 얼마나 너그러운지 보는 숫자.
 */
import { RESULT, cloneState, createRun, step, STAGES, MODE, type Run, type WalkState } from '../src/rules.ts';

interface Kind { name: string; err: number; holdLess: number; holdMore: number }
const KINDS: Kind[] = [
  { name: 'decent', err: 3, holdLess: 4, holdMore: 3 },
  { name: 'novice', err: 6, holdLess: 8, holdMore: 3 },
  { name: 'clumsy', err: 8, holdLess: 10, holdMore: 2 },
];
const HOLDS = [20, 12, 8, 5];

// 결정적 난수
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const bad = (s: WalkState, m: number, k: number) => s.misses !== m || s.stumbles !== k;

/** 그대로 걸으면 몇 틱 뒤에 걸리나 (없으면 -1) · 그 자리 x */
function failAhead(test: Run, s0: WalkState, limit: number): { t: number; x: number } {
  test.s = cloneState(s0);
  for (let i = 0; i < limit; i++) {
    const x = test.s.x;
    step(test, 2, null);
    if (bad(test.s, s0.misses, s0.stumbles)) return { t: i, x };
    if (test.s.result) return { t: -1, x: 0 };
  }
  return { t: -1, x: 0 };
}

/** k 틱 걷고 h 틱 눌러 뛰면 실수 없이 failX 를 넘어 내려앉나 */
function jumpOk(test: Run, s0: WalkState, k: number, h: number, failX: number): boolean {
  test.s = cloneState(s0);
  for (let i = 0; i < k; i++) {
    step(test, 2, null);
    if (bad(test.s, s0.misses, s0.stumbles)) return false;
  }
  if (test.s.mode !== MODE.ground) return false;
  for (let i = 0; i < 240; i++) {
    step(test, i < h ? 6 : 2, null);
    if (bad(test.s, s0.misses, s0.stumbles)) return false;
    if (test.s.result) return true;
    if (i > 0 && test.s.mode === MODE.ground) return test.s.x > failX;
  }
  return false;
}

interface Choice { k: number; h: number; win: number }
/** 되는 (k, h) 중 구간이 가장 넓은 h 와 그 가운데 k */
function choose(test: Run, s0: WalkState, fail: { t: number; x: number }): Choice | null {
  let best: Choice | null = null;
  for (const h of HOLDS) {
    let lo = -1, hi = -1, bestLo = -1, bestHi = -1;
    for (let k = 0; k <= fail.t; k++) {
      if (jumpOk(test, s0, k, h, fail.x)) { if (lo < 0) lo = k; hi = k; }
      else if (lo >= 0) { if (hi - lo > bestHi - bestLo) { bestLo = lo; bestHi = hi; } lo = -1; }
    }
    if (lo >= 0 && hi - lo > bestHi - bestLo) { bestLo = lo; bestHi = hi; }
    if (bestLo < 0) continue;
    const win = bestHi - bestLo + 1;
    // 너무 이른(바로 뛰어야 하는) 구간이면 앞 장애물에서 이어 뛰기 — 그래도 가운데
    if (!best || win > best.win) best = { k: Math.round((bestLo + bestHi) / 2), h, win };
  }
  return best;
}

function playOnce(n: number, kind: Kind, r: () => number, wins: number[]) {
  const run = createRun(STAGES[n - 1]);
  const test: Run = { world: run.world, s: run.s };
  let waitK = -1;
  let hold = 0;
  let holdLeft = 0;
  let guard = 0;
  while (!run.s.result && guard++ < 60 * 400) {
    const s = run.s;
    if (s.mode === MODE.dead || s.mode === MODE.stumble) { waitK = -1; holdLeft = 0; }
    if (s.mode === MODE.ground && holdLeft === 0 && waitK < 0) {
      const fail = failAhead(test, s, 60);
      if (fail.t >= 0) {
        const c = choose(test, s, fail);
        if (c) {
          wins.push(c.win);
          waitK = Math.max(0, c.k + Math.round((r() * 2 - 1) * kind.err));
          hold = Math.max(1, c.h + Math.round(-kind.holdLess + r() * (kind.holdLess + kind.holdMore)));
        } else { waitK = 0; hold = 20; }
      }
    }
    let bits = 2;
    if (waitK === 0 && s.mode === MODE.ground) { holdLeft = hold; waitK = -1; }
    else if (waitK > 0) waitK--;
    if (holdLeft > 0) { bits |= 4; holdLeft--; }
    step(run, bits, null);
  }
  return { clear: run.s.result === RESULT.clear, misses: run.s.misses, stumbles: run.s.stumbles, sec: run.s.t / 60, left: run.s.timer / 60 };
}

const args = process.argv.slice(2);
const arg = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const stages = (arg('--stages') ?? '1,2,3').split(',').map(Number);
const N = Number(arg('--n') ?? 60);

for (const n of stages) {
  const line: string[] = [];
  const wins: number[] = [];
  for (const k of KINDS) {
    const r = rng(n * 7919 + k.err);
    let clear = 0, miss = 0, stum = 0, left = 0;
    for (let i = 0; i < N; i++) {
      const o = playOnce(n, k, r, wins);
      if (o.clear) { clear++; left += o.left; }
      miss += o.misses; stum += o.stumbles;
    }
    line.push(`${k.name} ${Math.round((clear / N) * 100)}% (빠짐 ${(miss / N).toFixed(1)} · 걸림 ${(stum / N).toFixed(1)}${clear ? ` · 남은 ${(left / clear).toFixed(0)}초` : ''})`);
  }
  wins.sort((a, b) => a - b);
  const st = STAGES[n - 1];
  console.log(`${st.region}-${st.stage} (${st.limit}초, 되는 틱 10% ${wins[Math.floor(wins.length * 0.1)]} · 중간 ${wins[wins.length >> 1]}): ${line.join(' | ')}`);
}
