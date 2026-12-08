import { describe, expect, it } from 'vitest';
import {
  createSim, CASTLE, CASTLE_FRONT_PX, DRUM, END_TICKS, ENERGY, FIELD_CAP, HERO, JAR, MATCH_TICKS, MILLI, SUB, energyOf, summonBlock, toPx,
  type SimEvent,
} from '../src/rules.ts';
import { D0, D1, place, pvp, run, until } from './helpers.ts';

const hits = (ev: SimEvent[], id: number) => ev.filter((e): e is Extract<SimEvent, { t: 'hit' }> => e.t === 'hit' && e.id === id);

describe('기운 · 단지', () => {
  it('시작 기운 50, 틱마다 단지 1단계 만큼 차오르고 최대치에서 멈춘다', () => {
    const sim = pvp();
    expect(sim.energy).toEqual([ENERGY.start, ENERGY.start]);
    run(sim, 1);
    expect(sim.energy[0]).toBe(ENERGY.start + JAR[0].regen);
    run(sim, 2000);
    expect(sim.energy[0]).toBe(JAR[0].max);
    expect(energyOf(sim, 0)).toBe(JAR[0].max / MILLI);
  });

  it('단지 강화는 기운을 쓰고 차오름 · 최대치를 올린다, 기운이 모자라면 · 최대 단계면 무시', () => {
    const sim = pvp();
    const ev = run(sim, 1, [[0, 0, 'jar']]);
    expect(ev).toContainEqual({ t: 'jar', side: 0, level: 1 });
    expect(sim.jar[0]).toBe(1);
    expect(sim.energy[0]).toBe(ENERGY.start - JAR[0].cost * MILLI + JAR[1].regen);
    const ev2 = run(sim, 1, [[0, 0, 'jar']]);
    expect(ev2).toContainEqual({ t: 'denied', side: 0, kind: 'jar', why: 'energy' });
    sim.jar[0] = 4;
    sim.energy[0] = 300_000;
    expect(run(sim, 1, [[0, 0, 'jar']])).toContainEqual({ t: 'denied', side: 0, kind: 'jar', why: 'max' });
  });

  it('처치 현상금: 쓰러뜨린 쪽이 기운을 얻는다', () => {
    const sim = pvp();
    const t = place(sim, 0, 'tiger', 1000);
    const r = place(sim, 1, 'rat', 1020);
    r.hp = 1;
    sim.energy = [0, 0];
    const ev = until(sim, 40, (e) => e.t === 'death');
    expect(ev).toMatchObject({ t: 'death', side: 1, type: 'rat', by: 0 });
    expect(sim.energy[0]).toBeGreaterThanOrEqual(HERO.rat.bounty * MILLI);
    expect(sim.stats[0].tiger.kills).toBe(1);
    expect(t.hp).toBeGreaterThan(0);
  });
});

describe('소환', () => {
  it('비용 · 재사용 대기 · 쥐 3마리 · 같은 틱 두 번째는 대기로 무시', () => {
    const sim = pvp();
    const ev = run(sim, 1, [
      [0, 0, 'summon', 0],
      [0, 0, 'summon', 0],
    ]);
    expect(ev.filter((e) => e.t === 'spawn' && e.side === 0)).toHaveLength(3);
    expect(ev).toContainEqual({ t: 'denied', side: 0, kind: 'summon', slot: 0, why: 'cooldown' });
    expect(sim.energy[0]).toBe(ENERGY.start - HERO.rat.cost * MILLI + JAR[0].regen);
    expect(sim.cd[0][0]).toBe(HERO.rat.cd - 1);
    expect(sim.stats[0].rat.summons).toBe(1);
  });

  it('기운이 모자라면 무시 (소 55 > 50)', () => {
    const sim = pvp();
    expect(summonBlock(sim, 0, 1)).toBe('energy');
    expect(run(sim, 1, [[0, 0, 'summon', 1]])).toContainEqual({ t: 'denied', side: 0, kind: 'summon', slot: 1, why: 'energy' });
  });

  it(`필드 한도 ${FIELD_CAP}: 가득 차면 무시, 18 이면 쥐는 2마리만`, () => {
    const sim = pvp();
    for (let i = 0; i < FIELD_CAP - 2; i++) place(sim, 0, 'ox', 300);
    const ev = run(sim, 1, [[0, 0, 'summon', 0]]);
    expect(ev.filter((e) => e.t === 'spawn')).toHaveLength(2);
    sim.energy[0] = 100_000;
    sim.cd[0][2] = 0;
    expect(run(sim, 1, [[0, 0, 'summon', 2]])).toContainEqual({ t: 'denied', side: 0, kind: 'summon', slot: 2, why: 'cap' });
  });
});

describe('천둥 북', () => {
  it('게이지가 안 차면 무시, 차면 내 성 앞 600px 안 적에게 피해 · 밀어내기 · 기절', () => {
    const sim = pvp();
    expect(run(sim, 1, [[0, 0, 'drum']])).toContainEqual({ t: 'denied', side: 0, kind: 'drum', why: 'notready' });
    const near = place(sim, 1, 'tiger', 500);
    const far = place(sim, 1, 'tiger', 1500);
    sim.drum[0] = sim.drumMax[0];
    const ev = run(sim, 1, [[0, 0, 'drum']]);
    expect(ev).toContainEqual({ t: 'drum', side: 0, hits: 1 });
    expect(near.hp).toBe(HERO.tiger.hp - DRUM.dmg);
    expect(toPx(near.x)).toBeGreaterThanOrEqual(500 + DRUM.knock - 10);
    expect(near.stun).toBeGreaterThan(20);
    expect(far.hp).toBe(HERO.tiger.hp);
    expect(sim.drum[0]).toBe(1);
  });

  it(`게이지는 ${DRUM.ticks}틱(40초)`, () => {
    const sim = pvp();
    run(sim, DRUM.ticks - 1);
    expect(sim.drum[0]).toBe(DRUM.ticks - 1);
    run(sim, 1);
    expect(sim.drum[0]).toBe(DRUM.ticks);
  });
});

describe('땅 · 하늘', () => {
  it('근접(호랑이)은 하늘(닭)을 못 치고, 닭은 땅 유닛 위로 지나간다', () => {
    const sim = pvp();
    const t = place(sim, 0, 'tiger', 1000);
    const r = place(sim, 1, 'rooster', 1030);
    const ev = run(sim, 60);
    expect(hits(ev, r.id).filter((h) => h.from === t.id)).toHaveLength(0);
    expect(r.hp).toBe(r.maxHp);
    expect(toPx(r.x)).toBeLessThan(toPx(t.x));
  });

  it('용 광선 · 원숭이는 하늘을 맞힌다, 토끼 달떡은 못 맞힌다', () => {
    const sim = pvp(1, [D0, D1]);
    const rb = place(sim, 0, 'rabbit', 1000);
    const r1 = place(sim, 1, 'rooster', 1150);
    let ev = run(sim, 30);
    expect(hits(ev, r1.id).filter((h) => h.from === rb.id)).toHaveLength(0);
    const sim2 = pvp();
    place(sim2, 0, 'dragon', 1000);
    const r2 = place(sim2, 1, 'rooster', 1200);
    ev = run(sim2, 20);
    expect(hits(ev, r2.id).length).toBeGreaterThan(0);
  });
});

describe('성 화살', () => {
  it(`성 앞 ${CASTLE.arrowRange}px 안의 가장 가까운 적에게 ${CASTLE.arrowEvery}틱마다 ${CASTLE.arrowDmg}`, () => {
    const sim = pvp();
    const e = place(sim, 1, 'ox', CASTLE_FRONT_PX[0] + 300);
    const ev = run(sim, CASTLE.arrowEvery);
    const arrows = ev.filter((x) => x.t === 'hit' && x.kind === 'arrow' && x.id === e.id);
    expect(arrows).toHaveLength(1);
    expect(arrows[0]).toMatchObject({ dmg: CASTLE.arrowDmg, from: -1, side: 0 });
  });
});

describe('연장 · 판정', () => {
  it('3:00 에 연장 — 기운 2배, 성 피해 1.5배', () => {
    const sim = pvp();
    sim.tick = MATCH_TICKS - 1;
    expect(run(sim, 1)).toContainEqual({ t: 'overtime' });
    expect(sim.overtime).toBe(true);
    sim.energy[0] = 0;
    run(sim, 1);
    expect(sim.energy[0]).toBe(JAR[0].regen * 2);
    const pig = place(sim, 0, 'pig', CASTLE_FRONT_PX[1] - 30);
    pig.timer = 0;
    const ev = run(sim, 1);
    expect(ev).toContainEqual({ t: 'castle', side: 1, dmg: (HERO.pig.castleAtk! * 3) / 2, hp: CASTLE.hp - (HERO.pig.castleAtk! * 3) / 2, blocked: false });
  });

  it('4:00 에 성 남은 비율이 높은 쪽이 이긴다, 같으면 무승부', () => {
    const a = pvp();
    a.tick = END_TICKS - 1;
    a.overtime = true;
    a.castle = [1000, 1500];
    run(a, 1);
    expect(a.over).toBe(true);
    expect(a.winner).toBe(1);
    expect(a.endTick).toBe(END_TICKS);
    const b = pvp();
    b.tick = END_TICKS - 1;
    b.castle = [1234, 1234];
    run(b, 1);
    expect(b.winner).toBe(-1);
  });

  it('성이 0 이 되면 그 틱에 끝난다 (둘 다면 무승부)', () => {
    const sim = pvp();
    sim.castle[1] = 1;
    const pig = place(sim, 0, 'pig', CASTLE_FRONT_PX[1] - 30);
    pig.timer = 0;
    const ev = run(sim, 5);
    expect(ev.at(-1)).toEqual({ t: 'end', winner: 0 });
    expect(sim.endTick).toBe(0);
    const both = pvp();
    both.castle = [0, 0];
    run(both, 1);
    expect(both.winner).toBe(-1);
  });

  it('항복(quit): 그 편이 진다, 같은 틱 둘 다면 무승부', () => {
    const a = pvp();
    run(a, 10);
    run(a, 1, [[0, 1, 'quit']]);
    expect(a).toMatchObject({ over: true, winner: 0, quitBy: 1, endTick: 10 });
    const b = pvp();
    run(b, 1, [
      [0, 0, 'quit'],
      [0, 1, 'quit'],
    ]);
    expect(b).toMatchObject({ winner: -1, quitBy: -1 });
  });
});

describe('덱 · 설정', () => {
  it('덱은 서로 다른 영웅 6장', () => {
    expect(() => pvp(1, [['rat', 'rat', 'ox', 'tiger', 'rabbit', 'dragon'], D1])).toThrow('bad deck');
    expect(() => pvp(1, [['rat', 'ox'], D1])).toThrow('bad deck');
    expect(() => pvp(1, [['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'nope'], D1])).toThrow('bad deck');
  });

  it('대전은 레벨 · 강화를 무시한다', () => {
    const sim = createSim({ mode: 'pvp', seed: 1, decks: [D0, D1], levels: { tiger: 12 }, upgrades: { castle: 5, energy: 5 } });
    expect(sim.castleMax[0]).toBe(CASTLE.hp);
    expect(sim.energy[0]).toBe(ENERGY.start);
    expect(sim.lvPct[0].tiger).toBe(100);
    const s = createSim({ mode: 'solo', seed: 1, stage: '1-1', decks: [D0, []], levels: { tiger: 12 }, upgrades: { castle: 5, energy: 5, regen: 5, drum: 5 } });
    expect(s.castleMax[0]).toBe(Math.floor((CASTLE.hp * 125) / 100));
    expect(s.energy[0]).toBe(Math.floor((ENERGY.start * 125) / 100));
    expect(s.regenPct[0]).toBe(115);
    expect(s.drumMax[0]).toBe(Math.floor((DRUM.ticks * 85) / 100));
    expect(s.lvPct[0].tiger).toBe(144);
    expect(place(s, 0, 'tiger', 500).hp).toBe(Math.floor((HERO.tiger.hp * 144) / 100));
  });

  it('위치는 px × 16 정수', () => {
    const sim = pvp();
    const u = place(sim, 0, 'tiger', 777);
    expect(u.x).toBe(777 * SUB);
    run(sim, 10);
    expect(Number.isInteger(u.x)).toBe(true);
  });
});
