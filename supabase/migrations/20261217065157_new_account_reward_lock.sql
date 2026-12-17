-- 새 계정 보상 잠금 (2026-12-17 사용자): 계정을 많이 만들어 해피코인(1개 = 100원 값)을 모으는 것을 막는다.
-- 가입하고 3일이 지나고 끝낸 판이 10판 이상이어야 '플레이 없이도 나오는' 해피코인을 받는다:
--   출석(매일 10 + 7일째 100) · 주말 이벤트(100) · 함께 이벤트 보상.
-- 판마다 나오는 해피코인 · 하루 미션(서버가 확인한 판) · 칩 · 냥 · 출석 연속 일수는 그대로다.
-- 이 파일이 배포되기 전에 가입한 계정과 관리자는 잠그지 않는다.
-- 끝낸 판 = sia_coin_logs(코인이 나온 판) + play_marks(코인 없이 끝낸 판: 리그 · 도전장 …), 같은 판은 한 번.

-- 이때부터 가입한 계정만 잠근다 (이 파일의 배포 시각 무렵)
create or replace function public._reward_lock_from() returns timestamptz
language sql immutable as $$ select timestamptz '2026-12-17 07:30:00+00' $$;
revoke all on function public._reward_lock_from() from public, anon, authenticated;

-- 잠겨 있으면 { plays, needPlays, needDays, unlockAt }, 아니면 null
create or replace function public._reward_lock(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.profiles; plays int; need_days int := 3; need_plays int := 10;
begin
  select * into pr from public.profiles where id = p_user;
  if not found or pr.is_admin or pr.created_at < public._reward_lock_from() then return null; end if;
  select count(*) into plays from (
    select l.game, l.ref from public.sia_coin_logs l where l.user_id = p_user
    union
    select m.game, m.ref from public.play_marks m where m.user_id = p_user) x;
  if plays >= need_plays and now() >= pr.created_at + make_interval(days => need_days) then return null; end if;
  return jsonb_build_object('plays', least(plays, need_plays), 'needPlays', need_plays, 'needDays', need_days,
    'unlockAt', pr.created_at + make_interval(days => need_days));
end $$;
revoke all on function public._reward_lock(uuid) from public, anon, authenticated;

-- ---------- 출석 (20261213035835_attendance_30000.sql + 잠금) ----------
create or replace function public.claim_attendance() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); w public.wallets; today date := public._kst_today();
  got boolean := false; st int; daily int := 0; bonus int := 0; n int;
  lock jsonb; fresh boolean := false;
begin
  if me is null then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  -- 같은 사람의 출석은 한 번에 하나씩 (아래 확인이 겹치지 않게)
  select * into w from public.wallets where user_id = me for update;
  if not exists (select 1 from public.attendance_logs where user_id = me and day = today) then
    -- 연속 일수: 어제 받았으면 +1, 오늘 이미 칩 · 냥을 받은 것으로 친 날(가입한 날)이면 지금 일수 그대로(최소 1), 아니면 1
    st := case
      when w.last_attendance_date = today - 1 then greatest(w.attendance_streak, 1) + 1
      when w.last_attendance_date = today then greatest(w.attendance_streak, 1)
      else 1 end;
    daily := public._attendance_daily_coins();
    bonus := public._attendance_bonus(st);
    -- 새 계정: 해피코인은 잠금이 풀린 뒤부터 (연속 일수와 칩 · 냥은 그대로)
    lock := public._reward_lock(me);
    if lock is not null then daily := 0; bonus := 0; end if;
    insert into public.attendance_logs (user_id, day, streak, sia_bonus)
    values (me, today, st, daily + bonus)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n = 0 then
      daily := 0; bonus := 0;
    else
      fresh := true;
      got := w.last_attendance_date is distinct from today;
      update public.wallets set
        sia_coins = sia_coins + daily + bonus,
        chips = chips + case when got then 30000 else 0 end,
        nyang = nyang + case when got then 30000 else 0 end,
        last_attendance_date = today, attendance_streak = st
      where user_id = me returning * into w;
      if got then
        insert into public.wallet_logs (user_id, currency, amount, reason)
        values (me, 'chips', 30000, 'attendance'), (me, 'nyang', 30000, 'attendance');
      end if;
    end if;
  end if;
  return public._wallet_json(w) || jsonb_build_object('granted', got, 'siaDaily', daily, 'siaBonus', bonus, 'siaGot', daily + bonus)
    -- 오늘 출석을 새로 적은 때에만 잠금 안내를 붙인다 (카드는 하루 한 번)
    || case when fresh and lock is not null then jsonb_build_object('locked', lock) else '{}'::jsonb end;
end $$;
revoke all on function public.claim_attendance() from public, anon;
grant execute on function public.claim_attendance() to authenticated;

-- ---------- 주말 이벤트 (20261207052124_weekend_owed_fix.sql + 잠금) ----------
create or replace function public.weekend_event() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); d date := public._kst_today(); sat date := public._weekend_of(public._kst_today());
  setting text; g text; ps text[]; since timestamptz; played boolean; claimed boolean; granted boolean := false; n int;
  coins int := public._weekend_coins(); lock jsonb;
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
  -- 새 계정: 잠금이 풀리기 전에는 주지 않는다 (주말 안에 풀리면 그때 받는다)
  if not claimed then lock := public._reward_lock(me); end if;
  if played and not claimed and lock is null then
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
    'played', played, 'claimed', claimed, 'granted', granted, 'coins', coins, 'locked', lock,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0));
end $$;
revoke all on function public.weekend_event() from public, anon;
grant execute on function public.weekend_event() to authenticated;

-- ---------- 함께 이벤트 받기 (20261210091828_community_event.sql + 잠금) ----------
create or replace function public.community_event_claim(p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); d date := public._kst_today(); ce public.community_events;
  info jsonb; t int; c int; n int; got int := 0; tiers int[] := '{}';
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into ce from public.community_events where id = p_event;
  if not found then raise exception 'no event'; end if;
  if d < ce.from_day then raise exception 'event not started'; end if;
  if d > ce.claim_until then raise exception 'claim closed'; end if;
  -- 같은 사람의 받기는 한 번에 하나씩 (지갑 줄을 먼저 잠근다 — _grant_sia_coin 과 같은 순서)
  perform public._ensure_wallet(me);
  perform 1 from public.wallets where user_id = me for update;
  info := public._community_event_info(p_event, me);
  if (info->>'mine')::int < ce.min_gifts then raise exception 'not enough gifts'; end if;
  -- 새 계정: 잠금이 풀린 뒤에 받는다 (받기 기간 안이면 나중에 받을 수 있다)
  if public._reward_lock(me) is not null then raise exception 'reward locked'; end if;
  for t in select x::int from jsonb_array_elements_text(info->'claimable') x loop
    c := (ce.rewards->>(t - 1))::int;
    insert into public.community_event_claims (event_id, user_id, tier, coins) values (p_event, me, t, c)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      got := got + c;
      tiers := tiers || t;
    end if;
  end loop;
  if got > 0 then
    update public.wallets set sia_coins = sia_coins + got where user_id = me;
  end if;
  return jsonb_build_object('granted', got, 'tiers', to_jsonb(tiers),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'event', public._community_event_info(p_event, me));
end $$;
revoke all on function public.community_event_claim(text) from public, anon;
grant execute on function public.community_event_claim(text) to authenticated;
