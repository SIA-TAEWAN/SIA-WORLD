import { describe, expect, it } from 'vitest';
import { QUICK_GC_MS, QUICK_HOLD_MS, QUICK_KEEP_MS, QUICK_MAX_FAILS, QUICK_STALE_MS, quickOpen, quickSeek, type SeekRow } from '../../../supabase/functions/_shared/quick.ts';
import { SCENARIOS, WHO, runScenario, type QuickBackend, type Reply, type Who } from './quick-scenarios.ts';

/** _shared/quick.ts 를 시나리오 실행기에 맞춘 것 (시계 · 방 코드 · 자리는 여기서 정한다) */
export function memoryBackend(): QuickBackend & { all(): SeekRow[] } {
  let rows: SeekRow[] = [];
  let now = 1_000_000;
  let n = 0;
  const blocks = new Set<string>();
  return {
    all: () => rows,
    async reset() { rows = []; blocks.clear(); },
    async wait(ms) { now += ms; },
    async seek(who, o) {
      // 실제 서버처럼 부를 때마다 시계가 조금 간다 (같은 때에 온 두 사람이 생기지 않게)
      now += 1;
      const r = quickSeek(rows, who, { ver: o.ver, rating: o.rating, how: o.how, drop: o.drop, skip: o.skip, blocked: (a, b) => blocks.has(`${a}>${b}`) || blocks.has(`${b}>${a}`) }, {
        now, code: () => `room${++n}`, seat: () => (n % 2) as 0 | 1,
      });
      rows = r.rows;
      return { ...r.reply, ...('peer' in r.reply ? { peer: r.reply.peer as Who } : {}) } as Reply;
    },
    async open(who, code) {
      now += 1;
      const r = quickOpen(rows, who, code, now);
      if (!r) return null;
      rows = r.rows;
      return { peer: r.peer as Who, seat: r.seat };
    },
    async block(a, b) { blocks.add(`${a}>${b}`); },
    async rows() { return rows.length; },
  };
}

describe('빠른 대전 줄 (_shared/quick.ts) — SQL _quick_seek 와 같은 시나리오', () => {
  for (const sc of SCENARIOS) {
    it(sc.name, async () => {
      expect(await runScenario(sc, memoryBackend())).toEqual([]);
    });
  }
  it('시나리오 이름은 서로 다르다 (실패한 곳을 찾을 수 있게)', () => {
    expect(new Set(SCENARIOS.map((s) => s.name)).size).toBe(SCENARIOS.length);
    expect(WHO).toHaveLength(5);
  });
});

describe('빠른 대전 줄 — 따로 보는 것', () => {
  const env = (now: number) => ({ now, code: () => 'roomx', seat: () => 0 as const });
  const seek = (rows: SeekRow[], user: string, now: number, more: Partial<Parameters<typeof quickSeek>[2]> = {}) => quickSeek(rows, user, { ver: 1, rating: 1000, ...more }, env(now));

  it('받은 줄 배열을 고치지 않는다 (같은 줄을 두 번 계산해도 같다)', () => {
    const a = seek([], 'a', 1000).rows;
    const frozen = JSON.stringify(a);
    const b = seek(a, 'b', 2000);
    expect(JSON.stringify(a)).toBe(frozen);
    expect(b.reply.state).toBe('pair');
    expect(seek(a, 'b', 2000).reply).toEqual(b.reply);
  });
  it('살아 있는 줄의 경계: 정확히 8초 전에 부른 줄은 죽었다', () => {
    const a = seek([], 'a', 0).rows;
    expect(seek(a, 'b', QUICK_STALE_MS - 1).reply.state).toBe('pair');
    expect(seek(a, 'b', QUICK_STALE_MS).reply.state).toBe('wait');
  });
  it('기다린 시간을 잇는 경계: 60초까지는 잇고, 넘으면 다시 센다', () => {
    const a = seek([], 'a', 0).rows;
    expect(seek(a, 'a', QUICK_KEEP_MS).reply).toEqual({ state: 'wait', waited: QUICK_KEEP_MS });
    expect(seek(a, 'a', QUICK_KEEP_MS + 1).reply).toEqual({ state: 'wait', waited: 0 });
  });
  it('짝을 붙들어 두는 경계: 20초까지는 같은 짝, 넘으면 풀린다', () => {
    const rows = seek(seek([], 'a', 0).rows, 'b', 10).rows;
    expect(seek(rows, 'a', 10 + QUICK_HOLD_MS).reply).toMatchObject({ state: 'pair', peer: 'b', fresh: false });
    expect(seek(rows, 'a', 10 + QUICK_HOLD_MS + 1).reply.state).toBe('wait');
  });
  it('열 때는 두 줄이 같이 열린다', () => {
    const rows = seek(seek([], 'a', 0).rows, 'b', 10).rows;
    const o = quickOpen(rows, 'a', 'roomx', 20)!;
    expect(o.peer).toBe('b');
    expect(o.pairedAt).toBe(10);
    expect(o.rows.map((r) => r.openedAt)).toEqual([20, 20]);
    expect(quickOpen(o.rows, 'b', 'roomx', 30)).toBeNull();
    expect(quickOpen(rows, 'a', 'other', 20)).toBeNull();
    expect(quickOpen(rows, 'c', 'roomx', 20)).toBeNull();
  });
  it('숫자: 살아 있는 동안 < 붙드는 동안 < 잇는 동안 < 치우는 때', () => {
    expect(QUICK_STALE_MS).toBeLessThan(QUICK_HOLD_MS);
    expect(QUICK_HOLD_MS).toBeLessThan(QUICK_KEEP_MS);
    expect(QUICK_KEEP_MS).toBeLessThan(QUICK_GC_MS);
    expect(QUICK_MAX_FAILS).toBeGreaterThan(1);
  });
});
