import { describe, expect, it } from 'vitest';
import { END_TICKS, MAX_INPUTS, ReplayError, createSim, hashState, replay, runToEnd, stepSim, groupInputs, type Input } from '../src/rules.ts';
import { D0, D1, aiMatch, pvpCfg } from './helpers.ts';

const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof ReplayError ? e.code : String(e);
  }
  return null;
};

describe('결정성', () => {
  const cfg = pvpCfg(20261208);
  const { sim, log } = aiMatch(cfg, ['hard', 'normal']);

  it('같은 씨앗 + 같은 입력 → 같은 결과 · 같은 해시 (두 번 다시 돌려도)', () => {
    const a = replay(cfg, log);
    const b = replay(cfg, log);
    expect(a).toEqual(b);
    expect(a.hash).toBe(hashState(sim));
    expect(a.winner).toBe(sim.winner);
    expect(a.ticks).toBe(sim.endTick);
  });

  it('틱마다 해시가 똑같이 이어진다 (락스텝 비교용)', () => {
    const h1: number[] = [];
    const h2: number[] = [];
    runToEnd(cfg, log, (s) => h1.push(hashState(s)));
    runToEnd(cfg, log, (s) => h2.push(hashState(s)));
    expect(h1).toEqual(h2);
    expect(new Set(h1).size).toBeGreaterThan(h1.length / 2);
  });

  it('같은 틱 안의 입력 순서가 달라도 결과가 같다', () => {
    const byTick = groupInputs(log);
    const shuffled: Input[] = [];
    for (const [, list] of [...byTick.entries()].sort((x, y) => x[0] - y[0])) shuffled.push(...[...list].reverse());
    // 같은 틱에 두 편 입력을 일부러 섞어 넣는다
    const extra: Input[] = [
      [300, 1, 'summon', 0],
      [300, 0, 'jar'],
      [300, 0, 'summon', 0],
      [300, 1, 'jar'],
    ];
    const merged = (l: Input[], e: Input[]) => [...l, ...e].sort((p, q) => p[0] - q[0]);
    const a = replay(cfg, merged(log, extra));
    const b = replay(cfg, merged(shuffled, [...extra].reverse()));
    expect(a.hash).toBe(b.hash);
    expect(a.winner).toBe(b.winner);
  });

  it('씨앗이 다르면 다른 판', () => {
    expect(replay(pvpCfg(1), log).hash).not.toBe(replay(pvpCfg(2), log).hash);
  });

  it('한 틱씩 돌린 것과 replay 가 같다 (화면 = 서버)', () => {
    const s = createSim(cfg);
    const by = groupInputs(log);
    while (!s.over) stepSim(s, by.get(s.tick) ?? []);
    expect(hashState(s)).toBe(replay(cfg, log).hash);
  });
});

describe('입력 확인', () => {
  const cfg = pvpCfg();
  it('형식 · 순서 · 끝 · 칸 · 편', () => {
    expect(code(() => replay(cfg, 'x'))).toBe('bad inputs');
    expect(code(() => replay(cfg, [[0, 0]]))).toBe('bad input');
    expect(code(() => replay(cfg, [[1.5, 0, 'jar']]))).toBe('bad input');
    expect(code(() => replay(cfg, [[-1, 0, 'jar']]))).toBe('bad input');
    expect(code(() => replay(cfg, [[0, 2, 'jar']]))).toBe('bad input');
    expect(code(() => replay(cfg, [[0, 0, 'dance']]))).toBe('bad input');
    expect(code(() => replay(cfg, [[0, 0, 'jar', 3]]))).toBe('bad input');
    expect(code(() => replay(cfg, [[5, 0, 'jar'], [4, 0, 'jar']]))).toBe('out of order');
    expect(code(() => replay(cfg, [[END_TICKS, 0, 'jar']]))).toBe('past end');
    expect(code(() => replay(cfg, [[0, 0, 'summon', 6]]))).toBe('bad slot');
    expect(code(() => replay(cfg, [[0, 0, 'summon']]))).toBe('bad slot');
    expect(code(() => replay({ mode: 'solo', seed: 1, stage: '1-1', decks: [D0, []] }, [[0, 1, 'jar']]))).toBe('side');
    expect(code(() => replay(cfg, Array.from({ length: MAX_INPUTS + 1 }, () => [0, 0, 'jar'])))).toBe('too many');
  });

  it('설정이 틀리면 ConfigError', () => {
    expect(() => replay({ mode: 'solo', seed: 1, stage: '13-1', decks: [D0, []] }, [])).toThrow('bad stage');
    expect(() => replay({ mode: 'pvp', seed: -1, decks: [D0, D1] }, [])).toThrow('bad seed');
    expect(() => replay({ mode: 'solo', seed: 1, stage: '1-1', decks: [D0, []], levels: { tiger: 13 } }, [])).toThrow('bad level');
    expect(() => replay({ mode: 'solo', seed: 1, stage: '1-1', decks: [D0, []], upgrades: { castle: 6 } }, [])).toThrow('bad upgrade');
  });

  it('대기 중 · 기운 부족 소환은 무시되고, 판이 끝난 뒤 입력은 세기만 한다', () => {
    const r = replay(cfg, [
      [0, 0, 'summon', 1], // 소 55 > 50: 무시
      [10, 1, 'quit'],
      [10, 0, 'summon', 0], // 항복한 틱: 적용 안 됨
      [20, 0, 'summon', 0],
    ]);
    expect(r).toMatchObject({ winner: 0, quitBy: 1, ticks: 10, lateInputs: 2 });
    expect(r.heroes[0].ox.summons).toBe(0);
  });
});

describe('속도', () => {
  it('4분짜리 판 다시 돌리기 < 1초 (Edge Function 예산)', () => {
    const { log } = aiMatch(pvpCfg(7), ['hard', 'hard']);
    const t = performance.now();
    const r = replay(pvpCfg(7), log);
    const ms = performance.now() - t;
    expect(r.ticks).toBeGreaterThan(1000);
    expect(ms).toBeLessThan(1000);
  });

  it('양쪽이 쥐만 내내 꽉 채워도 < 1초', () => {
    const log: Input[] = [];
    for (let t = 0; t < END_TICKS; t += 20) {
      log.push([t, 0, 'summon', 0], [t, 1, 'summon', 0]);
      if (t % 400 === 0) log.push([t, 0, 'jar'], [t, 1, 'jar']);
    }
    log.sort((a, b) => a[0] - b[0]);
    const cfg = pvpCfg(3, [D0, ['rat', 'sheep', 'monkey', 'rooster', 'dog', 'pig']]);
    const t = performance.now();
    replay(cfg, log);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});
