-- 시아요괴행 규칙 5 (2026-12-10 첫 3분 검토: 서툰 사람 봇이 1맵을 24판 중 한 번도 못 깸):
-- 1맵만 쉽게 — 강시 둘(시작 바로 앞 · 가시 바로 앞) 빼고 꼬마 도깨비를 블록 뒤에서 앞 평지로, 구덩이 둘 3칸 → 1칸, 가시 2칸 → 1칸,
-- 큰 도깨비(1맵 보스, 다른 맵에는 안 나옴) 체력 20 → 12 · 쉬는 틱 70 → 90 · 꼬마 도깨비 부르기 뺌. 같은 입력이 1맵에서 다른 결과를 낸다.
-- 바뀌는 것은 _yokai_const() 의 rules 와 1맵 maxScore (강시 둘이 빠져 499700 → 499300, sim.ts maxScore()). 나머지는 그대로.
-- 규칙 4 로 시작한 판은 yokai-finish 가 'old rules' 로 거절하고, 옛 탭의 yokai_start(p_rules 4) 도 'old rules'.
create or replace function public._yokai_const() returns jsonb language sql immutable as $$
  select '{"rules": 5, "maps": 12, "tickHz": 60, "realRatio": 0.9, "slackSec": 2, "maxHours": 6, "coinTicks": 900, "catNeed": 3,
    "maxScore": [499300, 501350, 515650, 499900, 556550, 538100, 555800, 515550, 577550, 585150, 578900, 632650]}'::jsonb
$$;
revoke all on function public._yokai_const() from public, anon, authenticated;
