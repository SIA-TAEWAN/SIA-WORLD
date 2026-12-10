/**
 * 서툰 사람 봇으로 혼자하기 앞 판들의 승률 · 걸린 시간 재기 (강화 없음, 기본 덱 1).
 *   node --experimental-strip-types scripts/novice.ts [판들=1-1,1-2,1-3,2-1,2-2] [씨앗 수=30] [영웅 레벨=1]
 *   KINDS=novice,novjar 로 봇 고르기
 * 봇:
 *   eager   — 낼 수 있는 앞 칸부터 바로 소환 (tests/solo.test.ts 의 '단순한 사람')
 *   novice  — 2~4초마다 한 번 보고 아무 카드나 하나 (막혀 있으면 그냥 기다림), 단지 · 북 안 씀
 *   slow    — 4~7초마다, 30 % 는 그냥 지켜봄
 *   saver   — 1.5~3초마다, 고른 카드가 나갈 때까지 기운을 모음
 *   novjar  — novice + 기운이 되면 단지를 2단계까지
 *   novdrum — novjar + 천둥 북이 차면 누름
 */
import { Rng, createSim, drumReady, energyOf, jarCost, resultOf, stepSim, summonBlock, type Input, type Sim } from '../src/rules.ts';

const DECK = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'];

function bot(kind: string) {
  let next = 0;
  let want = -1;
  return (sim: Sim, rng: Rng): Input[] => {
    const t = sim.tick;
    if (kind === 'eager') {
      for (let s = 0; s < 6; s++) if (!summonBlock(sim, 0, s)) return [[t, 0, 'summon', s]];
      return [];
    }
    if (t < next) return [];
    const [lo, hi] = kind === 'slow' ? [80, 140] : kind === 'saver' ? [30, 60] : [40, 80];
    next = t + lo + rng.int(0, hi - lo);
    if (kind === 'slow' && rng.int(0, 9) < 3) return [];
    if (kind === 'novjar' || kind === 'novdrum') {
      const jc = jarCost(sim, 0);
      if (jc && energyOf(sim, 0) >= jc && sim.jar[0] < 2) return [[t, 0, 'jar']];
    }
    if (kind === 'novdrum' && drumReady(sim, 0)) return [[t, 0, 'drum']];
    if (want < 0 || kind !== 'saver') want = rng.int(0, 5);
    if (!summonBlock(sim, 0, want)) {
      const s = want;
      want = -1;
      return [[t, 0, 'summon', s]];
    }
    return [];
  };
}

const stages = (process.argv[2] ?? '1-1,1-2,1-3,2-1,2-2').split(',');
const seeds = Number(process.argv[3] ?? 30);
const lv = Number(process.argv[4] ?? 1);
for (const kind of (process.env.KINDS ?? 'eager,novice,slow,saver,novjar,novdrum').split(',')) {
  for (const stage of stages) {
    let wins = 0, draws = 0, ticks = 0, stars = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const sim = createSim({ mode: 'solo', seed: seed * 7919, stage, decks: [DECK, []], levels: Object.fromEntries(DECK.map((h) => [h, lv])) });
      const rng = new Rng(seed * 31 + 5);
      const think = bot(kind);
      while (!sim.over) stepSim(sim, think(sim, rng));
      const r = resultOf(sim);
      if (r.winner === 0) wins++;
      else if (r.winner === -1) draws++;
      ticks += r.ticks;
      stars += r.stars;
    }
    console.log(`${kind.padEnd(7)} ${stage}: 승 ${wins}/${seeds} 무 ${draws}  평균 ${(ticks / seeds / 1200).toFixed(2)}분  별 ${(stars / seeds).toFixed(2)}`);
  }
}
