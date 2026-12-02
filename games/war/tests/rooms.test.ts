import { describe, expect, it } from 'vitest';
import { canStart, cleanStart, hostOf, roomsFrom, sideOwner, type MemberInfo } from '../src/net/rooms.ts';

const m = (id: string, at: number, o: Partial<MemberInfo> = {}): MemberInfo => ({ id, at, name: id, side: -1, general: 'rat', ready: false, away: false, title: '', busy: false, ...o });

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
  });
});
