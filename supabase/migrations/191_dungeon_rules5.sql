-- 시아던전 규칙 5: 묵직하게 — 걷는 빠르기 92 % (사람 · 요괴 · 보스), 점프는 높이 그대로 · 중력 5 → 7 (뜨고 떨어지는 것이 빨라짐).
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다 (규칙 숫자는 supabase/functions/_shared/dungeon/ 에만 있다).
-- 규칙 4 로 저장된 판은 dungeon_state 가 닫고 '게임이 새로워져서 이어할 수 없어요' 를 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 5, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
