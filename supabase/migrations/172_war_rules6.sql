-- 시아대전 규칙 6: 같은 입력이 다른 결과를 내므로 WAR_RULES = 6 (config.ts) 와 함께 올린다.
-- 171_war_rules5.sql 의 _war_const() 를 그대로 옮기고 rules 만 바꾼다 (규칙 숫자는 SQL 에 두지 않는다). 바뀐 것:
--   지도 (map.ts): 맨 위에 북쪽 줄 5지역을 더해 17지역 — 12 북서 설원(숲, 홍군, 바닷가) · 13 서북 고원(산, 홍군) ·
--   14 북쪽 광산(산, 주인 없음, 광산 주인은 자기 보급 때 💰2 더 + 청군 산업 +1) · 15 동북 고원(산, 청군) · 16 북동 설원(숲, 청군, 바닷가).
--   북쪽 줄에는 철도가 없다 (느린 산길, 겨울에는 고원 · 광산에 못 들어감). 처음 땅 청 7 · 홍 7 · 주인 없음 3, 처음 부대는 그대로,
--   처음 돈은 두 진영 모두 10 (홍군 +1 없앰).
--   턴 수는 12 그대로 (AI 끼리 2400판: 대부분 수도 차지로 끝남, 평균 어려움 9.6턴 · 보통 8.8턴).
create or replace function public._war_const() returns jsonb language sql immutable as $$
  select '{"rules": 6, "turns": 12, "logChars": 600000, "maxDays": 14, "minWinSec": 60, "catNeed": 3}'::jsonb
$$;
revoke all on function public._war_const() from public, anon, authenticated;
