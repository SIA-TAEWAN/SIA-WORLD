// 테마 목록과 값 (그림 없이) — 20261208035024_hive.sql 의 _hive_theme_ids · _hive_theme_price 와 같이 고친다 (tests/sql.test.ts)
export const THEME_IDS = ['honey', 'jelly', 'gem', 'neon', 'xmas'] as const;
export type ThemeId = 'basic' | typeof THEME_IDS[number];
/** 테마 하나 값 (해피코인) */
export const THEME_PRICE = 40;
