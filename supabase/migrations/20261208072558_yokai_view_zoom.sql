-- 시아요괴행 규칙 2: 화면을 마계촌 비율로 가깝게 (판이 보는 창 1280×720 → 896×504, 캐릭터가 화면 높이의 약 12 %).
-- 요괴가 깨어나는 범위 · 카메라 · 보스 방 카메라가 바뀌어 같은 입력이 다른 결과를 내므로 YOKAI_RULES 와 함께 rules 를 2 로.
-- 바뀌는 것은 _yokai_const() 의 rules 하나 (나머지 값은 20261208030521_yokai.sql 그대로). 규칙 1 로 시작한 판은
-- yokai-finish 가 'old rules' 로 거절하고, 옛 탭의 yokai_start(p_rules 1) 도 'old rules'.
create or replace function public._yokai_const() returns jsonb language sql immutable as $$
  select '{"rules": 2, "maps": 12, "tickHz": 60, "realRatio": 0.9, "slackSec": 2, "maxHours": 6, "coinTicks": 900, "catNeed": 3,
    "maxScore": [595050, 609700, 628400, 630850, 672150, 651400, 668800, 669250, 690450, 693150, 709700, 743350]}'::jsonb
$$;
revoke all on function public._yokai_const() from public, anon, authenticated;
