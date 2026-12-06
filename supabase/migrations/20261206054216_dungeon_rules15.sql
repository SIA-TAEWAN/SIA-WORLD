-- 시아던전 규칙 15 (2026-12-06, 사용자 요청): 마법 화살 3발 × 12 → 4발 × 14.
--   규칙 13 · 14 뒤 마법사 봇이 받는 피해가 +18% 늘고 게임오버가 생겨서 되돌려 준다.
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 14 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 15, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
