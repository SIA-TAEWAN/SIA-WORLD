-- 시아던전 규칙 13 (2026-12-06, 사용자 요청): 주문 손질 + 마법 화살 반지.
--   마법 화살: 한 발 16 → 12, 발수는 레벨이 올라도 3발 그대로 (피해만 는다)
--   화염구: 맞는 범위 = 폭발 그림 (가로 반지름 270 · 깊이 108 타원), 그 안이면 몇 마리든 · 넘어져 있어도 맞는다
--   번개 · 얼음 폭풍 · 대폭발 · 붙잡기: 화면에 보이면 넘어져 있는 요괴도 대상 (얼음 · 붙잡기는 일어나자마자 멈춤)
--   마법 화살 반지 (rArrow) 추가: 상점 70금, 첫 상점부터 — 링 칸 순서가 바뀌므로 규칙 12 판과 섞이면 안 된다
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 12 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 13, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
