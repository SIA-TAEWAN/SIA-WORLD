-- 시아의탑 규칙 판본 2 (2026-12-10 난이도 완화): 받는 피해 · 독 · 보스 체력 · 1~2층 구성 · 1~2층 층 보너스가 바뀌어
-- 같은 기록이 다른 결과를 낸다. supabase/functions/_shared/tower/replay.ts 의 TOWER_RULES 와 같이 올린다 (181_tower_verify.sql 의 정의 그대로, 값만 2).
-- 옛 화면(판본 1)이 보낸 기록은 tower-finish 가 'old rules' 로 거절하고, 기기는 저장된 상태를 다시 불러온다 (그 층은 처음부터).
create or replace function public._tower_rules() returns int language sql immutable as $$ select 2 $$;
revoke all on function public._tower_rules() from public, anon, authenticated;
