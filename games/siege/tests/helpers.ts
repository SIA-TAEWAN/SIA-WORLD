import {
  createSim, stepSim, placeUnit, SiegeAi, playAi, type Input, type MatchConfig, type Sim, type SimEvent, type Side, type AiLevel,
} from '../src/rules.ts';

export const D0 = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'];
export const D1 = ['horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'];

export const pvpCfg = (seed = 1, decks: [string[], string[]] = [D0, D1]): MatchConfig => ({ mode: 'pvp', seed, decks });
export const pvp = (seed = 1, decks: [string[], string[]] = [D0, D1]): Sim => createSim(pvpCfg(seed, decks));
export const solo = (stage: string, seed = 1, deck = D0, lv = 1): Sim =>
  createSim({ mode: 'solo', seed, stage, decks: [deck, []], levels: Object.fromEntries(deck.map((h) => [h, lv])) });

/** n 틱 돌리고 그동안의 사건을 모은다 (첫 틱에 inputs) */
export function run(sim: Sim, n: number, inputs: Input[] = []): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let i = 0; i < n && !sim.over; i++) ev.push(...stepSim(sim, i === 0 ? inputs.map((x) => [sim.tick, x[1], x[2], x[3]] as Input) : []));
  return ev;
}

/** 사건이 나올 때까지 (최대 n 틱) */
export function until(sim: Sim, n: number, pred: (e: SimEvent) => boolean): SimEvent | null {
  for (let i = 0; i < n && !sim.over; i++) {
    for (const e of stepSim(sim)) if (pred(e)) return e;
  }
  return null;
}

export const place = (sim: Sim, side: Side, id: string, x: number) => placeUnit(sim, side, id, x);

/** AI 두 편(또는 하나)으로 판을 끝까지 돌리고 기록된 입력을 돌려준다 */
export function aiMatch(cfg: MatchConfig, levels: (AiLevel | null)[]): { sim: Sim; log: Input[] } {
  const sim = createSim(cfg);
  const ais = levels.map((l, s) => (l ? new SiegeAi(s as Side, l, cfg.seed) : null));
  const log = playAi(sim, ais, (s, i) => {
    stepSim(s, i);
  });
  return { sim, log };
}
