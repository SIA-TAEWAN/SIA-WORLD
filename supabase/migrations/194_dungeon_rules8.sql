-- 시아던전 규칙 8: 기름병 불이 요괴를 넘어뜨리고 누운 요괴도 다시 넘어뜨림, 황소 돌진 16 → 11, 던지는 단검 12 → 9.
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 7 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 8, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
