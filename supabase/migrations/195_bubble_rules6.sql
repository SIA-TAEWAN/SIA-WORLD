-- 시아보글 규칙 6: 점프해서 공중에 너무 오래 있던 것 — 중력 6 → 8, 떨어지는 최고 속도 40 → 48,
-- 점프 처음 속도 130 → 151 (오르는 높이는 거의 같게: 판 모양 · 닿는 발판은 그대로). config.ts PHYS.
-- 같은 입력 기록의 결과가 달라지므로 BUBBLE_RULES 와 함께 rules 를 6 으로 올린다 (규칙 5 판은 'old rules').
create or replace function public._bubble_const() returns jsonb language sql immutable as $$
  select '{"rules": 6, "regions": 12, "catNeed": 3, "chunkTicks": 108000, "runTicks": 1296000, "maxHours": 8}'::jsonb
$$;
revoke all on function public._bubble_const() from public, anon, authenticated;
