import { describe, expect, it } from 'vitest';
import {
  DUEL_TIME, Duel, LogWriter, WAR_RULES, MapAi, createBattle, mixSeed, replayDuel, stepBattle,
  type Battle, type DuelAct, type Side,
} from '../src/rules.ts';
import { DuelSync, REJOIN_POLL_MS, TickStream, packTick, unpackTick, type SyncMsg } from '../src/net/duelSync.ts';
import { BEAT_STALE_MS, REJOIN_MS, canRejoin, clearMatch, loadMatch, saveMatch, tabId, touchMatch, type KV } from '../src/net/rejoin.ts';
import { Pilot, playerAi } from '../src/ui/pilot.ts';
import type { StartMsg } from '../src/net/rooms.ts';

const G = 'room1:1';

/** 두 기기 사이 메모리 전송 (devs[i] 를 바꿔 끼우면 그 기기가 새로고침한 것) */
class Bus {
  q: { to: number; m: SyncMsg }[] = [];
  devs: (DuelSync | null)[] = [];
  /** 이 기기가 보낸 것 · 받는 것을 버린다 (자리를 비움) */
  gone = new Set<number>();
  send(from: number, m: SyncMsg) {
    if (this.gone.has(from)) return;
    for (let i = 0; i < this.devs.length; i++) if (i !== from) this.q.push({ to: i, m: JSON.parse(JSON.stringify(m)) });
  }
  flush() {
    for (let guard = 0; this.q.length && guard < 100000; guard++) {
      const { to, m } = this.q.shift()!;
      if (!this.gone.has(to)) this.devs[to]?.receive(m);
    }
  }
}

function device(bus: Bus, i: number, seed: number, me: Side, clock: { t: number }, rejoin = false) {
  return new DuelSync({ gameId: G, setup: { seed }, me, send: (m) => bus.send(i, m), now: () => clock.t, rejoin });
}

function botAct(d: Duel, ai: MapAi): DuelAct {
  const p = d.s.pending;
  if (p.k === 'orders') {
    const o = ai.nextOrder(d.s);
    return o.t === 'move' ? ['m', o.army, o.to] : o.t === 'merge' ? ['g', o.a, o.b] : o.t === 'split' ? ['s', o.army, o.f.inf, o.f.cav, o.f.art] : ['e'];
  }
  if (p.k === 'raid') return ['r', 0];
  return [p.k === 'fort' ? 'f' : 't', ''];
}

/** 0 = 방장(청군), 1 = 손님(홍군). 전투가 나올 때까지(또는 n 걸음) 진행 */
function setup(seed: number) {
  const clock = { t: 1000 };
  const bus = new Bus();
  const host = device(bus, 0, seed, 0, clock);
  const guest = device(bus, 1, seed, 1, clock);
  bus.devs = [host, guest];
  host.setHost(true);
  bus.flush();
  const ais = [new MapAi(0, 'hard', mixSeed(seed, 1)), new MapAi(1, 'hard', mixSeed(seed, 2))];
  const step = () => {
    const p = host.duel.s.pending;
    if (p.k === 'battle' || p.k === 'over') return false;
    const dev = bus.devs[p.side]!;
    dev.request(botAct(dev.duel, ais[p.side]));
    bus.flush();
    return true;
  };
  return { clock, bus, host, guest, ais, step };
}

/** 손님이 새로고침: 옛 기기는 사라지고, 새 기기(rejoin)가 같은 자리에 */
function rejoinGuest(bus: Bus, seed: number, clock: { t: number }) {
  const fresh = device(bus, 1, seed, 1, clock, true);
  bus.devs[1] = fresh;
  bus.gone.delete(1);
  return fresh;
}

describe('1:1 다시 들어오기 (메모리 전송)', () => {
  it('지도 차례 중에 나갔다 돌아오면 전체 기록을 받아 같은 상태 · 남은 시간 · 끊김 시계 취소 · 그대로 이어서 둔다', () => {
    // 손님(홍군) 명령 차례가 (전투 전에) 오는 씨앗
    const ready = (h: DuelSync) => h.duel.acts.length >= 3 && h.duel.actor === 1 && h.duel.s.pending.k === 'orders';
    let seed = 0;
    let ctx = setup(seed);
    for (seed = 1; seed < 40; seed++) {
      ctx = setup(seed);
      for (let i = 0; i < 200 && !ready(ctx.host); i++) if (!ctx.step()) break;
      if (ready(ctx.host)) break;
    }
    const { clock, bus, host } = ctx;
    expect(host.duel.actor).toBe(1);
    expect(host.duel.s.pending.k).toBe('orders');
    // 손님이 나간다 (새로고침): 방장은 상대가 없다고 본다
    bus.gone.add(1);
    host.setOpponentPresent(false);
    clock.t += 20_000;
    host.tick();
    bus.flush();
    expect(host.awaySince).not.toBeNull();
    // 돌아옴: 기록을 받기 전에는 방장을 맡지 않는다
    const g2 = rejoinGuest(bus, seed, clock);
    g2.setHost(true);
    expect(g2.host).toBe(false);
    expect(g2.rejoining).toBe(true);
    host.setOpponentPresent(true);
    expect(host.awaySince).toBeNull();
    let resynced = 0;
    let replayed = 0;
    g2.onChange((a) => { if (a === null) resynced++; else replayed++; });
    g2.tick();
    bus.flush();
    expect(g2.rejoining).toBe(false);
    // 조용히 다시 만든다: 지난 결정을 하나씩 알리지 않고(소리 · 소식 줄) 한 번만
    expect(resynced).toBe(1);
    expect(replayed).toBe(0);
    expect(g2.duel.acts).toEqual(host.duel.acts);
    expect(JSON.stringify(g2.duel.s)).toBe(JSON.stringify(host.duel.s));
    // 남은 시간은 방장 시계에 맞춘다 (새로 60초가 아니라)
    expect(g2.timeLeft()).toBe(host.timeLeft());
    expect(g2.timeLeft()!).toBeLessThanOrEqual(DUEL_TIME.orders - 20_000);
    // 2분이 지나도 이미 돌아왔으니 끝나지 않는다
    clock.t += DUEL_TIME.away;
    host.tick(); // 명령 시간은 지나서 턴은 끝난다
    bus.flush();
    expect(host.duel.over).toBe(false);
    // 다시 들어온 기기에서 이어서 둔다
    const ai = new MapAi(1, 'hard', 77);
    for (let i = 0; i < 40 && !host.duel.over; i++) {
      const p = host.duel.s.pending;
      if (p.k === 'battle') break;
      const dev = p.k !== 'over' && p.side === 1 ? g2 : host;
      dev.request(botAct(dev.duel, p.k !== 'over' && p.side === 1 ? ai : new MapAi(0, 'easy', i)));
      bus.flush();
    }
    expect(g2.duel.acts).toEqual(host.duel.acts);
  });

  it('전투 중에 나갔다 돌아오면 지금까지의 틱을 처음부터 받아 같은 틱까지 다시 돌리고, 끝 기록도 같다', () => {
    for (const seed of [21, 5]) {
      const { clock, bus, host, step } = setup(seed);
      for (let i = 0; i < 3000 && step(); i++) { /* 전투까지 */ }
      if (host.duel.s.pending.k !== 'battle') continue;
      host.tick();
      bus.flush();
      expect(host.live).not.toBeNull();
      const key = host.k;
      // 방장 전투: 내 자리 = 자동, 손님 자리 = 손님 자동 (손님이 없으면 방장이 손님 자리 자동 AI)
      const cfg = host.duel.battleConfig();
      const hb = createBattle(cfg);
      const mine = new Pilot(0, cfg.seed);
      const oppAi = playerAi(1, cfg.seed);
      const stream = new TickStream();
      const l0 = new LogWriter();
      const l1 = new LogWriter();
      const hostStep = () => {
        if (hb.result) return; // 끝난 뒤 틱은 기록하지 않는다 (자동끼리 빨리 끝날 수 있다)
        const x = mine.bits(hb, 0);
        const y = oppAi.next(hb);
        stepBattle(hb, x, y);
        l0.push(x);
        l1.push(y);
        stream.push(packTick(x, y));
      };
      for (let i = 0; i < 400; i++) hostStep();
      // 손님이 나가고(그동안도 전투는 흐른다) 돌아온다
      bus.gone.add(1);
      for (let i = 0; i < 300; i++) hostStep();
      const g2 = rejoinGuest(bus, seed, clock);
      let opened = -1;
      g2.onBattle((k) => (opened = k));
      g2.tick();
      bus.flush();
      expect(g2.rejoining).toBe(false);
      expect(g2.duel.s.pending.k).toBe('battle');
      // 방장이 2초마다 bgo 를 다시 알린다
      clock.t += 2000;
      host.tick();
      bus.flush();
      expect(opened).toBe(key);
      // 손님 화면: 빈 흐름 → bneed(0) → 방장이 처음부터 보낸다 → 같은 틱까지 다시 돌린다
      const gs = new TickStream();
      expect(gs.add(0, stream.from(0))).toBe('ok');
      const gb: Battle = createBattle(cfg);
      for (let v = gs.next(); v !== null; v = gs.next()) stepBattle(gb, ...unpackTick(v));
      expect(gb.t).toBe(hb.t);
      expect(JSON.stringify(gb.soldiers)).toBe(JSON.stringify(hb.soldiers));
      // 끝까지
      while (!hb.result) hostStep();
      host.request(['b', 1, l0.toString(), l1.toString()]);
      bus.flush();
      expect(g2.duel.acts).toEqual(host.duel.acts);
      expect(JSON.stringify(g2.duel.s)).toBe(JSON.stringify(host.duel.s));
      expect(g2.live).toBeNull();
      return;
    }
    throw new Error('전투가 나오지 않음');
  });

  it('없는 동안 판이 끝났으면(2분 · 항복) 돌아와서 끝난 기록을 받아 결과를 본다', () => {
    const seed = 13;
    const { clock, bus, host, step } = setup(seed);
    for (let i = 0; i < 6; i++) step();
    bus.gone.add(1);
    host.setOpponentPresent(false);
    clock.t += DUEL_TIME.away;
    host.tick();
    bus.flush();
    expect(host.duel.result()).toMatchObject({ winner: 0, why: 'resign' });
    // 방장 기기는 끝 화면이라 tick 을 멈췄지만 묻기에는 답한다
    const g2 = rejoinGuest(bus, seed, clock);
    g2.tick();
    bus.flush();
    expect(g2.rejoining).toBe(false);
    expect(g2.duel.over).toBe(true);
    expect(g2.duel.result()).toEqual(host.duel.result());
    expect(replayDuel({ seed }, g2.duel.acts)).toEqual(host.duel.result());
  });

  it('다시 들어오는 중인 기기는 묻기에 답하지 않고, re 묻기에는 방장이 아니어도 답한다', () => {
    const seed = 3;
    const { clock, bus, host, step } = setup(seed);
    for (let i = 0; i < 4; i++) step();
    // 방장이 숨긴 탭이 되어 둘 다 손님인 때에 돌아와도 이어진다
    host.setHost(false);
    bus.flush();
    const g2 = rejoinGuest(bus, seed, clock);
    // 다시 들어오는 기기끼리 빈 기록을 주고받지 않는다
    g2.receive({ t: 'need', g: G, have: 0, re: true });
    expect(bus.q.length).toBe(0);
    g2.tick();
    expect(bus.q.map((x) => x.m)).toEqual([{ t: 'need', g: G, have: 0, re: true }]);
    bus.flush();
    expect(g2.rejoining).toBe(false);
    expect(g2.duel.acts).toEqual(host.duel.acts);
    // 아직 못 받았으면 1초마다 다시 묻는다
    const g3 = device(new Bus(), 0, seed, 1, clock, true);
    const sent: SyncMsg[] = [];
    (g3 as unknown as { o: { send(m: SyncMsg): void } }).o.send = (m) => sent.push(m);
    g3.tick();
    g3.tick();
    clock.t += REJOIN_POLL_MS;
    g3.tick();
    expect(sent.filter((m) => m.t === 'need').length).toBe(2);
    expect(g3.rejoining).toBe(true);
  });
});

describe('다시 들어오기 기록 (net/rejoin.ts)', () => {
  const mem = (): KV & { m: Map<string, string> } => {
    const m = new Map<string, string>();
    return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  };
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  const start: StartMsg = { t: 'start', no: 5, seed: 99, players: [{ id: A, name: '가', side: 0, general: 'rat' }, { id: B, name: '나', side: 1, general: 'horse' }], rules: WAR_RULES };

  it('적고 · 읽고 · 시간이 지나면 버리고 · 끝나면 지운다 (사용자마다 따로)', () => {
    const st = mem();
    saveMatch(A, { code: 'abcd23', start, at: 1000 }, st);
    expect(loadMatch(A, 1000 + REJOIN_MS - 1, st)?.code).toBe('abcd23');
    expect(loadMatch(B, 1000, st)).toBeNull();
    touchMatch(A, 5, 50_000, { tab: 't1', present: true }, st);
    expect(loadMatch(A, 50_000 + REJOIN_MS - 1, st)?.at).toBe(50_000);
    touchMatch(A, 6, 90_000, { tab: 't1', present: true }, st); // 다른 판 번호는 건드리지 않는다
    expect(loadMatch(A, 50_000, st)?.at).toBe(50_000);
    expect(loadMatch(A, 50_000 + REJOIN_MS + 1, st)).toBeNull();
    expect(st.m.size).toBe(0); // 오래된 것은 지운다
    saveMatch(A, { code: 'abcd23', start, at: 1000 }, st);
    clearMatch(A, 6, st);
    expect(loadMatch(A, 1000, st)).not.toBeNull();
    clearMatch(A, 5, st);
    expect(loadMatch(A, 1000, st)).toBeNull();
    // 내가 없는 판 · 망가진 값은 버린다
    saveMatch('33333333-3333-4333-8333-333333333333', { code: 'abcd23', start, at: 1000 }, st);
    expect(loadMatch('33333333-3333-4333-8333-333333333333', 1000, st)).toBeNull();
    st.setItem(`siawar:match:${A}`, '{bad');
    expect(loadMatch(A, 1000, st)).toBeNull();
    expect(REJOIN_MS).toBeLessThan(DUEL_TIME.away);
    // 규칙 판본이 다른 판 (새로고침으로 새 판본이 됐다 · 판본이 없는 옛 기록)은 이어 하지 않고 버린다
    saveMatch(A, { code: 'abcd23', start: { ...start, rules: WAR_RULES - 1 }, at: 1000 }, st);
    expect(loadMatch(A, 1000, st)).toBeNull();
    expect(st.m.size).toBe(0);
    const { rules: _r, ...noRules } = start;
    saveMatch(A, { code: 'abcd23', start: noRules as StartMsg, at: 1000 }, st);
    expect(loadMatch(A, 1000, st)).toBeNull();
    saveMatch(A, { code: 'abcd23', start, at: 1000 }, st);
    expect(loadMatch(A, 1000, st, WAR_RULES + 1)).toBeNull();
  });

  it('숨긴 채 · 다시 들어오는 중에는 at 을 늘리지 않고(beat 만), 떠나면 beat 0 · 방 이름도 남긴다', () => {
    const st = mem();
    saveMatch(A, { code: 'abcd23', start, at: 1000, title: '  우리 방  ', tab: 't1', beat: 1000 }, st);
    expect(loadMatch(A, 1000, st)).toMatchObject({ title: '우리 방', tab: 't1', beat: 1000 });
    // 탭을 숨겼다 / 다시 들어오는 중 (포기해도 기록은 남는다): 상대의 자리 비움 시계처럼 at 은 그대로
    touchMatch(A, 5, 20_000, { tab: 't1', present: false }, st);
    expect(loadMatch(A, 20_000, st)).toMatchObject({ at: 1000, beat: 20_000 });
    // 그래서 계속 살아 있어도 처음 떠난 때에서 REJOIN_MS 가 지나면 버린다
    touchMatch(A, 5, 1000 + REJOIN_MS, { tab: 't1', present: false }, st);
    expect(loadMatch(A, 1000 + REJOIN_MS + 1, st)).toBeNull();
    saveMatch(A, { code: 'abcd23', start, at: 1000, tab: 't1', beat: 1000 }, st);
    touchMatch(A, 5, 3000, { tab: 't1', present: true, gone: true }, st);
    expect(loadMatch(A, 3000, st)).toMatchObject({ at: 3000, beat: 0 });
  });

  it('같은 계정 다른 탭: 판을 하는 탭이 살아 있으면 돌아가기를 보이지 않고, 같은 탭 새로고침은 바로', () => {
    const m = { code: 'abcd23', start, at: 10_000, tab: 't1', beat: 10_000 };
    expect(canRejoin(m, 't1', 10_500)).toBe(true); // 같은 탭 (새로고침)
    expect(canRejoin(m, 't2', 10_500)).toBe(false); // 다른 탭: 첫 탭이 아직 판 중
    expect(canRejoin(m, 't2', 10_000 + BEAT_STALE_MS + 1)).toBe(true); // 첫 탭이 조용하다 (닫힘 · 멈춤)
    expect(canRejoin({ ...m, beat: 0 }, 't2', 10_500)).toBe(true); // 첫 탭이 떠났다 (pagehide)
    expect(canRejoin({ code: 'abcd23', start, at: 10_000 }, 't2', 10_500)).toBe(true); // 예전 기록
    // 탭 ID: 같은 sessionStorage = 같은 ID, 다른 것 = 다른 ID
    const s1 = mem();
    const s2 = mem();
    expect(tabId(s1)).toBe(tabId(s1));
    expect(tabId(s1)).not.toBe(tabId(s2));
  });
});
