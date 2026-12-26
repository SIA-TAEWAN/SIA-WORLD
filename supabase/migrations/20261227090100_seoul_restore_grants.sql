-- 서울 이전(2026-12-08) 뒤 정리 2: 표 · 뷰 · 함수의 권한을 마이그레이션이 정한 대로 맞춘다.
-- 권한 줄(grant · revoke)은 이전에 쓴 스키마 덤프에 기대지 않고 여기서 한 번 더 정한다 (20261208061254 와 같은 까닭).
--
-- 아래 목록은 이 파일 앞의 마이그레이션을 빈 DB 에 모두 돌려 뽑은 최종 상태다 (scripts/pg-grants.ts 가 같은지 본다).
-- 새로 정하는 것은 없다. 하나만 다르다: ov_ranking 뷰에 남아 있던 쓰기 권한을 뺐다 (다른 랭킹 뷰처럼 읽기만).
-- 이름을 적은 것만 고친다: 목록에 없는 것(이 뒤에 생긴 것)은 건드리지 않고, 아직 없는 것은 건너뛴다. 여러 번 돌려도 같다.
-- service_role(서버 함수)의 권한은 줄이지 않는다.

do $$
declare
  v text;
  -- 로그인하지 않아도 읽는 표 · 뷰
  t_all constant text[] := array[
    'ace3d_ranking', 'ace_ranking', 'app_settings', 'block_ranking', 'block_weekly_ranking', 'bls_ranking', 'bls_weekly_ranking', 'box_ranking', 'box_weekly_ranking',
    'bubble_duo_ranking', 'bubble_solo_ranking', 'card_endless_ranking', 'card_mastery_ranking', 'casino_ranking', 'charge_endless', 'charge_endless_ranking',
    'charge_stage_ranking', 'defense_endless', 'defense_endless_ranking', 'defense_stage_ranking', 'dodge_ranking', 'dungeon_duo_ranking', 'dungeon_solo_ranking',
    'edungeon_ranking', 'edungeon_season_ranking', 'finger_stage_ranking', 'finger_tower', 'finger_tower_ranking', 'fruit_ranking', 'fruit_weekly_ranking',
    'hduel_ranking', 'hive_ranking', 'hive_weekly_ranking', 'hsummon_arena_ranking', 'hsummon_ranking', 'hsummon_week_ranking', 'idle_ranking', 'matgo_ranking',
    'nyang_ranking', 'ov_ranking', 'ov_week_caught', 'ov_week_seori', 'pang_ranking', 'player_points', 'race_ranking', 'race_records', 'race_weekly_ranking', 'rooms',
    'siege_endless_ranking', 'siege_pvp_ranking', 'siege_stage_ranking', 'survival_endless_ranking', 'survival_endless_records', 'survival_hell_ranking',
    'survival_hell_records', 'survival_ranking', 'survival_records', 'swipe_ranking', 'swipe_weekly_ranking', 'tank_points_ranking', 'tank_rating_ranking',
    'tank_target_ranking', 'target_scores', 'tower_ranking', 'traffic_ranking', 'traffic_weekly_ranking', 'twelve_level_ranking', 'twelve_tower', 'twelve_tower_ranking',
    'village_ranking', 'volleyball_ranking', 'volleyball_rankings', 'walk_ranking', 'walk_weekly_ranking', 'wall_ranking', 'wall_rating_ranking', 'wallet_logs',
    'wallets', 'war_ranking', 'war_rating_ranking', 'yokai_score_ranking', 'yokai_time_ranking'];
  -- 로그인한 사람이 읽는 표 · 뷰 (어느 줄이 보이는지는 RLS 정책이 정한다)
  t_auth constant text[] := array[
    'ace_profiles', 'ace_records', 'attendance_logs', 'card_endless', 'card_heroes', 'card_runs', 'character_play_counts', 'charge_profiles', 'charge_stages',
    'defense_profiles', 'defense_stages', 'finger_heroes', 'finger_profiles', 'finger_stages', 'game_private', 'game_rooms', 'game_states', 'game_visits',
    'nyang_praises', 'owned_characters', 'pang_profiles', 'room_seats', 'roulette_bets', 'sia_coin_logs', 'sia_coin_spends', 'survival_profiles', 'tower_profiles',
    'twelve_codex', 'twelve_items', 'twelve_keys', 'twelve_maps', 'twelve_pity', 'twelve_profiles', 'user_sessions', 'village_admin_villages', 'village_buildings',
    'village_monuments', 'village_praises', 'village_requests', 'village_residents'];
  -- 서버만 쓰는 표 · 뷰. profiles 는 열 셋만 따로 연다
  t_none constant text[] := array[
    '_pang_stages', 'accounts', 'ace3d_best', 'ace3d_runs', 'ace_run_logs', 'ace_runs', 'ach_checks', 'ai_matches', 'app_config', 'block_bests', 'block_missions',
    'block_owned_themes', 'block_runs', 'block_theme_pick', 'block_weekly', 'bls_owned_themes', 'bls_profiles', 'bls_runs', 'bls_theme_pick', 'bls_weekly',
    'box_owned_themes', 'box_profiles', 'box_runs', 'box_theme_pick', 'box_weekly', 'bubble_diag_logs', 'bubble_duo_best', 'bubble_profiles', 'bubble_run_logs',
    'bubble_runs', 'character_resets', 'charge_runs', 'coin_gifts', 'community_event_claims', 'community_events', 'daily_scores', 'daily_top_rewards', 'defense_runs',
    'dodge_profiles', 'dodge_pvp', 'dodge_runs', 'dodge_streaks', 'duels', 'dungeon_duo_best', 'dungeon_profiles', 'dungeon_run_logs', 'dungeon_runs',
    'edungeon_profiles', 'edungeon_runs', 'feed_react_days', 'feed_reactions', 'finger_runs', 'fruit_bests', 'fruit_missions', 'fruit_owned_themes', 'fruit_runs',
    'fruit_theme_pick', 'fruit_weekly', 'game_auto_close_log', 'game_decks', 'game_missions', 'game_news', 'game_open_stamps', 'game_results', 'hduel_profiles',
    'hduel_rated_days', 'hduel_runs', 'hive_owned_themes', 'hive_profiles', 'hive_runs', 'hive_theme_pick', 'hive_weekly', 'hsummon_arena', 'hsummon_arena_log',
    'hsummon_arena_weeks_done', 'hsummon_coupon_tries', 'hsummon_coupon_uses', 'hsummon_coupons', 'hsummon_grants', 'hsummon_profiles', 'hsummon_weeks_done',
    'idle_coin_days', 'idle_profiles', 'invite_codes', 'invites', 'league_entries', 'league_prizes', 'league_weeks', 'legacy_pw_attempts', 'mission_coin_totals',
    'nyang_album', 'nyang_cats', 'nyang_pots', 'nyang_profiles', 'ov_profiles', 'ov_world', 'pang_owned_themes', 'pang_runs', 'pang_theme_pick', 'play_marks',
    'pleague_entries', 'pleague_prizes', 'pleague_weeks', 'profiles', 'pvp_disputes', 'quick_seeks', 'race_ghosts', 'race_rounds', 'race_runs', 'race_weekly',
    'rank_profiles', 'room_secrets', 'roulette_spins', 'siege_daily', 'siege_matches', 'siege_profiles', 'siege_replays', 'siege_runs', 'siege_stages', 'signup_log',
    'support_tickets', 'survival_runs', 'swipe_bests', 'swipe_owned_themes', 'swipe_runs', 'swipe_theme_pick', 'swipe_weekly', 'tank_matches', 'tank_target_runs',
    'traffic_owned_themes', 'traffic_profiles', 'traffic_runs', 'traffic_theme_pick', 'traffic_weekly', 'twelve_runs', 'twelve_tower_runs', 'user_achievements',
    'user_blocks', 'user_cosmetics', 'user_style', 'village_fest_gifts', 'village_profiles', 'volleyball_matches', 'walk_profiles', 'walk_runs', 'walk_weekly',
    'wall_games', 'wall_rankings', 'war_profiles', 'war_pvp_matches', 'war_pvp_results', 'war_runs', 'weekend_claims', 'weekend_events', 'yokai_best', 'yokai_profiles',
    'yokai_runs'];
  t_rls constant text[] := array[
    '_pang_stages', 'accounts', 'ace3d_best', 'ace3d_runs', 'ace_profiles', 'ace_records', 'ace_run_logs', 'ace_runs', 'ach_checks', 'ai_matches', 'app_config',
    'app_settings', 'attendance_logs', 'block_bests', 'block_missions', 'block_owned_themes', 'block_runs', 'block_theme_pick', 'block_weekly', 'bls_owned_themes',
    'bls_profiles', 'bls_runs', 'bls_theme_pick', 'bls_weekly', 'box_owned_themes', 'box_profiles', 'box_runs', 'box_theme_pick', 'box_weekly', 'bubble_diag_logs',
    'bubble_duo_best', 'bubble_profiles', 'bubble_run_logs', 'bubble_runs', 'card_endless', 'card_heroes', 'card_runs', 'character_play_counts', 'character_resets',
    'charge_endless', 'charge_profiles', 'charge_runs', 'charge_stages', 'coin_gifts', 'community_event_claims', 'community_events', 'daily_scores', 'daily_top_rewards',
    'defense_endless', 'defense_profiles', 'defense_runs', 'defense_stages', 'dodge_profiles', 'dodge_pvp', 'dodge_runs', 'dodge_streaks', 'duels', 'dungeon_duo_best',
    'dungeon_profiles', 'dungeon_run_logs', 'dungeon_runs', 'edungeon_profiles', 'edungeon_runs', 'feed_react_days', 'feed_reactions', 'finger_heroes', 'finger_profiles',
    'finger_runs', 'finger_stages', 'finger_tower', 'fruit_bests', 'fruit_missions', 'fruit_owned_themes', 'fruit_runs', 'fruit_theme_pick', 'fruit_weekly',
    'game_auto_close_log', 'game_decks', 'game_missions', 'game_news', 'game_open_stamps', 'game_private', 'game_results', 'game_rooms', 'game_states', 'game_visits',
    'hduel_profiles', 'hduel_rated_days', 'hduel_runs', 'hive_owned_themes', 'hive_profiles', 'hive_runs', 'hive_theme_pick', 'hive_weekly', 'hsummon_arena',
    'hsummon_arena_log', 'hsummon_arena_weeks_done', 'hsummon_coupon_tries', 'hsummon_coupon_uses', 'hsummon_coupons', 'hsummon_grants', 'hsummon_profiles',
    'hsummon_weeks_done', 'idle_coin_days', 'idle_profiles', 'invite_codes', 'invites', 'league_entries', 'league_prizes', 'league_weeks', 'legacy_pw_attempts',
    'mission_coin_totals', 'nyang_album', 'nyang_cats', 'nyang_pots', 'nyang_praises', 'nyang_profiles', 'ov_profiles', 'ov_world', 'owned_characters',
    'pang_owned_themes', 'pang_profiles', 'pang_runs', 'pang_theme_pick', 'play_marks', 'player_points', 'pleague_entries', 'pleague_prizes', 'pleague_weeks', 'profiles',
    'pvp_disputes', 'quick_seeks', 'race_ghosts', 'race_records', 'race_rounds', 'race_runs', 'race_weekly', 'room_seats', 'room_secrets', 'rooms', 'roulette_bets',
    'roulette_spins', 'sia_coin_logs', 'sia_coin_spends', 'siege_daily', 'siege_matches', 'siege_profiles', 'siege_replays', 'siege_runs', 'siege_stages', 'signup_log',
    'support_tickets', 'survival_endless_records', 'survival_hell_records', 'survival_profiles', 'survival_records', 'survival_runs', 'swipe_bests', 'swipe_owned_themes',
    'swipe_runs', 'swipe_theme_pick', 'swipe_weekly', 'tank_matches', 'tank_target_runs', 'target_scores', 'tower_profiles', 'traffic_owned_themes', 'traffic_profiles',
    'traffic_runs', 'traffic_theme_pick', 'traffic_weekly', 'twelve_codex', 'twelve_items', 'twelve_keys', 'twelve_maps', 'twelve_pity', 'twelve_profiles', 'twelve_runs',
    'twelve_tower', 'twelve_tower_runs', 'user_achievements', 'user_blocks', 'user_cosmetics', 'user_sessions', 'user_style', 'village_buildings', 'village_fest_gifts',
    'village_monuments', 'village_praises', 'village_profiles', 'village_requests', 'village_residents', 'volleyball_matches', 'volleyball_rankings', 'walk_profiles',
    'walk_runs', 'walk_weekly', 'wall_games', 'wall_rankings', 'wallet_logs', 'wallets', 'war_profiles', 'war_pvp_matches', 'war_pvp_results', 'war_runs',
    'weekend_claims', 'weekend_events', 'yokai_best', 'yokai_profiles', 'yokai_runs'];
begin
  foreach v in array t_all || t_auth || t_none loop
    continue when to_regclass('public.' || quote_ident(v)) is null;
    execute format('revoke all on public.%I from public, anon, authenticated', v);
    if v = any (t_all) then
      execute format('grant select on public.%I to anon, authenticated', v);
    elsif v = any (t_auth) then
      execute format('grant select on public.%I to authenticated', v);
    end if;
  end loop;
  grant select (id, nickname, created_at) on public.profiles to anon, authenticated;

  foreach v in array t_rls loop
    if exists (select 1 from pg_class where oid = to_regclass('public.' || quote_ident(v)) and not relrowsecurity) then
      execute format('alter table public.%I enable row level security', v);
    end if;
  end loop;
end $$;

do $$
declare
  v text;
  f regprocedure;
  -- 로그인하지 않아도 부르는 함수
  f_all constant text[] := array[
    '_feed_react_cap()', '_ov_week_now()', '_rating_tier(integer)', '_siege_const()', '_siege_tier(integer)', 'block_weekly_last_top()', 'bls_weekly_last_top()',
    'box_weekly_last_top()', 'check_legacy(text,text)', 'fruit_weekly_last_top()', 'handle_new_user()', 'hive_weekly_last_top()', 'login_id_taken(text)', 'race_now()',
    'race_weekly_last_top()', 'survival_now()', 'swipe_weekly_last_top()', 'traffic_weekly_last_top()', 'volleyball_now()', 'yokai_map_ranking(integer,integer)',
    'yokai_total_ranking(integer)'];
  -- 로그인한 사람이 부르는 함수
  f_auth constant text[] := array[
    '_in_room(uuid)', '_is_admin_me()', 'ace3d_finish(uuid,boolean,integer,integer,integer,integer)', 'ace3d_start(integer,integer)', 'ace3d_state()',
    'ace_daily_start()', 'ace_daily_today()', 'ace_replay_get(uuid)', 'ace_replay_list()', 'ace_start(text,text,text,integer)', 'ace_state()',
    'admin_coin_gifts(integer)', 'admin_delete_character(uuid)', 'admin_game_activity()', 'admin_game_news_create(text,text,timestamp with time zone,timestamp with time zone,text)',
    'admin_game_news_end(uuid)', 'admin_game_news_list()', 'admin_hsummon_arena(boolean)', 'admin_hsummon_coupon(text,text,jsonb,timestamp with time zone,integer,timestamp with time zone)',
    'admin_hsummon_coupon_off(text)', 'admin_hsummon_coupons()', 'admin_hsummon_events()', 'admin_hsummon_set_event(text,timestamp with time zone,timestamp with time zone)',
    'admin_hsummon_set_pickup(text,timestamp with time zone,timestamp with time zone)', 'admin_list_accounts()', 'admin_pvp_disputes(integer)', 'admin_reset_password(uuid)',
    'admin_send_coins(uuid,integer,text,uuid)', 'admin_signup_guard()', 'admin_support_list(text,integer)', 'admin_support_reply(bigint,text,boolean)',
    'ai_match_cancel(uuid)', 'block_buy_theme(text)', 'block_daily_start()', 'block_missions()', 'block_set_theme(text)', 'block_start()', 'block_state()',
    'block_themes()', 'block_user(uuid)', 'bls_buy_theme(text)', 'bls_claim_owed()', 'bls_set_theme(text)', 'bls_start(integer)', 'bls_state()', 'bls_themes()',
    'box_buy_theme(text)', 'box_claim_owed()', 'box_set_theme(text)', 'box_start(integer)', 'box_state()', 'box_themes()',
    'bubble_diag_put(text,text,text,text,text,text,integer,jsonb)', 'bubble_join(uuid,text)', 'bubble_start(text,integer,text)', 'bubble_state()',
    'buy_character(text,text)', 'buy_cosmetic(text)', 'card_start(text,text,integer,text,bigint,boolean)', 'card_state()', 'change_password(text,text)',
    'character_progress(text)', 'charge_buy_upgrade(text)', 'charge_profile()', 'charge_stage_tops(integer)', 'charge_start(text,text,text,text)', 'check_achievements()',
    'claim_attendance()', 'claim_legacy_records(text)', 'claim_session(uuid)', 'coin_gift_notices()', 'community_event_claim(text)', 'community_event_status()',
    'create_my_character(text)', 'create_room(text,text,jsonb)', 'create_room(text,text,text,integer,text)', 'daily_ranking(text,text)', 'daily_today()',
    'daily_top_notices()', 'defense_buy_upgrade(text)', 'defense_daily_start(text,text[],text)', 'defense_finish(uuid,integer,boolean,integer,integer,integer,integer,integer,integer,jsonb)',
    'defense_level_up(text)', 'defense_now()', 'defense_profile()', 'defense_start(text,text[],text)', 'delete_my_character(text)', 'dodge_forfeit(uuid)',
    'dodge_league_begin(text,integer,text[],integer)', 'dodge_league_finish(uuid,boolean,jsonb)', 'dodge_league_start(text,integer,text[])',
    'dodge_pvp_begin(text,integer,uuid,uuid)', 'dodge_pvp_report(text,integer,uuid,uuid,uuid,text,jsonb,text[])', 'dodge_pvp_settle()', 'dodge_set_uniform(text)',
    'dodge_state()', 'dodge_streak_finish(uuid,boolean,jsonb,text[])', 'dodge_streak_start(text[])', 'duel_create(text,uuid)', 'duel_get(uuid)', 'duel_list()',
    'duel_notices()', 'duel_start(uuid)', 'duel_users()', 'dungeon_join(uuid,text)', 'dungeon_load(uuid)', 'dungeon_start(text,text,boolean)', 'dungeon_state()',
    'end_game(uuid,integer,text[],integer)', 'ensure_wallet()', 'equip_cosmetic(text,text)', 'feed_react(uuid,text,text,text,text)', 'feed_reaction_notices()',
    'finger_buy_upgrade(text)', 'finger_daily_start(text,text[],text)', 'finger_level_up(text)', 'finger_profile()', 'finger_stage_bests()',
    'finger_start(text,text[],text)', 'fruit_buy_theme(text)', 'fruit_daily_start()', 'fruit_missions()', 'fruit_set_theme(text)', 'fruit_start()', 'fruit_state()',
    'fruit_themes()', 'game_news_list(text)', 'get_profile(uuid)', 'get_public_profiles(uuid[],text[])', 'hduel_people()', 'hduel_pick(text)', 'hduel_replay_get(uuid)',
    'hduel_replay_list()', 'hduel_start(text[],text,integer,uuid)', 'hduel_state()', 'hive_buy_theme(text)', 'hive_claim_owed()', 'hive_set_theme(text)',
    'hive_start(integer)', 'hive_state()', 'hive_themes()', 'invite_accept(text)', 'invite_status()', 'join_room(uuid,jsonb)', 'join_room(uuid,text,text)',
    'kick_player(uuid,text,text)', 'knights_pay(uuid,integer)', 'knights_wallet(uuid[])', 'league_admin_info()', 'league_board()', 'league_enter(text,text)',
    'league_notices()', 'league_status()', 'leave_room(uuid)', 'leave_room(uuid,text)', 'lobby_feed(integer)', 'log_game_visit(text)', 'mission_today(text)',
    'my_blocks()', 'my_characters(text)', 'my_coin_history()', 'my_game_visits()', 'my_play_counts()', 'my_profile()', 'my_reward_lock()', 'nyang_praise(uuid)',
    'nyang_praise_inbox()', 'nyang_praise_seen(double precision)', 'nyang_visit(uuid)', 'pang_buy_theme(text)', 'pang_set_theme(text)', 'pang_start(integer,uuid)',
    'pang_state()', 'pang_themes()', 'puzzle_league_admin_info()', 'puzzle_league_board()', 'puzzle_league_forfeit(text)', 'puzzle_league_notices()',
    'puzzle_league_start(text)', 'puzzle_league_status()', 'quit_game(uuid,text)', 'race_ghost_top(text)', 'race_go(text)', 'refill(text,bigint)',
    'set_app_setting(text,jsonb)', 'set_avatar(uuid,text)', 'set_league_game(text)', 'set_nickname(text)', 'set_profile_character(text)', 'set_puzzle_league_game(text)',
    'set_ready(uuid,boolean)', 'set_room_map(uuid,text,text)', 'set_room_mode(uuid,text,text)', 'set_room_options(uuid,text,real,text)',
    'set_signup_limits(integer,integer,integer)', 'set_title(text)', 'set_weekend_game(text)', 'shop_state()', 'siege_daily_ranking(text)', 'siege_level_up(text)',
    'siege_pvp_join(bigint,jsonb,text)', 'siege_pvp_open(uuid,text,jsonb,text,jsonb,text)', 'siege_replay_get(bigint)', 'siege_replay_list()', 'siege_save_decks(jsonb)',
    'siege_save_skill(text)', 'siege_special_start(text,text[])', 'siege_start(text,text[])', 'siege_state()', 'siege_upgrade(text)', 'start_game(uuid,text,bigint)',
    'support_mine()', 'support_seen(timestamp with time zone)', 'support_send(text,text,text,uuid,text)', 'survival_buy_upgrade(text)',
    'survival_finish(uuid,integer,integer,integer,integer,boolean,integer,integer,jsonb)', 'survival_profile()', 'survival_reset_upgrades()', 'survival_start(text,text,text)',
    'survival_unlock_character(text)', 'sweep_rooms(text)', 'swipe_buy_theme(text)', 'swipe_daily_start()', 'swipe_set_theme(text)', 'swipe_start()', 'swipe_state()',
    'swipe_themes()', 'tank_ai_forfeit(uuid)', 'tank_ai_start(text,text,jsonb,text,text,text,boolean)', 'tank_match_status(uuid,integer)',
    'tank_quick(integer,text,text)', 'tank_quick_room()', 'tank_quick_seat(text,text)', 'tank_quit(uuid,text)', 'tank_target_start(integer)', 'touch_room(uuid)',
    'touch_room(uuid,text)', 'tower_begin(integer)', 'tower_set_look(jsonb)', 'tower_state()', 'traffic_buy_theme(text)', 'traffic_claim_owed()',
    'traffic_set_theme(text)', 'traffic_start(integer)', 'traffic_state()', 'traffic_themes()', 'unblock_user(uuid)', 'update_player(uuid,jsonb)',
    'village_praise_inbox()', 'village_praise_seen(double precision)', 'village_visit(uuid)', 'volleyball_ai_start(text)', 'volleyball_h2h(uuid)',
    'volleyball_join(uuid,text)', 'volleyball_open(text,uuid,text)', 'volleyball_settle(uuid)', 'walk_daily_start(text,integer)', 'walk_start(integer,text,integer)',
    'walk_state()', 'wall_replay_get(uuid)', 'wall_replay_list()', 'war_load()', 'war_pvp_join(text)', 'war_pvp_open(text,uuid,integer)', 'war_pvp_status(text)',
    'war_pvp_void(text)', 'war_quick(integer,text,text)', 'war_quick_open(text)', 'war_save(uuid,jsonb)', 'war_start(text,integer,text)', 'war_state()',
    'weekend_admin_info()', 'weekend_event()', 'yokai_start(integer,text,integer)', 'yokai_state()'];
  -- 서버와 다른 함수만 부르는 함수
  f_server constant text[] := array[
    '_ace3d_json(uuid)', '_ace3d_missions()', '_ace3d_score(integer,integer,integer,integer,integer)', '_ace_const()', '_ace_daily_ship(date)', '_ace_is_admin(uuid)',
    '_ace_row(uuid)', '_ace_rules()', '_ace_score_cap(integer)', '_ace_ship_unlock(text)', '_ace_verify_const()', '_ach_active_since(uuid,timestamp with time zone)',
    '_ach_check_gap()', '_ach_defs()', '_ach_firsts(uuid)', '_ach_list(uuid,jsonb)', '_ach_public_stats(jsonb)', '_ach_stats(uuid)',
    '_ai_match_close(ai_matches,boolean,timestamp with time zone)', '_ai_match_const(text)', '_ai_match_today(uuid,text)', '_ai_min(text,integer)',
    '_attendance_bonus(integer)', '_attendance_daily_coins()', '_auto_close_excluded(text)', '_auto_close_idle_games(integer)', '_bad_name_words()', '_bad_words()',
    '_balance(uuid,text)', '_balanced_team(jsonb)', '_block_const()', '_block_fnv(text)', '_block_mission_add(uuid,jsonb)', '_block_mission_const()',
    '_block_mission_view(date,jsonb,text[],boolean,integer,integer,text[])', '_block_missions_of(date)', '_block_theme_ids()', '_block_theme_json(uuid)',
    '_block_theme_price()', '_block_week()', '_bls_const()', '_bls_level_count()', '_bls_owed_count(uuid)', '_bls_pay_owed(uuid)', '_bls_theme_ids()',
    '_bls_theme_json(uuid)', '_bls_theme_price()', '_bls_week()', '_box_const()', '_box_level_count()', '_box_owed_count(uuid)', '_box_pay_owed(uuid)',
    '_box_theme_ids()', '_box_theme_json(uuid)', '_box_theme_price()', '_box_week()', '_bubble_check_char(uuid,text)', '_bubble_const()', '_bubble_pay_owed(uuid)',
    '_bubble_profile(uuid)', '_bubble_region_char(integer)', '_bubble_run_json(bubble_runs)', '_bubble_unlock(uuid,integer)', '_card_busy(uuid,uuid)',
    '_card_busy_state(uuid,uuid)', '_card_const(text)', '_card_create_room_unchecked(text,text,text,integer,text)', '_card_join_room_unchecked(uuid,text,text)',
    '_card_lock_rooms(uuid,uuid)', '_card_pay_owed(uuid,uuid)', '_card_prune(uuid)', '_card_run_json(card_runs)', '_cat_progress_ace(uuid)', '_cat_progress_bubble(uuid)',
    '_cat_progress_card(uuid)', '_cat_progress_charge(uuid)', '_cat_progress_defense(uuid)', '_cat_progress_dodge(uuid)', '_cat_progress_finger(uuid)',
    '_cat_progress_race(uuid)', '_cat_progress_siege(uuid)', '_cat_progress_survival(uuid)', '_cat_progress_tank(uuid)', '_cat_progress_twelve(uuid)',
    '_cat_progress_village(uuid)', '_cat_progress_volleyball(uuid)', '_cat_progress_walk(uuid)', '_cat_progress_war(uuid)', '_cat_progress_yokai(uuid)',
    '_character_games()', '_character_ids()', '_character_price(text)', '_character_progress(uuid,text)', '_charge_cleared(uuid,text)', '_charge_const(text)',
    '_charge_daily_day_ok(date,timestamp with time zone)', '_charge_leaders()', '_charge_profile_json(uuid)', '_charge_profile_row(uuid)',
    '_charge_region_open(uuid,integer)', '_charge_stage_best_at()', '_charge_stage_open(uuid,text)', '_charge_stages()', '_charge_unlocked(uuid)', '_charge_upgrades()',
    '_check_character(uuid,text,text)', '_coin_min_sec(text)', '_coin_play_ok(uuid,text,text)', '_coin_unverified_games()', '_community_event_info(text,uuid)',
    '_community_gifts(text)', '_cosmetic_items()', '_count_play(uuid,text)', '_create_room_unchecked(text,text,jsonb)', '_daily_day()', '_daily_games()',
    '_daily_place(text,date,uuid)', '_daily_record(uuid,text,bigint,jsonb,text,date)', '_daily_seed(text,date)', '_daily_top_coins()', '_daily_top_cutoff(date)',
    '_daily_top_games()', '_daily_top_settle(date)', '_daily_top_settle_due()', '_defense_codex_ids()', '_defense_codex_merge(jsonb,jsonb,text)', '_defense_const(text)',
    '_defense_extra_ids()', '_defense_level_costs()', '_defense_profile_json(defense_profiles)', '_defense_profile_row(uuid)', '_defense_region_open(uuid,integer)',
    '_defense_regions()', '_defense_stage_open(uuid,text)', '_defense_stages()', '_defense_upgrades()', '_delete_character(uuid,boolean)', '_dodge_base()',
    '_dodge_check_team(uuid,text[],boolean,integer)', '_dodge_const()', '_dodge_extra()', '_dodge_is_admin(uuid)', '_dodge_league_all(jsonb)', '_dodge_level_no(text)',
    '_dodge_lv(jsonb,text)', '_dodge_owns_cat(uuid)', '_dodge_pvp_sweep(uuid)', '_dodge_pvp_try(text,integer,uuid,uuid)', '_dodge_row(uuid)', '_dodge_stats_ok(jsonb)',
    '_dodge_streak_level(integer)', '_dodge_streak_next(uuid)', '_dodge_uniform_ids()', '_dodge_uniforms(uuid)', '_dodge_unlocked(integer,boolean)', '_duel_games()',
    '_duel_outcome(duels)', '_duel_record(uuid,text,uuid,integer)', '_duel_run_hours()', '_duel_side(timestamp with time zone,timestamp with time zone,timestamp with time zone)',
    '_duel_view(duels,uuid)', '_dungeon_class_ok(text)', '_dungeon_const()', '_dungeon_drop_stale(uuid)', '_dungeon_pay_owed(uuid)', '_dungeon_profile(uuid)',
    '_dungeon_run_json(dungeon_runs,jsonb)', '_dungeon_runs_drop_resume()', '_dungeon_save_alone(jsonb)', '_edungeon_season(timestamp with time zone)',
    '_ensure_wallet(uuid)', '_feed_react_cleanup()', '_feed_react_line(uuid,uuid,text,text,text)', '_finger_cleared(uuid,text)', '_finger_const(text)',
    '_finger_daily_level(integer)', '_finger_extra_heroes()', '_finger_heroes()', '_finger_is_hero(text)', '_finger_levels()', '_finger_owned(uuid)',
    '_finger_profile_json(uuid)', '_finger_profile_row(uuid)', '_finger_region_open(uuid,integer)', '_finger_stage_best_at()', '_finger_stage_open(uuid,text)',
    '_finger_stages()', '_finger_tower_coins(integer)', '_finger_unlocked(uuid)', '_finger_upgrades()', '_fix_room(uuid)', '_free_animal(uuid,text)', '_fruit_const()',
    '_fruit_mission_add(uuid,jsonb,integer)', '_fruit_mission_const()', '_fruit_mission_view(date,jsonb,text[],boolean,integer,integer,text[],integer,integer)', '_fruit_missions_of(date)',
    '_fruit_theme_ids()', '_fruit_theme_json(uuid)', '_fruit_theme_price()', '_fruit_week()', '_game_closed(text)', '_game_last_visit(text)',
    '_grant_sia_coin(uuid,text,text)', '_hduel_json(uuid)', '_hduel_offer(uuid)', '_hduel_pick_wins()', '_hduel_rules()', '_hduel_starters()', '_hduel_units()',
    '_hive_const()', '_hive_level_count()', '_hive_owed_count(uuid)', '_hive_pay_owed(uuid)', '_hive_theme_ids()', '_hive_theme_json(uuid)', '_hive_theme_price()',
    '_hive_week()', '_host_of(rooms)', '_hsummon_arena_ctx(uuid)', '_hsummon_arena_on()', '_hsummon_arena_settle_due()', '_hsummon_arena_soft(integer)',
    '_hsummon_arena_tier(integer)', '_hsummon_arena_tier_name(integer)', '_hsummon_arena_week_reward(integer,integer)', '_hsummon_day(timestamp with time zone)',
    '_hsummon_reward_cap()', '_hsummon_reward_ok(jsonb)', '_hsummon_settle_due()', '_hsummon_week(timestamp with time zone)', '_hsummon_week_prize(integer)',
    '_idle_coin_day()', '_invite_code(uuid)', '_invite_const()', '_invite_settle(uuid)', '_join_room_unchecked(uuid,jsonb)', '_kick_player_unchecked(uuid,text,text)',
    '_kst_today()', '_league_apply(uuid,integer,jsonb)', '_league_auto_game(date)', '_league_can_play(uuid,date,text)', '_league_const(text)', '_league_min_chips(text)',
    '_league_now()', '_league_prize(integer)', '_league_settle(date)', '_league_settle_due()', '_league_week(date)', '_league_week_end(date)', '_leave(uuid,uuid)',
    '_leave_all(uuid,uuid)', '_leave_room_unchecked(uuid,text)', '_legacy_pw_client()', '_legacy_pw_fail(text)', '_legacy_pw_limited(text)', '_legacy_pw_max_client()',
    '_legacy_pw_max_name()', '_make_ai(uuid,integer)', '_mark_play(uuid,text,text)', '_mask_name_column()', '_mask_words(text)', '_mission_add(text,uuid,jsonb)',
    '_mission_cleanup(integer)', '_mission_const(text)', '_mission_day_cap()', '_mission_day_left(uuid,date)', '_mission_pay(text)',
    '_mission_view(text,date,jsonb,text[],boolean,integer,integer,text[])', '_missions_of(text,date)', '_name_has_bad_word(text)', '_nyang_day(bigint)',
    '_nyang_json(uuid,bigint)', '_nyang_now()', '_nyang_pay(uuid)', '_nyang_praise_per_day()', '_nyang_room_items(uuid)', '_nyang_visit_json(uuid,uuid,bigint)',
    '_pang_const()', '_pang_is_admin(uuid)', '_pang_last()', '_pang_lives_const()', '_pang_open(jsonb)', '_pang_refill(uuid)', '_pang_row(uuid)', '_pang_rules()',
    '_pang_theme_ids()', '_pang_theme_json(uuid)', '_pang_theme_price()', '_play_count(uuid,text)', '_pleague_games()', '_pleague_me(date,uuid)', '_pleague_now()',
    '_pleague_pick(date,text)', '_pleague_ranked(date)', '_pleague_record(uuid,text,uuid,integer,integer,integer,jsonb)', '_pleague_seed(text,date)',
    '_pleague_settle(date)', '_pleague_settle_due()', '_pleague_stage(text,date)', '_pleague_timed(text)', '_prize_min_players()', '_profiles_nickname_rules()',
    '_pvp_dispute_add(text,uuid[],text)', '_quick_const()', '_quick_fits(integer,bigint)', '_quick_open(text,uuid,text)',
    '_quick_seek(text,uuid,integer,integer,text,text,uuid[])', '_quit_game_unchecked(uuid,text)', '_race_const(text)', '_race_rules()', '_race_week(date)',
    '_race_weekly_on_daily()', '_race_weekly_on_ghost()', '_rating_const()', '_rating_gain(integer,integer)', '_require_open(text,uuid)', '_reward_lock(uuid)',
    '_reward_lock_at(uuid,timestamp with time zone)', '_reward_lock_from()', '_room_seats_ai()', '_roulette_check_bets(jsonb,bigint)',
    '_roulette_hit(text,integer,integer)', '_roulette_payout(jsonb,integer)', '_seat_count(text)', '_set_room_map_unchecked(uuid,text,text)',
    '_set_room_mode_unchecked(uuid,text,text)', '_set_room_options_unchecked(uuid,text,real,text)', '_shop_json(uuid)', '_siege_bans(jsonb,boolean)',
    '_siege_check_deck(uuid,jsonb)', '_siege_daily_place(date,uuid)', '_siege_daily_seed(date)', '_siege_deck_shape(jsonb)', '_siege_me()', '_siege_owned(uuid,text)',
    '_siege_profile(uuid)', '_siege_pvp_coins(uuid,integer)', '_siege_pvp_const(text)', '_siege_pvp_record(bigint,jsonb)', '_siege_pvp_settle(uuid)',
    '_siege_region_open(uuid,integer)', '_siege_stage_open(uuid,text)', '_siege_state(uuid)', '_signup_check(text,text)', '_signup_ip_hash(text)',
    '_signup_limit(text,integer)', '_spend_sia_coin(uuid,integer,text,text)', '_stamp_game_open()', '_start_game_unchecked(uuid,text,bigint)', '_support_target_gone()',
    '_survival_character_prices()', '_survival_codex_ids(text)', '_survival_codex_merge(jsonb,jsonb,text)', '_survival_const(text)', '_survival_endless_coin_cap()',
    '_survival_map_cleared(uuid,text,text[])', '_survival_maps()', '_survival_profile_json(survival_profiles)', '_survival_profile_row(uuid)',
    '_survival_upgrade_cost(integer,numeric,integer)', '_survival_upgrades()', '_swipe_const()', '_swipe_theme_ids()', '_swipe_theme_json(uuid)', '_swipe_theme_price()',
    '_swipe_week()', '_tank_check_player(uuid,text,jsonb)', '_tank_clean_seat(jsonb)', '_tank_const(text)', '_tank_in_room(uuid)', '_tank_item_price(text)',
    '_tank_match_due(tank_matches)', '_tank_match_owe(uuid)', '_tank_match_pay(uuid,uuid)', '_tank_match_pay_owed(integer)', '_tank_match_record(uuid,integer)',
    '_tank_match_settle(uuid)', '_tank_match_settle_due(integer)', '_tank_me(text)', '_tank_quick_live(uuid)', '_tank_rate(uuid)', '_touch_room_unchecked(uuid,text)',
    '_tower_int_ok(jsonb,text,numeric,numeric)', '_tower_look_ok(jsonb)', '_tower_look_price()', '_tower_row(uuid)', '_tower_rules()', '_tower_sia(uuid)',
    '_traffic_const()', '_traffic_level_count()', '_traffic_owed_count(uuid)', '_traffic_pay_owed(uuid)', '_traffic_theme_ids()', '_traffic_theme_json(uuid)',
    '_traffic_theme_price()', '_traffic_week()', '_twelve_check_hero(uuid,text)', '_twelve_profile_init(uuid)', '_twelve_state_json(uuid)',
    '_update_player_unchecked(uuid,jsonb)', '_valid_player(jsonb)', '_village_admin(uuid)', '_village_at(bigint)', '_village_cat_owned(uuid)',
    '_village_game_stats(uuid)', '_village_json(uuid,timestamp with time zone)', '_village_keep(timestamp with time zone,bigint)',
    '_village_kst_day(timestamp with time zone)', '_village_monument_defs()', '_village_ms(timestamp with time zone)', '_village_now()', '_village_praise_per_day()',
    '_village_residents()', '_village_visit_json(uuid,uuid,timestamp with time zone)', '_volleyball_begin_unchecked(text,bigint,integer,uuid,text)',
    '_volleyball_const(text)', '_volleyball_finish(uuid,integer,integer,integer,text,integer)', '_volleyball_mission(uuid,integer,integer,boolean)',
    '_volleyball_pvp_const(text)', '_volleyball_pvp_settle(uuid)', '_volleyball_result(volleyball_matches,uuid)', '_volleyball_revert(uuid)', '_volleyball_rules()',
    '_volleyball_settle_one(uuid)', '_walk_const()', '_walk_is_admin(uuid)', '_walk_pay_owed(uuid)', '_walk_ranks(uuid)', '_walk_refill(uuid)', '_walk_row(uuid)',
    '_walk_unlocked(integer,boolean)', '_walk_week()', '_walk_zodiac()', '_wall_add(uuid,boolean,timestamp with time zone)', '_wall_mission_stats(jsonb,uuid,boolean)',
    '_wall_rate(uuid,uuid,uuid,integer,timestamp with time zone)', '_wall_rate_skip(uuid,boolean,text)', '_wall_replay_min_plies()', '_wall_replay_top()',
    '_wallet_json(wallets)', '_war_const()', '_war_pay_owed(uuid)', '_war_pvp_const(text)', '_war_pvp_missions(war_pvp_matches)',
    '_war_pvp_open(uuid,text,uuid,integer,timestamp with time zone)', '_war_pvp_record(text)', '_war_pvp_settle(uuid)', '_war_ranks(uuid)', '_war_rate(text,uuid,uuid)',
    '_war_row(uuid)', '_war_saved(uuid)', '_war_zodiac(integer)', '_weekend_auto_pick(date)', '_weekend_coins()', '_weekend_games()', '_weekend_of(date)',
    '_weekend_open(text)', '_yokai_characters(uuid,integer[],boolean)', '_yokai_codex_merge(jsonb,jsonb)', '_yokai_const()', '_yokai_is_admin(uuid)',
    '_yokai_pay_owed(uuid)', '_yokai_ranks(uuid,integer)', '_yokai_row(uuid)', '_yokai_unlocked(integer[],boolean)', '_yokai_zodiac()', '_zodiac()', '_zodiac_name(text)',
    'ace_finish_verified(uuid,uuid,integer,integer,jsonb,text,boolean,jsonb,jsonb)', 'ai_match_draw(uuid)', 'ai_match_finish(uuid,boolean)',
    'ai_match_finish_verified(uuid,uuid,boolean,jsonb)', 'ai_match_start(text,text,text)', 'apply_round_result(uuid,integer,jsonb)', 'begin_round(uuid)',
    'block_finish_verified(uuid,uuid,jsonb,integer,jsonb)', 'bls_finish_verified(uuid,uuid,integer,integer,text,jsonb)',
    'box_finish_verified(uuid,uuid,integer,integer,integer,text,jsonb)', 'bubble_finish_verified(uuid,uuid,integer,integer,jsonb,text,boolean,jsonb,jsonb)',
    'card_finish_verified(uuid,uuid,jsonb,jsonb,jsonb)', 'charge_finish_verified(uuid,uuid,integer,integer,boolean,integer,integer,numeric,integer,integer,integer,jsonb)', 'check_session(text,uuid)', 'cron_tick()',
    'dungeon_finish_verified(uuid,uuid,integer,integer,jsonb,boolean,text,text,boolean,jsonb,jsonb,jsonb)', 'edungeon_commit(uuid,bigint,jsonb,jsonb)', 'edungeon_load(uuid)', 'edungeon_party(uuid,uuid)',
    'finger_finish_verified(uuid,uuid,jsonb,jsonb)', 'finish_round(uuid)', 'fruit_finish_verified(uuid,uuid,jsonb,boolean,jsonb)',
    'hduel_finish_verified(uuid,uuid,jsonb,jsonb)', 'hive_finish_verified(uuid,uuid,integer,integer,text,jsonb)', 'hook_before_user_created(jsonb)',
    'hsummon_arena_pool(uuid)', 'hsummon_arena_rank(uuid)', 'hsummon_commit(uuid,bigint,jsonb,integer,bigint[])',
    'hsummon_commit_ar(uuid,bigint,jsonb,integer,bigint[],jsonb)', 'hsummon_coupon_redeem(uuid,text)', 'hsummon_load(uuid)', 'idle_commit(uuid,bigint,jsonb,integer)',
    'idle_load(uuid)', 'nyang_commit(uuid,bigint,bigint,jsonb,integer,boolean)', 'nyang_load(uuid)', 'ov_commit(uuid,bigint,jsonb,bigint,jsonb,integer,text,text)',
    'ov_load(uuid)', 'pang_finish_verified(uuid,uuid,jsonb,jsonb,jsonb)', 'publish_state(uuid,integer,integer,jsonb,integer[],timestamp with time zone,jsonb)',
    'race_daily_submit(text,integer,text)', 'race_finish_verified(uuid,text,integer,text,text,integer,jsonb,integer,jsonb)', 'race_ghost_submit(text,integer,jsonb)',
    'race_submit(text,integer,integer,text)', 'roulette_pay(uuid,integer,integer,integer)', 'roulette_place_bet(uuid,integer,integer,uuid,jsonb,bigint)',
    'siege_finish_verified(bigint,jsonb,jsonb)', 'siege_pvp_report_verified(bigint,uuid,jsonb,jsonb,jsonb)', 'siege_special_verified(bigint,jsonb,integer)',
    'sign_in(text,text)', 'sign_up(text,text)', 'submit_target_score(integer)', 'sweep_rooms()', 'swipe_finish_verified(uuid,uuid,jsonb,integer,text)',
    'tank_ai_progress_verified(uuid,uuid,integer,jsonb)', 'tank_match_report_verified(uuid,uuid,integer,integer,integer,jsonb)',
    'tank_target_finish_verified(uuid,uuid,integer,integer)', 'tower_finish_verified(uuid,bigint,text,integer,jsonb,integer,jsonb)',
    'traffic_finish_verified(uuid,uuid,integer,integer,integer,text,jsonb)', 'twelve_commit(uuid,bigint,bigint,jsonb,text[],boolean,jsonb)', 'twelve_load(uuid,uuid,uuid)',
    'village_commit(uuid,bigint,bigint,jsonb,text,integer,text,boolean)', 'village_fest_commit(uuid,bigint,bigint,jsonb,integer,integer)',
    'village_fest_info(integer,integer)', 'village_load(uuid,text)', 'village_load_target(uuid)', 'village_praise_commit(uuid,bigint,bigint,jsonb,uuid,integer)',
    'village_seori_commit(uuid,bigint,bigint,jsonb,uuid,bigint,jsonb)', 'volleyball_ai_load(uuid,uuid)', 'volleyball_begin(text,bigint,integer,uuid,text)',
    'volleyball_part_verified(uuid,uuid,jsonb)', 'volleyball_record_verified(uuid,uuid,text,integer,integer,integer,integer)', 'volleyball_report(uuid,integer,integer,text)',
    'walk_finish_verified(uuid,uuid,text,integer,integer,integer,integer,text,jsonb)', 'wall_ai_today(uuid)', 'wall_check(uuid)', 'wall_record(uuid,jsonb)',
    'war_finish_verified(uuid,uuid,text,text,integer,jsonb,jsonb)', 'war_pvp_report_verified(text,uuid,integer,integer,jsonb)',
    'yokai_finish_verified(uuid,uuid,text,integer,integer,integer,jsonb,text,jsonb)'];
  -- 아무도 직접 부르지 않는 함수
  f_none constant text[] := array[
    'war_pvp_record_verified(text,uuid,uuid,integer)'];
begin
  foreach v in array f_all || f_auth || f_server || f_none loop
    f := to_regprocedure('public.' || v);
    continue when f is null;
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if v = any (f_all) then
      execute format('grant execute on function %s to anon, authenticated, service_role', f);
    elsif v = any (f_auth) then
      execute format('grant execute on function %s to authenticated, service_role', f);
    elsif v = any (f_server) then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
