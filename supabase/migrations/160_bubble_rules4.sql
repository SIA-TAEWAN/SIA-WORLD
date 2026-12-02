-- 시아보글 규칙 4: 라운드 시작 · 다시 나올 때 무적 시간 3초 → 1초 (config.ts TIMES.invuln 180 → 60).
-- 같은 입력 기록의 결과가 달라지므로 BUBBLE_RULES 와 함께 rules 를 4 로 올린다 (규칙 3 판은 'old rules').
create or replace function public._bubble_const() returns jsonb language sql immutable as $$
  select '{"rules": 4, "regions": 12, "catNeed": 3, "chunkTicks": 108000, "runTicks": 1296000, "maxHours": 8}'::jsonb
$$;
revoke all on function public._bubble_const() from public, anon, authenticated;
