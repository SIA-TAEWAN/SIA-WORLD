-- 시아던전 규칙 18 (2026-12-10, 주인 요청: 초보가 1장도 못 깬다 — 혼자 14판 중 10판이 1장에서 끝남): 모든 장을 쉽게.
--   장마다 받는 피해 % (foeDmgPct) 를 낮춤 (1장 55 · 2장 65 · 3장 85 · 4장 90 · 5장 95 · 6장 90 · 7장 105 · 8장 110),
--   무리를 다 물리쳐 GO 가 뜰 때 체력 25 % · 보스방에 들어갈 때 50 % 회복, 보스 체력 75 %, 보스 졸개 부르기 한 단계에 한 번,
--   1장 마지막 무리 도깨비 6 → 4.
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 17 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 18, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
