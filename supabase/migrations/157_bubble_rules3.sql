-- 시아보글 규칙 3: 십자가 세 가지 (불십자가 · 물십자가 · 천둥십자가 — 같은 종류 특수 거품 5개, 대장전 라운드 제외)
-- 와 십자가로 없앤 요괴의 다이아몬드 간식 (10,000점).
-- 같은 입력 기록의 결과가 달라지므로 config.ts BUBBLE_RULES 와 함께 rules 를 3 으로 올린다.
-- 규칙 2 로 시작한 판은 bubble-finish 가 'old rules' 로 거절한다 (게임은 아직 닫힘 — 테스트 판만 해당).
create or replace function public._bubble_const() returns jsonb language sql immutable as $$
  select '{"rules": 3, "regions": 12, "catNeed": 3, "chunkTicks": 108000, "runTicks": 1296000, "maxHours": 8}'::jsonb
$$;
revoke all on function public._bubble_const() from public, anon, authenticated;
