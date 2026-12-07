-- 시아대전 규칙 7: 혼자 하기의 적 AI 가 사람처럼 바뀌어 (ai.ts AI 판본 2) 같은 기록이 다른 결과를 내므로 WAR_RULES = 7 (config.ts) 와 함께 올린다.
-- 172_war_rules6.sql 의 _war_const() 를 그대로 옮기고 rules 만 바꾼다 (규칙 숫자는 SQL 에 두지 않는다). 바뀐 것:
--   지도 · 전투 · 액션 규칙은 6 과 같다. 적 AI 만: 판마다 성향 (공격형 · 수비형 · 기습형), 불리하면 모으고 유리하면 몰아치기,
--   사람의 약한 곳 노리기, 반응 지연 · 판단 실수 (쉬움일수록 많이).
-- war-finish 는 6 도 받는다 (config.ts WAR_RULES_OK): 규칙 6 으로 시작해 저장해 둔 판 · 배포 때 두던 탭은 예전 AI 로 다시 돌린다.
-- 1:1 판(war_pvp_matches.rules)은 AI 가 없어 6 · 7 이 똑같이 다시 돌아간다.
create or replace function public._war_const() returns jsonb language sql immutable as $$
  select '{"rules": 7, "turns": 12, "logChars": 600000, "maxDays": 14, "minWinSec": 60, "catNeed": 3}'::jsonb
$$;
revoke all on function public._war_const() from public, anon, authenticated;
