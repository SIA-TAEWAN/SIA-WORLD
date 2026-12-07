-- 시아마을: 기념물 30종 더하기 (나중에 나온 게임 15개 × 2 — 쉬운 것 번영도 20, 어려운 것 40. 차례 30 ~ 59, 앞 29종은 그대로).
-- 규칙(이름 · 조건 · 번영도)은 supabase/functions/_shared/village/monuments.ts · buildings.ts 한 벌. SQL 은 목록 · 다른 게임 기록 읽기만:
--   _village_monument_defs()   099_village_new_games.sql 위에 줄 30개 (npm run sqlrows 로 뽑았다)
--   _village_game_stats(uuid)  101_overlap_village_fix.sql 위에 기록 17개. 다른 게임의 표는 읽기만 하고 하나씩 감싼다 (없으면 그 기록만 0)
-- 표는 새로 만들지 않는다 (함수만). 여러 번 실행해도 안전하다. tests/sql.test.ts 가 TS 와 같은지 본다.

-- 기념물: 종류, 차례, 보는 기록(_village_game_stats 의 이름), 필요한 값. supabase/functions/_shared/village/monuments.ts
create or replace function public._village_monument_defs() returns table (monument text, ord int, stat text, need int)
language sql immutable as $$
  values
    ('mon_tank1', 1, 'tank_wins', 1),
    ('mon_tank10', 2, 'tank_wins', 10),
    ('mon_volley1', 3, 'volley_wins', 1),
    ('mon_volley10', 4, 'volley_wins', 10),
    ('mon_race1', 5, 'race_plays', 1),
    ('mon_race2', 6, 'race_plays', 2),
    ('mon_surv_field', 7, 'surv_field', 1),
    ('mon_surv_bamboo', 8, 'surv_bamboo', 1),
    ('mon_surv_palace', 9, 'surv_palace', 1),
    ('mon_surv_underworld', 10, 'surv_underworld', 1),
    ('mon_def3', 11, 'def_3', 1),
    ('mon_def6', 12, 'def_6', 1),
    ('mon_def9', 13, 'def_9', 1),
    ('mon_def12', 14, 'def_12', 1),
    ('mon_matgo', 15, 'matgo_wins', 1),
    ('mon_casino', 16, 'casino_wins', 1),
    ('mon_charge30', 17, 'charge_stars', 30),
    ('mon_charge100', 18, 'charge_stars', 100),
    ('mon_charge_road', 19, 'charge_meters', 1000),
    ('mon_finger30', 20, 'finger_stars', 30),
    ('mon_finger100', 21, 'finger_stars', 100),
    ('mon_finger_tower', 22, 'finger_floor', 20),
    ('mon_twelve_keys', 23, 'twelve_keys', 6),
    ('mon_twelve_final', 24, 'twelve_final', 1),
    ('mon_twelve_hard', 25, 'twelve_hard', 1),
    ('mon_twelve_tower', 26, 'twelve_floor', 30),
    ('mon_daily7', 27, 'daily_days', 7),
    ('mon_daily_first', 28, 'daily_first', 1),
    ('mon_race_week', 29, 'race_week_top', 1),
    ('mon_tower50', 30, 'tower_floor', 50),
    ('mon_tower100', 31, 'tower_floor', 100),
    ('mon_card1', 32, 'card_clears', 1),
    ('mon_card5', 33, 'card_mastery', 5),
    ('mon_ace6', 34, 'ace_cleared', 6),
    ('mon_ace12', 35, 'ace_cleared', 12),
    ('mon_pang100', 36, 'pang_cleared', 100),
    ('mon_pang200', 37, 'pang_cleared', 200),
    ('mon_block10k', 38, 'block_best', 10000),
    ('mon_block30k', 39, 'block_best', 30000),
    ('mon_swipe192', 40, 'swipe_tile', 192),
    ('mon_swipe768', 41, 'swipe_tile', 768),
    ('mon_fruit_melon', 42, 'fruit_top', 11),
    ('mon_fruit5k', 43, 'fruit_best', 5000),
    ('mon_box100', 44, 'box_cleared', 100),
    ('mon_box200', 45, 'box_cleared', 200),
    ('mon_traffic100', 46, 'traffic_cleared', 100),
    ('mon_traffic200', 47, 'traffic_cleared', 200),
    ('mon_wall1', 48, 'wall_wins', 1),
    ('mon_wall10', 49, 'wall_wins', 10),
    ('mon_nyang7', 50, 'nyang_days', 7),
    ('mon_nyang30', 51, 'nyang_days', 30),
    ('mon_walk18', 52, 'walk_cleared', 18),
    ('mon_walk36', 53, 'walk_cleared', 36),
    ('mon_bubble48', 54, 'bubble_round', 48),
    ('mon_bubble96', 55, 'bubble_round', 96),
    ('mon_war1', 56, 'war_wins', 1),
    ('mon_war10', 57, 'war_wins', 10),
    ('mon_dungeon4', 58, 'dungeon_chapter', 4),
    ('mon_dungeon8', 59, 'dungeon_chapter', 8)
$$;
revoke all on function public._village_monument_defs() from public, anon, authenticated;

-- 다른 게임의 기록 읽기 (101 그대로, 끝에 새 게임 15개)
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
    res := res || jsonb_build_object('bubble_round', coalesce((select b.best_solo_round from public.bubble_profiles b where b.user_id = p_user), 0));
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
