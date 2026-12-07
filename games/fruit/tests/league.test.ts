// 퍼즐 주간리그 (20261207094056_puzzle_league.sql · shared/puzzle-league.js): 이번 주 시아과일이면 모두 같은 시드로 한 번
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLocalApi, createSupabaseApi, normalizeFinish, normalizeLeagueStatus, type ServerClient, type Store } from '../src/net/api.ts';

const GAME = 'fruit';
const mem = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const server = (answer: (fn: string, args?: Record<string, unknown>) => { data: unknown; error: { message: string } | null }) => {
  const calls: [string, Record<string, unknown> | undefined][] = [];
  const c: ServerClient = {
    rpc: async (fn, args) => { calls.push([fn, args]); return answer(fn, args); },
    functions: { invoke: async () => ({ data: null, error: null }) },
  };
  return { c, calls };
};
const STATUS = {
  active: true, game: GAME, stage: null, timed: false, endsAt: '2026-12-13T15:00:00Z', prizes: [200, 100, 50], participants: 4, settled: false, open: true,
  me: { started: false, finished: false, recorded: false, score: null, place: null, total: 4, resumable: false },
};

describe('리그 상태', () => {
  it('이번 주 시아과일일 때만 상태, 다른 게임 · 꺼짐이면 null', () => {
    expect(normalizeLeagueStatus(STATUS, GAME)).toMatchObject({ active: true, game: GAME, settled: false, open: true, me: { started: false, total: 4 } });
    expect(normalizeLeagueStatus({ ...STATUS, game: 'block' }, GAME)).toBeNull();
    expect(normalizeLeagueStatus({ active: false, off: true }, GAME)).toBeNull();
    expect(normalizeLeagueStatus(null, GAME)).toBeNull();
    // 화면 조각(shared/puzzle-league.js)이 읽는 값은 그대로 남긴다
    expect(normalizeLeagueStatus(STATUS, GAME)!.endsAt).toBe(STATUS.endsAt);
    expect(normalizeLeagueStatus({ ...STATUS, me: { started: true, recorded: true, score: '1200', place: 2, total: 5 } }, GAME)!.me)
      .toMatchObject({ started: true, recorded: true, score: 1200, place: 2, total: 5, resumable: false });
  });
  it('leagueStatus 는 puzzle_league_status 를 부르고, 실패하면 null', async () => {
    const ok = server(() => ({ data: STATUS, error: null }));
    expect(await createSupabaseApi(ok.c, 'u', mem()).leagueStatus()).toMatchObject({ game: GAME });
    expect(ok.calls).toEqual([['puzzle_league_status', undefined]]);
    const bad = server(() => ({ data: null, error: { message: 'need login' } }));
    expect(await createSupabaseApi(bad.c, 'u', mem()).leagueStatus()).toBeNull();
  });
});

describe('리그 판 시작', () => {
  it(`puzzle_league_start('${GAME}') 의 판 · 시드 · 주를 그대로`, async () => {
    const s = server(() => ({ data: { run: 'r9', seed: 777, stage: null, week: '2026-12-07', game: GAME, resume: false, startedAt: 'x' }, error: null }));
    expect(await createSupabaseApi(s.c, 'u', mem()).leagueStart()).toEqual({ run: 'r9', seed: 777, league: '2026-12-07' });
    expect(s.calls).toEqual([['puzzle_league_start', { p_game: GAME }]]);
  });
  it("두 번째 도전은 'league played' 오류 (화면 글자는 puzzleLeagueErrorText 가 읽는다)", async () => {
    const s = server(() => ({ data: null, error: { message: 'league played' } }));
    await expect(createSupabaseApi(s.c, 'u', mem()).leagueStart()).rejects.toThrow(/league played/);
  });
});

describe('테스트 모드 (?local=1)', () => {
  it('리그가 없다: 상태 null, 시작은 거절', async () => {
    const api = createLocalApi(mem(), 'k', () => 0);
    expect(await api.leagueStatus()).toBeNull();
    await expect(api.leagueStart()).rejects.toThrow(/league closed/);
  });
});

describe('판 끝 결과', () => {
  it('league 를 읽고, 보통 판은 null', () => {
    expect(normalizeFinish({ score: 5, gotCoin: false, league: { recorded: true, score: 5, place: 1, total: 3, late: false, finished: true } }).league)
      .toMatchObject({ recorded: true, score: 5, place: 1, total: 3, late: false, finished: true });
    expect(normalizeFinish({ score: 5, league: { recorded: false, score: null, place: null, total: '2', finished: true } }).league)
      .toMatchObject({ recorded: false, score: null, place: null, total: 2, late: false });
    expect(normalizeFinish({ score: 5 }).league).toBeNull();
  });
  it('검사에 걸린 리그 판은 기록 없이 끝 (verified false · league.recorded false)', () => {
    const r = normalizeFinish({ score: 9, verified: false, gotCoin: false, league: { recorded: false, score: null, place: null, total: 3, late: false, finished: true } });
    expect(r.verified).toBe(false);
    expect(r.league).toMatchObject({ recorded: false, score: null, finished: true });
    expect(r.missions).toBeNull();
  });
});

describe('서버 · 공용 모듈 약속', () => {
  const sql = readFileSync(new URL('../../../supabase/migrations/20261207094056_puzzle_league.sql', import.meta.url), 'utf8');
  it(`${GAME}_finish_verified 의 리그 갈래가 league 를 돌려준다`, () => {
    expect(sql).toContain(`public._pleague_record(p_user, '${GAME}', ru.id, case when ok then sc end`);
    expect(sql).toMatch(new RegExp(String.raw`insert into public\.${GAME}_runs \(user_id, seed, league\)`));
  });
  it('shared/puzzle-league.js 에 화면이 쓰는 함수가 있다', () => {
    const js = readFileSync(new URL('../../../shared/puzzle-league.js', import.meta.url), 'utf8');
    for (const fn of ['puzzleLeagueCard', 'confirmPuzzleLeague', 'puzzleLeagueResultEl', 'leagueChance', 'puzzleLeagueErrorText', 'openPuzzleLeagueRanking'])
      expect(js).toMatch(new RegExp(String.raw`export (async )?function ${fn}\(`));
    expect(js).toMatch(new RegExp(String.raw`${GAME}: \{`));
  });
});
