import { describe, expect, it } from 'vitest';
import { Lockstep, type LsMsg } from '../src/net/lockstep.ts';
import { END_TICKS, Rng, SiegeAi, createSim, hashState, replay, stepSim, type MatchConfig, type Side, type Sim } from '../src/rules.ts';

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
