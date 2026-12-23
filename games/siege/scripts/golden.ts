/**
 * 판본 1 기준값 만들기 (tests/fixtures/rules1.json) — 새 설정 칸(skills · bans …)이 없는 옛 판이
 * 새 판본에서도 같은 결과를 내는지 tests/compat.test.ts 가 대조한다. 규칙을 일부러 바꿀 때만 다시 만든다:
 *   node --experimental-strip-types scripts/golden.ts
 */
import { writeFileSync } from 'node:fs';
import { SiegeAi, createSim, hashState, playAi, resultOf, stepSim, type MatchConfig } from '../../../supabase/functions/_shared/siege/index.ts';

const D1 = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'];
const D2 = ['horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'];
const D3 = ['cat', 'dragon', 'ox', 'snake', 'rat', 'monkey'];
const lv = (n: number) => Object.fromEntries([...D1, ...D2, 'cat'].map((h) => [h, n]));
const cfgs: MatchConfig[] = [
  { mode: 'solo', seed: 11, stage: '1-1', decks: [D1, []] },
  { mode: 'solo', seed: 2222, stage: '4-2', decks: [D1, []], levels: lv(4), upgrades: { castle: 2, energy: 1, regen: 3, drum: 5, coin: 2 } },
  { mode: 'solo', seed: 333333, stage: '9-3', decks: [D3, []], levels: lv(9) },
  { mode: 'solo', seed: 4040, stage: '12-3', decks: [D2, []], levels: lv(12), upgrades: { drum: 2 } },
  { mode: 'pvp', seed: 5, decks: [D1, D2] },
  { mode: 'pvp', seed: 987654321, decks: [D3, D1] },
  { mode: 'pvp', seed: 77, decks: [D2, D3] },
];
const out = cfgs.map((cfg, i) => {
  const sim = createSim(cfg);
  const ais = cfg.mode === 'solo' ? [new SiegeAi(0, 'hard', cfg.seed)] : [new SiegeAi(0, i % 2 ? 'normal' : 'hard', cfg.seed), new SiegeAi(1, 'hard', cfg.seed + 1)];
  const inputs = playAi(sim, ais, (s, ins) => void stepSim(s, ins));
  const r = resultOf(sim);
  return { cfg, inputs, hash: hashState(sim), winner: r.winner, ticks: r.ticks, castle: r.castle, stars: r.stars };
});
writeFileSync(new URL('../tests/fixtures/rules1.json', import.meta.url), JSON.stringify(out));
console.log(out.map((o) => [o.cfg.mode, o.cfg.stage ?? '', o.inputs.length, o.hash, o.winner, o.ticks].join(' ')).join('\n'));
