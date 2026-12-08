import { describe, expect, it } from 'vitest';
import {
  BOSS_OUT_TICK, CASTLE_FRONT_PX, ECON, HERO, HEROES, REGION_UNLOCK, REGIONS, STAGES, START_HEROES, STAR3_TICKS,
  createSim, levelCost, mixSeed, resultOf, soloCoins, stepSim, summonBlock, upgradeCost, type Input,
} from '../src/rules.ts';
import { D0, aiMatch, place, run, solo, until } from './helpers.ts';

describe('판 데이터', () => {
  it('12지역 × 3판 = 36판, 배경 r01..r12, 3번째 판은 보스 성', () => {
    expect(STAGES).toHaveLength(36);
    expect(STAGES.map((s) => s.id).slice(0, 4)).toEqual(['1-1', '1-2', '1-3', '2-1']);
    for (const s of STAGES) {
      expect(s.bg).toBe(`r${String(s.region).padStart(2, '0')}`);
      expect(!!s.boss).toBe(s.sub === 3);
      if (s.boss) expect(s.boss).toBe(REGIONS[s.region - 1].boss);
    }
    expect(new Set(STAGES.filter((s) => s.boss).map((s) => s.boss)).size).toBe(12);
  });

  it('해금: 처음 6명, 1~6지역 보스를 깨면 말 · 양 · 원숭이 · 닭 · 개 · 돼지, 고양이는 공용 구매', () => {
    expect(START_HEROES).toEqual(['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake']);
    expect([1, 2, 3, 4, 5, 6].map((r) => REGION_UNLOCK[r])).toEqual(['horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig']);
    expect(HERO.cat.unlock).toBe('cat');
    expect(HEROES).toHaveLength(13);
  });

  it('엽전 경제 (SQL 이 같은 수를 쓴다)', () => {
    expect(soloCoins(true, 1, true, 3, 0)).toBe(ECON.winBase + ECON.firstBase + 3 * ECON.newStar);
    expect(soloCoins(true, 3, false, 0, 0)).toBe(ECON.winBase + 2 * ECON.winPerRegion);
    expect(soloCoins(false, 5, false, 0, 0)).toBe(ECON.lose);
    expect(soloCoins(true, 1, false, 0, 5)).toBe(Math.floor((ECON.winBase * 125) / 100));
    expect(levelCost(1)).toBe(25);
    expect(levelCost(11)).toBe(20 * 11 + 5 * 121);
    expect(upgradeCost(5)).toBe(500);
  });
});

describe('혼자하기', () => {
  it('요괴 쪽 입력은 받지 않는다 — 요괴는 씨앗으로 움직인다', () => {
    const a = solo('2-2', 5);
    const b = solo('2-2', 5);
    run(a, 600);
    run(b, 600);
    expect(a.units.map((u) => [u.type, u.x])).toEqual(b.units.map((u) => [u.type, u.x]));
    expect(a.foesSeen.length).toBeGreaterThan(1);
  });

  it('보스 성: 1:30 에 보스가 나오고, 쓰러질 때까지 성문은 피해를 받지 않는다', () => {
    const sim = solo('1-3', 3);
    sim.tick = BOSS_OUT_TICK;
    const ev = run(sim, 1);
    const boss = ev.find((e) => e.t === 'boss');
    expect(boss).toMatchObject({ type: 'bigDokkaebi' });
    expect(sim.boss).toMatchObject({ out: true, killed: false });
    sim.units = sim.units.filter((u) => u.isBoss); // 졸개는 치운다
    const bossUnit = sim.units[0];
    bossUnit.speed = 0;
    bossUnit.x = (CASTLE_FRONT_PX[1] - 40) * 16;
    bossUnit.atk = 0;
    const pig = place(sim, 0, 'pig', CASTLE_FRONT_PX[1] - 400);
    pig.speed = 0;
    pig.x = (CASTLE_FRONT_PX[1] - 30) * 16;
    pig.timer = 0;
    const hp = sim.castle[1];
    const blocked = until(sim, 5, (e) => e.t === 'castle');
    expect(blocked).toMatchObject({ blocked: true, dmg: 0 });
    expect(sim.castle[1]).toBe(hp);
    bossUnit.hp = 0;
    expect(until(sim, 2, (e) => e.t === 'gate')).toBeTruthy();
    const open = until(sim, 60, (e) => e.t === 'castle');
    expect(open).toMatchObject({ blocked: false, dmg: HERO.pig.castleAtk });
    expect(resultOf(sim).bossKilled).toBe(true);
  });

  it.each(['1-1', '1-2', '1-3'])('%s 는 강화 없이 단순한 사람(단지 · 북 없이 낼 수 있는 앞 칸부터 바로 소환)도 이긴다', (stage) => {
    for (const seed of [1, 2, 3]) {
      const sim = createSim({ mode: 'solo', seed, stage, decks: [['ox', 'tiger', 'rabbit', 'snake', 'rat', 'dragon'], []] });
      while (!sim.over) {
        const ins: Input[] = [];
        for (let s = 0; s < 6; s++) {
          if (!summonBlock(sim, 0, s)) {
            ins.push([sim.tick, 0, 'summon', s]);
            break;
          }
        }
        stepSim(sim, ins);
      }
      const r = resultOf(sim);
      expect(r.winner).toBe(0);
      expect(r.stars).toBeGreaterThanOrEqual(1);
      expect(r.foesSeen).toContain('imp');
      expect(r.mvp[0]).not.toBeNull();
    }
  });

  it('별: 승리 1 + 내 성 50 % 이상 1 + 2:00 안 1', () => {
    const sim = solo('1-1');
    sim.castle[1] = 0;
    run(sim, 1);
    expect(resultOf(sim).stars).toBe(3);
    const s2 = solo('1-1');
    s2.tick = STAR3_TICKS + 5;
    s2.castle = [Math.floor(s2.castleMax[0] / 2) - 1, 0];
    run(s2, 1);
    expect(resultOf(s2).stars).toBe(1);
    const s3 = solo('1-1');
    s3.castle = [0, 100];
    run(s3, 1);
    expect(resultOf(s3)).toMatchObject({ winner: 1, stars: 0 });
  });

  it('어려운 판은 레벨이 필요하다: 7-2 를 봇이 Lv1 로는 거의 못 깨고 Lv10 으로는 대부분 깬다', () => {
    const deck = ['ox', 'tiger', 'rabbit', 'snake', 'sheep', 'dragon'];
    const wins = (lv: number) => {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        const seed = mixSeed(31337 + k, 19);
        const { sim } = aiMatch({ mode: 'solo', seed, stage: '7-2', decks: [deck, []], levels: Object.fromEntries(deck.map((h) => [h, lv])) }, ['hard']);
        if (sim.winner === 0) w++;
      }
      return w;
    };
    expect(wins(1)).toBeLessThanOrEqual(1);
    expect(wins(10)).toBeGreaterThanOrEqual(3);
  });

  it('레벨이 오르면 영웅 체력 · 공격 +4 %/레벨', () => {
    const sim = solo('1-1', 1, D0, 6);
    const t = place(sim, 0, 'tiger', 500);
    expect(t.maxHp).toBe(Math.floor((HERO.tiger.hp * 120) / 100));
    expect(t.atk).toBe(Math.floor((HERO.tiger.atk * 120) / 100));
  });
});
