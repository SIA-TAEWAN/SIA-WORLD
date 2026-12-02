-- 시아대전 규칙 3: 포병 장전 시간 3초 → 6초 (대포를 쏘는 횟수 절반, supabase/functions/_shared/war/battle.ts BTL.art.reload 180 → 360).
-- 같은 입력이 다른 결과를 내므로 WAR_RULES = 3 (config.ts) 와 함께 올린다. 162_war_rules2.sql 의 _war_const() 를 그대로 옮기고 rules 만 바꾼다.

-- rules = supabase/functions/_shared/war/config.ts 의 WAR_RULES. logChars = LOG_CAP.json(400000) × 1.5:
-- 화면은 JSON.stringify 길이를 재지만 jsonb::text 는 ', ' · ': ' 처럼 띄어 쓴 글자가 더 길다 (짧은 행동이 많으면 ~1.4배)
create or replace function public._war_const() returns jsonb language sql immutable as $$
  select '{"rules": 3, "turns": 12, "logChars": 600000, "maxDays": 14, "minWinSec": 60, "catNeed": 3}'::jsonb
$$;
revoke all on function public._war_const() from public, anon, authenticated;
