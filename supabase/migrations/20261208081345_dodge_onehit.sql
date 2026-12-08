-- 시아피구: 체력 없이 한 번 맞으면 탈락 (games/dodge, 2026-12-08)
-- 경기가 짧아졌다 (쉬움 상대면 AI 끼리도 13초에 끝나기도 한다). 리그 승리 기록의 '너무 빨리 끝남' 기준을 20초 → 8초로 낮춘다.
-- 결과 통계(_dodge_stats_ok: sec · hits · catches · specials · left · oppLeft)의 범위는 그대로 맞는다.
-- ← 20261208012054_dodge.sql 의 _dodge_const (minWinSec 만 바뀜)
create or replace function public._dodge_const() returns jsonb language sql immutable as $$
  select '{"stages": 8, "minWinSec": 8, "maxHours": 6, "catNeed": 3, "eloK": 32, "leftWaitSec": 120}'::jsonb
$$;
revoke all on function public._dodge_const() from public, anon, authenticated;
