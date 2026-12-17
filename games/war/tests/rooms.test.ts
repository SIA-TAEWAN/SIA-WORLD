import { describe, expect, it } from 'vitest';
import { ROOM_VERSION, WarRoom, canStart, cleanMeta, cleanStart, hostOf, roomsFrom, rulesGap, sideOwner, type MemberInfo, type StartMsg } from '../src/net/rooms.ts';
import type { Channel, Member, NetMsg } from '../src/net/channel.ts';
import { WAR_RULES } from '../src/rules.ts';
import { createLocalApi, type Store } from '../src/net/api.ts';

const m = (id: string, at: number, o: Partial<MemberInfo> = {}): MemberInfo => ({ id, at, name: id, side: -1, general: 'rat', ready: false, away: false, title: '', busy: false, rules: ROOM_VERSION, ...o });

/** 한 방 채널을 흉내 낸다 (presence · broadcast 를 곧바로 전한다) */
function bus() {
  type Sub = { key: string; meta: unknown; pres: (l: Member<unknown>[]) => void; msg: (m: NetMsg) => void };
  const subs: Sub[] = [];
  const list = () => subs.filter(s => s.meta).map(s => ({ key: s.key, meta: s.meta }));
  const sent: NetMsg[] = [];
  function make<M>(_name: string, key: string): Channel<M> {
    const me: Sub = { key, meta: null, pres: () => undefined, msg: () => undefined };
    subs.push(me);
    const flush = () => subs.forEach(s => s.pres(list()));
    return {
      onPresence: cb => { me.pres = cb as unknown as Sub['pres']; },
      onMessage: cb => { me.msg = cb; },
      join: async meta => { me.meta = meta; flush(); },
      track: async meta => { me.meta = meta; flush(); },
      send: msg => { sent.push(msg); subs.filter(s => s !== me).forEach(s => s.msg(JSON.parse(JSON.stringify(msg)))); },
      leave: async () => { me.meta = null; flush(); },
      connected: () => true,
    };
  }
  return { make, sent };
}

describe('1:1 대전 방 규칙', () => {
  it('진영은 먼저 들어온 사람 것, 둘 다 준비 + 진영이 갈리면 시작', () => {
    const a = m('a', 1, { side: 0, ready: true });
    const b = m('b', 2, { side: 0, ready: true });
    expect(sideOwner([b, a], 0)).toBe('a');
    expect(canStart([a, b])).toBe(false);
    expect(canStart([a, { ...b, side: 1 }])).toBe(true);
    expect(canStart([a, { ...b, side: 1, ready: false }])).toBe(false);
    expect(canStart([a])).toBe(false);
  });
  it('방장 = 먼저 들어온 사람, 숨긴 탭(away)은 방장을 넘긴다', () => {
    const a = m('a', 1);
    const b = m('b', 2);
    expect(hostOf([b, a])).toBe('a');
    expect(hostOf([{ ...a, away: true }, b])).toBe('b');
    expect(hostOf([{ ...a, away: true }, { ...b, away: true }])).toBe('a');
    // 세 번째 사람은 자리가 없다 (방장도 못 한다)
    expect(hostOf([{ ...a, away: true }, { ...b, away: true }, m('c', 3)])).toBe('a');
  });
  it('방 목록 · 시작 알림 검사', () => {
    const rooms = roomsFrom([
      { key: 'a', meta: { name: '가', room: 'abcd12', title: '', at: 1, busy: false } },
      { key: 'b', meta: { name: '나', room: 'abcd12', title: '', at: 2, busy: false } },
      { key: 'c', meta: { name: '다', room: 'zzzz99', title: '한판', at: 3, busy: false } },
      { key: 'd', meta: { name: '라', room: null, title: '', at: 4, busy: false } },
    ]);
    expect(rooms.map(r => [r.code, r.count, r.open, r.title])).toEqual([['zzzz99', 1, true, '한판'], ['abcd12', 2, false, '가의 방']]);
    expect(cleanStart({ t: 'start', no: 1, seed: 5, players: [{ id: 'a', side: 0 }, { id: 'b', side: 0 }] })).toBeNull();
    expect(cleanStart({ t: 'start', no: 1, seed: 5, players: [{ id: 'a', side: 0, name: 'x', general: 'ox' }, { id: 'b', side: 1 }] })?.players[1]).toMatchObject({ id: 'b', side: 1, general: 'rat' });
    // 규칙 판본: 실린 값 그대로, 옛 메시지(없음)는 0
    expect(cleanStart({ t: 'start', no: 1, seed: 5, rules: 7, players: [{ id: 'a', side: 0 }, { id: 'b', side: 1 }] })?.rules).toBe(7);
    expect(cleanStart({ t: 'start', no: 1, seed: 5, players: [{ id: 'a', side: 0 }, { id: 'b', side: 1 }] })?.rules).toBe(0);
  });

  it('규칙 판본이 다르면 시작하지 않고, 옛 판본 쪽을 알려 준다', () => {
    const a = m('a', 1, { side: 0, ready: true });
    const b = m('b', 2, { side: 1, ready: true });
    expect(canStart([a, b])).toBe(true);
    expect(canStart([a, { ...b, rules: ROOM_VERSION - 1 }])).toBe(false);
    // 서버가 여는 판 전의 탭 (rules = WAR_RULES) 과는 짝이 되지 않고, 옛 탭에 새로고침을 안내한다
    expect(canStart([a, { ...b, rules: WAR_RULES }])).toBe(false);
    expect(rulesGap([{ ...a, rules: WAR_RULES }, b], 'a')).toBe('mine');
    expect(canStart([a, { ...b, rules: undefined }])).toBe(false); // 판본을 싣지 않는 옛 탭
    expect(rulesGap([a, b], 'a')).toBeNull();
    expect(rulesGap([a], 'a')).toBeNull();
    expect(rulesGap([a, { ...b, rules: ROOM_VERSION + 1 }], 'a')).toBe('mine');
    expect(rulesGap([a, { ...b, rules: ROOM_VERSION + 1 }], 'b')).toBe('theirs');
    expect(rulesGap([a, { ...b, rules: undefined }], 'a')).toBe('theirs');
  });

  it('방: 판본이 다르면 시작하지 않고, 다른 판본의 시작 알림 · 이어 하기도 받지 않는다', async () => {
    const { make, sent } = bus();
    let t = 100;
    const now = () => t++;
    const host = new WarRoom(make, 'abcd23', { id: 'a', name: 'A' }, 'rat', '', now);
    const old = new WarRoom(make, 'abcd23', { id: 'b', name: 'B' }, 'horse', '', now, ROOM_VERSION - 1);
    await host.join();
    await old.join();
    const refused: number[] = [];
    old.onRulesRefused = r => refused.push(r);
    host.setSide(0, 'rat');
    old.setSide(1, 'horse');
    host.setReady(true);
    old.setReady(true);
    expect(host.current).toBeNull(); // 방장이 판본 차이를 보고 시작하지 않는다
    expect(sent.some(x => x.t === 'start')).toBe(false);
    // 판본 검사를 모르는 방장이 보낸 시작 알림도 받지 않고 준비를 푼다
    const msg: StartMsg = { t: 'start', no: 999, seed: 1, rules: ROOM_VERSION, players: [{ id: 'a', name: 'A', side: 0, general: 'rat' }, { id: 'b', name: 'B', side: 1, general: 'horse' }] };
    host.send(msg);
    host.send(msg); // 다시 보내기는 한 번만 알린다
    expect(old.current).toBeNull();
    expect(old.mine.ready).toBe(false);
    expect(refused).toEqual([ROOM_VERSION]);
    // 이어 하기도 판본이 다르면 받지 않는다
    const re = new WarRoom(make, 'zzzz23', { id: 'b', name: 'B' }, 'horse', '', now, ROOM_VERSION - 1);
    expect(re.resume(msg)).toBe(false);
    const re2 = new WarRoom(make, 'zzzz24', { id: 'b', name: 'B' }, 'horse', '', now);
    expect(re2.resume(msg)).toBe(true);
  });

  it('방: 같은 판본이면 시작한다 (시작 알림에 판본)', async () => {
    const { make, sent } = bus();
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(make, 'abcd23', { id: 'a', name: 'A' }, 'rat', '', now);
    const b = new WarRoom(make, 'abcd23', { id: 'b', name: 'B' }, 'horse', '', now);
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    expect(a.current?.rules).toBe(ROOM_VERSION);
    expect(b.current?.no).toBe(a.current?.no);
    expect(sent.find(x => x.t === 'start')?.rules).toBe(ROOM_VERSION);
    await a.leave();
    await b.leave();
  });
});

describe('1:1 판은 서버가 연다 (178_war_pvp_match.sql)', () => {
  const mem = (): Store => {
    const m = new Map<string, string>();
    return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
  };
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  const tick = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)); };
  /** 같은 '서버'(저장소)를 쓰는 두 사람의 api */
  function pair() {
    const store = mem();
    const apiA = createLocalApi(store, 'k', { me: A });
    const apiB = createLocalApi(store, 'k', { me: B });
    return { apiA, apiB };
  }

  it('방장이 서버에서 받은 번호 · 씨앗으로 시작하고, 손님은 서버 판에 들어간 뒤 같은 판을 시작한다', async () => {
    const { make, sent } = bus();
    const { apiA, apiB } = pair();
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '', now);
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '', now);
    const opened: [string, string, number][] = [];
    a.server = { open: (c, o, sd) => { opened.push([c, o, sd]); return apiA.pvpOpen(c, o, sd); }, join: k => apiA.pvpJoin(k) };
    b.server = { open: (c, o, sd) => apiB.pvpOpen(c, o, sd), join: k => apiB.pvpJoin(k) };
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    expect(a.current).toBeNull(); // 서버 답을 기다린다
    await tick();
    expect(opened).toEqual([['abcd23', B, 0]]);
    expect(a.current).not.toBeNull();
    expect(b.current).toEqual(a.current);
    expect(sent.filter(x => x.t === 'start')).toHaveLength(1);
    // 손님이 들어간 판이라 기록을 받는다 (둘 다 보내도 한 번)
    const room = `abcd23:${a.current!.no}`;
    const log = [['q', 1]] as never;
    const r1 = await apiB.pvpFinish({ room, seed: 0, players: ['x', 'y'], log }, B);
    expect(r1?.error).toBeUndefined();
    expect(r1).toMatchObject({ recorded: true, winner: 0 });
    expect(await apiA.pvpFinish({ room, seed: 0, players: [A, B], log }, A)).toMatchObject({ recorded: false, winner: 0 });
  });

  it('서버가 열지 않은 판 · 손님이 들어가지 않은 판은 기록하지 않는다', async () => {
    const { apiA, apiB } = pair();
    const log = [['q', 1]] as never;
    expect(await apiA.pvpFinish({ room: 'abcd23:1', seed: 0, players: [A, B], log }, A)).toMatchObject({ recorded: false, error: 'no game' });
    const o = await apiA.pvpOpen('abcd23', B, 0);
    const room = `abcd23:${o!.no}`;
    expect(await apiA.pvpFinish({ room, seed: 0, players: [A, B], log }, A)).toMatchObject({ recorded: false, error: 'not joined' });
    // 방장은 자기 판에 손님으로 들어갈 수 없다
    expect(await apiA.pvpJoin(room)).toBeNull();
    expect(await apiB.pvpJoin(room)).toMatchObject({ seed: o!.seed, players: [A, B] });
  });

  it('테스트 모드 pvpJoin: 방장이 쓴 판이 손님 탭에 늦게 보여도 기다렸다가 들어간다', async () => {
    // 두 탭은 localStorage 를 같이 쓰지만 방장 탭이 쓴 값이 손님 탭에 조금 늦게 보일 수 있다 (E2E war-pvp 가 가끔 깨지던 까닭)
    const host = mem();
    const guest = mem();
    const apiA = createLocalApi(host, 'k', { me: A });
    let waits = 0;
    const apiB = createLocalApi(guest, 'k', { me: B, wait: async () => { if (++waits === 3) guest.setItem('k', host.getItem('k')!); } });
    const o = await apiA.pvpOpen('abcd23', B, 0);
    expect(await apiB.pvpJoin(`abcd23:${o!.no}`)).toMatchObject({ seed: o!.seed, players: [A, B] });
    expect(waits).toBe(3);
  });

  it('테스트 모드 pvpJoin: 끝내 안 보이는 판은 몇 번 기다린 뒤 null (끝없이 기다리지 않는다)', async () => {
    let waits = 0;
    const api = createLocalApi(mem(), 'k', { me: B, wait: async () => { waits++; } });
    expect(await api.pvpJoin('abcd23:1')).toBeNull();
    expect(waits).toBeGreaterThan(0);
    expect(waits).toBeLessThan(20);
  });

  it('손님: 서버 판과 다른 시작 알림은 받지 않고 refuse 를 보내 방장도 방으로 돌아간다', async () => {
    const { make, sent } = bus();
    const { apiA, apiB } = pair();
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '', now);
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '', now);
    // 방장이 서버 씨앗과 다른 씨앗을 보낸다
    a.server = { open: async (c, o, sd) => { const r = await apiA.pvpOpen(c, o, sd); return r && { ...r, seed: r.seed + 1 }; }, join: k => apiA.pvpJoin(k) };
    b.server = { open: (c, o, sd) => apiB.pvpOpen(c, o, sd), join: k => apiB.pvpJoin(k) };
    const refusedA: boolean[] = [];
    const refusedB: boolean[] = [];
    a.onRefused = mine => refusedA.push(mine);
    b.onRefused = mine => refusedB.push(mine);
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    await tick();
    expect(b.current).toBeNull();
    expect(b.mine.ready).toBe(false);
    expect(refusedB).toEqual([true]);
    expect(sent.some(x => x.t === 'refuse')).toBe(true);
    expect(a.current).toBeNull();
    expect(refusedA).toEqual([false]);
  });

  it('서버가 판을 열지 못하면 시작하지 않고 준비를 푼다', async () => {
    const { make, sent } = bus();
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '');
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '');
    a.server = { open: async () => { throw new Error('daily limit'); }, join: async () => null };
    const why: string[] = [];
    a.onOpenFailed = w => why.push(w);
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    await tick();
    expect(a.current).toBeNull();
    expect(a.mine.ready).toBe(false);
    expect(why[0]).toContain('내일');
    expect(sent.some(x => x.t === 'start')).toBe(false);
  });
});

describe('상대 기기가 보낸 자리 정보 정리 (cleanMeta)', () => {
  it('이름이 글자가 아니어도 글자로, 진영 · 준비는 아는 값만', () => {
    const bad = { name: { a: 1 }, side: 7, general: 5, ready: 'yes', at: 10, away: 1, title: null, busy: 0, rules: 'x' } as unknown as Parameters<typeof cleanMeta>[0];
    const m = cleanMeta(bad);
    expect(typeof m.name).toBe('string');
    expect(m.name.length).toBeLessThanOrEqual(12);
    expect(m.side).toBe(-1);
    expect(m.general).toBe('');
    expect(m.ready).toBe(false);
    expect(m.title).toBe('');
    expect('rules' in m).toBe(false);
  });
  it('바른 값은 그대로', () => {
    const ok = { name: '얀별', side: 1 as const, general: 'lee', ready: true, at: 5, away: false, title: '방', busy: false, rules: 601 };
    expect(cleanMeta(ok)).toEqual(ok);
  });
});
