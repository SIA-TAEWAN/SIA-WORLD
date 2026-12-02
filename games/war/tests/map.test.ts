import { describe, expect, it } from 'vitest';
import {
  ADJ, CAPITAL, MAP, MIRROR, RAIL_LINE, REGIONS, armiesAt, armiesOf, battleForces, createMap, decideRaid, firstSide, isRail, order, reachable,
  regionCount, resign, resolveBattle, resolveFort, resolveTrain, trainRoute, type MapState, type Side,
} from '../src/rules.ts';
import { why } from './helpers.ts';

/** 첫 턴에 청군이 먼저 하는 씨앗 / 홍군이 먼저 하는 씨앗 */
function seedFirst(side: Side): number {
  for (let s = 1; ; s++) if (createMap(s).first === side) return s;
}
const endTurn = (s: MapState) => order(s, (s.pending as { side: Side }).side, { t: 'end' });

describe('지도', () => {
  it('12지역 · 이웃은 서로 · 동서 거울 대칭 · 철도는 이웃끼리', () => {
    expect(REGIONS.length).toBe(12);
    for (const r of REGIONS) {
      for (const n of ADJ[r.id]) expect(ADJ[n]).toContain(r.id);
      const m = REGIONS[MIRROR[r.id]];
      expect(m.terrain).toBe(r.terrain);
      expect(ADJ[m.id].map((x) => MIRROR[x]).sort((a, b) => a - b)).toEqual([...ADJ[r.id]]);
    }
    for (let i = 1; i < RAIL_LINE.length; i++) expect(ADJ[RAIL_LINE[i]]).toContain(RAIL_LINE[i - 1]);
    expect(REGIONS.filter((r) => r.station).length).toBe(3);
    expect(REGIONS.filter((r) => r.fort && r.capital === undefined).length).toBe(4);
    expect(CAPITAL).toEqual([10, 1]);
  });

  it('처음: 청 5 · 홍 5 · 주인 없음 2, 부대 셋씩, 나중에 하는 쪽은 돈 · 병력을 더 받는다', () => {
    for (const first of [0, 1] as Side[]) {
      const s = createMap(seedFirst(first));
      expect(regionCount(s, 0)).toBe(5);
      expect(regionCount(s, 1)).toBe(5);
      expect(s.owner[5]).toBe(-1);
      expect(s.owner[6]).toBe(-1);
      expect(armiesOf(s, 0).length).toBeGreaterThanOrEqual(3);
      expect(s.pending).toEqual({ k: 'orders', side: first });
      expect(s.money[1 - first]).toBe(MAP.secondMoney);
      const second = (1 - first) as Side;
      const bonus = armiesAt(s, first === 0 ? 3 : 7, second)[0];
      expect(bonus.inf).toBe(MAP.baseForce.inf + MAP.secondForce.inf);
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

  it('보급 열차 · 새 부대 · 습격', () => {
    const s = createMap(seedFirst(0), { events: false });
    // 청군이 가운데 역(5)을 차지
    order(s, 0, { t: 'move', army: armiesAt(s, 7, 0)[0].id, to: 5 });
    endTurn(s);
    endTurn(s); // 홍 1턴
    // 2턴 홍군 먼저: 홍군 역 1개 → 5 (+ 처음 돈 5) = 10 → 새 부대
    expect(s.turn).toBe(2);
    expect(s.log.some((e) => e.k === 'buy' && e.side === 1)).toBe(true);
    expect(s.money[1]).toBe(0);
    // 홍군 부대를 철도 위 5 에 두면 청군 열차를 습격할 수 있다 — 여기서는 3(철도 위, 청군 열차 길 아님) 이라 습격 없음
    expect(trainRoute(s, 0)).toEqual([5, 7, 10]);
    const red = armiesAt(s, 3, 1)[0];
    order(s, 1, { t: 'move', army: red.id, to: 5 });
    resolveBattle(s, { attackerWon: true, att: red, def: { inf: 1, cav: 0, art: 0 } });
    endTurn(s);
    // 청군 차례: 청군 철도역은 10 뿐(5 를 잃음) → 열차 길 [10] → 습격 없음, 돈 5
    expect(s.pending.k).toBe('orders');
    expect(s.money[0]).toBe(5);
    // 홍군이 가운데 역(5)을 갖고 그 위에 청군 부대가 있으면 (테스트용으로 직접) → 2턴 홍군 보급 때 청군이 습격할지 고른다
    const s2 = createMap(seedFirst(1), { events: false });
    s2.owner[5] = 1;
    armiesAt(s2, 7, 0)[0].region = 5;
    while (s2.pending.k === 'orders' && s2.turn < 3) endTurn(s2);
    expect(s2.pending).toMatchObject({ k: 'raid', side: 0, victim: 1, amount: 10 });
    decideRaid(s2, true);
    expect(s2.pending.k).toBe('train');
    const before = s2.money[0];
    resolveTrain(s2, true);
    expect(s2.money[0]).toBe(before + 10);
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
