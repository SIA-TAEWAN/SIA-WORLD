import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIMITS, REUSE_HOURS } from '../src/net/api.ts';
import { BLS_RULES, LEVELS } from '../src/rules.ts';
import { THEME_IDS, THEME_PRICE } from '../src/ui/theme-data.ts';

const migDir = new URL('../../../supabase/migrations/', import.meta.url);
/** 시아블럭스와이프 마이그레이션 (이름 앞 시각은 --bump 로 바뀔 수 있어 이름 끝으로 찾는다) */
const blsFile = readdirSync(migDir).find(f => /^\d{14}_bls\.sql$/.test(f))!;
const sql = readFileSync(new URL(blsFile, migDir), 'utf8');
const fn = readFileSync(new URL('../../../supabase/functions/bls-finish/index.ts', import.meta.url), 'utf8');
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
  it('_bls_const 가 LIMITS 와 같다', () => {
    const m = latest('_bls_const').match(/select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual({ ...LIMITS });
  });
  it('bls_start 는 12시간 안의 안 끝난 판만 다시 준다 (REUSE_HOURS, 24시간 너무 늦음까지 넉넉히)', () => {
    expect(latest('bls_start')).toContain(`started_at > now() - interval '${REUSE_HOURS} hours'`);
    expect(REUSE_HOURS * 2).toBeLessThanOrEqual(LIMITS.maxHours);
  });
  it('못 준 판 코인은 bls_start · bls_finish_verified 에서만 (bls_state 는 읽기만)', () => {
    expect(latest('bls_state')).not.toContain('_bls_pay_owed');
    expect(latest('bls_start')).toContain('_bls_pay_owed');
    expect(latest('bls_finish_verified')).toContain('_bls_pay_owed');
    // 관리자 시험 판은 밀린 코인도 주지 않는다
    expect(latest('bls_finish_verified')).toMatch(/if not t then[\s\S]*if not got then perform public\._bls_pay_owed\(p_user\)/);
    // 다 깬 뒤에는 bls_start 가 'all cleared' 를 던져(되돌려져) 못 주므로 따로 받는다 
    expect(latest('bls_claim_owed')).toContain('_bls_pay_owed');
  });
  it('run 없이 깬 판도 시간 검사 (마지막으로 서버에서 시작한 판부터)', () => {
    const f = latest('bls_finish_verified');
    expect(f).toMatch(/if p_run is null then[\s\S]*not offline[\s\S]*'too fast'/);
  });
  it('_bls_level_count 마지막 정의 = 판 개수 (npm run sqlrows)', () => {
    expect(Number(latest('_bls_level_count').match(/select (\d+)/)![1])).toBe(LEVELS.length);
  });
  it('bls-finish 는 같은 규칙 판본 · 같은 검증을 쓴다', () => {
    expect(fn).toContain("from '../_shared/bls/verify.ts'");
    expect(fn).toContain('body?.rules !== BLS_RULES');
    expect(fn).toContain("sb.rpc('bls_finish_verified'");
    expect(BLS_RULES).toBeGreaterThanOrEqual(1);
  });
  it('게임은 닫힌 채로 시작한다', () => {
    expect(sql).toContain("('game_open:bls', 'false'::jsonb)");
  });
  it('기록 저장은 service_role 만, 표는 막는다', () => {
    expect(sql).toContain('revoke all on function public.bls_finish_verified(uuid, uuid, int, int, text, jsonb) from public, anon, authenticated');
    expect(sql).toContain('grant execute on function public.bls_finish_verified(uuid, uuid, int, int, text, jsonb) to service_role');
    for (const f of ['bls_state()', 'bls_start(int)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['bls_profiles', 'bls_runs', 'bls_weekly']) {
      expect(sql).toContain(`alter table public.${tb} enable row level security`);
      expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
    }
    expect(sql).not.toMatch(/grant (insert|update|delete)/);
    expect(sql).not.toMatch(/grant select on public\.bls_(profiles|runs|weekly|owned_themes|theme_pick) /);
  });
  it('관리자는 랭킹에 없다 (rank_profiles)', () => {
    expect(sql.match(/join public\.rank_profiles p on/g)!.length).toBeGreaterThanOrEqual(4);
    expect(sql).not.toMatch(/public\.bls_(profiles|weekly) \w join public\.profiles/);
  });
  it('해피코인은 게임 id bls, 판마다 한 번', () => {
    expect(sql).toContain("public._grant_sia_coin(p_user, 'bls', 'stage:' || p_stage)");
  });
});

describe('테마', () => {
  it('테마 목록 · 값이 theme-data.ts 와 같다', () => {
    const ids = latest('_bls_theme_ids').match(/array\[(.*?)\]/)![1].match(/'(\w+)'/g)!.map(s => s.slice(1, -1));
    expect(ids).toEqual([...THEME_IDS]);
    expect(Number(latest('_bls_theme_price').match(/select (\d+)/)![1])).toBe(THEME_PRICE);
  });
  it('기기에서 부르는 함수만 열고 표는 막는다', () => {
    for (const f of ['bls_themes()', 'bls_buy_theme(text)', 'bls_set_theme(text)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['bls_owned_themes', 'bls_theme_pick']) expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
  });
  it('거절 글자는 시아블록과 같다', () => {
    for (const w of ["'bad theme'", "'not owned'", "'reason', 'owned'", "'reason', 'coin'"]) expect(sql).toContain(w);
  });
});
