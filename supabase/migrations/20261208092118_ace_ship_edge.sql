-- 시아에이스: 2026-12-08 기체가 갈 수 있는 좌우 끝을 36 → 56 으로 (기체 그림 반 폭 — 날개가 화면 밖으로 잘리지 않게).
-- 같은 입력에 다른 결과가 나오므로 규칙 판본을 올린다 (replay.ts ACE_RULES = 3 과 같이).
-- 이전 판본으로 시작해 아직 끝나지 않은 판은 'old rules' 로 거절된다. 기존 기록은 그대로 둔다.
create or replace function public._ace_rules() returns int language sql immutable as $$ select 3 $$;
revoke all on function public._ace_rules() from public, anon, authenticated;
