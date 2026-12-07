-- 시아던전 규칙 16 (2026-12-07 검토, 사용자 승인): 저주받은 무기의 체력 깎임은 시전자가 살아 있을 때만.
--   날아가던 주문 (마법 화살 ≤ 44틱 · 불덩이 26틱, 규칙 14~) 이 시전자가 쓰러진 뒤 닿으면
--   p.hp = max(1, …) 로 쓰러진 영웅의 체력이 1 로 보였다.
-- 같은 입력이 다른 결과를 낼 수 있으므로 규칙 번호만 올린다. 규칙 15 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 16, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
