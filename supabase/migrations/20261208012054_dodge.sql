-- 시아피구 (games/dodge): 십이지 친구 4명(내야 3 + 외야 1)으로 팀을 짜서 요괴 팀과 피구 · 필살슛 · 1:1 대전 · 가로본능
--
-- 판은 기기에서 돌아간다. 서버는 진행 · 기록 · 랭킹 · 해피코인만 맡고, 결과는 다시 돌려 보지 않고 숫자 범위만 본다
-- (친목용 사이트라 조작 방지는 가볍게 — 주인 결정. Edge Function 없음).
--
--   dodge_state()  → { unlocked: [캐릭터 id], ownedCat, league: { easy|normal|hard: { cleared 0~8, champs, games } },
--                      leagueWins, rating, pvpWins, pvpLosses, bestLevel(1~3 | null), bestGames(| null), siaCoins, isAdmin,
--                      pvpRank(| null), leagueRank(| null) }
--                    처음 부르면 프로필 줄을 만든다. 오래된 '나감' 대전 보고도 이때 정리한다.
--   dodge_league_start(p_level 'easy'|'normal'|'hard', p_stage 1~8, p_team [4명]) → { run, seed }
--                    'game closed' · 'bad level' · 'bad stage' · 'locked stage' (n > 깬 판 + 1) · 'bad team' (서로 다른 4명이 아님) ·
--                    'bad character' (모르는 id) · 'locked character' (이 게임 규칙으로 안 열린 띠 · 안 산 고양이)
--                    세 단계 모두 처음부터 열림. 우승(8판 깸)한 단계를 1판부터 다시 하면 그 단계의 games 를 0 으로 (새 도전).
--                    시작한 경기는 끝내지 않아도 games 에 센다.
--   dodge_league_finish(p_run, p_won, p_stats) → { recorded, reason('done'|'too fast'|'too old'|'bad stats'|null), won, level, stage,
--                    cleared, champion, newUnlock, gotCoin, siaCoins, leagueWins, leagueRank, bestLevel, bestGames }
--                    p_stats = { sec 0~900, hits 0~200, catches 0~200, specials 0~100, left 0~3, oppLeft 0~4 } (모두 정수)
--                    이김은 시작하고 20초가 지나야 (아니면 'too fast'), 6시간 안 (아니면 'too old'). 기록하지 않은 경우도 판은 닫는다.
--                    이기면 leagueWins +1 (전체 단계 합), 다음 판이면 cleared = stage, 8판을 이기면 우승(champs +1)이고
--                    보통 · 어려움 우승은 최고 기록(높은 단계 → 그 도전에서 적은 경기 수 → 먼저) 후보.
--                    기록된 경기(이김 · 짐)마다 해피코인 1개 (_grant_sia_coin 'dodge', ref 'run:<id>', 15초 · 하루 100개 제한 그대로).
--   dodge_forfeit(p_run) → { recorded: true }   (나가기 — 안 끝난 판을 진 것으로 닫는다, 코인 없음)
--   dodge_pvp_report(p_room, p_match, p_host, p_guest, p_winner, p_reason 'normal'|'forfeit'|'left', p_score, p_team)
--                  → { status 'waiting'|'done'|'void', rating, delta(내 점수 변화, 끝나지 않았으면 0), wins, losses }
--                    두 사람이 각자 보고한다. 둘 다 같은 승자 → done (Elo K 32, 최소 1점, 해피코인 각 1개 ref 'pvp:<room>:<match>'),
--                    다르면 void. 혼자 보고는 두 기기가 모두 dodge_pvp_begin 을 부른 경기만: 'forfeit'(진 사람이 항복) → 바로 done,
--                    'left'(상대가 30초 끊김) · 'normal'(상대가 보고 전에 나감) → 120초 지나도 혼자면 done
--                    (dodge_state · dodge_pvp_settle 에서 늦게 정리). 같은 사람의 두 번째 보고는 지금 상태만 돌려준다.
--   dodge_pvp_begin(p_room, p_match, p_host, p_guest) → { ok }   (경기 시작 알림, 두 기기가 각자)
--   dodge_pvp_settle() → { settled }   (내 오래된 혼자 보고를 정리)
--   잠금 순서는 언제나 두 사람 프로필 줄(user_id 순) → 경기 줄. 정리 한 건은 하위 트랜잭션이라 겹치면 건너뛰고 다음에 다시.
-- 캐릭터: 쥐 · 소 · 호랑이 · 토끼 · 용 · 뱀은 처음부터, 리그 승리 수(leagueWins) 1~6 마다 말 · 양 · 원숭이 · 닭 · 개 · 돼지.
--   고양이: 리그 3승이면 buy_character('dodge', 'cat') (_cat_progress_dodge). 관리자는 모든 판 · 캐릭터가 열려 있다.
-- 랭킹 dodge_ranking (관리자는 빠진다): mode 'league' = 보통 · 어려움 우승 (높은 단계 → 적은 경기 수 → 먼저),
--   'pvp' = 1:1 대전 점수 (높은 점수 → 먼저).

-- ---------- 표 ----------

create table if not exists public.dodge_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  league jsonb not null default '{}'::jsonb,        -- { easy|normal|hard: { cleared, champs, games } }
  league_wins int not null default 0 check (league_wins >= 0),
  rating int not null default 1000,
  pvp_wins int not null default 0 check (pvp_wins >= 0),
  pvp_losses int not null default 0 check (pvp_losses >= 0),
  char_uses jsonb not null default '{}'::jsonb,     -- 캐릭터 id → 1:1 대전에서 쓴 경기 수
  best_level int check (best_level between 1 and 3),
  best_games int check (best_games >= 0),
  best_at timestamptz,
  pvp_at timestamptz,                               -- 마지막으로 대전 점수가 바뀐 때 (대전 랭킹 날짜 · 같은 점수면 먼저)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.dodge_profiles enable row level security;
revoke all on public.dodge_profiles from anon, authenticated;

create table if not exists public.dodge_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  level text not null check (level in ('easy', 'normal', 'hard')),
  stage int not null check (stage between 1 and 8),
  team text[] not null,
  seed int not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  won boolean,
  stats jsonb
);
create index if not exists dodge_runs_user_idx on public.dodge_runs (user_id, started_at desc);
alter table public.dodge_runs enable row level security;
revoke all on public.dodge_runs from anon, authenticated;

create table if not exists public.dodge_pvp (
  room text not null,
  match int not null,
  host uuid not null references public.profiles(id) on delete cascade,
  guest uuid not null references public.profiles(id) on delete cascade,
  begun_host boolean not null default false,   -- 경기 시작을 알렸나 (dodge_pvp_begin). 둘 다 알린 경기만 한쪽 보고로 끝낸다
  begun_guest boolean not null default false,
  report_host jsonb,     -- { winner, reason, score, team, at }
  report_guest jsonb,
  status text not null default 'waiting' check (status in ('waiting', 'done', 'void')),
  winner uuid,
  delta int,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  primary key (room, match, host, guest),
  check (host <> guest)
);
create index if not exists dodge_pvp_host_idx on public.dodge_pvp (host) where status = 'waiting';
create index if not exists dodge_pvp_guest_idx on public.dodge_pvp (guest) where status = 'waiting';
alter table public.dodge_pvp enable row level security;
revoke all on public.dodge_pvp from anon, authenticated;

-- ---------- 상수 · 도우미 ----------

-- games/dodge 의 화면 쪽 값과 같게 둔다
create or replace function public._dodge_const() returns jsonb language sql immutable as $$
  select '{"stages": 8, "minWinSec": 20, "maxHours": 6, "catNeed": 3, "eloK": 32, "leftWaitSec": 120}'::jsonb
$$;
revoke all on function public._dodge_const() from public, anon, authenticated;

create or replace function public._dodge_level_no(p_level text) returns int language sql immutable as $$
  select case p_level when 'easy' then 1 when 'normal' then 2 when 'hard' then 3 end
$$;
revoke all on function public._dodge_level_no(text) from public, anon, authenticated;

-- 처음부터 열린 띠 6 + 리그 승리 수로 열리는 띠 6 (1승 말 … 6승 돼지)
create or replace function public._dodge_base() returns text[] language sql immutable as $$
  select array['rat','ox','tiger','rabbit','dragon','snake']::text[]
$$;
revoke all on function public._dodge_base() from public, anon, authenticated;
create or replace function public._dodge_extra() returns text[] language sql immutable as $$
  select array['horse','sheep','monkey','rooster','dog','pig']::text[]
$$;
revoke all on function public._dodge_extra() from public, anon, authenticated;

-- 쓸 수 있는 십이지 (관리자는 모두)
create or replace function public._dodge_unlocked(p_wins int, p_admin boolean) returns text[] language sql immutable as $$
  select public._dodge_base() || coalesce((select array_agg(z order by i) from unnest(public._dodge_extra()) with ordinality as u(z, i)
    where p_admin or i <= p_wins), '{}'::text[])
$$;
revoke all on function public._dodge_unlocked(int, boolean) from public, anon, authenticated;

-- 한 단계의 진행 (빈 칸은 0)
create or replace function public._dodge_lv(p_league jsonb, p_level text) returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'cleared', coalesce((p_league->p_level->>'cleared')::int, 0),
    'champs', coalesce((p_league->p_level->>'champs')::int, 0),
    'games', coalesce((p_league->p_level->>'games')::int, 0))
$$;
revoke all on function public._dodge_lv(jsonb, text) from public, anon, authenticated;

create or replace function public._dodge_league_all(p_league jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('easy', public._dodge_lv(p_league, 'easy'), 'normal', public._dodge_lv(p_league, 'normal'),
    'hard', public._dodge_lv(p_league, 'hard'))
$$;
revoke all on function public._dodge_league_all(jsonb) from public, anon, authenticated;

create or replace function public._dodge_is_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = p_user), false)
$$;
revoke all on function public._dodge_is_admin(uuid) from public, anon, authenticated;

create or replace function public._dodge_row(p_user uuid) returns public.dodge_profiles
language plpgsql security definer set search_path = public as $$
declare r public.dodge_profiles;
begin
  insert into public.dodge_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into r from public.dodge_profiles where user_id = p_user;
  return r;
end $$;
revoke all on function public._dodge_row(uuid) from public, anon, authenticated;

create or replace function public._dodge_owns_cat(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.owned_characters where user_id = p_user and game = 'dodge' and character_id = 'cat')
$$;
revoke all on function public._dodge_owns_cat(uuid) from public, anon, authenticated;

-- 결과 숫자 범위 확인 (모두 정수, 범위 안)
create or replace function public._dodge_stats_ok(p jsonb) returns boolean language plpgsql immutable as $$
declare k text; lim int; v jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  for k, lim in select * from (values ('sec', 900), ('hits', 200), ('catches', 200), ('specials', 100), ('left', 3), ('oppLeft', 4)) as t(k, lim) loop
    v := p->k;
    if v is null or jsonb_typeof(v) <> 'number' then return false; end if;
    if (v::text)::numeric <> floor((v::text)::numeric) or (v::text)::numeric < 0 or (v::text)::numeric > lim then return false; end if;
  end loop;
  return true;
end $$;
revoke all on function public._dodge_stats_ok(jsonb) from public, anon, authenticated;

-- 팀 확인: 서로 다른 4명 ('bad team'), 아는 id ('bad character'), 열린 캐릭터 ('locked character')
create or replace function public._dodge_check_team(p_user uuid, p_team text[], p_admin boolean, p_wins int) returns void
language plpgsql stable security definer set search_path = public as $$
declare c text;
begin
  if p_team is null or array_length(p_team, 1) is distinct from 4 or array_position(p_team, null) is not null
     or (select count(distinct x) from unnest(p_team) x) <> 4 then
    raise exception 'bad team';
  end if;
  foreach c in array p_team loop
    if not (c = any(public._character_ids())) then raise exception 'bad character'; end if;
    if p_admin then continue; end if;
    -- 고양이(값이 있는 캐릭터)는 071 의 _check_character 가 산 것인지 본다. 십이지 잠금은 이 게임 규칙
    perform public._check_character(p_user, c, 'dodge');
    if c = any(public._dodge_extra()) and not (c = any(public._dodge_unlocked(p_wins, false))) then
      raise exception 'locked character';
    end if;
  end loop;
end $$;
revoke all on function public._dodge_check_team(uuid, text[], boolean, int) from public, anon, authenticated;

-- ---------- 랭킹 ----------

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
  ) r;
revoke all on public.dodge_ranking from anon, authenticated;
grant select on public.dodge_ranking to anon, authenticated;

-- ---------- 1:1 대전 정리 ----------

-- 한 경기 줄을 끝낼 수 있으면 끝낸다 (줄을 잠근다). 끝냈으면 true
create or replace function public._dodge_pvp_try(p_room text, p_match int, p_host uuid, p_guest uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  m public.dodge_pvp; w uuid; l uuid; rw int; rl int; d int; k jsonb := public._dodge_const();
  rep jsonb; who uuid; c text; ref text := 'pvp:' || p_room || ':' || p_match::text;
begin
  -- 잠그는 순서: 두 사람 줄 (user_id 순) → 경기 줄. 모든 경로가 같은 순서라 서로 기다리다 멈추지 않는다
  perform public._dodge_row(p_host);
  perform public._dodge_row(p_guest);
  perform 1 from public.dodge_profiles where user_id in (p_host, p_guest) order by user_id for update;
  select * into m from public.dodge_pvp where room = p_room and match = p_match and host = p_host and guest = p_guest for update;
  if m.room is null or m.status <> 'waiting' then return false; end if;
  if m.report_host is not null and m.report_guest is not null then
    if (m.report_host->>'winner') is distinct from (m.report_guest->>'winner') then
      update public.dodge_pvp set status = 'void', settled_at = now() where room = p_room and match = p_match and host = p_host and guest = p_guest;
      return true;
    end if;
    w := (m.report_host->>'winner')::uuid;
  else
    -- 한쪽 보고만 있으면: 두 기기가 모두 시작을 알린 경기만 (지어낸 경기로 남의 점수를 깎지 못하게)
    rep := coalesce(m.report_host, m.report_guest);
    if rep is null or not (m.begun_host and m.begun_guest) then return false; end if;
    if rep->>'reason' = 'forfeit' then
      w := (rep->>'winner')::uuid;
    elsif (rep->>'at')::timestamptz <= now() - make_interval(secs => (k->>'leftWaitSec')::int) then
      -- 'left' 와 'normal' (상대가 결과를 보내기 전에 나감) 모두 첫 보고 뒤 기다린 다음 보낸 쪽 결과로
      -- (킥오프 시각 기준이면 2분 넘게 걸린 경기는 두 번째 보고를 기다리지 않고 바로 정산돼 맞춰 보기가 사라진다)
      w := (rep->>'winner')::uuid;
    else
      return false;
    end if;
  end if;
  l := case when w = m.host then m.guest else m.host end;
  select rating into rw from public.dodge_profiles where user_id = w;
  select rating into rl from public.dodge_profiles where user_id = l;
  d := greatest(1, round((k->>'eloK')::int * (1 - 1 / (1 + power(10::numeric, (rl - rw)::numeric / 400))))::int);
  update public.dodge_profiles set rating = rating + d, pvp_wins = pvp_wins + 1, pvp_at = now(), updated_at = now() where user_id = w;
  update public.dodge_profiles set rating = rating - d, pvp_losses = pvp_losses + 1, pvp_at = now(), updated_at = now() where user_id = l;
  -- 보고에 적힌 팀을 쓴 횟수에 더한다
  foreach who in array array[m.host, m.guest] loop
    rep := case when who = m.host then m.report_host else m.report_guest end;
    if rep is null or jsonb_typeof(rep->'team') <> 'array' then continue; end if;
    for c in select distinct x from jsonb_array_elements_text(rep->'team') x loop
      update public.dodge_profiles set char_uses = jsonb_set(char_uses, array[c], to_jsonb(coalesce((char_uses->>c)::int, 0) + 1))
        where user_id = who;
    end loop;
  end loop;
  update public.dodge_pvp set status = 'done', winner = w, delta = d, settled_at = now()
    where room = p_room and match = p_match and host = p_host and guest = p_guest;
  perform public._grant_sia_coin(m.host, 'dodge', ref);
  perform public._grant_sia_coin(m.guest, 'dodge', ref);
  return true;
end $$;
revoke all on function public._dodge_pvp_try(text, int, uuid, uuid) from public, anon, authenticated;

-- 내 오래된 '나감' 보고 정리 → 끝낸 수
create or replace function public._dodge_pvp_sweep(p_user uuid) returns int
language plpgsql security definer set search_path = public as $$
declare m record; n int := 0;
begin
  -- 하루가 지나도 정산되지 않은 경기(무승부 · 한쪽만 시작을 알림 · 둘 다 보고 전에 꺼짐)는 무효로 닫는다 — 매번 다시 잠그지 않게
  update public.dodge_pvp set status = 'void', settled_at = now()
    where (host = p_user or guest = p_user) and status = 'waiting' and created_at <= now() - interval '1 day';
  for m in select room, match, host, guest from public.dodge_pvp
    where (host = p_user or guest = p_user) and status = 'waiting'
      and coalesce(report_host->>'at', report_guest->>'at')::timestamptz
          <= now() - make_interval(secs => (public._dodge_const()->>'leftWaitSec')::int)
  loop
    begin
      if public._dodge_pvp_try(m.room, m.match, m.host, m.guest) then n := n + 1; end if;
    exception when deadlock_detected or lock_not_available then
      null;   -- 다른 정리와 겹침 — 다음에 다시
    end;
  end loop;
  return n;
end $$;
revoke all on function public._dodge_pvp_sweep(uuid) from public, anon, authenticated;

-- ---------- 상태 ----------

create or replace function public.dodge_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dodge_profiles; adm boolean; cat boolean; un text[];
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
  return jsonb_build_object(
    'unlocked', to_jsonb(un), 'ownedCat', cat, 'league', public._dodge_league_all(r.league),
    'leagueWins', r.league_wins, 'rating', r.rating, 'pvpWins', r.pvp_wins, 'pvpLosses', r.pvp_losses,
    'bestLevel', r.best_level, 'bestGames', r.best_games,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0), 'isAdmin', adm,
    'pvpRank', (select place from public.dodge_ranking where user_id = me and mode = 'pvp'),
    'leagueRank', (select place from public.dodge_ranking where user_id = me and mode = 'league'));
end $$;
revoke all on function public.dodge_state() from public, anon;
grant execute on function public.dodge_state() to authenticated;

-- ---------- 리그 ----------

create or replace function public.dodge_league_start(p_level text, p_stage int, p_team text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dodge_profiles; adm boolean; lv jsonb; cl int; gm int; rid uuid; sd int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._require_open('dodge');
  if p_level is null or public._dodge_level_no(p_level) is null then raise exception 'bad level'; end if;
  if p_stage is null or p_stage < 1 or p_stage > (public._dodge_const()->>'stages')::int then raise exception 'bad stage'; end if;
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
  -- 끝을 보내지 않고 6시간이 지난 판은 진 것으로 닫는다
  update public.dodge_runs set finished_at = now(), won = false
    where user_id = me and finished_at is null and started_at < now() - make_interval(hours => (public._dodge_const()->>'maxHours')::int);
  sd := 1 + floor(random() * 2147483646)::int;
  insert into public.dodge_runs (user_id, level, stage, team, seed) values (me, p_level, p_stage, p_team, sd) returning id into rid;
  return jsonb_build_object('run', rid, 'seed', sd);
end $$;
revoke all on function public.dodge_league_start(text, int, text[]) from public, anon;
grant execute on function public.dodge_league_start(text, int, text[]) to authenticated;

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
  if ru.id is null then raise exception 'no run'; end if;
  lv := public._dodge_lv(r.league, ru.level);
  cl0 := (lv->>'cleared')::int; cl := cl0;
  if ru.finished_at is not null then
    reason := 'done';
  else
    age := extract(epoch from (now() - ru.started_at));
    if p_won is null or not public._dodge_stats_ok(p_stats) then reason := 'bad stats';
    elsif age > (k->>'maxHours')::int * 3600 then reason := 'too old';
    elsif p_won and age < (k->>'minWinSec')::int then reason := 'too fast';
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
    'bestLevel', r.best_level, 'bestGames', r.best_games);
end $$;
revoke all on function public.dodge_league_finish(uuid, boolean, jsonb) from public, anon;
grant execute on function public.dodge_league_finish(uuid, boolean, jsonb) to authenticated;

create or replace function public.dodge_forfeit(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if not exists (select 1 from public.dodge_runs where id = p_run and user_id = me) then raise exception 'no run'; end if;
  update public.dodge_runs set finished_at = now(), won = false where id = p_run and user_id = me and finished_at is null;
  return jsonb_build_object('recorded', true);
end $$;
revoke all on function public.dodge_forfeit(uuid) from public, anon;
grant execute on function public.dodge_forfeit(uuid) to authenticated;

-- ---------- 1:1 대전 ----------

-- 경기 시작 알림: 두 기기가 시작할 때 한 번씩 부른다
create or replace function public.dodge_pvp_begin(p_room text, p_match int, p_host uuid, p_guest uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._require_open('dodge');
  if p_room is null or length(p_room) > 100 or p_match is null or p_host is null or p_guest is null or p_host = p_guest
     or me not in (p_host, p_guest) then
    raise exception 'bad match';
  end if;
  if (select count(*) from public.profiles where id in (p_host, p_guest)) <> 2 then raise exception 'bad match'; end if;
  insert into public.dodge_pvp (room, match, host, guest) values (p_room, p_match, p_host, p_guest) on conflict do nothing;
  if me = p_host then
    update public.dodge_pvp set begun_host = true where room = p_room and match = p_match and host = p_host and guest = p_guest and status = 'waiting';
  else
    update public.dodge_pvp set begun_guest = true where room = p_room and match = p_match and host = p_host and guest = p_guest and status = 'waiting';
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.dodge_pvp_begin(text, int, uuid, uuid) from public, anon;
grant execute on function public.dodge_pvp_begin(text, int, uuid, uuid) to authenticated;

create or replace function public.dodge_pvp_report(p_room text, p_match int, p_host uuid, p_guest uuid, p_winner uuid,
  p_reason text, p_score jsonb, p_team text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m public.dodge_pvp; other uuid; col text; r public.dodge_profiles; d int := 0;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- _require_open 은 begin 에만: 경기 도중 게임이 닫혀도 이미 시작한 경기의 결과는 받는다
  if p_room is null or length(p_room) > 100 or p_match is null or p_host is null or p_guest is null or p_host = p_guest
     or me not in (p_host, p_guest) then
    raise exception 'bad match';
  end if;
  if (select count(*) from public.profiles where id in (p_host, p_guest)) <> 2 then raise exception 'bad match'; end if;
  other := case when me = p_host then p_guest else p_host end;
  if p_winner is null or p_winner not in (p_host, p_guest) then raise exception 'bad winner'; end if;
  if p_reason is null or p_reason not in ('normal', 'forfeit', 'left') then raise exception 'bad reason'; end if;
  if (p_reason = 'forfeit' and p_winner <> other) or (p_reason = 'left' and p_winner <> me) then raise exception 'bad winner'; end if;
  if p_team is null or array_length(p_team, 1) is distinct from 4 or array_position(p_team, null) is not null
     or (select count(distinct x) from unnest(p_team) x) <> 4
     or exists (select 1 from unnest(p_team) x where not (x = any(public._character_ids()))) then
    raise exception 'bad team';
  end if;
  perform public._dodge_row(me);
  col := case when me = p_host then 'host' else 'guest' end;

  insert into public.dodge_pvp (room, match, host, guest) values (p_room, p_match, p_host, p_guest) on conflict do nothing;
  perform public._dodge_row(other);
  perform 1 from public.dodge_profiles where user_id in (p_host, p_guest) order by user_id for update;
  select * into m from public.dodge_pvp where room = p_room and match = p_match and host = p_host and guest = p_guest for update;
  if m.status = 'waiting' and (case when col = 'host' then m.report_host else m.report_guest end) is null then
    if col = 'host' then
      update public.dodge_pvp set report_host = jsonb_build_object('winner', p_winner, 'reason', p_reason, 'score', p_score,
        'team', to_jsonb(p_team), 'at', now()) where room = p_room and match = p_match and host = p_host and guest = p_guest;
    else
      update public.dodge_pvp set report_guest = jsonb_build_object('winner', p_winner, 'reason', p_reason, 'score', p_score,
        'team', to_jsonb(p_team), 'at', now()) where room = p_room and match = p_match and host = p_host and guest = p_guest;
    end if;
    perform public._dodge_pvp_try(p_room, p_match, p_host, p_guest);
  end if;

  select * into m from public.dodge_pvp where room = p_room and match = p_match and host = p_host and guest = p_guest;
  if m.status = 'done' then d := case when m.winner = me then m.delta else -m.delta end; end if;
  select * into r from public.dodge_profiles where user_id = me;
  return jsonb_build_object('status', m.status, 'rating', r.rating, 'delta', d, 'wins', r.pvp_wins, 'losses', r.pvp_losses);
end $$;
revoke all on function public.dodge_pvp_report(text, int, uuid, uuid, uuid, text, jsonb, text[]) from public, anon;
grant execute on function public.dodge_pvp_report(text, int, uuid, uuid, uuid, text, jsonb, text[]) to authenticated;

create or replace function public.dodge_pvp_settle() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  return jsonb_build_object('settled', public._dodge_pvp_sweep(me));
end $$;
revoke all on function public.dodge_pvp_settle() from public, anon;
grant execute on function public.dodge_pvp_settle() to authenticated;

-- ---------- 고양이 ----------

-- 고양이 구매 조건: 리그 3승 (071 의 _character_progress 가 찾아 부른다)
create or replace function public._cat_progress_dodge(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('have', least(coalesce((select league_wins from public.dodge_profiles where user_id = p_user), 0),
    (public._dodge_const()->>'catNeed')::int), 'need', (public._dodge_const()->>'catNeed')::int)
$$;
revoke all on function public._cat_progress_dodge(uuid) from public, anon, authenticated;

-- 156 의 목록에 'dodge' 를 더한다 (shared/characters.js CHARACTER_GAMES 와 같게)
create or replace function public._character_games() returns text[]
language sql immutable as $$
  select array['tank','race','volleyball','survival','defense','charge','finger','village','twelve','card','ace','walk','bubble','war','dodge']::text[]
$$;
revoke all on function public._character_games() from public, anon, authenticated;

-- ---------- 주말 이벤트 후보 (20261207020548 의 목록 + dodge) ----------

create or replace function public._weekend_games() returns table (id text, plays text[], ord int)
language sql immutable as $$
  select t.id, t.plays, t.ord::int from (values
    ('tank', array['tank', 'target'], 1), ('matgo', array['matgo'], 2), ('casino', array['poker', 'holdem', 'blackjack', 'roulette'], 3),
    ('race', array['race'], 4), ('volleyball', array['volleyball'], 5), ('survival', array['survival'], 6), ('defense', array['defense'], 7),
    ('charge', array['charge'], 8), ('finger', array['finger'], 9), ('twelve', array['twelve'], 10), ('tower', array['tower'], 11),
    ('card', array['card'], 12), ('pang', array['pang'], 13), ('ace', array['ace'], 14), ('block', array['block'], 15),
    ('swipe', array['swipe'], 16), ('fruit', array['fruit'], 17), ('box', array['box'], 18), ('traffic', array['traffic'], 19),
    ('wall', array['wall'], 20), ('walk', array['walk'], 21), ('bubble', array['bubble'], 22), ('war', array['war'], 23),
    ('dungeon', array['dungeon'], 24), ('dodge', array['dodge'], 25)
  ) as t(id, plays, ord)
$$;
revoke all on function public._weekend_games() from public, anon, authenticated;

insert into public.app_settings (key, value) values ('game_open:dodge', 'false'::jsonb) on conflict (key) do nothing;
