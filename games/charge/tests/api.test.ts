import { describe, expect, it } from 'vitest';
import { stageOf } from '../src/data/stages';
import { autopilot } from '../src/game/autopilot';
import type { RunReport } from '../src/game/progress';
import { CHARGE_RULES, LogWriter, aimOf, encodeLog, isOver, newRun, tick } from '../src/game/replay';
import { ApiError, createLocalApi, createSupabaseApi, ticketOf } from '../src/net/api';

const memStore = () => {
  const mem = new Map<string, string>();
  return { mem, store: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } };
};
const RUN = '11111111-2222-3333-4444-555555555555';
const report = (o: Partial<RunReport> = {}): RunReport => ({
  run: RUN, stage: '1-1', leader: 'rat', mode: 'normal', time: 60, cleared: true, troops: 100, kills: 10, progress: 1, meters: 0, bosses: 0, crate: 0,
  log: '0*a', rules: CHARGE_RULES, ...o,
});
const OK = { profile: { coins: 65, stages: { '1-1': 3 }, upgrades: {}, endless: null }, result: { coins: 65, stars: 3, first: true, best: true, siaCoin: true, newLeaders: [] } };

/** functions.invoke 흉내: 상태 코드와 { error } 를 돌려준다 */
function fakeServer(answer: (body: any) => { status: number; body: any } | Error) {
  const sent: any[] = [];
  const client = {
    rpc: async () => ({ data: { run: RUN, upgrades: { troops: 2 }, rules: CHARGE_RULES }, error: null }),
    functions: {
      invoke: async (name: string, opts: { body: any }) => {
        sent.push({ name, ...opts.body });
        const a = answer(opts.body);
        if (a instanceof Error) return { data: null, error: { message: a.message } };
        if (a.status >= 300) return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: a.status, json: async () => a.body } } };
        return { data: a.body, error: null };
      },
    },
  };
  return { client, sent };
}

describe('판 시작 답', () => {
  it('{ run, upgrades, rules } 를 읽고, 규칙 판본이 다르면 새로고침하게', () => {
    expect(ticketOf({ run: RUN, upgrades: { attack: 3 }, rules: CHARGE_RULES })).toEqual({ run: RUN, upgrades: { attack: 3 } });
    expect(ticketOf('old-uuid')).toEqual({ run: 'old-uuid', upgrades: null });
    expect(() => ticketOf({ run: RUN, upgrades: {}, rules: CHARGE_RULES + 1 })).toThrow(ApiError);
  });

  it('서버 판 시작 → 강화가 함께 온다', async () => {
    const { client } = fakeServer(() => ({ status: 200, body: OK }));
    const api = createSupabaseApi(client, 'u1', memStore().store);
    expect(await api.start('1-1', 'rat', 'normal')).toEqual({ run: RUN, upgrades: { troops: 2 } });
  });
});

describe('판 끝: charge-finish 로 입력 기록을 보낸다', () => {
  it('runId · log · rules 만 보내고 서버의 답을 쓴다', async () => {
    const { client, sent } = fakeServer(() => ({ status: 200, body: { ...OK, verified: { troops: 100 } } }));
    const { mem, store } = memStore();
    const api = createSupabaseApi(client, 'u1', store);
    const out = await api.finish(report());
    expect(sent).toEqual([{ name: 'charge-finish', runId: RUN, log: '0*a', rules: CHARGE_RULES }]);
    expect(out?.result.stars).toBe(3);
    expect(out?.profile.stages['1-1']).toBe(3);
    expect(mem.size).toBe(0);
  });

  it('거절(4xx)이면 버리고 까닭을 알린다, 서버 문제(5xx · 통신 · 401)면 보관했다 다시 보낸다', async () => {
    let answer: { status: number; body: any } | Error = { status: 400, body: { error: 'after end' } };
    const { client } = fakeServer(() => answer);
    const { mem, store } = memStore();
    const api = createSupabaseApi(client, 'u1', store);
    await expect(api.finish(report())).rejects.toThrow('after end');
    expect(mem.size).toBe(0);
    answer = { status: 409, body: { error: 'old rules' } };
    await expect(api.finish(report())).rejects.toThrow('old rules');
    for (const a of [{ status: 500, body: { error: 'server error' } }, { status: 401, body: { error: 'need login' } }, new Error('Failed to fetch')]) {
      answer = a;
      expect(await api.finish(report())).toBeNull();
      expect(JSON.parse(mem.get('siacharge:pending:u1')!)).toHaveLength(1);
    }
    answer = { status: 200, body: OK };
    expect(await api.resend()).toBe(1);
    expect(mem.size).toBe(0);
  });

  it('183 전에 보관한 판(입력 기록 없음)은 보내지 않고 버린다', async () => {
    const { client, sent } = fakeServer(() => ({ status: 200, body: OK }));
    const { mem, store } = memStore();
    mem.set('siacharge:pending:u1', JSON.stringify([{ ...report(), log: undefined }]));
    const api = createSupabaseApi(client, 'u1', store);
    expect(await api.resend()).toBe(0);
    expect(sent).toHaveLength(0);
  });
});

describe('테스트 모드', () => {
  it('기록을 다시 돌린 값으로 적는다 (화면이 보낸 대원 수는 믿지 않는다)', async () => {
    const api = createLocalApi(memStore().store);
    const { run, upgrades } = await api.start('1-1', 'rat', 'normal');
    expect(upgrades).toEqual({});
    const s = newRun(stageOf('1-1')!, 'rat', {});
    const w = new LogWriter();
    while (!isOver(s)) {
      const aim = aimOf(autopilot(s));
      tick(s, aim);
      s.events.length = 0;
      w.push(aim);
    }
    const out = await api.finish(report({ run, log: encodeLog(w.segs), troops: 9999 }));
    expect(out?.result.stars).toBeGreaterThanOrEqual(1);
    expect(out?.profile.stages['1-1']).toBe(out?.result.stars);
    // 같은 판을 가운데 서 있기만 한 기록으로 → 클리어 아님
    const t2 = await api.start('1-2', 'rat', 'normal');
    const out2 = await api.finish(report({ run: t2.run, stage: '1-2', log: '0*3c', troops: 9999 }));
    expect(out2?.result.stars).toBe(0);
  });
});
