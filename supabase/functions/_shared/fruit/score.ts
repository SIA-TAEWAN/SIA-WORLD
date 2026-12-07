// 시아과일 점수 · 과일 순서 (순수 함수). 물리는 기기에서만 돌고, 여기 있는 것은 서버 검사에도 쓴다.
import { CHAIN_MULT, DROP_TOP, FRUITS, MELON_BONUS, TOP } from './config.ts';
import { nextRandom, seedState } from './rng.ts';

/** 다음에 떨어뜨릴 과일 단계 (1~DROP_TOP) → [단계, 다음 Rng 상태] */
export function nextFruit(rng: number): [number, number] {
  const [v, s] = nextRandom(rng);
  return [1 + Math.floor(v * DROP_TOP), s];
}

/** 시드로 정해지는 과일 순서의 앞 n 개 */
export function fruitSequence(seed: number, n: number): number[] {
  const out: number[] = [];
  let s = seedState(seed);
  for (let i = 0; i < n; i++) { const [lv, ns] = nextFruit(s); out.push(lv); s = ns; }
  return out;
}

/**
 * level 단계 과일 2개가 합쳐질 때 점수. chain = 이번에 떨어뜨린 뒤 몇 번째 합치기인가 (1부터).
 * 수박끼리는 MELON_BONUS. 2번째부터 ×CHAIN_MULT (올림).
 */
export function mergeScore(level: number, chain: number): number {
  const base = level >= TOP ? MELON_BONUS : FRUITS[level].score;
  return chain >= 2 ? Math.ceil(base * CHAIN_MULT) : base;
}

/** 떨어뜨린 과일들로 낼 수 있는 가장 큰 점수 (모두 끝까지 합치고 전부 연쇄 배수를 받았다고 쳤을 때) · 만들 수 있는 가장 높은 단계 */
export function maxOutcome(levels: readonly number[]): { score: number; top: number; merges: number; pops: number } {
  const cnt = new Array<number>(TOP + 2).fill(0);
  for (const lv of levels) cnt[lv]++;
  let score = 0, top = 0, merges = 0;
  for (let lv = 1; lv <= TOP; lv++) {
    if (cnt[lv] > 0) top = lv;
    const pairs = Math.floor(cnt[lv] / 2);
    merges += pairs;
    score += pairs * mergeScore(lv, 2);
    if (lv < TOP) cnt[lv + 1] += pairs;
  }
  // 수박 팡 (수박 + 수박) 이 될 수 있는 가장 많은 수
  return { score, top, merges, pops: Math.floor(cnt[TOP] / 2) };
}

/**
 * 수박 팡 한 번에 적어도 드는 점수 · 합치기 수: 떨어뜨리는 가장 큰 과일(DROP_TOP)부터 수박 둘을 만들고 + 팡.
 * 연쇄 배수는 점수를 늘리기만 하니 배수 없이 센다 (서버 상식 검사의 아래 한계).
 */
export function melonFloor(): { score: number; merges: number } {
  let score = 0, merges = 0;
  for (let lv = DROP_TOP; lv < TOP; lv++) {
    const n = 2 ** (TOP - 1 - lv);
    score += n * mergeScore(lv, 1);
    merges += n;
  }
  return { score: score * 2 + mergeScore(TOP, 1), merges: merges * 2 + 1 };
}
