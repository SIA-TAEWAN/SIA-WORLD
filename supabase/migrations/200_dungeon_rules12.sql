-- 시아던전 규칙 12: 올려치기 (콤보 중 ⤴️) 가 한 동작으로 — 올려쳐 띄움 → 따라 뛰어오름 → 내려찍어 꽂음 → 착지 충격파.
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 11 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 12, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
