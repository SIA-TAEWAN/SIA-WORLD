-- 시아의탑 규칙 판본 3 (2026-12-13): 보스 체력 절반(enemies.bossHp 0.75 → 0.375)과 보스방 끼임 공략 막기
-- (적이 기둥 모서리에서 멈춰 서지 않게 비껴 주기 고침 · 막힌 보스는 옆으로 돌아온다 · 막혀 선 보스의 주먹이 칼만큼 닿는다)로
-- 같은 기록이 다른 결과를 낸다. supabase/functions/_shared/tower/replay.ts 의 TOWER_RULES 와 같이 올린다
-- (20261210025221_tower_rules_easy.sql 의 정의 그대로, 값만 3). 옛 화면이 보낸 기록은 tower-finish 가 'old rules' 로 거절하고,
-- 기기는 저장된 상태를 다시 불러온다 (그 층은 처음부터).
create or replace function public._tower_rules() returns int language sql immutable as $$ select 3 $$;
revoke all on function public._tower_rules() from public, anon, authenticated;
