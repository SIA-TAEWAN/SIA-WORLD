import { describe, expect, it } from 'vitest';
import {
  ADJ, CAPITAL, FACTION_MAP, MAP, MIRROR, RAIL_LINE, REGIONS, armiesAt, armiesOf, battleForces, createMap, decideRaid, firstSide, isRail, order, reachable,
  regionCount, resign, resolveBattle, supplyAmount, resolveFort, resolveTrain, trainRoute, type MapState, type Side,
} from '../src/rules.ts';
import { why } from './helpers.ts';

/** 첫 턴에 청군이 먼저 하는 씨앗 / 홍군이 먼저 하는 씨앗 */
function seedFirst(side: Side): number {
  for (let s = 1; ; s++) if (createMap(s).first === side) return s;
}
const endTurn = (s: MapState) => order(s, (s.pending as { side: Side }).side, { t: 'end' });

describe('지도', () => {
  it('17지역 · 이웃은 서로 · 동서 거울 대칭 · 철도는 이웃끼리', () => {
    expect(REGIONS.length).toBe(17);
    expect(MIRROR.length).toBe(17);
    for (const r of REGIONS) {
      for (const n of ADJ[r.id]) expect(ADJ[n]).toContain(r.id);
      const m = REGIONS[MIRROR[r.id]];
      expect(m.terrain).toBe(r.terrain);
      expect(!!m.coast).toBe(!!r.coast);
      expect(!!m.mine).toBe(!!r.mine);
      expect(m.owner0).toBe(r.owner0 < 0 ? -1 : 1 - r.owner0);
      expect(ADJ[m.id].map((x) => MIRROR[x]).sort((a, b) => a - b)).toEqual([...ADJ[r.id]]);
    }
    for (let i = 1; i < RAIL_LINE.length; i++) expect(ADJ[RAIL_LINE[i]]).toContain(RAIL_LINE[i - 1]);
    expect(REGIONS.filter((r) => r.station).length).toBe(3);
    expect(REGIONS.filter((r) => r.fort && r.capital === undefined).length).toBe(4);
    expect(CAPITAL).toEqual([10, 1]);
    // 규칙 6: 북쪽 줄 (철도 없음) · 광산 하나 · 바닷가 여섯
    expect(REGIONS.filter((r) => r.mine).map((r) => r.id)).toEqual([14]);
    expect(REGIONS.filter((r) => r.coast).map((r) => r.id)).toEqual([0, 2, 9, 11, 12, 16]);
    for (const r of [12, 13, 14, 15, 16]) expect(RAIL_LINE).not.toContain(r);
    expect(ADJ[14]).toEqual([5, 13, 15]);
    expect(ADJ[13]).toEqual([3, 12, 14]);
  });

  it('규칙 6: 광산 주인은 보급 때 💰 더 (청군 산업은 광산에도 +), 겨울에는 북쪽 산(13 · 14 · 15)에 못 간다', () => {
    const s = createMap(seedFirst(0), { events: false });
    const base1 = supplyAmount(s, 1, 2);
    s.owner[14] = 1;
    expect(supplyAmount(s, 1, 2)).toBe(base1 + MAP.mineMoney + FACTION_MAP.stationBonus[1]);
    s.owner[14] = 0;
    expect(supplyAmount(s, 0, 2) - supplyAmount(s, 1, 2)).toBe(MAP.mineMoney + FACTION_MAP.stationBonus[0] + FACTION_MAP.stationBonus[0]);
    const a = armiesAt(s, 7, 0)[0];
    expect(reachable(s, a).map(([t]) => t)).toContain(15);
    s.turn = 4; // 겨울
    expect(reachable(s, a).map(([t]) => t)).not.toContain(15);
    a.region = 16;
    s.turn = 1;
    expect(reachable(s, a).map(([t]) => t).sort((x, y) => x - y)).toEqual([9, 15]);
    s.turn = 4;
    expect(reachable(s, a).map(([t]) => t)).toEqual([9]);
  });

  it('처음: 청 7 · 홍 7 · 주인 없음 3, 부대 셋씩, 나중에 하는 쪽은 돈 · 병력을 더 받는다', () => {
    for (const first of [0, 1] as Side[]) {
      const s = createMap(seedFirst(first));
      expect(regionCount(s, 0)).toBe(7);
      expect(regionCount(s, 1)).toBe(7);
      expect(s.owner[5]).toBe(-1);
      expect(s.owner[6]).toBe(-1);
      expect(s.owner[14]).toBe(-1);
      expect(armiesOf(s, 0).length).toBeGreaterThanOrEqual(3);
      expect(s.pending).toEqual({ k: 'orders', side: first });
      expect(s.money[1 - first]).toBe(MAP.startMoney + FACTION_MAP.startMoney[1 - first] + MAP.secondMoney);
      const second = (1 - first) as Side;
      const bonus = armiesAt(s, first === 0 ? 3 : 7, second)[0];
      expect(bonus.inf).toBe(MAP.baseForce.inf + MAP.secondForce.inf);
      // 홍군 기마: 처음 부대마다 기병을 더
      expect(armiesOf(s, 1).every((a) => a.cav >= MAP.baseForce.cav + FACTION_MAP.startCav[1])).toBe(true);
      expect(armiesAt(s, 10, 0)[0].cav).toBe(MAP.baseForce.cav + FACTION_MAP.startCav[0]);
    }
  });

  it('차례: 홀수 턴은 first 먼저, 짝수 턴은 반대, 12턴 끝에 지역 수로 끝', () => {
    const s = createMap(seedFirst(0), { events: false });
    const seen: string[] = [];
    while (s.winner === null) {
      if (s.pending.k === 'raid') decideRaid(s, false);
      else {
        seen.push(`${s.turn}${(s.pending as { side: Side }).side}`);
        endTurn(s);
      }
    }
    expect(seen.slice(0, 6)).toEqual(['10', '11', '21', '20', '30', '31']);
    expect(seen.length).toBe(24);
    expect(s.why).toBe('regions');
    expect(firstSide(s, 2)).toBe(1);
  });

  it('이동: 이웃 한 칸, 철도는 내 땅을 지나 두 칸, 한 턴에 한 번', () => {
    const s = createMap(seedFirst(0), { events: false });
    const cap = armiesAt(s, 10, 0)[0];
    const to = reachable(s, cap).map(([t]) => t).sort((a, b) => a - b);
    expect(to).toEqual([5, 7, 8, 9, 11]); // 5 = 철도 10 → 7 → 5
    expect(why(() => order(s, 0, { t: 'move', army: cap.id, to: 3 }))).toBe('bad move');
    expect(why(() => order(s, 1, { t: 'end' }))).toBe('not your turn');
    order(s, 0, { t: 'move', army: cap.id, to: 5 });
    expect(cap.region).toBe(5);
    expect(s.owner[5]).toBe(0);
    expect(why(() => order(s, 0, { t: 'move', army: cap.id, to: 6 }))).toBe('bad move');
    expect(isRail(7, 5)).toBe(true);
    expect(isRail(7, 8)).toBe(false);
  });

  it('합치기 · 나누기 (최대 병력 · 부대 수를 지킨다)', () => {
    const s = createMap(seedFirst(0), { events: false });
    const a = armiesAt(s, 10, 0)[0];
    order(s, 0, { t: 'split', army: a.id, f: { inf: 2, cav: 1, art: 0 } });
    const parts = armiesAt(s, 10, 0);
    expect(parts.map((x) => [x.inf, x.cav, x.art])).toEqual([[4, 2, 1], [2, 1, 0]]);
    expect(why(() => order(s, 0, { t: 'split', army: a.id, f: { inf: 4, cav: 2, art: 1 } }))).toBe('bad split');
    expect(why(() => order(s, 0, { t: 'split', army: a.id, f: { inf: 9, cav: 0, art: 0 } }))).toBe('bad split');
    order(s, 0, { t: 'merge', a: parts[0].id, b: parts[1].id });
    expect(armiesAt(s, 10, 0).map((x) => [x.inf, x.cav, x.art])).toEqual([[6, 3, 1]]);
    const other = armiesAt(s, 8, 0)[0];
    expect(why(() => order(s, 0, { t: 'merge', a: a.id, b: other.id }))).toBe('bad merge');
  });

  it('적 부대가 있는 곳 = 전투, 이기면 차지 · 진 쪽은 물러남', () => {
    const s = createMap(seedFirst(0), { events: false });
    const a = armiesAt(s, 7, 0)[0];
    order(s, 0, { t: 'move', army: a.id, to: 5 });
    endTurn(s);
    const red = armiesAt(s, 3, 1)[0];
    order(s, 1, { t: 'move', army: red.id, to: 5 });
    expect(s.pending).toMatchObject({ k: 'battle', side: 1, region: 5, from: 3, def: [a.id], terrain: 'field' });
    const [att, def] = battleForces(s);
    expect(att.inf).toBe(red.inf);
    expect(def).toEqual({ inf: 6, cav: 3, art: 1 });
    resolveBattle(s, { attackerWon: true, att: { inf: 5, cav: 2, art: 1 }, def: { inf: 2, cav: 1, art: 0 } });
    expect(s.owner[5]).toBe(1);
    expect(red.region).toBe(5);
    expect([red.inf, red.cav, red.art]).toEqual([5, 2, 1]);
    // 청군 생존자는 수도 쪽(7)으로
    const back = armiesAt(s, 7, 0);
    expect(back.length).toBe(1);
    expect([back[0].inf, back[0].cav, back[0].art]).toEqual([2, 1, 0]);
    expect(s.pending).toEqual({ k: 'orders', side: 1 });
  });

  it('공격이 지면 공격 부대는 남은 병력으로 제자리', () => {
    const s = createMap(seedFirst(1), { events: false });
    const red = armiesAt(s, 4, 1)[0];
    order(s, 1, { t: 'move', army: red.id, to: 6 });
    endTurn(s);
    const blue = armiesAt(s, 8, 0)[0];
    order(s, 0, { t: 'move', army: blue.id, to: 6 });
    resolveBattle(s, { attackerWon: false, att: { inf: 1, cav: 0, art: 0 }, def: { inf: 3, cav: 3, art: 1 } });
    expect(blue.region).toBe(8);
    expect([blue.inf, blue.cav, blue.art]).toEqual([1, 0, 0]);
    expect(s.owner[6]).toBe(1);
    expect(blue.moved).toBe(true);
  });

  it('빈 적 요새 = 요새 공격: 성공하면 차지, 실패하면 보병 2명을 잃고 제자리', () => {
    const s = createMap(seedFirst(0), { events: false });
    const a = armiesAt(s, 7, 0)[0];
    order(s, 0, { t: 'move', army: a.id, to: 5 });
    endTurn(s);
    // 홍군 3 의 부대를 비킨다
    const red = armiesAt(s, 3, 1)[0];
    order(s, 1, { t: 'move', army: red.id, to: 0 });
    endTurn(s);
    if (s.pending.k === 'raid') decideRaid(s, false);
    order(s, 1, { t: 'end' });
    order(s, 0, { t: 'move', army: a.id, to: 3 });
    expect(s.pending).toMatchObject({ k: 'fort', side: 0, region: 3, from: 5 });
    const inf = a.inf;
    resolveFort(s, false);
    expect(a.region).toBe(5);
    expect(a.inf).toBe(inf - MAP.fortFailInf);
    expect(s.owner[3]).toBe(1);
  });

  it('적 수도를 차지하면 이긴다 · 항복', () => {
    const s = createMap(seedFirst(0), { events: false });
    // 홍군 수도를 비우고 청군 부대를 옆에 둔다 (테스트용으로 직접)
    s.armies = s.armies.filter((a) => a.region !== 1);
    const a = armiesAt(s, 10, 0)[0];
    a.region = 3;
    s.owner[3] = 0;
    order(s, 0, { t: 'move', army: a.id, to: 1 });
    expect(s.pending.k).toBe('fort');
    resolveFort(s, true);
    expect(s.winner).toBe(0);
    expect(s.why).toBe('capital');
    expect(s.pending).toEqual({ k: 'over' });
    const t = createMap(3);
    resign(t, 0);
    expect([t.winner, t.why]).toEqual([1, 'resign']);
  });

  it('적 부대를 모두 없애면 이긴다', () => {
    const s = createMap(seedFirst(0), { events: false });
    s.armies = s.armies.filter((a) => a.side === 0 || a.region === 3);
    const a = armiesAt(s, 7, 0)[0];
    a.region = 5;
    order(s, 0, { t: 'move', army: a.id, to: 3 });
    resolveBattle(s, { attackerWon: true, att: a, def: { inf: 0, cav: 0, art: 0 } });
    expect([s.winner, s.why]).toEqual([0, 'wipe']);
  });

  it('보급 열차: 매 차례 철도역마다 돈 (청군 산업 +), 적 부대가 열차 길 위에 있으면 습격', () => {
    const s = createMap(seedFirst(0), { events: false });
    // 1턴 청군 먼저: 철도역 1개 (수도) → 3 + 산업 1
    expect(s.log.find((e) => e.k === 'supply')).toEqual({ k: 'supply', side: 0, amount: MAP.moneyPerStation + FACTION_MAP.stationBonus[0] });
    expect(s.money[0]).toBe(MAP.startMoney + 4);
    endTurn(s);
    expect(s.money[1]).toBe(MAP.startMoney + FACTION_MAP.startMoney[1] + MAP.moneyPerStation - FACTION_MAP.supplyCut[1]);
    expect(trainRoute(s, 0)).toEqual([10]);
    // 홍군이 가운데 역(5)을 갖고 그 위에 청군 부대가 있으면 (테스트용으로 직접) → 홍군 다음 보급 때 청군이 습격할지 고른다
    const s2 = createMap(seedFirst(1), { events: false });
    s2.owner[5] = 1;
    armiesAt(s2, 7, 0)[0].region = 5;
    expect(trainRoute(s2, 1)).toEqual([1, 3, 5]);
    while (s2.pending.k === 'orders') endTurn(s2);
    expect(s2.pending).toMatchObject({ k: 'raid', side: 0, victim: 1, amount: 6, region: 5 });
    decideRaid(s2, true);
    expect(s2.pending.k).toBe('train');
    const before = s2.money[0];
    resolveTrain(s2, true);
    expect(s2.money[0]).toBe(before + 6);
    expect(s2.pending).toEqual({ k: 'orders', side: 1 });
  });

  it('배 지원군: 켜면 바닷가 지역에 보병이 온다 (같은 씨앗이면 같은 곳)', () => {
    let seen = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const a = createMap(seed);
      const b = createMap(seed);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      for (let i = 0; i < 8 && a.winner === null; i++) {
        if (a.pending.k === 'raid') decideRaid(a, false);
        else endTurn(a);
      }
      const ships = a.log.filter((e) => e.k === 'ship');
      seen += ships.length;
      for (const e of ships) if (e.k === 'ship') expect(REGIONS[e.region].coast).toBe(true);
      const off = createMap(seed, { events: false });
      for (let i = 0; i < 8; i++) {
        if (off.pending.k === 'raid') decideRaid(off, false);
        else endTurn(off);
      }
      expect(off.log.some((e) => e.k === 'ship')).toBe(false);
    }
    expect(seen).toBeGreaterThan(5);
  });
});
