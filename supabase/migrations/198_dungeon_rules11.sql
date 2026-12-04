-- 시아던전 규칙 11 (12-04 전체검사): 붙잡힌 채 넘어진 요괴에 남던 멈춤 시간 · 대장이 쓰러질 때 잡고 있던 요괴 놓기 ·
-- 팁은 장마다 · 발판 없는 석상 구간은 '풀림' 없음 · 나간 사람은 상점 '다 샀음' · 링 묶음은 다 들어갈 때만 팔기 · 음식 소품은 금화.
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 10 으로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 11, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
