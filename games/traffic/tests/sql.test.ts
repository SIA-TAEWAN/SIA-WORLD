import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIMITS, REUSE_HOURS } from '../src/net/api.ts';
import { HEARTS, TRAFFIC_RULES, LEVELS } from '../src/rules.ts';
import { THEME_IDS, THEME_NAMES, THEME_PRICE } from '../src/ui/theme-data.ts';

const migDir = new URL('../../../supabase/migrations/', import.meta.url);
const sql = readFileSync(new URL('146_traffic.sql', migDir), 'utf8');
const fn = readFileSync(new URL('../../../supabase/functions/traffic-finish/index.ts', import.meta.url), 'utf8');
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
  it('_traffic_const 가 LIMITS 와 같다', () => {
    const m = latest('_traffic_const').match(/select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual({ ...LIMITS });
  });
  it('traffic_start 는 12시간 안의 안 끝난 판만 다시 준다 (REUSE_HOURS, 24시간 너무 늦음까지 넉넉히)', () => {
    expect(latest('traffic_start')).toContain(`started_at > now() - interval '${REUSE_HOURS} hours'`);
    expect(REUSE_HOURS * 2).toBeLessThanOrEqual(LIMITS.maxHours);
  });
  it('못 준 판 코인은 traffic_start · traffic_finish_verified 에서만 (traffic_state 는 읽기만)', () => {
    expect(latest('traffic_state')).not.toContain('_traffic_pay_owed');
    expect(latest('traffic_start')).toContain('_traffic_pay_owed');
    expect(latest('traffic_finish_verified')).toContain('_traffic_pay_owed');
    // 다 깬 뒤에는 traffic_start 가 'all cleared' 를 던져(되돌려져) 못 주므로 따로 받는다 (151)
    expect(latest('traffic_claim_owed')).toContain('_traffic_pay_owed');
  });
  it('run 없이 깬 판도 시간 검사 (마지막으로 서버에서 시작한 판부터)', () => {
    const f = latest('traffic_finish_verified');
    expect(f).toMatch(/if p_run is null then[\s\S]*not offline[\s\S]*'too fast'/);
  });
  it('_traffic_level_count 마지막 정의 = 판 개수 (npm run sqlrows)', () => {
    expect(Number(latest('_traffic_level_count').match(/select (\d+)/)![1])).toBe(LEVELS.length);
  });
  it('traffic-finish 는 같은 규칙 판본 · 같은 검증을 쓴다', () => {
    expect(fn).toContain("from '../_shared/traffic/verify.ts'");
    expect(fn).toContain('body?.rules !== TRAFFIC_RULES');
    expect(fn).toContain("sb.rpc('traffic_finish_verified'");
    expect(TRAFFIC_RULES).toBeGreaterThanOrEqual(1);
  });
  it('부딪힌 수는 하트 − 1 까지 (하트 0 이면 판 실패)', () => {
    expect(latest('traffic_finish_verified')).toContain(`p_bumps > ${HEARTS - 1}`);
  });
  it('traffic-finish 는 누른 수 · 부딪힌 수를 넘긴다', () => {
    expect(fn).toContain('p_taps: v.taps, p_bumps: v.bumps');
  });
  it('게임은 닫힌 채로 시작한다', () => {
    expect(sql).toContain("('game_open:traffic', 'false'::jsonb)");
  });
  it('기록 저장은 service_role 만, 표는 막는다', () => {
    expect(sql).toContain('revoke all on function public.traffic_finish_verified(uuid, uuid, int, int, int, text) from public, anon, authenticated');
    expect(sql).toContain('grant execute on function public.traffic_finish_verified(uuid, uuid, int, int, int, text) to service_role');
    for (const f of ['traffic_state()', 'traffic_start(int)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['traffic_profiles', 'traffic_runs', 'traffic_weekly']) {
      expect(sql).toContain(`alter table public.${tb} enable row level security`);
      expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
    }
    expect(sql).not.toMatch(/grant (insert|update|delete)/);
    expect(sql).not.toMatch(/grant select on public\.traffic_(profiles|runs|weekly|owned_themes|theme_pick) /);
  });
  it('관리자도 랭킹에 (132 이후)', () => {
    expect(sql).not.toMatch(/not coalesce\(p\.is_admin/);
  });
  it('시아코인은 게임 id traffic, 판마다 한 번', () => {
    expect(sql).toContain("public._grant_sia_coin(p_user, 'traffic', 'stage:' || p_stage)");
  });
});

describe('테마', () => {
  it('테마 목록 · 값이 theme-data.ts 와 같다', () => {
    const ids = latest('_traffic_theme_ids').match(/array\[(.*?)\]/)![1].match(/'(\w+)'/g)!.map(s => s.slice(1, -1));
    expect(ids).toEqual([...THEME_IDS]);
    expect(Number(latest('_traffic_theme_price').match(/select (\d+)/)![1])).toBe(THEME_PRICE);
  });
  it('테마 이름: 기본(마을 마당) + 파는 테마', () => {
    expect(Object.keys(THEME_NAMES).sort()).toEqual(['basic', ...THEME_IDS].sort());
  });
  it('기기에서 부르는 함수만 열고 표는 막는다', () => {
    for (const f of ['traffic_themes()', 'traffic_buy_theme(text)', 'traffic_set_theme(text)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['traffic_owned_themes', 'traffic_theme_pick']) expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
  });
  it('거절 글자는 시아블록과 같다', () => {
    for (const w of ["'bad theme'", "'not owned'", "'reason', 'owned'", "'reason', 'coin'"]) expect(sql).toContain(w);
  });
});
