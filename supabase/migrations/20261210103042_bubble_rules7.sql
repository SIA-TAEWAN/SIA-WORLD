-- 시아보글 규칙 7 (2026-12-10 첫 3분 검토): 1지역(라운드 1~8)은 쓰러져도 목숨이 줄지 않는다 (config.ts FREE_LIFE_ROUNDS).
-- 목숨 두 개로는 처음 하는 사람이 30초 안에 게임 오버였다 (games/bubble/scripts/novice-run.ts).
-- 같은 입력 기록의 결과가 달라지므로 BUBBLE_RULES 와 함께 rules 를 7 로 올린다 (규칙 6 판은 'old rules').
create or replace function public._bubble_const() returns jsonb language sql immutable as $$
  select '{"rules": 7, "regions": 12, "catNeed": 3, "chunkTicks": 108000, "runTicks": 1296000, "maxHours": 8}'::jsonb
$$;
revoke all on function public._bubble_const() from public, anon, authenticated;
