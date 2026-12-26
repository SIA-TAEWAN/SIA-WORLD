-- 접근 권한을 마이그레이션 전체를 처음부터 올린 상태와 똑같이 맞춘다 (표 · 뷰 · 시퀀스 · 함수, anon 과 authenticated).
-- 아래 목록은 모든 마이그레이션을 빈 DB 에 올린 뒤 뽑은 것이다. 여러 번 실행해도 같다.
-- service_role 과 supabase_auth_admin 의 권한, 자료, 함수 내용은 건드리지 않는다.

-- ---------- 1. 표 · 뷰 · 시퀀스 ----------
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
grant select on public.ace3d_ranking to anon;
grant select on public.ace3d_ranking to authenticated;
grant select on public.ace_profiles to authenticated;
grant select on public.ace_ranking to anon;
grant select on public.ace_ranking to authenticated;
grant select on public.ace_records to authenticated;
grant select on public.app_settings to anon;
grant select on public.app_settings to authenticated;
grant select on public.attendance_logs to authenticated;
grant select on public.block_ranking to anon;
grant select on public.block_ranking to authenticated;
grant select on public.block_weekly_ranking to anon;
grant select on public.block_weekly_ranking to authenticated;
grant select on public.bls_ranking to anon;
grant select on public.bls_ranking to authenticated;
grant select on public.bls_weekly_ranking to anon;
grant select on public.bls_weekly_ranking to authenticated;
grant select on public.box_ranking to anon;
grant select on public.box_ranking to authenticated;
grant select on public.box_weekly_ranking to anon;
grant select on public.box_weekly_ranking to authenticated;
grant select, update, usage on sequence public.bubble_diag_logs_id_seq to anon;
grant select, update, usage on sequence public.bubble_diag_logs_id_seq to authenticated;
grant select on public.bubble_duo_ranking to anon;
grant select on public.bubble_duo_ranking to authenticated;
grant select on public.bubble_solo_ranking to anon;
grant select on public.bubble_solo_ranking to authenticated;
grant select on public.card_endless to authenticated;
grant select on public.card_endless_ranking to anon;
grant select on public.card_endless_ranking to authenticated;
grant select on public.card_heroes to authenticated;
grant select on public.card_mastery_ranking to anon;
grant select on public.card_mastery_ranking to authenticated;
grant select on public.card_runs to authenticated;
grant select on public.casino_ranking to anon;
grant select on public.casino_ranking to authenticated;
grant select on public.character_play_counts to authenticated;
grant select on public.charge_endless to anon;
grant select on public.charge_endless to authenticated;
grant select on public.charge_endless_ranking to anon;
grant select on public.charge_endless_ranking to authenticated;
grant select on public.charge_profiles to authenticated;
grant select on public.charge_stage_ranking to anon;
grant select on public.charge_stage_ranking to authenticated;
grant select on public.charge_stages to authenticated;
grant select, update, usage on sequence public.coin_gifts_id_seq to anon;
grant select, update, usage on sequence public.coin_gifts_id_seq to authenticated;
grant select on public.defense_endless to anon;
grant select on public.defense_endless to authenticated;
grant select on public.defense_endless_ranking to anon;
grant select on public.defense_endless_ranking to authenticated;
grant select on public.defense_profiles to authenticated;
grant select on public.defense_stage_ranking to anon;
grant select on public.defense_stage_ranking to authenticated;
grant select on public.defense_stages to authenticated;
grant select on public.dodge_ranking to anon;
grant select on public.dodge_ranking to authenticated;
grant select on public.dungeon_duo_ranking to anon;
grant select on public.dungeon_duo_ranking to authenticated;
grant select on public.dungeon_solo_ranking to anon;
grant select on public.dungeon_solo_ranking to authenticated;
grant select on public.edungeon_ranking to anon;
grant select on public.edungeon_ranking to authenticated;
grant select on public.edungeon_season_ranking to anon;
grant select on public.edungeon_season_ranking to authenticated;
grant select on public.finger_heroes to authenticated;
grant select on public.finger_profiles to authenticated;
grant select on public.finger_stage_ranking to anon;
grant select on public.finger_stage_ranking to authenticated;
grant select on public.finger_stages to authenticated;
grant select on public.finger_tower to anon;
grant select on public.finger_tower to authenticated;
grant select on public.finger_tower_ranking to anon;
grant select on public.finger_tower_ranking to authenticated;
grant select on public.fruit_ranking to anon;
grant select on public.fruit_ranking to authenticated;
grant select on public.fruit_weekly_ranking to anon;
grant select on public.fruit_weekly_ranking to authenticated;
grant select, update, usage on sequence public.game_auto_close_log_id_seq to anon;
grant select, update, usage on sequence public.game_auto_close_log_id_seq to authenticated;
grant select on public.game_private to authenticated;
grant select on public.game_rooms to authenticated;
grant select on public.game_states to authenticated;
grant select on public.game_visits to authenticated;
grant select on public.hduel_ranking to anon;
grant select on public.hduel_ranking to authenticated;
grant select on public.hive_ranking to anon;
grant select on public.hive_ranking to authenticated;
grant select on public.hive_weekly_ranking to anon;
grant select on public.hive_weekly_ranking to authenticated;
grant select, update, usage on sequence public.hsummon_arena_log_id_seq to anon;
grant select, update, usage on sequence public.hsummon_arena_log_id_seq to authenticated;
grant select on public.hsummon_arena_ranking to anon;
grant select on public.hsummon_arena_ranking to authenticated;
grant select, update, usage on sequence public.hsummon_coupon_tries_id_seq to anon;
grant select, update, usage on sequence public.hsummon_coupon_tries_id_seq to authenticated;
grant select, update, usage on sequence public.hsummon_grants_id_seq to anon;
grant select, update, usage on sequence public.hsummon_grants_id_seq to authenticated;
grant select on public.hsummon_ranking to anon;
grant select on public.hsummon_ranking to authenticated;
grant select on public.hsummon_week_ranking to anon;
grant select on public.hsummon_week_ranking to authenticated;
grant select on public.idle_ranking to anon;
grant select on public.idle_ranking to authenticated;
grant select on public.matgo_ranking to anon;
grant select on public.matgo_ranking to authenticated;
grant select on public.nyang_praises to authenticated;
grant select on public.nyang_ranking to anon;
grant select on public.nyang_ranking to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.ov_ranking to anon;
grant delete, insert, references, select, trigger, truncate, update on public.ov_ranking to authenticated;
grant select on public.ov_week_caught to anon;
grant select on public.ov_week_caught to authenticated;
grant select on public.ov_week_seori to anon;
grant select on public.ov_week_seori to authenticated;
grant select on public.owned_characters to authenticated;
grant select on public.pang_profiles to authenticated;
grant select on public.pang_ranking to anon;
grant select on public.pang_ranking to authenticated;
grant select on public.player_points to anon;
grant select on public.player_points to authenticated;
grant select, update, usage on sequence public.player_points_id_seq to anon;
grant select, update, usage on sequence public.player_points_id_seq to authenticated;
grant select on public.race_ranking to anon;
grant select on public.race_ranking to authenticated;
grant select on public.race_records to anon;
grant select on public.race_records to authenticated;
grant select on public.race_weekly_ranking to anon;
grant select on public.race_weekly_ranking to authenticated;
grant select on public.room_seats to authenticated;
grant select on public.rooms to anon;
grant select on public.rooms to authenticated;
grant select on public.roulette_bets to authenticated;
grant select on public.sia_coin_logs to authenticated;
grant select, update, usage on sequence public.sia_coin_logs_id_seq to anon;
grant select, update, usage on sequence public.sia_coin_logs_id_seq to authenticated;
grant select on public.sia_coin_spends to authenticated;
grant select, update, usage on sequence public.sia_coin_spends_id_seq to anon;
grant select, update, usage on sequence public.sia_coin_spends_id_seq to authenticated;
grant select on public.siege_endless_ranking to anon;
grant select on public.siege_endless_ranking to authenticated;
grant select, update, usage on sequence public.siege_matches_id_seq to anon;
grant select, update, usage on sequence public.siege_matches_id_seq to authenticated;
grant select on public.siege_pvp_ranking to anon;
grant select on public.siege_pvp_ranking to authenticated;
grant select, update, usage on sequence public.siege_runs_id_seq to anon;
grant select, update, usage on sequence public.siege_runs_id_seq to authenticated;
grant select on public.siege_stage_ranking to anon;
grant select on public.siege_stage_ranking to authenticated;
grant select, update, usage on sequence public.signup_log_id_seq to anon;
grant select, update, usage on sequence public.signup_log_id_seq to authenticated;
grant select, update, usage on sequence public.support_tickets_id_seq to anon;
grant select, update, usage on sequence public.support_tickets_id_seq to authenticated;
grant select on public.survival_endless_ranking to anon;
grant select on public.survival_endless_ranking to authenticated;
grant select on public.survival_endless_records to anon;
grant select on public.survival_endless_records to authenticated;
grant select on public.survival_hell_ranking to anon;
grant select on public.survival_hell_ranking to authenticated;
grant select on public.survival_hell_records to anon;
grant select on public.survival_hell_records to authenticated;
grant select on public.survival_profiles to authenticated;
grant select on public.survival_ranking to anon;
grant select on public.survival_ranking to authenticated;
grant select on public.survival_records to anon;
grant select on public.survival_records to authenticated;
grant select on public.swipe_ranking to anon;
grant select on public.swipe_ranking to authenticated;
grant select on public.swipe_weekly_ranking to anon;
grant select on public.swipe_weekly_ranking to authenticated;
grant select on public.tank_points_ranking to anon;
grant select on public.tank_points_ranking to authenticated;
grant select on public.tank_rating_ranking to anon;
grant select on public.tank_rating_ranking to authenticated;
grant select on public.tank_target_ranking to anon;
grant select on public.tank_target_ranking to authenticated;
grant select on public.target_scores to anon;
grant select on public.target_scores to authenticated;
grant select, update, usage on sequence public.target_scores_id_seq to anon;
grant select, update, usage on sequence public.target_scores_id_seq to authenticated;
grant select on public.tower_profiles to authenticated;
grant select on public.tower_ranking to anon;
grant select on public.tower_ranking to authenticated;
grant select on public.traffic_ranking to anon;
grant select on public.traffic_ranking to authenticated;
grant select on public.traffic_weekly_ranking to anon;
grant select on public.traffic_weekly_ranking to authenticated;
grant select on public.twelve_codex to authenticated;
grant select on public.twelve_items to authenticated;
grant select, update, usage on sequence public.twelve_items_id_seq to anon;
grant select, update, usage on sequence public.twelve_items_id_seq to authenticated;
grant select on public.twelve_keys to authenticated;
grant select on public.twelve_level_ranking to anon;
grant select on public.twelve_level_ranking to authenticated;
grant select on public.twelve_maps to authenticated;
grant select on public.twelve_pity to authenticated;
grant select on public.twelve_profiles to authenticated;
grant select on public.twelve_tower to anon;
grant select on public.twelve_tower to authenticated;
grant select on public.twelve_tower_ranking to anon;
grant select on public.twelve_tower_ranking to authenticated;
grant select on public.user_sessions to authenticated;
grant select on public.village_admin_villages to authenticated;
grant select on public.village_buildings to authenticated;
grant select on public.village_monuments to authenticated;
grant select on public.village_praises to authenticated;
grant select on public.village_ranking to anon;
grant select on public.village_ranking to authenticated;
grant select on public.village_requests to authenticated;
grant select on public.village_residents to authenticated;
grant select on public.volleyball_ranking to anon;
grant select on public.volleyball_ranking to authenticated;
grant select on public.volleyball_rankings to anon;
grant select on public.volleyball_rankings to authenticated;
grant select on public.walk_ranking to anon;
grant select on public.walk_ranking to authenticated;
grant select on public.walk_weekly_ranking to anon;
grant select on public.walk_weekly_ranking to authenticated;
grant select on public.wall_ranking to anon;
grant select on public.wall_ranking to authenticated;
grant select on public.wall_rating_ranking to anon;
grant select on public.wall_rating_ranking to authenticated;
grant select on public.wallet_logs to anon;
grant select on public.wallet_logs to authenticated;
grant select, update, usage on sequence public.wallet_logs_id_seq to anon;
grant select, update, usage on sequence public.wallet_logs_id_seq to authenticated;
grant select on public.wallets to anon;
grant select on public.wallets to authenticated;
grant select on public.war_ranking to anon;
grant select on public.war_ranking to authenticated;
grant select on public.war_rating_ranking to anon;
grant select on public.war_rating_ranking to authenticated;
grant select on public.yokai_score_ranking to anon;
grant select on public.yokai_score_ranking to authenticated;
grant select on public.yokai_time_ranking to anon;
grant select on public.yokai_time_ranking to authenticated;
grant select (created_at, id, nickname) on public.profiles to anon;
grant select (created_at, id, nickname) on public.profiles to authenticated;

-- 줄 단위 잠금은 모든 표에 켜 둔다 (이미 켜져 있으면 그대로)
do $$
declare r record;
begin
  for r in select c.oid::regclass as t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity
    and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e') loop
    execute format('alter table %s enable row level security', r.t);
  end loop;
end $$;

-- ---------- 2. 함수 ----------
do $$
declare
  r record; f text; o regprocedure;
  for_anon text[] := array[
  '_feed_react_cap()',
  '_ov_week_now()',
  '_rating_tier(integer)',
  '_siege_const()',
  '_siege_tier(integer)',
  'block_weekly_last_top()',
  'bls_weekly_last_top()',
  'box_weekly_last_top()',
  'check_legacy(text,text)',
  'fruit_weekly_last_top()',
  'handle_new_user()',
  'hive_weekly_last_top()',
  'login_id_taken(text)',
  'race_now()',
  'race_weekly_last_top()',
  'survival_now()',
  'swipe_weekly_last_top()',
  'traffic_weekly_last_top()',
  'volleyball_now()',
  'yokai_map_ranking(integer,integer)',
  'yokai_total_ranking(integer)'
  ];
  for_user text[] := array[
  '_feed_react_cap()',
  '_in_room(uuid)',
  '_is_admin_me()',
  '_ov_week_now()',
  '_rating_tier(integer)',
  '_siege_const()',
  '_siege_tier(integer)',
  'ace3d_finish(uuid,boolean,integer,integer,integer,integer)',
  'ace3d_start(integer,integer)',
  'ace3d_state()',
  'ace_daily_start()',
  'ace_daily_today()',
  'ace_replay_get(uuid)',
  'ace_replay_list()',
  'ace_start(text,text,text,integer)',
  'ace_state()',
  'admin_coin_gifts(integer)',
  'admin_delete_character(uuid)',
  'admin_game_activity()',
  'admin_game_news_create(text,text,timestamp with time zone,timestamp with time zone,text)',
  'admin_game_news_end(uuid)',
  'admin_game_news_list()',
  'admin_hsummon_arena(boolean)',
  'admin_hsummon_coupon(text,text,jsonb,timestamp with time zone,integer,timestamp with time zone)',
  'admin_hsummon_coupon_off(text)',
  'admin_hsummon_coupons()',
  'admin_hsummon_events()',
  'admin_hsummon_set_event(text,timestamp with time zone,timestamp with time zone)',
  'admin_hsummon_set_pickup(text,timestamp with time zone,timestamp with time zone)',
  'admin_list_accounts()',
  'admin_pvp_disputes(integer)',
  'admin_reset_password(uuid)',
  'admin_send_coins(uuid,integer,text,uuid)',
  'admin_signup_guard()',
  'admin_support_list(text,integer)',
  'admin_support_reply(bigint,text,boolean)',
  'ai_match_cancel(uuid)',
  'block_buy_theme(text)',
  'block_daily_start()',
  'block_missions()',
  'block_set_theme(text)',
  'block_start()',
  'block_state()',
  'block_themes()',
  'block_user(uuid)',
  'block_weekly_last_top()',
  'bls_buy_theme(text)',
  'bls_claim_owed()',
  'bls_set_theme(text)',
  'bls_start(integer)',
  'bls_state()',
  'bls_themes()',
  'bls_weekly_last_top()',
  'box_buy_theme(text)',
  'box_claim_owed()',
  'box_set_theme(text)',
  'box_start(integer)',
  'box_state()',
  'box_themes()',
  'box_weekly_last_top()',
  'bubble_diag_put(text,text,text,text,text,text,integer,jsonb)',
  'bubble_join(uuid,text)',
  'bubble_start(text,integer,text)',
  'bubble_state()',
  'buy_character(text,text)',
  'buy_cosmetic(text)',
  'card_start(text,text,integer,text,bigint,boolean)',
  'card_state()',
  'change_password(text,text)',
  'character_progress(text)',
  'charge_buy_upgrade(text)',
  'charge_profile()',
  'charge_stage_tops(integer)',
  'charge_start(text,text,text,text)',
  'check_achievements()',
  'check_legacy(text,text)',
  'claim_attendance()',
  'claim_legacy_records(text)',
  'claim_session(uuid)',
  'coin_gift_notices()',
  'community_event_claim(text)',
  'community_event_status()',
  'create_my_character(text)',
  'create_room(text,text,jsonb)',
  'create_room(text,text,text,integer,text)',
  'daily_ranking(text,text)',
  'daily_today()',
  'daily_top_notices()',
  'defense_buy_upgrade(text)',
  'defense_daily_start(text,text[],text)',
  'defense_finish(uuid,integer,boolean,integer,integer,integer,integer,integer,integer,jsonb)',
  'defense_level_up(text)',
  'defense_now()',
  'defense_profile()',
  'defense_start(text,text[],text)',
  'delete_my_character(text)',
  'dodge_forfeit(uuid)',
  'dodge_league_begin(text,integer,text[],integer)',
  'dodge_league_finish(uuid,boolean,jsonb)',
  'dodge_league_start(text,integer,text[])',
  'dodge_pvp_begin(text,integer,uuid,uuid)',
  'dodge_pvp_report(text,integer,uuid,uuid,uuid,text,jsonb,text[])',
  'dodge_pvp_settle()',
  'dodge_set_uniform(text)',
  'dodge_state()',
  'dodge_streak_finish(uuid,boolean,jsonb,text[])',
  'dodge_streak_start(text[])',
  'duel_create(text,uuid)',
  'duel_get(uuid)',
  'duel_list()',
  'duel_notices()',
  'duel_start(uuid)',
  'duel_users()',
  'dungeon_join(uuid,text)',
  'dungeon_load(uuid)',
  'dungeon_start(text,text,boolean)',
  'dungeon_state()',
  'end_game(uuid,integer,text[],integer)',
  'ensure_wallet()',
  'equip_cosmetic(text,text)',
  'feed_react(uuid,text,text,text,text)',
  'feed_reaction_notices()',
  'finger_buy_upgrade(text)',
  'finger_daily_start(text,text[],text)',
  'finger_level_up(text)',
  'finger_profile()',
  'finger_stage_bests()',
  'finger_start(text,text[],text)',
  'fruit_buy_theme(text)',
  'fruit_daily_start()',
  'fruit_missions()',
  'fruit_set_theme(text)',
  'fruit_start()',
  'fruit_state()',
  'fruit_themes()',
  'fruit_weekly_last_top()',
  'game_news_list(text)',
  'get_profile(uuid)',
  'get_public_profiles(uuid[],text[])',
  'handle_new_user()',
  'hduel_people()',
  'hduel_pick(text)',
  'hduel_replay_get(uuid)',
  'hduel_replay_list()',
  'hduel_start(text[],text,integer,uuid)',
  'hduel_state()',
  'hive_buy_theme(text)',
  'hive_claim_owed()',
  'hive_set_theme(text)',
  'hive_start(integer)',
  'hive_state()',
  'hive_themes()',
  'hive_weekly_last_top()',
  'invite_accept(text)',
  'invite_status()',
  'join_room(uuid,jsonb)',
  'join_room(uuid,text,text)',
  'kick_player(uuid,text,text)',
  'knights_pay(uuid,integer)',
  'knights_wallet(uuid[])',
  'league_admin_info()',
  'league_board()',
  'league_enter(text,text)',
  'league_notices()',
  'league_status()',
  'leave_room(uuid)',
  'leave_room(uuid,text)',
  'lobby_feed(integer)',
  'log_game_visit(text)',
  'login_id_taken(text)',
  'mission_today(text)',
  'my_blocks()',
  'my_characters(text)',
  'my_coin_history()',
  'my_game_visits()',
  'my_play_counts()',
  'my_profile()',
  'my_reward_lock()',
  'nyang_praise(uuid)',
  'nyang_praise_inbox()',
  'nyang_praise_seen(double precision)',
  'nyang_visit(uuid)',
  'pang_buy_theme(text)',
  'pang_set_theme(text)',
  'pang_start(integer,uuid)',
  'pang_state()',
  'pang_themes()',
  'puzzle_league_admin_info()',
  'puzzle_league_board()',
  'puzzle_league_forfeit(text)',
  'puzzle_league_notices()',
  'puzzle_league_start(text)',
  'puzzle_league_status()',
  'quit_game(uuid,text)',
  'race_ghost_top(text)',
  'race_go(text)',
  'race_now()',
  'race_weekly_last_top()',
  'refill(text,bigint)',
  'set_app_setting(text,jsonb)',
  'set_avatar(uuid,text)',
  'set_league_game(text)',
  'set_nickname(text)',
  'set_profile_character(text)',
  'set_puzzle_league_game(text)',
  'set_ready(uuid,boolean)',
  'set_room_map(uuid,text,text)',
  'set_room_mode(uuid,text,text)',
  'set_room_options(uuid,text,real,text)',
  'set_signup_limits(integer,integer,integer)',
  'set_title(text)',
  'set_weekend_game(text)',
  'shop_state()',
  'siege_daily_ranking(text)',
  'siege_level_up(text)',
  'siege_pvp_join(bigint,jsonb,text)',
  'siege_pvp_open(uuid,text,jsonb,text,jsonb,text)',
  'siege_replay_get(bigint)',
  'siege_replay_list()',
  'siege_save_decks(jsonb)',
  'siege_save_skill(text)',
  'siege_special_start(text,text[])',
  'siege_start(text,text[])',
  'siege_state()',
  'siege_upgrade(text)',
  'start_game(uuid,text,bigint)',
  'support_mine()',
  'support_seen(timestamp with time zone)',
  'support_send(text,text,text,uuid,text)',
  'survival_buy_upgrade(text)',
  'survival_finish(uuid,integer,integer,integer,integer,boolean,integer,integer,jsonb)',
  'survival_now()',
  'survival_profile()',
  'survival_reset_upgrades()',
  'survival_start(text,text,text)',
  'survival_unlock_character(text)',
  'sweep_rooms(text)',
  'swipe_buy_theme(text)',
  'swipe_daily_start()',
  'swipe_set_theme(text)',
  'swipe_start()',
  'swipe_state()',
  'swipe_themes()',
  'swipe_weekly_last_top()',
  'tank_ai_forfeit(uuid)',
  'tank_ai_start(text,text,jsonb,text,text,text,boolean)',
  'tank_match_status(uuid,integer)',
  'tank_quick(integer,text,text)',
  'tank_quick_room()',
  'tank_quick_seat(text,text)',
  'tank_quit(uuid,text)',
  'tank_target_start(integer)',
  'touch_room(uuid)',
  'touch_room(uuid,text)',
  'tower_begin(integer)',
  'tower_set_look(jsonb)',
  'tower_state()',
  'traffic_buy_theme(text)',
  'traffic_claim_owed()',
  'traffic_set_theme(text)',
  'traffic_start(integer)',
  'traffic_state()',
  'traffic_themes()',
  'traffic_weekly_last_top()',
  'unblock_user(uuid)',
  'update_player(uuid,jsonb)',
  'village_praise_inbox()',
  'village_praise_seen(double precision)',
  'village_visit(uuid)',
  'volleyball_ai_start(text)',
  'volleyball_h2h(uuid)',
  'volleyball_join(uuid,text)',
  'volleyball_now()',
  'volleyball_open(text,uuid,text)',
  'volleyball_settle(uuid)',
  'walk_daily_start(text,integer)',
  'walk_start(integer,text,integer)',
  'walk_state()',
  'wall_replay_get(uuid)',
  'wall_replay_list()',
  'war_load()',
  'war_pvp_join(text)',
  'war_pvp_open(text,uuid,integer)',
  'war_pvp_status(text)',
  'war_pvp_void(text)',
  'war_quick(integer,text,text)',
  'war_quick_open(text)',
  'war_save(uuid,jsonb)',
  'war_start(text,integer,text)',
  'war_state()',
  'weekend_admin_info()',
  'weekend_event()',
  'yokai_map_ranking(integer,integer)',
  'yokai_start(integer,text,integer)',
  'yokai_state()',
  'yokai_total_ranking(integer)'
  ];
begin
  -- 확장이 만든 함수는 빼고 모두 거둔 다음, 목록에 있는 것만 다시 준다
  for r in select p.oid::regprocedure as fn from pg_proc p where p.pronamespace = 'public'::regnamespace
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('revoke all on routine %s from public, anon, authenticated', r.fn);
  end loop;
  foreach f in array for_anon loop
    o := to_regprocedure(f); if o is null then raise warning '없는 함수: %', f; else execute format('grant execute on routine %s to anon', o); end if;
  end loop;
  foreach f in array for_user loop
    o := to_regprocedure(f); if o is null then raise warning '없는 함수: %', f; else execute format('grant execute on routine %s to authenticated', o); end if;
  end loop;
end $$;
