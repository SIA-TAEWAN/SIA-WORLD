// 테마 목록과 값 (그림 없이) — 201_fruit.sql 의 _fruit_theme_ids · _fruit_theme_price 와 같이 고친다 (tests/sql.test.ts)
export const THEME_IDS = ['jelly', 'gem', 'wood', 'neon', 'xmas'] as const;
export type ThemeId = 'basic' | typeof THEME_IDS[number];
/** 테마 하나 값 (해피코인) */
export const THEME_PRICE = 40;
