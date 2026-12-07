import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIMITS, REUSE_HOURS } from '../src/net/api.ts';
import { BOX_RULES, LEVELS } from '../src/rules.ts';
import { THEME_IDS, THEME_PRICE } from '../src/ui/theme-data.ts';

const migDir = new URL('../../../supabase/migrations/', import.meta.url);
const sql = readFileSync(new URL('145_box.sql', migDir), 'utf8');
const fn = readFileSync(new URL('../../../supabase/functions/box-finish/index.ts', import.meta.url), 'utf8');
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
  it('_box_const 가 LIMITS 와 같다', () => {
    const m = latest('_box_const').match(/select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual({ ...LIMITS });
  });
  it('box_start 는 12시간 안의 안 끝난 판만 다시 준다 (REUSE_HOURS, 24시간 너무 늦음까지 넉넉히)', () => {
    expect(latest('box_start')).toContain(`started_at > now() - interval '${REUSE_HOURS} hours'`);
    expect(REUSE_HOURS * 2).toBeLessThanOrEqual(LIMITS.maxHours);
  });
  it('못 준 판 코인은 box_start · box_finish_verified 에서만 (box_state 는 읽기만)', () => {
    expect(latest('box_state')).not.toContain('_box_pay_owed');
    expect(latest('box_start')).toContain('_box_pay_owed');
    expect(latest('box_finish_verified')).toContain('_box_pay_owed');
    // 관리자 시험 판은 밀린 코인도 주지 않는다
    expect(latest('box_finish_verified')).toContain('if not got and not t then perform public._box_pay_owed(p_user)');
    // 다 깬 뒤에는 box_start 가 'all cleared' 를 던져(되돌려져) 못 주므로 따로 받는다 (150)
    expect(latest('box_claim_owed')).toContain('_box_pay_owed');
  });
  it('run 없이 깬 판도 시간 검사 (마지막으로 서버에서 시작한 판부터)', () => {
    const f = latest('box_finish_verified');
    expect(f).toMatch(/if p_run is null then[\s\S]*not offline[\s\S]*'too fast'/);
  });
  it('_box_level_count 마지막 정의 = 판 개수 (npm run sqlrows)', () => {
    expect(Number(latest('_box_level_count').match(/select (\d+)/)![1])).toBe(LEVELS.length);
  });
  it('box-finish 는 같은 규칙 판본 · 같은 검증을 쓴다', () => {
    expect(fn).toContain("from '../_shared/box/verify.ts'");
    expect(fn).toContain('body?.rules !== BOX_RULES');
    expect(fn).toContain("sb.rpc('box_finish_verified'");
    expect(BOX_RULES).toBeGreaterThanOrEqual(1);
  });
  it('게임은 닫힌 채로 시작한다', () => {
    expect(sql).toContain("('game_open:box', 'false'::jsonb)");
  });
  it('기록 저장은 service_role 만, 표는 막는다', () => {
    expect(sql).toContain('revoke all on function public.box_finish_verified(uuid, uuid, int, int, int, text) from public, anon, authenticated');
    expect(sql).toContain('grant execute on function public.box_finish_verified(uuid, uuid, int, int, int, text) to service_role');
    for (const f of ['box_state()', 'box_start(int)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['box_profiles', 'box_runs', 'box_weekly']) {
      expect(sql).toContain(`alter table public.${tb} enable row level security`);
      expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
    }
    expect(sql).not.toMatch(/grant (insert|update|delete)/);
    expect(sql).not.toMatch(/grant select on public\.box_(profiles|runs|weekly|owned_themes|theme_pick) /);
  });
  it('관리자도 랭킹에 (132 이후)', () => {
    expect(sql).not.toMatch(/not coalesce\(p\.is_admin/);
  });
  it('해피코인은 게임 id box, 판마다 한 번', () => {
    expect(sql).toContain("public._grant_sia_coin(p_user, 'box', 'stage:' || p_stage)");
  });
});

describe('테마', () => {
  it('테마 목록 · 값이 theme-data.ts 와 같다', () => {
    const ids = latest('_box_theme_ids').match(/array\[(.*?)\]/)![1].match(/'(\w+)'/g)!.map(s => s.slice(1, -1));
    expect(ids).toEqual([...THEME_IDS]);
    expect(Number(latest('_box_theme_price').match(/select (\d+)/)![1])).toBe(THEME_PRICE);
  });
  it('기기에서 부르는 함수만 열고 표는 막는다', () => {
    for (const f of ['box_themes()', 'box_buy_theme(text)', 'box_set_theme(text)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['box_owned_themes', 'box_theme_pick']) expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
  });
  it('거절 글자는 시아블록과 같다', () => {
    for (const w of ["'bad theme'", "'not owned'", "'reason', 'owned'", "'reason', 'coin'"]) expect(sql).toContain(w);
  });
});
