-- 일주일 동안 아무도 들어오지 않은 게임은 저절로 닫는다 ('game_open:<id>' = false)
--   '들어옴' = 게임 페이지에 들어옴: 057 의 game_visits (shared/auth.js requireLogin → log_game_visit, 사람 × 게임 한 줄, last_at).
--     관리자(profiles.is_admin)가 들어간 것은 세지 않는다. 로컬 모드(?local=1)는 requireLogin 을 부르지 않아 남지 않는다.
--     카지노 네 게임은 주소가 games/casino/… 라 모두 'casino' 하나로 남는다 (shared/games.js gameForPath).
--   '연 때' = game_open_stamps.opened_at: app_settings 의 'game_open:<id>' 줄이 true 로 쓰일 때마다(관리자가 오픈하기를 누름,
--     마이그레이션이 넣음) 아래 트리거가 지금 시각을 적는다. set_app_setting 은 고치지 않는다 (다른 기능과 같은 함수를 동시에 고치지 않게).
--     이 파일이 올라갈 때 이미 열려 있는 게임은 지금 시각으로 적는다 → 배포하자마자 닫히는 게임은 없다 (가장 이르면 7일 뒤).
--   키우기 게임(nyang · village · openvillage)은 닫지 않는다 (_auto_close_excluded).
--   pg_cron 'sia-game-auto-close' 매일 04:00 KST: 지금 열린 게임마다 greatest(마지막 접속, 연 때) 가 7일보다 오래됐으면 닫고
--     game_auto_close_log 에 한 줄 남긴다. 연 때도 접속도 모르는 게임은 건드리지 않는다.
--   관리자 로비(index.html 게임 오픈 설정)는 admin_game_activity() 로 '마지막 접속 · 자동으로 닫힘'을 보여 준다. 다시 오픈하면 연 때가 새로 적힌다.

-- ---------- 1. 표 ----------

create table if not exists public.game_open_stamps (
  game text primary key,
  opened_at timestamptz not null default now()
);
alter table public.game_open_stamps enable row level security;
revoke all on public.game_open_stamps from anon, authenticated;

create table if not exists public.game_auto_close_log (
  id bigint generated always as identity primary key,
  game text not null,
  closed_at timestamptz not null default now(),
  last_at timestamptz,     -- 그때까지 마지막 접속 (관리자 빼고, 없으면 null)
  opened_at timestamptz    -- 그때 기준으로 쓴 '연 때'
);
create index if not exists game_auto_close_log_game on public.game_auto_close_log (game, closed_at desc);
alter table public.game_auto_close_log enable row level security;
revoke all on public.game_auto_close_log from anon, authenticated;

-- 게임별 마지막 접속을 빨리 찾게
create index if not exists game_visits_game_last on public.game_visits (game, last_at desc);

-- ---------- 2. 연 때 적기 (트리거) ----------

create or replace function public._stamp_game_open() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.key like 'game_open:%' and new.value = 'true'::jsonb then
    insert into public.game_open_stamps (game, opened_at) values (substr(new.key, 11), now())
    on conflict (game) do update set opened_at = excluded.opened_at;
  end if;
  return null;
end $$;
revoke all on function public._stamp_game_open() from public, anon, authenticated;

drop trigger if exists app_settings_stamp_game_open on public.app_settings;
create trigger app_settings_stamp_game_open after insert or update of value on public.app_settings
  for each row execute function public._stamp_game_open();

-- 이미 열린 게임: 이 마이그레이션 시각부터 센다
insert into public.game_open_stamps (game, opened_at)
select substr(s.key, 11), now() from public.app_settings s
where s.key like 'game_open:%' and s.value = 'true'::jsonb
on conflict (game) do nothing;

-- ---------- 3. 닫기 ----------

-- 게임의 마지막 접속 (관리자 빼고)
create or replace function public._game_last_visit(p_game text) returns timestamptz
language sql stable security definer set search_path = public as $$
  select max(v.last_at) from public.game_visits v
  where v.game = p_game
    and not exists (select 1 from public.profiles p where p.id = v.user_id and p.is_admin);
$$;
revoke all on function public._game_last_visit(text) from public, anon, authenticated;

-- 자동 닫기에서 빼는 게임: 키우기 묶음 (shared/games.js GROUPS 'grow' — 오래 쉬었다 돌아와 키우던 것을 보는 게임이라, 2026-12-07 주인 결정)
create or replace function public._auto_close_excluded(p_game text) returns boolean
language sql immutable as $$
  select p_game in ('nyang', 'village', 'openvillage');
$$;
revoke all on function public._auto_close_excluded(text) from public, anon, authenticated;

-- 일주일 동안 아무도 안 들어온 열린 게임을 닫는다 → 닫은 게임 수
create or replace function public._auto_close_idle_games(p_days int default 7) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_last timestamptz; v_open timestamptz;
begin
  for r in
    select s.key, substr(s.key, 11) as game from public.app_settings s
    where s.key like 'game_open:%' and s.value = 'true'::jsonb
    for update
  loop
    continue when public._auto_close_excluded(r.game);
    v_last := public._game_last_visit(r.game);
    select opened_at into v_open from public.game_open_stamps where game = r.game;
    continue when v_last is null and v_open is null;
    continue when greatest(v_last, v_open) >= now() - make_interval(days => p_days);
    update public.app_settings set value = 'false'::jsonb, updated_at = now(), updated_by = null where key = r.key;
    insert into public.game_auto_close_log (game, last_at, opened_at) values (r.game, v_last, v_open);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._auto_close_idle_games(int) from public, anon, authenticated;

-- 매일 04:00 KST (= 19:00 UTC). 같은 이름이면 새 일정으로 바뀐다
select cron.schedule('sia-game-auto-close', '0 19 * * *', 'select public._auto_close_idle_games()');

-- ---------- 4. 관리자 화면 ----------

-- 게임마다 { game, open, excluded, lastAt, openedAt, autoClosedAt } (autoClosedAt: 그 뒤로 다시 열지 않은 마지막 자동 닫힘, 없으면 null)
create or replace function public.admin_game_activity() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'game', g.game,
      'open', g.open,
      'excluded', public._auto_close_excluded(g.game),
      'lastAt', public._game_last_visit(g.game),
      'openedAt', st.opened_at,
      'autoClosedAt', (select max(l.closed_at) from public.game_auto_close_log l
                       where l.game = g.game and l.closed_at >= coalesce(st.opened_at, '-infinity'::timestamptz))
    ) order by g.game)
    from (select substr(s.key, 11) as game, s.value = 'true'::jsonb as open from public.app_settings s
          where s.key like 'game_open:%') g
    left join public.game_open_stamps st on st.game = g.game
  ), '[]'::jsonb);
end $$;
revoke all on function public.admin_game_activity() from public, anon;
grant execute on function public.admin_game_activity() to authenticated;
