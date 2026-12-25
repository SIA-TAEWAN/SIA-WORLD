-- 보안 점검 (2026-12-25): 시아과일을 퍼즐 주간리그 · 도전장에서 뺀다
--
-- 시아과일은 서버가 물리를 다시 돌리지 않는다 — 기기가 보낸 점수를 '이론상 최대' 안인지만 본다 (_shared/fruit/verify.ts).
-- 그 점수가 퍼즐 주간리그 상금(200 · 100 · 50 해피코인)과 도전장 승패를 정하면 안 되므로 두 곳의 게임 목록에서 뺀다.
--   · _pleague_games (← 20261215051434_bls.sql): 주의 게임 고르기(_pleague_pick) · 관리자 고르기(set_puzzle_league_game) ·
--     시작(puzzle_league_start)이 모두 이 목록을 본다 → 과일 주는 더 생기지 않고, 과일 리그 판은 새로 시작할 수 없다.
--   · _duel_games (← 20261210091849_duel.sql): duel_create 가 본다 → 과일 도전장은 새로 만들 수 없다.
-- 그대로 두는 것:
--   · pleague_weeks.game 검사(과일 포함)와 지난 과일 주의 기록 · 이미 준 상금.
--   · 이미 시작한 과일 리그 판 · 이미 보낸 과일 도전장: fruit_finish_verified 의 갈래와 duel_start 는 목록을 보지 않으므로 끝까지 치를 수 있다.
--   · 화면의 shared/puzzle-league.js · shared/duel.js 에는 과일 줄이 '옛 기록 보여 주기' 용으로 남는다 (고르기 목록에서만 뺐다).
-- 이번 주가 과일인 경우:
--   · 아직 아무도 시작하지 않았으면 지금 다른 게임으로 다시 고른다.
--   · 누가 이미 시작했으면 그 주는 과일로 남는다: 새로 시작은 못 하고(화면은 도전 단추를 감춘다), 순위는 적지만
--     상금은 없다 (_pleague_settle 이 목록에서 빠진 게임의 주에는 주지 않는다 — 20261224234105_sec_coin_lock.sql).
--
-- 확인: node --experimental-strip-types scripts/pg-puzzle-league.ts <pglite 폴더> · scripts/pg-duel.ts <pglite 폴더>

create or replace function public._pleague_games() returns text[]
language sql immutable as $$ select array['pang', 'block', 'box', 'swipe', 'traffic', 'hive', 'bls']::text[] $$;
revoke all on function public._pleague_games() from public, anon, authenticated;

create or replace function public._duel_games() returns text[]
language sql immutable as $$ select array['block', 'swipe', 'pang']::text[] $$;
revoke all on function public._duel_games() from public, anon, authenticated;

-- 이번 주가 과일이고 아직 아무도 시작하지 않았으면 다시 고른다 (정산과 같은 잠금)
do $$
declare wk date := public._league_week(public._kst_today()); g text;
begin
  perform pg_advisory_xact_lock(hashtext('pleague:' || wk::text));
  if exists (select 1 from public.pleague_weeks w where w.week = wk and w.game = 'fruit' and w.settled_at is null)
     and not exists (select 1 from public.pleague_entries e where e.week = wk) then
    g := public._pleague_pick(wk, (select w.game from public.pleague_weeks w where w.week = wk - 7));
    update public.pleague_weeks set game = g, stage = public._pleague_stage(g, wk), seed = public._pleague_seed(g, wk), picked_by = 'auto'
      where week = wk and settled_at is null;
  end if;
end $$;
