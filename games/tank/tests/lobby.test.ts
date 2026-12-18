import { describe, expect, it } from 'vitest';
import { cleanLobbyMembers, type LobbyMeta } from '../src/net/lobby';
import type { Member } from '../src/net/backend';

describe('대기실 presence 값 정리 (cleanLobbyMembers)', () => {
  it('모양이 이상한 meta 를 맞추고, meta 없는 항목은 버리고, 들어온 순서로 정렬한다', () => {
    const list = [
      { key: 'b', meta: { name: 12345, at: '200', room: 7 } },
      { key: 'x', meta: null },
      { key: 'y' },
      { key: 'a', meta: { name: '가'.repeat(30), at: 100, room: 'r1' } },
      { key: 'c', meta: { name: null, at: 'abc' } },
    ] as unknown as Member<LobbyMeta>[];
    const out = cleanLobbyMembers(list);
    expect(out.map((m) => m.key)).toEqual(['c', 'a', 'b']);
    expect(out[0].meta).toEqual({ name: '', at: 0, room: null });
    expect(out[1].meta).toEqual({ name: '가'.repeat(16), at: 100, room: 'r1' });
    expect(out[2].meta).toEqual({ name: '12345', at: 200, room: null });
  });

  it('같은 시각이면 key 순서', () => {
    const list: Member<LobbyMeta>[] = [
      { key: 'z', meta: { name: 'Z', at: 5, room: null } },
      { key: 'm', meta: { name: 'M', at: 5, room: null } },
    ];
    expect(cleanLobbyMembers(list).map((m) => m.key)).toEqual(['m', 'z']);
  });
});
