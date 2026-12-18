import { describe, expect, it } from 'vitest';
import { createLocalApi, createSupabaseApi, makeReport, markLeagueFailed, normalizeLeagueStatus, type ServerClient, type Store } from '../src/net/api.ts';
import { loadResume, saveResume } from '../src/net/resume.ts';
import { solve } from '../src/bot.ts';
import { LEVELS, parseLevel } from '../src/rules.ts';

// 퍼즐 주간리그 (20261207094056_puzzle_league.sql · shared/puzzle-league.js): api 의 리그 부분과 보통 판과 섞이지 않는지
const mem = (): Store & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};
type Inv = { data: unknown; error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null };
const RUN = '11111111-2222-3333-4444-555555555555';
const STARTED = '2026-12-07T01:02:03.456+00:00';
const status = (over: Record<string, unknown> = {}) => ({
  active: true, week: '2026-12-07', game: 'traffic', stage: 37, timed: true, endsAt: '2026-12-13T15:00:00+00:00', prizes: [200, 100, 50],
  participants: 3, settled: false, open: true, me: null, ...over,
});

const server = () => {
  let online = true;
  let st: Record<string, unknown> = status();
  let played = false;
  let forfeitOk = false;
  const rpcs: { fn: string; args?: Record<string, unknown> }[] = [];
  const sent: Record<string, unknown>[] = [];
  const c: ServerClient = {
    rpc: async (fn, args) => {
      rpcs.push({ fn, args });
      if (!online) return { data: null, error: { message: 'fetch failed' } };
      if (fn === 'puzzle_league_status') return { data: st, error: null };
      if (fn === 'puzzle_league_forfeit') {
        if (!forfeitOk) return { data: null, error: { message: 'fetch failed' } };
        const me = { ...(st.me as Record<string, unknown>), finished: true, resumable: false };
        st = { ...st, me };
        return { data: me, error: null };
      }
      if (fn === 'puzzle_league_start') {
        if (played) return { data: null, error: { message: 'league played' } };
        return { data: { run: RUN, seed: 1, stage: 37, week: '2026-12-07', game: args?.p_game, resume: false, startedAt: STARTED }, error: null };
      }
      if (fn === 'traffic_state') return { data: { stage: 5, cleared: 4, lastStage: LEVELS.length, siaCoins: 4, weekCleared: 0, weekTop: null, isAdmin: false }, error: null };
      return { data: null, error: { message: 'nope' } };
    },
    functions: {
      invoke: async (_name, { body }): Promise<Inv> => {
        if (!online) return { data: null, error: { message: 'Failed to send a request to the Edge Function' } };
        sent.push(body as Record<string, unknown>);
        played = true;
        // 리그 판: test 판처럼 (진행 그대로 stage 5) + league
        return { data: { verified: true, test: true, stage: 5, cleared: 4, rank: null, weekRank: null, gotCoin: false, siaCoins: 4, taps: 30, bumps: 1,
          league: { recorded: true, finished: true, timeMs: 83400, moves: 30, place: 1, total: 4, late: false } }, error: null };
      },
    },
  };
  return { c, rpcs, sent, setOnline: (v: boolean) => { online = v; }, setStatus: (v: Record<string, unknown>) => { st = v; }, setForfeitOk: (v: boolean) => { forfeitOk = v; } };
};

describe('퍼즐 주간리그 (api)', () => {
  it('테스트 모드에는 리그가 없다', async () => {
    const api = createLocalApi(mem(), 'k');
    expect(await api.leagueStatus()).toBeNull();
    await expect(api.leagueStart()).rejects.toThrow('league closed');
  });
  it('상태: 이번 주 리그 게임이 시아트래픽이고 판이 이 기기에 있을 때만', () => {
    expect(normalizeLeagueStatus(status())).toMatchObject({ active: true, game: 'traffic', stage: 37, settled: false, open: true, me: null, participants: 3 });
    expect(normalizeLeagueStatus(status({ game: 'box' }))).toBeNull();
    expect(normalizeLeagueStatus({ active: false, off: true })).toBeNull();
    expect(normalizeLeagueStatus(status({ stage: LEVELS.length + 1 }))).toBeNull();
    expect(normalizeLeagueStatus(null)).toBeNull();
    expect(normalizeLeagueStatus(status({ me: { started: true, finished: false, recorded: false, resumable: true, startedAt: STARTED, total: 3 } }))!.me)
      .toMatchObject({ started: true, resumable: true, timeMs: null, place: null, startedAt: STARTED });
  });
  it('시작 → 시험 판 길로 끝낸다: 보통 진행 · 보관 목록은 그대로, 결과에 league', async () => {
    const sv = server();
    const store = mem();
    const api = createSupabaseApi(sv.c, 'u', store);
    expect(await api.leagueStatus()).toMatchObject({ game: 'traffic', stage: 37 });
    const s = await api.leagueStart();
    expect(sv.rpcs.at(-1)).toEqual({ fn: 'puzzle_league_start', args: { p_game: 'traffic' } });
    expect(s).toEqual({ run: RUN, stage: 37, test: true, offline: false, league: true, startedAt: Date.parse(STARTED), resume: false });
    const rep = makeReport(s, '0r');
    expect(rep).toMatchObject({ run: RUN, stage: 37, test: true, league: true });
    api.keep(rep);
    expect(api.pendingCount()).toBe(0);
    const res = await api.finish(rep);
    expect(sv.sent).toEqual([expect.objectContaining({ runId: RUN, stage: 37, log: '0r' })]);
    expect(res).toMatchObject({ verified: true, test: true, stage: 5, league: { recorded: true, timeMs: 83400, moves: 30, place: 1, total: 4 } });
    expect(api.pendingCount()).toBe(0);
    expect([...store.m.keys()].filter(k => k.includes('pending'))).toEqual([]);
    // 두 번째 도전은 서버가 막는다 (글자는 shared puzzleLeagueErrorText 가 'league played' 로 알아본다)
    await expect(api.leagueStart()).rejects.toThrow('league played');
  });
  it('리그 판을 못 보내면 리그 기록만 따로 보관했다가 다음 상태 읽기 때 보낸다', async () => {
    const sv = server();
    const store = mem();
    const api = createSupabaseApi(sv.c, 'u', store);
    const s = await api.leagueStart();
    const rep = makeReport(s, '1u,0r');
    api.keep(rep);
    sv.setOnline(false);
    expect(await api.finish(rep)).toBeNull();
    expect(api.pendingCount()).toBe(0);
    expect(store.m.get('siatraffic:league-pending:u')).toContain(RUN);
    expect(await api.leagueStatus()).toBeNull();
    expect(sv.sent).toHaveLength(0);
    sv.setOnline(true);
    expect(await api.leagueStatus()).toMatchObject({ game: 'traffic' });
    expect(sv.sent).toEqual([expect.objectContaining({ runId: RUN, stage: 37, log: '1u,0r' })]);
    expect(store.m.has('siatraffic:league-pending:u')).toBe(false);
    // 보통 판 보관 목록은 비어 있다 (리그 판이 보통 진행으로 다시 보내지지 않게)
    expect(await api.flush()).toBe(0);
  });
  it('리그 판 누르기 기억은 보통 판 [이어서] 와 따로', () => {
    const store = mem();
    const lv = LEVELS[36];
    const part = solve(parseLevel(lv.map, lv.w, lv.h))!.path.split(',').slice(0, 2).join(',');
    saveResume(store, 'u:league', 37, part, RUN);
    expect(loadResume(store, 'u', 37)).toBeNull();
    expect(loadResume(store, 'u:league', 37)).toEqual({ log: part, run: RUN });
    const l1 = LEVELS[0];
    const p1 = solve(parseLevel(l1.map, l1.w, l1.h))!.path.split(',')[0];
    saveResume(store, 'u', 1, p1, 'normal-run');
    expect(loadResume(store, 'u', 1)).toEqual({ log: p1, run: 'normal-run' });
    expect(loadResume(store, 'u:league', 37)).toEqual({ log: part, run: RUN });
  });
  it('하트를 다 잃은 리그 도전: 보내지 않고, 이 기기에서는 이어하기 없는 끝난 도전으로', async () => {
    const sv = server();
    const store = mem();
    const api = createSupabaseApi(sv.c, 'u', store);
    const s = await api.leagueStart();
    const me = { started: true, finished: false, recorded: false, resumable: true, startedAt: STARTED, total: 3 };
    sv.setStatus(status({ me }));
    expect((await api.leagueStatus())!.me!.resumable).toBe(true);
    api.leagueFail(s);
    const st = await api.leagueStatus();
    expect(st!.me).toMatchObject({ started: true, finished: false, recorded: false, resumable: false });
    expect(sv.sent).toHaveLength(0);
    // 다른 도전(다음 주)에는 걸리지 않는다
    expect(markLeagueFailed(normalizeLeagueStatus(status({ me: { ...me, startedAt: '2026-12-14T00:00:00+00:00' } })), Date.parse(STARTED))!.me!.resumable).toBe(true);
    expect(markLeagueFailed(null, 1)).toBeNull();
  });
  it('포기가 서버에 안 갔으면 다음 상태 읽기에서 다시 알리고, 서버가 받으면 기기 표시를 지운다', async () => {
    const sv = server();
    const store = mem();
    const api = createSupabaseApi(sv.c, 'u', store);
    const s = await api.leagueStart();
    const me = { started: true, finished: false, recorded: false, resumable: true, startedAt: STARTED, total: 3 };
    sv.setStatus(status({ me }));
    api.leagueFail(s); // 포기 통신 실패
    await Promise.resolve();
    expect(store.m.get('siatraffic:league-failed:u')).toBe(String(Date.parse(STARTED)));
    // 아직 통신이 안 됨: 다시 불러 보고 실패, 이 기기에서는 끝난 도전으로, 표시는 남는다
    const n0 = sv.rpcs.filter(r => r.fn === 'puzzle_league_forfeit').length;
    expect((await api.leagueStatus())!.me!.resumable).toBe(false);
    expect(sv.rpcs.filter(r => r.fn === 'puzzle_league_forfeit').length).toBe(n0 + 1);
    expect(store.m.has('siatraffic:league-failed:u')).toBe(true);
    // 통신이 돌아옴: 다시 알리고, 서버 응답으로 맞추고, 표시를 지운다
    sv.setForfeitOk(true);
    const st = await api.leagueStatus();
    expect(st!.me).toMatchObject({ finished: true, resumable: false });
    expect(sv.rpcs.filter(r => r.fn === 'puzzle_league_forfeit').length).toBe(n0 + 2);
    expect(store.m.has('siatraffic:league-failed:u')).toBe(false);
    // 그 뒤로는 서버 상태 그대로 (더 부르지 않는다)
    expect((await api.leagueStatus())!.me!.resumable).toBe(false);
    expect(sv.rpcs.filter(r => r.fn === 'puzzle_league_forfeit').length).toBe(n0 + 2);
    expect(sv.sent).toHaveLength(0);
  });
  it('다른 도전의 실패 표시는 지운다 (포기를 부르지 않는다)', async () => {
    const sv = server();
    const store = mem();
    const api = createSupabaseApi(sv.c, 'u', store);
    store.setItem('siatraffic:league-failed:u', String(Date.parse('2026-11-30T00:00:00+00:00')));
    sv.setStatus(status({ me: { started: true, finished: false, recorded: false, resumable: true, startedAt: STARTED, total: 3 } }));
    expect((await api.leagueStatus())!.me!.resumable).toBe(true);
    expect(sv.rpcs.some(r => r.fn === 'puzzle_league_forfeit')).toBe(false);
    expect(store.m.has('siatraffic:league-failed:u')).toBe(false);
  });
});
