-- 시아요괴행 규칙 3 (주인: 연사 1초에 한 발 정도 · 총알 느리게 + 비거리 길게 · 보스 체력 맞춤 · 맵 길이 줄이기 · 2층에서도 1층이 보이게):
-- 공격 간격 · 투사체 · 보스 체력 · 맵(구간을 잘라 약 30 % 짧게, 제한 시간 190~240초) · 세로 카메라가 바뀌어 같은 입력이 다른 결과를 낸다.
-- 바뀌는 것은 _yokai_const() 의 rules 와 maxScore (맵이 짧아져 상한이 낮아짐 = sim.ts maxScore()). 나머지는 그대로.
-- 규칙 2 로 시작한 판은 yokai-finish 가 'old rules' 로 거절하고, 옛 탭의 yokai_start(p_rules 2) 도 'old rules'.
create or replace function public._yokai_const() returns jsonb language sql immutable as $$
  select '{"rules": 3, "maps": 12, "tickHz": 60, "realRatio": 0.9, "slackSec": 2, "maxHours": 6, "coinTicks": 900, "catNeed": 3,
    "maxScore": [499700, 501350, 515650, 499900, 556550, 538100, 555800, 515550, 577550, 585150, 578900, 632650]}'::jsonb
$$;
revoke all on function public._yokai_const() from public, anon, authenticated;
