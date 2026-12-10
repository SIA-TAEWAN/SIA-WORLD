import { describe, expect, it } from 'vitest';
import { ApiError, beginData, createLocalApi, createSupabaseApi, type RpcClient, type Store } from '../src/net/api';
import { newData, type TowerData } from '../src/game/progress';
import { Recorder, TOWER_RULES, startRun, type TowerLog } from '../src/game/replay';
import { Bot } from './bot';

const memStore = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
/** 봇이 한 층을 기록 (기기에서 하는 것과 같다) */
function play(data: TowerData, seed: number): { log: TowerLog; over: string | null } {
  const s = startRun(data, seed);
  const rec = new Recorder(s);
  const bot = new Bot({});
  bot.act = (_s, k, id) => rec.cmd(k, id);
  while (!s.over && s.tick < 900 * 60) {
    rec.step(bot.decide(s));
    s.events.length = 0;
  }
  return { log: rec.log(), over: s.over };
}

describe('기기 저장 (테스트 모드) — 서버와 같은 규칙 (같은 verifyRun 으로 다시 돌린다)', () => {
  it('외형: 처음은 무료, 바꾸면 해피코인 24, 모자라면 거절', async () => {
    const api = createLocalApi(memStore());
    expect((await api.state()).look).toBeNull();
    const look = { sex: 'f' as const, hair: 1, face: 2, outfit: 3 };
    expect(await api.setLook(look)).toMatchObject({ paid: false, siaCoins: 100 });
    expect(await api.setLook(look)).toMatchObject({ paid: false });
    expect(await api.setLook({ ...look, hair: 0 })).toMatchObject({ paid: true, siaCoins: 76 });
    await expect(api.setLook({ ...look, hair: 9 } as never)).rejects.toThrow('bad look');
  });

  it('층 시작 → 기록 → 다시 돌린 진행 · 처음 깬 층 해피코인 · 다음 판. 같은 판 두 번 · 고친 기록은 거절', async () => {
    const api = createLocalApi(memStore());
    await expect(api.begin()).rejects.toThrow('no look');
    await api.setLook({ sex: 'm', hair: 0, face: 0, outfit: 0 });
    const b = await api.begin();
    expect(b.data.floor).toBe(1);
    await expect(api.begin(5)).rejects.toThrow('bad floor');
    const { log, over } = play(b.data, b.run.seed);
    expect(over).toBe('clear');
    await expect(api.finish(b.run, 'clear', { ...log, ticks: log.ticks + 1 })).rejects.toThrow('bad log');
    const r = (await api.finish(b.run, 'clear', log))!;
    // 해피코인: 처음 깬 층 1 + 이 층으로 깬 하루 미션 보상 (missions.gained)
    expect(r).toMatchObject({ bestFloor: 1, gotCoin: true, siaCoins: 101 + (r.missions?.gained ?? 0) });
    expect(r.data.floor).toBe(2);
    expect(r.data.level > 1 || r.data.exp > 0).toBe(true);
    expect(r.run?.runNo).toBe(b.run.runNo + 1);
    await expect(api.finish(b.run, 'clear', log)).rejects.toThrow('stale run');
    const st = await api.state();
    expect(st.data).toEqual(r.data);
    // 1층부터 다시 (경험치 절반) 는 고를 수 있다
    expect((await api.begin(1)).data.floor).toBe(1);
  });
});

describe('tower_begin 이 받는 층 (서버와 같은 규칙)', () => {
  it('지금 층 · 1층 · 체크포인트 · 다 오른 뒤 체크포인트/100층만', () => {
    const d = { ...newData(1), floor: 25, best: 30, checkpoint: 31 };
    expect(beginData(d, 30, null)?.floor).toBe(25);
    expect(beginData(d, 30, 1)?.floor).toBe(1);
    expect(beginData(d, 30, 31)?.floor).toBe(31);
    expect(beginData(d, 30, 21)).toBeNull();
    expect(beginData(d, 30, 40)).toBeNull();
    const done = { ...newData(1), floor: 100, best: 100, checkpoint: 91 };
    expect(beginData(done, 100, 41)).toMatchObject({ floor: 41, checkpoint: 41 });
    expect(beginData(done, 100, 100)).toMatchObject({ floor: 100, checkpoint: 91 });
    expect(beginData(done, 100, 42)).toBeNull();
  });
});

describe('서버 (tower_begin · tower-finish)', () => {
  /** 가짜 서버: down 이면 통신 실패, answer 로 tower-finish 답을 정한다 */
  const fake = () => {
    const calls: { fn: string; args?: unknown }[] = [];
    const c = {
      down: false,
      answer: null as null | { status: number; error: string },
      runNo: 1,
      calls,
      rpc(fn: string, args?: Record<string, unknown>) {
        if (c.down) return Promise.reject(new Error('Failed to fetch'));
        calls.push({ fn, args });
        if (fn === 'tower_begin') return Promise.resolve({ data: { runNo: ++c.runNo, seed: 9, data: { seed: 5 }, bestFloor: 0, siaCoins: 5 }, error: null });
        if (fn === 'tower_state') return Promise.resolve({ data: { look: null, data: {}, bestFloor: 0, siaCoins: 5, lookPrice: 24 }, error: null });
        return Promise.resolve({ data: null, error: null });
      },
      functions: {
        invoke(name: string, opts: { body: unknown }) {
          if (c.down) return Promise.resolve({ data: null, error: { message: 'Failed to send a request to the Edge Function' } });
          calls.push({ fn: name, args: opts.body });
          if (c.answer) {
            const a = c.answer;
            return Promise.resolve({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: a.status, json: async () => ({ error: a.error }) } } });
          }
          return Promise.resolve({ data: { bestFloor: 1, gotCoin: true, siaCoins: 6, data: { ...newData(5), floor: 2, best: 1 }, run: { runNo: ++c.runNo, seed: 3 } }, error: null });
        },
      },
    };
    return c;
  };
  const log: TowerLog = { rules: TOWER_RULES, ticks: 3, inputs: '0:3', cmds: '' };

  it('부르는 모양: tower_begin(p_floor) · tower-finish { rules, runNo, end, log } — 진행은 보내지 않는다', async () => {
    const c = fake();
    const api = createSupabaseApi(c as RpcClient, 'u1', memStore());
    const b = await api.begin(1);
    expect(c.calls[0]).toEqual({ fn: 'tower_begin', args: { p_floor: 1 } });
    expect(b.run).toEqual({ runNo: 2, seed: 9 });
    const r = await api.finish(b.run, 'clear', log);
    expect(c.calls[1]).toEqual({ fn: 'tower-finish', args: { rules: TOWER_RULES, runNo: 2, end: 'clear', log } });
    expect(r).toMatchObject({ bestFloor: 1, gotCoin: true, siaCoins: 6, run: { runNo: 3, seed: 3 } });
    expect(r!.data.floor).toBe(2);
    expect(api.pending()).toBe(0);
  });

  it('통신 실패: 보관 → 다음 층은 열지 않는다 → 다시 보내면 지운다. 401(로그인 만료)도 보관', async () => {
    const c = fake();
    const store = memStore();
    const api = createSupabaseApi(c as RpcClient, 'u1', store);
    const b = await api.begin();
    c.down = true;
    expect(await api.finish(b.run, 'dead', log)).toBeNull();
    expect(api.pending()).toBe(1);
    await expect(api.begin()).rejects.toThrow();
    c.down = false;
    c.answer = { status: 401, error: 'need login' };
    expect(await api.resend()).toBe(1);
    c.answer = null;
    // 다른 화면(새로 고침)에서도 보관한 것을 보낸다
    expect(await createSupabaseApi(c as RpcClient, 'u1', store).resend()).toBe(0);
    expect(c.calls.filter((x) => x.fn === 'tower-finish')).toHaveLength(2);
    expect((await api.begin()).run.runNo).toBeGreaterThan(b.run.runNo);
  });

  it('같은 판의 앞 기록(save)은 마지막 기록이 담는다 (보관은 하나)', async () => {
    const c = fake();
    const api = createSupabaseApi(c as RpcClient, 'u1', memStore());
    const b = await api.begin();
    c.down = true;
    await api.finish(b.run, 'save', log);
    await api.finish(b.run, 'clear', { ...log, ticks: 9, inputs: '0:9' });
    expect(api.pending()).toBe(1);
    c.down = false;
    await api.resend();
    const sent = c.calls.filter((x) => x.fn === 'tower-finish').map((x) => (x.args as { end: string }).end);
    expect(sent).toEqual(['clear']);
  });

  it('거절 (고친 기록 · 다른 기기가 새 층을 열었다): ApiError, 보관하지 않는다', async () => {
    const c = fake();
    const api = createSupabaseApi(c as RpcClient, 'u1', memStore());
    const b = await api.begin();
    c.answer = { status: 400, error: 'bad log' };
    await expect(api.finish(b.run, 'clear', log)).rejects.toBeInstanceOf(ApiError);
    expect(api.pending()).toBe(0);
    c.answer = { status: 409, error: 'stale run' };
    await expect(api.finish(b.run, 'clear', log)).rejects.toThrow('stale run');
    expect(api.takeStale()).toBe(true);
    expect(api.pending()).toBe(0);
    // 서버 문제(5xx)는 보관해 두었다가 다시
    c.answer = { status: 500, error: 'server error' };
    expect(await api.finish(b.run, 'clear', log)).toBeNull();
    expect(api.pending()).toBe(1);
  });

  it('예전(180 까지) 진행 저장 보관함은 버린다 (이제 서버가 받지 않는다)', () => {
    const store = memStore();
    store.setItem('siatower:pending:u1', '[{"data":{}}]');
    store.setItem('siatower:savedAt:u1', '5');
    createSupabaseApi(fake() as RpcClient, 'u1', store);
    expect(store.getItem('siatower:pending:u1')).toBeNull();
    expect(store.getItem('siatower:savedAt:u1')).toBeNull();
  });
});
