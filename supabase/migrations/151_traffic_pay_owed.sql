-- 시아트래픽: 200판을 다 깬 뒤에도 밀린 시아코인 받기
--   traffic_start 는 다 깼으면 'all cleared' 를 던지므로 그 앞에서 준 코인도 되돌려져(트랜잭션) 밀린 코인을 받을 길이 없었다.
--   traffic_claim_owed() → { paid, owed, siaCoins }
--     다 깬 사람만 (아직 할 판이 있으면 traffic_start · traffic_finish_verified 가 준다) 밀린 판 코인 하나를 준다 (_traffic_pay_owed:
--     15초 규칙 · 하루 100개 한도 그대로라 못 받으면 paid = false). owed = 받은 뒤에도 남은 밀린 판 수.
--     화면은 '모든 판을 깼어요' 홈에서 owed 가 남아 있으면 다시 부른다. traffic_state 는 그대로 읽기만.

create or replace function public._traffic_owed_count(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.traffic_profiles b, generate_series(1, b.stage - 1) s
  where b.user_id = p_user
    and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'traffic' and l.ref = 'stage:' || s)
$$;
revoke all on function public._traffic_owed_count(uuid) from public, anon, authenticated;

create or replace function public.traffic_claim_owed() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st int; paid boolean := false;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select stage into st from public.traffic_profiles where user_id = me;
  if coalesce(st, 1) > public._traffic_level_count() then
    paid := public._traffic_pay_owed(me);
  end if;
  return jsonb_build_object('paid', paid,
    'owed', case when coalesce(st, 1) > public._traffic_level_count() then public._traffic_owed_count(me) else 0 end,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0));
end $$;
revoke all on function public.traffic_claim_owed() from public, anon;
grant execute on function public.traffic_claim_owed() to authenticated;
