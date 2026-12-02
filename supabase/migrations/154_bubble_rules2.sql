-- 시아보글 규칙 2: 능력 아이템(신발 · 사탕 · 우산 · 시계)은 한 라운드에 하나만 나온다 (나오는 조건은 그대로).
-- 같은 입력 기록의 결과가 달라지므로 config.ts BUBBLE_RULES 와 함께 rules 를 2 로 올린다.
-- 규칙 1 로 시작한 판은 bubble-finish 가 'old rules' 로 거절한다 (게임은 아직 닫힘 — 테스트 판만 해당).
create or replace function public._bubble_const() returns jsonb language sql immutable as $$
  select '{"rules": 2, "regions": 12, "catNeed": 3, "chunkTicks": 108000, "runTicks": 1296000, "maxHours": 8}'::jsonb
$$;
revoke all on function public._bubble_const() from public, anon, authenticated;
