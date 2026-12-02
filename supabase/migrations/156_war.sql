-- 156 시아대전 (games/war): 십이지 청군 · 홍군 전략 액션 · 지도 턴 + 실시간 전투 + 요새 공격 · 열차 습격 · 혼자 하기(AI) / 1:1 대전
--
-- 판은 기기에서 돌아가고(규칙 = supabase/functions/_shared/war, 1초 60틱 정수 시뮬레이션), 서버는 저장 · 기록 · 랭킹 · 시아코인을 맡는다
-- (규칙 숫자는 SQL 에 없다). 혼자 하기의 끝은 Edge Function war-finish 가 기록을 처음부터 다시 돌려 확인한 결과만 받는다.
--
--   war_state()  → { stars: ['easy'|'normal'|'hard'], soloWins, pvpWins, pvpGames, hardBest(가장 적은 턴, 없으면 null), plays,
--                    general(마지막에 고른 장군), saved: { run, difficulty, side, general, seed, savedAt, acts } | null,
--                    siaCoins, pvpRank, hardRank }
--   war_start(p_difficulty text, p_side int, p_general text)
--                 → { run, seed, difficulty, side, general }
--                   'bad difficulty' · 'bad side' · 'bad character' · 'locked character' (고양이를 안 삼 — 071 _check_character) ·
--                   'wrong side' (장군 띠가 고른 진영 것이 아님. 청군 0 = 쥐 · 소 · 호랑이 · 토끼 · 용 · 뱀, 홍군 1 = 말 · 양 · 원숭이 · 닭 · 개 · 돼지, 고양이는 어느 쪽이든)
--                   새로 시작하면 저장해 둔 안 끝난 판은 버린다 (혼자 하기 저장은 하나만).
--   war_save(p_run uuid, p_log jsonb)  → { ok, savedAt }   지금까지의 기록(행동 배열, run.ts SoloAct[])을 맡겨 둔다 (이어하기용)
--                   'no run' · 'already finished' · 'bad log' (배열 아님) · 'too long' (글자 수 상한)
--   war_load()    → { run, difficulty, side, general, seed, acts, savedAt } | null   안 끝난 판 (화면이 acts 를 다시 돌려 이어한다)
--   war_finish_verified(user, run, result, why, turns, log)   service_role 만 (war-finish 가 부른다)
--                 → { verified, result, why, turns, difficulty, stars, newStar, soloWins, hardBest, newRecord, gotCoin, siaCoins, pvpRank, hardRank }
--                   'no run' · 'already finished' · 'too late' · 'too fast' · 'bad result'
--                   result 'win' | 'lose' | 'draw', why 'capital' | 'wipe' | 'regions' | 'resign'.
--                   이김: 그 난이도 첫 승리면 별 하나 (난이도마다 1개, 셋 = 별 3개), 어려움이면 가장 적은 턴 기록.
--   war_pvp_record_verified(p_room text, p_winner uuid, p_loser uuid, p_turns int)   service_role 만 (3단계 1:1 대전에서 쓴다)
--                 → { recorded, winnerWins, winnerCoin, loserCoin }   같은 방 판(p_room)은 한 번만. 이긴 사람 승수 +1, 두 사람 판 수 +1 · 시아코인 1개씩 (winnerCoin · loserCoin = 받았는가, 두 번째 호출도 sia_coin_logs 로 알려 준다).
--   시아코인: 끝난 판(이김 · 짐 · 무승부 · 항복)마다 1개 (ref 'run:<id>' / 'pvp:<room>'). _grant_sia_coin 의 15초 · 하루 100개 제한은 그대로,
--       못 준 혼자 하기 코인은 다음 war_start · war_finish_verified 때 하나씩 _war_pay_owed 가 준다 (3일 안의 판만).
-- 랭킹 (관리자도 넣는다): war_ranking (mode 'pvp' = 1:1 대전 승수 많은 순, 'hard' = 혼자 하기 어려움 가장 적은 턴 순).
-- 고양이: 혼자 하기 + 1:1 대전 합쳐 3승이면 buy_character('war', 'cat') 로 시아코인 100개 (_cat_progress_war).

-- ---------- 표 ----------

create table if not exists public.war_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  stars text[] not null default '{}'::text[],
  solo_wins int not null default 0 check (solo_wins >= 0),
  pvp_wins int not null default 0 check (pvp_wins >= 0),
  pvp_games int not null default 0 check (pvp_games >= 0),
  pvp_at timestamptz,
  hard_best int check (hard_best between 1 and 12),
  hard_at timestamptz,
  general text not null default 'rat',
  plays int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.war_profiles enable row level security;
revoke all on public.war_profiles from anon, authenticated;

create table if not exists public.war_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  difficulty text not null check (difficulty in ('easy', 'normal', 'hard')),
  side int not null check (side in (0, 1)),
  general text not null,
  seed bigint not null,
  started_at timestamptz not null default now(),
  saved_at timestamptz,
  log jsonb,                                  -- 중간 저장 · 끝난 기록 (run.ts SoloAct[])
  finished_at timestamptz,
  result text check (result in ('win', 'lose', 'draw')),
  why text check (why in ('capital', 'wipe', 'regions', 'resign')),
  turns int
);
create index if not exists war_runs_user_idx on public.war_runs (user_id, started_at desc);
alter table public.war_runs enable row level security;
revoke all on public.war_runs from anon, authenticated;

create table if not exists public.war_pvp_results (
  room_key text primary key,
  winner uuid not null references public.profiles(id) on delete cascade,
  loser uuid not null references public.profiles(id) on delete cascade,
  turns int,
  created_at timestamptz not null default now()
);
alter table public.war_pvp_results enable row level security;
revoke all on public.war_pvp_results from anon, authenticated;

-- ---------- 상수 · 도우미 ----------

-- rules = supabase/functions/_shared/war/config.ts 의 WAR_RULES. logChars = LOG_CAP.json(400000) × 1.5:
-- 화면은 JSON.stringify 길이를 재지만 jsonb::text 는 ', ' · ': ' 처럼 띄어 쓴 글자가 더 길다 (짧은 행동이 많으면 ~1.4배)
create or replace function public._war_const() returns jsonb language sql immutable as $$
  select '{"rules": 1, "turns": 12, "logChars": 600000, "maxDays": 14, "minWinSec": 60, "catNeed": 3}'::jsonb
$$;
revoke all on function public._war_const() from public, anon, authenticated;

-- 진영 띠 (config.ts SIDE_ZODIAC 과 같다)
create or replace function public._war_zodiac(p_side int) returns text[] language sql immutable as $$
  select case p_side
    when 0 then array['rat','ox','tiger','rabbit','dragon','snake']::text[]
    when 1 then array['horse','sheep','monkey','rooster','dog','pig']::text[]
  end
$$;
revoke all on function public._war_zodiac(int) from public, anon, authenticated;

create or replace function public._war_row(p_user uuid) returns public.war_profiles
language plpgsql security definer set search_path = public as $$
declare r public.war_profiles;
begin
  insert into public.war_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into r from public.war_profiles where user_id = p_user;
  return r;
end $$;
revoke all on function public._war_row(uuid) from public, anon, authenticated;

-- 15초 규칙 · 하루 한도로 못 준 혼자 하기 코인 하나 (3일 안에 끝난 판). 줬으면 true
create or replace function public._war_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select r.id into o from public.war_runs r
    where r.user_id = p_user and r.finished_at is not null and r.finished_at > now() - interval '3 days'
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'war' and l.ref = 'run:' || r.id::text)
    order by r.finished_at limit 1;
  if o is null then return false; end if;
  return public._grant_sia_coin(p_user, 'war', 'run:' || o::text);
end $$;
revoke all on function public._war_pay_owed(uuid) from public, anon, authenticated;

-- ---------- 랭킹 ----------

create or replace view public.war_ranking as
  select r.mode, r.user_id, r.nickname, r.value, r.achieved_at,
    (row_number() over (partition by r.mode order by case when r.mode = 'hard' then r.value else -r.value end, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.mode))::int as total
  from (
    select 'pvp'::text as mode, w.user_id, p.nickname, w.pvp_wins as value, w.pvp_at as achieved_at
      from public.war_profiles w join public.profiles p on p.id = w.user_id where w.pvp_wins > 0
    union all
    select 'hard'::text, w.user_id, p.nickname, w.hard_best, w.hard_at
      from public.war_profiles w join public.profiles p on p.id = w.user_id where w.hard_best is not null
  ) r;
revoke all on public.war_ranking from anon, authenticated;
grant select on public.war_ranking to anon, authenticated;

create or replace function public._war_ranks(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pvpRank', (select place from public.war_ranking where user_id = p_user and mode = 'pvp'),
    'hardRank', (select place from public.war_ranking where user_id = p_user and mode = 'hard'))
$$;
revoke all on function public._war_ranks(uuid) from public, anon, authenticated;

-- ---------- 상태 · 시작 · 저장 ----------

create or replace function public._war_saved(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('run', r.id, 'difficulty', r.difficulty, 'side', r.side, 'general', r.general, 'seed', r.seed,
    'acts', coalesce(r.log, '[]'::jsonb), 'savedAt', r.saved_at, 'startedAt', r.started_at)
  from public.war_runs r
  where r.user_id = p_user and r.finished_at is null
    and r.started_at > now() - make_interval(days => (public._war_const()->>'maxDays')::int)
  order by r.started_at desc limit 1
$$;
revoke all on function public._war_saved(uuid) from public, anon, authenticated;

create or replace function public.war_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.war_profiles;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  r := public._war_row(me);
  perform public._ensure_wallet(me);
  return jsonb_build_object(
    'stars', to_jsonb(r.stars), 'soloWins', r.solo_wins, 'pvpWins', r.pvp_wins, 'pvpGames', r.pvp_games, 'hardBest', r.hard_best,
    'plays', r.plays, 'general', r.general, 'saved', public._war_saved(me),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0)) || public._war_ranks(me);
end $$;
revoke all on function public.war_state() from public, anon;
grant execute on function public.war_state() to authenticated;

create or replace function public.war_start(p_difficulty text, p_side int, p_general text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; sd bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_difficulty is null or p_difficulty not in ('easy', 'normal', 'hard') then raise exception 'bad difficulty'; end if;
  if p_side is null or p_side not in (0, 1) then raise exception 'bad side'; end if;
  perform public._check_character(me, p_general, 'war');
  if p_general <> 'cat' and not (p_general = any(public._war_zodiac(p_side))) then raise exception 'wrong side'; end if;
  perform public._war_row(me);
  perform public._war_pay_owed(me);
  -- 혼자 하기 저장은 하나만: 안 끝난 판은 버린다
  delete from public.war_runs where user_id = me and finished_at is null;
  sd := floor(random() * 2147483647)::bigint;
  insert into public.war_runs (user_id, difficulty, side, general, seed) values (me, p_difficulty, p_side, p_general, sd)
    returning war_runs.id into rid;
  update public.war_profiles set general = p_general, updated_at = now() where user_id = me;
  return jsonb_build_object('run', rid, 'seed', sd, 'difficulty', p_difficulty, 'side', p_side, 'general', p_general);
end $$;
revoke all on function public.war_start(text, int, text) from public, anon;
grant execute on function public.war_start(text, int, text) to authenticated;

create or replace function public.war_save(p_run uuid, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); ru public.war_runs;
begin
  if me is null then raise exception 'need login'; end if;
  select * into ru from public.war_runs where id = p_run and user_id = me for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if p_log is null or jsonb_typeof(p_log) <> 'array' then raise exception 'bad log'; end if;
  if length(p_log::text) > (public._war_const()->>'logChars')::int then raise exception 'too long'; end if;
  update public.war_runs set log = p_log, saved_at = now() where id = ru.id;
  return jsonb_build_object('ok', true, 'savedAt', now());
end $$;
revoke all on function public.war_save(uuid, jsonb) from public, anon;
grant execute on function public.war_save(uuid, jsonb) to authenticated;

create or replace function public.war_load() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'need login'; end if;
  return public._war_saved(me);
end $$;
revoke all on function public.war_load() from public, anon;
grant execute on function public.war_load() to authenticated;

-- ---------- 끝 (war-finish 만) ----------

create or replace function public.war_finish_verified(p_user uuid, p_run uuid, p_result text, p_why text, p_turns int, p_log jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._war_const(); ru public.war_runs; r public.war_profiles; newstar boolean := false; newrec boolean := false; got boolean;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_result is null or p_result not in ('win', 'lose', 'draw') or p_why is null or p_why not in ('capital', 'wipe', 'regions', 'resign')
     or p_turns is null or p_turns < 1 or p_turns > (k->>'turns')::int
     or (p_why = 'resign' and p_result = 'win') or (p_result = 'draw' and p_why <> 'regions') then
    raise exception 'bad result';
  end if;
  r := public._war_row(p_user);
  perform 1 from public.war_profiles where user_id = p_user for update;   -- 같은 사람의 기록은 하나씩
  select * into ru from public.war_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(days => (k->>'maxDays')::int) then raise exception 'too late'; end if;
  if p_result = 'win' and extract(epoch from (now() - ru.started_at)) < (k->>'minWinSec')::int then raise exception 'too fast'; end if;

  update public.war_runs set finished_at = now(), result = p_result, why = p_why, turns = p_turns,
    log = case when length(coalesce(p_log, 'null'::jsonb)::text) <= (k->>'logChars')::int then p_log end
  where id = ru.id;

  select * into r from public.war_profiles where user_id = p_user;
  if p_result = 'win' then
    newstar := not (ru.difficulty = any(r.stars));
    newrec := ru.difficulty = 'hard' and (r.hard_best is null or p_turns < r.hard_best);
    update public.war_profiles set
      solo_wins = solo_wins + 1,
      stars = case when newstar then array_append(stars, ru.difficulty) else stars end,
      hard_best = case when newrec then p_turns else hard_best end,
      hard_at = case when newrec then now() else hard_at end,
      plays = plays + 1, updated_at = now()
    where user_id = p_user;
  else
    update public.war_profiles set plays = plays + 1, updated_at = now() where user_id = p_user;
  end if;

  got := public._grant_sia_coin(p_user, 'war', 'run:' || ru.id::text);
  if not got then perform public._war_pay_owed(p_user); end if;
  select * into r from public.war_profiles where user_id = p_user;
  return jsonb_build_object('verified', true, 'result', p_result, 'why', p_why, 'turns', p_turns, 'difficulty', ru.difficulty,
    'stars', to_jsonb(r.stars), 'newStar', newstar, 'soloWins', r.solo_wins, 'hardBest', r.hard_best, 'newRecord', newrec,
    'gotCoin', got, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0)) || public._war_ranks(p_user);
end $$;
revoke all on function public.war_finish_verified(uuid, uuid, text, text, int, jsonb) from public, anon, authenticated;
grant execute on function public.war_finish_verified(uuid, uuid, text, text, int, jsonb) to service_role;

-- ---------- 1:1 대전 기록 (3단계에서 쓴다) ----------

create or replace function public.war_pvp_record_verified(p_room text, p_winner uuid, p_loser uuid, p_turns int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; w int; cref text := 'pvp:' || p_room;
begin
  if p_room is null or length(p_room) < 1 or length(p_room) > 120 or p_winner is null or p_loser is null or p_winner = p_loser
     or not exists (select 1 from public.profiles where id = p_winner) or not exists (select 1 from public.profiles where id = p_loser)
     or (p_turns is not null and (p_turns < 1 or p_turns > (public._war_const()->>'turns')::int)) then
    raise exception 'bad result';
  end if;
  insert into public.war_pvp_results (room_key, winner, loser, turns) values (p_room, p_winner, p_loser, p_turns) on conflict (room_key) do nothing;
  get diagnostics n = row_count;
  if n = 0 then
    -- 다른 기기가 먼저 기록했다: 시아코인을 받았는지는 기록(sia_coin_logs)에서 본다
    return jsonb_build_object('recorded', false, 'winnerWins', (select pvp_wins from public.war_profiles where user_id = p_winner),
      'winnerCoin', exists (select 1 from public.sia_coin_logs where user_id = p_winner and game = 'war' and ref = cref),
      'loserCoin', exists (select 1 from public.sia_coin_logs where user_id = p_loser and game = 'war' and ref = cref));
  end if;
  perform public._war_row(p_winner);
  perform public._war_row(p_loser);
  update public.war_profiles set pvp_wins = pvp_wins + 1, pvp_games = pvp_games + 1, pvp_at = now(), updated_at = now()
    where user_id = p_winner returning pvp_wins into w;
  update public.war_profiles set pvp_games = pvp_games + 1, updated_at = now() where user_id = p_loser;
  return jsonb_build_object('recorded', true, 'winnerWins', w,
    'winnerCoin', public._grant_sia_coin(p_winner, 'war', cref),
    'loserCoin', public._grant_sia_coin(p_loser, 'war', cref));
end $$;
revoke all on function public.war_pvp_record_verified(text, uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.war_pvp_record_verified(text, uuid, uuid, int) to service_role;

-- ---------- 고양이 ----------

-- 고양이 구매 조건: 혼자 하기 + 1:1 대전 합쳐 3승 (071 의 _character_progress 가 찾아 부른다)
create or replace function public._cat_progress_war(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'have', least(coalesce((select solo_wins + pvp_wins from public.war_profiles where user_id = p_user), 0), (public._war_const()->>'catNeed')::int),
    'need', (public._war_const()->>'catNeed')::int)
$$;
revoke all on function public._cat_progress_war(uuid) from public, anon, authenticated;

-- 121 의 목록에 'walk'(152) · 'bubble'(153) · 'war' 를 더한다 (shared/characters.js CHARACTER_GAMES 와 같게)
create or replace function public._character_games() returns text[]
language sql immutable as $$
  select array['tank','race','volleyball','survival','defense','charge','finger','village','twelve','card','ace','walk','bubble','war']::text[]
$$;
revoke all on function public._character_games() from public, anon, authenticated;

insert into public.app_settings (key, value) values ('game_open:war', 'false'::jsonb) on conflict (key) do nothing;
