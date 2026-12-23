-- 시아피구 재미 더하기 (games/dodge, 2026-12-23): 3판 2선승 세트제 · 유니폼 색 · 연승전
-- (저스트 캐치 · 빠른 대전은 화면 쪽만 — 서버가 볼 것이 없다)
--
-- 해피코인: 새 지급 종류 없음. 연승전의 한 경기도 리그와 같은 '끝낸 경기 1개' (_grant_sia_coin 'dodge', ref 'run:<dodge_runs.id>')라
--   _coin_play_ok · _coin_min_sec 의 기존 dodge 규칙(진 판 20초 · 이긴 판 minWinSec)이 그대로 걸린다. 세트제 경기도 경기당 1개.
--   유니폼은 꾸미기일 뿐 능력치 · 코인과 무관.
--
-- 표: dodge_profiles + uniform · streak_best · streak_at, dodge_runs + sets · streak, 새 표 dodge_streaks. (더하기만, 지우는 것 없음)
--
--   dodge_league_begin(p_level, p_stage, p_team, p_sets 1|2) → { run, seed }
--                    dodge_league_start 와 같고 p_sets = 2 면 3판 2선승 경기 ('bad sets' = 1 · 2 가 아님).
--                    dodge_league_start(level, stage, team) 는 그대로 남아 단판(p_sets 1)으로 부른다 (열어 둔 옛 화면).
--   dodge_league_finish(p_run, p_won, p_stats) — 3판 2선승 경기의 이김은 시작 뒤 minSeriesWinSec(20초)가 지나고
--                    p_stats.sets = 2 · oppSets ≤ 1 이어야 한다 (아니면 'too fast' · 'bad stats'). 연승전 판은 받지 않는다 ('no run').
--                    p_stats: sec 0~1800 (세트 합), sets · oppSets 0~2 (없어도 됨) 이 더해졌다.
--   dodge_streak_start(p_team) → { streak, wins 0, out [], best, next { run, seed, level, stage, n 1 } }
--                    열려 있던 내 연승전은 끝낸다. 'game closed' · 'bad team' · 'bad character' · 'locked character'
--   dodge_streak_finish(p_run, p_won, p_stats, p_out [이 경기가 끝났을 때 탈락해 있던 내 선수 id, 오래된 순])
--                  → { recorded, reason, won, ended, wins, best, newBest, out [다음 경기에 빠진 채 시작하는 선수], next | null,
--                      gotCoin, siaCoins, streakRank, uniforms }
--                    검사는 리그 단판과 같다 (숫자 범위 · 6시간 · 이김은 minWinSec). 이기면 연승 +1, p_out 의 맨 앞 한 명이 돌아오고
--                    나머지(최대 2명)는 다음 경기에 빠진 채 시작, 다음 상대(next)를 정한다. 지거나 기록하지 못하면 연승전 끝.
--                    상대는 리그 요괴 팀에서 무작위, 단계는 1~2번째 쉬움 · 3~5번째 보통 · 6번째부터 어려움.
--   dodge_forfeit(p_run) — 연승전 판이면 연승전도 끝낸다.
--   dodge_set_uniform(p_id) → { uniform, uniforms }   'bad uniform' (모르는 색) · 'locked uniform'
--   dodge_state() + uniform · uniforms [열린 색] · streakBest · streakRank
-- 유니폼 (서버가 조건을 본다): blue 처음부터 · green 리그 쉬움 우승 · purple 보통 우승 · gold 어려움 우승 ·
--   orange 대전 5승 · pink 대전 20승 · teal 연승전 3연승 · white 연승전 7연승. 관리자는 모두.
-- 랭킹 dodge_ranking + mode 'streak' (연승전 최고 연승, wins 칸 = 최고 연승, 같으면 먼저 — rank_profiles 로 관리자 제외)

-- ---------- 표 ----------

alter table public.dodge_profiles add column if not exists uniform text not null default 'blue';
alter table public.dodge_profiles add column if not exists streak_best int not null default 0 check (streak_best >= 0);
alter table public.dodge_profiles add column if not exists streak_at timestamptz;

create table if not exists public.dodge_streaks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  team text[] not null,
  wins int not null default 0 check (wins >= 0),
  out text[] not null default '{}'::text[],   -- 다음 경기에 빠진 채 시작하는 선수
  run uuid,                                   -- 지금 치르는 경기 (dodge_runs.id)
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists dodge_streaks_user_idx on public.dodge_streaks (user_id) where ended_at is null;
alter table public.dodge_streaks enable row level security;
revoke all on public.dodge_streaks from anon, authenticated;

alter table public.dodge_runs add column if not exists sets int not null default 1 check (sets in (1, 2));   -- 이기는 데 필요한 세트 수
alter table public.dodge_runs add column if not exists streak uuid references public.dodge_streaks(id) on delete cascade;

-- ---------- 상수 · 도우미 ----------

-- 20261208081345 의 값 + minSeriesWinSec (3판 2선승 경기를 이기는 데 드는 가장 짧은 시간: 두 세트)
create or replace function public._dodge_const() returns jsonb language sql immutable as $$
  select '{"stages": 8, "minWinSec": 8, "maxHours": 6, "catNeed": 3, "eloK": 32, "leftWaitSec": 120, "minSeriesWinSec": 20}'::jsonb
$$;
revoke all on function public._dodge_const() from public, anon, authenticated;

-- 결과 숫자 범위 확인 (20261208012054 의 것 + 세트제: sec 은 세 세트 합 1800 까지, sets · oppSets 는 있으면 0~2)
create or replace function public._dodge_stats_ok(p jsonb) returns boolean language plpgsql immutable as $$
declare k text; lim int; v jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  for k, lim in select * from (values ('sec', 1800), ('hits', 200), ('catches', 200), ('specials', 100), ('left', 3), ('oppLeft', 4)) as t(k, lim) loop
    v := p->k;
    if v is null or jsonb_typeof(v) <> 'number' then return false; end if;
    if (v::text)::numeric <> floor((v::text)::numeric) or (v::text)::numeric < 0 or (v::text)::numeric > lim then return false; end if;
  end loop;
  for k, lim in select * from (values ('sets', 2), ('oppSets', 2)) as t(k, lim) loop
    v := p->k;
    if v is null then continue; end if;
    if jsonb_typeof(v) <> 'number' then return false; end if;
    if (v::text)::numeric <> floor((v::text)::numeric) or (v::text)::numeric < 0 or (v::text)::numeric > lim then return false; end if;
  end loop;
  return true;
end $$;
revoke all on function public._dodge_stats_ok(jsonb) from public, anon, authenticated;

-- 유니폼 색 (games/dodge/src/game/data.ts UNIFORMS 와 같게)
create or replace function public._dodge_uniform_ids() returns text[] language sql immutable as $$
  select array['blue','green','purple','gold','orange','pink','teal','white']::text[]
$$;
revoke all on function public._dodge_uniform_ids() from public, anon, authenticated;

-- 이 사람에게 열린 유니폼
create or replace function public._dodge_uniforms(p_user uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare r public.dodge_profiles; adm boolean := public._dodge_is_admin(p_user); o text[] := array['blue']::text[];
begin
  select * into r from public.dodge_profiles where user_id = p_user;
  if adm then return public._dodge_uniform_ids(); end if;
  if r.user_id is null then return o; end if;
  if (public._dodge_lv(r.league, 'easy')->>'champs')::int >= 1 then o := o || 'green'::text; end if;
  if (public._dodge_lv(r.league, 'normal')->>'champs')::int >= 1 then o := o || 'purple'::text; end if;
  if (public._dodge_lv(r.league, 'hard')->>'champs')::int >= 1 then o := o || 'gold'::text; end if;
  if r.pvp_wins >= 5 then o := o || 'orange'::text; end if;
  if r.pvp_wins >= 20 then o := o || 'pink'::text; end if;
  if r.streak_best >= 3 then o := o || 'teal'::text; end if;
  if r.streak_best >= 7 then o := o || 'white'::text; end if;
  return o;
end $$;
revoke all on function public._dodge_uniforms(uuid) from public, anon, authenticated;

-- 연승전 n 번째 경기의 단계
create or replace function public._dodge_streak_level(p_n int) returns text language sql immutable as $$
  select case when p_n <= 2 then 'easy' when p_n <= 5 then 'normal' else 'hard' end
$$;
revoke all on function public._dodge_streak_level(int) from public, anon, authenticated;

-- 연승전의 다음 경기를 만든다 → { run, seed, level, stage, n }
create or replace function public._dodge_streak_next(p_streak uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.dodge_streaks; lv text; st int; sd int; rid uuid;
begin
  select * into s from public.dodge_streaks where id = p_streak for update;
  lv := public._dodge_streak_level(s.wins + 1);
  st := 1 + floor(random() * (public._dodge_const()->>'stages')::int)::int;
  sd := 1 + floor(random() * 2147483646)::int;
  insert into public.dodge_runs (user_id, level, stage, team, seed, streak) values (s.user_id, lv, st, s.team, sd, s.id) returning id into rid;
  update public.dodge_streaks set run = rid where id = s.id;
  return jsonb_build_object('run', rid, 'seed', sd, 'level', lv, 'stage', st, 'n', s.wins + 1);
end $$;
revoke all on function public._dodge_streak_next(uuid) from public, anon, authenticated;

-- ---------- 랭킹 ----------

-- 20261208012054 의 뷰 + 'streak' (연승전 최고 연승). 칸은 그대로 (wins = 최고 연승)
create or replace view public.dodge_ranking as
  select r.mode, r.user_id, r.nickname, r.achieved_at, r.level, r.games, r.rating, r.wins, r.losses, r.top_chars,
    (row_number() over (partition by r.mode order by r.k1 desc, r.k2 asc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.mode))::int as total
  from (
    select 'league'::text as mode, d.user_id, p.nickname, d.best_at as achieved_at, d.best_level as level, d.best_games as games,
      null::int as rating, null::int as wins, null::int as losses, null::text[] as top_chars,
      d.best_level as k1, d.best_games as k2
    from public.dodge_profiles d join public.profiles p on p.id = d.user_id
    where d.best_level >= 2 and not coalesce(p.is_admin, false)
    union all
    select 'pvp'::text, d.user_id, p.nickname, d.pvp_at, null::int, null::int, d.rating, d.pvp_wins, d.pvp_losses,
      array(select e.key from jsonb_each_text(d.char_uses) e order by e.value::int desc, e.key limit 3),
      d.rating, 0
    from public.dodge_profiles d join public.profiles p on p.id = d.user_id
    where d.pvp_wins + d.pvp_losses >= 1 and not coalesce(p.is_admin, false)
    union all
    select 'streak'::text, d.user_id, p.nickname, d.streak_at, null::int, null::int, null::int, d.streak_best, null::int, null::text[],
      d.streak_best, 0
    from public.dodge_profiles d join public.rank_profiles p on p.id = d.user_id
    where d.streak_best >= 1
  ) r;
revoke all on public.dodge_ranking from anon, authenticated;
grant select on public.dodge_ranking to anon, authenticated;

-- ---------- 상태 ----------

create or replace function public.dodge_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dodge_profiles; adm boolean; cat boolean; un text[]; uf text[];
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._dodge_row(me);
  perform public._ensure_wallet(me);
  perform public._dodge_pvp_sweep(me);
  select * into r from public.dodge_profiles where user_id = me;
  adm := public._dodge_is_admin(me);
  cat := public._dodge_owns_cat(me);
  un := public._dodge_unlocked(r.league_wins, adm);
  if cat or adm then un := un || 'cat'::text; end if;
  uf := public._dodge_uniforms(me);
  return jsonb_build_object(
    'unlocked', to_jsonb(un), 'ownedCat', cat, 'league', public._dodge_league_all(r.league),
    'leagueWins', r.league_wins, 'rating', r.rating, 'pvpWins', r.pvp_wins, 'pvpLosses', r.pvp_losses,
    'bestLevel', r.best_level, 'bestGames', r.best_games,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0), 'isAdmin', adm,
    'pvpRank', (select place from public.dodge_ranking where user_id = me and mode = 'pvp'),
    'leagueRank', (select place from public.dodge_ranking where user_id = me and mode = 'league'),
    'uniform', case when r.uniform = any(uf) then r.uniform else 'blue' end, 'uniforms', to_jsonb(uf),
    'streakBest', r.streak_best,
    'streakRank', (select place from public.dodge_ranking where user_id = me and mode = 'streak'));
end $$;
revoke all on function public.dodge_state() from public, anon;
grant execute on function public.dodge_state() to authenticated;

create or replace function public.dodge_set_uniform(p_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); uf text[];
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_id is null or not (p_id = any(public._dodge_uniform_ids())) then raise exception 'bad uniform'; end if;
  perform public._dodge_row(me);
  perform 1 from public.dodge_profiles where user_id = me for update;
  uf := public._dodge_uniforms(me);
  if not (p_id = any(uf)) then raise exception 'locked uniform'; end if;
  update public.dodge_profiles set uniform = p_id, updated_at = now() where user_id = me;
  return jsonb_build_object('uniform', p_id, 'uniforms', to_jsonb(uf));
end $$;
revoke all on function public.dodge_set_uniform(text) from public, anon;
grant execute on function public.dodge_set_uniform(text) to authenticated;

-- ---------- 리그 ----------

-- 20261208012054 의 dodge_league_start 와 같은 몸통 + p_sets (1 = 단판, 2 = 3판 2선승)
create or replace function public.dodge_league_begin(p_level text, p_stage int, p_team text[], p_sets int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dodge_profiles; adm boolean; lv jsonb; cl int; gm int; rid uuid; sd int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._require_open('dodge');
  if p_level is null or public._dodge_level_no(p_level) is null then raise exception 'bad level'; end if;
  if p_stage is null or p_stage < 1 or p_stage > (public._dodge_const()->>'stages')::int then raise exception 'bad stage'; end if;
  if p_sets is null or p_sets not in (1, 2) then raise exception 'bad sets'; end if;
  perform public._dodge_row(me);
  select * into r from public.dodge_profiles where user_id = me for update;
  adm := public._dodge_is_admin(me);
  lv := public._dodge_lv(r.league, p_level);
  cl := (lv->>'cleared')::int;
  if not adm and p_stage > cl + 1 then raise exception 'locked stage'; end if;
  perform public._dodge_check_team(me, p_team, adm, r.league_wins);
  -- 우승한 단계를 1판부터 다시 → 새 도전 (이긴 팀 · 경기 수 0 부터, 우승 횟수는 그대로)
  if p_stage = 1 and cl >= 8 then
    lv := jsonb_set(jsonb_set(lv, '{cleared}', '0'::jsonb), '{games}', '0'::jsonb);
  end if;
  gm := (lv->>'games')::int;
  lv := jsonb_set(lv, '{games}', to_jsonb(gm + 1));
  update public.dodge_profiles set league = public._dodge_league_all(r.league) || jsonb_build_object(p_level, lv), updated_at = now()
    where user_id = me;
  -- 끝을 보내지 않고 6시간이 지난 판은 진 것으로 닫는다 (연승전 판이면 그 연승전도)
  update public.dodge_streaks set ended_at = now()
    where user_id = me and ended_at is null and run in (select id from public.dodge_runs
      where user_id = me and finished_at is null and started_at < now() - make_interval(hours => (public._dodge_const()->>'maxHours')::int));
  update public.dodge_runs set finished_at = now(), won = false
    where user_id = me and finished_at is null and started_at < now() - make_interval(hours => (public._dodge_const()->>'maxHours')::int);
  sd := 1 + floor(random() * 2147483646)::int;
  insert into public.dodge_runs (user_id, level, stage, team, seed, sets) values (me, p_level, p_stage, p_team, sd, p_sets) returning id into rid;
  return jsonb_build_object('run', rid, 'seed', sd);
end $$;
revoke all on function public.dodge_league_begin(text, int, text[], int) from public, anon;
grant execute on function public.dodge_league_begin(text, int, text[], int) to authenticated;

-- 열어 둔 옛 화면이 부르는 이름: 단판으로
create or replace function public.dodge_league_start(p_level text, p_stage int, p_team text[]) returns jsonb
language sql security definer set search_path = public as $$
  select public.dodge_league_begin(p_level, p_stage, p_team, 1)
$$;
revoke all on function public.dodge_league_start(text, int, text[]) from public, anon;
grant execute on function public.dodge_league_start(text, int, text[]) to authenticated;

-- 20261208012054 의 것 + 세트제 검사 · 연승전 판 거절
create or replace function public.dodge_league_finish(p_run uuid, p_won boolean, p_stats jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); k jsonb := public._dodge_const(); r public.dodge_profiles; ru public.dodge_runs; lv jsonb;
  reason text; cl0 int; cl int; champ boolean := false; unlock text; got boolean := false; wins int; lno int; better boolean;
  bl int; bg int; age numeric;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._dodge_row(me);
  select * into r from public.dodge_profiles where user_id = me for update;   -- 같은 사람의 끝은 하나씩
  select * into ru from public.dodge_runs where id = p_run and user_id = me for update;
  if ru.id is null or ru.streak is not null then raise exception 'no run'; end if;   -- 연승전 판은 dodge_streak_finish 로
  lv := public._dodge_lv(r.league, ru.level);
  cl0 := (lv->>'cleared')::int; cl := cl0;
  if ru.finished_at is not null then
    reason := 'done';
  else
    age := extract(epoch from (now() - ru.started_at));
    if p_won is null or not public._dodge_stats_ok(p_stats) then reason := 'bad stats';
    elsif age > (k->>'maxHours')::int * 3600 then reason := 'too old';
    elsif p_won and age < (case when ru.sets = 2 then (k->>'minSeriesWinSec')::int else (k->>'minWinSec')::int end) then reason := 'too fast';
    -- 3판 2선승 경기의 이김: 내가 2세트, 상대는 많아야 1세트
    elsif p_won and ru.sets = 2 and (coalesce((p_stats->>'sets')::int, 0) <> 2 or coalesce((p_stats->>'oppSets')::int, 0) > 1) then reason := 'bad stats';
    end if;
  end if;

  if reason is null then
    update public.dodge_runs set finished_at = now(), won = p_won, stats = p_stats where id = ru.id;
    wins := r.league_wins;
    if p_won then
      wins := wins + 1;
      if ru.stage = cl0 + 1 then cl := ru.stage; end if;
      champ := ru.stage = (k->>'stages')::int and cl0 = ru.stage - 1;   -- 이번 도전에서 7팀을 이긴 뒤 결승을 이겼을 때만
      lv := jsonb_set(jsonb_set(lv, '{cleared}', to_jsonb(cl)), '{champs}', to_jsonb((lv->>'champs')::int + case when champ then 1 else 0 end));
      if wins between 1 and array_length(public._dodge_extra(), 1) then unlock := (public._dodge_extra())[wins]; end if;
      bl := r.best_level; bg := r.best_games;
      lno := public._dodge_level_no(ru.level);
      better := champ and lno >= 2 and (r.best_level is null or lno > r.best_level
        or (lno = r.best_level and (lv->>'games')::int < r.best_games));
      if better then bl := lno; bg := (lv->>'games')::int; end if;
      update public.dodge_profiles set league = public._dodge_league_all(r.league) || jsonb_build_object(ru.level, lv),
        league_wins = wins, best_level = bl, best_games = bg, best_at = case when better then now() else best_at end, updated_at = now()
        where user_id = me;
    end if;
    got := public._grant_sia_coin(me, 'dodge', 'run:' || ru.id::text);
  elsif reason <> 'done' then
    -- 기록하지 않아도 판은 닫는다
    update public.dodge_runs set finished_at = now(), won = false, stats = p_stats where id = ru.id;
  end if;

  select * into r from public.dodge_profiles where user_id = me;
  return jsonb_build_object('recorded', reason is null, 'reason', reason, 'won', coalesce(p_won, false) and reason is null,
    'level', ru.level, 'stage', ru.stage, 'cleared', (public._dodge_lv(r.league, ru.level)->>'cleared')::int,
    'champion', champ, 'newUnlock', unlock, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'leagueWins', r.league_wins, 'leagueRank', (select place from public.dodge_ranking where user_id = me and mode = 'league'),
    'bestLevel', r.best_level, 'bestGames', r.best_games, 'uniforms', to_jsonb(public._dodge_uniforms(me)));
end $$;
revoke all on function public.dodge_league_finish(uuid, boolean, jsonb) from public, anon;
grant execute on function public.dodge_league_finish(uuid, boolean, jsonb) to authenticated;

-- 20261208012054 의 것 + 연승전 판이면 연승전도 끝낸다
create or replace function public.dodge_forfeit(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if not exists (select 1 from public.dodge_runs where id = p_run and user_id = me) then raise exception 'no run'; end if;
  update public.dodge_streaks set ended_at = now() where user_id = me and ended_at is null and run = p_run;
  update public.dodge_runs set finished_at = now(), won = false where id = p_run and user_id = me and finished_at is null;
  return jsonb_build_object('recorded', true);
end $$;
revoke all on function public.dodge_forfeit(uuid) from public, anon;
grant execute on function public.dodge_forfeit(uuid) to authenticated;

-- ---------- 연승전 ----------

create or replace function public.dodge_streak_start(p_team text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dodge_profiles; adm boolean; sid uuid;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._require_open('dodge');
  perform public._dodge_row(me);
  select * into r from public.dodge_profiles where user_id = me for update;
  adm := public._dodge_is_admin(me);
  perform public._dodge_check_team(me, p_team, adm, r.league_wins);
  -- 열려 있던 연승전과 그 판은 끝낸다 (진 것으로, 코인 없음)
  update public.dodge_runs set finished_at = now(), won = false
    where user_id = me and finished_at is null and streak in (select id from public.dodge_streaks where user_id = me and ended_at is null);
  update public.dodge_streaks set ended_at = now() where user_id = me and ended_at is null;
  insert into public.dodge_streaks (user_id, team) values (me, p_team) returning id into sid;
  return jsonb_build_object('streak', sid, 'wins', 0, 'out', '[]'::jsonb, 'best', r.streak_best, 'next', public._dodge_streak_next(sid));
end $$;
revoke all on function public.dodge_streak_start(text[]) from public, anon;
grant execute on function public.dodge_streak_start(text[]) to authenticated;

create or replace function public.dodge_streak_finish(p_run uuid, p_won boolean, p_stats jsonb, p_out text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); k jsonb := public._dodge_const(); r public.dodge_profiles; ru public.dodge_runs; s public.dodge_streaks;
  reason text; age numeric; got boolean := false; nxt jsonb; o text[] := coalesce(p_out, '{}'::text[]); nb boolean := false; ended boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._dodge_row(me);
  select * into r from public.dodge_profiles where user_id = me for update;   -- 같은 사람의 끝은 하나씩
  select * into ru from public.dodge_runs where id = p_run and user_id = me for update;
  if ru.id is null or ru.streak is null then raise exception 'no run'; end if;
  select * into s from public.dodge_streaks where id = ru.streak and user_id = me for update;
  if s.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null or s.ended_at is not null or s.run is distinct from ru.id then
    reason := 'done';
  else
    age := extract(epoch from (now() - ru.started_at));
    if p_won is null or not public._dodge_stats_ok(p_stats) then reason := 'bad stats';
    elsif age > (k->>'maxHours')::int * 3600 then reason := 'too old';
    elsif p_won and age < (k->>'minWinSec')::int then reason := 'too fast';
    -- 탈락 명단: 내 팀 선수만 · 겹치지 않게 · 빠진 채 시작한 선수는 그대로 탈락 · 이겼다면 많아야 3명 (4명이면 진 경기)
    elsif p_won and (array_position(o, null) is not null or coalesce(array_length(o, 1), 0) > 3
        or (select count(distinct x) from unnest(o) x) <> coalesce(array_length(o, 1), 0)
        or not (o <@ s.team) or not (s.out <@ o)) then reason := 'bad stats';
    end if;
  end if;

  if reason is null then
    update public.dodge_runs set finished_at = now(), won = p_won, stats = p_stats where id = ru.id;
    if p_won then
      -- 맨 앞(가장 오래 빠져 있던) 한 명이 돌아온다
      update public.dodge_streaks set wins = wins + 1, out = coalesce(o[2:], '{}'::text[]) where id = s.id;
      nb := s.wins + 1 > r.streak_best;
      if nb then
        update public.dodge_profiles set streak_best = s.wins + 1, streak_at = now(), updated_at = now() where user_id = me;
      end if;
    else
      update public.dodge_streaks set ended_at = now() where id = s.id;
    end if;
    -- 리그와 같은 규칙: 끝낸 경기 1개 (ref 'run:<id>' — 시간 · 간격 · 하루 한도는 _grant_sia_coin 이 본다)
    got := public._grant_sia_coin(me, 'dodge', 'run:' || ru.id::text);
    if p_won then nxt := public._dodge_streak_next(s.id); end if;
  elsif reason <> 'done' then
    -- 기록하지 않은 판: 닫고 연승전도 끝낸다
    update public.dodge_runs set finished_at = now(), won = false, stats = p_stats where id = ru.id;
    update public.dodge_streaks set ended_at = now() where id = s.id;
  end if;

  select * into r from public.dodge_profiles where user_id = me;
  select * into s from public.dodge_streaks where id = s.id;
  ended := s.ended_at is not null;
  return jsonb_build_object('recorded', reason is null, 'reason', reason, 'won', coalesce(p_won, false) and reason is null,
    'ended', ended, 'wins', s.wins, 'best', r.streak_best, 'newBest', nb, 'out', to_jsonb(s.out), 'next', nxt,
    'gotCoin', got, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'streakRank', (select place from public.dodge_ranking where user_id = me and mode = 'streak'),
    'uniforms', to_jsonb(public._dodge_uniforms(me)));
end $$;
revoke all on function public.dodge_streak_finish(uuid, boolean, jsonb, text[]) from public, anon;
grant execute on function public.dodge_streak_finish(uuid, boolean, jsonb, text[]) to authenticated;
