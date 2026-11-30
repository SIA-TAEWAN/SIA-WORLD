-- 133: 11-30 3차 전체검사 반영
--   2. _ace_const (124 그대로): 끝없는 모드 적이 늘어(#108·#117 편대 최소 간격 28스텝) 오래 버티면 처치·점수가 상한을 넘었다 → killsPerSec 6→9, endlessScorePerSec 12000→20000
--   1. block_state (122 그대로): 메인 화면 '이번 주 1등'(weekTop)도 관리자를 넣는다 — 132 에서 주간 랭킹은 넣었는데 이것만 빠졌다

create or replace function public.block_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b public.block_bests; wb int; top record;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select * into b from public.block_bests where user_id = me;
  select best into wb from public.block_weekly where week = public._block_week() and user_id = me;
  select p.nickname, w.best into top from public.block_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._block_week() order by w.best desc, w.best_at asc, w.user_id limit 1;
  return jsonb_build_object(
    'best', coalesce(b.best, 0), 'bestAt', b.best_at, 'weekBest', coalesce(wb, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.best is null then null else jsonb_build_object('name', top.nickname, 'score', top.best) end);
end $$;

create or replace function public._ace_const() returns jsonb language sql immutable as $$
  select '{"minSecPerStage": 100, "scorePerStage": 900000, "bossPerStage": 50000, "killsPerSec": 9, "killsExtra": 60, "rushMinSec": 90, "rushMaxScore": 8000000, "endlessScorePerSec": 20000, "endlessScoreExtra": 100000, "timeSlack": 15, "catNeed": 5}'::jsonb
$$;
revoke all on function public._ace_const() from public, anon, authenticated;
