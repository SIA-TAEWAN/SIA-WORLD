-- 시아산책 규칙 판본 2: 점프를 시아레이스 허들 점프처럼 낮고 빠르게 (끝까지 눌러 약 68 px · 0.48초, 내려올 때 중력 2배),
-- 울타리 · 북 · 덩굴 · 요괴 크기를 새 점프에 맞추고 36판을 다시 만들었다 (판이 짧아지고 제한시간 62~54초).
-- SQL 이 아는 것은 규칙 판본뿐이라 _walk_const 의 rules 만 1 → 2 (walk-finish 가 같은 판본만 받는다).
-- 점수 상한 50000 · 틱당 최소 시간 0.015초 · 끝없는 모드 거리 ≤ 틱 ÷ 4 m 는 그대로 맞다 (최고 속도 6 px/틱 = 8틱/m).
-- 저장된 기록(walk_profiles · walk_runs · walk_weekly)은 건드리지 않는다.

-- rules = supabase/functions/_shared/walk/config.ts 의 WALK_RULES, 나머지는 games/walk/src/net/api.ts 의 LIMITS · LIVES (tests/sql.test.ts)
create or replace function public._walk_const() returns jsonb language sql immutable as $$
  select '{"rules": 2, "stages": 36, "maxScore": 50000, "secPerTick": 0.015, "maxHours": 6, "catNeed": 3, "livesMax": 5, "regenSec": 1200}'::jsonb
$$;
revoke all on function public._walk_const() from public, anon, authenticated;
