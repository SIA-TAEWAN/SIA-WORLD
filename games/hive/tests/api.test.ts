import { describe, expect, it } from 'vitest';
import { ApiError, createLocalApi, createSupabaseApi, makeReport, rejectOf, weekOf, type ServerClient, type Store } from '../src/net/api.ts';
import { clearResume, loadResume, resumeFits, saveResume } from '../src/net/resume.ts';
import { solveAny } from '../src/bot.ts';
import { HIVE_LEVELS, HIVE_RULES, LEVELS, legalMoves, logOf, parseLevel, step } from '../src/rules.ts';

const mem = (): Store & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};
const lv0 = (stage: number) => parseLevel(LEVELS[stage - 1].rows, LEVELS[stage - 1].maxTurns);
const sol = (stage: number) => solveAny(lv0(stage))!.path;
/** 기록 앞 k 수 */
const head = (log: string, k: number) => log.split(',').slice(0, k).join(',');
/** 둘 수는 있지만 깨지 않는 수 하나 */
const noWin = (stage: number) => { const st = lv0(stage); return logOf([legalMoves(st).find(m => step(st, m)!.state.status !== 'won')!]); };
/** 두 수 이상 둬야 깨는 첫 판 */
const MULTI = LEVELS.find(l => l.minTurns >= 2)!.n;

describe('주 (월요일 시작, 한국 시간)', () => {
  it('일요일 밤과 월요일 새벽', () => {
    expect(weekOf(Date.parse('2026-11-29T14:00:00Z'))).toBe('2026-11-23');
    expect(weekOf(Date.parse('2026-11-29T15:00:00Z'))).toBe('2026-11-30');
  });
});

describe('테스트 모드', () => {
  it('판을 차례로 깨고 해피코인 · 주간 기록을 쌓는다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', { now: () => t, admin: false });
    expect(await api.state()).toMatchObject({ stage: 1, cleared: 0, lastStage: LEVELS.length, weekCleared: 0, weekTop: null, isAdmin: false });
    for (const n of [1, 2, 3]) {
      const s = await api.start();
      expect(s).toEqual({ run: s.run, stage: n, test: false, offline: false });
      t += 600_000;
      const r = await api.finish(makeReport(s, sol(n)));
      expect(r).toMatchObject({ verified: true, stage: n + 1, cleared: n, gotCoin: true, test: false });
      // 판마다 1 + 하루 미션 보상
      expect(r!.siaCoins).toBe(n + r!.missions!.coins);
      expect(r!.turns).toBe(sol(n).split(',').length);
    }
    expect(await api.state()).toMatchObject({ stage: 4, cleared: 3, weekCleared: 3, weekTop: { name: '나', cleared: 3 } });
    await expect(api.start(5)).rejects.toThrow('not admin');
  });
  it('거절: 안 깬 기록 · 같은 판 두 번 · 너무 빠름 · 옛 규칙', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', { now: () => t });
    let s = await api.start();
    t += 600_000;
    expect(await api.finish(makeReport(s, noWin(1)))).toMatchObject({ verified: false, reason: 'not solved', stage: 1 });
    expect(await api.finish(makeReport(s, sol(1)))).toMatchObject({ verified: false, reason: 'no run' });
    s = await api.start();
    expect(await api.finish(makeReport(s, sol(1)))).toMatchObject({ verified: false, reason: 'too fast' });
    s = await api.start();
    t += 600_000;
    expect(await api.finish({ ...makeReport(s, sol(1)), rules: HIVE_RULES + 1 })).toMatchObject({ verified: false, reason: 'old rules' });
    expect((await api.state()).stage).toBe(1);
  });
  it('이어하기: 같은 판을 다시 시작하면 같은 판 (처음 시작한 때 그대로)', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', { now: () => t });
    const a = await api.start();
    t += 600_000;
    const b = await api.start();
    expect(b.run).toBe(a.run);
    // 저장해 둔 걸음으로 이어서 바로 깨도 '너무 빠름'이 아니다
    t += 100;
    expect(await api.finish(makeReport(b, sol(1)))).toMatchObject({ verified: true, stage: 2 });
    const c = await api.start();
    expect(c.run).not.toBe(a.run);
    // 12시간 안이면 같은 판, 넘으면 새 판 (다시 준 판도 24시간 '너무 늦음'까지 12시간 넘게 남게)
    t += 11 * 3600_000;
    expect((await api.start()).run).toBe(c.run);
    t += 2 * 3600_000;
    expect((await api.start()).run).not.toBe(c.run);
    expect((await api.start(3)).run).not.toBe(c.run);
  });
  it('관리자 시험 판은 진행에 안 들어간다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', { now: () => t });
    expect((await api.state()).isAdmin).toBe(true);
    const s = await api.start(5);
    expect(s).toMatchObject({ stage: 5, test: true });
    t += 600_000;
    expect(await api.finish(makeReport(s, sol(5)))).toMatchObject({ verified: true, test: true, stage: 1, gotCoin: false, siaCoins: 0 });
    await expect(api.start(0)).rejects.toThrow('no level');
    await expect(api.start(LEVELS.length + 1)).rejects.toThrow(ApiError);
  });
  it('&stage= · &coins= · &reset=1 · 테마 · 다 깸', async () => {
    const store = mem();
    let api = createLocalApi(store, 'k', { stage: 7, coins: 120 });
    expect(await api.state()).toMatchObject({ stage: 7, cleared: 6, siaCoins: 120 });
    expect(await api.buyTheme('jelly')).toMatchObject({ ok: true, current: 'jelly', siaCoins: 80 });
    expect(await api.buyTheme('jelly')).toMatchObject({ ok: false, reason: 'owned' });
    await expect(api.setTheme('gem')).rejects.toThrow('not owned');
    expect(await api.setTheme('basic')).toBe('basic');
    await expect(api.buyTheme('basic')).rejects.toThrow('bad theme');
    api = createLocalApi(store, 'k', { reset: true });
    expect(await api.state()).toMatchObject({ stage: 1, siaCoins: 0 });
    expect(await api.buyTheme('gem')).toMatchObject({ ok: false, reason: 'coin' });
    api = createLocalApi(store, 'k', { stage: LEVELS.length + 1 });
    await expect(api.start()).rejects.toThrow('all cleared');
  });
});

describe('서버 제출', () => {
  type Inv = { data: unknown; error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null };
  const server = () => {
    const sent: { runId: string | null; stage: number }[] = [];
    let online = true;
    let stage = 1;
    /** 이 판은 서버가 거절 ('too fast') */
    let rejectStage = 0;
    /** 다음 한 번은 받아 놓고 답이 끊긴다 */
    let loseReply = false;
    const rpcs: { fn: string; args?: Record<string, unknown> }[] = [];
    const c: ServerClient = {
      rpc: async (fn, args) => {
        rpcs.push({ fn, args });
        if (!online) return { data: null, error: { message: 'fetch failed' } };
        if (fn === 'hive_state') return { data: { stage, cleared: stage - 1, lastStage: LEVELS.length, siaCoins: stage - 1, weekCleared: 0, weekTop: null, isAdmin: false }, error: null };
        if (fn === 'hive_start') return { data: { run: `00000000-0000-0000-0000-${String(rpcs.length).padStart(12, '0')}`, stage: args?.p_stage ?? stage, test: args?.p_stage != null }, error: null };
        return { data: null, error: { message: 'nope' } };
      },
      functions: {
        invoke: async (_name, { body }): Promise<Inv> => {
          const b = body as { runId: string | null; stage: number };
          if (!online) return { data: null, error: { message: 'Failed to send a request to the Edge Function' } };
          sent.push(b);
          if (b.stage !== stage) return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: 409, json: async () => ({ error: 'wrong stage' }) } } };
          if (b.stage === rejectStage) return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: 400, json: async () => ({ error: 'too fast' }) } } };
          stage++;
          if (loseReply) { loseReply = false; return { data: null, error: { message: 'Failed to send a request to the Edge Function' } }; }
          return { data: { verified: true, stage, cleared: stage - 1, rank: 1, weekRank: 1, gotCoin: true, siaCoins: stage - 1, turns: 3, test: false }, error: null };
        },
      },
    };
    return {
      c, sent, rpcs, setOnline: (v: boolean) => { online = v; }, reject: (n: number) => { rejectStage = n; }, loseNextReply: () => { loseReply = true; },
    };
  };
  it('통신이 끊기면 보관하고 다음 판을 기기에서 열었다가 순서대로 보낸다', async () => {
    const store = mem();
    const sv = server();
    const api = createSupabaseApi(sv.c, 'u', store);
    const s1 = await api.start();
    expect(s1).toMatchObject({ stage: 1, offline: false });
    const rep1 = makeReport(s1, 'r');
    api.keep(rep1);
    expect(store.m.get('siahive:pending:u')).toContain(s1.run);
    sv.setOnline(false);
    expect(await api.finish(rep1)).toBeNull();
    expect(api.pendingCount()).toBe(1);
    const s2 = await api.start();
    expect(s2).toMatchObject({ stage: 2, offline: true });
    expect(await api.finish(makeReport(s2, 'l'))).toBeNull();
    expect(api.pendingCount()).toBe(2);
    expect((await api.start()).stage).toBe(3);
    sv.setOnline(true);
    expect(await api.state()).toMatchObject({ stage: 3, cleared: 2, pending: 0 });
    expect(sv.sent.map(x => [x.stage, x.runId])).toEqual([[1, s1.run], [2, null]]);
    expect(api.pendingCount()).toBe(0);
  });
  it('보관한 앞 판이 있으면 그것부터 보내고 이번 판 결과를 돌려준다', async () => {
    const sv = server();
    const api = createSupabaseApi(sv.c, 'u', mem());
    const s1 = await api.start();
    sv.setOnline(false);
    expect(await api.finish(makeReport(s1, 'r'))).toBeNull();
    const s2 = await api.start();
    sv.setOnline(true);
    expect(await api.finish(makeReport(s2, 'l'))).toMatchObject({ verified: true, stage: 3 });
    expect(sv.sent.map(x => x.stage)).toEqual([1, 2]);
    expect(await api.flush()).toBe(0);
  });
  it('서버가 거절하면 버리고 서버 진행으로 맞춘다', async () => {
    const sv = server();
    const api = createSupabaseApi(sv.c, 'u', mem());
    const r = await api.finish({ run: '00000000-0000-0000-0000-000000000009', stage: 5, log: '0a', rules: HIVE_RULES, levels: HIVE_LEVELS });
    expect(r).toMatchObject({ verified: false, reason: 'wrong stage', stage: 1, cleared: 0 });
    expect(api.pendingCount()).toBe(0);
  });
  it('보관한 앞 판이 거절되면 그 뒤에 기기에서 이어서 깬 판은 보내지 않고 버린다 (state 가 버린 수를 알린다)', async () => {
    const store = mem();
    const sv = server();
    const api = createSupabaseApi(sv.c, 'u', store);
    const s1 = await api.start();
    sv.setOnline(false);
    expect(await api.finish(makeReport(s1, 'r'))).toBeNull();
    const s2 = await api.start();
    expect(await api.finish(makeReport(s2, 'l'))).toBeNull();
    const s3 = await api.start();
    expect(await api.finish(makeReport(s3, '0a'))).toBeNull();
    expect(api.pendingCount()).toBe(3);
    sv.setOnline(true);
    sv.reject(1);
    expect(await api.state()).toMatchObject({ stage: 1, cleared: 0, pending: 0, lost: 3 });
    expect(sv.sent.map(x => x.stage)).toEqual([1]);
    expect(api.pendingCount()).toBe(0);
    // 한 번만 알린다
    expect((await api.state()).lost).toBe(0);
    expect(await api.start()).toMatchObject({ stage: 1, offline: false });
  });
  it('이번 판을 보낼 때 앞 판이 거절되면 버린 수와 서버 진행을 돌려준다', async () => {
    const sv = server();
    const api = createSupabaseApi(sv.c, 'u', mem());
    const s1 = await api.start();
    sv.setOnline(false);
    expect(await api.finish(makeReport(s1, 'r'))).toBeNull();
    const s2 = await api.start();
    sv.setOnline(true);
    sv.reject(1);
    expect(await api.finish(makeReport(s2, 'l'))).toMatchObject({ verified: false, reason: 'too fast', lost: 2, stage: 1, cleared: 0 });
    expect(sv.sent.map(x => x.stage)).toEqual([1]);
    expect((await api.state()).lost).toBe(0);
  });
  it('답만 못 받은 판을 다시 보내 거절돼도 서버 진행이 넘었으면 받은 것으로', async () => {
    const sv = server();
    const api = createSupabaseApi(sv.c, 'u', mem());
    const s1 = await api.start();
    sv.loseNextReply();
    expect(await api.finish(makeReport(s1, 'r'))).toBeNull();
    expect(api.pendingCount()).toBe(1);
    // 다음 시작 때 다시 보내 'wrong stage' 가 와도 서버가 이미 2판이면 받은 것 → 서버에서 2판을 연다
    const s2 = await api.start();
    expect(s2).toMatchObject({ stage: 2, offline: false });
    expect(api.pendingCount()).toBe(0);
    expect(await api.finish(makeReport(s2, 'l'))).toMatchObject({ verified: true, stage: 3 });
    expect(sv.sent.map(x => [x.stage, x.runId])).toEqual([[1, s1.run], [1, s1.run], [2, s2.run]]);
    expect(api.pendingCount()).toBe(0);
    // state() 로 다시 보낼 때도 같다
    const s3 = await api.start();
    sv.loseNextReply();
    expect(await api.finish(makeReport(s3, '0a'))).toBeNull();
    expect(await api.state()).toMatchObject({ stage: 4, pending: 0, lost: 0 });
  });
  it('관리자 시험 판은 보관하지 않고 p_stage 로 시작한다', async () => {
    const sv = server();
    const api = createSupabaseApi(sv.c, 'u', mem());
    const s = await api.start(9);
    expect(s).toMatchObject({ stage: 9, test: true });
    expect(sv.rpcs.at(-1)).toEqual({ fn: 'hive_start', args: { p_stage: 9 } });
    const rep = makeReport(s, 'r');
    expect(rep.test).toBe(true);
    api.keep(rep);
    expect(api.pendingCount()).toBe(0);
  });
  it('거절 글자만 버린다', () => {
    expect(rejectOf('wrong stage')).toBe('wrong stage');
    expect(rejectOf('bad move')).toBe('bad move');
    expect(rejectOf('server error')).toBeNull();
  });
});

describe('하던 판 이어하기', () => {
  it('서버가 같은 판 id 를 줬을 때만 되살린다', () => {
    const saved = { log: '0a', run: 'aaa' };
    expect(resumeFits(saved, { run: 'aaa' })).toBe(true);
    expect(resumeFits(saved, { run: 'bbb' })).toBe(false);
    // 기기에서 연 판끼리는 id 가 매번 새것이라 이어서 한다
    expect(resumeFits({ log: '0a', run: 'offline-1' }, { run: 'offline-2', offline: true })).toBe(true);
    expect(resumeFits({ log: '0a', run: 'offline-1' }, { run: 'bbb', offline: false })).toBe(false);
    expect(resumeFits(saved, { run: 'offline-2', offline: true })).toBe(false);
  });
  it('그 판 · 되살릴 수 있는 걸음만', () => {
    const store = mem();
    const N = MULTI;
    const path = sol(N);
    saveResume(store, 'u', N, head(path, 1), 'run-a');
    expect(loadResume(store, 'u', N)).toEqual({ log: head(path, 1), run: 'run-a' });
    expect(loadResume(store, 'u', N + 1)).toBeNull();
    expect(loadResume(store, 'v', 3)).toBeNull();
    saveResume(store, 'u', N, path, 'run-a');
    expect(loadResume(store, 'u', N)).toBeNull();
    saveResume(store, 'u', 1, '99a,99a', 'run-a');
    expect(loadResume(store, 'u', 1)).toBeNull();
    // 판 id 없이 저장된 옛 걸음은 버린다
    store.setItem('siahive:resume:u', JSON.stringify({ stage: N, log: head(path, 1) }));
    expect(loadResume(store, 'u', N)).toBeNull();
    saveResume(store, 'u', N, head(path, 1), 'run-a');
    clearResume(store, 'u');
    expect(loadResume(store, 'u', N)).toBeNull();
  });
});
