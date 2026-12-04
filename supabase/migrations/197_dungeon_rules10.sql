-- 시아던전 규칙 10: 사과 · 복숭아 (음식) 를 떨어뜨리지 않음, 붙잡기 4초 → 8초, 얼음 폭풍 얼어붙음 3초 → 8초.
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 9 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 10, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
