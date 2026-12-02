-- 시아대전 규칙 4: 같은 입력이 다른 결과를 내므로 WAR_RULES = 4 (config.ts) 와 함께 올린다.
-- 166_war_rules3.sql 의 _war_const() 를 그대로 옮기고 rules 만 바꾼다. 바뀐 것 두 가지:
--   (1) 전투 천천히 (supabase/functions/_shared/war/battle.ts): 보병 걸음 10 → 8, 보병 장전 120 → 150 틱,
--       기병 돌격 40 → 32 · 물러나기 24 → 19 · 칼 휘두르기 30 → 38 틱,
--       시작 자리 (내 쪽 끝에서 px) 보병 230 → 170 · 기병 130 → 100 · 포병 60 → 44.
--   (2) 열차 습격에 올라타기 구간 (action.ts ACT.train.board): 병사가 선로 옆 땅에서 달리고 열차가 뒤에서 지나간다.
--       객차 뒤끝 사다리에 맞춰 점프하면 그 객차 지붕으로 올라가 기관차까지 달린다 (앞 객차일수록 사다리가 좁다).
--       맨 뒤 객차까지 놓치면 실패. 열차 습격 시간 40초 → 50초.

-- rules = supabase/functions/_shared/war/config.ts 의 WAR_RULES. logChars = LOG_CAP.json(400000) × 1.5:
-- 화면은 JSON.stringify 길이를 재지만 jsonb::text 는 ', ' · ': ' 처럼 띄어 쓴 글자가 더 길다 (짧은 행동이 많으면 ~1.4배)
create or replace function public._war_const() returns jsonb language sql immutable as $$
  select '{"rules": 4, "turns": 12, "logChars": 600000, "maxDays": 14, "minWinSec": 60, "catNeed": 3}'::jsonb
$$;
revoke all on function public._war_const() from public, anon, authenticated;
