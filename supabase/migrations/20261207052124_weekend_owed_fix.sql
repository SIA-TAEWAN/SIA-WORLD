-- 주말 이벤트: 밀린 코인을 주말에 받은 것은 "주말에 한 판" 이 아니다 (2026-12-07 검사)
--
-- _box_pay_owed · _walk/_bubble/_war/_dungeon 의 pay_owed 등은 예전 판의 ref 로 _grant_sia_coin 을 다시 부른다.
-- 그 판이 평일에 끝났을 때 코인을 못 받았으면(15초 · 하루 100개) play_marks 에 그때 시각으로 적혀 있는데,
-- 토요일에 밀린 코인이 들어가면 sia_coin_logs 줄은 토요일 시각이라 weekend_event 가 "이번 주말에 한 판" 으로 잡았다.
-- → sia_coin_logs 줄은 같은 판(user, game, ref)의 play_marks 가 이번 주말 전에 있으면 세지 않는다 (그 판은 그때 끝났다).
-- 20261207025351 의 정의에 그 조건 한 줄만 더했다 (나머지 · 보상 · 권한은 같다).
-- play_marks 가 생기기 전에 끝낸 판의 밀린 코인은 여전히 한 번 잡힐 수 있다 (그 파일에 적은 대로, 옮겨 가는 동안 한 번뿐).

create or replace function public.weekend_event() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); d date := public._kst_today(); sat date := public._weekend_of(public._kst_today());
  setting text; g text; ps text[]; since timestamptz; played boolean; claimed boolean; granted boolean := false; n int;
  coins int := public._weekend_coins();
  next_sat date := d + ((6 - extract(isodow from d)::int + 7) % 7);
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  setting := coalesce((select value #>> '{}' from public.app_settings where key = 'weekend_game'), 'auto');
  if sat is null or setting = 'off' then
    return jsonb_build_object('active', false, 'off', setting = 'off', 'coins', coins,
      'nextAt', (case when sat is null then next_sat else sat + 7 end)::timestamp at time zone 'Asia/Seoul');
  end if;
  if exists (select 1 from public._weekend_games() x where x.id = setting) then
    -- 관리자가 정한 게임: 이번 주말 줄을 그 게임으로
    insert into public.weekend_events (weekend, game, picked_by) values (sat, setting, 'admin')
    on conflict (weekend) do update set game = excluded.game, picked_by = 'admin'
      where public.weekend_events.game is distinct from excluded.game;
  elsif not exists (select 1 from public.weekend_events where weekend = sat) then
    g := public._weekend_auto_pick(sat);
    if g is not null then
      insert into public.weekend_events (weekend, game, picked_by) values (sat, g, 'auto') on conflict (weekend) do nothing;
    end if;
  end if;
  select e.game into g from public.weekend_events e where e.weekend = sat;
  if g is null then
    return jsonb_build_object('active', false, 'coins', coins, 'nextAt', (sat + 7)::timestamp at time zone 'Asia/Seoul');
  end if;
  select x.plays into ps from public._weekend_games() x where x.id = g;
  ps := coalesce(ps, array[g]);
  since := sat::timestamp at time zone 'Asia/Seoul';
  claimed := exists (select 1 from public.weekend_claims where user_id = me and weekend = sat);
  played := exists (select 1 from public.play_marks m where m.user_id = me and m.game = any (ps) and m.created_at >= since)
    or exists (select 1 from public.sia_coin_logs l where l.user_id = me and l.game = any (ps) and l.created_at >= since
      -- 주말 전에 끝난 판의 밀린 코인은 뺀다
      and not exists (select 1 from public.play_marks m where m.user_id = me and m.game = l.game and m.ref = l.ref and m.created_at < since))
    or exists (select 1 from public.character_play_counts c where c.user_id = me and c.game = any (ps) and c.updated_at >= since);
  if played and not claimed then
    perform public._ensure_wallet(me);
    perform 1 from public.wallets where user_id = me for update;
    insert into public.weekend_claims (user_id, weekend, game, coins) values (me, sat, g, coins) on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      update public.wallets set sia_coins = sia_coins + coins where user_id = me;
      granted := true;
    end if;
    claimed := true;
  end if;
  return jsonb_build_object('active', true, 'weekend', to_char(sat, 'YYYY-MM-DD'), 'game', g,
    'endsAt', (sat + 2)::timestamp at time zone 'Asia/Seoul', 'open', public._weekend_open(g),
    'played', played, 'claimed', claimed, 'granted', granted, 'coins', coins,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0));
end $$;
revoke all on function public.weekend_event() from public, anon;
grant execute on function public.weekend_event() to authenticated;
