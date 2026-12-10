-- 도전장 (duel): 친구에게 같은 판으로 1:1 비동기 대결 (주인 2026-12-10)
--
--   · 게임: 시아블록 · 시아스와이프 · 시아과일 · 시아팡팡 (퍼즐 주간리그의 점수 게임 넷). _duel_games() · shared/duel.js DUEL_GAMES 와 같은 순서.
--   · duel_create(game, to_user): 보내는 사람이 상대를 골라 만든다. 시드(팡팡은 판 번호 11~120 도 — 리그처럼 잠금과 상관없이)를 서버가 정한다.
--     자기 자신에게는 못 보낸다 ('duel self'). 같은 두 사람(방향 무관) · 같은 게임의 진행 중 도전장은 1개 ('duel exists'),
--     한 사람이 보낸 진행 중 도전장은 5개까지 ('duel limit'). 닫힌 게임은 못 만든다 (_require_open — 관리자는 그대로 통과).
--   · duel_start(id): 보낸 사람 · 받은 사람이 각자 한 번만 ('duel played'). 그 게임의 판 줄(<게임>_runs)에 duel = id 로 만든다
--     → 판 끝은 바뀌지 않은 *-finish Edge Function → 최신 <게임>_finish_verified 의 도전장 갈래가 _duel_record 로 도전장에만 적는다.
--     별 · 최고 기록 · 주간 · 오늘의 도전 · 하루 미션 · 판마다 해피코인 · 랭킹 · 업적 없음, _mark_play (주말 이벤트 '한 판') 만 남긴다.
--     과일은 검사를 통과한 판만 점수, 아니면 0점. 블록 · 스와이프 · 팡팡은 서버가 다시 돌린 점수 (팡팡은 깨지 못한 판도 그 점수).
--   · 해피코인 · 보상 없음 (둘이 짜고 받는 것을 막으려고).
--   · 결과는 크론 없이 읽을 때 계산한다 (_duel_outcome):
--       한쪽 판 = 끝냄(점수) · 시작하고 3시간이 지났거나 기한이 지났는데 안 끝냄(0점 — 중간에 나가면 기록 없음) · 하는 중 · 안 함.
--       둘 다 끝 → 점수 높은 쪽 승, 같으면 무승부. 만든 지 3일(expires_at)이 지나면 안 한 쪽이 기권패, 둘 다 안 했으면 무효.
--     상대 점수는 내 판이 끝나기 전(또는 결과가 나기 전)엔 보이지 않는다.
--   · 결과 알림은 양쪽 로비에 한 번 (duel_notices — 돌려준 줄은 본 것으로 적는다, 리그 상금 알림과 같은 방식).
--
-- 다시 정의하는 함수와 이전 최신 정의 (모두 20261207094056_puzzle_league.sql — 하루 미션 · 리그 · 오늘의 도전 갈래 그대로, 리그 갈래 바로 뒤에 도전장 갈래만 더했다):
--   block_finish_verified(uuid, uuid, jsonb, int, jsonb)
--   swipe_finish_verified(uuid, uuid, jsonb, int, text)
--   fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb)
--   pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb)
-- 시작 함수(block_start 등)는 그대로: 판 줄을 새로 만들 뿐이고, 팡팡 재시도(pang_start)는 try_id 가 같은 판만 집는다 (도전장 판은 try_id 없음).

-- ---------- 1. 표 ----------

alter table public.block_runs add column if not exists duel uuid;
alter table public.swipe_runs add column if not exists duel uuid;
alter table public.fruit_runs add column if not exists duel uuid;
alter table public.pang_runs add column if not exists duel uuid;

-- 도전장 하나 = 한 줄. 보낸 쪽(from_*) · 받은 쪽(to_*) 판 칸을 따로 둔다 (판 줄은 각 게임의 *_start 가 오래된 것을 지우므로 시각 · 점수를 여기 적는다)
create table if not exists public.duels (
  id uuid primary key default gen_random_uuid(),
  game text not null check (game in ('block', 'swipe', 'fruit', 'pang')),
  from_user uuid not null references public.profiles(id) on delete cascade,
  to_user uuid not null references public.profiles(id) on delete cascade,
  stage int,
  seed bigint not null check (seed between 0 and 2147483647),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  from_run uuid,
  from_started_at timestamptz,
  from_finished_at timestamptz,
  from_score int,
  to_run uuid,
  to_started_at timestamptz,
  to_finished_at timestamptz,
  to_score int,
  from_seen_at timestamptz,   -- 결과 알림을 본 때
  to_seen_at timestamptz,
  check (from_user <> to_user)
);
create index if not exists duels_from_idx on public.duels (from_user, created_at desc);
create index if not exists duels_to_idx on public.duels (to_user, created_at desc);
create unique index if not exists duels_from_run_idx on public.duels (from_run);
create unique index if not exists duels_to_run_idx on public.duels (to_run);
alter table public.duels enable row level security;
revoke all on public.duels from anon, authenticated;

-- ---------- 2. 도우미 ----------

create or replace function public._duel_games() returns text[]
language sql immutable as $$ select array['block', 'swipe', 'fruit', 'pang']::text[] $$;
revoke all on function public._duel_games() from public, anon, authenticated;

-- 판 하나를 끝낼 수 있는 시간 (지나면 끝내지 않은 판 = 0점). 도전장 기한은 3일
create or replace function public._duel_run_hours() returns int language sql immutable as $$ select 3 $$;
revoke all on function public._duel_run_hours() from public, anon, authenticated;

-- 한쪽 판의 상태: 'none'(안 함) · 'playing'(하는 중) · 'done'(끝 — 끝냈거나, 시작하고 3시간 · 기한이 지나 0점)
create or replace function public._duel_side(p_started timestamptz, p_finished timestamptz, p_expires timestamptz) returns text
language sql stable as $$
  select case
    when p_started is null then 'none'
    when p_finished is not null then 'done'
    when now() > p_started + make_interval(hours => public._duel_run_hours()) or now() >= p_expires then 'done'
    else 'playing' end
$$;
revoke all on function public._duel_side(timestamptz, timestamptz, timestamptz) from public, anon, authenticated;

-- 결과: 'pending' · 'from'(보낸 사람 승) · 'to'(받은 사람 승) · 'draw' · 'void'(둘 다 안 하고 기한 지남)
create or replace function public._duel_outcome(d public.duels) returns text
language plpgsql stable as $$
declare fs text := public._duel_side(d.from_started_at, d.from_finished_at, d.expires_at);
  ts text := public._duel_side(d.to_started_at, d.to_finished_at, d.expires_at);
  a int := coalesce(d.from_score, 0); b int := coalesce(d.to_score, 0);
begin
  if fs = 'done' and ts = 'done' then
    return case when a > b then 'from' when b > a then 'to' else 'draw' end;
  end if;
  if now() < d.expires_at then return 'pending'; end if;
  -- 기한이 지나면 하는 중인 판도 'done' 이라 여기에는 none 이 남은 경우만
  if fs = 'none' and ts = 'none' then return 'void'; end if;
  return case when fs = 'none' then 'to' else 'from' end;
end $$;
revoke all on function public._duel_outcome(public.duels) from public, anon, authenticated;

-- 화면용 한 줄 (p_me 쪽에서 본 것)
-- → { id, game, stage, side('from'|'to'), opponent: { id, nickname }, createdAt, expiresAt,
--     me: { state, score }, them: { state, score(내 판이 끝나기 전 · 결과 전엔 null) }, result: 'pending'|'win'|'lose'|'draw'|'void', forfeit }
create or replace function public._duel_view(d public.duels, p_me uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mine boolean := d.from_user = p_me; o text := public._duel_outcome(d);
  ms text; ts text; msc int; tsc int; opp uuid; res text; show boolean;
begin
  if mine then
    ms := public._duel_side(d.from_started_at, d.from_finished_at, d.expires_at); msc := d.from_score;
    ts := public._duel_side(d.to_started_at, d.to_finished_at, d.expires_at); tsc := d.to_score; opp := d.to_user;
  else
    ms := public._duel_side(d.to_started_at, d.to_finished_at, d.expires_at); msc := d.to_score;
    ts := public._duel_side(d.from_started_at, d.from_finished_at, d.expires_at); tsc := d.from_score; opp := d.from_user;
  end if;
  res := case o when 'pending' then 'pending' when 'draw' then 'draw' when 'void' then 'void'
    when (case when mine then 'from' else 'to' end) then 'win' else 'lose' end;
  show := ms = 'done' or o <> 'pending';
  return jsonb_build_object('id', d.id, 'game', d.game, 'stage', d.stage, 'side', case when mine then 'from' else 'to' end,
    'opponent', jsonb_build_object('id', opp, 'nickname', (select nickname from public.profiles where id = opp)),
    'createdAt', d.created_at, 'expiresAt', d.expires_at,
    'me', jsonb_build_object('state', ms, 'score', case when ms = 'done' then coalesce(msc, 0) end),
    'them', jsonb_build_object('state', ts, 'score', case when show and ts = 'done' then coalesce(tsc, 0) end),
    'result', res,
    'forfeit', o in ('from', 'to') and (ms = 'none' or ts = 'none'));
end $$;
revoke all on function public._duel_view(public.duels, uuid) from public, anon, authenticated;

-- 도전장 판 하나의 결과를 적는다 (<게임>_finish_verified 만 부른다). p_score null = 검사 실패 → 0점
-- → _duel_view || { recorded, late } (late = 시작하고 3시간 · 기한이 지나 적지 않음 — 그 판은 0점)
create or replace function public._duel_record(p_user uuid, p_game text, p_run uuid, p_score int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.duels; mine boolean; st timestamptz; fin timestamptz; late boolean := false; rec boolean := false;
begin
  select * into d from public.duels where (from_run = p_run and from_user = p_user) or (to_run = p_run and to_user = p_user) for update;
  if not found or d.game is distinct from p_game then return null; end if;
  mine := d.from_run = p_run;
  st := case when mine then d.from_started_at else d.to_started_at end;
  fin := case when mine then d.from_finished_at else d.to_finished_at end;
  if fin is null then
    if now() > st + make_interval(hours => public._duel_run_hours()) or now() >= d.expires_at then
      late := true;
    elsif mine then
      update public.duels set from_finished_at = now(), from_score = greatest(coalesce(p_score, 0), 0) where id = d.id returning * into d;
      rec := true;
    else
      update public.duels set to_finished_at = now(), to_score = greatest(coalesce(p_score, 0), 0) where id = d.id returning * into d;
      rec := true;
    end if;
  end if;
  -- 판마다 해피코인 대신 '판을 끝냈다' 만 (주말 이벤트 판정) — 확인된 판만
  if p_score is not null then perform public._mark_play(p_user, p_game, 'duel:' || p_run::text); end if;
  return public._duel_view(d, p_user) || jsonb_build_object('recorded', rec, 'late', late);
end $$;
revoke all on function public._duel_record(uuid, text, uuid, int) from public, anon, authenticated;

-- ---------- 3. 만들기 · 시작 ----------

-- 도전장 보내기 → _duel_view (보낸 사람 쪽)
-- 오류: 'need login' · 'bad game' · 'game closed' · 'no user' · 'duel self' · 'duel exists' · 'duel limit'
create or replace function public.duel_create(p_game text, p_to uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d public.duels; n int; sd bigint := floor(random() * 2147483647)::bigint; stg int; hi int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_game is null or not (p_game = any (public._duel_games())) then raise exception 'bad game'; end if;
  perform public._require_open(p_game);
  if p_to is null or not exists (select 1 from public.profiles where id = p_to) then raise exception 'no user'; end if;
  if p_to = me then raise exception 'duel self'; end if;
  -- 닫힌 게임(관리자만 들어감)의 도전장은 받는 사람도 들어갈 수 있을 때만 — 못 하는 판으로 기권패가 되지 않게
  perform public._require_open(p_game, p_to);
  -- 같은 두 사람 사이 · 보낸 사람마다 한 줄로 세운다 (개수 확인이 겹치지 않게)
  perform pg_advisory_xact_lock(hashtext('duel-pair:' || least(me, p_to)::text || greatest(me, p_to)::text));
  perform pg_advisory_xact_lock(hashtext('duel-user:' || me::text));
  if exists (select 1 from public.duels x where x.game = p_game and x.expires_at > now()
      and ((x.from_user = me and x.to_user = p_to) or (x.from_user = p_to and x.to_user = me))
      and public._duel_outcome(x) = 'pending') then
    raise exception 'duel exists';
  end if;
  select count(*) into n from public.duels x where x.from_user = me and x.expires_at > now() and public._duel_outcome(x) = 'pending';
  if n >= 5 then raise exception 'duel limit'; end if;
  if p_game = 'pang' then
    hi := least(120, public._pang_last());
    stg := 11 + floor(random() * (hi - 11 + 1))::int;
  end if;
  insert into public.duels (game, from_user, to_user, stage, seed, expires_at)
  values (p_game, me, p_to, stg, sd, now() + interval '3 days') returning * into d;
  return public._duel_view(d, me);
end $$;
revoke all on function public.duel_create(text, uuid) from public, anon;
grant execute on function public.duel_create(text, uuid) to authenticated;

-- 내 한 판 시작 (한 사람 한 번) → { run, seed, stage, game, duel, opponent }
-- 오류: 'need login' · 'no duel' · 'game closed' · 'duel over'(결과가 났거나 기한 지남) · 'duel played'(이미 시작함)
create or replace function public.duel_start(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d public.duels; mine boolean; rid uuid;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into d from public.duels where id = p_id and (from_user = me or to_user = me) for update;
  if not found then raise exception 'no duel'; end if;
  perform public._require_open(d.game);
  mine := d.from_user = me;
  if (case when mine then d.from_started_at else d.to_started_at end) is not null then raise exception 'duel played'; end if;
  if now() >= d.expires_at or public._duel_outcome(d) <> 'pending' then raise exception 'duel over'; end if;
  if d.game = 'block' then
    insert into public.block_runs (user_id, seed, duel) values (me, d.seed, d.id) returning id into rid;
  elsif d.game = 'swipe' then
    insert into public.swipe_runs (user_id, seed, duel) values (me, d.seed, d.id) returning id into rid;
  elsif d.game = 'fruit' then
    insert into public.fruit_runs (user_id, seed, duel) values (me, d.seed, d.id) returning id into rid;
  else
    insert into public.pang_runs (user_id, stage, seed, duel) values (me, d.stage, d.seed, d.id) returning id into rid;
  end if;
  if mine then
    update public.duels set from_run = rid, from_started_at = now() where id = d.id;
  else
    update public.duels set to_run = rid, to_started_at = now() where id = d.id;
  end if;
  return jsonb_build_object('run', rid, 'seed', d.seed, 'stage', d.stage, 'game', d.game, 'duel', d.id,
    'opponent', (select nickname from public.profiles where id = case when mine then d.to_user else d.from_user end));
end $$;
revoke all on function public.duel_start(uuid) from public, anon;
grant execute on function public.duel_start(uuid) to authenticated;

-- ---------- 4. 화면용 ----------

-- 도전장 하나 (게임 화면 ?duel=<id>) → _duel_view. 내 도전장이 아니면 'no duel'
create or replace function public.duel_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); d public.duels;
begin
  if me is null then raise exception 'need login'; end if;
  select * into d from public.duels where id = p_id and (from_user = me or to_user = me);
  if not found then raise exception 'no duel'; end if;
  return public._duel_view(d, me);
end $$;
revoke all on function public.duel_get(uuid) from public, anon;
grant execute on function public.duel_get(uuid) to authenticated;

-- 로비 카드 → { received: [진행 중, 받은 것], sent: [진행 중, 보낸 것], recent: [결과가 난 것 최근 14일 · 10개], record: { win, lose, draw }, maxSent }
create or replace function public.duel_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); v_recv jsonb; v_sent jsonb; v_recent jsonb; v_rec jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  with mine as (
    select x, public._duel_view(x, me) v from public.duels x
    where (x.from_user = me or x.to_user = me) and x.created_at > now() - interval '30 days'
  )
  select
    coalesce(jsonb_agg(v order by (x).created_at desc) filter (where v->>'result' = 'pending' and v->>'side' = 'to'), '[]'::jsonb),
    coalesce(jsonb_agg(v order by (x).created_at desc) filter (where v->>'result' = 'pending' and v->>'side' = 'from'), '[]'::jsonb)
  into v_recv, v_sent from mine;
  select coalesce(jsonb_agg(v order by c desc), '[]'::jsonb) into v_recent from (
    select public._duel_view(x, me) v, x.created_at c from public.duels x
    where (x.from_user = me or x.to_user = me) and x.created_at > now() - interval '14 days' and public._duel_outcome(x) <> 'pending'
    order by x.created_at desc limit 10) t;
  select jsonb_build_object('win', count(*) filter (where r = 'win'), 'lose', count(*) filter (where r = 'lose'), 'draw', count(*) filter (where r = 'draw'))
  into v_rec from (select public._duel_view(x, me)->>'result' r from public.duels x where x.from_user = me or x.to_user = me) t;
  return jsonb_build_object('received', v_recv, 'sent', v_sent, 'recent', v_recent, 'record', v_rec, 'maxSent', 5);
end $$;
revoke all on function public.duel_list() from public, anon;
grant execute on function public.duel_list() to authenticated;

-- 로비: 아직 안 본 결과 (결과가 난 지난 30일 도전장, 무효 포함) → [_duel_view] (돌려준 줄은 본 것으로 적는다)
create or replace function public.duel_notices() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); out jsonb; ids uuid[];
begin
  if me is null then raise exception 'need login'; end if;
  select array_agg(x.id) into ids from public.duels x
  where x.created_at > now() - interval '30 days'
    and ((x.from_user = me and x.from_seen_at is null) or (x.to_user = me and x.to_seen_at is null))
    and public._duel_outcome(x) <> 'pending';
  if ids is null then return '[]'::jsonb; end if;
  update public.duels set from_seen_at = now() where id = any (ids) and from_user = me and from_seen_at is null;
  update public.duels set to_seen_at = now() where id = any (ids) and to_user = me and to_seen_at is null;
  select coalesce(jsonb_agg(public._duel_view(x, me) order by x.created_at desc), '[]'::jsonb) into out
  from public.duels x where x.id = any (ids);
  return out;
end $$;
revoke all on function public.duel_notices() from public, anon;
grant execute on function public.duel_notices() to authenticated;

-- 상대 고르기: 나 말고 모든 사람 (관리자 포함) → [{ id, nickname, recent }] 최근에 도전장을 주고받은 사람 먼저, 그다음 닉네임 순
create or replace function public.duel_users() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); out jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'recent', r.at is not null)
      order by r.at desc nulls last, p.nickname), '[]'::jsonb)
  into out
  from public.profiles p
  left join lateral (
    select max(x.created_at) at from public.duels x
    where (x.from_user = me and x.to_user = p.id) or (x.to_user = me and x.from_user = p.id)
  ) r on true
  where p.id <> me and coalesce(p.nickname, '') <> '';
  return out;
end $$;
revoke all on function public.duel_users() from public, anon;
grant execute on function public.duel_users() to authenticated;

-- ---------- 5. 게임마다 판 끝 (도전장 갈래) ----------

-- 시아블록: 20261207094056_puzzle_league.sql 그대로 + 리그 갈래 뒤에 도전장 갈래 (ru.duel)
create or replace function public.block_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed int, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.block_runs; k jsonb := public._block_const(); b public.block_bests;
  sc int; ln int; mc int; mv int; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._block_week(); rk int; wrk int; prev int; v_daily jsonb; rec jsonb; v_mis jsonb;
begin
  select * into ru from public.block_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  sc := (p_result->>'score')::int; ln := (p_result->>'lines')::int; mc := (p_result->>'maxCombo')::int; mv := (p_result->>'moves')::int;
  if sc is null or sc < 0 or ln is null or ln < 0 or mc is null or mc < 0 or mv is null or mv < 1 then raise exception 'bad result'; end if;
  if extract(epoch from (now() - ru.started_at)) < mv * (k->>'secPerMove')::numeric then raise exception 'too fast'; end if;
  ok := p_claimed is not null and p_claimed = sc;
  update public.block_runs set finished_at = now(), score = sc, lines = ln, max_combo = mc, moves = mv, verified = ok, log = p_log
    where id = ru.id;
  if ru.league is not null then
    -- 퍼즐 주간리그: 서버가 다시 돌린 점수 (기기 점수와 달라도) 를 리그에만
    return jsonb_build_object('score', sc, 'verified', ok, 'best', 0, 'weekBest', 0, 'newBest', false, 'rank', null, 'weekRank', null,
      'gotCoin', false, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'block', ru.id, sc, null, null, jsonb_build_object('lines', ln, 'combo', mc)));
  end if;
  if ru.duel is not null then
    -- 도전장 (20261210091849_duel.sql): 서버가 다시 돌린 점수를 도전장에만 (최고 · 주간 · 오늘의 도전 · 미션 · 해피코인 없음)
    select * into b from public.block_bests where user_id = p_user;
    return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0), 'weekBest', 0, 'newBest', false, 'rank', null, 'weekRank', null,
      'gotCoin', false, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'duel', public._duel_record(p_user, 'block', ru.id, sc));
  end if;
  if ok and ru.daily is not null then
    -- 오늘의 도전: 시작한 날의 순위에만 (어제 시작해 자정을 넘긴 판까지. 그보다 오래된 판은 기록하지 않는다)
    if ru.daily >= public._daily_day() - 1 then
      rec := public._daily_record(p_user, 'block', sc, jsonb_build_object('lines', ln, 'combo', mc), ru.id::text, ru.daily);
      v_daily := public._daily_place('block', ru.daily, p_user) || jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'),
        'improved', coalesce((rec->>'improved')::boolean, false), 'late', coalesce((rec->>'late')::boolean, false));
    else
      v_daily := jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'), 'late', true, 'improved', false);
    end if;
    got := public._grant_sia_coin(p_user, 'block', 'run:' || ru.id::text);
  elsif ok then
    select best into prev from public.block_bests where user_id = p_user for update;
    nb := sc > coalesce(prev, 0);
    insert into public.block_bests as t (user_id, best, best_at, lines, max_combo, plays) values (p_user, sc, now(), ln, mc, 1)
    on conflict (user_id) do update set
      plays = t.plays + 1,
      best_at = case when excluded.best > t.best then excluded.best_at else t.best_at end,
      lines = case when excluded.best > t.best then excluded.lines else t.lines end,
      max_combo = case when excluded.best > t.best then excluded.max_combo else t.max_combo end,
      best = greatest(t.best, excluded.best);
    insert into public.block_weekly as w (week, user_id, best, best_at, plays) values (wk, p_user, sc, now(), 1)
    on conflict (week, user_id) do update set
      plays = w.plays + 1,
      best_at = case when excluded.best > w.best then excluded.best_at else w.best_at end,
      best = greatest(w.best, excluded.best);
    -- 5주 지난 주간 줄 정리
    delete from public.block_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'block', 'run:' || ru.id::text);
  end if;
  if ok then
    v_mis := public._block_mission_add(p_user, coalesce(p_result->'stats', jsonb_build_object('runs', 1, 'score', sc, 'lines', ln,
      'runLines', ln, 'maxCombo', mc, 'perfects', coalesce((p_result->>'perfects')::int, 0))));
  end if;
  select * into b from public.block_bests where user_id = p_user;
  -- 순위는 랭킹 뷰 그대로 (관리자는 랭킹에 없어 null)
  select place into rk from public.block_ranking where user_id = p_user;
  select place into wrk from public.block_weekly_ranking where user_id = p_user;
  return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0),
    'weekBest', coalesce((select best from public.block_weekly where week = wk and user_id = p_user), 0),
    'newBest', ok and nb, 'rank', rk, 'weekRank', wrk, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily, 'missions', v_mis);
end $$;
revoke all on function public.block_finish_verified(uuid, uuid, jsonb, int, jsonb) from public, anon, authenticated;
grant execute on function public.block_finish_verified(uuid, uuid, jsonb, int, jsonb) to service_role;

-- 시아스와이프: 20261207094056_puzzle_league.sql 그대로 + 리그 갈래 뒤에 도전장 갈래 (ru.duel)
create or replace function public.swipe_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed int, p_log text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.swipe_runs; k jsonb := public._swipe_const(); b public.swipe_bests;
  sc int; mv int; mt int; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._swipe_week(); rk int; wrk int; prev int; v_daily jsonb; rec jsonb; v_mis jsonb;
begin
  select * into ru from public.swipe_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  sc := (p_result->>'score')::int; mv := (p_result->>'moves')::int; mt := (p_result->>'maxTile')::int;
  if sc is null or sc < 0 or mv is null or mv < 1 or mt is null or mt < 1 then raise exception 'bad result'; end if;
  if extract(epoch from (now() - ru.started_at)) < mv * (k->>'secPerMove')::numeric then raise exception 'too fast'; end if;
  ok := p_claimed is not null and p_claimed = sc;
  update public.swipe_runs set finished_at = now(), score = sc, moves = mv, max_tile = mt, verified = ok, log = p_log
    where id = ru.id;
  if ru.league is not null then
    -- 퍼즐 주간리그: 서버가 다시 돌린 점수를 리그에만
    select * into b from public.swipe_bests where user_id = p_user;
    return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0), 'weekBest', 0, 'bestTile', coalesce(b.best_tile, 0),
      'newBest', false, 'rank', null, 'weekRank', null, 'gotCoin', false,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'swipe', ru.id, sc, null, null, jsonb_build_object('tile', mt, 'moves', mv)));
  end if;
  if ru.duel is not null then
    -- 도전장 (20261210091849_duel.sql): 서버가 다시 돌린 점수를 도전장에만 (최고 · 주간 · 오늘의 도전 · 미션 · 해피코인 없음)
    select * into b from public.swipe_bests where user_id = p_user;
    return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0), 'weekBest', 0, 'bestTile', coalesce(b.best_tile, 0),
      'newBest', false, 'rank', null, 'weekRank', null, 'gotCoin', false,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'duel', public._duel_record(p_user, 'swipe', ru.id, sc));
  end if;
  if ok and ru.daily is not null then
    if ru.daily >= public._daily_day() - 1 then
      rec := public._daily_record(p_user, 'swipe', sc, jsonb_build_object('tile', mt, 'moves', mv), ru.id::text, ru.daily);
      v_daily := public._daily_place('swipe', ru.daily, p_user) || jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'),
        'improved', coalesce((rec->>'improved')::boolean, false), 'late', coalesce((rec->>'late')::boolean, false));
    else
      v_daily := jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'), 'late', true, 'improved', false);
    end if;
    got := public._grant_sia_coin(p_user, 'swipe', 'run:' || ru.id::text);
  elsif ok then
    select best into prev from public.swipe_bests where user_id = p_user for update;
    nb := sc > coalesce(prev, 0);
    insert into public.swipe_bests as t (user_id, best, best_at, best_tile, max_tile, moves, plays) values (p_user, sc, now(), mt, mt, mv, 1)
    on conflict (user_id) do update set
      plays = t.plays + 1,
      best_tile = greatest(t.best_tile, excluded.best_tile),
      best_at = case when excluded.best > t.best then excluded.best_at else t.best_at end,
      max_tile = case when excluded.best > t.best then excluded.max_tile else t.max_tile end,
      moves = case when excluded.best > t.best then excluded.moves else t.moves end,
      best = greatest(t.best, excluded.best);
    insert into public.swipe_weekly as w (week, user_id, best, best_at, max_tile, plays) values (wk, p_user, sc, now(), mt, 1)
    on conflict (week, user_id) do update set
      plays = w.plays + 1,
      best_at = case when excluded.best > w.best then excluded.best_at else w.best_at end,
      max_tile = case when excluded.best > w.best then excluded.max_tile else w.max_tile end,
      best = greatest(w.best, excluded.best);
    -- 5주 지난 주간 줄 정리
    delete from public.swipe_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'swipe', 'run:' || ru.id::text);
  end if;
  if ok then
    -- 하루 미션: 다시 돌리며 센 통계 (없으면 — 함수가 아직 옛 판일 때 — 점수 · 숫자로만)
    v_mis := public._mission_add('swipe', p_user, case when jsonb_typeof(p_result->'stats') = 'object' then p_result->'stats'
      else jsonb_build_object('runs', 1, 'score', sc, 'total', sc, 'tile', mt) end);
  end if;
  select * into b from public.swipe_bests where user_id = p_user;
  select place into rk from public.swipe_ranking where user_id = p_user;
  select place into wrk from public.swipe_weekly_ranking where user_id = p_user;
  return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0),
    'weekBest', coalesce((select best from public.swipe_weekly where week = wk and user_id = p_user), 0),
    'bestTile', coalesce(b.best_tile, 0),
    'newBest', ok and nb, 'rank', rk, 'weekRank', wrk, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily, 'missions', v_mis);
end $$;
revoke all on function public.swipe_finish_verified(uuid, uuid, jsonb, int, text) from public, anon, authenticated;
grant execute on function public.swipe_finish_verified(uuid, uuid, jsonb, int, text) to service_role;

-- 시아과일: 20261207094056_puzzle_league.sql 그대로 + 리그 갈래 뒤에 도전장 갈래 (ru.duel)
create or replace function public.fruit_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_ok boolean, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.fruit_runs; k jsonb := public._fruit_const(); b public.fruit_bests;
  sc int; dr int; mg int; mc int; tf int; lm bigint; sec numeric; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._fruit_week(); rk int; wrk int; prev int; v_daily jsonb; rec jsonb; v_mis jsonb; mel int := 0;
begin
  select * into ru from public.fruit_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  sc := (p_result->>'score')::int; dr := (p_result->>'drops')::int; mg := (p_result->>'merges')::int;
  mc := (p_result->>'maxChain')::int; tf := (p_result->>'topFruit')::int; lm := (p_result->>'lastMs')::bigint;
  if sc is null or sc < 0 or dr is null or dr < 1 or mg is null or mg < 0 or mc is null or mc < 0
    or tf is null or tf < 1 or tf > 11 or lm is null or lm < 0 then raise exception 'bad result'; end if;
  -- 시간: 떨어뜨린 횟수 × secPerDrop 보다 빨리 끝낼 수 없고, 판 안의 시계(마지막으로 떨어뜨린 시각)가 진짜 시간을 앞설 수 없다
  sec := extract(epoch from (now() - ru.started_at));
  ok := coalesce(p_ok, false) and sec >= dr * (k->>'secPerDrop')::numeric and lm / 1000.0 <= sec + 2;
  update public.fruit_runs set finished_at = now(), score = sc, drops = dr, merges = mg, max_chain = mc, top_fruit = tf, verified = ok, log = p_log,
      pops = case when jsonb_typeof(p_result->'pops') = 'array' then p_result->'pops' end
    where id = ru.id;
  if ru.league is not null then
    -- 퍼즐 주간리그: 검사를 통과한 판의 점수만 리그에 (도감 · 미션 · 수박 팡 보너스 없음)
    select * into b from public.fruit_bests where user_id = p_user;
    return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0), 'weekBest', 0, 'topFruit', coalesce(b.top_fruit, 0),
      'newBest', false, 'rank', null, 'weekRank', null, 'gotCoin', false,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'fruit', ru.id, case when ok then sc end, null, null,
        jsonb_build_object('fruit', tf, 'merges', mg, 'ok', ok)));
  end if;
  if ru.duel is not null then
    -- 도전장 (20261210091849_duel.sql): 검사를 통과한 판의 점수(아니면 0점)를 도전장에만 (최고 · 주간 · 오늘의 도전 · 미션 · 해피코인 없음)
    select * into b from public.fruit_bests where user_id = p_user;
    return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0), 'weekBest', 0, 'topFruit', coalesce(b.top_fruit, 0),
      'newBest', false, 'rank', null, 'weekRank', null, 'gotCoin', false,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'duel', public._duel_record(p_user, 'fruit', ru.id, case when ok then sc end));
  end if;
  if ok and ru.daily is not null then
    if ru.daily >= public._daily_day() - 1 then
      rec := public._daily_record(p_user, 'fruit', sc, jsonb_build_object('fruit', tf, 'merges', mg), ru.id::text, ru.daily);
      v_daily := public._daily_place('fruit', ru.daily, p_user) || jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'),
        'improved', coalesce((rec->>'improved')::boolean, false), 'late', coalesce((rec->>'late')::boolean, false));
    else
      v_daily := jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'), 'late', true, 'improved', false);
    end if;
    got := public._grant_sia_coin(p_user, 'fruit', 'run:' || ru.id::text);
  elsif ok then
    select best into prev from public.fruit_bests where user_id = p_user for update;
    nb := sc > coalesce(prev, 0);
    insert into public.fruit_bests as t (user_id, best, best_at, top_fruit, merges, max_chain, plays) values (p_user, sc, now(), tf, mg, mc, 1)
    on conflict (user_id) do update set
      plays = t.plays + 1,
      top_fruit = greatest(t.top_fruit, excluded.top_fruit),
      best_at = case when excluded.best > t.best then excluded.best_at else t.best_at end,
      merges = case when excluded.best > t.best then excluded.merges else t.merges end,
      max_chain = case when excluded.best > t.best then excluded.max_chain else t.max_chain end,
      best = greatest(t.best, excluded.best);
    insert into public.fruit_weekly as w (week, user_id, best, best_at, plays) values (wk, p_user, sc, now(), 1)
    on conflict (week, user_id) do update set
      plays = w.plays + 1,
      best_at = case when excluded.best > w.best then excluded.best_at else w.best_at end,
      best = greatest(w.best, excluded.best);
    -- 5주 지난 주간 줄 정리
    delete from public.fruit_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'fruit', 'run:' || ru.id::text);
  end if;
  if ok then
    -- 받아들인 수박 팡 수 (fruit-finish 검사 · 없으면 옛 화면 = 0). 마지막 팡이 진짜 시간을 앞서거나 수박이 없으면 0
    if jsonb_typeof(p_result->'melons') = 'number' then mel := least(greatest(floor((p_result->>'melons')::numeric), 0), 100)::int; end if;
    if mel > 0 and (tf < 11 or jsonb_typeof(p_result->'lastPopMs') is distinct from 'number'
                    or (p_result->>'lastPopMs')::numeric / 1000.0 > sec + 2) then mel := 0; end if;
    v_mis := public._fruit_mission_add(p_user, jsonb_build_object('runs', 1, 'total', sc, 'merges', mg, 'melons', mel,
      'score', sc, 'runMerges', mg, 'maxChain', mc, 'top', tf), mel);
  end if;
  select * into b from public.fruit_bests where user_id = p_user;
  select place into rk from public.fruit_ranking where user_id = p_user;
  select place into wrk from public.fruit_weekly_ranking where user_id = p_user;
  return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0),
    'weekBest', coalesce((select best from public.fruit_weekly where week = wk and user_id = p_user), 0),
    'topFruit', coalesce(b.top_fruit, 0),
    'newBest', ok and nb, 'rank', rk, 'weekRank', wrk, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily, 'missions', v_mis);
end $$;
revoke all on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) to service_role;

-- 시아팡팡: 20261207094056_puzzle_league.sql 그대로 + 리그 갈래 뒤에 도전장 갈래 (ru.duel)
create or replace function public.pang_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed jsonb, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := p_user; ru public.pang_runs; st public._pang_stages; r public.pang_profiles;
  k jsonb := public._pang_const(); got boolean; n int := 0; cnt int := 0; total int := 0; key text;
  newstars jsonb; newbest jsonb; prev int; back boolean := false; lv record; mx int := (public._pang_lives_const()->>'max')::int;
  v_won boolean; sc int; sw int; ok boolean; v_mis jsonb; ps jsonb;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'bad run'; end if;
  select * into ru from public.pang_runs where id = p_run and user_id = me for update;
  if ru.id is null or ru.finished_at is not null or ru.seed is null or ru.started_at < now() - interval '3 hours' then raise exception 'bad run'; end if;
  select * into st from public._pang_stages where stage = ru.stage;
  if jsonb_typeof(p_result->'won') is distinct from 'boolean' or jsonb_typeof(p_result->'score') is distinct from 'number'
    or jsonb_typeof(p_result->'swaps') is distinct from 'number' or (p_result->>'stage')::int is distinct from ru.stage then
    raise exception 'bad score';
  end if;
  v_won := (p_result->>'won')::boolean; sc := (p_result->>'score')::int; sw := (p_result->>'swaps')::int;
  if sc < 0 or sc > (k->>'maxScore')::int or sw < 1 then raise exception 'bad score'; end if;
  if extract(epoch from (now() - ru.started_at)) < sw * (k->>'secPerSwap')::numeric then raise exception 'too fast'; end if;
  ok := p_claimed is not null and (p_claimed->>'won')::boolean is not distinct from v_won and (p_claimed->>'score')::int is not distinct from sc;
  n := case when not v_won then 0 when sc >= st.star3 then 3 when sc >= st.star2 then 2 else 1 end;
  update public.pang_runs set finished_at = now(), won = v_won, score = sc, swaps = sw, log = p_log, claim_ok = ok where id = ru.id;

  if ru.league is not null then
    -- 퍼즐 주간리그
    r := public._pang_row(me);
    select * into lv from public._pang_refill(me);
    select * into r from public.pang_profiles where user_id = me;
    return jsonb_build_object('stars', coalesce((r.stars->>ru.stage::text)::int, 0), 'best', coalesce((r.best->>ru.stage::text)::int, 0),
      'gotCoin', false, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
      'lives', lv.o_lives, 'nextLife', lv.o_next, 'lifeBack', false, 'won', v_won, 'score', sc, 'match', ok,
      'league', public._pleague_record(me, 'pang', ru.id, sc, null, null, jsonb_build_object('won', v_won, 'swaps', sw)));
  end if;

  if ru.duel is not null then
    -- 도전장 (20261210091849_duel.sql): 서버가 다시 돌린 점수를 도전장에만 (최고 · 주간 · 오늘의 도전 · 미션 · 해피코인 없음)
    r := public._pang_row(me);
    select * into lv from public._pang_refill(me);
    select * into r from public.pang_profiles where user_id = me;
    return jsonb_build_object('stars', coalesce((r.stars->>ru.stage::text)::int, 0), 'best', coalesce((r.best->>ru.stage::text)::int, 0),
      'gotCoin', false, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
      'lives', lv.o_lives, 'nextLife', lv.o_next, 'lifeBack', false, 'won', v_won, 'score', sc, 'match', ok,
      'duel', public._duel_record(me, 'pang', ru.id, sc));
  end if;

  r := public._pang_row(me);
  select * into lv from public._pang_refill(me);   -- 행을 잠근다
  select * into r from public.pang_profiles where user_id = me for update;
  key := ru.stage::text;
  newstars := r.stars; newbest := r.best;
  if n > 0 then
    prev := coalesce((r.stars->>key)::int, 0);
    back := prev = 0;
    if n > prev then newstars := jsonb_set(r.stars, array[key], to_jsonb(n)); end if;
    if sc > coalesce((r.best->>key)::int, 0) then newbest := jsonb_set(r.best, array[key], to_jsonb(sc)); end if;
  end if;
  select coalesce(sum(value::int), 0), count(*) into total, cnt from jsonb_each_text(newstars);
  update public.pang_profiles set
    stars = newstars, best = newbest,
    stars_at = case when total > r.total_stars then now() else stars_at end,
    total_stars = total, cleared = cnt, plays = plays + 1, updated_at = now(),
    lives = case when back then least(mx, lives + 1) else lives end,
    lives_at = case when back and lives + 1 >= mx then null else lives_at end
  where user_id = me;
  select * into lv from public._pang_refill(me);
  got := public._grant_sia_coin(me, 'pang', 'run:' || ru.id::text);
  -- 하루 미션: 판 수 · 깬 판 · 별 · 처음 깬 스테이지는 여기 값, 강화 정령 · 구슬 · 장애물 · 콤보는 다시 돌리며 센 값
  -- (_shared/pang/missions.ts runStats 와 같은 셈. stats 가 없으면 — 함수가 아직 옛 판일 때 — 그 넷은 0)
  ps := case when jsonb_typeof(p_result->'stats') = 'object' then p_result->'stats' else '{}'::jsonb end;
  v_mis := public._mission_add('pang', me, jsonb_build_object('runs', 1, 'clears', case when n > 0 then 1 else 0 end, 'stars', n,
    'star3', case when n >= 3 then 1 else 0 end, 'fresh', case when back then 1 else 0 end,
    'specials', ps->'specials', 'orbs', ps->'orbs', 'breaks', ps->'breaks', 'combo', ps->'combo'));
  return jsonb_build_object('stars', coalesce((newstars->>key)::int, 0), 'best', coalesce((newbest->>key)::int, 0), 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'lives', lv.o_lives, 'nextLife', lv.o_next, 'lifeBack', back, 'won', v_won, 'score', sc, 'match', ok, 'missions', v_mis);
end $$;
revoke all on function public.pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) to service_role;
