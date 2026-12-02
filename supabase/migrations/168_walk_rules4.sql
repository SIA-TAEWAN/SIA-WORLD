-- 시아산책 규칙 판본 4: 새 장애물 두 가지.
--   통나무 계단 ('stairs'): 연못 위에 한 칸씩 높아지는 가만히 있는 발판 n 개, 꼭대기에서 다시 한 칸씩 내려온다 (칸 사이는 물 — 떨어지면 실수).
--   덩굴 두 번 ('vine2'): 덩굴 하나로는 못 건너는 넓은 연못에 덩굴 둘 — 첫 덩굴을 놓고 날아가며 둘째 덩굴을 잡아 건넌다.
-- 36판을 다시 만들었고 (계단 3지역부터, 덩굴 두 번 6지역부터) 끝없는 모드 조각 후보에도 넣었다 (supabase/functions/_shared/walk/world.ts).
-- SQL 이 아는 것은 규칙 판본뿐이라 _walk_const 의 rules 만 3 → 4 (walk-finish 가 같은 판본만 받는다). 나머지 수치는 그대로.
-- 저장된 기록(walk_profiles · walk_runs · walk_weekly)은 건드리지 않는다.

-- rules = supabase/functions/_shared/walk/config.ts 의 WALK_RULES, 나머지는 games/walk/src/net/api.ts 의 LIMITS · LIVES (tests/sql.test.ts)
create or replace function public._walk_const() returns jsonb language sql immutable as $$
  select '{"rules": 4, "stages": 36, "maxScore": 50000, "secPerTick": 0.015, "maxHours": 6, "catNeed": 3, "livesMax": 5, "regenSec": 1200}'::jsonb
$$;
revoke all on function public._walk_const() from public, anon, authenticated;
