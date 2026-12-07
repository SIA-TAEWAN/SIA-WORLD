-- 시아보글: 혼자 하기 '가 본 가장 높은 라운드'를 따로 적는다 (bubble_profiles.max_round).
-- best_solo_round 는 최고 점수를 낸 판의 라운드라서(점수가 오를 때만 바뀐다), 점수는 낮아도 더 멀리 간 판이 업적 bubble8 · bubble48
-- (_ach_stats 'bubble_round')와 시아마을 기념물 mon_bubble48 · mon_bubble96(_village_game_stats 'bubble_round')에 잡히지 않았다.
-- 1) 열 추가 + 지금까지의 기록으로 채우기 (best_solo_round · 끝난 혼자 판의 라운드)
-- 2) bubble_finish_verified (153_bubble.sql 이 마지막 정의): 끝 조각에서 혼자 판이면 greatest(max_round, 라운드)
-- 3) _ach_stats (20261207055342 과일 미션 — 같은 함수라 이 파일을 그 뒤 시각으로 옮김) · _village_game_stats (20261207032041) 마지막 정의를 그대로 옮기고 bubble_round 만 max_round 로
--    (best_solo_round 와 greatest — 이 파일이 먼저 적용되고 함수만 늦게 바뀌는 순서여도 값이 줄지 않게)

alter table public.bubble_profiles add column if not exists max_round int not null default 0;

update public.bubble_profiles b set max_round = greatest(b.max_round, b.best_solo_round,
  coalesce((select max(x.round) from public.bubble_runs x where x.host = b.user_id and x.mode = 'solo' and x.finished_at is not null), 0));

create or replace function public.bubble_finish_verified(p_user uuid, p_run uuid, p_seq int, p_ticks int, p_state jsonb, p_log text, p_final boolean, p_result jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._bubble_const(); r public.bubble_runs; mask int := 0; reg jsonb; rd int; sc int[]; users uuid[]; u uuid; i int;
  out jsonb := '[]'::jsonb; got boolean; pr public.bubble_profiles; rk int; total int; ending text; lo uuid; hi uuid;
begin
  select * into r from public.bubble_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.host <> p_user then raise exception 'not host'; end if;
  if r.finished_at is not null then raise exception 'already finished'; end if;
  if r.mode = 'duo' and r.guest is null then raise exception 'no partner'; end if;
  if p_seq is null or p_seq <> r.seq then raise exception 'stale seq'; end if;
  if r.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  if p_ticks is null or p_ticks < r.ticks or p_ticks > (k->>'runTicks')::int then raise exception 'bad result'; end if;
  if p_ticks::numeric / 60 > extract(epoch from (now() - r.started_at)) + 60 then raise exception 'too fast'; end if;
  if p_result is null or jsonb_typeof(p_result->'scores') <> 'array' or jsonb_typeof(p_result->'regionsCleared') <> 'array' then raise exception 'bad result'; end if;
  select array_agg(least(greatest(v::int, 0), 2000000000) order by o) into sc from jsonb_array_elements_text(p_result->'scores') with ordinality t(v, o);
  if coalesce(array_length(sc, 1), 0) <> (case when r.mode = 'duo' then 2 else 1 end) then raise exception 'bad result'; end if;
  for reg in select * from jsonb_array_elements(p_result->'regionsCleared') loop
    rd := (reg #>> '{}')::int;
    if rd between 1 and 12 then mask := mask | (1 << (rd - 1)); end if;
  end loop;
  rd := coalesce((p_result->>'round')::int, r.start_region * 8 - 7);
  ending := coalesce(p_result->>'ending', 'none');

  update public.bubble_runs set seq = seq + 1, ticks = p_ticks, state = p_state, round = rd, scores = sc,
    result = p_result, finished_at = case when p_final then now() end
  where id = r.id;
  insert into public.bubble_run_logs (run_id, seq, log) values (r.id, p_seq, left(coalesce(p_log, ''), 200000));

  users := case when r.mode = 'duo' then array[r.host, r.guest] else array[r.host] end;
  -- 깬 지역 해금: 판에 있는 사람 모두 (조각마다 — 끝을 못 보내도 깬 지역은 남는다)
  if mask <> 0 then
    foreach u in array users loop perform public._bubble_unlock(u, mask); end loop;
  end if;

  if p_final then
    total := (select coalesce(sum(x), 0) from unnest(sc) x);
    for i in 1..array_length(users, 1) loop
      u := users[i];
      pr := public._bubble_profile(u);
      update public.bubble_profiles set plays = plays + 1,
        normal_ending = normal_ending or ending in ('normal', 'true'), true_ending = true_ending or ending = 'true',
        -- 혼자 하기에서 가 본 가장 높은 라운드 (점수와 상관없이 — 업적 · 마을 기념물이 읽는다)
        max_round = case when r.mode = 'solo' then greatest(max_round, rd) else max_round end
      where user_id = u;
      if r.mode = 'solo' and sc[i] > pr.best_solo then
        update public.bubble_profiles set best_solo = sc[i], best_solo_round = rd, best_solo_at = now() where user_id = u;
      end if;
      if r.mode = 'duo' and total > pr.best_duo then
        update public.bubble_profiles set best_duo = total where user_id = u;
      end if;
      got := public._grant_sia_coin(u, 'bubble', 'run:' || r.id);
      if not got then perform public._bubble_pay_owed(u); end if;
      select place into rk from public.bubble_solo_ranking where user_id = u;
      out := out || jsonb_build_object('user', u, 'score', sc[i], 'gotCoin', got,
        'best', (select case when r.mode = 'solo' then best_solo else best_duo end from public.bubble_profiles where user_id = u), 'rank', rk,
        'siaCoins', coalesce((select sia_coins from public.wallets where user_id = u), 0));
    end loop;
    if r.mode = 'duo' then
      lo := least(r.host, r.guest); hi := greatest(r.host, r.guest);
      insert into public.bubble_duo_best as d (user_a, user_b, score, round, run_id, achieved_at) values (lo, hi, total, rd, r.id, now())
        on conflict (user_a, user_b) do update set score = excluded.score, round = excluded.round, run_id = excluded.run_id, achieved_at = excluded.achieved_at
        where excluded.score > d.score;
    end if;
  else
    -- 조각만: 밀린 코인 하나
    perform public._bubble_pay_owed(p_user);
  end if;

  return jsonb_build_object('seq', p_seq + 1, 'ticks', p_ticks, 'final', coalesce(p_final, false), 'round', rd, 'players', out,
    'unlockedRegion', (select unlocked_region from public.bubble_profiles where user_id = p_user),
    'duoRank', case when r.mode = 'duo' and p_final then (select place from public.bubble_duo_ranking where user_a = least(r.host, r.guest) and user_b = greatest(r.host, r.guest)) end);
end $$;
-- 뷰를 읽으므로 뷰 다음에 권한을 정한다
revoke all on function public.bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) to service_role;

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
      -- 받은 시아코인 = 판마다 받은 것 + 지갑에 바로 더한 보상 (출석 · 연속 보너스 attendance_logs.sia_bonus, 주말 이벤트, 오늘의 도전 1위, 블록 · 과일 하루 미션, 과일 수박 팡, 주간리그 상금)
      ('coins', 'select coalesce((select sum(amount) from public.sia_coin_logs where user_id = $1), 0)
                + coalesce((select sum(sia_bonus) from public.attendance_logs where user_id = $1), 0)
                + coalesce((select sum(coins) from public.weekend_claims where user_id = $1), 0)
                + coalesce((select sum(coins) from public.daily_top_rewards where user_id = $1), 0)
                + coalesce((select sum(coins) from public.block_missions where user_id = $1), 0)
                + coalesce((select sum(coins) from public.league_prizes where user_id = $1), 0)
                + coalesce((select sum(coins + melon_coins) from public.fruit_missions where user_id = $1), 0)'),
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
      ('league_wins', 'select count(*) from public.league_prizes where user_id = $1 and place = 1'),
      ('league_top3', 'select count(*) from public.league_prizes where user_id = $1')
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

create or replace function public._village_game_stats(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; maps text[] := array[]::text[]; def jsonb; m text; v int;
begin
  res := jsonb_build_object('tank_wins', 0, 'volley_wins', 0, 'race_plays', 0, 'surv_field', 0, 'surv_bamboo', 0, 'surv_palace', 0, 'surv_underworld', 0,
    'matgo_wins', 0, 'casino_wins', 0, 'def_3', 0, 'def_6', 0, 'def_9', 0, 'def_12', 0,
    'charge_stars', 0, 'charge_meters', 0, 'finger_stars', 0, 'finger_floor', 0,
    'twelve_keys', 0, 'twelve_final', 0, 'twelve_hard', 0, 'twelve_floor', 0, 'daily_days', 0, 'daily_first', 0, 'race_week_top', 0,
    'tower_floor', 0, 'card_clears', 0, 'card_mastery', 0, 'ace_cleared', 0, 'pang_cleared', 0, 'block_best', 0, 'swipe_tile', 0, 'fruit_top', 0, 'fruit_best', 0,
    'box_cleared', 0, 'traffic_cleared', 0, 'wall_wins', 0, 'nyang_days', 0, 'walk_cleared', 0, 'bubble_round', 0, 'war_wins', 0, 'dungeon_chapter', 0);
  begin
    res := res || jsonb_build_object('tank_wins', coalesce((select max(pp.wins) from public.player_points pp where pp.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  begin
    res := res || jsonb_build_object('volley_wins', coalesce((select v.wins from public.volleyball_rankings v where v.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  begin
    res := res || jsonb_build_object('race_plays', coalesce((select r.plays from public.race_records r where r.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  begin
    select s.unlocked_maps into maps from public.survival_profiles s where s.user_id = p_user;
  exception when undefined_table or undefined_column then maps := null;
  end;
  maps := coalesce(maps, array[]::text[]);
  if to_regprocedure('public._survival_map_cleared(uuid, text, text[])') is not null then
    foreach m in array array['field', 'bamboo', 'palace', 'underworld'] loop
      begin
        execute 'select public._survival_map_cleared($1, $2, $3)::int' into v using p_user, m, maps;
        res := res || jsonb_build_object('surv_' || m, coalesce(v, 0));
      exception when undefined_table or undefined_column or undefined_function then null;
      end;
    end loop;
  end if;
  begin
    res := res || jsonb_build_object('matgo_wins', (exists (
      select 1 from public.wallet_logs l where l.user_id = p_user and l.reason = 'game' and l.amount > 0 and l.game_id like 'matgo:%'))::int);
  exception when undefined_table or undefined_column then null;
  end;
  -- 카지노: 포커 · 블랙잭 · 홀덤(지갑 기록) 또는 룰렛 (둘 중 있는 표만 본다)
  begin
    if exists (select 1 from public.wallet_logs l where l.user_id = p_user and l.reason = 'game' and l.amount > 0
               and (l.game_id like 'poker:%' or l.game_id like 'blackjack:%' or l.game_id like 'holdem:%')) then
      res := res || jsonb_build_object('casino_wins', 1);
    end if;
  exception when undefined_table or undefined_column then null;
  end;
  begin
    if exists (select 1 from public.roulette_bets b where b.user_id = p_user and b.payout > b.total) then
      res := res || jsonb_build_object('casino_wins', 1);
    end if;
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아디펜스 표는 아직 없을 수 있다 (없으면 잠긴 채로)
  if to_regclass('public.defense_stages') is not null then
    begin
      execute 'select jsonb_object_agg(''def_'' || g, (exists (select 1 from public.defense_stages d where d.user_id = $1 and d.stage_id = g || ''-5''))::int)
               from unnest(array[3, 6, 9, 12]) g' into def using p_user;
      res := res || coalesce(def, '{}'::jsonb);
    exception when undefined_table or undefined_column then null;
    end;
  end if;
  -- 시아돌격대: 모은 별 (charge_profiles) · 끝없는 길 최고 거리 m (charge_endless)
  begin
    res := res || jsonb_build_object('charge_stars', coalesce((select c.total_stars from public.charge_profiles c where c.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  begin
    res := res || jsonb_build_object('charge_meters', coalesce((select e.best_meters from public.charge_endless e where e.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아핑거: 모은 별 (finger_profiles) · 끝없는 탑 최고 층 (finger_tower)
  begin
    res := res || jsonb_build_object('finger_stars', coalesce((select f.total_stars from public.finger_profiles f where f.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  begin
    res := res || jsonb_build_object('finger_floor', coalesce((select t.best_floor from public.finger_tower t where t.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 099 시아열두길: 보통 모드 열쇠 수 (twelve_keys) · 최종보스맵 'final' 을 깬 적 (twelve_maps, 보통 / 어려움) · 끝없는 탑 최고 층 (twelve_tower)
  begin
    res := res || jsonb_build_object('twelve_keys', coalesce((select count(*) from public.twelve_keys k where k.user_id = p_user and k.mode = 'normal'), 0)::int);
  exception when undefined_table or undefined_column then null;
  end;
  begin
    res := res || jsonb_build_object(
      'twelve_final', (exists (select 1 from public.twelve_maps m where m.user_id = p_user and m.mode = 'normal' and m.map_id = 'final' and m.clears > 0))::int,
      'twelve_hard', (exists (select 1 from public.twelve_maps m where m.user_id = p_user and m.mode = 'hard' and m.map_id = 'final' and m.clears > 0))::int);
  exception when undefined_table or undefined_column then null;
  end;
  begin
    res := res || jsonb_build_object('twelve_floor', coalesce((select t.best_floor from public.twelve_tower t where t.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 099 오늘의 도전 (daily_scores, 082): 기록을 남긴 서로 다른 날 수 (어느 게임이든) · 끝난 날 어느 게임에서 1위를 한 적
  --   101: 어제 기록은 아직 들어올 수 있으므로(_daily_record 가 어제 날짜도 받는다) 그제까지만 본다 (오늘 − 1 보다 앞)
  --   daily_ranking 과 같이 점수가 같으면 같은 등수 (rank). 60일 지난 줄은 지워지므로 날 수는 최근 60일 안에서 센다 (한 번 열린 기념물은 그대로)
  begin
    res := res || jsonb_build_object(
      'daily_days', coalesce((select count(distinct d.day) from public.daily_scores d where d.user_id = p_user), 0)::int,
      'daily_first', (exists (
        select 1 from public.daily_scores d
        where d.user_id = p_user and d.day < public._daily_day() - 1
          and not exists (select 1 from public.daily_scores o where o.game = d.game and o.day = d.day and o.score > d.score)))::int);
  exception when undefined_table or undefined_column then null;
  end;
  -- 099 시아레이스 주간 랭킹 (race_weekly, 096): 끝난 주에 3위 안. 순서는 race_weekly_last_top 과 같다 (빠른 기록 → 먼저 세운 기록)
  --   101: 일요일에 시작한 판은 월요일에 어제 날짜로 들어올 수 있으므로, 어제(오늘 − 1)가 속한 주의 월요일보다 앞인 주만 본다
  --   (월요일에는 지난주를 아직 안 보고, 화요일부터 본다)
  --   race_weekly 는 4주 지난 줄을 지운다 — 그 안에 마을에 들어오거나 [기념물] 화면을 열면 열린다 (한 번 열린 것은 그대로)
  begin
    res := res || jsonb_build_object('race_week_top', (exists (
      select 1 from (
        select w.user_id, row_number() over (partition by w.week order by w.best_ms asc, w.best_at asc, w.user_id) as place
        from public.race_weekly w
        where w.week < public._race_week(public._daily_day() - 1)) r
      where r.user_id = p_user and r.place <= 3))::int);
  exception when undefined_table or undefined_column then null;
  end;
  -- ---- 2026-12-07: 나중에 나온 게임 15개 (표가 없거나 열 이름이 바뀌면 그 기록만 0) ----
  -- 시아의탑: 오른 최고 층
  begin
    res := res || jsonb_build_object('tower_floor', coalesce((select t.best_floor from public.tower_profiles t where t.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아카드배틀: 끝까지 깬 수 (영웅 합) · 깬 가장 높은 숙련 단계 (best -1 = 아직 없음)
  begin
    res := res || jsonb_build_object(
      'card_clears', coalesce((select sum(c.clears) from public.card_heroes c where c.user_id = p_user), 0)::int,
      'card_mastery', coalesce((select max(c.best) from public.card_heroes c where c.user_id = p_user and c.best >= 0), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아에이스: 아케이드 깬 스테이지 (0 ~ 12)
  begin
    res := res || jsonb_build_object('ace_cleared', coalesce((select a.cleared from public.ace_profiles a where a.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아팡팡: 깬 스테이지
  begin
    res := res || jsonb_build_object('pang_cleared', coalesce((select p.cleared from public.pang_profiles p where p.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아블록: 최고 점수
  begin
    res := res || jsonb_build_object('block_best', coalesce((select b.best from public.block_bests b where b.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아스와이프: 만든 가장 큰 타일
  begin
    res := res || jsonb_build_object('swipe_tile', coalesce((select s.best_tile from public.swipe_bests s where s.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아과일: 나온 가장 높은 과일 단계 (11 = 수박) · 최고 점수
  begin
    res := res || jsonb_build_object(
      'fruit_top', coalesce((select f.top_fruit from public.fruit_bests f where f.user_id = p_user), 0),
      'fruit_best', coalesce((select f.best from public.fruit_bests f where f.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아상자: 깬 판 (stage = 지금 할 판)
  begin
    res := res || jsonb_build_object('box_cleared', coalesce((select greatest(b.stage - 1, 0) from public.box_profiles b where b.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아트래픽: 깬 판 (stage = 지금 할 판)
  begin
    res := res || jsonb_build_object('traffic_cleared', coalesce((select greatest(t.stage - 1, 0) from public.traffic_profiles t where t.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아벽바둑: 승수 (1:1 + AI 보통 · 어려움)
  begin
    res := res || jsonb_build_object('wall_wins', coalesce((select w.wins from public.wall_rankings w where w.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아집사: 돌본 날
  begin
    res := res || jsonb_build_object('nyang_days', coalesce((select n.care_days from public.nyang_profiles n where n.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아산책: 깬 스테이지 (0 ~ 36)
  begin
    res := res || jsonb_build_object('walk_cleared', coalesce((select w.cleared from public.walk_profiles w where w.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아보글: 혼자하기 최고 라운드
  begin
    res := res || jsonb_build_object('bubble_round', coalesce((select greatest(b.max_round, b.best_solo_round) from public.bubble_profiles b where b.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아대전: 승수 (AI + 1:1)
  begin
    res := res || jsonb_build_object('war_wins', coalesce((select w.solo_wins + w.pvp_wins from public.war_profiles w where w.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  -- 시아던전: 깬 가장 높은 장
  begin
    res := res || jsonb_build_object('dungeon_chapter', coalesce((select d.max_chapter from public.dungeon_profiles d where d.user_id = p_user), 0));
  exception when undefined_table or undefined_column then null;
  end;
  return res;
end $$;
revoke all on function public._village_game_stats(uuid) from public, anon, authenticated;
