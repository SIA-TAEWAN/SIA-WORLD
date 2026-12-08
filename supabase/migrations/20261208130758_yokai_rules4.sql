-- 시아요괴행 규칙 4 (주인: "총알속도를 조금 올려줘" = 연사 간격 짧게 · "근거리 공격 범위를 앞쪽으로 넓히고 이펙트도 키워줘"):
-- 공격 간격 약 0.72배 · 근접 상자 앞쪽 약 1.4배 · 보스 체력 약 1.3배로 같은 입력이 다른 결과를 낸다.
-- 바뀌는 것은 _yokai_const() 의 rules 뿐 (maxScore 는 sim.ts maxScore() 그대로). 나머지는 그대로.
-- 규칙 3 으로 시작한 판은 yokai-finish 가 'old rules' 로 거절하고, 옛 탭의 yokai_start(p_rules 3) 도 'old rules'.
create or replace function public._yokai_const() returns jsonb language sql immutable as $$
  select '{"rules": 4, "maps": 12, "tickHz": 60, "realRatio": 0.9, "slackSec": 2, "maxHours": 6, "coinTicks": 900, "catNeed": 3,
    "maxScore": [499700, 501350, 515650, 499900, 556550, 538100, 555800, 515550, 577550, 585150, 578900, 632650]}'::jsonb
$$;
revoke all on function public._yokai_const() from public, anon, authenticated;
