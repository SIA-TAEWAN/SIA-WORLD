-- 시아대전: 1:1 대전에서 못 받은 시아코인도 나중에 준다 (전체검사 12-02 sql 1번)
--
-- war_pvp_record_verified 는 이긴 사람 · 진 사람에게 'pvp:<방 코드>:<판 번호>' 로 1 시아코인을 주는데,
-- 15초 규칙 · 하루 한도로 _grant_sia_coin 이 false 면 그 코인은 영영 받지 못했다 (_war_pay_owed 가 혼자 하기 판만 찾았다).
-- 이제 _war_pay_owed 는 혼자 하기 판이 없으면 3일 안의 대전 기록(war_pvp_results)에서 아직 못 받은 판 하나를 준다.
-- 부르는 곳: war_start · war_finish_verified (그대로) + war_pvp_record_verified (못 받은 사람만, 아래에서 다시 정의).
-- 두 번 받을 길은 없다: sia_coin_logs (user_id, game, ref) unique + _grant_sia_coin 의 지갑 잠금.
-- 아래 두 함수는 156_war.sql 의 정의를 그대로 옮겨 고쳤다 (security definer · search_path · revoke/grant 유지).

create index if not exists war_pvp_results_winner_idx on public.war_pvp_results (winner, created_at desc);
create index if not exists war_pvp_results_loser_idx on public.war_pvp_results (loser, created_at desc);

-- 15초 규칙 · 하루 한도로 못 준 코인 하나 (3일 안에 끝난 혼자 하기 판 먼저, 없으면 3일 안의 1:1 대전). 줬으면 true
create or replace function public._war_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare o uuid; k text;
begin
  select r.id into o from public.war_runs r
    where r.user_id = p_user and r.finished_at is not null and r.finished_at > now() - interval '3 days'
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'war' and l.ref = 'run:' || r.id::text)
    order by r.finished_at limit 1;
  if o is not null then return public._grant_sia_coin(p_user, 'war', 'run:' || o::text); end if;
  select p.room_key into k from public.war_pvp_results p
    where (p.winner = p_user or p.loser = p_user) and p.created_at > now() - interval '3 days'
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'war' and l.ref = 'pvp:' || p.room_key)
    order by p.created_at limit 1;
  if k is null then return false; end if;
  return public._grant_sia_coin(p_user, 'war', 'pvp:' || k);
end $$;
revoke all on function public._war_pay_owed(uuid) from public, anon, authenticated;

create or replace function public.war_pvp_record_verified(p_room text, p_winner uuid, p_loser uuid, p_turns int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; w int; cref text := 'pvp:' || p_room; wc boolean; lc boolean;
begin
  if p_room is null or length(p_room) < 1 or length(p_room) > 120 or p_winner is null or p_loser is null or p_winner = p_loser
     or not exists (select 1 from public.profiles where id = p_winner) or not exists (select 1 from public.profiles where id = p_loser)
     or (p_turns is not null and (p_turns < 1 or p_turns > (public._war_const()->>'turns')::int)) then
    raise exception 'bad result';
  end if;
  insert into public.war_pvp_results (room_key, winner, loser, turns) values (p_room, p_winner, p_loser, p_turns) on conflict (room_key) do nothing;
  get diagnostics n = row_count;
  if n = 0 then
    -- 다른 기기가 먼저 기록했다: 시아코인을 받았는지는 기록(sia_coin_logs)에서 본다
    return jsonb_build_object('recorded', false, 'winnerWins', (select pvp_wins from public.war_profiles where user_id = p_winner),
      'winnerCoin', exists (select 1 from public.sia_coin_logs where user_id = p_winner and game = 'war' and ref = cref),
      'loserCoin', exists (select 1 from public.sia_coin_logs where user_id = p_loser and game = 'war' and ref = cref));
  end if;
  perform public._war_row(p_winner);
  perform public._war_row(p_loser);
  update public.war_profiles set pvp_wins = pvp_wins + 1, pvp_games = pvp_games + 1, pvp_at = now(), updated_at = now()
    where user_id = p_winner returning pvp_wins into w;
  update public.war_profiles set pvp_games = pvp_games + 1, updated_at = now() where user_id = p_loser;
  wc := public._grant_sia_coin(p_winner, 'war', cref);
  lc := public._grant_sia_coin(p_loser, 'war', cref);
  -- 못 받은 사람은 밀린 코인을 하나 받아 본다 (이번 판 것은 다음 war_start · 기록 때 _war_pay_owed 가 준다)
  if not wc then perform public._war_pay_owed(p_winner); end if;
  if not lc then perform public._war_pay_owed(p_loser); end if;
  return jsonb_build_object('recorded', true, 'winnerWins', w, 'winnerCoin', wc, 'loserCoin', lc);
end $$;
revoke all on function public.war_pvp_record_verified(text, uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.war_pvp_record_verified(text, uuid, uuid, int) to service_role;
