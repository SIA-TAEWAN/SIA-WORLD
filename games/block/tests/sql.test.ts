import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../src/net/api.ts';
import { BLOCK_RULES } from '../src/rules.ts';
import { THEME_IDS, THEME_PRICE } from '../src/ui/theme-data.ts';
import { THEMES } from '../src/ui/themes.ts';

const sql = readFileSync(new URL('../../../supabase/migrations/122_block.sql', import.meta.url), 'utf8');
const fn = readFileSync(new URL('../../../supabase/functions/block-finish/index.ts', import.meta.url), 'utf8');

describe('서버와 같은 한계', () => {
  it('_block_const 가 LIMITS 와 같다', () => {
    const m = sql.match(/_block_const\(\)[\s\S]*?select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual({ ...LIMITS });
  });
  it('block-finish 는 같은 규칙 판본을 확인한다', () => {
    expect(fn).toContain("from '../_shared/block/verify.ts'");
    expect(fn).toContain('body?.rules !== BLOCK_RULES');
    expect(BLOCK_RULES).toBeGreaterThanOrEqual(1);
  });
  it('게임은 닫힌 채로 시작한다', () => {
    expect(sql).toContain("('game_open:block', 'false'::jsonb)");
  });
});

describe('테마 (129)', () => {
  const t = readFileSync(new URL('../../../supabase/migrations/129_block_themes.sql', import.meta.url), 'utf8');
  it('테마 목록 · 값이 theme-data.ts 와 같다', () => {
    const ids = t.match(/_block_theme_ids\(\)[\s\S]*?array\[(.*?)\]/)![1].match(/'(\w+)'/g)!.map(s => s.slice(1, -1));
    expect(ids).toEqual([...THEME_IDS]);
    // 값은 175 에서 다시 정했다 (20 % 싸게)
    const t175 = readFileSync(new URL('../../../supabase/migrations/175_coin_discount.sql', import.meta.url), 'utf8');
    expect(Number(t175.match(/_block_theme_price\(\)[\s\S]*?select (\d+)/)![1])).toBe(THEME_PRICE);
  });
  it('기기에서 부르는 함수만 열고 표는 막는다', () => {
    for (const f of ['block_themes()', 'block_buy_theme(text)', 'block_set_theme(text)']) expect(t).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['block_owned_themes', 'block_theme_pick']) expect(t).toContain(`revoke all on public.${tb} from anon, authenticated`);
    expect(t).not.toMatch(/grant (select|insert|update|delete)/);
  });
  it('그림이 있는 테마 = 파는 테마 + 기본', () => {
    expect(THEMES.map(x => x.id)).toEqual(['basic', ...THEME_IDS]);
  });
});
