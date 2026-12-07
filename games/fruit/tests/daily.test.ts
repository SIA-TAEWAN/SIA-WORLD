// 오늘의 도전 (20261207020549_daily_more_games.sql): 그날 모두 같은 시드 · 기록은 오늘의 도전 순위에만
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLocalApi, createSupabaseApi, kstDay, normalizeFinish, type ServerClient, type Store } from '../src/net/api.ts';
import { World } from '../src/game/world.ts';
import { FRUIT_RULES } from '../src/rules.ts';

/** 시드로 한 판을 조금 해 본 기록 (tests/api.test.ts 와 같다) */
function played(seed: number) {
  const w = new World(seed);
  for (let i = 0; i < 30 && !w.over; i++) { w.drop(40 + ((i * 53) % 320)); for (let t = 0; t < 45; t++) w.step(); }
  return { log: w.log.slice(), score: w.score, merges: w.merges, maxChain: w.maxChain, topFruit: w.topFruit };
}

const GAME = 'fruit';
const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(MIG).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
/** 함수의 마지막 정의 (가장 늦은 마이그레이션이 이긴다) */
function lastDef(fn: string): { body: string; from: string } {
  let body = '', from = '';
  for (const f of files) {
    const t = readFileSync(new URL(f, MIG), 'utf8');
    const m = [...t.matchAll(new RegExp(`create (or replace )?function public\\.${fn}\\(`, 'g'))].pop();
    if (m) [body, from] = [t.slice(m.index, t.indexOf('$$;', m.index)), f];
  }
  return { body, from };
}
const mem = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

describe('서버 (마지막 정의)', () => {
  it(`_daily_games 와 shared/daily.js DAILY_GAMES 에 ${GAME}`, () => {
    const arr = [...(/array\[([^\]]+)\]/.exec(lastDef('_daily_games').body)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(arr).toContain(GAME);
    const shared = readFileSync(new URL('../../../shared/daily.js', import.meta.url), 'utf8');
    const list = [...(/DAILY_GAMES = \[([^\]]+)\]/.exec(shared)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(list).toEqual(arr);
  });
  it('오늘의 판 시작: 닫힌 게임 막기 · 그날 시드 · daily 날짜', () => {
    const b = lastDef(`${GAME}_daily_start`).body;
    expect(b).toContain(`perform public._require_open('${GAME}');`);
    expect(b).toContain(`public._daily_seed('${GAME}', public._daily_day())`);
    expect(b).toMatch(/insert into public\.\w+_runs \(user_id, seed, daily\)/);
    expect(lastDef(`${GAME}_start`).body).toContain(`perform public._require_open('${GAME}');`);
  });
  it('끝: 오늘의 판은 _daily_record 로만, 시아코인은 보통 판과 같이', () => {
    const b = lastDef(`${GAME}_finish_verified`).body;
    expect(b).toContain(`public._daily_record(p_user, '${GAME}'`);
    expect(b).toContain('if ok and ru.daily is not null then');
    expect(b.match(new RegExp(`_grant_sia_coin\\(p_user, '${GAME}'`, 'g'))).toHaveLength(2);
    expect(b).toContain("'daily', v_daily");
  });
  it('보안: 시작은 로그인한 사람만, 끝은 service_role 만', () => {
    const t = readFileSync(new URL(lastDef(`${GAME}_daily_start`).from, MIG), 'utf8');
    expect(t).toContain(`grant execute on function public.${GAME}_daily_start() to authenticated`);
    expect(t).toMatch(new RegExp(`grant execute on function public\\.${GAME}_finish_verified\\([^)]*\\) to service_role`));
  });
});

describe('테스트 모드 오늘의 도전', () => {
  it('같은 날은 같은 시드, 기록은 오늘의 도전에만', async () => {
    let t = Date.parse('2026-12-07T03:00:00Z');
    const api = createLocalApi(mem(), 'k', () => t);
    const a = await api.dailyStart();
    expect(a.day).toBe('2026-12-07');
    expect(a.dailyBest).toBeNull();
    const again = await api.dailyStart();
    expect(again.seed).toBe(a.seed);
    const g = played(again.seed);
    t += 3_600_000;
    const r = await api.finish({ run: again.run, seed: again.seed, ...g, rules: FRUIT_RULES });
    expect(r!.daily).toMatchObject({ day: '2026-12-07', best: g.score, place: 1, improved: true, late: false });
    // 오늘의 판은 도감(topFruit)도 그대로
    expect(r!.topFruit).toBe(0);
    expect((await api.state()).topFruit).toBe(0);
    expect(r!.best).toBe(0);
    expect(r!.newBest).toBe(false);
    expect((await api.state()).best).toBe(0);
    expect((await api.dailyStart()).dailyBest).toBe(g.score);
    // 다음 날은 다른 판
    t = Date.parse('2026-12-08T03:00:00Z');
    const next = await api.dailyStart();
    expect(next.day).toBe(kstDay(t));
    expect(next.seed).not.toBe(a.seed);
    expect(next.dailyBest).toBeNull();
  });
  it('보통 판 결과의 daily 는 null', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t, () => 3);
    const s = await api.start();
    const g = played(s.seed);
    t = 3_600_000;
    expect((await api.finish({ run: s.run, seed: s.seed, ...g, rules: FRUIT_RULES }))!.daily).toBeNull();
  });
});

describe('서버 응답 읽기', () => {
  it('daily 를 읽는다', () => {
    expect(normalizeFinish({ score: 5, daily: { day: '2026-12-07', best: '9', place: 2, total: 3, improved: true } }).daily)
      .toEqual({ day: '2026-12-07', best: 9, place: 2, total: 3, improved: true, late: false });
    expect(normalizeFinish({ score: 5, daily: null }).daily).toBeNull();
  });
  it(`dailyStart 는 ${GAME}_daily_start 를 부른다`, async () => {
    const calls: string[] = [];
    const c: ServerClient = {
      rpc: async (fn) => { calls.push(fn); return { data: { run: 'r1', seed: 11, day: '2026-12-07', best: null }, error: null }; },
      functions: { invoke: async () => ({ data: null, error: null }) },
    };
    const api = createSupabaseApi(c, 'u', mem());
    expect(await api.dailyStart()).toEqual({ run: 'r1', seed: 11, day: '2026-12-07', dailyBest: null });
    expect(calls).toEqual([`${GAME}_daily_start`]);
  });
});
