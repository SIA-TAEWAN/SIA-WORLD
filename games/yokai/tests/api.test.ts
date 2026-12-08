import { describe, expect, it } from 'vitest';
import { createLocalApi, createSupabaseApi, mapOpen, rejectOf, unlockOfMap, unlockedZodiac, type ServerClient, type Store } from '../src/net/api.ts';
import { YOKAI_RULES } from '../src/rules.ts';

const mem = (): Store => {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};

describe('해금 규칙 (서버 _yokai_unlocked 와 같게)', () => {
  it('처음 4명 + 깬 맵마다 다음 띠', () => {
    expect(unlockedZodiac([])).toEqual(['rat', 'ox', 'tiger', 'rabbit']);
    expect(unlockedZodiac([1, 2])).toEqual(['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake']);
    expect(unlockedZodiac([], true)).toHaveLength(12);
    expect(unlockOfMap(1)).toBe('dragon');
    expect(unlockOfMap(8)).toBe('pig');
    expect(unlockOfMap(9)).toBeNull();
  });
  it('맵 n 은 n−1 을 깨야', () => {
    const info = { cleared: [1], isAdmin: false };
    expect(mapOpen(info, 1)).toBe(true);
    expect(mapOpen(info, 2)).toBe(true);
    expect(mapOpen(info, 3)).toBe(false);
  });
  it('거절 까닭', () => {
    expect(rejectOf('too fast')).toBe('too fast');
    expect(rejectOf('ERROR: bad character x')).toBe('bad character');
    expect(rejectOf('network down')).toBeNull();
  });
});

describe('테스트 모드 api', () => {
  it('잠긴 맵 · 캐릭터는 시작 못 함', async () => {
    const api = createLocalApi(mem());
    await expect(api.start(2, 'rat')).rejects.toThrow('locked map');
    await expect(api.start(1, 'dragon')).rejects.toThrow('locked character');
    await expect(api.start(1, 'cat')).rejects.toThrow('locked character');
    const s = await api.start(1, 'rat');
    expect(s.map).toBe(1);
  });
  it('빈 기록 = 0틱 실패 (해피코인 없음)', async () => {
    const api = createLocalApi(mem());
    const s = await api.start(1, 'ox');
    const r = await api.giveUp({ run: s.run, log: '', rules: YOKAI_RULES });
    expect(r?.verified).toBe(true);
    expect(r?.result).toBe('fail');
    expect(r?.coin).toBe(false);
    expect((await api.state()).plays).toBe(1);
  });
  it('개발용 기기 결과(dev)로 깸 → 다음 맵 · 띠 열림', async () => {
    const api = createLocalApi(mem());
    const s = await api.start(1, 'rat');
    const r = await api.finish({ run: s.run, log: '', rules: YOKAI_RULES, dev: { result: 'clear', why: 'clear', score: 9000, ticks: 3000, deaths: 0, codex: { foe: ['imp'], boss: ['dokkaebi'] } } });
    expect(r?.newClear).toBe(true);
    expect(r?.unlocked).toBe('dragon');
    const info = await api.state();
    expect(info.cleared).toEqual([1]);
    expect(info.unlocked).toContain('dragon');
    expect(info.codex.boss).toEqual(['dokkaebi']);
    expect(info.best['1'].ticks).toBe(3000);
  });
});

describe('서버 api: 보내지 못한 기록은 보관했다가 다시', () => {
  it('끊기면 보관 · 다음 state 때 다시 보냄 · 거절이면 버림', async () => {
    const store = mem();
    let online = false;
    const sent: unknown[] = [];
    const client: ServerClient = {
      rpc: async fn => ({ data: fn === 'yokai_state' ? { cleared: [], unlocked: ['rat'] } : null, error: null }),
      functions: {
        invoke: async (_n, o) => {
          if (!online) return { data: null, error: { message: 'Failed to fetch' } };
          sent.push(o.body);
          return { data: { verified: true, result: 'fail', map: 1 }, error: null };
        },
      },
    };
    const api = createSupabaseApi(client, 'u1', store);
    expect(await api.giveUp({ run: 'r1', log: 'a1', rules: YOKAI_RULES })).toBeNull();
    expect(api.pendingCount()).toBe(1);
    online = true;
    const info = await api.state();
    expect(sent).toHaveLength(1);
    expect(info.pending).toBe(0);
    client.functions.invoke = async () => ({ data: null, error: { message: 'x', context: { status: 409, json: async () => ({ error: 'already finished' }) } } });
    const r = await api.finish({ run: 'r2', log: 'a1', rules: YOKAI_RULES });
    expect(r?.verified).toBe(false);
    expect(r?.reason).toBe('already finished');
    expect(api.pendingCount()).toBe(0);
  });
});
