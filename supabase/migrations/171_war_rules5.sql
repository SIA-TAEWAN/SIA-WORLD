-- 시아대전 규칙 5: 같은 입력이 다른 결과를 내므로 WAR_RULES = 5 (config.ts) 와 함께 올린다.
-- 167_war_rules4.sql 의 _war_const() 를 그대로 옮기고 rules 만 바꾼다 (규칙 숫자는 SQL 에 두지 않는다). 바뀐 것:
--   (1) 전투 (battle.ts): 4줄이 규칙이 됨 (줄 옮기기, 포탄은 떨어진 줄 100 % · 옆 줄 40 %, 줄 차이만큼 사격 명중이 줄어듦,
--       빈 줄로 달린 기병은 포까지), 보병 대형 모여 / 흩어져, 일제 사격, 진영 전투 특성, 🤖 자동(부관) 동안 사격 · 장전 90 %,
--       보병 명중 · 포탄 범위 줄여 전투가 길어짐. 입력 비트가 팀마다 14비트로 늘었다 (log.ts 는 예전 기록도 읽는다).
--   (2) 지도 (map.ts): 계절 (봄 다리 약함 · 가을 수확 · 겨울 산 · 철도 두 칸 막힘 + 끊긴 부대 손실), 돈으로 모병,
--       바닷가끼리 배, 보급선, 부대 상한 16 · 8 · 4, 진영 경제 특성, 매 차례 보급 열차 + 매복 습격.
--   (3) 액션 (action.ts): AI 의 요새 공격 · 열차 습격을 사람이 막는 요새 지키기 · 열차 지키기 (기록 ['d', 입력]),
--       요새 공격 장애물 · 시간 다시 맞춤, 열차 지붕 위 적도 신호 다리에 엎드리거나 맞아 떨어짐.
create or replace function public._war_const() returns jsonb language sql immutable as $$
  select '{"rules": 5, "turns": 12, "logChars": 600000, "maxDays": 14, "minWinSec": 60, "catNeed": 3}'::jsonb
$$;
revoke all on function public._war_const() from public, anon, authenticated;
