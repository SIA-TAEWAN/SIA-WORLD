import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../src/net/api.ts';
import { LIVES, STAGES, STAGE_COUNT, WALK_RULES, ZODIAC } from '../src/rules.ts';

const migDir = new URL('../../../supabase/migrations/', import.meta.url);
const sql = readFileSync(new URL('152_walk.sql', migDir), 'utf8');
const fn = readFileSync(new URL('../../../supabase/functions/walk-finish/index.ts', import.meta.url), 'utf8');
const chars = readFileSync(new URL('../../../shared/characters.js', import.meta.url), 'utf8');
/** 함수의 마지막 정의 (가장 큰 번호 마이그레이션) */
const latest = (name: string): string => {
  let body = '';
  for (const f of readdirSync(migDir).filter(f => f.endsWith('.sql')).sort()) {
    const t = readFileSync(new URL(f, migDir), 'utf8');
    const i = t.lastIndexOf(`create or replace function public.${name}(`);
    if (i >= 0) body = t.slice(i, t.indexOf('$$;', i) + 3);
  }
  return body;
};
const list = (s: string) => [...s.matchAll(/'(\w+)'/g)].map(m => m[1]);

describe('152_walk.sql 과 같은 수치', () => {
  it('_walk_const = LIMITS (규칙 판본 · 판 수 · 점수 상한 · 틱당 최소 시간 · 목숨)', () => {
    const m = latest('_walk_const').match(/select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual({ ...LIMITS });
    expect(LIMITS.rules).toBe(WALK_RULES);
    expect(LIMITS.stages).toBe(STAGES.length);
    expect(STAGES.length).toBe(STAGE_COUNT);
    expect([LIMITS.livesMax, LIMITS.regenSec]).toEqual([LIVES.max, LIVES.regenSec]);
  });
  it('_walk_zodiac = ZODIAC (지역 띠 순서)', () => {
    expect(list(latest('_walk_zodiac').match(/array\[(.*?)\]/)![1])).toEqual([...ZODIAC]);
  });
  it('판 번호 범위 (walk_runs.stage · walk_profiles.cleared) = 36', () => {
    expect(sql).toContain(`stage int check (stage between 1 and ${STAGE_COUNT})`);
    expect(sql).toContain(`cleared int not null default 0 check (cleared between 0 and ${STAGE_COUNT})`);
  });
  it('walk-finish 는 같은 규칙 판본 · 같은 검증을 쓰고 walk_finish_verified 에 결과만 넘긴다', () => {
    expect(fn).toContain("from '../_shared/walk/verify.ts'");
    expect(fn).toContain('body?.rules !== WALK_RULES');
    expect(fn).toContain("sb.rpc('walk_finish_verified'");
    expect(fn).toContain(".select('id, user_id, stage, seed, finished_at')");
  });
  it('기록 저장은 service_role 만, 표는 막고, 화면이 부르는 함수만 연다', () => {
    const sig = 'public.walk_finish_verified(uuid, uuid, text, int, int, int, int, text)';
    expect(sql).toContain(`revoke all on function ${sig} from public, anon, authenticated`);
    expect(sql).toContain(`grant execute on function ${sig} to service_role`);
    for (const f of ['walk_state()', 'walk_start(int, text)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['walk_profiles', 'walk_runs', 'walk_weekly']) {
      expect(sql).toContain(`alter table public.${tb} enable row level security`);
      expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
    }
    expect(sql).not.toMatch(/grant (insert|update|delete)/);
    expect(sql).not.toMatch(/grant select on public\.walk_(profiles|runs|weekly) /);
    // 안에서만 쓰는 도우미는 모두 막는다
    for (const m of sql.matchAll(/create or replace function public\.(_walk_\w+|_cat_progress_walk)\(([^)]*)\)/g)) {
      expect(sql, m[1]).toContain(`revoke all on function public.${m[1]}(`);
    }
    expect(sql.match(/security definer/g)!.length).toBe(sql.match(/set search_path = public/g)!.length);
  });
  it('시작은 캐릭터 검사 (_check_character + 띠 잠금), 시아코인은 판마다 한 번 (게임 id walk)', () => {
    expect(latest('walk_start')).toContain("perform public._check_character(me, p_character, 'walk')");
    expect(latest('walk_start')).toContain("raise exception 'locked character'");
    // 규칙 판이 다른 탭은 목숨을 쓰기 전에 거절 (20261207075100_walk_start_rules.sql)
    const st = latest('walk_start');
    expect(st).toContain('p_rules int default null');
    expect(st.indexOf("raise exception 'old rules'")).toBeGreaterThan(0);
    expect(st.indexOf("raise exception 'old rules'")).toBeLessThan(st.indexOf('left_ := left_ - 1'));
    expect(latest('walk_finish_verified')).toContain("public._grant_sia_coin(p_user, 'walk', 'run:' || ru.id::text)");
    expect(latest('walk_state')).not.toContain('_walk_pay_owed');
  });
  it('고양이: _cat_progress_walk (깬 지역 수 / 3), _character_games 마지막 정의 = shared/characters.js CHARACTER_GAMES (walk 포함)', () => {
    expect(latest('_cat_progress_walk')).toContain("'catNeed'");
    const sqlGames = list(latest('_character_games').match(/array\[(.*?)\]/)![1]);
    const jsGames = list(chars.match(/CHARACTER_GAMES = \[([^\]]+)\]/)![1]);
    expect(sqlGames).toContain('walk');
    expect(jsGames).toEqual(sqlGames);
  });
  it('게임은 닫힌 채로 시작한다 · 관리자도 랭킹에', () => {
    expect(sql).toContain("('game_open:walk', 'false'::jsonb)");
    expect(sql).not.toMatch(/not coalesce\(p\.is_admin/);
  });
});
