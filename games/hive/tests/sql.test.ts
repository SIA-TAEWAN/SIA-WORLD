import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIMITS, REUSE_HOURS } from '../src/net/api.ts';
import { HIVE_RULES, LEVELS } from '../src/rules.ts';
import { THEME_IDS, THEME_PRICE } from '../src/ui/theme-data.ts';

const migDir = new URL('../../../supabase/migrations/', import.meta.url);
/** 시아벌집 마이그레이션 (이름 앞 시각은 --bump 로 바뀔 수 있어 이름 끝으로 찾는다) */
const hiveFile = readdirSync(migDir).find(f => /^\d{14}_hive\.sql$/.test(f))!;
const sql = readFileSync(new URL(hiveFile, migDir), 'utf8');
const fn = readFileSync(new URL('../../../supabase/functions/hive-finish/index.ts', import.meta.url), 'utf8');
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

describe('서버와 같은 한계', () => {
  it('_hive_const 가 LIMITS 와 같다', () => {
    const m = latest('_hive_const').match(/select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual({ ...LIMITS });
  });
  it('hive_start 는 12시간 안의 안 끝난 판만 다시 준다 (REUSE_HOURS, 24시간 너무 늦음까지 넉넉히)', () => {
    expect(latest('hive_start')).toContain(`started_at > now() - interval '${REUSE_HOURS} hours'`);
    expect(REUSE_HOURS * 2).toBeLessThanOrEqual(LIMITS.maxHours);
  });
  it('못 준 판 코인은 hive_start · hive_finish_verified 에서만 (hive_state 는 읽기만)', () => {
    expect(latest('hive_state')).not.toContain('_hive_pay_owed');
    expect(latest('hive_start')).toContain('_hive_pay_owed');
    expect(latest('hive_finish_verified')).toContain('_hive_pay_owed');
    // 관리자 시험 판은 밀린 코인도 주지 않는다
    expect(latest('hive_finish_verified')).toMatch(/if not t then[\s\S]*if not got then perform public\._hive_pay_owed\(p_user\)/);
    // 다 깬 뒤에는 hive_start 가 'all cleared' 를 던져(되돌려져) 못 주므로 따로 받는다 
    expect(latest('hive_claim_owed')).toContain('_hive_pay_owed');
  });
  it('run 없이 깬 판도 시간 검사 (마지막으로 서버에서 시작한 판부터)', () => {
    const f = latest('hive_finish_verified');
    expect(f).toMatch(/if p_run is null then[\s\S]*not offline[\s\S]*'too fast'/);
  });
  it('_hive_level_count 마지막 정의 = 판 개수 (npm run sqlrows)', () => {
    expect(Number(latest('_hive_level_count').match(/select (\d+)/)![1])).toBe(LEVELS.length);
  });
  it('hive-finish 는 같은 규칙 판본 · 같은 검증을 쓴다', () => {
    expect(fn).toContain("from '../_shared/hive/verify.ts'");
    expect(fn).toContain('body?.rules !== HIVE_RULES');
    expect(fn).toContain("sb.rpc('hive_finish_verified'");
    expect(HIVE_RULES).toBeGreaterThanOrEqual(1);
  });
  it('게임은 닫힌 채로 시작한다', () => {
    expect(sql).toContain("('game_open:hive', 'false'::jsonb)");
  });
  it('기록 저장은 service_role 만, 표는 막는다', () => {
    expect(sql).toContain('revoke all on function public.hive_finish_verified(uuid, uuid, int, int, text, jsonb) from public, anon, authenticated');
    expect(sql).toContain('grant execute on function public.hive_finish_verified(uuid, uuid, int, int, text, jsonb) to service_role');
    for (const f of ['hive_state()', 'hive_start(int)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['hive_profiles', 'hive_runs', 'hive_weekly']) {
      expect(sql).toContain(`alter table public.${tb} enable row level security`);
      expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
    }
    expect(sql).not.toMatch(/grant (insert|update|delete)/);
    expect(sql).not.toMatch(/grant select on public\.hive_(profiles|runs|weekly|owned_themes|theme_pick) /);
  });
  it('관리자도 랭킹에 (132 이후)', () => {
    expect(sql).not.toMatch(/not coalesce\(p\.is_admin/);
  });
  it('해피코인은 게임 id hive, 판마다 한 번', () => {
    expect(sql).toContain("public._grant_sia_coin(p_user, 'hive', 'stage:' || p_stage)");
  });
});

describe('테마', () => {
  it('테마 목록 · 값이 theme-data.ts 와 같다', () => {
    const ids = latest('_hive_theme_ids').match(/array\[(.*?)\]/)![1].match(/'(\w+)'/g)!.map(s => s.slice(1, -1));
    expect(ids).toEqual([...THEME_IDS]);
    expect(Number(latest('_hive_theme_price').match(/select (\d+)/)![1])).toBe(THEME_PRICE);
  });
  it('기기에서 부르는 함수만 열고 표는 막는다', () => {
    for (const f of ['hive_themes()', 'hive_buy_theme(text)', 'hive_set_theme(text)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['hive_owned_themes', 'hive_theme_pick']) expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
  });
  it('거절 글자는 시아블록과 같다', () => {
    for (const w of ["'bad theme'", "'not owned'", "'reason', 'owned'", "'reason', 'coin'"]) expect(sql).toContain(w);
  });
});
