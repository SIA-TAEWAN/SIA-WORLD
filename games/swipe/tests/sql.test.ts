import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../src/net/api.ts';
import { SWIPE_RULES } from '../src/rules.ts';
import { THEME_IDS, THEME_PRICE } from '../src/ui/theme-data.ts';
import { THEMES } from '../src/ui/themes.ts';

const sql = readFileSync(new URL('../../../supabase/migrations/142_swipe.sql', import.meta.url), 'utf8');
const fn = readFileSync(new URL('../../../supabase/functions/swipe-finish/index.ts', import.meta.url), 'utf8');

describe('서버와 같은 한계', () => {
  it('_swipe_const 가 LIMITS 와 같다', () => {
    const m = sql.match(/_swipe_const\(\)[\s\S]*?select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual({ ...LIMITS });
  });
  it('swipe-finish 는 같은 규칙 판본을 확인한다', () => {
    expect(fn).toContain("from '../_shared/swipe/verify.ts'");
    expect(fn).toContain('body?.rules !== SWIPE_RULES');
    expect(SWIPE_RULES).toBeGreaterThanOrEqual(1);
  });
  it('게임은 닫힌 채로 시작한다', () => {
    expect(sql).toContain("('game_open:swipe', 'false'::jsonb)");
  });
});

describe('테마 (142)', () => {
  const t = sql;
  it('테마 목록 · 값이 theme-data.ts 와 같다', () => {
    const ids = t.match(/_swipe_theme_ids\(\)[\s\S]*?array\[(.*?)\]/)![1].match(/'(\w+)'/g)!.map(s => s.slice(1, -1));
    expect(ids).toEqual([...THEME_IDS]);
    // 값은 175 에서 다시 정했다 (20 % 싸게)
    const t175 = readFileSync(new URL('../../../supabase/migrations/175_coin_discount.sql', import.meta.url), 'utf8');
    expect(Number(t175.match(/_swipe_theme_price\(\)[\s\S]*?select (\d+)/)![1])).toBe(THEME_PRICE);
  });
  it('기기에서 부르는 함수만 열고 표는 막는다', () => {
    for (const f of ['swipe_themes()', 'swipe_buy_theme(text)', 'swipe_set_theme(text)', 'swipe_state()', 'swipe_start()']) expect(t).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['swipe_owned_themes', 'swipe_theme_pick', 'swipe_runs', 'swipe_bests', 'swipe_weekly']) expect(t).toContain(`revoke all on public.${tb} from anon, authenticated`);
    // 표는 막고 랭킹 뷰만 읽기
    expect(t.match(/grant (select|insert|update|delete)[^;]*/g)).toEqual(['grant select on public.swipe_ranking to anon, authenticated', 'grant select on public.swipe_weekly_ranking to anon, authenticated']);
    expect(t).toContain('grant execute on function public.swipe_finish_verified(uuid, uuid, jsonb, int, text) to service_role');
  });
  it('그림이 있는 테마 = 파는 테마 + 기본', () => {
    expect(THEMES.map(x => x.id)).toEqual(['basic', ...THEME_IDS]);
  });
});

describe('랭킹 (132 이후 규칙)', () => {
  it('관리자도 랭킹에 넣는다', () => {
    expect(sql).not.toContain('is_admin');
  });
});
