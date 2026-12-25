-- 점검 뒤 손본 것 세 가지 (2026-12-25). 해피코인 지급 규칙은 하나도 바꾸지 않는다 — 읽기 전용 함수 둘 + 1위 수 두 줄.
--   A. 새 계정 보상 잠금 안내: my_reward_lock() (내 잠금 상태만) · mission_today 에 locked 표시
--      잠금 동안 서바이벌 · 디펜스 · 피구 · 과일 · 오픈빌리지 · 해피에이스 3D 는 판 코인 · 미션 코인을 안 주는데
--      (20261224234105_sec_coin_lock.sql) 화면에 아무 말이 없었다. 로비 🌟 해피코인 칸과 미션 카드가 이 값을 읽어 한 줄로 알린다.
--   B. _ach_firsts 에 엘리멘탈 나이츠 키우기(idle_ranking) · 엘리멘탈 소환사(hsummon_ranking) 두 줄
--      로비 전체랭킹(shared/ranking-dialog.js BOARDS)은 두 게임의 1위를 이미 세는데 프로필의 '🥇 1등' 수 · 업적(first1 · first3 · first5,
--      칭호만 있고 해피코인은 없다)은 세지 않아 서로 달랐다.
--   C. admin_pvp_disputes(): 관리자만 읽는 pvp_disputes 목록 (20261224234417_pvp_disputes.sql — 지금까지는 SQL 편집기로만 볼 수 있었다)

-- ---------- A. 새 계정 보상 잠금 안내 ----------

-- 내 잠금 상태만: 잠겨 있지 않으면 null, 잠겨 있으면 _reward_lock 의 값 그대로 { plays, needPlays, needDays, unlockAt }.
-- 남의 것은 볼 수 없다 (인자가 없고 auth.uid() 만 본다). 아무것도 바꾸지 않는다.
create or replace function public.my_reward_lock() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'need login'; end if;
  return public._reward_lock(me);
end $$;
revoke all on function public.my_reward_lock() from public, anon;
grant execute on function public.my_reward_lock() to authenticated;

-- ← 20261207085547_puzzle_missions_cleanup.sql, 표시한 곳만 바꿨다: 잠금 동안 미션 코인이 0 인 게임이면 locked: true 를 붙인다
-- (_mission_add 가 판 끝에 돌려주는 것과 같은 조건 · 같은 이름. 보상 셈은 그대로)
create or replace function public.mission_today(p_game text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := public._daily_day(); gm public.game_missions;
begin
  if me is null then raise exception 'need login'; end if;
  if public._mission_const(p_game) is null then raise exception 'bad game'; end if;
  select * into gm from public.game_missions where user_id = me and game = p_game and day = d;
  return public._mission_view(p_game, d, coalesce(gm.stats, '{}'::jsonb), coalesce(gm.done, '{}'::text[]), coalesce(gm.bonus, false),
    coalesce(gm.coins, 0), 0, '{}'::text[])
    || case when p_game = any (public._coin_unverified_games()) and public._reward_lock(me) is not null
         then jsonb_build_object('locked', true) else '{}'::jsonb end;   -- 바뀐 곳
end $$;
revoke all on function public.mission_today(text) from public, anon;
grant execute on function public.mission_today(text) to authenticated;

-- 시아과일의 오늘 미션 (← 20261207055342_fruit_melon_missions.sql, 표시한 곳만 바꿨다): _fruit_mission_add 와 같은 조건으로 locked: true
create or replace function public.fruit_missions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := public._daily_day(); fm public.fruit_missions;
begin
  if me is null then raise exception 'need login'; end if;
  select * into fm from public.fruit_missions where user_id = me and day = d;
  return public._fruit_mission_view(d, coalesce(fm.stats, '{}'::jsonb), coalesce(fm.done, '{}'::text[]), coalesce(fm.bonus, false),
    coalesce(fm.coins, 0), 0, '{}'::text[], coalesce(fm.melons, 0), 0)
    || case when public._reward_lock(me) is not null then jsonb_build_object('locked', true) else '{}'::jsonb end;   -- 바뀐 곳
end $$;
revoke all on function public.fruit_missions() from public, anon;
grant execute on function public.fruit_missions() to authenticated;

-- ---------- B. 전체랭킹 1위 수 (업적, ← 20261223091817_ace3d.sql, idle · hsummon 더함) ----------
create or replace function public._ach_firsts(p_user uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare
  n int := 0;
  b record;
  hit boolean;
begin
  if exists (select 1 from public.profiles where id = p_user and coalesce(is_admin, false)) then return 0; end if; -- 관리자는 랭킹에 없다
  for b in
    select * from (values
      ('race', 'select 1 from public.race_ranking where place = 1 and user_id = $1'),
      ('volleyball', 'select 1 from public.volleyball_ranking where place = 1 and user_id = $1'),
      ('survival', 'select 1 from public.survival_ranking where place = 1 and map_id = ''field'' and user_id = $1'),
      ('defense', 'select 1 from public.defense_stage_ranking where place = 1 and user_id = $1'),
      ('charge', 'select 1 from public.charge_stage_ranking where place = 1 and user_id = $1'),
      ('finger', 'select 1 from public.finger_stage_ranking where place = 1 and user_id = $1'),
      ('twelve', 'select 1 from public.twelve_level_ranking where place = 1 and user_id = $1'),
      ('village', 'select 1 from public.village_ranking where place = 1 and user_id = $1'),
      ('tower', 'select 1 from public.tower_ranking where place = 1 and user_id = $1'),
      ('card', 'select 1 from public.card_mastery_ranking where place = 1 and user_id = $1'),
      ('pang', 'select 1 from public.pang_ranking where place = 1 and user_id = $1'),
      ('nyang', 'select 1 from public.nyang_ranking where place = 1 and user_id = $1'),
      ('openvillage', 'select 1 from public.ov_ranking where place = 1 and user_id = $1'),
      ('wall', 'select 1 from public.wall_ranking where place = 1 and user_id = $1'),
      ('block', 'select 1 from public.block_ranking where place = 1 and user_id = $1'),
      ('box', 'select 1 from public.box_ranking where place = 1 and user_id = $1'),
      ('traffic', 'select 1 from public.traffic_ranking where place = 1 and user_id = $1'),
      ('swipe', 'select 1 from public.swipe_ranking where place = 1 and user_id = $1'),
      ('fruit', 'select 1 from public.fruit_ranking where place = 1 and user_id = $1'),
      ('ace', 'select 1 from public.ace_ranking where place = 1 and mode = ''arcade_normal'' and user_id = $1'),
      ('walk', 'select 1 from public.walk_ranking where place = 1 and mode = ''adventure'' and user_id = $1'),
      ('bubble', 'select 1 from public.bubble_solo_ranking where place = 1 and user_id = $1'),
      ('war', 'select 1 from public.war_ranking where place = 1 and mode = ''pvp'' and user_id = $1'),
      ('dungeon', 'select 1 from public.dungeon_solo_ranking where place = 1 and user_id = $1'),
      ('yokai', 'select 1 from public.yokai_score_ranking where place = 1 and user_id = $1'),
      ('dodge', 'select 1 from public.dodge_ranking where place = 1 and mode = ''league'' and user_id = $1'),
      ('siege', 'select 1 from public.siege_stage_ranking where place = 1 and user_id = $1'),
      ('hive', 'select 1 from public.hive_ranking where place = 1 and user_id = $1'),
      ('bls', 'select 1 from public.bls_ranking where place = 1 and user_id = $1'),
      ('hduel', 'select 1 from public.hduel_ranking where place = 1 and user_id = $1'),
      ('ace3d', 'select 1 from public.ace3d_ranking where place = 1 and user_id = $1'),
      ('idle', 'select 1 from public.idle_ranking where place = 1 and user_id = $1'),       -- 더한 줄: 가장 멀리 깬 스테이지 1위
      ('hsummon', 'select 1 from public.hsummon_ranking where place = 1 and user_id = $1'), -- 더한 줄: 끝없는 탑 최고 층 1위
      -- 탱크 승수: 로비와 같은 순서 (승수 → 승률, wallet.js tankWinRanking). 둘 다 같으면 함께 1등
      ('tank', 'select 1 from public.player_points m where m.user_id = $1 and m.wins > 0 and not exists (select 1 from public.player_points o
                join public.rank_profiles op on op.id = o.user_id
                where o.wins > m.wins or (o.wins = m.wins and o.wins::numeric / greatest(o.wins + o.losses, 1) > m.wins::numeric / greatest(m.wins + m.losses, 1)))'),
      ('tank', 'select 1 from public.target_scores where user_id = $1 and best > 0 and best = (select max(t.best) from public.target_scores t join public.rank_profiles tp on tp.id = t.user_id)'),
      ('casino', 'select 1 from public.wallets where user_id = $1 and chips > 10000 and chips = (select max(w.chips) from public.wallets w join public.rank_profiles wp on wp.id = w.user_id)'),
      ('matgo', 'select 1 from public.wallets where user_id = $1 and nyang > 10000 and nyang = (select max(w.nyang) from public.wallets w join public.rank_profiles wp on wp.id = w.user_id)')
    ) t(game, q)
  loop
    continue when public._game_closed(b.game);
    begin
      execute 'select exists (' || b.q || ')' into hit using p_user;
      if hit then n := n + 1; end if;
    exception when others then
      raise warning '_ach_firsts %: %', b.game, sqlerrm; -- 그 판을 못 읽으면 세지 않는다 (표 이름이 바뀌었으면 로그에 남는다)
    end;
  end loop;
  return n;
end $$;
revoke all on function public._ach_firsts(uuid) from public, anon, authenticated;

-- ---------- C. 기록되지 않은 대전 목록 (관리자만, 읽기 전용) ----------

-- [{ nickname, game, n, at }] 많은 순 · 같으면 최근 순, 많아야 50줄. 관리자 확인은 admin_coin_gifts 와 같다.
create or replace function public.admin_pvp_disputes(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('nickname', t.nickname, 'game', t.game, 'n', t.n, 'at', t.last_at)
      order by t.n desc, t.last_at desc, t.nickname, t.game), '[]'::jsonb)
  into out
  from (
    select p.nickname, d.game, d.n, d.last_at
    from public.pvp_disputes d join public.profiles p on p.id = d.user_id
    order by d.n desc, d.last_at desc, p.nickname, d.game
    limit least(greatest(coalesce(p_limit, 50), 1), 50)
  ) t;
  return out;
end $$;
revoke all on function public.admin_pvp_disputes(int) from public, anon;
grant execute on function public.admin_pvp_disputes(int) to authenticated;
