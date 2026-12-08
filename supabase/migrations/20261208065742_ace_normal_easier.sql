-- 시아에이스: 2026-12-08 '보통' 난이도 완화 (적 탄 속도 1.8 → 1.5 · 발사 간격 0.75 → 0.85 · 목숨 2 → 3).
-- '어려움' 은 그대로. 같은 입력에 다른 결과가 나오므로 규칙 판본을 올린다 (replay.ts ACE_RULES = 2 와 같이).
-- 이전 판본으로 시작해 아직 끝나지 않은 판은 'old rules' 로 거절된다. 기존 보통 랭킹 기록은 그대로 둔다.
create or replace function public._ace_rules() returns int language sql immutable as $$ select 2 $$;
revoke all on function public._ace_rules() from public, anon, authenticated;
