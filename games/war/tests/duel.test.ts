import { describe, expect, it } from 'vitest';
import {
  BattleAi, DUEL_TIME, checkPvpReport, Duel, LogWriter, MapAi, VerifyError, WAR_RULES, actionBot, createAction, createBattle, mixSeed, replayDuel, stepAction, stepBattle, verifyDuel,
  type DuelAct, type Side,
} from '../src/rules.ts';
import { DuelSync, POLL_MS, REQ_RESEND_MS, TickStream, closeOnDecision, decodeTicks, encodeTicks, joinBattleLogs, packTick, unpackTick, type SyncMsg } from '../src/net/duelSync.ts';
import { why } from './helpers.ts';

/** 진영 side 사람 대신 AI 가 낼 결정 (지도 · 습격 · 요새 · 열차) */
function botAct(d: Duel, side: Side, ai: MapAi, actions: boolean): DuelAct {
  const p = d.s.pending;
  if (p.k === 'orders') {
    const o = ai.nextOrder(d.s);
    return o.t === 'move' ? ['m', o.army, o.to] : o.t === 'merge' ? ['g', o.a, o.b] : o.t === 'split' ? ['s', o.army, o.f.inf, o.f.cav, o.f.art] : ['e'];
  }
  if (p.k === 'raid') return ['r', actions ? 1 : 0];
  const w = new LogWriter();
  if (actions) {
    const a = createAction(d.actionConfig());
    while (!a.result) {
      const bits = actionBot(a);
      w.push(bits);
      stepAction(a, bits);
    }
  }
  void side;
  return [p.k === 'fort' ? 'f' : 't', w.toString()];
}

/** 두 팀 모두 전투 AI 로 직접 싸운 기록 */
function playBattle(d: Duel): DuelAct {
  const cfg = d.battleConfig();
  const b = createBattle(cfg);
  const a0 = new BattleAi(0, 'hard', mixSeed(cfg.seed, 11));
  const a1 = new BattleAi(1, 'normal', mixSeed(cfg.seed, 12));
  const w0 = new LogWriter();
  const w1 = new LogWriter();
  while (!b.result) {
    const x = a0.next(b);
    const y = a1.next(b);
    w0.push(x);
    w1.push(y);
    stepBattle(b, x, y);
  }
  return ['b', 1, w0.toString(), w1.toString()];
}

function autoDuel(seed: number, opts: { live: boolean; actions: boolean }) {
  const d = new Duel({ seed });
  const ais = [new MapAi(0, 'hard', mixSeed(seed, 1)), new MapAi(1, 'normal', mixSeed(seed, 2))];
  let n = 0;
  while (!d.over) {
    const p = d.s.pending;
    if (p.k === 'battle') d.act(opts.live && n++ % 2 === 0 ? playBattle(d) : ['b', 0]);
    else d.act(botAct(d, (p as { side: Side }).side, ais[(p as { side: Side }).side], opts.actions));
  }
  return d;
}

describe('1:1 대전 엔진 (Duel)', () => {
  it('두 사람 판은 끝나고, 기록으로 다시 돌리면 같은 결과', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const d = autoDuel(seed * 31, { live: true, actions: seed % 2 === 0 });
      const r = d.result()!;
      expect(['capital', 'wipe', 'regions']).toContain(r.why);
      expect(verifyDuel({ seed: seed * 31 }, { rules: WAR_RULES, log: JSON.parse(JSON.stringify(d.acts)) })).toEqual(r);
    }
  });

  it('항복 · 끝나지 않은 기록 · 옛 규칙 · 엉뚱한 결정', () => {
    const d = new Duel({ seed: 9 });
    const first = d.actor!;
    expect(why(() => d.act(['q', 2 as Side]))).toBe('bad act');
    expect(why(() => d.act(['b', 0]))).toBe('bad act');
    d.act(['e']);
    expect(d.actor).toBe(1 - first);
    d.act(['q', first]);
    expect(d.result()).toMatchObject({ winner: 1 - first, why: 'resign' });
    expect(replayDuel({ seed: 9 }, d.acts).winner).toBe(1 - first);
    expect(why(() => replayDuel({ seed: 9 }, [['e']]))).toBe('not over');
    expect(why(() => verifyDuel({ seed: 9 }, { rules: WAR_RULES - 1, log: d.acts }))).toBe('old rules');
    expect(why(() => d.act(['e']))).toBe('after end');
    expect(new VerifyError('x')).toBeInstanceOf(Error);
  });
});

describe('틱 묶음', () => {
  it('encodeTicks / decodeTicks / TickStream', () => {
    const v = [1, 1, 1, 200, 16383, 0, 0];
    expect(decodeTicks(encodeTicks(v))).toEqual(v);
    expect(decodeTicks('zzzzzz.1')).toBeNull(); // 상한(두 팀 14비트씩) 넘음
    expect(decodeTicks('zzzzzzz.1')).toBeNull();
    expect(decodeTicks(encodeTicks([packTick(16383, 16383)]))).toEqual([packTick(16383, 16383)]);
    expect(unpackTick(packTick(10239, 4100))).toEqual([10239, 4100]);
    const tx = new TickStream();
    const rx = new TickStream();
    for (const x of v.slice(0, 4)) tx.push(x);
    const c1 = tx.chunk()!;
    for (const x of v.slice(4)) tx.push(x);
    const c2 = tx.chunk()!;
    expect(rx.add(c2.from, c2.d)).toBe('gap');
    expect(rx.add(c1.from, c1.d)).toBe('ok');
    expect(rx.add(c2.from, c2.d)).toBe('ok');
    expect(rx.add(c1.from, c1.d)).toBe('ok'); // 같은 것 다시 = 그대로
    const got: number[] = [];
    for (let x = rx.next(); x !== null; x = rx.next()) got.push(x);
    expect(got).toEqual(v);
    // 이미 꺼낸 곳이 바뀌면 처음부터
    expect(rx.add(1, encodeTicks([5]))).toBe('reset');
    expect(rx.read).toBe(0);
    expect(joinBattleLogs([1, 2], [3, 4, 5])).toEqual([1 + 3 * 16384, 2 + 4 * 16384]);
  });
});

// ---------------------------------------------------------------- 두 기기

class Bus {
  q: { to: number; m: SyncMsg }[] = [];
  devs: DuelSync[] = [];
  drop = 0;
  cut = false;
  send(from: number, m: SyncMsg) {
    if (this.cut) return;
    for (let i = 0; i < this.devs.length; i++) if (i !== from) this.q.push({ to: i, m: JSON.parse(JSON.stringify(m)) });
  }
  flush(rand?: () => number) {
    for (let guard = 0; this.q.length && guard < 100000; guard++) {
      const { to, m } = this.q.shift()!;
      if (rand && rand() < this.drop && m.t === 'act') continue;
      this.devs[to].receive(m);
    }
  }
}

function pair(seed: number, clock: { t: number }, onRefuse?: (a: DuelAct) => void) {
  const bus = new Bus();
  const host = new DuelSync({ gameId: 'room1:1', setup: { seed }, me: 0, send: (m) => bus.send(0, m), now: () => clock.t });
  const guest = new DuelSync({ gameId: 'room1:1', setup: { seed }, me: 1, send: (m) => bus.send(1, m), now: () => clock.t, onRefuse });
  bus.devs = [host, guest];
  host.setHost(true);
  bus.flush();
  return { bus, host, guest, devs: [host, guest] as const };
}

describe('1:1 대전 동기화 (메모리 전송)', () => {
  it('두 기기가 같은 결정 흐름으로 같은 판을 계산한다 (손님 결정은 방장을 거친다, 메시지 일부를 잃어도)', () => {
    for (const seed of [3, 8, 21]) {
      const clock = { t: 0 };
      const { bus, devs } = pair(seed, clock);
      const ais = [new MapAi(0, 'hard', mixSeed(seed, 1)), new MapAi(1, 'hard', mixSeed(seed, 2))];
      let r = seed;
      const rand = () => ((r = (r * 1103515245 + 12345) >>> 0) / 2 ** 32);
      bus.drop = 0.1;
      for (let step = 0; step < 4000 && !devs[0].duel.over; step++) {
        clock.t += 50;
        const d0 = devs[0].duel;
        const p = d0.s.pending;
        if (p.k === 'battle') {
          // 전투는 방장 tick 이 바로 연다 (고르기 없음)
          if (devs[0].live) devs[0].request(playBattle(d0));
        } else {
          const who = (p as { side: Side }).side;
          const dev = devs[who];
          // 손님은 자기 기기 상태를 보고 결정한다 (뒤처졌으면 따라잡을 때까지 기다린다)
          if (dev.duel.acts.length === d0.acts.length) dev.request(botAct(dev.duel, who, ais[who], step % 2 === 0));
        }
        bus.flush(rand);
        // 잃은 act 는 다음 act 의 번호로 알아채고 sync 로 채운다
        if (step % 20 === 0) {
          bus.drop = 0;
          devs[0].receive({ t: 'need', g: 'room1:1', have: 0 });
          bus.flush();
          bus.drop = 0.1;
        }
        devs[0].tick();
      }
      bus.drop = 0;
      devs[0].receive({ t: 'need', g: 'room1:1', have: 0 });
      bus.flush();
      expect(devs[0].duel.over).toBe(true);
      expect(devs[1].duel.acts).toEqual(devs[0].duel.acts);
      expect(JSON.stringify(devs[1].duel.s)).toBe(JSON.stringify(devs[0].duel.s));
      expect(replayDuel({ seed }, devs[0].duel.acts)).toEqual(devs[0].duel.result());
    }
  });

  it('손님은 자기 차례가 아니면 결정을 못 내고, 방장은 상대 진영 결정을 대신 받지 않는다', () => {
    const clock = { t: 0 };
    const { bus, host, guest } = pair(5, clock);
    const turn = host.duel.actor!;
    const other = turn === 0 ? guest : host;
    expect(other.request(['e'])).toBe(false);
    // 손님이 상대 진영 항복을 보내도 무시
    host.receive({ t: 'req', g: 'room1:1', n: host.k, a: ['q', 0], side: 1 });
    bus.flush();
    expect(host.duel.over).toBe(false);
    // 다른 판 메시지도 무시
    guest.receive({ t: 'act', g: 'other:1', n: 0, a: ['e'] });
    expect(guest.k).toBe(0);
  });

  it('60초가 지나면 방장이 턴을 끝낸다 (상대 차례도)', () => {
    const clock = { t: 0 };
    const { bus, host, guest } = pair(5, clock);
    const first = host.duel.actor!;
    expect(host.timeLeft()).toBe(DUEL_TIME.orders);
    clock.t += DUEL_TIME.orders - 1;
    host.tick();
    bus.flush();
    expect(host.duel.actor).toBe(first);
    clock.t += 1;
    host.tick();
    bus.flush();
    expect(host.duel.actor).toBe(1 - first);
    expect(guest.duel.actor).toBe(1 - first);
    expect(host.duel.acts).toEqual([['e']]);
    // 다음 차례도 60초
    clock.t += DUEL_TIME.orders;
    host.tick();
    bus.flush();
    expect(guest.duel.acts).toEqual([['e'], ['e']]);
    // 손님은 시간을 재지 않는다
    clock.t += DUEL_TIME.orders * 3;
    guest.tick();
    bus.flush();
    expect(guest.duel.acts.length).toBe(2);
  });

  it('상대가 2분 넘게 없으면 남은 사람이 이긴다 · 돌아오면 그대로', () => {
    const clock = { t: 0 };
    const { bus, host, guest } = pair(6, clock);
    host.setOpponentPresent(false);
    clock.t += 50_000;
    host.setOpponentPresent(true);
    clock.t += 100_000;
    host.tick();
    expect(host.duel.over).toBe(false);
    host.setOpponentPresent(false);
    clock.t += DUEL_TIME.away - 1;
    host.tick();
    expect(host.duel.over).toBe(false);
    clock.t += 1;
    // 그 사이 턴 시간 끝 처리가 먼저 일어나도 된다 — 끊김 판정이 우선
    host.tick();
    bus.flush();
    expect(host.duel.result()).toMatchObject({ winner: 0, why: 'resign' });
    expect(guest.duel.result()).toMatchObject({ winner: 0, why: 'resign' });
  });

  it('방장이 바뀌면 새 방장이 기록을 이어받아 시간을 잰다 (숨긴 탭)', () => {
    const clock = { t: 0 };
    const { bus, host, guest } = pair(7, clock);
    // 방장이 숨김 → 손님이 방장
    host.setHost(false);
    guest.setHost(true);
    bus.flush();
    clock.t += DUEL_TIME.orders;
    guest.tick();
    bus.flush();
    expect(host.duel.acts).toEqual([['e']]);
    expect(guest.duel.acts).toEqual([['e']]);
    // 손님 쪽(옛 방장)이 결정을 보내면 새 방장이 받는다
    const actor = guest.duel.actor!;
    const dev = actor === 0 ? host : guest;
    expect(dev.request(['e'])).toBe(true);
    bus.flush();
    expect(host.duel.acts.length).toBe(2);
    expect(guest.duel.acts.length).toBe(2);
  });

  it('전투: 고르기 없이 방장이 바로 실시간 전투를 열고(bgo), 결과는 두 팀 입력 기록 [\'b\', 1, …]', () => {
    const clock = { t: 0 };
    const { bus, host, guest, devs } = pair(21, clock);
    const ais = [new MapAi(0, 'hard', 1), new MapAi(1, 'hard', 2)];
    let opened = -1;
    guest.onBattle((k) => (opened = k));
    let battles = 0;
    for (let i = 0; i < 3000 && !host.duel.over && battles < 2; i++) {
      const p = host.duel.s.pending;
      if (p.k === 'battle') {
        expect(host.live).toBeNull();
        expect(host.timeLeft()).toBeNull();
        host.tick();
        bus.flush();
        expect(host.live).toEqual({ k: host.k });
        expect(opened).toBe(host.k);
        expect(guest.live).toEqual(host.live);
        // 손님은 전투 결과를 낼 수 없다
        expect(guest.request(playBattle(guest.duel))).toBe(false);
        host.request(playBattle(host.duel));
        bus.flush();
        expect(guest.duel.acts).toEqual(host.duel.acts);
        expect(host.duel.acts.at(-1)?.[0]).toBe('b');
        expect(host.duel.acts.at(-1)?.[1]).toBe(1);
        expect(guest.live).toBeNull();
        battles++;
        continue;
      }
      const dev = devs[(p as { side: Side }).side];
      dev.request(botAct(dev.duel, (p as { side: Side }).side, ais[(p as { side: Side }).side], false));
      bus.flush();
    }
    expect(battles).toBe(2);
  });

  it('옛 기록의 [\'b\', 0] (계산 자동 전투) 도 그대로 다시 돌려진다', () => {
    const d = autoDuel(17, { live: false, actions: false });
    expect(d.acts.some((a) => a[0] === 'b' && a[1] === 0)).toBe(true);
    expect(replayDuel({ seed: 17 }, d.acts)).toEqual(d.result());
  });

  /** 손님(홍군) 차례까지 진행하고, 손님 기기에서 이어서 낼 명령 몇 개 (마지막은 턴 끝) */
  function guestTurn(seed: number) {
    const clock = { t: 0 };
    const refused: DuelAct[] = [];
    const p = pair(seed, clock, (a) => refused.push(a));
    if (p.host.duel.actor === 0) {
      p.host.request(['e']);
      p.bus.flush();
    }
    expect(p.guest.duel.actor).toBe(1);
    const clone = new Duel({ seed });
    for (const a of p.guest.duel.acts) clone.act(a);
    const ai = new MapAi(1, 'hard', mixSeed(seed, 9));
    const orders: DuelAct[] = [];
    for (let i = 0; i < 4 && clone.actor === 1 && clone.s.pending.k === 'orders'; i++) {
      const a = botAct(clone, 1, ai, false);
      if (a[0] === 'e' && i < 3) continue;
      clone.act(a);
      orders.push(a);
      if (a[0] === 'e') break;
    }
    return { ...p, clock, refused, orders };
  }

  it('손님이 빨리 여러 명령을 내도 하나씩 줄 세워 보내 모두 들어간다', () => {
    for (const seed of [4, 11, 19]) {
      const { bus, host, guest, orders } = guestTurn(seed);
      expect(orders.length).toBeGreaterThanOrEqual(2);
      const before = host.k;
      for (const a of orders) expect(guest.request(a)).toBe(true);
      // 아직 방장 답이 없으니 하나만 나가고 나머지는 줄에
      expect(bus.q.filter((x) => x.m.t === 'req').length).toBe(1);
      expect(guest.waiting).toBe(orders.length);
      bus.flush();
      expect(host.duel.acts.slice(before)).toEqual(orders);
      expect(guest.duel.acts).toEqual(host.duel.acts);
      expect(guest.waiting).toBe(0);
    }
  });

  it('줄 선 명령이 그 사이 못 내는 것이 되면 방장이 거절하고(no) 다음으로 넘어간다', () => {
    const { bus, host, guest, orders, refused } = guestTurn(4);
    const mv = orders.find((a) => a[0] === 'm');
    expect(mv).toBeTruthy();
    const before = host.k;
    // 같은 부대를 두 번 움직이기 → 두 번째는 방장이 못 넣는다
    guest.request(mv!);
    guest.request(mv!);
    guest.request(['e']);
    bus.flush();
    expect(refused).toEqual([mv]);
    expect(host.duel.acts.slice(before)).toEqual([mv, ['e']]);
    expect(guest.duel.acts).toEqual(host.duel.acts);
  });

  it('손님의 명령 · 항복을 잃어도 답이 없으면 다시 보낸다 (같은 명령이 두 번 들어가지는 않는다)', () => {
    const { bus, host, guest, clock, orders } = guestTurn(11);
    const before = host.k;
    bus.cut = true;
    guest.request(orders[0]);
    bus.cut = false;
    bus.flush();
    expect(host.k).toBe(before);
    clock.t += REQ_RESEND_MS;
    guest.tick();
    bus.flush();
    expect(host.duel.acts.slice(before)).toEqual([orders[0]]);
    // 방장의 act 를 잃고 손님이 다시 보내면: 방장은 두 번 넣지 않고 기록을 보내 준다
    bus.cut = false;
    guest.request(orders[1] ?? ['e']);
    const n = host.k;
    host.receive(bus.q.shift()!.m); // req → 방장이 넣는다
    bus.q.length = 0; // act 를 잃음
    expect(host.k).toBe(n + 1);
    clock.t += REQ_RESEND_MS;
    guest.tick();
    bus.flush();
    expect(host.k).toBe(n + 1);
    expect(guest.duel.acts).toEqual(host.duel.acts);
    // 항복: 줄을 건너뛰고 잃어도 다시 보낸다
    if (guest.duel.actor === 1) {
      guest.request(['e']);
      guest.request(['e']);
    }
    bus.cut = true;
    guest.request(['q', 1]);
    bus.cut = false;
    clock.t += REQ_RESEND_MS;
    guest.tick();
    bus.flush();
    expect(host.duel.result()).toMatchObject({ winner: 0, why: 'resign' });
    expect(guest.duel.over).toBe(true);
  });

  it('판을 끝내는 마지막 act 를 손님이 놓쳐도 몇 초마다 묻기(need)로 끝을 받는다', () => {
    const clock = { t: 0 };
    const { bus, host, guest } = pair(13, clock);
    bus.cut = true;
    host.request(['q', 0]);
    bus.cut = false;
    expect(host.duel.over).toBe(true);
    expect(guest.duel.over).toBe(false);
    // 같은 번호면 방장은 답하지 않는다 (기록 전체를 괜히 보내지 않게)
    guest.receive({ t: 'act', g: 'room1:1', n: 99, a: ['e'] }); // 엉뚱한 번호 → need (방장 답 = sync)
    bus.q.length = 0;
    clock.t += POLL_MS;
    guest.tick();
    expect(bus.q.some((x) => x.m.t === 'need')).toBe(true);
    bus.flush();
    expect(guest.duel.over).toBe(true);
    expect(guest.duel.acts).toEqual(host.duel.acts);
    // 끝난 뒤에는 묻지 않는다
    clock.t += POLL_MS;
    guest.tick();
    expect(bus.q.length).toBe(0);
    // 방장은 같은 번호의 need 에는 답하지 않는다
    host.receive({ t: 'need', g: 'room1:1', have: host.k });
    expect(bus.q.length).toBe(0);
    // 방장의 resendAll (판 끝에 몇 번 더)
    host.resendAll();
    expect(bus.q.map((x) => x.m.t)).toEqual(['sync']);
  });

  it('전투 · 요새 · 열차 화면: 결정이 들어오면 끝 장면이 이미 지나갔어도 닫는다', () => {
    expect(closeOnDecision(false, false)).toBe(true); // 아직 진행 중 → 닫기
    expect(closeOnDecision(true, false)).toBe(false); // 끝 장면 중 → onEnd 가 닫는다
    expect(closeOnDecision(true, true)).toBe(true); // onEnd 가 먼저 불렸다(손님 공격 · 손님 전투) → 지금 닫기
  });
});

describe('war-finish 1:1 검사 (checkPvpReport)', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  it('기록을 다시 돌려 이긴 사람 · 진 사람을 정한다', () => {
    const d = autoDuel(31, { live: true, actions: true });
    const r = d.result()!;
    const body = { mode: 'pvp', rules: WAR_RULES, room: 'abcd23:1733000000000', seed: 31, players: [A, B], log: JSON.parse(JSON.stringify(d.acts)) };
    const c = checkPvpReport(body, B);
    expect(c.ok).toBe(true);
    if (c.ok && !('draw' in c)) {
      expect(c.winner).toBe(r.winner === 0 ? A : B);
      expect(c.loser).toBe(r.winner === 0 ? B : A);
      expect(c.turns).toBe(r.turns);
    }
    // 항복 판
    const q = new Duel({ seed: 4 });
    q.act(['q', 1]);
    const c2 = checkPvpReport({ ...body, seed: 4, log: q.acts }, A);
    expect(c2).toMatchObject({ ok: true, winner: A, loser: B });
  });
  it('거절: 남의 판 · 모양 · 옛 규칙 · 끝나지 않은 기록 · 바꾼 기록', () => {
    const q = new Duel({ seed: 4 });
    q.act(['q', 1]);
    const body = { mode: 'pvp', rules: WAR_RULES, room: 'abcd23:1', seed: 4, players: [A, B], log: q.acts };
    expect(checkPvpReport(body, '33333333-3333-4333-8333-333333333333')).toMatchObject({ ok: false, error: 'not a player', status: 403 });
    expect(checkPvpReport({ ...body, room: 'AB' }, A)).toMatchObject({ ok: false, error: 'bad game' });
    expect(checkPvpReport({ ...body, players: [A, A] }, A)).toMatchObject({ ok: false, error: 'bad game' });
    expect(checkPvpReport({ ...body, seed: 1.5 }, A)).toMatchObject({ ok: false, error: 'bad game' });
    expect(checkPvpReport({ ...body, rules: WAR_RULES + 1 }, A)).toMatchObject({ ok: false, error: 'old rules', status: 409 });
    expect(checkPvpReport({ ...body, log: [['e']] }, A)).toMatchObject({ ok: false, error: 'not over' });
    expect(checkPvpReport({ ...body, log: [['b', 1, '', '']] }, A)).toMatchObject({ ok: false, error: 'bad act' });
  });
});
