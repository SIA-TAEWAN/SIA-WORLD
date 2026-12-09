-- 시아던전 규칙 17 (2026-12-09, 사용자 요청): 걸어 들어오는 요괴 (등장 enter) 도 맞는다.
--   화면에 보이는데 자리까지 걸어오는 동안은 공격이 안 맞았다. 위에서 떨어지는 요괴만 땅에 닿을 때까지 그대로 안 맞는다.
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 16 으로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 17, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
