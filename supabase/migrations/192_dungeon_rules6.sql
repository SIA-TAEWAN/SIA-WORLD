-- 시아던전 규칙 6: 마법사 특수 버튼 구슬 피해 16 → 19 (ITEMS.orb).
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 5 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 6, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
