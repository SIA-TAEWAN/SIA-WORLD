import { afterEach, describe, expect, it, vi } from 'vitest';
import { Match } from '../src/game/match';
import { applyTurn, replayRoom, type SeatIn } from '../src/game/replay';
import type { Room } from '../src/net/backend';
import { OnlineGame } from '../src/net/online';
import { gameOf } from '../src/net/trust';
import { linkedRoom, roomOf } from './linked';
import { NetScene } from './netScene';

/** 초보 모드에서 사람이 쏠 때와 AI 가 쏠 때 결과가 다른 힘 (유도는 사람이 쏜 것에만 걸린다) */
function bentPower(m: Match): number {
  const after = (power: number, ai: 'normal' | null) => {
    const x = Match.fromSnapshot(m.snapshot());
    x.cur.ai = ai;
    x.fire({ angle: x.cur.angle, facing: x.cur.facing, power, weapon: 0, itemSlot: null });
    return x.stateHash();
  };
  for (let power = 20; power <= 100; power++) if (after(power, null) !== after(power, 'normal')) return power;
  throw new Error('유도가 걸리는 힘이 없다');
}

/** 이어진 기기들이 진짜 규칙으로 두는 한 판 */
function playNet(ids: string[], seed: number, more: Partial<Room> = {}) {
  const r: Room = { ...roomOf(ids, seed), ...more };
  const link = linkedRoom(ids);
  const open = (id: string) => {
    const net = new OnlineGame(link.session(id), r, id, link.status(id));
    const kicked = vi.fn();
    const over = vi.fn();
    net.whenKicked(kicked);
    net.whenOver(over);
    return { net, kicked, over };
  };
  type D = ReturnType<typeof open> & { scene: NetScene };
  const all = new Map<string, D>(ids.map((id) => {
    const d = open(id);
    return [id, { ...d, scene: new NetScene(d.net, r) }];
  }));
  const timer = setInterval(() => all.forEach((d) => d.scene.step(0.1)), 100);
  const pass = (s: number) => vi.advanceTimersByTimeAsync(s * 1000);
  const n = {
    link,
    d: (id: string) => all.get(id)!,
    pass,
    /** 이렇게 될 때까지 (0.1초씩) */
    async until(ok: () => boolean, max = 600) {
      for (let i = 0; i < max * 10; i++) {
        if (ok()) return;
        await pass(0.1);
      }
      throw new Error('기다려도 그렇게 되지 않는다');
    },
    turn: (id: string, turn: number, phase?: string) => n.until(() => all.get(id)!.scene.match.turn === turn && (!phase || all.get(id)!.scene.phase === phase)),
    vis(id: string, hidden: boolean) {
      all.get(id)!.scene.hidden = hidden;
      (all.get(id)!.net as unknown as { onVisibility(h: boolean): void }).onVisibility(hidden);
    },
    /** 잠든다: 화면도 타이머도 멈추고, 그동안 온 말은 쌓인다 (소켓은 살아 있다) */
    sleep(id: string) {
      const d = all.get(id)!;
      d.scene.hidden = true;
      Object.assign(d.net, { tick: () => undefined });
      link.hold(id);
    },
    /** 깨어난다: 쌓인 말을 먼저 듣거나(first), 타이머가 먼저 돌고 쌓인 말은 late 초 뒤에 들린다 */
    async wake(id: string, first = true, late = 0) {
      const d = all.get(id)!;
      d.scene.hidden = false;
      delete (d.net as unknown as { tick?: unknown }).tick;
      if (first) link.release(id);
      await pass(0);
      (d.net as unknown as { tick(): void }).tick();
      if (first) return;
      await pass(late);
      link.release(id);
    },
    /** 새로고침하고 다시 들어온다 */
    async reload(id: string) {
      all.get(id)!.net.dispose();
      const d = open(id);
      const got = d.net.resume(5000);
      await pass(0.1);
      const reply = await got;
      if (typeof reply === 'string') throw new Error(reply);
      all.set(id, { ...d, scene: new NetScene(d.net, r, reply) });
    },
    log: (id: string) => all.get(id)!.scene.fullLog(),
    /** turn 턴에 쏜 힘 (쏘지 않고 넘어갔으면 null) */
    shot: (id: string, turn: number) => n.log(id)![turn - 1].input?.power ?? null,
    /** 몇 턴 더 두어 보면 모두 같은 판을 두고 있다 */
    async agree(...who: string[]) {
      const on = who.length ? who : ids;
      const scenes = on.map((id) => all.get(id)!.scene);
      const to = Math.max(...scenes.map((s) => s.match.turn)) + 3;
      await n.until(() => scenes.every((s) => s.match.turn === to && s.phase === 'fly'));
      for (const s of scenes) expect([s.match.stateHash(), s.fullLog()]).toEqual([scenes[0].match.stateHash(), scenes[0].fullLog()]);
      for (const id of on) expect([all.get(id)!.kicked.mock.calls, all.get(id)!.over.mock.calls]).toEqual([[], []]);
    },
    /** 모두 끝까지 갔고, 저마다 올릴 기록과 서버가 다시 돌린 결과가 같다 */
    async finish(...who: string[]) {
      const on = who.length ? who : ids;
      await n.until(() => on.every((id) => all.get(id)!.scene.phase === 'over'), 3600);
      const logs = on.map((id) => n.log(id));
      for (const l of logs) expect(l).toEqual(logs[0]);
      const v = replayRoom({ seed, map: r.map, mode: r.mode ?? 'normal', wind: 'slow', players: r.players as unknown as SeatIn[] }, logs[0]);
      for (const id of on) expect(all.get(id)!.scene.match.winner).toBe(v.winner);
      return logs[0]!;
    },
    dispose() {
      clearInterval(timer);
      all.forEach((d) => d.net.dispose());
    },
  };
  return n;
}

describe('이어진 기기들이 진짜 규칙으로 두는 한 판', () => {
  let n: ReturnType<typeof playNet> | null = null;
  /** 씨앗 3: a 가 홀수 턴, b 가 짝수 턴을 둔다 */
  const start = (ids = ['a', 'b'], seed = 3, more: Partial<Room> = {}) => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    n?.dispose();
    return (n = playNet(ids, seed, more));
  };
  afterEach(() => {
    n?.dispose();
    n = null;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('아무 일 없으면 다시 맞출 것도 없이 같은 판을 끝낸다', async () => {
    const n = start();
    expect((await n.finish()).length).toBe(36);
    expect([n.d('a').scene.loads, n.d('b').scene.loads, n.d('a').net.desyncs + n.d('b').net.desyncs]).toEqual([0, 0, 0]);
  });

  describe('비웠다 돌아와도 같은 판을 이어 간다', () => {
    /** 5턴은 a, 6턴은 b 의 차례다: 두 기기가 저마다 내 차례와 남의 차례에 자리를 비운다 */
    const cases = ['a', 'b'].flatMap((who) => [5, 6].map((turn) => [who, turn] as const));

    it.each(cases)('화면을 가렸다: %s · %i턴', async (who, turn) => {
      for (const s of [6, 50]) {
        const n = start();
        await n.turn('a', turn, turn === 5 ? 'aim' : 'remote');
        n.vis(who, true);
        await n.pass(s);
        n.vis(who, false);
        await n.agree();
      }
    });

    it.each(cases)('연결이 끊겼다: %s · %i턴', async (who, turn) => {
      const n = start();
      await n.turn('a', turn, turn === 5 ? 'aim' : 'remote');
      n.link.cut(who);
      await n.pass(12);
      n.link.heal(who);
      await n.agree();
    });

    it.each(cases)('새로고침했다: %s · %i턴', async (who, turn) => {
      const n = start();
      await n.turn('a', turn, turn === 5 ? 'aim' : 'remote');
      await n.reload(who);
      await n.agree();
      // 아는 것이 없던 기기도 처음부터의 기록을 갖춰 결과를 올릴 수 있다
      expect(n.log(who)!.length).toBeGreaterThan(turn);
    });

    it('둘이 같은 때에 끊겼다 돌아왔다', async () => {
      const n = start();
      await n.turn('a', 5, 'aim');
      n.link.cut('a', 'b');
      await n.pass(12);
      n.link.heal('a', 'b');
      await n.agree();
    });

    it.each([['a', 5], ['b', 6]] as const)('끊긴 줄 모르고 쏘았다: 상대가 아직 기다리고 있으면 그 한 발을 다시 보낸다 (%s · %i턴)', async (who, turn) => {
      const n = start();
      await n.turn(who, turn, 'aim');
      n.link.net.unaware.add(who);
      n.link.cut(who);
      await n.pass(10);
      expect(n.shot(who, turn)).not.toBeNull();
      n.link.heal(who);
      await n.agree();
      expect(n.shot('a', turn)).not.toBeNull();
    });

    it('끊긴 줄 모르고 쏘았다: 상대가 이미 넘겼으면 없던 일이 된다 (닿지 않은 것이므로 여러 번이어도 받아들인다)', async () => {
      const n = start();
      n.link.net.unaware.add('b');
      n.d('b').scene.auto = 25;
      for (const turn of [6, 8, 10]) {
        await n.turn('b', turn, 'aim');
        await n.pass(20);
        n.link.cut('b');
        await n.pass(18);
        expect(n.shot('b', turn)).not.toBeNull();
        n.link.heal('b');
        await n.pass(1);
        expect(n.shot('b', turn)).toBeNull();
      }
      await n.agree();
    });

    it('30초 넘게 끊겨 AI 가 넘겨받았으면 나간다', async () => {
      for (const who of ['a', 'b']) {
        const n = start();
        await n.turn('a', 5, 'aim');
        n.link.cut(who);
        await n.pass(33);
        n.link.heal(who);
        await n.pass(3);
        expect(n.d(who).kicked).toHaveBeenCalledTimes(1);
      }
    });

    it.each([
      ['쌓인 말을 먼저 듣고', true, 0, false],
      ['타이머가 먼저 돌고', false, 0, false],
      ['통신이 늦게 살아나 쌓인 말을 4초 뒤에 듣고', false, 4, false],
      ['하나만 바로 듣고 나머지는 4초 뒤에 듣고', false, 4, true],
    ] as const)('기기가 잠들었다 깨어났다: %s, 그 사이 넘어간 내 차례를 바로 따른다', async (_, first, late, one) => {
      const n = start();
      await n.turn('b', 5, 'remote');
      n.sleep('b');
      // a 가 5턴을 쏘고, b 의 6턴을 넘긴다
      await n.pass(45);
      if (one) setTimeout(() => n.link.devs.get('b')!.msgFns.forEach((f) => f({ g: 1, t: 'sync', turn: 5, hash: 'x', from: 'zz' })), 100);
      await n.wake('b', first, late);
      await n.pass(1);
      expect([n.d('b').net.frozen(), n.shot('b', 5) !== null, n.shot('b', 6)]).toEqual([false, true, null]);
      if (!late) expect(n.d('b').scene.match.turn).toBe(n.d('a').scene.match.turn);
      await n.agree();
    });

    it('다시 맞출 만큼은 아닌 짧은 잠에서 깨어, 통신이 조금 늦게 살아나 쌓인 말을 들어도, 상대가 제때 넘긴 내 차례를 바로 따른다', async () => {
      const n = start();
      n.vis('a', true);
      await n.pass(3);
      n.vis('a', false);
      await n.turn('a', 6, 'remote');
      expect(n.d('b').net.isHost()).toBe(true);
      n.d('a').scene.auto = null;
      n.sleep('a');
      // b 는 곧 쏘았고, a 의 7턴이 시작된 지 오래다
      await n.pass(8);
      await n.wake('a', false, 2);
      await n.turn('b', 7, 'fly');
      await n.pass(0.2);
      expect([n.d('a').scene.phase, n.log('a')]).toEqual(['fly', n.log('b')]);
      expect(n.link.devs.get('a')!.sent.filter((m) => m.t === 'snapreq').length).toBe(1);
      n.d('a').scene.auto = 2;
      await n.agree();
    });

    describe('잠든 사이에 상대가 물어본 말이 쌓여 있어도, 상대도 지금 돌아온 것으로 보고 혼자 이어 가지 않는다', () => {
      it.each([[true, false], [false, false], [false, true]])('내 차례가 넘어가기를 기다리다 물어본 것 (쌓인 말 먼저 %s · 전에 같은 때에 돌아온 적 %s)', async (first, before) => {
        const n = start();
        if (before) {
          await n.turn('a', 3, 'aim');
          n.link.cut('a', 'b');
          await n.pass(3);
          n.link.heal('a', 'b');
          await n.turn('a', 4);
        }
        n.d('a').scene.auto = null;
        await n.turn('a', 5, 'aim');
        n.sleep('a');
        await n.pass(38);
        expect(n.link.devs.get('b')!.sent.filter((m) => m.t === 'snapreq').length).toBeGreaterThan(0);
        n.d('a').scene.auto = 2;
        await n.wake('a', first);
        await n.pass(1);
        // b 가 답했고, 이제 기준 기기가 된 b 가 a 의 차례를 넘겼다
        expect([n.d('a').net.isHost(), n.d('b').net.isHost()]).toEqual([false, true]);
        await n.agree();
        expect(n.shot('a', 5)).toBeNull();
      });

      it.each([true, false])('끊겼다 돌아와 물어보고 혼자 이어 간 것 (쌓인 말 먼저 %s)', async (first) => {
        const n = start();
        n.d('b').scene.auto = 12;
        await n.turn('a', 6, 'remote');
        n.sleep('a');
        n.link.cut('b');
        await n.pass(3);
        n.link.heal('b');
        await n.turn('b', 7);
        await n.pass(4);
        await n.wake('a', first);
        await n.pass(1);
        expect(n.shot('a', 6)).not.toBeNull();
        expect([n.d('a').net.isHost(), n.d('b').net.isHost()]).toEqual([false, true]);
        await n.agree();
      });
    });

    it('잠든 사이 AI 가 넘겨받았으면, 깨어나며 쌓인 말을 듣고 한참 뒤에야 다시 이어졌어도 나간다', async () => {
      const n = start();
      await n.turn('b', 5, 'remote');
      n.sleep('b');
      await n.pass(3);
      // 소켓이 죽었지만 b 는 모른다
      n.link.net.unaware.add('b');
      n.link.cut('b');
      await n.pass(60);
      await n.wake('b');
      await n.pass(12);
      n.link.heal('b');
      await n.pass(3);
      expect(n.d('b').kicked).toHaveBeenCalledTimes(1);
    });

    it('잠든 사이에 둔 것을 다 들은 기기에게도, 화면을 가린 상대가 답한다 (혼자 이어 가면 넘어간 내 차례를 다시 둔다)', async () => {
      const n = start();
      await n.turn('a', 6, 'remote');
      n.sleep('a');
      // b 가 6턴을 쏘고, a 의 7턴을 대신 넘기고, 8턴을 쏜 뒤 화면을 가린다
      await n.turn('b', 9, 'remote');
      n.vis('b', true);
      await n.pass(5);
      await n.wake('a');
      await n.pass(1);
      expect([n.d('a').net.frozen(), n.d('a').scene.match.turn, n.shot('a', 7)]).toEqual([false, 9, null]);
      n.vis('b', false);
      await n.agree();
    });

    it('화면을 가린 상대가 답해도, 다 본 턴으로 돌아가지 않는다: 두던 차례와 남은 시간이 그대로다', async () => {
      const n = start();
      await n.turn('b', 5, 'remote');
      n.vis('b', true);
      const a = n.d('a').scene;
      await n.turn('a', 9, 'aim');
      a.auto = null;
      a.walk(5);
      await n.pass(10);
      const { x } = a.match.cur;
      const { timeLeft } = a;
      n.vis('a', true);
      await n.pass(40);
      n.vis('a', false);
      await n.pass(1);
      expect([n.d('a').net.frozen(), a.loads, a.match.turn, a.phase, a.match.cur.x]).toEqual([false, 0, 9, 'aim', x]);
      expect(timeLeft - a.timeLeft).toBeLessThan(1.5);
      expect([n.d('a').net.isHost(), n.link.devs.get('a')!.asked]).toEqual([true, 1]);
      a.auto = 2;
      n.vis('b', false);
      await n.agree();
    });

    it('화면을 가린 상대가 내가 못 들은 한 발을 알고 있으면, 그것만 받아 이어 간다', async () => {
      const n = start();
      n.link.net.lose = (m, to) => m.t === 'turn' && to === 'a' && (m.r as { turn: number }).turn === 6;
      await n.turn('b', 6, 'fly');
      n.vis('b', true);
      n.vis('a', true);
      await n.pass(5);
      expect(n.d('a').scene.match.turn).toBe(6);
      n.vis('a', false);
      await n.pass(0.1);
      expect([n.d('a').scene.loads, n.shot('a', 6)]).toEqual([0, n.shot('b', 6)]);
      n.vis('b', false);
      await n.agree();
    });

    it('화면을 가린 상대에게 다음 차례를 받으면, 상대가 가려 둔 시간은 내 시간에서 빠지지 않는다', async () => {
      const n = start();
      await n.turn('a', 6, 'remote');
      n.sleep('a');
      // b 가 6턴을 쏘고, a 의 7턴을 넘기고, 8턴을 쏘았다. a 의 9턴이 시작되고 5초 뒤에 화면을 가린다
      await n.turn('b', 9, 'remote');
      await n.pass(5);
      n.vis('b', true);
      await n.pass(60);
      n.d('a').scene.auto = null;
      await n.wake('a');
      await n.pass(0.1);
      expect([n.d('a').scene.match.turn, n.d('a').scene.phase]).toEqual([9, 'aim']);
      expect(n.d('a').scene.timeLeft).toBeGreaterThan(20);
      n.d('a').scene.auto = 15;
      n.vis('b', false);
      await n.agree();
    });

    it('상대의 한 발이 날아가는 사이에 돌아와 처음부터 다시 보아도, 상대가 제때 넘긴 내 차례를 바로 따른다', async () => {
      const n = start();
      for (const id of ['a', 'b']) n.d(id).scene.fly = 8;
      n.d('a').scene.auto = null;
      n.link.net.lose = (m, to) => m.t === 'turn' && to === 'a' && (m.r as { turn: number }).turn === 6;
      await n.turn('a', 6, 'remote');
      n.vis('a', true);
      await n.turn('b', 6, 'fly');
      await n.pass(7);
      n.vis('a', false);
      await n.turn('b', 7, 'fly');
      await n.pass(0.2);
      expect([n.d('a').scene.phase, n.log('a')]).toEqual(['fly', n.log('b')]);
      n.d('a').scene.auto = 2;
      await n.agree();
    });

    it('둘이 같은 때에 끊겼다 돌아와 내가 이어 간 뒤에도, 상대가 제때 넘긴 내 차례를 바로 따른다', async () => {
      const n = start();
      n.d('a').scene.auto = null;
      await n.turn('a', 5, 'aim');
      await n.pass(15);
      n.link.cut('a', 'b');
      await n.pass(8);
      n.link.heal('a', 'b');
      await n.until(() => !n.d('a').net.frozen() && !n.d('b').net.frozen());
      expect([n.d('a').net.isHost(), n.d('a').scene.loads, n.d('b').scene.loads]).toEqual([true, 0, 1]);
      // 이어 간 a 가 곧 화면을 가린다: b 가 기준 기기가 되어 남은 시간이 지나면 넘긴다
      n.vis('a', true);
      await n.turn('b', 5, 'fly');
      await n.pass(0.2);
      expect(n.log('a')).toEqual(n.log('b'));
      n.vis('a', false);
      n.d('a').scene.auto = 2;
      await n.agree();
      expect(n.shot('a', 5)).toBeNull();
    });

    it('상대의 한 발이 날아가는 사이에 둘 다 끊겼고 내가 먼저 돌아와 혼자 이어 간 뒤에도, 상대가 제때 넘긴 내 차례를 바로 따른다', async () => {
      const n = start();
      for (const id of ['a', 'b']) n.d(id).scene.fly = 14;
      n.d('a').scene.auto = null;
      await n.turn('a', 6, 'fly');
      await n.pass(13);
      n.link.cut('a', 'b');
      await n.pass(6);
      n.link.heal('a');
      await n.turn('a', 7, 'aim');
      await n.pass(5);
      n.link.heal('b');
      await n.pass(1);
      expect([n.d('a').net.isHost(), n.d('a').scene.loads, n.d('b').scene.loads]).toEqual([true, 0, 1]);
      n.vis('a', true);
      await n.turn('b', 7, 'fly');
      await n.pass(0.2);
      expect(n.log('a')).toEqual(n.log('b'));
      n.vis('a', false);
      n.d('a').scene.auto = 2;
      await n.agree();
      expect(n.shot('a', 7)).toBeNull();
    });

    it('내 한 발이 날아가는 사이에 잠들었다 깨어나 혼자 이어 가면, 다음 턴은 이제야 시작된 것이다 (상대를 곧바로 다그치지 않는다)', async () => {
      const n = start();
      n.d('a').scene.auto = 28;
      await n.turn('a', 5, 'fly');
      await n.pass(1);
      n.sleep('a');
      // b 는 접속해 있지만 아무 말도 하지 않는다
      n.link.devs.get('b')!.msgFns.clear();
      n.d('b').scene.hidden = true;
      await n.pass(40);
      await n.wake('a');
      await n.turn('a', 6, 'remote');
      const asks = () => n.link.devs.get('a')!.sent.filter((m) => m.t === 'snapreq').length;
      const before = asks();
      await n.pass(25);
      expect([n.d('a').scene.match.turn, asks()]).toEqual([6, before]);
    });

    it('셋이서: 받은 기록을 보여 주던 중에 가렸다 돌아왔는데, 그 턴이 다른 기기에서는 이미 넘어가 있었으면 그 답을 따른다', async () => {
      // 씨앗 1: 4턴은 c 의 차례다. c 가 막판에 쏜 것이 b 에게만 닿고, a(기준 기기)는 그 턴을 넘긴다
      const n = start(['a', 'b', 'c'], 1);
      await n.turn('b', 4, 'remote');
      n.d('b').scene.act = 3;
      n.d('c').scene.auto = 29;
      n.link.net.lose = (m, to) => m.t === 'turn' && (m.r as { turn: number }).turn === 4 && ((m.r as { from: string }).from === 'c' ? to === 'a' : true);
      await n.turn('c', 4, 'fly');
      n.vis('c', true);
      await n.pass(1);
      expect([n.d('b').scene.phase, n.log('b')!.length]).toEqual(['remote', 3]);
      n.vis('b', true);
      await n.turn('a', 4, 'fly');
      expect(n.shot('a', 4)).toBeNull();
      n.vis('a', true);
      n.link.net.lose = () => false;
      await n.pass(5);
      n.d('b').scene.act = 0;
      n.vis('b', false);
      await n.pass(2);
      // 보여 주던 한 발을 마저 돌리지 않고, 답대로 넘어간 턴을 바로 따른다
      expect([n.log('b')!.length, n.shot('b', 4)]).toEqual([4, null]);
      n.vis('a', false);
      n.vis('c', false);
      await n.agree();
      for (const id of ['a', 'b', 'c']) expect(n.shot(id, 4)).toBeNull();
    });

    it('셋이서: 남의 탱크를 AI 가 넘겨받았다는 말을 놓쳤어도, 그 탱크의 턴을 다시 불러오지 않고 따라간다', async () => {
      const n = start(['a', 'b', 'c'], 1);
      n.d('c').scene.auto = null;
      n.link.net.lose = (m, to) => m.t === 'takeover' && to === 'b';
      await n.turn('a', 4, 'remote');
      n.link.cut('c');
      await n.agree('a', 'b');
      expect([n.log('a')![3].ai, n.d('a').scene.loads, n.d('b').scene.loads]).toEqual([1, 0, 0]);
    });

    it('걷다가 화면을 잠깐 가렸다: 상대가 앞서 본 걸음까지만 넣고 넘겨도 그대로 따른다', async () => {
      const n = start();
      n.d('b').scene.auto = null;
      await n.turn('b', 6, 'aim');
      n.d('b').scene.walk(5);
      await n.pass(0.5);
      n.vis('b', true);
      await n.pass(3);
      n.vis('b', false);
      await n.pass(1);
      // 그 턴의 처음부터 다시 한다. 제 시간에 넘긴 것은 닿지 않는다
      expect([n.d('b').scene.phase, n.d('b').scene.aimed]).toEqual(['aim', [2, 4, 6, 6]]);
      n.link.net.lose = (m) => m.t === 'turn' && (m.r as { turn: number; from: string }).turn === 6 && (m.r as { from: string }).from === 'b';
      await n.turn('a', 7);
      expect(n.log('a')![5]).toMatchObject({ runs: [5], input: null });
      n.d('b').scene.auto = 2;
      await n.agree();
    });

    it('끝을 놓쳤으면 끝까지 본 기기에게 받는다', async () => {
      for (const who of ['a', 'b']) {
        const n = start();
        await n.turn(who, 36);
        n.link.cut(who);
        await n.pass(10);
        n.link.heal(who);
        expect((await n.finish()).length).toBe(36);
      }
    });

    it('셋이서: 끊긴 줄 모르고 남의 탱크를 AI 로 넘긴 기기는, 돌아오면 그 목록을 버린다 (그 사람이 거절되지 않게)', async () => {
      const n = start(['a', 'b', 'c'], 6);
      await n.turn('a', 4);
      n.link.cut('c');
      await n.pass(12);
      n.link.net.unaware.add('a');
      n.link.cut('a');
      await n.pass(2);
      n.link.heal('c');
      await n.pass(20);
      expect(n.link.devs.get('a')!.sent.filter((m) => m.t === 'takeover')).toMatchObject([{ id: 'c' }]);
      n.link.heal('a');
      await n.pass(3);
      // 이제 a 혼자 화면을 보고 있다: 다시 끊겼다 돌아온 c 에게 a 가 답한다
      n.vis('b', true);
      await n.pass(3);
      n.link.cut('c');
      await n.pass(5);
      n.link.heal('c');
      await n.pass(1);
      expect(n.d('c').net.frozen()).toBe(false);
      n.vis('b', false);
      await n.agree();
    });

    it('셋이서: 떠난 사람이 떠나기 전에 둔 턴은, 그 탱크를 AI 가 넘겨받은 뒤에야 보게 되어도 그대로 돌린다', async () => {
      // 씨앗 1: 3턴 b · 4턴 c · 5턴 a · 6턴 b
      const n = start(['a', 'b', 'c'], 1);
      await n.turn('b', 3, 'fly');
      await n.pass(2.8);
      // b 의 화면만 멈춘다. c 는 4턴을 쏘고 나간다
      n.d('b').scene.hidden = true;
      await n.turn('a', 4, 'fly');
      n.link.cut('c');
      await n.until(() => n.link.devs.get('a')!.sent.some((m) => m.t === 'takeover'));
      n.d('b').scene.hidden = false;
      await n.turn('b', 5);
      expect(n.shot('b', 4)).toBe(n.shot('a', 4));
      expect(n.shot('b', 4)).not.toBeNull();
      expect(n.link.devs.get('b')!.sent.filter((m) => m.t === 'snapreq')).toEqual([]);
      await n.agree('a', 'b');
      expect(n.d('b').scene.match.tanks[2].ai).toBe('normal');
    });

    it('셋이서 (초보): 기준 기기가 멈춘 사이 AI 의 턴을 대신 두기 시작했는데 그 기기의 기록이 왔으면, 그 기록대로 다시 그린다', async () => {
      const n = start(['a', 'b', 'c'], 1, { mode: 'easy' });
      n.d('c').scene.auto = null;
      await n.turn('b', 4, 'remote');
      n.link.cut('c');
      // a 는 c 의 탱크를 넘겨받자마자 화면이 멈춘다: b 가 10초 더 기다렸다 대신 두기 시작한다
      const { scene } = n.d('a');
      await n.until(() => !!scene.match.cur.ai);
      scene.hidden = true;
      await n.turn('b', 4, 'ai');
      scene.hidden = false;
      scene.phase = 'ai';
      scene.shoot(bentPower(scene.match));
      await n.pass(0.1);
      expect(n.log('a')![3].ai).toBe(1);
      expect(n.log('b')![3]).toEqual(n.log('a')![3]);
      // 사람이 쏜 것처럼 유도가 걸리지 않았다
      expect(n.d('b').scene.match.stateHash()).toBe(scene.match.stateHash());
      await n.agree('a', 'b');
      expect(n.d('b').scene.loads).toBe(1);
    });

    it('셋이서 (초보): AI 가 넘겨받아 쏜 바로 그 턴에 돌아왔어도, 그 한 발을 사람이 쏜 것처럼 돌리지 않는다', async () => {
      const n = start(['a', 'b', 'c'], 1, { mode: 'easy' });
      n.d('c').scene.auto = null;
      await n.turn('b', 4, 'remote');
      n.link.cut('c');
      n.vis('b', true);
      const { scene } = n.d('a');
      await n.until(() => scene.phase === 'ai');
      // 받는 판 상태는 턴이 시작된 때의 것이라, 거기에는 아직 사람이 두는 탱크다
      scene.shoot(bentPower(scene.match));
      n.vis('b', false);
      await n.pass(0.1);
      expect([scene.phase, n.d('b').scene.loads, n.log('b')![3]]).toEqual(['fly', 1, n.log('a')![3]]);
      expect(n.d('b').scene.match.stateHash()).toBe(scene.match.stateHash());
      await n.agree('a', 'b');
      expect(n.d('b').scene.loads).toBe(1);
    });
  });

  describe('방송이 빠졌다', () => {
    /** who 의 turns 턴 기록이 한 번 닿지 않는다 (다시 보낸 것은 닿는다). always = 다시 보낸 것까지 모두 */
    const lose = (n: ReturnType<typeof playNet>, who: string, turns: number[], always = false) => {
      const left = new Set(turns);
      n.link.net.lose = (m) => m.t === 'turn' && (m.r as { from: string }).from === who && left[always ? 'has' : 'delete']((m.r as { turn: number }).turn);
    };

    it('기준 기기의 한 발: 받지 못한 기기가 곧 청해 받는다', async () => {
      const n = start();
      lose(n, 'a', [5]);
      await n.turn('b', 6);
      await n.agree();
      expect(n.shot('b', 5)).not.toBeNull();
    });

    it('다른 기기의 한 발: 기준 기기가 그 턴을 돌렸다는 소식이 없으면 곧 다시 보낸다 — 여러 번이어도 차례를 잃지 않는다', async () => {
      const n = start();
      const turns = [6, 8, 10, 12];
      lose(n, 'b', turns);
      for (const t of turns) {
        await n.turn('b', t, 'fly');
        const at = Date.now();
        await n.turn('a', t + 1, 'aim');
        expect(Date.now() - at).toBeLessThan(8000);
      }
      await n.agree();
      for (const t of turns) expect(n.shot('a', t), `${t}턴`).not.toBeNull();
      expect([n.d('a').scene.loads, n.d('b').scene.loads]).toEqual([0, 0]);
    });

    it('돌아와 판을 받고 다시 보낸 한 발이 또 빠져도, 닿을 때까지 다시 보낸다', async () => {
      const n = start();
      let left = 2;
      n.link.net.lose = (m) => m.t === 'turn' && (m.r as { turn: number }).turn === 6 && left-- > 0;
      await n.turn('b', 6, 'fly');
      n.vis('b', true);
      await n.pass(2.5);
      n.vis('b', false);
      await n.pass(0.5);
      expect([left, n.d('a').scene.phase]).toEqual([0, 'remote']);
      await n.pass(4);
      expect(n.shot('a', 6)).not.toBeNull();
      await n.agree();
    });

    it('다른 기기의 한 발: 다시 보낸 것까지 모두 빠져 기준 기기가 넘기면 그것을 따른다 — 한 판에 두 번까지만', async () => {
      const n = start();
      lose(n, 'b', [6, 8, 10], true);
      await n.turn('b', 9, 'fly');
      expect(n.log('b')).toEqual(n.log('a'));
      expect([n.shot('b', 6), n.shot('b', 8)]).toEqual([null, null]);
      await n.turn('b', 12);
      expect(n.shot('a', 10)).toBeNull();
      expect(n.shot('b', 10)).not.toBeNull();
    });

    it('기준 기기의 한 발과 그 턴이 끝났다는 소식까지 빠져도, 내 차례가 넘어가기 전에 물어봐 받는다 (여러 번이어도)', async () => {
      const n = start();
      const left = new Set(['turn5', 'sync5', 'turn9', 'sync9', 'turn13', 'sync13']);
      n.link.net.lose = (m, to) => to === 'b' && left.delete(m.t + (m.t === 'turn' ? (m.r as { turn: number }).turn : m.turn));
      await n.turn('b', 15);
      expect(left.size).toBe(0);
      expect(n.log('b')).toEqual(n.log('a')!.slice(0, 14));
      for (const t of [5, 6, 9, 10, 13, 14]) expect(n.shot('b', t), `${t}턴`).not.toBeNull();
      await n.agree();
    });
  });

  it('화면이 느린 기기: 남들이 먼저 넘긴 내 차례를 그 자리에서 그대로 따른다 (여러 번이어도 어긋나지 않는다)', async () => {
    const n = start();
    const b = n.d('b').scene;
    // 26초에 쏘려 하지만 시계가 느려 37초가 걸린다. 기준 기기는 34초에 넘긴다
    b.rate = 0.7;
    b.auto = 26;
    await n.turn('b', 13);
    expect([2, 4, 6, 8, 10, 12].map((t) => n.shot('b', t))).toEqual(Array(6).fill(null));
    expect(n.log('b')).toEqual(n.log('a')!.slice(0, 12));
    expect(n.link.devs.get('b')!.sent.filter((m) => m.t === 'snapreq')).toEqual([]);
    b.rate = 1;
    b.auto = 2;
    await n.agree();
  });

  it('화면의 판만 기록과 어긋났으면 기록대로 다시 그린다', async () => {
    const n = start();
    await n.turn('b', 6, 'aim');
    n.d('b').scene.match.tanks[0].hp -= 7;
    await n.turn('b', 8);
    await n.agree();
    expect(n.d('b').scene.loads).toBe(1);
  });

  /** b 의 기기를 고쳐, 꾸민 방송으로 a 를 지게 하거나 내보내려 한다. a 는 제가 둔 것만 기록에 남긴다 */
  describe('꾸민 방송', () => {
    const shotOf = (turn: number, from: string, power = 3) => ({ turn, runs: [], input: { angle: 45, facing: 1 as const, power, weapon: 0 as const, itemSlot: null }, facing: 1 as const, used: [], usedAt: [], from });
    const skipOf = (turn: number, from: string) => ({ turn, runs: [], input: null, facing: 1 as const, used: [], usedAt: [], from });
    const fine = (n: ReturnType<typeof playNet>) => {
      const d = n.d('a');
      expect([d.kicked.mock.calls.length, d.over.mock.calls.length, d.net.frozen()]).toEqual([0, 0, false]);
    };

    it('내 차례를 대신하지 못한다: 내 이름으로 꾸민 턴 · 미리 보낸 넘기기 · 남이 쏜 것', async () => {
      const n = start();
      await n.turn('a', 4);
      n.d('a').scene.auto = 20;
      for (const r of [shotOf(5, 'a'), skipOf(5, 'a'), skipOf(5, 'b'), shotOf(5, 'b')]) n.link.tell('a', { t: 'turn', r });
      await n.turn('a', 5, 'aim');
      for (const r of [shotOf(5, 'a'), skipOf(5, 'a'), skipOf(5, 'b'), shotOf(5, 'b')]) n.link.tell('a', { t: 'turn', r });
      await n.pass(5);
      expect(n.d('a').scene.phase).toBe('aim');
      await n.agree();
      expect(n.shot('a', 5)).not.toBeNull();
      expect(n.d('a').scene.loads).toBe(0);
    });

    it.each([
      ['턴 시간이 다 지나 청해 받을 때', false],
      ["'끝까지 봤다'고 꾸며 판을 다시 받게 할 때", true],
    ])('제 한 발을 방송하지 않고 답에만 실어도, 그 한 발이 날아가는 시간만큼 내 다음 차례를 일찍 넘기지 못한다 (%s)', async (_, forged) => {
      const n = start();
      for (const id of ['a', 'b']) n.d(id).scene.fly = 14;
      n.d('a').scene.auto = 28;
      n.link.net.lose = (m, to) => m.t === 'turn' && to === 'b' && (m.r as { turn: number }).turn === 5;
      await n.turn('a', 5, 'fly');
      if (forged) n.link.tell('b', { t: 'done', from: 'a' });
      await n.turn('b', 5, 'fly');
      // b 가 청해 받았다. a 의 화면에서는 아직 날아가는 중이다
      expect([n.d('b').scene.loads, n.d('a').scene.match.turn]).toEqual([1, 5]);
      n.d('b').scene.auto = null;
      await n.turn('b', 6, 'aim');
      await n.pass(20);
      n.link.tell('b', { t: 'turn', r: skipOf(6, 'a') });
      await n.pass(0.2);
      expect(n.d('b').scene.phase).toBe('aim');
      for (const id of ['a', 'b']) n.d(id).scene.auto = 2;
      await n.agree();
      expect(n.shot('a', 6)).not.toBeNull();
    });

    it('남의 턴 기록을 미리 꾸며 보내 두어도, 내 차례를 시작하자마자 넘기지 못한다', async () => {
      // 씨앗 1: 4턴은 c, 5턴은 a 의 차례다. c 가 오래 두는 동안 b 가 a 의 5턴을 넘기려 한다
      const n = start(['a', 'b', 'c'], 1);
      n.link.tell('a', { t: 'turn', r: shotOf(4, 'b') });
      n.d('c').scene.auto = 28;
      await n.turn('c', 4, 'aim');
      await n.pass(20);
      n.link.tell('a', { t: 'turn', r: skipOf(5, 'b') });
      await n.turn('a', 5);
      expect(n.d('a').scene.phase).toBe('aim');
      await n.turn('b', 5, 'fly');
      expect([n.shot('a', 4), n.shot('a', 5)]).toEqual([n.shot('c', 4), n.shot('b', 5)]);
      expect(n.shot('a', 5)).not.toBeNull();
    });

    it('내 시간이 남아 있는데 넘기지 못한다: 앞의 한 발이 날아가는 동안은 내 시간이 아니다', async () => {
      const n = start();
      n.d('a').scene.auto = 29.5;
      await n.turn('a', 7, 'aim');
      await n.pass(28.5);
      n.link.tell('a', { t: 'turn', r: skipOf(7, 'b') });
      await n.pass(0.1);
      expect(n.d('a').scene.phase).toBe('aim');
      n.d('a').scene.auto = 2;
      await n.agree();
      expect(n.shot('b', 7)).not.toBeNull();
    });

    it('함께 멈춰 있던 시간만큼 내 차례를 일찍 넘기지 못한다', async () => {
      const n = start();
      n.d('a').scene.auto = 25;
      await n.turn('a', 5, 'aim');
      await n.pass(5);
      n.link.cut('a', 'b');
      await n.pass(20);
      n.link.heal('a', 'b');
      await n.until(() => !n.d('a').net.frozen() && !n.d('b').net.frozen());
      expect(n.d('a').scene.loads).toBe(0);
      await n.pass(8);
      n.link.tell('a', { t: 'turn', r: skipOf(5, 'b') });
      await n.pass(0.2);
      expect(n.d('a').scene.phase).toBe('aim');
      await n.turn('b', 6);
      expect(n.shot('b', 5)).not.toBeNull();
      n.d('a').scene.auto = 2;
      await n.agree();
    });

    describe('잠들었다 깨어난 나의 새 차례를 바로 넘기지 못한다', () => {
      it('판을 다시 맞춘 뒤에 온 것은 잠든 사이에 보낸 것이 아니다', async () => {
        const n = start();
        n.d('b').scene.auto = 28;
        await n.turn('a', 6, 'remote');
        n.sleep('a');
        await n.pass(24);
        await n.wake('a');
        await n.pass(1);
        expect(n.d('a').net.frozen()).toBe(false);
        // b 가 이제야 쏜다. 이어지는 a 의 차례를 곧 넘기려 한다
        n.d('a').scene.auto = 20;
        await n.turn('a', 7, 'aim');
        await n.pass(5);
        n.link.tell('a', { t: 'turn', r: skipOf(7, 'b') });
        await n.pass(1);
        expect(n.d('a').scene.phase).toBe('aim');
        n.d('b').scene.auto = 2;
        await n.agree();
        expect(n.shot('b', 7)).not.toBeNull();
      });

      it('판을 청해도 답하지 않으면서 제 한 발만 보낸 것도', async () => {
        const n = start();
        n.d('b').scene.auto = null;
        await n.turn('a', 6, 'remote');
        await n.pass(25);
        n.sleep('a');
        await n.pass(25);
        // b 의 기기는 이제 꾸민 말만 한다
        n.link.devs.get('b')!.msgFns.clear();
        n.d('b').scene.hidden = true;
        n.d('a').scene.auto = 20;
        await n.wake('a');
        n.link.tell('a', { t: 'turn', r: shotOf(6, 'b', 40) });
        await n.turn('a', 7, 'aim');
        await n.pass(15);
        n.link.tell('a', { t: 'turn', r: skipOf(7, 'b') });
        await n.pass(1);
        expect(n.d('a').scene.phase).toBe('aim');
        fine(n);
        await n.turn('a', 7, 'fly');
        expect(n.shot('a', 7)).not.toBeNull();
      });

      it('셋이서: 답하지 않다가, 잠든 사이에 보내 거절됐던 AI 의 턴을 이어 간 뒤에야 넘겨받은 것으로 알려도', async () => {
        // 씨앗 1: 4턴은 c, 5턴은 a 의 차례다
        const n = start(['a', 'b', 'c'], 1);
        n.d('c').scene.auto = null;
        await n.turn('a', 4, 'remote');
        await n.pass(20);
        n.sleep('a');
        n.link.cut('c');
        await n.pass(20);
        n.link.devs.get('b')!.msgFns.clear();
        n.d('b').scene.hidden = true;
        n.d('a').scene.auto = 25;
        n.link.tell('a', { t: 'turn', r: { ...shotOf(4, 'b', 40), ai: 1 } });
        await n.wake('a');
        await n.until(() => !n.d('a').net.frozen());
        expect(n.d('a').scene.phase).toBe('remote');
        n.link.tell('a', { t: 'sync', turn: 3, hash: 'h', from: 'b', taken: ['c'] });
        await n.turn('a', 5, 'aim');
        await n.pass(16);
        n.link.tell('a', { t: 'turn', r: skipOf(5, 'b') });
        await n.pass(1);
        expect(n.d('a').scene.phase).toBe('aim');
        fine(n);
        await n.turn('a', 5, 'fly');
        expect([n.log('a')![3].ai, n.shot('a', 5)]).toEqual([1, expect.any(Number)]);
      });

      it('답하지 않으면서 보낸 한 발을, 이어 간 뒤에야 적용하게 되어도', async () => {
        const n = start();
        n.d('b').scene.auto = null;
        // 오래 겨누다 쏜 내 한 발이 날아가는 사이에 잠든다
        n.d('a').scene.auto = 28;
        await n.turn('a', 5, 'fly');
        await n.pass(1);
        n.sleep('a');
        await n.pass(40);
        n.link.devs.get('b')!.msgFns.clear();
        n.d('b').scene.hidden = true;
        await n.wake('a');
        n.link.tell('a', { t: 'turn', r: shotOf(6, 'b', 40) });
        n.d('a').scene.auto = 20;
        await n.turn('a', 7, 'aim');
        await n.pass(15);
        n.link.tell('a', { t: 'turn', r: skipOf(7, 'b') });
        await n.pass(1);
        expect(n.d('a').scene.phase).toBe('aim');
        fine(n);
        await n.turn('a', 7, 'fly');
        expect(n.shot('a', 7)).not.toBeNull();
      });

      it('다시 맞출 만큼은 아닌 짧은 잠이어도, 깨어난 뒤에 온 것은 온 때로 적는다', async () => {
        const n = start();
        n.d('b').scene.auto = 12;
        await n.turn('a', 6, 'remote');
        n.sleep('a');
        await n.pass(8);
        await n.wake('a');
        n.d('a').scene.auto = 29;
        await n.turn('a', 7, 'aim');
        await n.pass(26);
        n.link.tell('a', { t: 'turn', r: skipOf(7, 'b') });
        await n.pass(0.5);
        expect(n.d('a').scene.phase).toBe('aim');
        n.d('a').scene.auto = 2;
        await n.agree();
      });

      it('깨어난 뒤 다른 말을 이미 듣고 있었으면, 곧 온 것도 온 때로 적는다', async () => {
        const n = start();
        n.d('b').scene.auto = 10;
        await n.turn('a', 6, 'remote');
        n.sleep('a');
        await n.pass(8);
        await n.wake('a');
        n.d('b').scene.walk(1);
        n.d('a').scene.auto = 29;
        await n.turn('a', 7, 'aim');
        await n.pass(26);
        n.link.tell('a', { t: 'turn', r: skipOf(7, 'b') });
        await n.pass(0.5);
        expect(n.d('a').scene.phase).toBe('aim');
        n.d('a').scene.auto = 2;
        await n.agree();
      });

      it('곧 잠깐 끊겨도, 잠들었던 시간까지 끊겨 있던 것으로 치지 않는다 (꾸민 넘겨받기를 듣지 않는다)', async () => {
        const n = start();
        n.d('b').scene.auto = 28;
        await n.turn('a', 6, 'remote');
        n.sleep('a');
        await n.pass(26);
        await n.wake('a');
        await n.pass(0.2);
        expect(n.d('a').net.frozen()).toBe(false);
        n.link.cut('a');
        await n.pass(1);
        n.link.heal('a');
        n.link.tell('a', { t: 'takeover', id: 'a', from: 'b' });
        n.link.tell('a', { t: 'snap', to: 'a', from: 'b', denied: true });
        await n.pass(1);
        fine(n);
        n.d('b').scene.auto = 2;
        await n.agree();
      });
    });

    it("'AI 가 두었다'는 표시를 단 기록 하나로 남의 탱크를 AI 의 것으로 만들지 못한다", async () => {
      // 씨앗 1: 3턴은 b 의 차례다. c 가 꾸민다
      const n = start(['a', 'b', 'c'], 1);
      n.d('b').scene.auto = 12;
      await n.turn('a', 3, 'remote');
      for (const r of [shotOf(3, 'b'), skipOf(3, 'b'), skipOf(3, 'c')]) n.link.tell('a', { t: 'turn', r: { ...r, ai: 1 } });
      await n.pass(1);
      const a = n.d('a').scene;
      expect([a.match.turn, a.phase, a.match.tanks[1].ai]).toEqual([3, 'remote', null]);
      await n.agree();
      expect(n.shot('a', 3)).not.toBeNull();
    });

    it('청하지 않은 판 상태는 보지 않는다', async () => {
      const n = start();
      await n.turn('a', 5, 'aim');
      const log = n.log('b')!;
      const now = n.d('b').scene.match.snapshot();
      n.link.tell('a', { t: 'snap', to: 'a', from: 'b', snap: { ...now, turn: 6, winner: 1 }, log: [...log, skipOf(5, 'b')], records: [], elapsed: 0 });
      await n.pass(1);
      expect(n.d('a').scene.loads).toBe(0);
      await n.agree();
    });

    it('어긋났다고 속여 청하게 해도, 내가 둔 것과 다른 기록은 받지 않는다', async () => {
      const n = start();
      n.d('b').scene.auto = null;
      await n.turn('a', 6, 'remote');
      const d = n.d('a');
      const mine = JSON.stringify(n.log('a'));
      const snap = d.scene.match.snapshot();
      const log = n.log('a')!;
      // b 의 기기는 이제 꾸민 말만 한다
      n.link.devs.get('b')!.msgFns.clear();
      const lies = [
        [log.map((r) => (r.turn === 5 ? shotOf(5, 'a') : r)), 6],
        [log.map((r) => (r.turn === 4 ? shotOf(4, 'b', 77) : r)), 6],
        [log.slice(0, 3), 4],
        [log.map((r) => (r.turn === 5 ? { ...r, ai: 1 } : r)), 6],
        [log.slice(0, 2), 6],
      ] as const;
      for (const [l, turn] of lies) {
        const asked = n.link.devs.get('a')!.sent.filter((m) => m.t === 'snapreq').length;
        n.link.tell('a', { t: 'sync', turn: 5, hash: 'x' + turn + l.length, from: 'b', taken: [] });
        await n.pass(0.1);
        expect(n.link.devs.get('a')!.sent.filter((m) => m.t === 'snapreq').length).toBe(asked + 1);
        n.link.tell('a', { t: 'snap', to: 'a', from: 'b', order: ['b', 'a'], taken: [], snap: { ...snap, turn }, log: l, records: [], elapsed: 0 });
        await n.pass(3);
        expect(d.scene.loads).toBe(0);
      }
      expect(JSON.stringify(n.log('a'))).toBe(mine);
      fine(n);
    });

    it("'AI 가 네 탱크를 넘겨받았다'는 말은 정말 그만큼 끊겼을 때만 듣는다", async () => {
      const says = [
        { t: 'takeover', id: 'a', from: 'b' },
        { t: 'snap', to: 'a', from: 'b', denied: true },
        { t: 'sync', turn: 4, hash: 'x', from: 'b', taken: ['a'] },
      ];
      const n = start();
      await n.turn('a', 5, 'aim');
      for (const m of says) n.link.tell('a', m);
      await n.pass(1);
      fine(n);
      // 잠깐 끊겼다 이어진 사이에도
      n.link.cut('a');
      await n.pass(8);
      n.link.heal('a');
      for (const m of says) n.link.tell('a', m);
      await n.pass(1);
      expect(n.d('a').kicked).not.toHaveBeenCalled();
      await n.agree();
    });

    it("두고 있는 나를 '끝까지 봤다' · '그 턴은 지났다'는 말로 멈춰 세우지 못한다", async () => {
      const n = start();
      await n.turn('a', 5, 'aim');
      n.d('a').scene.auto = 28;
      for (let i = 0; i < 20; i++) {
        n.link.tell('a', { t: 'done', from: 'b' });
        n.link.tell('a', { t: 'sync', turn: 5, hash: 'x', from: 'b', taken: [] });
        await n.pass(1);
        fine(n);
      }
      expect(n.d('a').scene.loads).toBe(0);
      await n.turn('a', 5, 'fly');
      expect(n.shot('a', 5)).not.toBeNull();
    });

    it("'끝까지 봤다'는 말은 기기마다 한 번만 듣는다: 되풀이해 나를 멈춰 세우지 못한다", async () => {
      const n = start();
      n.d('b').scene.auto = null;
      await n.turn('a', 6, 'remote');
      for (let i = 0; i < 5; i++) {
        n.link.tell('a', { t: 'done', from: 'b' });
        await n.pass(5);
      }
      // 한 번은 정말인지 물어본다 (끝을 놓쳤을 수 있다)
      expect(n.link.devs.get('a')!.awayCalls).toEqual([true, false]);
      await n.agree();
    });

    it('보여 준 걸음과 다른 기록을 보내면 기록대로 다시 그린다 (화면의 판이 기록과 어긋나지 않게)', async () => {
      const n = start();
      n.d('b').scene.auto = null;
      await n.turn('a', 6, 'remote');
      n.d('b').scene.walk(20);
      await n.pass(0.1);
      expect(n.d('a').scene.match.cur.x).toBe(n.d('b').scene.match.cur.x);
      // 이어지지 않는 걸음은 보지 않는다
      const x = n.d('a').scene.match.cur.x;
      n.link.tell('a', { t: 'live', l: { turn: 6, runs: [-9], angle: 40, facing: -1, power: 0, charging: false, weapon: 0, itemSlot: null, used: [], usedAt: [], from: 'b' } });
      await n.pass(0.1);
      expect(n.d('a').scene.match.cur.x).toBe(x);
      // b 의 진짜 기기는 걷지 않은 것으로 끝낸다
      n.link.devs.get('b')!.msgFns.clear();
      n.link.tell('a', { t: 'turn', r: { ...shotOf(6, 'b', 40), runs: [-5] } });
      await n.turn('a', 7);
      expect(n.log('a')![5].runs).toEqual([-5]);
      const g = gameOf(roomOf(['a', 'b'], 3));
      const m = new Match(g.setups, g.mapId, g.seed, g.options);
      for (const r of n.log('a')!.slice(0, 6)) {
        m.startTurn();
        applyTurn(m, r);
      }
      m.startTurn();
      expect(n.d('a').scene.match.stateHash()).toBe(m.stateHash());
    });
  });
});
