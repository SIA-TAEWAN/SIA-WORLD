-- 시아던전 규칙 9: 던지는 것 사이 기다림 0.75초 (ITEMS.throwCd), 던지는 단검 속도는 12 로 되돌림.
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 8 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 9, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
