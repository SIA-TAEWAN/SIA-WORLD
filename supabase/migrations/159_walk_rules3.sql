-- 시아산책 규칙 판본 3: 끝없는 모드에서 울타리 · 돌담에 걸려도 끝 (why 'fence', PRD '한 번 걸리면 끝'),
-- 36판을 PRD 최소 간격 '착지 후 다음 점프까지 0.6 / 0.5 / 0.35초' 대로 (1~4지역은 0.8 → 0.6) 다시 만들었다 (앞 장애물 착지 → 다음 점프 떼기, games/walk/scripts/gaps.ts).
-- 같은 판본 3에서 움직임도 바꿨다: 달리기 6 px/틱 + 가속 → 걷기 3 px/틱 (180 px/초), 가속 · 감속 없음. 점프 높이 · 시간은 그대로라 멀리 87 px,
-- 장애물 크기 · 위험물 속도 · 끝없는 모드 시간 문을 걷는 속도에 맞췄다 (config.ts · world.ts).
-- SQL 이 아는 것은 규칙 판본뿐이라 _walk_const 의 rules 만 2 → 3 (walk-finish 가 같은 판본만 받는다).
-- 점수 상한 50000 · 틱당 최소 시간 0.015초 · 끝없는 모드 거리 ≤ 틱 ÷ 4 m 는 그대로 맞다 (제한시간은 그대로, 걷기로 틱당 거리가 줄어 거리 상한에는 더 여유).
-- 저장된 기록(walk_profiles · walk_runs · walk_weekly)은 건드리지 않는다.

-- rules = supabase/functions/_shared/walk/config.ts 의 WALK_RULES, 나머지는 games/walk/src/net/api.ts 의 LIMITS · LIVES (tests/sql.test.ts)
create or replace function public._walk_const() returns jsonb language sql immutable as $$
  select '{"rules": 3, "stages": 36, "maxScore": 50000, "secPerTick": 0.015, "maxHours": 6, "catNeed": 3, "livesMax": 5, "regenSec": 1200}'::jsonb
$$;
revoke all on function public._walk_const() from public, anon, authenticated;
