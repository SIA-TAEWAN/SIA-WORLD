/**
 * AI 승률표: 지금 AI 가 사람 흉내 상대들 · 예전 AI 와 붙은 승률 (자리를 바꿔 반씩).
 *
 *   npm run duel -- 200                       # 지금 AI, 상대마다 200경기
 *   OLD=tools/_ai_old.ts npm run duel -- 200  # 예전 ai.ts 파일을 받아 '예전 AI' 줄도 낸다 (SUBJECT=old 면 예전 AI 가 주인공, PROXY=old 면 사람 흉내 상대도 예전 AI 로)
 * 사람 흉내 상대 (tests/ai.test.ts 와 같은 설정, 같은 AI 모듈로 만든다 → SUBJECT 와 같은 판본):
 *   초보(공만 따라다님, 반응 0.2초) · 느린 상대(반응 0.30~0.45초, 오차 ±45) · 빠르고 정확한 상대(반응 0.05초, 오차 0) · 안전하게 넘기기만 하는 상대
 */
import { NET_X, START_X, TICK_RATE } from '../src/game/constants';
import { makeRng } from '../src/game/rng';
import { createState, step, type Input, type Side, type SimState } from '../src/game/sim';
import * as cur from '../src/game/ai';

type Policy = (s: SimState) => Input;
type Maker = (side: Side, seed: number) => Policy;
type AiMod = Pick<typeof cur, 'makeAi' | 'aiInput' | 'AI_NORMAL'>;

const loadOld = async (): Promise<AiMod | null> => {
  if (!process.env.OLD) return null;
  const { pathToFileURL } = await import('node:url');
  const { resolve } = await import('node:path');
  return (await import(pathToFileURL(resolve(process.env.OLD)).href)) as AiMod;
};

const aiOf = (mod: AiMod, opts?: Partial<typeof cur.AI_NORMAL>): Maker => (side, seed) => {
  const a = mod.makeAi(side, seed, { ...mod.AI_NORMAL, ...opts } as typeof cur.AI_NORMAL);
  return (s) => mod.aiInput(a as never, s);
};

/** tests/helpers.ts chaser 와 같다 */
const chaser = (reactSec = 0.2, jumpRate = 0.5): Maker => (side, seed) => {
  const rng = makeRng(seed);
  const seen: { x: number; y: number; vy: number }[] = [];
  const lag = Math.round(reactSec * TICK_RATE);
  let jumpy = false;
  let lastSide = false;
  return (s) => {
    seen.push({ x: s.ball.x, y: s.ball.y, vy: s.ball.vy });
    if (seen.length > lag + 1) seen.shift();
    const b = seen[0];
    const me = s.players[side];
    const mine = side === 0 ? b.x < NET_X : b.x > NET_X;
    if (mine && !lastSide) jumpy = rng() < jumpRate;
    lastSide = mine;
    const target = mine ? b.x + (side === 0 ? -14 : 14) : START_X[side];
    const input: Input = { left: target < me.x - 6, right: target > me.x + 6, jump: false };
    const up = me.y - s.ball.y;
    if (mine && jumpy && me.ground && s.ball.vy > 0 && Math.abs(s.ball.x - me.x) < 50 && up > 100 && up < 170) input.jump = true;
    return input;
  };
};

function play(left: Maker, right: Maker, seed: number) {
  const s = createState(seed);
  const pl = left(0, seed * 7 + 1);
  const pr = right(1, seed * 13 + 5);
  while (s.phase !== 'over' && s.tick < TICK_RATE * 60 * 20) step(s, [pl(s), pr(s)]);
  return s;
}

/** subject 가 이긴 비율 (자리를 반씩 바꿔) · 평균 경기 시간 */
function rate(subject: Maker, opp: Maker, n: number) {
  let wins = 0;
  let ticks = 0;
  let unfinished = 0;
  for (let i = 0; i < n; i++) {
    const seed = 1 + i * 101;
    const left = i % 2 === 0;
    const s = left ? play(subject, opp, seed) : play(opp, subject, seed);
    if (s.winner === -1) unfinished++;
    else if ((s.winner === 0) === left) wins++;
    ticks += s.tick;
  }
  return `${((100 * wins) / n).toFixed(1)}% (${wins}/${n}${unfinished ? `, 안 끝남 ${unfinished}` : ''}, 평균 ${(ticks / n / TICK_RATE).toFixed(0)}초)`;
}

const n = Number(process.argv[2] ?? 200);
const old = await loadOld();
const mod: AiMod = process.env.SUBJECT === 'old' ? old! : cur;
const me = aiOf(mod);
// PROXY=old: 사람 흉내 상대를 예전 AI 모듈로 만든다 (지금 AI 와 예전 AI 를 같은 상대들과 붙여 비교)
const pm: AiMod = process.env.PROXY === 'old' ? old! : mod;
console.log(`[${process.env.SUBJECT === 'old' ? '예전' : '지금'} AI] ${n}경기씩`);
console.log(`  초보 (공만 따라다님, 반응 0.2초): ${rate(me, chaser(0.2), n)}`);
console.log(`  느린 상대 (반응 0.30~0.45초, 오차 ±45): ${rate(me, aiOf(pm, { reactMin: 0.3, reactMax: 0.45, error: 45 }), n)}`);
console.log(`  빠르고 정확한 상대 (반응 0.05초, 오차 0): ${rate(me, aiOf(pm, { reactMin: 0.05, reactMax: 0.05, error: 0 }), n)}`);
console.log(`  안전하게 넘기기만 하는 상대 (반응 0.25~0.35초): ${rate(me, aiOf(pm, { reactMin: 0.25, reactMax: 0.35, behind: 20, safety: 16, jumpRate: 0, riskRate: 0 }), n)}`);
if (old && process.env.SUBJECT !== 'old') console.log(`  예전 AI: ${rate(me, aiOf(old), n)}`);
