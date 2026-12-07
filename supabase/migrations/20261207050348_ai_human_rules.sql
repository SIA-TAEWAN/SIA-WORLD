-- AI 를 사람처럼 (시아탱크 · 시아배구): 서버가 AI 판을 다시 돌릴 때 AI 도 같이 돌리므로(tank-finish replayAi · volleyball-finish replayAi)
-- AI 가 고르는 수가 바뀌면 같은 기록이 다른 결과를 낸다 → 두 게임의 규칙 판본을 올린다.
--   _tank_const('rules')  1 → 2  = supabase/functions/_shared/tank/replay.ts TANK_RULES
--   _volleyball_rules()   1 → 2  = supabase/functions/_shared/volleyball/verify.ts VOLLEY_RULES
-- 나머지 값은 185 와 같다. 예전 판본으로 연 판 · 예전 탭이 보낸 기록은 'old rules' 로 거절된다 (기기가 새로고침을 권한다).

create or replace function public._tank_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'rules' then 2          -- supabase/functions/_shared/tank/replay.ts TANK_RULES
    when 'min_sec' then 20       -- 이보다 짧은 온라인 판은 기록하지 않는다 (예전 end_game 과 같게)
    when 'target_min_sec' then 8 -- 백발백중 판은 다섯 발 · 날아가는 시간이 있다
    when 'pending_min' then 3    -- 이긴 쪽만 보낸 결과를 기다리는 분
    when 'budget' then 1000      -- 아이템 포인트 (START_POINTS)
    when 'slots' then 3          -- 아이템 칸 (ITEM_SLOTS)
  end
$$;
revoke all on function public._tank_const(text) from public, anon, authenticated;

create or replace function public._volleyball_rules() returns int
language sql immutable as $$ select 2 $$;
revoke all on function public._volleyball_rules() from public, anon, authenticated;
