-- 시아던전 규칙 14 (2026-12-06, 사용자 요청): 주문은 닿는 순간 피해.
--   마법 화살: 화살이 날아가 꽂히는 틱에 피해 (첫 발 20틱 · 8틱마다)
--   화염구: 불덩이가 26틱 날아가 바닥에 닿는 순간 터짐 — 그때 폭발 그림 안에 있는 요괴가 맞는다
--   대폭발: 유성 9개가 화면 왼쪽부터 떨어지고, 요괴는 자기 칸의 유성이 떨어질 때 맞는다 (30틱 · 7틱마다)
--   번개: 맞는 깊이 ± 52 → ± 72 (위아래로 조금 더)
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 13 으로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 14, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
