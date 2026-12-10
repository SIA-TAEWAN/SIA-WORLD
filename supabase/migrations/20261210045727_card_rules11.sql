-- 시아카드배틀 규칙 11 (2026-12-10): 숨은 4막 보스 어둑시니만 약하게 — 체력 428 → 370 · 덮침 12 → 11 · 덮침 세 번 8 → 7×3.
--   사람 흉내 봇 쓰러짐 31% → 16% (3막 보스 16~17% 와 같은 수준). 숫자는 규칙 코드에만 있다 (supabase/functions/_shared/card/data/enemies.ts).
--   _card_const('rules') 10 → 11 (RULES_VERSION 11). 판본이 바뀌면 진행 중인 판은 이어 할 수 없다.
--   다시 정의하는 함수 (마지막 정의는 20261209051531_card_rules10.sql — 값만 11, 권한 그대로): _card_const

create or replace function public._card_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'rules' then 11           -- RULES_VERSION (run.ts)
    when 'mastery_open' then 2     -- MASTERY_OPEN: 고를 수 있는 가장 높은 숙련 단계 (2단계까지만 있다)
    when 'coin_acts' then 3        -- COIN_ACTS: 한 판 시아코인 최대
    when 'coin_acts_true' then 4   -- COIN_ACTS_TRUE: 어둑시니까지 깬 판
    when 'max_log' then 30000      -- MAX_LOG: 입력 기록 최대 길이
    when 'score_floor' then 10     -- DAILY_SCORE (오늘의 도전 점수)
    when 'score_elite' then 30
    when 'score_boss' then 100
    when 'cat_need' then 1         -- 고양이: 보통 판 클리어 수
    when 'admin_gold' then 10000   -- ADMIN_START_GOLD (run.ts): 관리자 시험 판 시작 엽전
  end
$$;
revoke all on function public._card_const(text) from public, anon, authenticated;
