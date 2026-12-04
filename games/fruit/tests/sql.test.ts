import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DROP_GAP, FRUIT_RULES, LIMITS, TICKS, TOP } from '../src/rules.ts';
import { THEME_IDS, THEME_PRICE } from '../src/ui/theme-data.ts';
import { THEMES } from '../src/ui/themes.ts';

const sql = readFileSync(new URL('../../../supabase/migrations/201_fruit.sql', import.meta.url), 'utf8');
const fn = readFileSync(new URL('../../../supabase/functions/fruit-finish/index.ts', import.meta.url), 'utf8');

describe('서버와 같은 한계', () => {
  it('_fruit_const 가 LIMITS 와 같다 · 떨어뜨리기 간격과 같은 0.5초', () => {
    const m = sql.match(/_fruit_const\(\)[\s\S]*?select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual({ ...LIMITS });
    expect(LIMITS.secPerDrop).toBe(DROP_GAP / TICKS);
  });
  it('fruit-finish 는 같은 규칙 판본 · 같은 검사 코드를 쓴다', () => {
    expect(fn).toContain("from '../_shared/fruit/verify.ts'");
    expect(fn).toContain('body?.rules !== FRUIT_RULES');
    expect(FRUIT_RULES).toBeGreaterThanOrEqual(1);
  });
  it('과일 단계 수가 SQL 검사와 같다', () => {
    expect(sql).toContain(`tf > ${TOP}`);
  });
  it('게임은 닫힌 채로 시작하고, 시작은 닫힌 게임을 막는다', () => {
    expect(sql).toContain("('game_open:fruit', 'false'::jsonb)");
    expect(sql).toMatch(/function public\.fruit_start\(\)[\s\S]*?begin\s+perform public\._require_open\('fruit'\);/);
  });
  it('기록 함수는 service_role 만, 표는 막는다', () => {
    expect(sql).toContain('grant execute on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) to service_role');
    for (const tb of ['fruit_runs', 'fruit_bests', 'fruit_weekly', 'fruit_owned_themes', 'fruit_theme_pick']) expect(sql).toContain(`revoke all on public.${tb} from anon, authenticated`);
    expect(sql.match(/grant (insert|update|delete)/)).toBeNull();
  });
});

describe('테마', () => {
  it('테마 목록 · 값이 theme-data.ts 와 같다', () => {
    const ids = sql.match(/_fruit_theme_ids\(\)[\s\S]*?array\[(.*?)\]/)![1].match(/'(\w+)'/g)!.map(s => s.slice(1, -1));
    expect(ids).toEqual([...THEME_IDS]);
    expect(Number(sql.match(/_fruit_theme_price\(\)[\s\S]*?select (\d+)/)![1])).toBe(THEME_PRICE);
  });
  it('기기에서 부르는 함수만 연다', () => {
    for (const f of ['fruit_themes()', 'fruit_buy_theme(text)', 'fruit_set_theme(text)']) expect(sql).toContain(`grant execute on function public.${f} to authenticated`);
  });
  it('그림이 있는 테마 = 파는 테마 + 기본', () => {
    expect(THEMES.map(x => x.id)).toEqual(['basic', ...THEME_IDS]);
  });
});
