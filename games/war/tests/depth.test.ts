import { describe, expect, it } from 'vitest';
import {
  BUY, Duel, FACTION_MAP, MAP, MapAi, SEASON_NAME, Solo, VerifyError, WAR_RULES, aiMapGame, armiesAt, armiesOf, armyCount, buySpots, createBattle, createMap,
  decideRaid, linked, mixSeed, nextTrain, order, orderAct, raidSpot, reachable, replayDuel, replaySolo, resolveBattle, seasonOf, shipTargets,
  supplyAmount, verifySolo, type DuelAct, type MapState, type Side, type SoloAct,
} from '../src/rules.ts';
import { autoplay, why } from './helpers.ts';

function seedFirst(side: Side): number {
  for (let s = 1; ; s++) if (createMap(s).first === side) return s;
}
/** 지금 차례 끝 (습격 고르기는 보내 준다) */
function endTurn(s: MapState): void {
  if (s.pending.k === 'raid') decideRaid(s, false);
  else order(s, (s.pending as { side: Side }).side, { t: 'end' });
}
/** turn 턴의 side 명령 차례까지 넘긴다 */
function goTo(s: MapState, turn: number, side: Side): void {
  for (let i = 0; i < 100 && !(s.turn === turn && s.pending.k === 'orders' && s.pending.side === side); i++) endTurn(s);
  expect([s.turn, s.pending]).toEqual([turn, { k: 'orders', side }]);
}

describe('계절', () => {
  it('한 턴 = 계절 하나 (1턴 봄)', () => {
    expect([1, 2, 3, 4, 5, 8, 12].map(seasonOf)).toEqual([0, 1, 2, 3, 0, 3, 3]);
    expect(SEASON_NAME[seasonOf(4)]).toBe('겨울');
  });

  it('겨울: 산 지역에 못 들어가고 철도 두 칸도 없다', () => {
    const s = createMap(seedFirst(0), { events: false });
    const cap = armiesAt(s, 10, 0)[0];
    expect(reachable(s, cap).map(([t]) => t).sort((a, b) => a - b)).toEqual([5, 7, 8, 9, 11]);
    goTo(s, 4, 0);
    expect(reachable(s, cap).map(([t]) => t).sort((a, b) => a - b)).toEqual([8, 9, 11]);
    const fort = armiesAt(s, 8, 0)[0];
    expect(why(() => order(s, 0, { t: 'move', army: fort.id, to: 7 }))).toBe('bad move');
  });

  it('봄: 강 지역 전투는 다리가 약하다 (bridgeHp → 전투 설정 → 전투)', () => {
    for (const [turn, want] of [[1, MAP.springBridge], [2, undefined]] as const) {
      const g = new Solo({ seed: seedFirst(0), difficulty: 'normal', side: 0, events: false });
      const s = g.s;
      while (s.turn < turn) {
        const w = g.waiting!;
        g.act(w.k === 'raid' ? ['r', 0] : w.k === 'battle' ? ['b', 0] : w.k === 'orders' ? ['e'] : [w.k === 'fort' ? 'f' : 't', '']);
      }
      if (armiesAt(s, 4, 1).length === 0) continue; // AI 가 강 요새를 비웠다
      // 청군 부대를 가운데 숲(6)에 두고 홍군 강 요새(4)를 친다
      const a = armiesAt(s, 8, 0)[0];
      a.region = 6;
      s.owner[6] = 0;
      g.act(['m', a.id, 4]);
      expect(s.pending).toMatchObject({ k: 'battle', region: 4, terrain: 'river' });
      expect((s.pending as { bridgeHp?: number }).bridgeHp).toBe(want);
      const cfg = g.battleConfig();
      expect(cfg.bridgeHp).toBe(want);
      expect(createBattle(cfg).bridge).toBe(want ?? 3);
    }
  });

  it('가을: 보급에 수확이 더 온다', () => {
    const s = createMap(seedFirst(0), { events: false });
    expect(supplyAmount(s, 0, 3) - supplyAmount(s, 0, 2)).toBe(MAP.harvest);
    goTo(s, 3, 1);
    const sup = s.log.filter((e) => e.k === 'supply' && e.side === 0);
    expect(sup.map((e) => (e as { amount: number }).amount)).toEqual([4, 4, 4 + MAP.harvest]);
  });
});

describe('진영 특성 · 보급선', () => {
  it('청군 산업 = 철도역마다 +, 홍군 기마 = 처음 부대마다 기병 +', () => {
    const s = createMap(1, { events: false });
    expect(supplyAmount(s, 0, 2)).toBe(MAP.moneyPerStation + FACTION_MAP.stationBonus[0]);
    s.owner[5] = 0;
    expect(supplyAmount(s, 0, 2)).toBe(2 * (MAP.moneyPerStation + FACTION_MAP.stationBonus[0]));
    expect(supplyAmount(s, 1, 2)).toBe(Math.max(0, MAP.moneyPerStation - FACTION_MAP.supplyCut[1]));
    for (const a of armiesOf(s, 1)) expect(a.cav).toBe(MAP.baseForce.cav + FACTION_MAP.startCav[1]);
  });

  it('보급선: 수도에서 내 땅으로 이어진 곳만, 끊긴 부대는 겨울 차례 처음에 병사를 잃는다 (0명이면 사라짐)', () => {
    const s = createMap(seedFirst(0), { events: false });
    expect(linked(s, 0).map((v, i) => (v ? i : -1)).filter((i) => i >= 0)).toEqual([7, 8, 9, 10, 11, 15, 16]);
    // 청군 부대 둘을 홍군 땅 너머 서북 숲(0)에 둔다 (테스트용으로 직접): 하나는 1명
    const far = armiesAt(s, 7, 0)[0];
    far.region = 0;
    s.owner[0] = 0;
    const tiny = armiesAt(s, 8, 0)[0];
    Object.assign(tiny, { region: 0, inf: 1, cav: 0, art: 0 });
    expect(linked(s, 0)[0]).toBe(false);
    const inf = far.inf;
    goTo(s, 3, 1);
    expect(far.inf).toBe(inf); // 겨울 전에는 그대로
    goTo(s, 4, 0);
    expect(far.inf).toBe(inf - MAP.winterLoss);
    expect(s.armies.includes(tiny)).toBe(false);
    expect(s.log.filter((e) => e.k === 'winter').length).toBe(2);
    // 이어진 부대는 그대로
    expect(armiesAt(s, 10, 0)[0].inf).toBe(MAP.baseForce.inf);
  });
});

describe('모병', () => {
  it('수도 · 이어진 철도역에서 돈으로 산다 (있는 부대에 더하거나 새 부대)', () => {
    const s = createMap(seedFirst(0), { events: false });
    s.money[0] = 40;
    expect(buySpots(s, 0)).toEqual([10]);
    const cap = armiesAt(s, 10, 0)[0];
    order(s, 0, { t: 'buy', region: 10, kind: 0 });
    expect([cap.inf, s.money[0]]).toEqual([MAP.baseForce.inf + 2, 40 - BUY[0].cost]);
    order(s, 0, { t: 'buy', region: 10, kind: 1 });
    order(s, 0, { t: 'buy', region: 10, kind: 2 });
    expect([cap.cav, cap.art]).toEqual([MAP.baseForce.cav + 1, MAP.baseForce.art + 1]);
    const n = armiesOf(s, 0).length;
    order(s, 0, { t: 'buy', region: 10, kind: 3 });
    expect(armiesOf(s, 0).length).toBe(n + 1);
    expect(s.money[0]).toBe(40 - BUY[0].cost - BUY[1].cost - BUY[2].cost - BUY[3].cost);
    expect(s.log.filter((e) => e.k === 'buy').map((e) => (e as { kind: number }).kind)).toEqual([0, 1, 2, 3]);
    // 철도역이 아닌 곳 · 못 가진 역 · 돈 없음 · 틀린 종류
    expect(why(() => order(s, 0, { t: 'buy', region: 8, kind: 0 }))).toBe('bad buy');
    expect(why(() => order(s, 0, { t: 'buy', region: 5, kind: 0 }))).toBe('bad buy');
    s.money[0] = BUY[0].cost - 1;
    expect(why(() => order(s, 0, { t: 'buy', region: 10, kind: 0 }))).toBe('bad buy');
    s.money[0] = 50;
    expect(why(() => order(s, 0, { t: 'buy', region: 10, kind: 7 as 0 }))).toBe('bad buy');
    // 가운데 역을 차지하면 거기서도
    order(s, 0, { t: 'move', army: armiesAt(s, 7, 0)[0].id, to: 5 });
    expect(buySpots(s, 0)).toEqual([5, 10]);
    order(s, 0, { t: 'buy', region: 5, kind: 1 });
  });

  it('부대 수가 꽉 차면 그곳 부대에 최대 병력까지만', () => {
    const s = createMap(seedFirst(0), { events: false });
    s.money[0] = 200;
    while (armyCount(s, 0) < MAP.maxArmies) order(s, 0, { t: 'buy', region: 10, kind: 3 });
    expect(why(() => order(s, 0, { t: 'buy', region: 10, kind: 3 }))).toBeNull(); // 수도 부대에 더한다
    const hosts = armiesAt(s, 10, 0);
    for (let i = 0; i < 40; i++) {
      try { order(s, 0, { t: 'buy', region: 10, kind: 2 }); } catch { break; }
    }
    for (const h of hosts) expect(h.art).toBeLessThanOrEqual(MAP.cap.art);
    expect(hosts.every((h) => h.art === MAP.cap.art)).toBe(true);
  });

  it('보급이 끊긴 철도역에서는 못 산다', () => {
    const s = createMap(seedFirst(0), { events: false });
    s.money[0] = 20;
    s.owner[5] = 0;
    s.owner[7] = 1; // 수도 → 가운데 역 길이 끊김 (8 → 6 도 홍군 땅이 아니면 끊김)
    expect(linked(s, 0)[5]).toBe(false);
    expect(buySpots(s, 0)).toEqual([10]);
    expect(why(() => order(s, 0, { t: 'buy', region: 5, kind: 0 }))).toBe('bad buy');
  });
});

describe('배', () => {
  it('내 바닷가 → 다른 바닷가: 이번 이동을 쓰고 다음 내 차례 처음에 내린다 (빈 곳은 차지)', () => {
    const s = createMap(seedFirst(0), { events: false });
    const a = armiesAt(s, 10, 0)[0];
    order(s, 0, { t: 'move', army: a.id, to: 11 });
    expect(shipTargets(s, a)).toEqual([]); // 이미 움직임
    goTo(s, 2, 0);
    expect(shipTargets(s, a)).toEqual([0, 2, 9, 12, 16]);
    order(s, 0, { t: 'ship', army: a.id, to: 2 });
    expect(s.armies.includes(a)).toBe(false);
    expect(s.sea.map((x) => [x.id, x.to])).toEqual([[a.id, 2]]);
    expect(armyCount(s, 0)).toBe(3);
    expect(why(() => order(s, 0, { t: 'ship', army: armiesAt(s, 8, 0)[0].id, to: 2 }))).toBe('bad ship'); // 바닷가가 아님
    goTo(s, 3, 0);
    expect(s.sea.length).toBe(0);
    const landed = s.armies.find((x) => x.id === a.id)!;
    expect([landed.region, landed.moved, s.owner[2]]).toEqual([2, false, 0]);
    expect(s.log.some((e) => e.k === 'land' && e.region === 2)).toBe(true);
  });

  it('적 부대가 있는 바닷가에 내리면 그 부대가 공격하는 전투, 끝나면 차례 처음을 이어 간다', () => {
    const s = createMap(seedFirst(0), { events: false });
    const a = armiesAt(s, 10, 0)[0];
    order(s, 0, { t: 'move', army: a.id, to: 11 });
    // 2턴 홍군(먼저)이 서남 들(2)에 부대를 둔다
    goTo(s, 2, 1);
    const red = armiesAt(s, 1, 1)[0];
    order(s, 1, { t: 'move', army: red.id, to: 2 });
    endTurn(s);
    order(s, 0, { t: 'ship', army: a.id, to: 2 });
    endTurn(s);
    // 3턴 청군 먼저: 차례 처음에 내리며 전투
    expect(s.pending).toMatchObject({ k: 'battle', side: 0, army: a.id, region: 2, from: 11, landing: true, def: [red.id] });
    const supplied = s.log.filter((e) => e.k === 'supply' && e.side === 0).length;
    resolveBattle(s, { attackerWon: false, att: { inf: 2, cav: 0, art: 0 }, def: { inf: 3, cav: 0, art: 0 } });
    // 진 부대는 떠난 바닷가로, 그리고 보급 · 명령으로
    expect(s.armies.find((x) => x.id === a.id)!.region).toBe(11);
    expect(s.log.filter((e) => e.k === 'supply' && e.side === 0).length).toBe(supplied + 1);
    expect(s.pending).toEqual({ k: 'orders', side: 0 });
  });
});

describe('열차 시간표 · 매복', () => {
  it('다음 적 열차: 이번 턴 / 다음 턴', () => {
    const s = createMap(seedFirst(0), { events: false });
    // 1턴 청군(먼저) 차례: 홍군 열차는 이번 턴, 청군 열차는 다음 턴
    expect(nextTrain(s, 1)).toMatchObject({ turns: 0, turn: 1, route: [1] });
    expect(nextTrain(s, 0)).toMatchObject({ turns: 1, turn: 2 });
    endTurn(s);
    expect(nextTrain(s, 1)).toMatchObject({ turns: 1, turn: 2 });
    goTo(s, MAP.turns, 0); // 12턴은 홍군 먼저
    expect(nextTrain(s, 1)).toBeNull(); // 마지막 턴에 이미 지나감
    expect(nextTrain(s, 0)).toBeNull();
  });

  it('열차 길 위가 먼저, 없으면 열차 길 옆(매복)에서 습격', () => {
    const s = createMap(seedFirst(1), { events: false });
    s.owner[5] = 1;
    // 홍군 열차 길 [1, 3, 5]: 가운데 숲(6)은 5 의 이웃 → 매복
    const blue = armiesAt(s, 8, 0)[0];
    blue.region = 6;
    s.owner[6] = 0;
    const other = armiesAt(s, 7, 0)[0];
    other.region = 9;
    expect(raidSpot(s, 1)).toBe(6);
    other.region = 7; // 7 도 5 의 이웃 — 거울 대칭 번호가 작아 먼저
    expect(raidSpot(s, 1)).toBe(7);
    other.region = 5;
    expect(raidSpot(s, 1)).toBe(5); // 길 위가 먼저
    other.region = 9;
    while (s.pending.k === 'orders') endTurn(s);
    expect(s.pending).toMatchObject({ k: 'raid', side: 0, victim: 1, region: 6 });
    // 철도역이 수도뿐이면 열차가 달리지 않아 매복도 없다
    const t = createMap(seedFirst(1), { events: false });
    armiesAt(t, 7, 0)[0].region = 3;
    expect(raidSpot(t, 1)).toBeNull();
  });
});

describe('AI · 기록', () => {
  it('규칙 6: 어려움 AI 는 가운데가 막히면 북쪽 산길로 돌아가고, 광산을 차지하러 간다', () => {
    const s = createMap(seedFirst(1), { events: false });
    s.money = [0, 0];
    const mine = armiesOf(s, 1);
    const go = mine.find((a) => a.region === 3)!;
    // 홍군 부대는 수도(1, 지키느라 안 움직임) · 서쪽 고개(3), 청군은 아주 센 부대로 가운데 역(5) · 서쪽 강(4)을 막는다
    s.armies = s.armies.filter((a) => a === go || a.region === 1 || a.side === 0);
    const big = { inf: 16, cav: 8, art: 4 };
    Object.assign(armiesAt(s, 7, 0)[0], { region: 5, ...big });
    Object.assign(armiesAt(s, 8, 0)[0], { region: 4, ...big });
    const o = new MapAi(1, 'hard', 1).nextOrder(s);
    expect(o).toEqual({ t: 'move', army: go.id, to: 13 });
    expect(new MapAi(1, 'hard', 1, { gen: 1 }).nextOrder(s)).toEqual({ t: 'move', army: go.id, to: 13 });
    // 보통은 그런 판단 없이 멈춘다 (예전 AI) — 사람 같은 AI(판본 2)는 힘이 크게 밀리니 수도 쪽으로 모인다
    expect(new MapAi(1, 'normal', 1, { gen: 1 }).nextOrder(s)).toEqual({ t: 'end' });
    const n2 = new MapAi(1, 'normal', 1);
    expect(n2.nextOrder(s)).toEqual({ t: 'move', army: go.id, to: 1 });
    expect(n2.mood).toBe('regroup');
    // 서북 고원(13)에 오면 바로 옆 광산(14)을 차지하러 간다
    order(s, 1, { t: 'move', army: go.id, to: 13 });
    go.moved = false;
    expect(new MapAi(1, 'normal', 1, { gen: 1 }).nextOrder(s)).toEqual({ t: 'move', army: go.id, to: 14 });
  });

  it('AI 끼리 한 판은 끝나고, 모병 · 배를 쓴다', () => {
    let buys = 0;
    let sails = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = aiMapGame(seed, ['hard', 'hard']);
      expect(s.winner).not.toBeNull();
      buys += s.log.filter((e) => e.k === 'buy').length;
      sails += s.log.filter((e) => e.k === 'sail').length;
    }
    expect(buys).toBeGreaterThan(40);
    expect(sails).toBeGreaterThan(0);
  });

  it('어려움 AI 는 부대 수가 꽉 차면 적 구성에 맞서 병종을 산다 (포병 많은 적 → 기병, 기병 많은 적 → 보병)', () => {
    for (const [enemy, want] of [[{ inf: 2, cav: 1, art: 4 }, 1], [{ inf: 2, cav: 8, art: 0 }, 0]] as const) {
      const s = createMap(seedFirst(0), { events: false });
      s.money[0] = 3;
      for (let i = armyCount(s, 0); i < MAP.maxArmies; i++) s.armies.push({ id: 100 + i, side: 0, region: 9, moved: false, inf: 1, cav: 0, art: 0 });
      for (const a of armiesOf(s, 1)) Object.assign(a, enemy);
      const o = new MapAi(0, 'hard', 5).nextOrder(s);
      expect(o).toEqual({ t: 'buy', region: 10, kind: want });
    }
  });

  it('혼자 하기: 모병 · 배 기록(p · h)도 다시 돌리면 같은 결과, 틀린 모병은 거절', () => {
    let p = 0;
    let h = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const setup = { seed, difficulty: 'hard' as const, side: (seed % 2) as Side };
      const { acts, result } = autoplay(setup, { battles: 'auto', actions: false });
      p += acts.filter((a) => a[0] === 'p').length;
      h += acts.filter((a) => a[0] === 'h').length;
      expect(verifySolo(setup, { rules: WAR_RULES, log: JSON.parse(JSON.stringify(acts)) })).toEqual(result);
    }
    expect(p).toBeGreaterThan(0);
    expect(h).toBeGreaterThan(0);
    const g = new Solo({ seed: seedFirst(0), difficulty: 'normal', side: 0 });
    for (const bad of [['p', 8, 0], ['p', 10, 4], ['p', 10], ['h', 1, 2], ['h', 99, 0]] as unknown as SoloAct[]) {
      expect(() => g.act(bad)).toThrow(VerifyError);
    }
    g.act(['p', 10, 0]);
    expect(replaySolo(g.setup, g.acts).why).toBe('resign');
  });

  it('1:1: 모병 · 배 기록도 다시 돌려진다', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const d = new Duel({ seed });
      const ais = [new MapAi(0, 'hard', mixSeed(seed, 1)), new MapAi(1, 'normal', mixSeed(seed, 2))];
      for (let i = 0; i < 4000 && !d.over; i++) {
        const p = d.pending;
        let a: DuelAct;
        if (p.k === 'orders') a = orderAct(ais[p.side].nextOrder(d.s));
        else if (p.k === 'raid') a = ['r', 0];
        else if (p.k === 'battle') a = ['b', 0];
        else a = [p.k === 'fort' ? 'f' : 't', ''];
        d.act(a);
      }
      expect(d.over).toBe(true);
      expect(d.acts.some((a) => a[0] === 'p')).toBe(true);
      expect(replayDuel({ seed }, JSON.parse(JSON.stringify(d.acts)))).toEqual(d.result());
    }
  });
});
