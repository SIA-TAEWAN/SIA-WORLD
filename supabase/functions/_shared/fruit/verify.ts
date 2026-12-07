/**
 * 시아과일 서버 검사 (fruit-finish Edge Function 이 쓴다).
 * 물리는 기기와 서버의 계산이 조금씩 달라 다시 돌리지 않는다 (PRD "기록과 검증"). 대신 상식 검사:
 *   - 기록 모양: [x, 과일 단계, 시각 ms][] — 시각은 뒤로 가지 않고, 사이가 떨어뜨리기 간격보다 짧지 않다
 *   - 과일 단계 순서가 시드로 만든 순서와 같다
 *   - 점수 · 합친 횟수 · 최고 과일이 떨어뜨린 과일들로 낼 수 있는 한계를 넘지 않는다
 *   - 수박 팡(수박 + 수박) 시각 목록 pops: k 번째 팡 시각까지 떨어뜨린 과일로 수박 팡이 k 번 나올 수 있고,
 *     점수 · 합치기 수가 팡 수만큼의 아래 한계(melonFloor)를 넘고, 최고 과일이 수박이다
 *     → 통과하면 melons = 팡 수, 아니면 0 (판 자체는 그대로 — 수박 보너스 · 미션만 세지 않는다)
 * 모양이 틀리면 VerifyError (거절), 한계를 넘으면 ok false (판은 끝내되 랭킹에 넣지 않는다).
 */
import { BOX_W, DROP_GAP, DROP_TOP, FRUIT_RULES, MAX_DROPS, TICKS, TOP } from './config.ts';
import { fruitSequence, maxOutcome, melonFloor } from './score.ts';

export { FRUIT_RULES };

export class VerifyError extends Error {}

/** [x 위치, 과일 단계, 시각 ms] */
export type Drop = [number, number, number];
/** 기기가 보낸 결과 */
export interface Claim { score: number; merges: number; maxChain: number; topFruit: number }
export interface VerifiedRun extends Claim {
  drops: number;
  /** 마지막으로 떨어뜨린 시각 (ms, 판 안의 시계) */
  lastMs: number;
  /** 받아들인 수박 팡 수 (검사에 걸리면 0) · 마지막 팡 시각 (ms, 판 안의 시계 — SQL 이 진짜 시간과 맞춰 본다) */
  melons: number;
  lastPopMs: number;
  /** 상식 검사를 통과했나 */
  ok: boolean;
}
/** 한 판에 받아들이는 수박 팡 기록의 길이 한계 */
export const MAX_POPS = 100;

/** 떨어뜨리기 사이 최소 간격 (ms). 반올림 여유 2ms */
const GAP_MS = (DROP_GAP * 1000) / TICKS - 2;

export function parseLog(log: unknown): Drop[] {
  if (!Array.isArray(log) || log.length < 1 || log.length > MAX_DROPS) throw new VerifyError('bad log');
  let prev = -Infinity;
  return log.map(m => {
    if (!Array.isArray(m) || m.length !== 3) throw new VerifyError('bad log');
    const [x, lv, t] = m;
    if (![x, lv, t].every(v => Number.isInteger(v))) throw new VerifyError('bad log');
    if (x < 0 || x > BOX_W || lv < 1 || lv > DROP_TOP || t < 0 || t > 86_400_000) throw new VerifyError('bad log');
    if (t - prev < GAP_MS) throw new VerifyError('bad log');
    prev = t;
    return [x, lv, t] as Drop;
  });
}

const int = (v: unknown, max: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? (v as number) : null);

export function parseClaim(c: unknown): Claim {
  const o = (c ?? {}) as Record<string, unknown>;
  const score = int(o.score, 2147483647), merges = int(o.merges, MAX_DROPS), maxChain = int(o.maxChain, MAX_DROPS), topFruit = int(o.topFruit, TOP);
  if (score == null || merges == null || maxChain == null || topFruit == null || topFruit < 1) throw new VerifyError('bad result');
  return { score, merges, maxChain, topFruit };
}

/**
 * 수박 팡 시각 목록 검사 → 받아들인 팡 수 (0 = 없음 또는 검사에 걸림).
 * pops 가 없으면(옛 화면) 0. 모양이 이상해도 판을 거절하지 않고 0.
 */
export function checkPops(drops: readonly Drop[], c: Claim, pops: unknown): number {
  if (!Array.isArray(pops) || pops.length === 0 || pops.length > MAX_POPS) return 0;
  let prev = 0;
  for (const t of pops) {
    if (!Number.isInteger(t) || t < prev || t > 86_400_000) return 0;
    prev = t;
  }
  const n = pops.length, floor = melonFloor();
  if (c.topFruit < TOP || c.score < n * floor.score || c.merges < n * floor.merges) return 0;
  // k 번째 팡: 그 시각까지 떨어뜨린 과일만으로 팡이 k 번 나올 수 있어야 한다
  let i = 0;
  for (let k = 0; k < n; k++) {
    while (i < drops.length && drops[i][2] <= (pops[k] as number)) i++;
    if (maxOutcome(drops.slice(0, i).map(d => d[1])).pops < k + 1) return 0;
  }
  return n;
}

export function verifyRun(seed: number, log: unknown, claim: unknown): VerifiedRun {
  const drops = parseLog(log);
  const c = parseClaim(claim);
  const seq = fruitSequence(seed, drops.length);
  const levels = drops.map(d => d[1]);
  const sameSeq = levels.every((lv, i) => lv === seq[i]);
  const max = maxOutcome(levels);
  const ok = sameSeq && c.score <= max.score && c.merges <= max.merges && c.topFruit <= max.top && c.maxChain <= c.merges
    && (c.merges > 0 || c.score === 0);
  const pops = (claim as Record<string, unknown> | null)?.pops;
  const melons = ok ? checkPops(drops, c, pops) : 0;
  const lastPopMs = melons ? (pops as number[])[melons - 1] : 0;
  return { ...c, drops: drops.length, lastMs: drops[drops.length - 1][2], melons, lastPopMs, ok };
}
