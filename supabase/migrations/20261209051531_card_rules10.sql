-- 시아카드배틀 규칙 10 (주인 결정 2026-12-09):
--   · 숙련은 2단계까지만 — 3단계부터 없앰 (3 상점 가격 · 4 쉼터 회복 · 5 막 보스 체력 규칙과 6~10 데이터 삭제): mastery_open 5 → 2.
--     card_start 는 least(mastery_open, 영웅 단계) 로 막으므로 3 이상은 더 고를 수 없다. 이미 쌓인 card_heroes 의 mastery · best 3~5 는 건드리지 않는다.
--   · 영웅 13명 체력 +5% · 모든 요괴 체력 -5% (반올림). 숫자는 규칙 코드에만 있다 (supabase/functions/_shared/card/data).
--   _card_const('rules') 9 → 10 (RULES_VERSION 10). 판본이 바뀌면 진행 중인 판은 이어 할 수 없다.
--   다시 정의하는 함수 (마지막 정의는 20261209032100_card_rules9.sql — 권한 그대로): _card_const

create or replace function public._card_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'rules' then 10           -- RULES_VERSION (run.ts)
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
