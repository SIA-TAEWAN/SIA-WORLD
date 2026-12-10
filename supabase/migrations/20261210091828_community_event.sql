-- 함께 이벤트 (로비 카드 — shared/community-event.js): 모두가 같이 채우는 목표
--
-- 기간(KST, 끝 날 포함) 안에 누구든 게임 한 판을 끝내면 선물 1개가 모두의 더미에 쌓인다.
-- 합계가 목표 단계에 닿으면, 받는 때에 자기 선물이 min_gifts 개 이상인 사람이 단계마다 한 번 해피코인을 받는다.
--
-- 이벤트 하나 = community_events 한 줄. 목표 · 보상 · 기간을 바꾸려면 새 마이그레이션에서 그 줄만 update 한다
--   (예: update public.community_events set goals = '[120, 300, 600]' where id = 'xmas2026';).
--   다음 이벤트(신년 등)는 줄 하나를 더 넣는다. 화면은 서버 응답만 보고 그린다.
--
-- '끝낸 한 판' 판정은 주말 이벤트(weekend_event, 20261207052124_weekend_owed_fix.sql)와 같은 기록을 쓴다 — 게임마다 훅을 달지 않는다:
--   · sia_coin_logs 한 줄 = 코인을 받은 한 판, play_marks 한 줄 = 코인을 못 받은 한 판 (15초 · 하루 100개, 20261207025351).
--   · 게임 id 는 _weekend_games() 의 plays (최신 정의 20261208035024_hive.sql) — 키우기(마을 · 집사 · 오픈빌리지)는 '한 판' 이 없어 빠진다.
--   · character_play_counts 는 (사람, 게임) 한 줄에 횟수만 있어 판마다 셀 수 없다. 그 표를 쓰는 게임(탱크 · 레이스 · 배구 · 벽바둑)은
--     같은 곳에서 _grant_sia_coin 도 부르므로 위 두 표로 다 잡힌다.
--   · 밀린 코인(예전 판의 ref 로 나중에 _grant_sia_coin)은 같은 판의 play_marks 가 더 이르면 그 sia_coin_logs 줄을 세지 않는다
--     (그 판은 play_marks 시각에 끝났다 — weekend_owed_fix 와 같은 규칙). 한 판이 두 번 세지지도 않는다.
-- 관리자(profiles.is_admin)의 판은 합계 · 순위 · 내 선물에서 뺀다. 한 사람 하루(KST) day_cap 개까지만 센다.
--
-- 지급: community_event_claim(event) — 닿은 단계 중 안 받은 것을 한 번에. 지갑 줄을 먼저 잠그고 wallets.sia_coins 에 바로 더한다
--   (sia_coin_logs 에는 쓰지 않는다: 그 표는 '한 판' 이라는 뜻). community_event_claims (event_id, user_id, tier) 기본 키로 중복 불가.
--   받은 코인은 _ach_stats 의 coins 합에 더한다 (아래, 20261207094056_puzzle_league.sql 정의에 한 줄).

create table if not exists public.community_events (
  id text primary key,
  name text not null,
  from_day date not null,                 -- 시작 날 (KST 0시부터)
  to_day date not null,                   -- 끝 날 (KST, 이 날 24시까지 센다)
  claim_until date not null,              -- 받기 마지막 날 (KST, 이 날 24시까지)
  goals jsonb not null,                   -- 합계 목표 단계 [400, 1000, 1800] (오름차순)
  rewards jsonb not null,                 -- 단계별 해피코인 [30, 50, 100]
  min_gifts int not null default 5 check (min_gifts >= 0),
  day_cap int not null default 30 check (day_cap > 0),
  created_at timestamptz not null default now(),
  check (to_day >= from_day and claim_until >= to_day),
  check (jsonb_typeof(goals) = 'array' and jsonb_typeof(rewards) = 'array'
         and jsonb_array_length(goals) between 1 and 10 and jsonb_array_length(goals) = jsonb_array_length(rewards))
);
alter table public.community_events enable row level security;
revoke all on public.community_events from anon, authenticated;

create table if not exists public.community_event_claims (
  event_id text not null references public.community_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  tier int not null check (tier >= 1),
  coins int not null check (coins >= 0),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id, tier)
);
create index if not exists community_event_claims_user_idx on public.community_event_claims (user_id);
alter table public.community_event_claims enable row level security;
revoke all on public.community_event_claims from anon, authenticated;

-- 크리스마스 함께 이벤트 (목표: 관리자 빼고 하루 약 250판 · 6~8명 기준, 사람당 하루 30개까지 — 조정은 이 줄만)
insert into public.community_events (id, name, from_day, to_day, claim_until, goals, rewards, min_gifts, day_cap)
values ('xmas2026', '크리스마스 함께 이벤트', date '2026-12-10', date '2026-12-31', date '2027-01-07',
        '[400, 1000, 1800]'::jsonb, '[30, 50, 100]'::jsonb, 5, 30)
on conflict (id) do nothing;

-- 이벤트 기간 동안 사람마다 센 선물 수 (관리자 빼고, 하루 day_cap 까지). 선물이 하나도 없는 사람은 줄이 없다
create or replace function public._community_gifts(p_event text) returns table (user_id uuid, gifts int)
language sql stable security definer set search_path = public as $$
  with e as (
    select (ce.from_day::timestamp at time zone 'Asia/Seoul') as t0,
           ((ce.to_day + 1)::timestamp at time zone 'Asia/Seoul') as t1,
           ce.day_cap
    from public.community_events ce where ce.id = p_event
  ),
  ids as (select distinct unnest(w.plays) as game from public._weekend_games() w),
  plays as (
    select l.user_id, l.created_at as at
    from public.sia_coin_logs l, e
    where l.created_at >= e.t0 and l.created_at < e.t1 and l.game in (select game from ids)
      and not exists (select 1 from public.play_marks m
                      where m.user_id = l.user_id and m.game = l.game and m.ref = l.ref and m.created_at < l.created_at)
    union all
    select m.user_id, m.created_at
    from public.play_marks m, e
    where m.created_at >= e.t0 and m.created_at < e.t1 and m.game in (select game from ids)
  ),
  per_day as (
    select p.user_id, least(count(*), (select day_cap from e))::int as n
    from plays p join public.profiles pr on pr.id = p.user_id and not coalesce(pr.is_admin, false)
    group by p.user_id, (p.at at time zone 'Asia/Seoul')::date
  )
  select d.user_id, sum(d.n)::int from per_day d group by d.user_id
$$;
revoke all on function public._community_gifts(text) from public, anon, authenticated;

-- 이벤트 하나의 화면용 상태 (p_user 기준)
create or replace function public._community_event_info(p_event text, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  ce public.community_events;
  d date := public._kst_today();
  total int; mine int; reached int := 0; i int; n int;
  claimed int[]; claimable int[] := '{}'; claimable_coins int := 0; top jsonb;
  admin boolean := coalesce((select is_admin from public.profiles where id = p_user), false);
begin
  select * into ce from public.community_events where id = p_event;
  if not found then return null; end if;
  -- 합계 · 내 선물 · 상위 5명을 한 번 센 것으로 (닉네임이 같으면 아무나 먼저)
  with g as (select x.user_id, x.gifts from public._community_gifts(p_event) x)
  select coalesce((select sum(g.gifts) from g), 0)::int,
         coalesce((select g.gifts from g where g.user_id = p_user), 0),
         coalesce((select jsonb_agg(jsonb_build_object('nickname', t.nickname, 'gifts', t.gifts) order by t.gifts desc, t.nickname)
                   from (select p.nickname, g.gifts from g join public.profiles p on p.id = g.user_id
                         order by g.gifts desc, p.nickname limit 5) t), '[]'::jsonb)
  into total, mine, top;
  n := jsonb_array_length(ce.goals);
  for i in 1..n loop
    if total >= (ce.goals->>(i - 1))::int then reached := i; end if;
  end loop;
  select coalesce(array_agg(c.tier order by c.tier), '{}') into claimed
  from public.community_event_claims c where c.event_id = p_event and c.user_id = p_user;
  if mine >= ce.min_gifts and d >= ce.from_day and d <= ce.claim_until then
    for i in 1..reached loop
      if not (i = any (claimed)) then
        claimable := claimable || i;
        claimable_coins := claimable_coins + (ce.rewards->>(i - 1))::int;
      end if;
    end loop;
  end if;
  return jsonb_build_object(
    'id', ce.id, 'name', ce.name,
    'from', to_char(ce.from_day, 'YYYY-MM-DD'), 'to', to_char(ce.to_day, 'YYYY-MM-DD'),
    'claimUntil', to_char(ce.claim_until, 'YYYY-MM-DD'),
    'endsAt', (ce.to_day + 1)::timestamp at time zone 'Asia/Seoul',
    'claimEndsAt', (ce.claim_until + 1)::timestamp at time zone 'Asia/Seoul',
    'active', d between ce.from_day and ce.to_day,
    'goals', ce.goals, 'rewards', ce.rewards, 'minGifts', ce.min_gifts, 'dayCap', ce.day_cap,
    'total', total, 'reached', reached, 'mine', mine, 'admin', admin,
    'claimed', to_jsonb(claimed), 'claimable', to_jsonb(claimable), 'claimableCoins', claimable_coins,
    'top', top);
end $$;
revoke all on function public._community_event_info(text, uuid) from public, anon, authenticated;

-- 로비: 진행 중인 이벤트 + 끝났어도 받기 기한 안에 내가 받을 단계가 남은 이벤트 → { events: [ ... ] } (없으면 빈 목록)
create or replace function public.community_event_status() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); d date := public._kst_today(); r record; info jsonb; list jsonb := '[]'::jsonb;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  for r in select id from public.community_events where d between from_day and claim_until order by from_day, id loop
    info := public._community_event_info(r.id, me);
    if info is not null and ((info->>'active')::boolean or (info->>'claimableCoins')::int > 0) then
      list := list || jsonb_build_array(info);
    end if;
  end loop;
  return jsonb_build_object('events', list);
end $$;
revoke all on function public.community_event_status() from public, anon;
grant execute on function public.community_event_status() to authenticated;

-- 받기: 닿은 단계 중 아직 안 받은 것을 한 번에 → { granted, tiers, siaCoins, event }
-- 오류: 'need login' · 'no event' · 'event not started' · 'claim closed' · 'not enough gifts'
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

-- ---------- 업적: 받은 해피코인 합계에 함께 이벤트 보상 (20261207094056_puzzle_league.sql 정의에 coins 한 줄만 더했다) ----------
create or replace function public._ach_stats(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := '{}'::jsonb;
  q record;
  v bigint;
begin
  -- 판 수: 시아코인을 받은 판 (sia_coin_logs, 115 my_play_counts 와 같은 표). 카지노는 네 게임을 합친다
  begin
    select s || coalesce(jsonb_object_agg('plays_' || g, n), '{}'::jsonb) into s
    from (select case when game in ('poker', 'holdem', 'blackjack', 'roulette') then 'casino' else game end as g, count(*)::bigint as n
          from public.sia_coin_logs where user_id = p_user group by 1) t;
  exception when others then raise warning '_ach_stats plays: %', sqlerrm;
  end;
  for q in
    select * from (values
      ('days', 'select count(*) from public.attendance_logs where user_id = $1'),
      ('streak', 'select max(streak) from public.attendance_logs where user_id = $1'),
      -- 받은 시아코인 = 판마다 받은 것 + 지갑에 바로 더한 보상 (출석 · 연속 보너스 attendance_logs.sia_bonus, 주말 이벤트, 오늘의 도전 1위, 블록 · 과일 하루 미션, 과일 수박 팡, 카지노 · 퍼즐 주간리그 상금, 함께 이벤트)
      ('coins', 'select coalesce((select sum(amount) from public.sia_coin_logs where user_id = $1), 0)
                + coalesce((select sum(sia_bonus) from public.attendance_logs where user_id = $1), 0)
                + coalesce((select sum(coins) from public.weekend_claims where user_id = $1), 0)
                + coalesce((select sum(coins) from public.daily_top_rewards where user_id = $1), 0)
                + coalesce((select sum(coins) from public.block_missions where user_id = $1), 0)
                + coalesce((select sum(coins) from public.league_prizes where user_id = $1), 0)
                + coalesce((select sum(coins) from public.pleague_prizes where user_id = $1), 0)
                + coalesce((select sum(coins + melon_coins) from public.fruit_missions where user_id = $1), 0)
                + coalesce((select sum(coins) from public.game_missions where user_id = $1), 0)
                + coalesce((select sum(coins) from public.mission_coin_totals where user_id = $1), 0)
                + coalesce((select sum(coins) from public.community_event_claims where user_id = $1), 0)'),
      ('plays', 'select count(*) from public.sia_coin_logs where user_id = $1'),
      ('tried', 'select count(*) from public.game_visits where user_id = $1 and visits > 0'),
      ('shop', 'select count(*) from public.user_cosmetics where user_id = $1'),
      ('tank_wins', 'select wins from public.player_points where user_id = $1'),
      ('target_best', 'select best from public.target_scores where user_id = $1'),
      ('race_plays', 'select plays from public.race_records where user_id = $1'),
      ('race_best_ms', 'select best_ms from public.race_records where user_id = $1'),
      ('volley_wins', 'select wins from public.volleyball_rankings where user_id = $1'),
      ('survival_maps', 'select count(distinct map_id) from public.survival_records where user_id = $1 and cleared'),
      ('defense_cleared', 'select cleared_stages from public.defense_profiles where user_id = $1'),
      ('defense_stars', 'select total_stars from public.defense_profiles where user_id = $1'),
      ('charge_cleared', 'select cleared_stages from public.charge_profiles where user_id = $1'),
      ('charge_stars', 'select total_stars from public.charge_profiles where user_id = $1'),
      ('finger_cleared', 'select cleared_stages from public.finger_profiles where user_id = $1'),
      ('finger_stars', 'select total_stars from public.finger_profiles where user_id = $1'),
      ('twelve_level', 'select max(level) from public.twelve_profiles where user_id = $1'),
      ('tower_floor', 'select best_floor from public.tower_profiles where user_id = $1'),
      ('card_clears', 'select sum(clears) from public.card_heroes where user_id = $1'),
      ('card_mastery', 'select max(best) from public.card_heroes where user_id = $1 and best >= 0'),
      ('pang_cleared', 'select cleared from public.pang_profiles where user_id = $1'),
      ('pang_stars', 'select total_stars from public.pang_profiles where user_id = $1'),
      ('ace_rush', 'select count(*) from public.ace_records where user_id = $1 and mode = ''rush'' and value > 0'),
      ('ace_best', 'select max(value) from public.ace_records where user_id = $1 and mode = ''arcade_normal'''),
      ('block_best', 'select best from public.block_bests where user_id = $1'),
      ('swipe_best', 'select best from public.swipe_bests where user_id = $1'),
      ('swipe_tile', 'select best_tile from public.swipe_bests where user_id = $1'),
      ('fruit_best', 'select best from public.fruit_bests where user_id = $1'),
      ('fruit_top', 'select top_fruit from public.fruit_bests where user_id = $1'),
      ('box_cleared', 'select greatest(stage - 1, 0) from public.box_profiles where user_id = $1'),
      ('traffic_cleared', 'select greatest(stage - 1, 0) from public.traffic_profiles where user_id = $1'),
      ('wall_wins', 'select wins from public.wall_rankings where user_id = $1'),
      ('walk_total', 'select total from public.walk_profiles where user_id = $1'),
      ('bubble_round', 'select greatest(max_round, best_solo_round) from public.bubble_profiles where user_id = $1'),
      ('bubble_best', 'select best_solo from public.bubble_profiles where user_id = $1'),
      ('war_pvp', 'select pvp_wins from public.war_profiles where user_id = $1'),
      ('war_hard', 'select count(*) from public.war_profiles where user_id = $1 and hard_best is not null'),
      ('dungeon_chapter', 'select best_solo_chapter from public.dungeon_profiles where user_id = $1'),
      ('dungeon_best', 'select best_solo from public.dungeon_profiles where user_id = $1'),
      ('village_level', 'select level from public.village_profiles where user_id = $1'),
      ('village_prosperity', 'select prosperity from public.village_profiles where user_id = $1'),
      ('nyang_days', 'select care_days from public.nyang_profiles where user_id = $1'),
      ('ov_dev', 'select dev from public.ov_profiles where user_id = $1'),
      ('league_wins', 'select (select count(*) from public.league_prizes where user_id = $1 and place = 1)
                       + (select count(*) from public.pleague_prizes where user_id = $1 and place = 1)'),
      ('league_top3', 'select (select count(*) from public.league_prizes where user_id = $1)
                       + (select count(*) from public.pleague_prizes where user_id = $1)')
    ) t(k, sql)
  loop
    begin
      execute q.sql into v using p_user;
      if v is not null then s := s || jsonb_build_object(q.k, v); end if;
    exception when others then
      raise warning '_ach_stats %: %', q.k, sqlerrm; -- 그 게임 표를 못 읽으면 그 값만 뺀다 (표 · 열 이름이 바뀌었으면 로그에 남는다)
    end;
  end loop;
  return s || jsonb_build_object('firsts', public._ach_firsts(p_user));
end $$;
revoke all on function public._ach_stats(uuid) from public, anon, authenticated;

-- 20261207094056 그대로 + 함께 이벤트 보상 (받은 직후에도 업적 검사가 건너뛰지 않게)
create or replace function public._ach_active_since(p_user uuid, p_since timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sia_coin_logs where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.play_marks where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.game_visits where user_id = p_user and last_at >= p_since)
    or exists (select 1 from public.attendance_logs where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.user_cosmetics where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.weekend_claims where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.daily_top_rewards where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.league_prizes where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.pleague_prizes where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.community_event_claims where user_id = p_user and created_at >= p_since)
$$;
revoke all on function public._ach_active_since(uuid, timestamptz) from public, anon, authenticated;
