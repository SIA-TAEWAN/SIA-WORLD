// 테마 목록과 값 (그림 없이) — 142_swipe.sql 의 _swipe_theme_ids · _swipe_theme_price 와 같이 고친다 (tests/sql.test.ts)
// 구매는 게임마다 따로 (시아블록 · 시아팡팡에서 산 테마가 여기서 생기지 않는다)
export const THEME_IDS = ['jelly', 'gem', 'wood', 'neon', 'xmas'] as const;
export type ThemeId = 'basic' | typeof THEME_IDS[number];
/** 테마 하나 값 (시아코인) */
export const THEME_PRICE = 50;
