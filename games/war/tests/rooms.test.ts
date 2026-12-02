import { describe, expect, it } from 'vitest';
import { WarRoom, canStart, cleanStart, hostOf, roomsFrom, rulesGap, sideOwner, type MemberInfo, type StartMsg } from '../src/net/rooms.ts';
import type { Channel, Member, NetMsg } from '../src/net/channel.ts';
import { WAR_RULES } from '../src/rules.ts';

const m = (id: string, at: number, o: Partial<MemberInfo> = {}): MemberInfo => ({ id, at, name: id, side: -1, general: 'rat', ready: false, away: false, title: '', busy: false, rules: WAR_RULES, ...o });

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
    expect(canStart([a, { ...b, rules: WAR_RULES - 1 }])).toBe(false);
    expect(canStart([a, { ...b, rules: undefined }])).toBe(false); // 판본을 싣지 않는 옛 탭
    expect(rulesGap([a, b], 'a')).toBeNull();
    expect(rulesGap([a], 'a')).toBeNull();
    expect(rulesGap([a, { ...b, rules: WAR_RULES + 1 }], 'a')).toBe('mine');
    expect(rulesGap([a, { ...b, rules: WAR_RULES + 1 }], 'b')).toBe('theirs');
    expect(rulesGap([a, { ...b, rules: undefined }], 'a')).toBe('theirs');
  });

  it('방: 판본이 다르면 시작하지 않고, 다른 판본의 시작 알림 · 이어 하기도 받지 않는다', async () => {
    const { make, sent } = bus();
    let t = 100;
    const now = () => t++;
    const host = new WarRoom(make, 'abcd23', { id: 'a', name: 'A' }, 'rat', '', now);
    const old = new WarRoom(make, 'abcd23', { id: 'b', name: 'B' }, 'horse', '', now, WAR_RULES - 1);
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
    const msg: StartMsg = { t: 'start', no: 999, seed: 1, rules: WAR_RULES, players: [{ id: 'a', name: 'A', side: 0, general: 'rat' }, { id: 'b', name: 'B', side: 1, general: 'horse' }] };
    host.send(msg);
    host.send(msg); // 다시 보내기는 한 번만 알린다
    expect(old.current).toBeNull();
    expect(old.mine.ready).toBe(false);
    expect(refused).toEqual([WAR_RULES]);
    // 이어 하기도 판본이 다르면 받지 않는다
    const re = new WarRoom(make, 'zzzz23', { id: 'b', name: 'B' }, 'horse', '', now, WAR_RULES - 1);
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
    expect(a.current?.rules).toBe(WAR_RULES);
    expect(b.current?.no).toBe(a.current?.no);
    expect(sent.find(x => x.t === 'start')?.rules).toBe(WAR_RULES);
    await a.leave();
    await b.leave();
  });
});
