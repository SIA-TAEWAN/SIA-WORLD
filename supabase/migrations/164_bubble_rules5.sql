-- 시아보글 규칙 5: 거품 연사 속도 절반 (config.ts BUBBLE.fireCd 14 → 28, fireCdCandy 7 → 14).
-- 같은 입력 기록의 결과가 달라지므로 BUBBLE_RULES 와 함께 rules 를 5 로 올린다 (규칙 4 판은 'old rules').
create or replace function public._bubble_const() returns jsonb language sql immutable as $$
  select '{"rules": 5, "regions": 12, "catNeed": 3, "chunkTicks": 108000, "runTicks": 1296000, "maxHours": 8}'::jsonb
$$;
revoke all on function public._bubble_const() from public, anon, authenticated;
