import { describe, expect, it } from 'vitest';
import { HERO_IDS, MATCHUP, Rng, SiegeAi, createSim, mixSeed, replay, type AiLevel } from '../src/rules.ts';
import { aiMatch, pvpCfg } from './helpers.ts';

/** a 대 b 를 n 판 (덱은 무작위로 같게, 자리를 번갈아) → [a 승, a 패, 무] */
function series(a: AiLevel, b: AiLevel, n: number): [number, number, number] {
  const rng = new Rng(5);
  const out: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const pool = [...HERO_IDS];
    const deck: string[] = [];
    while (deck.length < 6) deck.push(pool.splice(rng.u32() % pool.length, 1)[0]);
    const swap = i % 2 === 1;
    const { sim } = aiMatch({ mode: 'pvp', seed: mixSeed(1, i), decks: [deck, deck] }, swap ? [b, a] : [a, b]);
    const aSide = swap ? 1 : 0;
    out[sim.winner === -1 ? 2 : sim.winner === aSide ? 0 : 1]++;
  }
  return out;
}

describe('AI', () => {
  it('사람과 같은 입력만 만든다 → 기록하면 replay 로 같은 결과', () => {
    const cfg = pvpCfg(99);
    const { sim, log } = aiMatch(cfg, ['easy', 'hard']);
    expect(log.length).toBeGreaterThan(10);
    expect(log.every((i) => i[0] >= 0 && (i[2] !== 'summon' || (i[3]! >= 0 && i[3]! <= 5)))).toBe(true);
    expect(replay(cfg, log).winner).toBe(sim.winner);
  });

  it('같은 씨앗이면 같은 입력 (AI 난수는 시뮬 난수와 따로)', () => {
    const a = aiMatch(pvpCfg(5), ['normal', 'normal']).log;
    const b = aiMatch(pvpCfg(5), ['normal', 'normal']).log;
    expect(a).toEqual(b);
    const sim = createSim(pvpCfg(5));
    const ai = new SiegeAi(1, 'hard', 5);
    expect(ai.think(sim).every((i) => i[1] === 1 && i[0] === 0)).toBe(true);
  });

  it('상성 표: PRD 의 강한 상대는 +', () => {
    expect(MATCHUP.ox.tiger).toBeGreaterThan(0);
    expect(MATCHUP.tiger.ox).toBeLessThan(0);
    expect(MATCHUP.dragon.rooster).toBeGreaterThan(0);
    expect(MATCHUP.tiger.rooster).toBeLessThan(0); // 근접은 하늘을 못 친다
    expect(MATCHUP.rabbit.imp).toBeGreaterThan(0); // 요괴: 잘 듣는 영웅
  });

  it('난이도: 쉬움 < 보통 < 어려움 (판 수 기준)', { timeout: 120_000 }, () => {
    const he = series('hard', 'easy', 12);
    const ne = series('normal', 'easy', 12);
    const hn = series('hard', 'normal', 12);
    expect(he[0]).toBeGreaterThan(he[1] * 2);
    expect(ne[0]).toBeGreaterThan(ne[1]);
    expect(hn[0]).toBeGreaterThan(hn[1]);
  });
});
