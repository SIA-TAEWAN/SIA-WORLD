-- 시아보글 규칙 8 (2026-12-13 주인 요청 "분홍색 사탕의 사거리 증가"): 분홍 사탕(먼거리, candyRange)을 먹으면
-- 거품이 날아가는 시간이 18 → 27 틱 (config.ts BUBBLE.shotTicksCandy — 사탕 사거리 1.5배, 벽에 닿으면 그 자리에서 멈춘다).
-- 같은 입력 기록의 결과가 달라지므로 BUBBLE_RULES 와 함께 rules 를 8 로 올린다 (규칙 7 판은 'old rules').
create or replace function public._bubble_const() returns jsonb language sql immutable as $$
  select '{"rules": 8, "regions": 12, "catNeed": 3, "chunkTicks": 108000, "runTicks": 1296000, "maxHours": 8}'::jsonb
$$;
revoke all on function public._bubble_const() from public, anon, authenticated;
