-- 시아에이스 규칙 4 (2026-12-13): 적 이동 경로(물결 · 옆에서 반원 · 멈칫 · V자 편대)와 탄 패턴(조준 줄 · 아래 2발 · 3팔 나선 ·
-- 흔들 부채 · 십자 · 원+조준 · 겹 회전)을 늘리고 스테이지 2–12 를 다시 만들었다. 보스 페이즈가 바뀌어도 보스가 처음 자리로
-- 튀지 않고, 보스 · 중간 보스가 쓰러져도 이미 쏜 탄은 남는다.
-- 같은 입력에 다른 결과가 나오므로 규칙 판본을 올린다 (supabase/functions/_shared/ace/replay.ts ACE_RULES = 4 와 같이).
-- 이전 판본으로 시작해 아직 끝나지 않은 판은 'old rules' 로 거절된다. 기존 기록 · 오늘의 도전 기록 · 하루 미션은 그대로 둔다.
create or replace function public._ace_rules() returns int language sql immutable as $$ select 4 $$;
revoke all on function public._ace_rules() from public, anon, authenticated;
