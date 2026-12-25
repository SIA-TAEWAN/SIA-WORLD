import { describe, expect, it } from 'vitest';
import { orderAct,
  DUEL_TIME, Duel, LogWriter, MapAi, createBattle, mixSeed, replayDuel, stepBattle,
  type Battle, type DuelAct, type Side,
} from '../src/rules.ts';
import { DuelSync, REJOIN_POLL_MS, REQ_RESEND_MS, TickStream, packTick, unpackTick, type SyncMsg } from '../src/net/duelSync.ts';
import { BEAT_STALE_MS, REJOIN_MS, canRejoin, clearMatch, loadMatch, saveMatch, tabId, touchMatch, type KV } from '../src/net/rejoin.ts';
import { Pilot, playerAi } from '../src/ui/pilot.ts';
import { ROOM_VERSION, type StartMsg } from '../src/net/rooms.ts';

const G = 'room1:1';

/** 두 기기 사이 메모리 전송 (devs[i] 를 바꿔 끼우면 그 기기가 새로고침한 것) */
class Bus {
  q: { to: number; m: SyncMsg }[] = [];
  devs: (DuelSync | null)[] = [];
  /** 이 기기가 보낸 것 · 받는 것을 버린다 (자리를 비움) */
  gone = new Set<number>();
  /** 돌아와 상대의 기록을 받았다고 알린 기기들 [기기, 답한 상대가 방에 들어온 때] (onReturn — 화면은 이때 그 상대 뒤에 선다) */
  returned: [number, number | undefined][] = [];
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
  return new DuelSync({ gameId: G, setup: { seed }, me, send: (m) => bus.send(i, m), now: () => clock.t, rejoin, enteredAt: () => 500 + i, onReturn: (at) => { bus.returned.push([i, at]); } });
}

function botAct(d: Duel, ai: MapAi): DuelAct {
  const p = d.s.pending;
  if (p.k === 'orders') {
    const o = ai.nextOrder(d.s);
    return orderAct(o);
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
    expect(bus.returned).toEqual([[1, 500]]);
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

describe('자리를 비웠다 돌아오기 (reask) — 새로고침하지 않은 기기', () => {
  const SEED = 13;
  /** 방장(0)이 자리를 비우고 손님(1)이 방장을 넘겨받은 때까지 */
  function hostLeft(steps = 6) {
    const w = setup(SEED);
    for (let i = 0; i < steps; i++) w.step();
    w.bus.gone.add(0);
    w.host.setHost(false);
    w.guest.setOpponentPresent(false);
    w.guest.setHost(true);
    w.bus.flush();
    /** 비운 기기가 돌아온다: 남아 있던 상대가 그대로 방장이다 (rooms.ts yieldHost) */
    const back = (gone: number) => {
      w.bus.gone.delete(0);
      w.guest.setOpponentPresent(true);
      return w.host.reask(gone);
    };
    /** 두 기기의 100ms 걸음 하나 */
    const beat = () => { w.host.tick(); w.guest.tick(); w.bus.flush(); };
    /** 남은 쪽이 혼자 둔 결정들: 자기 차례는 턴을 끝내고, 없는 사람의 차례는 시간이 다 돼 넘어간다 (끊김 2분이 되기 전까지) */
    const alone = () => {
      const n = w.guest.k;
      for (let timeouts = 0; ;) {
        if (w.guest.duel.actor === 1) { if (!w.guest.request(w.guest.duel.s.pending.k === 'orders' ? ['e'] : botAct(w.guest.duel, w.ais[1]))) break; }
        else if (timeouts++) break;
        else { w.clock.t += DUEL_TIME.orders; w.guest.tick(); }
      }
      w.bus.flush();
      return w.guest.k - n;
    };
    return { ...w, back, beat, alone };
  }
  const same = (a: DuelSync, b: DuelSync) => {
    expect(a.duel.acts).toEqual(b.duel.acts);
    expect(JSON.stringify(a.duel.s)).toBe(JSON.stringify(b.duel.s));
  };

  it('비운 사이의 결정을 받아 이어 간다: 묻는 동안은 방장을 맡지 않고, 놓친 것만 하나씩 더한다', () => {
    const w = hostLeft();
    const had = w.host.k;
    const more = w.alone();
    expect(more).toBeGreaterThan(1);
    expect(w.guest.duel.over).toBe(false);
    expect(w.guest.k).toBe(had + more);
    expect(w.host.k).toBe(had);
    const seen: (DuelAct | null)[] = [];
    w.host.onChange((a) => seen.push(a));
    expect(w.back(5000)).toBe(true);
    expect(w.host.rejoining).toBe(true);
    w.host.setHost(true); // 옛 기록으로 방장을 되찾지 못한다
    expect(w.host.host).toBe(false);
    w.beat();
    expect(w.host.rejoining).toBe(false);
    same(w.host, w.guest);
    expect(seen).toEqual([...w.guest.duel.acts.slice(had), null]);
    expect(w.bus.returned).toEqual([[0, 501]]);
    expect(w.host.timeLeft()).toBe(w.guest.timeLeft());
    // 다시 묻지 않는다
    w.clock.t += REJOIN_POLL_MS;
    w.host.tick();
    expect(w.bus.q.filter((x) => x.m.t === 'need' && x.m.re)).toEqual([]);
  });

  it('길이가 같아도 갈라진 기록이면 남아 있던 상대의 것을 따른다 (번호만 묻는 need 로는 알 수 없다)', () => {
    const w = setup(SEED);
    for (let i = 0; i < 200 && w.host.duel.actor !== 0; i++) w.step();
    expect(w.host.duel.actor).toBe(0);
    // 방장이 끊긴 줄 모르고 자기 명령을 하나 넣었고, 상대는 시간이 다 돼 차례를 넘겼다
    w.bus.gone.add(0);
    const order = botAct(w.host.duel, w.ais[0]);
    if (order[0] === 'e') return;
    w.host.request(order);
    w.guest.setHost(true);
    w.clock.t += DUEL_TIME.orders;
    w.guest.tick();
    w.bus.flush();
    expect(w.host.k).toBe(w.guest.k);
    expect(w.host.duel.acts).not.toEqual(w.guest.duel.acts);
    w.bus.gone.delete(0);
    w.host.reask(60_000);
    w.host.tick();
    w.bus.flush();
    expect(w.host.rejoining).toBe(false);
    expect(w.guest.duel.acts.at(-1)).toEqual(['e']);
    same(w.host, w.guest);
  });

  it('비운 사이 판이 끝났으면 (2분 · 항복) 끝난 기록을 받는다 — 혼자 이어 가지 않는다', () => {
    const w = hostLeft();
    w.clock.t += DUEL_TIME.away;
    w.guest.tick();
    expect(w.guest.duel.result()).toMatchObject({ winner: 1, why: 'resign' });
    w.bus.flush();
    w.back(DUEL_TIME.away);
    w.beat();
    expect(w.host.duel.over).toBe(true);
    expect(w.host.duel.result()).toEqual(w.guest.duel.result());
    // 끝난 판은 다시 묻지 않는다
    expect(w.host.reask(9000)).toBe(false);
    expect(w.host.rejoining).toBe(false);
  });

  it('답이 없으면 묻는 채로 있다가, 화면이 정하면 (keep) 내 기록으로 이어 간다', () => {
    const w = hostLeft();
    const mine = w.host.duel.acts.slice();
    w.bus.gone.add(1); // 상대도 자리에 없다
    w.host.reask(5000);
    w.host.tick();
    w.clock.t += REJOIN_POLL_MS;
    w.host.tick();
    w.bus.flush();
    expect(w.host.rejoining).toBe(true);
    w.host.keep();
    expect(w.host.rejoining).toBe(false);
    expect(w.host.duel.acts).toEqual(mine);
    expect(w.bus.returned).toEqual([]); // 상대가 남아 있던 것이 아니다: 방장 자리를 남겨 둘 까닭이 없다
    w.host.setHost(true);
    expect(w.host.host).toBe(true);
    // 새로고침해서 아직 아무것도 못 받은 기기에는 이어 갈 기록이 없다: 다시 세기만 한다
    const fresh = device(new Bus(), 0, SEED, 0, w.clock, true);
    w.clock.t += 1000;
    expect(fresh.reask(1000)).toBe(false);
    expect(fresh.rejoinAt).toBe(w.clock.t);
    fresh.keep();
    expect(fresh.rejoining).toBe(true);
  });

  it('둘 다 비웠다 돌아와 서로 물으면 기록이 긴 쪽이 답한다 (같으면 청군)', () => {
    for (const ahead of [0, 1] as const) {
      const w = hostLeft();
      if (ahead === 1) { w.clock.t += DUEL_TIME.orders; w.guest.tick(); }
      w.bus.q.length = 0;
      w.back(5000);
      w.guest.reask(5000);
      const want = w.guest.duel.acts.slice();
      w.beat();
      w.clock.t += REJOIN_POLL_MS;
      w.beat();
      expect([w.host.rejoining, w.guest.rejoining]).toEqual([false, false]);
      expect(w.bus.returned).toEqual([[1 - ahead, 500 + ahead]]); // 답을 받은 쪽만
      expect(w.host.duel.acts).toEqual(want);
      same(w.host, w.guest);
    }
  });

  it('끊긴 줄 모르고 내 차례에 넣은 명령은 사라지지 않는다: 상대의 기록을 받은 뒤 다시 요청한다', () => {
    // 방장(0)의 차례에 명령을 둘 넘게 낼 수 있는 때를 찾는다
    for (let seed = 1; seed < 60; seed++) {
      const w = setup(seed);
      for (let i = 0; i < 40 && w.host.duel.actor !== 0; i++) if (!w.step()) break;
      if (w.host.duel.actor !== 0) continue;
      const n = w.guest.k;
      w.bus.gone.add(0); // 보내는 것이 닿지 않는다 (소켓은 아직 끊긴 줄 모른다)
      const orders: DuelAct[] = [];
      for (let i = 0; i < 2 && w.host.duel.actor === 0; i++) { const a = botAct(w.host.duel, w.ais[0]); if (a[0] === 'e') break; if (w.host.request(a)) orders.push(a); }
      if (orders.length < 2 || w.host.duel.actor !== 0) continue;
      expect(w.host.k).toBe(n + 2);
      w.bus.flush();
      expect(w.guest.k).toBe(n);
      // 끊긴 것을 알고 나서 누른 명령 하나 (손님이라 줄을 선다)
      w.host.setHost(false);
      expect(w.host.request(['e'])).toBe(true);
      w.guest.setHost(true);
      w.bus.flush();
      w.bus.gone.delete(0);
      w.host.reask(4000);
      w.host.tick();
      w.bus.flush();
      expect(w.guest.duel.acts.slice(n)).toEqual([...orders, ['e']]);
      same(w.host, w.guest);
      expect(w.host.waiting).toBe(0);
      return;
    }
    throw new Error('명령을 둘 내는 때가 나오지 않음');
  });

  it('상대 없이 상대 차례까지 나아간 기록은 버린다 (남아 있던 상대의 기록이 맞다)', () => {
    const w = setup(SEED);
    for (let i = 0; i < 6; i++) w.step();
    const n = w.guest.k;
    w.bus.gone.add(0);
    // 끊긴 방장이 시간으로 두 사람의 차례를 넘겼다
    for (let i = 0; i < 4; i++) { w.clock.t += DUEL_TIME.orders; w.host.tick(); }
    expect(w.host.k).toBeGreaterThan(n + 1);
    w.guest.setHost(true);
    w.bus.gone.delete(0);
    w.host.reask(240_000);
    w.host.tick();
    w.bus.flush();
    expect(w.host.k).toBe(n);
    same(w.host, w.guest);
    expect(w.host.waiting).toBe(0);
  });

  it('자리를 비운 채인 상대는 자기 기록이 더 짧으면 답하지 않는다 (놓친 것이 있을 수 있다) — 더 길거나 같으면 답한다', () => {
    const w = setup(SEED);
    for (let i = 0; i < 6; i++) w.step();
    // 손님이 화면을 가렸다: 마지막 결정 하나를 놓친 채 멈춰 있다
    w.guest.absent = true;
    w.bus.gone.add(1);
    const n = w.host.k;
    if (w.host.duel.actor === 0) w.host.request(['e']);
    else { w.clock.t += DUEL_TIME.orders; w.host.tick(); }
    w.bus.flush();
    w.bus.gone.delete(1);
    expect([w.host.k, w.guest.k]).toEqual([n + 1, n]);
    const mine = w.host.duel.acts.slice();
    w.host.reask(1000);
    w.host.tick();
    w.bus.flush();
    expect(w.host.rejoining).toBe(true); // 답이 없다 → 화면이 정한다 (keep)
    w.host.keep();
    expect(w.host.duel.acts).toEqual(mine);
    w.host.setHost(true);
    w.bus.flush();
    same(w.host, w.guest);
    // 가린 채라도 더 가졌거나 같으면 답한다
    w.host.reask(1000);
    w.host.tick();
    w.bus.flush();
    expect(w.host.rejoining).toBe(false);
    // 새로고침한 기기(기록 없음)에는 짧아도 답한다
    const fresh = device(w.bus, 0, SEED, 0, w.clock, true);
    w.bus.devs[0] = fresh;
    fresh.tick();
    w.bus.flush();
    expect(fresh.rejoining).toBe(false);
    same(fresh, w.guest);
  });

  it('답을 기다리던 명령은 내가 방장이 되면 스스로 넣는다 (줄 선 것까지 차례대로) · 기록이 짧아지면 옛 번호의 것은 버린다', () => {
    for (let seed = 1; seed < 60; seed++) {
      const w = setup(seed);
      for (let i = 0; i < 40 && w.guest.duel.actor !== 1; i++) if (!w.step()) break;
      if (w.guest.duel.actor !== 1) continue;
      // 낼 명령 둘을 미리 골라 둔다
      const d = new Duel({ seed });
      w.guest.duel.acts.forEach((a) => d.act(a));
      const orders: DuelAct[] = [];
      const ai = new MapAi(1, 'hard', 5);
      for (let i = 0; i < 2 && d.actor === 1; i++) { const a = botAct(d, ai); if (a[0] === 'e') break; d.act(a); orders.push(a); }
      if (orders.length < 2 || d.actor !== 1) continue;
      const n = w.guest.k;
      w.bus.gone.add(0); // 방장이 사라졌다: 요청이 닿지 않는다
      orders.forEach((a) => expect(w.guest.request(a)).toBe(true));
      w.bus.flush();
      expect(w.guest.waiting).toBe(2);
      expect(w.guest.k).toBe(n);
      w.guest.setHost(true);
      expect(w.guest.duel.acts.slice(n)).toEqual(orders);
      expect(w.guest.waiting).toBe(0);
      // 다시 손님이 되어 명령을 하나 더 냈는데, 새 방장의 기록이 더 짧다
      w.guest.setHost(false);
      w.guest.request(['e']);
      expect(w.guest.waiting).toBe(1);
      w.guest.receive({ t: 'sync', g: G, acts: w.guest.duel.acts.slice(0, n), el: 0 });
      expect(w.guest.k).toBe(n);
      expect(w.guest.waiting).toBe(0); // 막힌 채 남으면 뒤에 누른 명령이 모두 줄만 선다
      return;
    }
    throw new Error('명령을 둘 내는 때가 나오지 않음');
  });

  it('답을 못 받은 항복은 판이 끝날 때까지 남는다: 그사이 다른 결정이 들어와도 다시 보내고, 방장이 되면 스스로 넣는다', () => {
    const w = setup(SEED);
    for (let i = 0; i < 6; i++) w.step();
    w.bus.gone.add(1);
    w.guest.request(['q', 1]);
    w.clock.t += DUEL_TIME.orders;
    w.host.tick(); // 손님이 모르는 사이 차례가 넘어간다
    w.bus.flush();
    w.bus.gone.delete(1);
    w.guest.reask(4000);
    w.guest.tick();
    w.bus.flush();
    same(w.host, w.guest);
    expect(w.host.duel.over).toBe(false);
    w.clock.t += REQ_RESEND_MS;
    w.guest.tick();
    w.bus.flush();
    expect(w.host.duel.result()).toMatchObject({ winner: 0, why: 'resign' });
    expect(w.guest.duel.over).toBe(true);
    // 방장이 사라져 내가 방장이 되면
    const x = setup(SEED);
    for (let i = 0; i < 6; i++) x.step();
    x.bus.gone.add(1);
    x.guest.request(['q', 1]);
    x.bus.gone.delete(1);
    x.host.setHost(false);
    x.guest.setHost(true);
    x.bus.flush();
    expect(x.guest.duel.result()).toMatchObject({ winner: 0, why: 'resign' });
    expect(x.host.duel.result()).toEqual(x.guest.duel.result());
  });

  it('내가 비운 동안은 상대의 끊김 시간을 세지 않는다', () => {
    const w = setup(SEED);
    for (let i = 0; i < 6; i++) w.step();
    w.host.setOpponentPresent(false);
    w.clock.t += 50_000; // 상대가 없는 것을 50초 보았다
    w.clock.t += 100_000; // 그 뒤 내가 100초를 비웠다
    w.host.reask(100_000);
    w.host.setOpponentPresent(false);
    w.host.keep();
    w.host.setHost(true);
    w.clock.t += DUEL_TIME.away - 50_000 - 1;
    w.host.tick();
    expect(w.host.duel.over).toBe(false);
    w.clock.t += 1;
    w.host.tick();
    expect(w.host.duel.result()).toMatchObject({ winner: 0, why: 'resign' });
  });
});

describe('다시 들어오기 기록 (net/rejoin.ts)', () => {
  const mem = (): KV & { m: Map<string, string> } => {
    const m = new Map<string, string>();
    return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  };
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  const start: StartMsg = { t: 'start', no: 5, seed: 99, players: [{ id: A, name: '가', side: 0, general: 'rat' }, { id: B, name: '나', side: 1, general: 'horse' }], rules: ROOM_VERSION };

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
    saveMatch(A, { code: 'abcd23', start: { ...start, rules: ROOM_VERSION - 1 }, at: 1000 }, st);
    expect(loadMatch(A, 1000, st)).toBeNull();
    expect(st.m.size).toBe(0);
    const { rules: _r, ...noRules } = start;
    saveMatch(A, { code: 'abcd23', start: noRules as StartMsg, at: 1000 }, st);
    expect(loadMatch(A, 1000, st)).toBeNull();
    saveMatch(A, { code: 'abcd23', start, at: 1000 }, st);
    expect(loadMatch(A, 1000, st, ROOM_VERSION + 1)).toBeNull();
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
