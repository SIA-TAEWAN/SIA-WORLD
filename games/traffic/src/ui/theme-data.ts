// 테마 목록과 값 (그림 없이) — 146_traffic.sql 의 _traffic_theme_ids · _traffic_theme_price 와 같이 고친다 (tests/sql.test.ts)
export const THEME_IDS = ['jelly', 'gem', 'wood', 'neon', 'xmas'] as const;
export type ThemeId = 'basic' | typeof THEME_IDS[number];
/** 테마 하나 값 (시아코인) */
export const THEME_PRICE = 40;
/** 테마 이름 (기본 '마을 마당'은 무료, 누구나) */
export const THEME_NAMES: Record<ThemeId, string> = {
  basic: '마을 마당',
  jelly: '젤리 사탕',
  gem: '보석함',
  wood: '원목 장난감',
  neon: '네온 오락실',
  xmas: '크리스마스',
};
