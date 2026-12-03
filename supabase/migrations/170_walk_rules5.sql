-- 시아산책 규칙 판본 5: 덩굴을 놓을 때 반동.
--   놓는 순간 위로 더하는 속도 512 → 1792 (7 px/틱), 덩굴 끝의 가로 속도 1.5배 — 놓자마자 바닥으로 툭 떨어지지 않고 포물선으로 날아간다.
--   수치는 supabase/functions/_shared/walk/config.ts (PHYS.vineBoost · vineFling). 36판과 봇 기록을 새 규칙으로 다시 만들었다.
-- SQL 이 아는 것은 규칙 판본뿐이라 _walk_const 의 rules 만 4 → 5 (walk-finish 가 같은 판본만 받는다). 나머지 수치는 그대로.
-- 저장된 기록(walk_profiles · walk_runs · walk_weekly)은 건드리지 않는다.

-- rules = supabase/functions/_shared/walk/config.ts 의 WALK_RULES, 나머지는 games/walk/src/net/api.ts 의 LIMITS · LIVES (tests/sql.test.ts)
create or replace function public._walk_const() returns jsonb language sql immutable as $$
  select '{"rules": 5, "stages": 36, "maxScore": 50000, "secPerTick": 0.015, "maxHours": 6, "catNeed": 3, "livesMax": 5, "regenSec": 1200}'::jsonb
$$;
revoke all on function public._walk_const() from public, anon, authenticated;
