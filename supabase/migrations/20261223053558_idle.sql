-- 엘리멘탈 나이츠 키우기 (games/idle): 방치형 RPG. 상태를 서버가 계산한다 (시아집사 137_nyang_action.sql 과 같은 틀).
--
-- 규칙은 supabase/functions/_shared/idle 한 벌 (화면 · 로컬 모드 · 서버 공용). Edge Function idle-action 이 서버 시각으로 돌린다:
--   1) idle_load(user)                               → { state(없으면 null), version, now(ms), sia }
--   2) 함수가 규칙(runAction)으로 새 상태를 만든다 (거절은 규칙의 글자 그대로)
--   3) idle_commit(user, version, state, coins)      → { version, paid, sia }
--        version 이 그사이 바뀌었으면 'conflict' (함수가 처음부터 다시 한다 — 낙관적 잠금)
-- 두 함수는 service_role(Edge Function)만 부른다. 기기는 표를 직접 읽거나 쓰지 못한다.
--
-- 해피코인: 하루 임무 하나에 1개, 하루 _idle_coin_day() = 5개까지 (1개 = 100원 값). 규칙이 '이번에 끝난 임무 수'를 알려 주고,
--   하루 상한은 여기서 한국 날짜로 한 번 더 막는다 (idle_coin_days). 지갑(wallets.sia_coins)에 바로 넣고 sia_coin_logs 에는 쓰지 않는다
--   (그 표는 "끝낸 한 판"). 꺼 둔 시간(방치)으로는 임무가 차지 않는다. 주말 · 함께 이벤트의 '끝낸 판'에도 들어가지 않는다.
-- 랭킹 (관리자 빼고, rank_profiles): idle_ranking — 가장 멀리 깬 스테이지, 같으면 먼저 깬 사람.
-- 다시 정의하는 함수: _ach_stats ← 20261210091828_community_event.sql (coins 에 idle_coin_days, idle_stage 줄만 더함)

insert into public.app_settings (key, value) values ('game_open:idle', 'false'::jsonb) on conflict (key) do nothing;

create table if not exists public.idle_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  state jsonb,
  version bigint not null default 0 check (version >= 0),
  best_stage int not null default 1 check (best_stage >= 1),
  best_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idle_profiles_rank_idx on public.idle_profiles (best_stage desc, best_at);
alter table public.idle_profiles enable row level security;
revoke all on public.idle_profiles from anon, authenticated;

-- 하루에 준 해피코인 (한국 날짜)
create table if not exists public.idle_coin_days (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  coins int not null default 0 check (coins >= 0),
  primary key (user_id, day)
);
alter table public.idle_coin_days enable row level security;
revoke all on public.idle_coin_days from anon, authenticated;

-- 하루에 주는 해피코인 (supabase/functions/_shared/idle/balance.ts 의 B.coinDay 와 같다 — scripts/pg-idle.ts)
create or replace function public._idle_coin_day() returns int language sql immutable as $$ select 5 $$;
revoke all on function public._idle_coin_day() from public, anon, authenticated;

-- 읽기: 처음이면 프로필 줄 · 지갑을 만든다. 시각은 서버 시각(ms) — 규칙은 이 시각으로 돈다
create or replace function public.idle_load(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.idle_profiles;
begin
  perform public._require_open('idle', p_user);
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  perform public._ensure_wallet(p_user);
  insert into public.idle_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into pr from public.idle_profiles where user_id = p_user;
  return jsonb_build_object(
    'state', pr.state, 'version', pr.version,
    'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'sia', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;
revoke all on function public.idle_load(uuid) from public, anon, authenticated;
grant execute on function public.idle_load(uuid) to service_role;

-- 저장: 규칙이 만든 상태를 쓴다. 값 확인은 규칙이 이미 했다. p_coins = 이번 동작으로 끝난 하루 임무 수
create or replace function public.idle_commit(p_user uuid, p_version bigint, p_state jsonb, p_coins int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pr public.idle_profiles;
  best int;
  today date := (now() at time zone 'Asia/Seoul')::date;
  had int;
  give int := 0;
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then raise exception 'bad state'; end if;
  select * into pr from public.idle_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if pr.version <> p_version then raise exception 'conflict'; end if;

  best := greatest(pr.best_stage, least(coalesce((p_state->>'best')::int, 1), 100000));
  update public.idle_profiles set
    state = p_state, version = version + 1, updated_at = now(),
    best_stage = best, best_at = case when best > pr.best_stage then now() else best_at end
  where user_id = p_user;

  if coalesce(p_coins, 0) > 0 then
    perform public._ensure_wallet(p_user);
    perform 1 from public.wallets where user_id = p_user for update;
    select coins into had from public.idle_coin_days where user_id = p_user and day = today;
    give := greatest(0, least(p_coins, public._idle_coin_day() - coalesce(had, 0)));
    if give > 0 then
      insert into public.idle_coin_days (user_id, day, coins) values (p_user, today, give)
        on conflict (user_id, day) do update set coins = idle_coin_days.coins + excluded.coins;
      update public.wallets set sia_coins = sia_coins + give where user_id = p_user;
    end if;
  end if;

  return jsonb_build_object(
    'version', pr.version + 1, 'paid', give,
    'sia', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;
revoke all on function public.idle_commit(uuid, bigint, jsonb, int) from public, anon, authenticated;
grant execute on function public.idle_commit(uuid, bigint, jsonb, int) to service_role;

-- 랭킹: 가장 멀리 깬 스테이지 (관리자 제외)
create or replace view public.idle_ranking as
  select b.user_id, p.nickname, (b.best_stage - 1) as cleared, b.best_at as achieved_at,
    (row_number() over (order by b.best_stage desc, b.best_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.idle_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.best_stage > 1;
revoke all on public.idle_ranking from anon, authenticated;
grant select on public.idle_ranking to anon, authenticated;

-- 업적 통계: 20261210091828_community_event.sql 그대로 + 키우기 하루 임무 코인(coins) · idle_stage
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
      -- 받은 시아코인 = 판마다 받은 것 + 지갑에 바로 더한 보상 (출석 · 연속 보너스 attendance_logs.sia_bonus, 주말 이벤트, 오늘의 도전 1위, 블록 · 과일 하루 미션, 과일 수박 팡, 카지노 · 퍼즐 주간리그 상금, 함께 이벤트, 키우기 하루 임무)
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
                + coalesce((select sum(coins) from public.community_event_claims where user_id = $1), 0)
                + coalesce((select sum(coins) from public.idle_coin_days where user_id = $1), 0)'),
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
      ('idle_stage', 'select greatest(best_stage - 1, 0) from public.idle_profiles where user_id = $1'),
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
