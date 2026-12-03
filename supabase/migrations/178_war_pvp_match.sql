-- 시아대전 1:1: 서버가 판을 정하고, 두 사람 기록이 어긋나면 남기지 않는다 (전체검사 12-03 1번)
--
-- 전에는 war-finish 가 방 · 씨앗 · 두 사람을 기기가 보낸 그대로 믿었다:
--   {mode:'pvp', room:'abcd:1', seed:0, players:[나, 아무나], log:[['q',1]]} 를 방 번호만 바꿔 보내면
--   아무 상대에게나 이긴 기록 · 시아코인 · 고양이 조건이 쌓였다. 진짜 대전에서도 먼저 보낸 기기의 기록이 이겼다.
-- 이제:
--   war_pvp_open(code, opp, side)  방장이 부른다. 서버가 판 번호 · 씨앗을 정해 저장 → { no, seed }. 안 들어온 판은 OPEN_MAX 개까지.
--                                  같은 두 사람은 24시간에 PAIR_PER_DAY 판까지 (손님이 들어온 판만 센다).
--   war_pvp_join(room)             손님이 'start' 를 받으면 부른다 (내가 그 판의 상대 = 동의) → { seed, players:[청, 홍], rules }.
--   war_pvp_report_verified(room, user, claim, turns)   service_role 만 (war-finish): 그 기기가 다시 돌려 본 결과.
--     · 진 사람이 보낸 '내가 졌다' 는 바로 기록한다 (진 쪽은 거짓으로 질 까닭이 없다).
--     · 두 사람 결과가 같으면 기록, 다르면 'disputed' (아무 기록도 남기지 않는다).
--     · 이긴 사람만 보냈으면 PENDING_MIN 분 기다린다 (상대가 다른 결과를 보내면 disputed).
--       기다린 판은 _war_pvp_settle 이 기록한다 — war_state · war_pvp_open · war_pvp_report_verified 에서 부른다.
--     · 한 사람이 처음과 다른 결과를 또 보내면 disputed. 무승부(claim -1)는 기록하지 않는다 (두 사람 다 무승부면 draw).
--   war_pvp_record_verified (169) 는 이제 안에서만 쓴다 (service_role 권한을 뺀다).
-- 다시 정의하는 함수: war_state (156_war.sql 그대로 + _war_pvp_settle).

create table if not exists public.war_pvp_matches (
  room_key text primary key,
  blue uuid not null references public.profiles(id) on delete cascade,
  red uuid not null references public.profiles(id) on delete cascade,
  host uuid not null references public.profiles(id) on delete cascade,
  seed int not null,
  rules int not null,
  created_at timestamptz not null default now(),
  joined_at timestamptz,
  -- 각자 다시 돌려 본 결과: 이긴 진영 0 · 1, 무승부 -1, 아직 안 보냄 null
  claim_blue smallint check (claim_blue in (-1, 0, 1)),
  claim_red smallint check (claim_red in (-1, 0, 1)),
  claim_at timestamptz,
  turns int,
  state text not null default 'open' check (state in ('open', 'recorded', 'disputed', 'draw')),
  check (blue <> red),
  check (host in (blue, red))
);
create index if not exists war_pvp_matches_blue_idx on public.war_pvp_matches (blue, created_at desc);
create index if not exists war_pvp_matches_red_idx on public.war_pvp_matches (red, created_at desc);
create index if not exists war_pvp_matches_open_idx on public.war_pvp_matches (claim_at) where state = 'open';
create index if not exists war_pvp_matches_created_idx on public.war_pvp_matches (created_at);
create index if not exists war_pvp_matches_host_idx on public.war_pvp_matches (host) where joined_at is null;
alter table public.war_pvp_matches enable row level security;
revoke all on public.war_pvp_matches from anon, authenticated;

-- 1:1 숫자 (화면에는 없다): 같은 두 사람 하루 판 수, 이긴 사람만 보낸 결과를 기다리는 분, 손님이 들어올 수 있는 분
create or replace function public._war_pvp_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'pair_per_day' then 20
    when 'pending_min' then 3
    when 'join_min' then 5
    when 'open_max' then 10
  end
$$;
revoke all on function public._war_pvp_const(text) from public, anon, authenticated;

-- 한 판 기록 (잠근 행을 받는다). 169 의 war_pvp_record_verified 로 승수 · 시아코인
create or replace function public._war_pvp_record(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.war_pvp_matches; c int; w uuid; l uuid; out jsonb;
begin
  select * into m from public.war_pvp_matches where room_key = p_room;
  c := coalesce(m.claim_blue, m.claim_red);
  if m.room_key is null or m.state <> 'open' or c is null or c not in (0, 1) or coalesce(m.claim_red, c) <> c then return null; end if;
  w := case c when 0 then m.blue else m.red end;
  l := case c when 0 then m.red else m.blue end;
  out := public.war_pvp_record_verified(m.room_key, w, l, m.turns);
  update public.war_pvp_matches set state = 'recorded' where room_key = p_room;
  return out;
end $$;
revoke all on function public._war_pvp_record(text) from public, anon, authenticated;

-- 이긴 사람만 보내고 PENDING_MIN 분이 지난 판을 기록한다 (그 사람이 낀 판, 한 번에 몇 판만)
create or replace function public._war_pvp_settle(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  for k in
    select room_key from public.war_pvp_matches
      where (blue = p_user or red = p_user) and state = 'open' and claim_at is not null
        and claim_at < now() - make_interval(mins => public._war_pvp_const('pending_min'))
      order by claim_at limit 5
      for update skip locked
  loop
    perform public._war_pvp_record(k);
  end loop;
end $$;
revoke all on function public._war_pvp_settle(uuid) from public, anon, authenticated;

-- 방장: 판을 연다. p_side = 내 진영, p_opp = 상대
create or replace function public.war_pvp_open(p_code text, p_opp uuid, p_side int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int; no bigint; sd int; k text; ok int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_code is null or p_code !~ '^[a-z0-9]{4,24}$' or p_side is null or p_side not in (0, 1)
     or p_opp is null or p_opp = me or not exists (select 1 from public.profiles where id = p_opp) then
    raise exception 'bad game';
  end if;
  perform public._war_pvp_settle(me);
  -- 치우기: 손님이 끝내 안 들어온 판 · 사흘 지난 판 (기록은 war_pvp_results 에 남는다)
  delete from public.war_pvp_matches
    where (joined_at is null and created_at < now() - make_interval(mins => public._war_pvp_const('join_min')))
       or created_at < now() - interval '3 days';
  -- 같은 두 사람은 하루 PAIR_PER_DAY 판 (손님이 들어온 판만 센다)
  select count(*) into n from public.war_pvp_matches
    where joined_at is not null and created_at > now() - interval '24 hours' and ((blue = me and red = p_opp) or (blue = p_opp and red = me));
  if n >= public._war_pvp_const('pair_per_day') then raise exception 'daily limit'; end if;
  -- 손님이 아직 안 들어온 판은 몇 개까지만 (아무 사람에게나 판을 마구 열어 표를 키우지 못하게)
  select count(*) into n from public.war_pvp_matches where host = me and joined_at is null;
  if n >= public._war_pvp_const('open_max') then raise exception 'busy'; end if;
  sd := floor(random() * 2147483647)::int;
  no := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  for i in 1..20 loop
    k := p_code || ':' || no::text;
    insert into public.war_pvp_matches (room_key, blue, red, host, seed, rules)
      values (k, case p_side when 0 then me else p_opp end, case p_side when 0 then p_opp else me end, me, sd, (public._war_const()->>'rules')::int)
      on conflict (room_key) do nothing;
    get diagnostics ok = row_count;
    if ok = 1 then return jsonb_build_object('no', no, 'seed', sd); end if;
    no := no + 1;
  end loop;
  raise exception 'busy';
end $$;
revoke all on function public.war_pvp_open(text, uuid, int) from public, anon;
grant execute on function public.war_pvp_open(text, uuid, int) to authenticated;

-- 손님: 방장이 연 판에 들어간다 (내가 그 판의 상대일 때만)
create or replace function public.war_pvp_join(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m public.war_pvp_matches;
begin
  if me is null then raise exception 'need login'; end if;
  select * into m from public.war_pvp_matches where room_key = p_room for update;
  if m.room_key is null or me not in (m.blue, m.red) or me = m.host then raise exception 'no game'; end if;
  if m.joined_at is null then
    if m.created_at < now() - make_interval(mins => public._war_pvp_const('join_min')) then raise exception 'too late'; end if;
    update public.war_pvp_matches set joined_at = now() where room_key = p_room;
  end if;
  return jsonb_build_object('seed', m.seed, 'players', jsonb_build_array(m.blue, m.red), 'rules', m.rules);
end $$;
revoke all on function public.war_pvp_join(text) from public, anon;
grant execute on function public.war_pvp_join(text) to authenticated;

-- war-finish (service_role): p_user 가 다시 돌려 본 결과 p_claim (이긴 진영 0 · 1, 무승부 -1)
create or replace function public.war_pvp_report_verified(p_room text, p_user uuid, p_claim int, p_turns int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.war_pvp_matches; side int; mine int; other int; w uuid; l uuid; cref text := 'pvp:' || p_room;
begin
  select * into m from public.war_pvp_matches where room_key = p_room for update;
  if m.room_key is null or p_user not in (m.blue, m.red) then raise exception 'no game'; end if;
  if m.joined_at is null then raise exception 'not joined'; end if;
  if p_claim is null or p_claim not in (-1, 0, 1)
     or (p_turns is not null and (p_turns < 1 or p_turns > (public._war_const()->>'turns')::int)) then
    raise exception 'bad result';
  end if;
  side := case when p_user = m.blue then 0 else 1 end;
  mine := case side when 0 then m.claim_blue else m.claim_red end;
  if mine is null then
    -- 처음 보낸 결과만 남긴다
    if side = 0 then update public.war_pvp_matches set claim_blue = p_claim where room_key = p_room;
    else update public.war_pvp_matches set claim_red = p_claim where room_key = p_room; end if;
  end if;
  other := case side when 0 then m.claim_red else m.claim_blue end;
  if m.state = 'open' then
    if mine is not null and mine <> p_claim then
      -- 같은 사람이 다른 결과를 또 보냈다 (기다리는 '내가 이김' 뒤에 '내가 짐' 등): 이 판은 남기지 않는다
      update public.war_pvp_matches set state = 'disputed' where room_key = p_room;
      m.state := 'disputed';
    elsif other is not null and other <> p_claim then
      update public.war_pvp_matches set state = 'disputed' where room_key = p_room;
      m.state := 'disputed';
    elsif p_claim = -1 then
      -- 무승부는 기록하지 않는다: 두 사람이 다 무승부면 닫고, 아니면 상대 결과를 기다린다 (어긋나면 disputed)
      if other = -1 then
        update public.war_pvp_matches set state = 'draw' where room_key = p_room;
        m.state := 'draw';
      end if;
    elsif other = p_claim or p_claim <> side then
      -- 두 사람이 같은 결과 · 또는 보낸 사람이 진 사람 (이 사람의 처음 결과가 지금 결과다)
      update public.war_pvp_matches set turns = p_turns where room_key = p_room;
      perform public._war_pvp_record(p_room);
    else
      -- 이긴 사람만 보냈다: 상대를 잠깐 기다린다
      update public.war_pvp_matches set turns = p_turns, claim_at = coalesce(claim_at, now()) where room_key = p_room;
    end if;
  end if;
  perform public._war_pvp_settle(p_user);
  -- 기다리던 이 판을 settle 이 기록했을 수도 있다
  select state into m.state from public.war_pvp_matches where room_key = p_room;
  if p_claim in (0, 1) then
    w := case p_claim when 0 then m.blue else m.red end;
    l := case p_claim when 0 then m.red else m.blue end;
  end if;
  return jsonb_build_object(
    'recorded', m.state = 'recorded',
    'pending', m.state = 'open' and p_claim in (0, 1),
    'disputed', m.state = 'disputed',
    'winnerWins', case when w is null then null else (select pvp_wins from public.war_profiles where user_id = w) end,
    'gotCoin', exists (select 1 from public.sia_coin_logs where user_id = p_user and game = 'war' and ref = cref));
end $$;
revoke all on function public.war_pvp_report_verified(text, uuid, int, int) from public, anon, authenticated;
grant execute on function public.war_pvp_report_verified(text, uuid, int, int) to service_role;

-- 예전 길(기기가 보낸 방 · 두 사람을 그대로 기록)은 닫는다: 안에서만 쓴다
revoke all on function public.war_pvp_record_verified(text, uuid, uuid, int) from public, anon, authenticated, service_role;

-- war_state: 156 그대로 + 기다린 1:1 판 기록
create or replace function public.war_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.war_profiles;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._war_pvp_settle(me);
  r := public._war_row(me);
  perform public._ensure_wallet(me);
  return jsonb_build_object(
    'stars', to_jsonb(r.stars), 'soloWins', r.solo_wins, 'pvpWins', r.pvp_wins, 'pvpGames', r.pvp_games, 'hardBest', r.hard_best,
    'plays', r.plays, 'general', r.general, 'saved', public._war_saved(me),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0)) || public._war_ranks(me);
end $$;
revoke all on function public.war_state() from public, anon;
grant execute on function public.war_state() to authenticated;
