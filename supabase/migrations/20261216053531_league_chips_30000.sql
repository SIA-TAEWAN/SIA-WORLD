-- 카지노 주간리그 시작 칩 10,000 → 30,000 (주인 2026-12-16: 무료 충전 금액과 같게 — 20261213004139_refill_30000.sql,
-- 화면 shared/wallet.js REFILL_AMOUNT · shared/league.js LEAGUE_START_CHIPS). 판 수 10판 · 기본 단위 100 · 상금은 그대로.
--
-- 다시 정의하는 함수와 이전 최신 정의: _league_const(text) ← 20261207050049_casino_weekly_league.sql
--
-- 이번 주에 이미 10,000 으로 참가한 사람도 새로 참가하는 사람과 같은 출발이 되게 20,000 을 더한다.
-- 모두 같은 금액이라 지금 순위는 그대로다 (reached_at 도 그대로 둔다). 정산이 끝난 주는 건드리지 않는다.
-- 함수 교체와 더하기를 한 블록에 둔다: 사이에 참가한 사람이 30,000 + 20,000 을 받거나 10,000 으로 남지 않게.
do $do$
declare wk date := public._league_week(public._kst_today());
begin
  -- 판 정산 · 주 정산과 같은 잠금 → 표 잠금 (참가가 끼어들지 않게)
  perform pg_advisory_xact_lock(hashtext('league:' || wk::text));
  lock table public.league_entries in share row exclusive mode;

  create or replace function public._league_const(p_key text) returns int
  language sql immutable as $$
    select case p_key when 'start_chips' then 30000 when 'max_plays' then 10 when 'base_unit' then 100 end
  $$;

  update public.league_entries e set chips = e.chips + 20000, updated_at = now()
  where e.week = wk
    and not exists (select 1 from public.league_weeks w where w.week = e.week and w.settled_at is not null);
end $do$;
revoke all on function public._league_const(text) from public, anon, authenticated;
