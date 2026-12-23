/** 판본 2 새 규칙: 성 필살기(얼음 종 · 보급 나팔) · 밴 · 무한 방어 · 오늘의 도전 */
import { describe, expect, it } from 'vitest';
import {
  BELL, DAILY_MODS, DRUM, ENDLESS, END_TICKS, HERO, HORN, ReplayError, SiegeAi, createSim, dailyDef, dailyScore, endlessBoss, endlessPow, energyOf,
  hashState, playAi, replay, resultOf, stepSim, summonBlock, type Input, type MatchConfig,
} from '../src/rules.ts';
import { D0, D1, place, run } from './helpers.ts';

const cfgOf = (c: Partial<MatchConfig>): MatchConfig => ({ mode: 'pvp', seed: 7, decks: [D0, D1], ...c });

describe('설정 확인', () => {
  it('모르는 필살기 · 밴 · 방식은 거절', () => {
    expect(() => createSim(cfgOf({ skills: ['fire' as never, 'drum'] }))).toThrow('bad skill');
    expect(() => createSim(cfgOf({ bans: [6, -1] }))).toThrow('bad ban');
    expect(() => createSim(cfgOf({ bans: [0] as never }))).toThrow('bad ban');
    expect(() => createSim({ mode: 'solo', seed: 1, stage: '1-1', decks: [D0, []], bans: [1, -1] })).toThrow('bad ban');
    expect(() => createSim(cfgOf({ endless: true }))).toThrow('bad mode');
    expect(() => createSim({ mode: 'solo', seed: 1, decks: [D0, []], endless: true, daily: true })).toThrow('bad mode');
    expect(() => createSim({ mode: 'solo', seed: 1, decks: [D0, []] })).toThrow('bad stage');
    expect(createSim({ mode: 'solo', seed: 1, decks: [D0, []], endless: true }).endless).toBe(true);
  });
});

describe('성 필살기', () => {
  it('얼음 종: 피해 없이 얼리고 느리게, 보스는 절반', () => {
    const sim = createSim(cfgOf({ skills: ['bell', 'drum'] }));
    sim.drum[0] = sim.drumMax[0];
    const a = place(sim, 1, 'ox', 900);
    const far = place(sim, 1, 'tiger', 200 + BELL.range + 60);
    const ev = run(sim, 1, [[0, 0, 'drum']]);
    expect(ev.find((e) => e.t === 'skill')).toMatchObject({ side: 0, kind: 'bell', hits: 1 });
    expect(a.hp).toBe(a.maxHp);
    expect(a.stun).toBeGreaterThan(BELL.stun - 3);
    expect(a.slow).toBeGreaterThan(BELL.slow - 3);
    expect(far.stun).toBe(0);
    expect(sim.drum[0]).toBeLessThan(5);
    const x0 = a.x;
    run(sim, BELL.stun - 5);
    expect(a.x).toBe(x0);
  });
  it('보급 나팔: 기운을 바로 채우고 재사용 대기가 두 배로 빨리 준다', () => {
    const mk = (skill: 'horn' | 'drum') => {
      const sim = createSim(cfgOf({ skills: [skill, 'drum'] }));
      sim.drum[0] = sim.drumMax[0];
      return sim;
    };
    const sim = mk('horn');
    const e0 = energyOf(sim, 0);
    run(sim, 1, [[0, 0, 'drum'], [0, 0, 'summon', 1]]);
    expect(energyOf(sim, 0)).toBe(e0 + HORN.energy - HERO.ox.cost);
    expect(sim.haste[0]).toBe(HORN.haste - 1);
    run(sim, 40);
    expect(sim.cd[0][1]).toBe(HERO.ox.cd - 2 * 41);
    // 최대치를 넘겨 채우지 않는다
    const full = mk('horn');
    full.energy[0] = 115_000;
    run(full, 1, [[0, 0, 'drum']]);
    expect(full.energy[0]).toBeLessThanOrEqual(120_000 + 400);
  });
  it('천둥 북을 고르면 판본 1 과 같은 북', () => {
    const sim = createSim(cfgOf({ skills: ['drum', 'bell'] }));
    sim.drum[0] = sim.drumMax[0];
    const a = place(sim, 1, 'ox', 500);
    const ev = run(sim, 1, [[0, 0, 'drum']]);
    expect(ev.some((e) => e.t === 'drum')).toBe(true);
    expect(a.hp).toBe(a.maxHp - DRUM.dmg);
  });
  it('AI 가 종 · 나팔을 쓴다 (입력은 다시 돌려도 같다)', () => {
    for (const k of ['bell', 'horn'] as const) {
      const cfg = cfgOf({ seed: 99, skills: [k, k] });
      const sim = createSim(cfg);
      let used = 0;
      const log = playAi(sim, [new SiegeAi(0, 'hard', 1), new SiegeAi(1, 'normal', 2)], (s, i) => {
        for (const e of stepSim(s, i)) if (e.t === 'skill' && e.kind === k) used++;
      });
      expect(used).toBeGreaterThan(1);
      expect(replay(cfg, log).hash).toBe(hashState(sim));
    }
  });
});

describe('밴', () => {
  it('금지된 칸은 소환되지 않는다 (그 편만)', () => {
    const sim = createSim(cfgOf({ bans: [2, -1] }));
    expect(summonBlock(sim, 0, 2)).toBe('ban');
    expect(summonBlock(sim, 1, 2)).toBeNull();
    const ev = run(sim, 1, [[0, 0, 'summon', 2], [0, 1, 'summon', 2]]);
    expect(ev.find((e) => e.t === 'denied')).toMatchObject({ side: 0, slot: 2, why: 'ban' });
    expect(sim.units.every((u) => u.side === 1)).toBe(true);
    expect(sim.units.length).toBe(1);
  });
  it('AI 는 금지된 칸을 내지 않고도 판을 끝낸다', () => {
    const cfg = cfgOf({ seed: 5, bans: [0, 3] });
    const sim = createSim(cfg);
    const log = playAi(sim, [new SiegeAi(0, 'hard', 5), new SiegeAi(1, 'hard', 6)], (s, i) => void stepSim(s, i));
    expect(log.some((i) => i[2] === 'summon' && ((i[1] === 0 && i[3] === 0) || (i[1] === 1 && i[3] === 3)))).toBe(false);
    expect(log.filter((i) => i[2] === 'summon').length).toBeGreaterThan(30);
    const r = resultOf(sim);
    expect(r.heroes[0][D0[0]].summons).toBe(0);
  });
});

describe('무한 방어', () => {
  const cfg: MatchConfig = { mode: 'solo', seed: 31, decks: [D0, []], endless: true };
  it('요괴 성은 부서지지 않고 물결마다 세진다', () => {
    const sim = createSim(cfg);
    const waves: number[] = [];
    for (let i = 0; i < ENDLESS.waveTicks * 2 + 5; i++) for (const e of stepSim(sim)) if (e.t === 'wave') waves.push(e.n);
    expect(waves).toEqual([1, 2, 3]);
    expect(sim.pow).toBe(endlessPow(2));
    const pig = place(sim, 0, 'pig', 2190);
    const ev = run(sim, 80);
    expect(pig.side).toBe(0);
    expect(ev.some((e) => e.t === 'castle' && e.side === 1 && e.blocked)).toBe(true);
    expect(sim.castle[1]).toBe(sim.castleMax[1]);
  });
  it('아무것도 안 하면 무너지고, 버틴 틱이 결과 · 연장전 없음', () => {
    const out = replay(cfg, []);
    expect(out.winner).toBe(1);
    expect(out.castle[0][0]).toBe(0);
    expect(out.ticks).toBeGreaterThan(600);
    expect(out.ticks).toBeLessThan(END_TICKS);
    expect(out.overtime).toBe(false);
    expect(out.stars).toBe(0);
    expect(out.wave).toBe(Math.floor(out.ticks / ENDLESS.waveTicks) + 1);
  });
  it('봇(어려움)도 결국 무너진다 · 레벨이 높으면 더 버틴다 · 입력은 4800 틱 뒤에도 받는다', () => {
    const play = (lv: number) => {
      const c: MatchConfig = { ...cfg, levels: Object.fromEntries(D0.map((h) => [h, lv])) };
      const sim = createSim(c);
      const log = playAi(sim, [new SiegeAi(0, 'hard', 3)], (s, i) => void stepSim(s, i));
      expect(replay(c, log).hash).toBe(hashState(sim));
      return { ticks: resultOf(sim).ticks, log };
    };
    const a = play(1);
    const b = play(12);
    expect(a.ticks).toBeGreaterThan(1800);
    expect(b.ticks).toBeGreaterThan(a.ticks);
    expect(b.ticks).toBeLessThan(ENDLESS.maxTicks);
    expect(() => replay(cfg, [[5000, 0, 'jar']])).not.toThrow();
    expect(() => replay(cfg, [[ENDLESS.maxTicks, 0, 'jar']])).toThrow(ReplayError);
    expect(() => replay({ mode: 'solo', seed: 1, stage: '1-1', decks: [D0, []] }, [[5000, 0, 'jar']])).toThrow(ReplayError);
  });
  it('4물결마다 보스', () => {
    expect(endlessBoss(0)).toBeNull();
    expect(endlessBoss(3)).toBeNull();
    expect(endlessBoss(4)).toBe('bigDokkaebi');
    expect(endlessBoss(8)).toBe('dueoksini');
    const sim = createSim({ ...cfg, levels: Object.fromEntries(D0.map((h) => [h, 12])) });
    let boss = '';
    const ai = new SiegeAi(0, 'hard', 3);
    while (!sim.over && sim.tick <= ENDLESS.waveTicks * 4 + 2) for (const e of stepSim(sim, ai.think(sim))) if (e.t === 'boss') boss = e.type;
    if (!sim.over) expect(boss).toBe('bigDokkaebi');
  });
});

describe('오늘의 도전', () => {
  it('같은 씨앗 = 같은 판, 씨앗마다 조건이 고루 나온다', () => {
    expect(dailyDef(123)).toEqual(dailyDef(123));
    const seen = new Set<string>();
    for (let s = 1; s <= 200; s++) {
      const d = dailyDef(s * 7919);
      seen.add(d.mod);
      expect(d.region).toBeGreaterThanOrEqual(2);
      expect(d.region).toBeLessThanOrEqual(9);
      expect(d.stage.boss).toBeUndefined();
      if (d.mod === 'fixed') {
        expect(new Set(d.deck).size).toBe(6);
        expect(d.deck).not.toContain('cat');
      } else expect(d.deck).toBeNull();
      if (d.mod === 'sky') expect(d.stage.pool.find(([id]) => id === 'fox')?.[1]).toBe(14);
    }
    expect(seen.size).toBe(DAILY_MODS.length);
  });
  it('레벨 · 강화는 무시하고 그날 값으로, 정해진 덱은 보낸 덱을 덮는다', () => {
    let seed = 1;
    while (dailyDef(seed).mod !== 'fixed') seed++;
    const d = dailyDef(seed);
    const a = createSim({ mode: 'solo', seed, daily: true, decks: [D0, []] });
    const b = createSim({ mode: 'solo', seed, daily: true, decks: [D1, []], levels: { rat: 12 }, upgrades: { castle: 5, regen: 5 } });
    expect(a.decks[0]).toEqual(d.deck);
    expect(b.decks[0]).toEqual(d.deck);
    expect(b.castleMax[0]).toBe(a.castleMax[0]);
    expect(b.lvPct[0].rat).toBe(100 + 4 * (d.level - 1));
    expect(b.regenPct[0]).toBe(d.regenPct);
  });
  it('점수: 이긴 판 > 진 판, 성이 많이 남고 빠를수록 높다', () => {
    const win = (hp: number, ticks: number) => dailyScore({ winner: 0, ticks, castle: [[hp, 2000], [0, 2300]] });
    const lose = (hp1: number) => dailyScore({ winner: 1, ticks: 3000, castle: [[0, 2000], [hp1, 2300]] });
    expect(win(1, 4799)).toBeGreaterThan(lose(1));
    expect(win(2000, 2000)).toBeGreaterThan(win(1000, 2000));
    expect(win(1000, 1500)).toBeGreaterThan(win(1000, 2000));
    expect(lose(100)).toBeGreaterThan(lose(2000));
    expect(lose(2300)).toBe(0);
    expect(win(2000, 0)).toBe(10_000 + 5000 + END_TICKS);
  });
  it('봇 입력을 다시 돌리면 같은 결과', () => {
    for (const seed of [11, 222, 3333]) {
      const cfg: MatchConfig = { mode: 'solo', seed, daily: true, decks: [D0, []] };
      const sim = createSim(cfg);
      const log: Input[] = playAi(sim, [new SiegeAi(0, 'hard', seed)], (s, i) => void stepSim(s, i));
      const out = replay(cfg, log);
      expect(out.hash).toBe(hashState(sim));
      expect(dailyScore(out)).toBeGreaterThanOrEqual(0);
    }
  });
});
