import { describe, expect, it } from 'vitest';
import { Lockstep, SIDE_INPUT_MAX, type LsMsg, type WireInput } from '../src/net/lockstep.ts';
import { END_TICKS, MAX_INPUTS, Rng, SiegeAi, createSim, hashState, replay, stepSim, type MatchConfig, type Side, type Sim } from '../src/rules.ts';

const CFG: MatchConfig = {
  mode: 'pvp',
  seed: 777,
  decks: [['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'], ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake']],
};

interface Peer { ls: Lockstep; sim: Sim; ai: SiegeAi; side: Side }

/** 두 기기를 흉내: 메시지가 늦거나(lag 틱) 빠져도(drop 확률) 같은 판이 되는지 */
function run(lag: number, drop: number, seed: number) {
  const rng = new Rng(seed);
  const peers: Peer[] = ([0, 1] as Side[]).map((side) => ({ ls: new Lockstep(side, 'm1', 0), sim: createSim(CFG), ai: new SiegeAi(side, 'normal', seed + side), side }));
  const wire: { at: number; to: number; msg: LsMsg }[] = [];
  let clock = 0;
  for (let guard = 0; guard < 40000 && !(peers[0].sim.over && peers[1].sim.over); guard++) {
    clock++;
    for (const p of peers) {
      if (p.sim.over) continue;
      // AI 는 '사람 손'처럼 그때그때 입력을 낸다 (틱은 락스텝이 정한다)
      for (const i of p.ai.think(p.sim)) p.ls.push(i[2], i[3]);
      if (rng.int(0, 3) === 0) {
        p.ls.advance(p.sim.tick);
        if (p.ls.ready(p.sim.tick)) stepSim(p.sim, p.ls.inputsAt(p.sim.tick));
      }
      if (clock % 2 === 0) {
        const m = p.ls.outgoing();
        if (rng.int(0, 99) >= drop * 100) wire.push({ at: clock + lag + rng.int(0, lag), to: 1 - p.side, msg: JSON.parse(JSON.stringify(m)) });
      }
    }
    for (let k = wire.length - 1; k >= 0; k--) {
      if (wire[k].at <= clock) {
        peers[wire[k].to].ls.receive(wire[k].msg, clock);
        wire.splice(k, 1);
      }
    }
  }
  return peers;
}

describe('락스텝', () => {
  it('지연 · 순서 바뀜 · 빠짐이 있어도 두 기기가 같은 판을 만든다', () => {
    for (const [lag, drop] of [[0, 0], [5, 0.2], [20, 0.4]] as const) {
      const [a, b] = run(lag, drop, 11 + lag);
      expect(a.sim.over && b.sim.over).toBe(true);
      expect(hashState(a.sim)).toBe(hashState(b.sim));
      const la = a.ls.log(a.sim.endTick);
      expect(la).toEqual(b.ls.log(b.sim.endTick));
      // 서버가 다시 돌리면 같은 결과
      const out = replay(CFG, la);
      expect(out.winner).toBe(a.sim.winner);
      expect(out.hash).toBe(hashState(a.sim));
    }
  });

  it('끊긴 상대는 상대가 아직 정하지 않은 첫 틱에 항복', () => {
    const a = new Lockstep(0, 'm', 0);
    const b = new Lockstep(1, 'm', 0);
    const sim = createSim(CFG);
    b.advance(0);
    a.receive(b.outgoing(), 0);
    a.advance(0);
    while (a.ready(sim.tick)) stepSim(sim, a.inputsAt(sim.tick));
    const at = a.forfeitPeer();
    expect(at).toBe(sim.tick);
    a.advance(sim.tick);
    while (!sim.over && a.ready(sim.tick)) stepSim(sim, a.inputsAt(sim.tick));
    expect(sim.over).toBe(true);
    expect(sim.winner).toBe(0);
    expect(replay(CFG, a.log(sim.endTick)).winner).toBe(0);
  });

  it('상대 입력 한도: 한 메시지 · 한 판에 SIDE_INPUT_MAX 넘게 보내면 받지 않고 overflow (서버 한도 MAX_INPUTS 를 넘기지 못한다)', () => {
    expect(SIDE_INPUT_MAX * 2 + 1).toBeLessThanOrEqual(MAX_INPUTS);
    const flood = (n: number, from: number): WireInput[] => Array.from({ length: n }, (_, k) => [from + (k % 50), 'j'] as WireInput);
    // 한 메시지에 너무 많다
    const a = new Lockstep(0, 'm', 0);
    expect(a.receive({ t: 'ls', m: 'm', f: 0, h: 60, a: 0, i: flood(SIDE_INPUT_MAX + 1, 0) }, 0)).toBe(false);
    expect(a.overflow).toBe(true);
    expect(a.theirH).toBe(0);
    // 여러 메시지로 나눠 한도를 넘긴다
    const b = new Lockstep(0, 'm', 0);
    let h = 0;
    for (let k = 0; k < 3; k++) {
      expect(b.receive({ t: 'ls', m: 'm', f: h, h: h + 50, a: 0, i: flood(SIDE_INPUT_MAX / 3 | 0, h) }, 0)).toBe(true);
      h += 50;
    }
    expect(b.overflow).toBe(false);
    expect(b.receive({ t: 'ls', m: 'm', f: h, h: h + 50, a: 0, i: flood(200, h) }, 0)).toBe(false);
    expect(b.overflow).toBe(true);
    expect(b.theirH).toBe(h);
    // 받은 것 + 내 것 + 끊긴 상대의 항복까지 서버 한도 안
    for (let k = 0; k < SIDE_INPUT_MAX + 50; k++) b.push('jar');
    b.push('quit');
    b.advance(0);
    b.forfeitPeer();
    const log = b.log(END_TICKS);
    expect(log.length).toBeLessThanOrEqual(MAX_INPUTS);
    expect(log.filter((x) => x[1] === 0).length).toBe(SIDE_INPUT_MAX);
    expect(() => replay(CFG, log)).not.toThrow();
  });

  it('끊김 시간은 상대의 끝이 늘어날 때만 다시 센다 — 끝을 늘리지 않는 ls · 해시로는 붙잡아 둘 수 없다', () => {
    const a = new Lockstep(0, 'm', 1000);
    expect(a.lastProgress).toBe(1000);
    a.receive({ t: 'ls', m: 'm', f: 0, h: 10, a: 0, i: [] }, 2000);
    expect(a.lastProgress).toBe(2000);
    // 같은 끝을 되풀이 · 사이가 빠진 메시지 · 해시: 나아간 것이 없다
    a.receive({ t: 'ls', m: 'm', f: 0, h: 10, a: 0, i: [] }, 9000);
    a.receive({ t: 'ls', m: 'm', f: 50, h: 90, a: 0, i: [] }, 9500);
    a.receiveHash({ t: 'h', m: 'm', k: 100, v: 1 });
    expect(a.lastProgress).toBe(2000);
    expect(a.waitingPeer(10)).toBe(true);
    expect(a.waitingPeer(9)).toBe(false);
    a.progress(12000);
    expect(a.lastProgress).toBe(12000);
    a.receive({ t: 'ls', m: 'm', f: 10, h: 11, a: 0, i: [] }, 13000);
    expect(a.lastProgress).toBe(13000);
  });

  it('자리를 비운 기기는 상대를 끊긴 것으로 치지 않고 스스로 진다 (두 기기 모두 같은 편이 이긴 기록)', () => {
    const a = new Lockstep(0, 'm', 0);
    const b = new Lockstep(1, 'm', 0);
    const simA = createSim(CFG);
    const simB = createSim(CFG);
    // 20틱쯤 같이 간다
    for (let k = 0; k < 20; k++) {
      a.advance(simA.tick);
      b.advance(simB.tick);
      a.receive(b.outgoing(), 0);
      b.receive(a.outgoing(), 0);
      if (a.ready(simA.tick)) stepSim(simA, a.inputsAt(simA.tick));
      if (b.ready(simB.tick)) stepSim(simB, b.inputsAt(simB.tick));
    }
    // b 가 화면을 가렸다: a 는 30초 뒤 b 를 항복 처리하고 이긴다
    a.forfeitPeer();
    for (let k = 0; k < 200 && !simA.over; k++) {
      a.advance(simA.tick);
      if (a.ready(simA.tick)) stepSim(simA, a.inputsAt(simA.tick));
    }
    expect(simA.over && simA.winner === 0).toBe(true);
    // b 가 돌아왔다: a 를 항복 처리하지 않고 내가 진다 (a 의 메시지는 더 오지 않는다)
    b.push('jar');
    const at = b.concede();
    expect(b.quitting).toBe(true);
    for (let k = 0; k < 200 && !simB.over; k++) {
      b.advance(simB.tick);
      if (b.ready(simB.tick)) stepSim(simB, b.inputsAt(simB.tick));
    }
    expect(simB.over).toBe(true);
    expect(simB.endTick).toBe(at);
    expect(simB.winner).toBe(0);
    expect(replay(CFG, a.log(simA.endTick)).winner).toBe(0);
    expect(replay(CFG, b.log(simB.endTick)).winner).toBe(0);
    // 다시 불러도 항복은 하나
    b.concede();
    expect(b.log(END_TICKS).filter((x) => x[2] === 'quit').length).toBe(1);
  });

  it('4:00 시간 끝 판: 마지막 틱(END_TICKS)에 넣은 입력은 기록에서 빠져 replay 가 거절하지 않는다', () => {
    const a = new Lockstep(0, 'm', 0);
    const sim = createSim(CFG);
    // 상대는 아무것도 안 하고 끝까지 정해 둔 것으로
    a.receive({ t: 'ls', m: 'm', f: 0, h: END_TICKS + 20, a: 0, i: [] }, 0);
    while (!sim.over) {
      // 마지막 몇 틱에 누른 입력은 tick + delay = END_TICKS 이상에 들어간다
      if (sim.tick === END_TICKS - a.delay) a.push('jar');
      a.advance(sim.tick);
      stepSim(sim, a.inputsAt(sim.tick));
    }
    expect(sim.endTick).toBe(END_TICKS);
    const log = a.log(sim.endTick);
    expect(log.every((x) => x[0] < END_TICKS)).toBe(true);
    expect(() => replay(CFG, log)).not.toThrow();
  });

  it('해시가 어긋나면 desync', () => {
    const a = new Lockstep(0, 'm', 0);
    a.myHashAt(100, 5);
    a.receiveHash({ t: 'h', m: 'm', k: 100, v: 6 });
    expect(a.desync).toBe(100);
    const b = new Lockstep(0, 'm', 0);
    b.receiveHash({ t: 'h', m: 'other', k: 100, v: 6 });
    b.myHashAt(100, 5);
    expect(b.desync).toBe(-1);
  });
});

describe('빠른 대전 짝짓기', async () => {
  const { pairUp } = await import('../src/net/room.ts');
  const { SIEGE_RULES } = await import('../src/rules.ts');
  const m = (id: string, rating: number, at: number, w = 0) => ({ id, name: id, rating, at, w, rules: SIEGE_RULES });
  it('먼저 온 사람부터, 허용 범위 안에서 점수가 가장 가까운 사람', () => {
    const list = [m('a', 1000, 1), m('b', 1300, 2), m('c', 1100, 3), m('d', 1020, 4)];
    const pairs = pairUp(list).map(([x, y]) => [x.id, y.id]);
    expect(pairs).toEqual([['a', 'd']]);
    // 순서가 달라도 같은 짝 (모든 기기가 같은 답)
    expect(pairUp([...list].reverse()).map(([x, y]) => [x.id, y.id])).toEqual(pairs);
  });
  it('기다리면 범위가 넓어진다', () => {
    expect(pairUp([m('a', 1000, 1), m('b', 1350, 2)])).toEqual([]);
    expect(pairUp([m('a', 1000, 1, 1), m('b', 1350, 2)]).length).toBe(1);
    expect(pairUp([m('a', 1000, 1, 2), m('b', 2000, 2)]).length).toBe(1);
  });
});

describe('대기실 상대 값 정리 (cleanMeta)', async () => {
  const { cleanMeta, isFullDeck } = await import('../src/net/room.ts');
  const { createSim } = await import('../src/rules.ts');
  type Meta = Parameters<typeof cleanMeta>[0];
  const full = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'];
  const meta = (deck: unknown, ready: unknown = true) => ({ id: 'p', name: '상대', deck, ready, at: 1, rating: 1000, rules: 1 }) as unknown as Meta;
  it('6명 · 겹침 없는 덱이면 준비 그대로', () => {
    const m = cleanMeta(meta(full.slice()));
    expect(m.ready).toBe(true);
    expect(m.deck).toEqual(full);
    // 이 덱으로는 판이 열린다
    expect(() => createSim({ mode: 'pvp', seed: 1, decks: [full, m.deck] })).not.toThrow();
  });
  it('덜 찬 · 겹친 · 모르는 영웅 · 배열 아닌 덱이면 준비 안 됨 (createSim 이 bad deck 을 던질 덱)', () => {
    for (const deck of [full.slice(0, 5), ['rat', 'rat', 'ox', 'tiger', 'rabbit', 'dragon'], [...full.slice(0, 5), 'nope'], 'rat', null]) {
      const m = cleanMeta(meta(deck));
      expect(m.ready).toBe(false);
      expect(isFullDeck(m.deck)).toBe(false);
    }
    expect(() => createSim({ mode: 'pvp', seed: 1, decks: [full, ['rat', 'rat', 'ox', 'tiger', 'rabbit', 'dragon']] })).toThrow();
  });
  it('이름 · 숫자 칸 모양 맞추기', () => {
    const m = cleanMeta({ id: 'p', name: 123, deck: full, ready: 'yes', at: 'x', rating: '1234.7', rules: null } as unknown as Meta);
    expect(m).toMatchObject({ name: '123', ready: true, at: 0, rating: 1234, rules: 0 });
  });
});
