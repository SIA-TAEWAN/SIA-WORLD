import { describe, expect, it } from 'vitest';
import { leagueArrival, leagueStageOk, wantsLeague, withoutLeagueParam } from '../src/net/league';
import { createSupabaseApi, type RpcClient } from '../src/net/api';

describe('퍼즐 주간리그 연결', () => {
  it('?league=1 일 때만 리그로 들어온 것', () => {
    expect(wantsLeague('?league=1')).toBe(true);
    expect(wantsLeague('?all=1&league=1')).toBe(true);
    expect(wantsLeague('')).toBe(false);
    expect(wantsLeague('?league=0')).toBe(false);
    expect(wantsLeague('?leagues=1')).toBe(false);
  });
  it('도전이 남았으면 확인 창, 끝났으면 카드만, 리그가 아니면 아무것도', () => {
    expect(leagueArrival('ready')).toBe('confirm');
    expect(leagueArrival('resume')).toBe('confirm');
    expect(leagueArrival('done')).toBe('show');
    expect(leagueArrival('closed')).toBe('show');
    expect(leagueArrival(null)).toBe('none');
  });
  it('리그 스테이지는 이 기기의 판 목록 안이어야 한다', () => {
    expect(leagueStageOk(37, 200)).toBe(true);
    expect(leagueStageOk(200, 200)).toBe(true);
    expect(leagueStageOk(201, 200)).toBe(false);
    expect(leagueStageOk(0, 200)).toBe(false);
    expect(leagueStageOk('37', 200)).toBe(false);
    expect(leagueStageOk(null, 200)).toBe(false);
  });
  it('주소에서 league 만 지운다', () => {
    expect(withoutLeagueParam('https://x.test/games/pang/?league=1')).toBe('https://x.test/games/pang/');
    expect(withoutLeagueParam('https://x.test/games/pang/?a=1&league=1#h')).toBe('https://x.test/games/pang/?a=1#h');
  });
  it('판 끝 답의 league 를 그대로 넘긴다 (보통 판은 null)', async () => {
    const mk = (data: Record<string, unknown>): RpcClient => ({
      rpc: async () => ({ data: null, error: null }),
      functions: { invoke: async () => ({ data, error: null }) },
    });
    const league = { recorded: true, score: 1234, place: 2, total: 9, late: false };
    const r = await createSupabaseApi(mk({ stars: 0, best: 0, gotCoin: false, lifeBack: false, lives: 3, nextLife: 0, match: true, league })).finish('run', 37, { log: [], won: false, score: 1234 });
    expect(r.league).toEqual(league);
    expect(r.gotCoin).toBe(false);
    const n = await createSupabaseApi(mk({ stars: 1, best: 10, gotCoin: true, lives: 3, nextLife: 0 })).finish('run', 1, { log: [], won: true, score: 10 });
    expect(n.league).toBeNull();
  });
});
