-- 시아배구 첫 점 봐주기 (첫 3분 검토, 2026-12-10): AI 가 상대 0점일 때(1:0 · 2:0) 느슨하게 한다
-- (supabase/functions/_shared/volleyball/ai.ts AiOptions.mercyReact · mercyError).
-- volleyball-finish 가 AI 대전을 다시 돌릴 때 AI 도 같이 돌리므로 같은 기록이 다른 결과를 낸다 → 규칙 판본을 올린다.
--   _volleyball_rules()   2 → 3  = supabase/functions/_shared/volleyball/verify.ts VOLLEY_RULES
-- 마지막 정의: 20261207050348_ai_human_rules.sql (select 2). 예전 판본으로 연 판 · 예전 탭이 보낸 기록은 'old rules' 로 거절된다 (기기가 새로고침을 권한다).

create or replace function public._volleyball_rules() returns int
language sql immutable as $$ select 3 $$;
revoke all on function public._volleyball_rules() from public, anon, authenticated;
