-- 시아벌집 업적 3개 (2026-12-25) — 칭호만, 해피코인 없음.
--
-- 업적은 게임에 훅을 넣지 않고 서버가 이미 가진 값에서 센다 (20261207023636_achievements_profile_shop.sql):
--   check_achievements() 가 _ach_stats(나) 의 값이 _ach_defs() 의 need 이상인 업적을 user_achievements 에 넣는다.
--   그 길에 지갑(wallets) · sia_coin_logs 를 건드리는 곳은 없다 — 업적은 칭호(set_title)만 준다.
-- 벌집은 지금까지 전용 업적이 없었다. 상자 · 트래픽과 같은 모양으로 '깬 판 수'(hive_profiles.stage − 1, 서버가 다시 돌려 확정한 진행)를 쓴다.
--
--   _ach_defs()   20261209055124_card_mastery_cap.sql 그대로 + hive10 · hive60 · hive120 (통계 hive_cleared, 순서 371 ~ 373)
--                 이름 · 설명 · 칭호 · 이모지는 shared/achievements.js (id 가 같아야 한다)
--   _ach_stats()  20261223053558_idle.sql 그대로 + hive_cleared (프로필 '기록' 칸에도 보인다 — 랭킹에 이미 나오는 값)
--                 받은 해피코인 합(coins)을 비롯한 다른 키는 한 글자도 바꾸지 않았다 (scripts/pg-hive-ach.ts 가 앞 정의와 글자로 견준다)
-- 표는 건드리지 않는다. 여러 번 실행해도 안전하다.

-- ---------- 1. 업적 목록 ----------
create or replace function public._ach_defs()
returns table (id text, game text, stat text, need int, ord int)
language sql immutable as $$
  values
    -- 사이트 공통
    ('days1', null, 'days', 1, 1), ('days7', null, 'days', 7, 2), ('days30', null, 'days', 30, 3), ('days100', null, 'days', 100, 4),
    ('streak7', null, 'streak', 7, 5),
    ('coins100', null, 'coins', 100, 6), ('coins1000', null, 'coins', 1000, 7),
    ('tried5', null, 'tried', 5, 8), ('tried10', null, 'tried', 10, 9), ('tried20', null, 'tried', 20, 10),
    ('plays100', null, 'plays', 100, 11), ('plays1000', null, 'plays', 1000, 12),
    ('first1', null, 'firsts', 1, 13), ('first3', null, 'firsts', 3, 14), ('first5', null, 'firsts', 5, 15),
    ('shop1', null, 'shop', 1, 16), ('shop5', null, 'shop', 5, 17),
    -- 게임
    ('tank_win1', 'tank', 'tank_wins', 1, 101), ('tank_win50', 'tank', 'tank_wins', 50, 102), ('target1000', 'tank', 'target_best', 1000, 103),
    ('matgo10', 'matgo', 'plays_matgo', 10, 111), ('matgo100', 'matgo', 'plays_matgo', 100, 112),
    ('casino10', 'casino', 'plays_casino', 10, 121), ('casino100', 'casino', 'plays_casino', 100, 122),
    ('league_win1', 'casino', 'league_wins', 1, 123), ('league_top3', 'casino', 'league_top3', 1, 124),
    ('race10', 'race', 'race_plays', 10, 131), ('race50', 'race', 'race_plays', 50, 132),
    ('volley1', 'volleyball', 'volley_wins', 1, 141), ('volley10', 'volleyball', 'volley_wins', 10, 142),
    ('surv1', 'survival', 'survival_maps', 1, 151), ('surv4', 'survival', 'survival_maps', 4, 152),
    ('defense1', 'defense', 'defense_cleared', 1, 161), ('defense20', 'defense', 'defense_cleared', 20, 162),
    ('charge1', 'charge', 'charge_cleared', 1, 171), ('charge10', 'charge', 'charge_cleared', 10, 172),
    ('finger1', 'finger', 'finger_cleared', 1, 181), ('finger12', 'finger', 'finger_cleared', 12, 182),
    ('twelve10', 'twelve', 'twelve_level', 10, 191), ('twelve30', 'twelve', 'twelve_level', 30, 192),
    ('tower10', 'tower', 'tower_floor', 10, 201), ('tower50', 'tower', 'tower_floor', 50, 202), ('tower100', 'tower', 'tower_floor', 100, 203),
    ('card1', 'card', 'card_clears', 1, 211), ('card5', 'card', 'card_mastery', 2, 212),
    ('pang10', 'pang', 'pang_cleared', 10, 221), ('pang100', 'pang', 'pang_cleared', 100, 222), ('pang200', 'pang', 'pang_cleared', 200, 223),
    ('ace10', 'ace', 'plays_ace', 10, 231), ('ace_rush', 'ace', 'ace_rush', 1, 232),
    ('block1000', 'block', 'block_best', 1000, 241), ('block10000', 'block', 'block_best', 10000, 242),
    ('swipe96', 'swipe', 'swipe_tile', 96, 251), ('swipe384', 'swipe', 'swipe_tile', 384, 252),
    ('fruit8', 'fruit', 'fruit_top', 8, 261), ('fruit11', 'fruit', 'fruit_top', 11, 262),
    ('box10', 'box', 'box_cleared', 10, 271), ('box100', 'box', 'box_cleared', 100, 272),
    ('traffic10', 'traffic', 'traffic_cleared', 10, 281), ('traffic100', 'traffic', 'traffic_cleared', 100, 282),
    ('wall1', 'wall', 'wall_wins', 1, 291), ('wall10', 'wall', 'wall_wins', 10, 292),
    ('walk10', 'walk', 'plays_walk', 10, 301), ('walk50', 'walk', 'plays_walk', 50, 302),
    ('bubble8', 'bubble', 'bubble_round', 8, 311), ('bubble48', 'bubble', 'bubble_round', 48, 312),
    ('war1', 'war', 'war_pvp', 1, 321), ('war_hard', 'war', 'war_hard', 1, 322),
    ('dungeon3', 'dungeon', 'dungeon_chapter', 3, 331), ('dungeon8', 'dungeon', 'dungeon_chapter', 8, 332),
    ('village10', 'village', 'village_level', 10, 341), ('village20', 'village', 'village_level', 20, 342),
    ('nyang7', 'nyang', 'nyang_days', 7, 351), ('nyang30', 'nyang', 'nyang_days', 30, 352),
    ('ov10', 'openvillage', 'plays_openvillage', 10, 361),
    ('hive10', 'hive', 'hive_cleared', 10, 371), ('hive60', 'hive', 'hive_cleared', 60, 372), ('hive120', 'hive', 'hive_cleared', 120, 373)
$$;
revoke all on function public._ach_defs() from public, anon, authenticated;

-- ---------- 2. 업적 통계 ----------
-- 업적 통계: 20261223053558_idle.sql 그대로 + 시아벌집 깬 판 수 (hive_cleared)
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
      ('hive_cleared', 'select greatest(stage - 1, 0) from public.hive_profiles where user_id = $1'),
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
