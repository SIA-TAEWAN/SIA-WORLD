-- 185: 시아탱크 결과를 서버가 다시 돌려 정한다 (전체검사 12-03: end_game · submit_target_score 가 기기가 보낸 결과를 그대로 믿었다)
--
-- 전에는
--   · end_game(p_winner)      : 방 사람이면 누구나 이긴 팀을 골라 승패 · 시아코인 · 고양이 판 수를 올릴 수 있었다.
--   · submit_target_score(n)  : 아무 점수(50 단위, 2500 까지)나 몇 번이고 올려 백발백중 1등 · 시아코인을 받을 수 있었다.
--   · _valid_player           : 탱크 고르기에서 열 수 없는 열두빛('zodiac')을 바로 고를 수 있었고, 아이템 값(1,000포인트)을 보지 않았다.
-- 이제 (판 규칙은 supabase/functions/_shared/tank, 다시 돌리기는 tank-finish Edge Function):
--   온라인 판
--     start_game          서버가 씨앗을 정하고(기기가 보낸 p_seed 는 쓰지 않는다) 그 판의 사람 · 탱크 · 아이템 · 맵 · 모드 · 바람을
--                         tank_matches 에 남긴다. 규칙 밖 자리(열두빛 · 잠긴 고양이 · 넘친 아이템)는 막지 않고 고쳐서(_tank_clean_seat)
--                         방과 판에 같이 쓴다 (185 전에 앉은 자리로도 시작할 수 있게).
--     tank-finish         판이 끝나면 각 기기가 처음부터의 턴 기록을 보낸다 → 같은 규칙으로 다시 돌려 이긴 팀을 정하고
--                         tank_match_report_verified(service_role 만)로 넘긴다.
--     tank_match_report_verified
--                         · 진 팀 사람이 보낸 결과는 바로 기록한다 (진 쪽은 거짓으로 질 까닭이 없다).
--                         · 이긴 팀 사람만 보냈으면 pending_min 분 기다린다 (그 사이 다른 결과가 오면 disputed).
--                           기다린 판은 1분마다 cron(sia-tank-settle)과 누구의 탱크 함수 부름에서든 기록된다 (_tank_match_settle_due).
--                         · 사람마다 결과가 다르거나 한 사람이 처음과 다른 결과를 또 보내면 disputed (아무것도 남기지 않는다).
--                         · 무승부는 기록하지 않는다 (전처럼). 판이 min_sec 초보다 짧으면 받지 않는다 (전처럼 20초).
--                         · 승패는 판의 모든 사람(나간 사람 포함, 전처럼), 시아코인 · 고양이 판 수는 결과를 보낸 사람(= 끝까지 남은 사람)에게.
--                         · 백발백중 방: 보낸 사람의 점수(다시 돌린 기록 속 자기 점수)를 백발백중 기록에 한 번 올린다.
--   혼자 · 한 기기 둘이서 백발백중
--     tank_target_start(p_players)       서버가 씨앗을 정한 판을 연다 → { id, seed }
--     tank_target_finish_verified        tank-finish(service_role 만)가 다시 돌려 정한 1P 점수를 기록한다 (판마다 한 번).
--   end_game 은 이제 방을 대기 상태로 돌리기만 한다 (p_winner · p_present 는 받기만 하고 결과에 쓰지 않는다).
--   submit_target_score 는 닫는다 (anon · authenticated 에서 권한을 뺀다).
-- SQL 에는 규칙 숫자를 두지 않는다 (판본 번호 rules 만 — TS TANK_RULES 와 같이 올린다). 아이템 값만은 방에 들어갈 때 막으려고 둔다 (items.ts 와 같게).

-- ---------- 숫자 ----------

create or replace function public._tank_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'rules' then 1          -- supabase/functions/_shared/tank/replay.ts TANK_RULES
    when 'min_sec' then 20       -- 이보다 짧은 온라인 판은 기록하지 않는다 (예전 end_game 과 같게)
    when 'target_min_sec' then 8 -- 백발백중 판은 다섯 발 · 날아가는 시간이 있다
    when 'pending_min' then 3    -- 이긴 쪽만 보낸 결과를 기다리는 분
    when 'budget' then 1000      -- 아이템 포인트 (START_POINTS)
    when 'slots' then 3          -- 아이템 칸 (ITEM_SLOTS)
  end
$$;
revoke all on function public._tank_const(text) from public, anon, authenticated;

-- 아이템 값 (supabase/functions/_shared/tank/data/items.ts 의 price 와 같게). 모르는 아이템은 null
create or replace function public._tank_item_price(p_item text) returns int
language sql immutable as $$
  select case p_item when 'double' then 400 when 'power' then 300 when 'repair' then 300 when 'teleport' then 300 end
$$;
revoke all on function public._tank_item_price(text) from public, anon, authenticated;

-- 방 자리 하나 검사: 탱크(랜덤 · 연 캐릭터만, 열두빛은 랜덤에서만) · 아이템(3칸 · 1,000포인트)
create or replace function public._tank_check_player(p_user uuid, p_tank text, p_items jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare items jsonb := coalesce(p_items, '[]'::jsonb); total int;
begin
  if coalesce(p_tank, '') = 'zodiac' then raise exception 'locked character'; end if;
  if coalesce(p_tank, '') <> 'random' then
    perform public._check_character(p_user, p_tank, 'tank');
  end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > public._tank_const('slots') then raise exception 'bad items'; end if;
  if exists (select 1 from jsonb_array_elements(items) i where jsonb_typeof(i) <> 'string' or public._tank_item_price(i #>> '{}') is null) then
    raise exception 'bad item';
  end if;
  select coalesce(sum(public._tank_item_price(i)), 0) into total from jsonb_array_elements_text(items) i;
  if total > public._tank_const('budget') then raise exception 'bad items'; end if;
end $$;
revoke all on function public._tank_check_player(uuid, text, jsonb) from public, anon, authenticated;

-- 판을 시작할 때 자리 하나를 규칙 안으로 고친다 (185 전에 앉은 자리 · 그 사이 잠긴 캐릭터 등 — 시작을 막지 않는다):
--   탱크: 열두빛 · 못 쓰는 캐릭터 · 모르는 값 → 'random' (랜덤은 판 씨앗으로 정해진다)
--   아이템: 아는 것만, 3칸까지, 값 합이 1,000 안에서 앞에서부터 (넘치는 것은 건너뛴다 — replay.ts cleanItems 와 같다)
create or replace function public._tank_clean_seat(e jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tk text := coalesce(e->>'tank', ''); out_items jsonb := '[]'::jsonb; spent int := 0; it jsonb; pr int;
begin
  if tk = 'zodiac' then
    tk := 'random';
  elsif tk <> 'random' then
    begin
      perform public._check_character((e->>'id')::uuid, tk, 'tank');
    exception when others then
      tk := 'random';
    end;
  end if;
  if jsonb_typeof(e->'items') = 'array' then
    for it in select * from jsonb_array_elements(e->'items') loop
      exit when jsonb_array_length(out_items) >= public._tank_const('slots');
      continue when jsonb_typeof(it) <> 'string';
      pr := public._tank_item_price(it #>> '{}');
      continue when pr is null or spent + pr > public._tank_const('budget');
      spent := spent + pr;
      out_items := out_items || jsonb_build_array(it);
    end loop;
  end if;
  return e || jsonb_build_object('tank', tk, 'items', out_items);
end $$;
revoke all on function public._tank_clean_seat(jsonb) from public, anon, authenticated;

-- ---------- 1. 방에 들어가는 플레이어 검사 (072 그대로 + 열두빛 · 아이템 값) ----------

create or replace function public._valid_player(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  items jsonb := coalesce(p->'items', '[]'::jsonb);
  nick text;
begin
  if auth.uid() is null or coalesce(p->>'id', '') <> auth.uid()::text then raise exception 'need login'; end if;
  select nickname into nick from public.profiles where id = auth.uid();
  if nick is null then raise exception 'need login'; end if;
  -- 'random' 만 탱크 고르기 전용 값. 열두빛('zodiac')은 랜덤에서만 나온다. 나머지는 캐릭터 검사(071)
  perform public._tank_check_player(auth.uid(), p->>'tank', items);
  return jsonb_build_object(
    'id', auth.uid()::text, 'name', nick, 'tank', p->>'tank',
    'team', case when (p->>'team') = '1' then 1 else 0 end,
    'items', items,
    'ready', coalesce((p->>'ready')::boolean, false));
end $$;
revoke all on function public._valid_player(jsonb) from public, anon, authenticated;

-- ---------- 2. 서버가 연 판 ----------

create table if not exists public.tank_matches (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  game_no int not null,
  seed bigint not null,
  rules int not null,
  map text not null,
  mode text not null,
  wind text not null,
  -- [{id, name, tank, team, items}] (start_game 때 방 자리 그대로)
  players jsonb not null,
  practice boolean not null default false,
  created_at timestamptz not null default now(),
  -- 각자 다시 돌려 본 결과 { user_id: 이긴 팀 0 · 1 · 무승부 -1 (백발백중 방은 점수) }
  claims jsonb not null default '{}'::jsonb,
  -- 시아코인 · 판 수를 준 사람
  paid uuid[] not null default '{}',
  claim_at timestamptz,
  turns int,
  winner smallint,
  state text not null default 'open' check (state in ('open', 'recorded', 'disputed', 'draw')),
  unique (room_id, game_no)
);
create index if not exists tank_matches_open_idx on public.tank_matches (claim_at) where state = 'open';
create index if not exists tank_matches_created_idx on public.tank_matches (created_at);
create index if not exists tank_matches_players_idx on public.tank_matches using gin (players jsonb_path_ops);
alter table public.tank_matches enable row level security;
revoke all on public.tank_matches from public, anon, authenticated;

-- 판 하나 기록 (잠근 판, 결과 c): 승패는 판의 모든 사람, 시아코인 · 판 수는 같은 결과를 보낸 사람
create or replace function public._tank_match_record(p_id uuid, c int) returns void
language plpgsql security definer set search_path = public as $$
declare m public.tank_matches; e jsonb; uid uuid; won boolean; k text;
begin
  select * into m from public.tank_matches where id = p_id;
  if m.id is null or m.state <> 'open' or c is null or c not in (0, 1) then return; end if;
  for e in select * from jsonb_array_elements(m.players) loop
    continue when (e->>'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    uid := (e->>'id')::uuid;
    continue when not exists (select 1 from public.profiles pr where pr.id = uid);
    won := (e->>'team')::int = c;
    insert into public.player_points as pp (user_id, points, wins, losses)
    values (uid, 1000, case when won then 1 else 0 end, case when won then 0 else 1 end)
    on conflict (user_id) do update set
      wins = pp.wins + case when won then 1 else 0 end,
      losses = pp.losses + case when won then 0 else 1 end,
      updated_at = now();
  end loop;
  update public.tank_matches set state = 'recorded', winner = c where id = p_id;
  for k in select key from jsonb_each_text(m.claims) where value::int = c loop
    perform public._tank_match_pay(p_id, k::uuid);
  end loop;
end $$;

-- 끝까지 한 사람(결과를 보낸 사람)에게 시아코인 · 고양이 판 수 (판마다 한 번)
create or replace function public._tank_match_pay(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.tank_matches;
begin
  select * into m from public.tank_matches where id = p_id;
  if m.id is null or p_user = any(m.paid) then return; end if;
  update public.tank_matches set paid = paid || p_user where id = p_id;
  -- 예전 end_game 과 같은 ref (방:판 번호) — 이미 준 판 · 15초 안 중복 · 하루 한도는 _grant_sia_coin 이 본다
  perform public._grant_sia_coin(p_user, 'tank', m.room_id || ':' || m.game_no);
  perform public._count_play(p_user, 'tank');
end $$;
revoke all on function public._tank_match_record(uuid, int), public._tank_match_pay(uuid, uuid) from public, anon, authenticated;

-- 이긴 쪽만 보내고 pending_min 분이 지난 판을 기록한다 (누구의 판이든 오래된 것부터 p_limit 판).
-- 1분마다 cron(sia-tank-settle)이 부르고, 탱크 함수(start_game · end_game · tank_ai_start · tank_target_start · report)도 부른다
create or replace function public._tank_match_settle_due(p_limit int) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select id, claims from public.tank_matches
      where state = 'open' and not practice and claim_at is not null
        and claim_at < now() - make_interval(mins => public._tank_const('pending_min'))
      order by claim_at limit greatest(coalesce(p_limit, 5), 0)
      for update skip locked
  loop
    perform public._tank_match_record(r.id, (select min(value::int) from jsonb_each_text(r.claims)));
  end loop;
end $$;
revoke all on function public._tank_match_settle_due(int) from public, anon, authenticated;

-- 그 사람이 낀 판을 먼저, 그다음 누구의 판이든 몇 판 더 (이긴 사람이 다시 오지 않아도 기록되게)
create or replace function public._tank_match_settle(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  perform public._tank_match_settle_due(5);
  if p_user is null then return; end if;
  for r in
    select id, claims from public.tank_matches
      where state = 'open' and not practice and claim_at is not null
        and claim_at < now() - make_interval(mins => public._tank_const('pending_min'))
        and players @> jsonb_build_array(jsonb_build_object('id', p_user::text))
      order by claim_at limit 5
      for update skip locked
  loop
    -- 기다리는 동안 다른 결과가 왔으면 report 가 이미 disputed 로 바꿨다: 여기 오는 판은 모두 같은 결과
    perform public._tank_match_record(r.id, (select min(value::int) from jsonb_each_text(r.claims)));
  end loop;
end $$;
revoke all on function public._tank_match_settle(uuid) from public, anon, authenticated;

-- 아무도 탱크 함수를 부르지 않아도 기다린 판이 기록되게 (019 sia-world-tick 과 따로, 1분마다 · 한 번에 20판)
select cron.schedule('sia-tank-settle', '* * * * *', 'select public._tank_match_settle_due(20)');

-- ---------- 3. 게임 시작 (036 겉 함수 + 서버 씨앗 · 판 남기기) ----------

create or replace function public.start_game(p_id uuid, p_host text, p_seed bigint) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare r public.rooms; sd bigint; e jsonb; seats jsonb := '[]'::jsonb;
begin
  perform public._tank_me(p_host);
  perform public._tank_match_settle(auth.uid());
  -- 씨앗은 서버가 정한다 (기기가 보낸 p_seed 는 쓰지 않는다: 미리 고른 판을 다시 열지 못하게)
  sd := 1 + floor(random() * 2147483646)::bigint;
  r := public._start_game_unchecked(p_id, p_host, sd);
  -- 방에 앉은 뒤에 바뀐 것(185 전에 들어온 자리 · 그 사이 잠긴 캐릭터 · 넘친 아이템)은 막지 않고 고쳐서 시작한다 (_tank_clean_seat).
  -- 고친 자리를 방에도 써서 모든 기기와 tank_matches(다시 돌리기)가 같은 자리로 판을 만든다
  for e in select * from jsonb_array_elements(r.players) loop
    if (e->>'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'bad player'; end if;
    seats := seats || jsonb_build_array(public._tank_clean_seat(e));
  end loop;
  update public.rooms set started_at = now(), players = seats where id = p_id returning * into r;
  -- 치우기: 사흘 지난 판 (승패는 player_points 에 남는다)
  delete from public.tank_matches where created_at < now() - interval '3 days';
  insert into public.tank_matches (room_id, game_no, seed, rules, map, mode, wind, players, practice)
  values (r.id, r.game_no, sd, public._tank_const('rules'), r.map, coalesce(r.mode, 'normal'), coalesce(r.wind, 'normal'), r.players, r.map = 'target')
  on conflict (room_id, game_no) do update set
    seed = excluded.seed, rules = excluded.rules, map = excluded.map, mode = excluded.mode, wind = excluded.wind,
    players = excluded.players, practice = excluded.practice, created_at = now(), claims = '{}'::jsonb, paid = '{}',
    claim_at = null, turns = null, winner = null, state = 'open';
  return r;
end $$;
revoke all on function public.start_game(uuid, text, bigint) from public, anon;
grant execute on function public.start_game(uuid, text, bigint) to authenticated;

-- ---------- 4. 판 끝: 방만 대기 상태로 (072 에서 승패 · 시아코인을 뺐다 — tank-finish 가 정한다) ----------

create or replace function public.end_game(p_id uuid, p_game_no int, p_present text[], p_winner int default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.rooms; rest jsonb;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  perform public._tank_match_settle(auth.uid());
  select * into r from public.rooms where id = p_id for update;
  if not found or r.status <> 'playing' or r.game_no <> p_game_no then return; end if;
  if not exists (select 1 from jsonb_array_elements(r.players) x where x->>'id' = auth.uid()::text) then raise exception 'not in room'; end if;
  -- p_winner 는 받기만 한다 (예전 탭 호환). 승패는 tank_match_report_verified 가 기록한다
  select coalesce(jsonb_agg(x || '{"items":[],"ready":false}'::jsonb), '[]'::jsonb) into rest
  from jsonb_array_elements(r.players) x where x->>'id' = any(p_present) and not (x->>'id' = any(r.gone));
  if jsonb_array_length(rest) = 0 then
    delete from public.rooms where id = p_id;
  else
    update public.rooms set status = 'waiting', players = rest, gone = '{}',
      host_id = case when exists (select 1 from jsonb_array_elements(rest) x where x->>'id' = r.host_id) then r.host_id else rest->0->>'id' end,
      updated_at = now()
    where id = p_id;
  end if;
end $$;
revoke all on function public.end_game(uuid, int, text[], int) from public, anon;
grant execute on function public.end_game(uuid, int, text[], int) to authenticated;

-- ---------- 5. tank-finish (service_role): 한 사람이 다시 돌려 본 결과 ----------
-- p_claim: 이긴 팀 0 · 1, 무승부 -1 (백발백중 방은 null). p_score: 백발백중 방에서 보낸 사람의 점수
create or replace function public.tank_match_report_verified(p_match uuid, p_user uuid, p_claim int, p_turns int, p_score int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.tank_matches; me_team int; mine int; others int; humans int; claimed int; c int;
  b int; n int; best int;
begin
  select * into m from public.tank_matches where id = p_match for update;
  if m.id is null then raise exception 'no game'; end if;
  select (e->>'team')::int into me_team from jsonb_array_elements(m.players) e where e->>'id' = p_user::text limit 1;
  if me_team is null then raise exception 'no game'; end if;
  if clock_timestamp() < m.created_at + make_interval(secs => public._tank_const('min_sec')) then raise exception 'too fast'; end if;
  if p_turns is null or p_turns < 1 or p_turns > 400 then raise exception 'bad result'; end if;

  if m.practice then
    -- 백발백중 방: 보낸 사람의 점수를 한 번만 (점수는 보낸 사람이 쏜 기록으로 정해진다)
    if p_score is null or p_score < 0 or p_score > 2500 then raise exception 'bad result'; end if;
    if p_user = any(m.paid) then
      select ts.best into best from public.target_scores ts where ts.user_id = p_user;
      return jsonb_build_object('recorded', true, 'pending', false, 'disputed', false, 'score', (m.claims->>p_user::text)::int, 'best', coalesce(best, 0));
    end if;
    update public.tank_matches set paid = paid || p_user, claims = claims || jsonb_build_object(p_user::text, p_score), turns = p_turns where id = p_match;
    insert into public.target_scores as ts (user_id, best, plays) values (p_user, p_score, 1)
    on conflict (user_id) do update set best = greatest(ts.best, excluded.best), plays = ts.plays + 1, updated_at = now()
    returning ts.best, ts.plays into b, n;
    perform public._grant_sia_coin(p_user, 'target', n::text);
    perform public._count_play(p_user, 'tank');
    return jsonb_build_object('recorded', true, 'pending', false, 'disputed', false, 'score', p_score, 'best', b);
  end if;

  if p_claim is null or p_claim not in (-1, 0, 1) then raise exception 'bad result'; end if;
  mine := (m.claims->>p_user::text)::int;
  if mine is null then
    m.claims := m.claims || jsonb_build_object(p_user::text, p_claim);
    update public.tank_matches set claims = m.claims where id = p_match;
  end if;
  if m.state = 'open' then
    select count(*) into others from jsonb_each_text(m.claims) where key <> p_user::text and value::int <> p_claim;
    select count(*) into humans from jsonb_array_elements(m.players) e
      where (e->>'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    select count(*) into claimed from jsonb_each_text(m.claims);
    if (mine is not null and mine <> p_claim) or others > 0 then
      -- 같은 사람이 다른 결과를 또 보냈거나, 사람마다 결과가 다르다: 이 판은 남기지 않는다
      update public.tank_matches set state = 'disputed' where id = p_match;
      m.state := 'disputed';
    elsif p_claim = -1 then
      -- 무승부는 기록하지 않는다 (모두 무승부를 보내면 닫는다)
      if claimed >= humans then
        update public.tank_matches set state = 'draw', turns = p_turns where id = p_match;
        m.state := 'draw';
      end if;
    elsif p_claim <> me_team or claimed >= humans then
      -- 진 팀 사람이 보냈거나, 모두 같은 결과를 보냈다
      update public.tank_matches set turns = p_turns where id = p_match;
      perform public._tank_match_record(p_match, p_claim);
      m.state := 'recorded';
    else
      -- 이긴 팀만 보냈다: 다른 사람의 결과를 잠깐 기다린다
      update public.tank_matches set turns = p_turns, claim_at = coalesce(claim_at, now()) where id = p_match;
    end if;
  elsif m.state = 'recorded' and p_claim = m.winner and coalesce(mine, p_claim) = p_claim then
    -- 기록된 뒤에 같은 결과를 보낸 사람 (끝까지 남은 사람): 시아코인 · 판 수
    perform public._tank_match_pay(p_match, p_user);
  end if;
  perform public._tank_match_settle(p_user);
  select state, winner into m.state, c from public.tank_matches where id = p_match;
  return jsonb_build_object(
    'recorded', m.state = 'recorded',
    'pending', m.state = 'open' and p_claim in (0, 1),
    'disputed', m.state = 'disputed',
    'winner', c,
    'gotCoin', exists (select 1 from public.sia_coin_logs where user_id = p_user and game = 'tank' and ref = m.room_id || ':' || m.game_no));
end $$;
revoke all on function public.tank_match_report_verified(uuid, uuid, int, int, int) from public, anon, authenticated;
grant execute on function public.tank_match_report_verified(uuid, uuid, int, int, int) to service_role;

-- ---------- 6. 혼자 · 한 기기 둘이서 백발백중 ----------

create table if not exists public.tank_target_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  seed bigint not null,
  players smallint not null check (players in (1, 2)),
  rules int not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score int
);
create index if not exists tank_target_runs_user_idx on public.tank_target_runs (user_id, started_at desc);
alter table public.tank_target_runs enable row level security;
revoke all on public.tank_target_runs from public, anon, authenticated;

create or replace function public.tank_target_start(p_players int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sd bigint; new_id uuid;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_players is null or p_players not in (1, 2) then raise exception 'bad players'; end if;
  perform public._tank_match_settle(me);
  -- 치우기: 하루 지난 판 (끝낸 판의 점수는 target_scores 에 남는다)
  delete from public.tank_target_runs where user_id = me and started_at < now() - interval '1 day';
  -- 안 끝낸 판은 몇 개까지만 (가장 오래된 것부터 버린다)
  delete from public.tank_target_runs where id in (
    select id from public.tank_target_runs where user_id = me and finished_at is null order by started_at desc offset 4);
  sd := 1 + floor(random() * 2147483646)::bigint;
  insert into public.tank_target_runs (user_id, seed, players, rules) values (me, sd, p_players, public._tank_const('rules')) returning id into new_id;
  return jsonb_build_object('id', new_id, 'seed', sd, 'rules', public._tank_const('rules'));
end $$;
revoke all on function public.tank_target_start(int) from public, anon;
grant execute on function public.tank_target_start(int) to authenticated;

-- tank-finish (service_role): 다시 돌려 정한 1P 점수 기록 (판마다 한 번)
create or replace function public.tank_target_finish_verified(p_user uuid, p_run uuid, p_score int, p_turns int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.tank_target_runs; b int; n int;
begin
  select * into r from public.tank_target_runs where id = p_run for update;
  if r.id is null or r.user_id <> p_user then raise exception 'no run'; end if;
  if r.finished_at is not null then raise exception 'already finished'; end if;
  if clock_timestamp() < r.started_at + make_interval(secs => public._tank_const('target_min_sec')) then raise exception 'too fast'; end if;
  if clock_timestamp() > r.started_at + interval '2 hours' then raise exception 'too late'; end if;
  if p_score is null or p_score < 0 or p_score > 2500 or p_turns is null or p_turns < 1 or p_turns > 400 then raise exception 'bad result'; end if;
  update public.tank_target_runs set finished_at = now(), score = p_score where id = p_run;
  insert into public.target_scores as ts (user_id, best, plays) values (p_user, p_score, 1)
  on conflict (user_id) do update set best = greatest(ts.best, excluded.best), plays = ts.plays + 1, updated_at = now()
  returning ts.best, ts.plays into b, n;
  perform public._grant_sia_coin(p_user, 'target', n::text);
  -- 고양이 구매 조건(시아탱크 30판): 백발백중 한 판도 시아탱크 한 판 (072 그대로)
  perform public._count_play(p_user, 'tank');
  return jsonb_build_object('score', p_score, 'best', b, 'plays', n);
end $$;
revoke all on function public.tank_target_finish_verified(uuid, uuid, int, int) from public, anon, authenticated;
grant execute on function public.tank_target_finish_verified(uuid, uuid, int, int) to service_role;

-- ---------- 7. 기기가 보낸 점수를 그대로 믿던 길은 닫는다 ----------
revoke all on function public.submit_target_score(int) from public, anon, authenticated;
