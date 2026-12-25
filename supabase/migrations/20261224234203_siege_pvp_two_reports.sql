-- 시아공성전 1:1: 한 사람의 보고만으로 판이 기록되지 않게 (2026-12-25 보안 점검).
--
-- 전에는 siege-finish 가 보고한 기기가 보낸 두 덱 · 필살기 · 밴 · 양쪽 입력(상대 항복 포함)을 그대로 다시 돌려
-- siege_pvp_verified 가 '처음 온 보고 하나'로 두 사람의 Elo · 승패 · 엽전 · 해피코인 · 하루 미션을 바로 기록했다:
--   손님이 들어오자마자 { 상대 덱 = 약한 덱, 입력 = 상대 항복 } 을 보내면 이긴 기록 · 점수를 얻고 상대는 점수를 잃었다.
-- 이제 (시아대전 178_war_pvp_match.sql · 20261207073856 과 같은 방식):
--   · 덱 · 필살기는 판을 열 때 서버에 둔다. 방장 siege_pvp_open 이 자기 덱 · 필살기(쓸 수 있는 영웅인지 확인)와
--     '상대가 대기실에 보여 준 덱 · 필살기'를 적고, 손님 siege_pvp_join 이 자기 덱 · 필살기를 내서 그것과 같을 때만 판이 선다
--     (손님 덱도 쓸 수 있는 영웅인지 확인). siege-finish 는 siege_matches.decks · skills 로만 다시 돌린다.
--   · 보고는 두 사람이 따로: siege_pvp_report_verified(match, reporter, result, stats, extra) — service_role 만.
--       진 사람이 보낸 '내가 졌다' → 바로 기록 (거짓으로 질 까닭이 없다).
--       두 사람 결과(이긴 편 · 밴)가 같다 → 기록. 다르다 → 'disputed' (아무것도 주지 않고 점수도 그대로).
--       이긴 사람(또는 무승부)만 보냈다 → 기다린다 (claim_at). 상대 보고가 끝내 없으면
--         claim_at + pending_min 분, joined_at + settle_min 분이 둘 다 지난 뒤 _siege_pvp_settle 이 기록한다
--         — siege_state · siege_pvp_open · siege_pvp_report_verified 에서 부른다 (cron 없음, 시아대전과 같다).
--       해시가 어긋나 무효가 된 기기 · 시작하지 못한 기기는 { void: true } 를 보낸다 → 'disputed'.
--       한 사람이 처음과 다른 결과를 또 보내면 'disputed'.
--   · 밴(빠른 대전)은 기기끼리 정하므로 보고의 한 부분으로 본다: 두 보고의 밴이 다르면 'disputed'.
--   · 다시 돌린 판 길이(틱 ÷ tps 초)가 손님이 들어온 뒤 흐른 시간보다 길면 'too fast' (만들어 낸 긴 판).
--   · 두 사람 중 하나의 보고가 틀리면(입력 목록 · 밴 · 흐른 시간보다 긴 판) siege-finish 가 그 사람의 무효로 남긴다:
--     상대 기기가 입력을 쏟아부어 내 목록이 서버 한도를 넘게 만든 뒤 혼자 '이겼다'를 보내는 길을 막는다.
--     기다리는 보고는 기록되기 전이면 언제든 (15분이 지났어도 settle 이 돌기 전이면) 무효 · 다른 결과가 오는 순간 disputed.
--   · 같은 두 사람의 빠른 대전은 하루(한국 날짜) rated_pair_day 판까지만 Elo · 승패에 센다 (둘이 짜고 바로 항복을 되풀이해 점수를 옮기는 것 막기).
--     그 뒤 판도 엽전 · 해피코인 · 미션 · 다시 보기는 그대로 (deltas 의 rated = false, delta 0).
--   · 한 호출(트랜잭션)은 판을 하나만 기록한다 — 판마다 두 사람의 줄을 잠그므로 여러 판을 이어 잠그면 서로 물릴 수 있다.
--   · 30초(600틱) 안에 항복한 판의 규칙은 그대로 (20261216102227): 엽전 · 해피코인은 없고 승패 · Elo 는 남긴다 — 다만 위 방식으로 확인된 판만.
--
-- 숫자: pending_min 3 (시아대전과 같다). settle_min 15 — 한 판은 길어야 4800틱 = 4분, 밴 단계 10초 남짓,
--   상대가 조용하면 30초 뒤 끝나므로(락스텝 PEER_TIMEOUT) 제대로 둔 상대의 보고는 그 안에 온다 (가장 긴 판의 세 배 남짓).
--
-- 없애는 것 (옛 기기 · 옛 siege-finish 가 부르면 오류 = 기록 없음, 보상 없음):
--   siege_pvp_open(uuid, text) · siege_pvp_join(bigint) · siege_pvp_verified(bigint, uuid, jsonb, jsonb, jsonb, jsonb)
--   덱이 서버에 없는 판(이 파일 전에 연 판)은 siege-finish 가 'old rules' 로 돌려보낸다.
-- 다시 정의: siege_state() ← 20261208022333_siege.sql (+ _siege_pvp_settle).

-- ---------- 표 ----------

alter table public.siege_matches
  -- 각자 다시 돌려 본 결과: 이긴 편 0 · 1, 무승부 -1, 무효 -2, 아직 안 보냄 null
  add column if not exists claim_host smallint check (claim_host in (-2, -1, 0, 1)),
  add column if not exists claim_guest smallint check (claim_guest in (-2, -1, 0, 1)),
  -- 이긴 사람(무승부)만 보내 기다리기 시작한 때
  add column if not exists claim_at timestamptz,
  -- 기다리는 보고 { result, stats, bans, inputs, by } — 기록할 때 쓴다
  add column if not exists claim jsonb;
alter table public.siege_matches drop constraint if exists siege_matches_status_check;
alter table public.siege_matches add constraint siege_matches_status_check check (status in ('open', 'playing', 'done', 'disputed'));
create index if not exists siege_matches_claim_idx on public.siege_matches (claim_at) where status = 'playing' and claim_at is not null;

-- ---------- 숫자 (화면에는 없다) ----------

create or replace function public._siege_pvp_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'pending_min' then 3
    when 'settle_min' then 15
    when 'early_ticks' then 600
    -- 같은 두 사람의 빠른 대전 중 하루에 Elo · 승패로 세는 판 수
    when 'rated_pair_day' then 10
  end
$$;
revoke all on function public._siege_pvp_const(text) from public, anon, authenticated;

-- 덱 모양만 (6명 · 서로 다름 · 아는 영웅). 쓸 수 있는지는 _siege_check_deck 이 본다
create or replace function public._siege_deck_shape(p_deck jsonb) returns boolean
language sql immutable as $$
  select coalesce(jsonb_typeof(p_deck) = 'array' and jsonb_array_length(p_deck) = 6
    and not exists (select 1 from jsonb_array_elements(p_deck) e where jsonb_typeof(e) <> 'string' or not (public._siege_const()->'heroes' ? (e #>> '{}')))
    and (select count(distinct e) from jsonb_array_elements_text(p_deck) e) = 6, false)
$$;
revoke all on function public._siege_deck_shape(jsonb) from public, anon, authenticated;

-- 밴 한 쌍 [0편 덱의 금지 칸, 1편 덱의 금지 칸] (-1 = 없음). 틀리면 null
create or replace function public._siege_bans(p_bans jsonb, p_quick boolean) returns jsonb
language plpgsql immutable as $$
declare a int; b int;
begin
  if p_bans is null or jsonb_typeof(p_bans) = 'null' then return '[-1, -1]'::jsonb; end if;
  if jsonb_typeof(p_bans) <> 'array' or jsonb_array_length(p_bans) <> 2
     or jsonb_typeof(p_bans->0) <> 'number' or jsonb_typeof(p_bans->1) <> 'number' then return null; end if;
  if (p_bans->>0)::numeric <> trunc((p_bans->>0)::numeric) or (p_bans->>1)::numeric <> trunc((p_bans->>1)::numeric) then return null; end if;
  a := (p_bans->>0)::int; b := (p_bans->>1)::int;
  if a < -1 or a > 5 or b < -1 or b > 5 then return null; end if;
  -- 밴은 빠른 대전만
  if not p_quick and (a >= 0 or b >= 0) then return null; end if;
  return jsonb_build_array(a, b);
end $$;
revoke all on function public._siege_bans(jsonb, boolean) from public, anon, authenticated;

-- ---------- 판 열기 · 들어가기 (덱 · 필살기를 서버에 둔다) ----------

drop function if exists public.siege_pvp_open(uuid, text);
drop function if exists public.siege_pvp_join(bigint);

-- 방장(왼쪽 0): 판을 열고 서버가 시드를 정한다. p_deck · p_skill = 내 것, p_opp_deck · p_opp_skill = 상대가 대기실에 보여 준 것
-- (손님이 siege_pvp_join 에서 같은 것을 내야 판이 선다). ← 20261208022333_siege.sql
create or replace function public.siege_pvp_open(p_opp uuid, p_mode text, p_deck jsonb, p_skill text, p_opp_deck jsonb, p_opp_skill text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); k jsonb := public._siege_const(); n int; mid bigint; sd int := floor(random() * 2147483647)::int; d text[];
begin
  perform public._require_open('siege');
  if p_mode is null or p_mode not in ('quick', 'friend') or p_opp is null or p_opp = me
     or not exists (select 1 from public.profiles where id = p_opp) then
    raise exception 'bad game';
  end if;
  perform public._siege_profile(me);
  perform public._siege_pvp_settle(me);
  d := public._siege_check_deck(me, p_deck);
  if not public._siege_deck_shape(p_opp_deck) then raise exception 'bad deck'; end if;
  if p_skill is null or p_opp_skill is null or not (k->'skills' ? p_skill) or not (k->'skills' ? p_opp_skill) then raise exception 'bad skill'; end if;
  -- 치우기: 손님이 안 들어온 판 (한 시간 뒤) · 끝나지 않은 채 사흘 지난 판 (기다리는 보고가 있는 판은 둔다 — settle 이 기록한다)
  delete from public.siege_matches
    where (joined_at is null and created_at < now() - interval '1 hour')
       or (status <> 'done' and created_at < now() - interval '3 days' and (claim_at is null or status <> 'playing'));
  select count(*) into n from public.siege_matches
    where host = me and joined_at is null and created_at > now() - make_interval(mins => (k->>'joinMin')::int);
  if n >= (k->>'openMax')::int then raise exception 'busy'; end if;
  insert into public.siege_matches (host, guest, mode, seed, rules, decks, skills)
    values (me, p_opp, p_mode, sd, (k->>'rules')::int, jsonb_build_array(to_jsonb(d), p_opp_deck), jsonb_build_array(p_skill, p_opp_skill))
    returning id into mid;
  return jsonb_build_object('match', mid, 'seed', sd, 'rules', (k->>'rules')::int);
end $$;
revoke all on function public.siege_pvp_open(uuid, text, jsonb, text, jsonb, text) from public, anon;
grant execute on function public.siege_pvp_open(uuid, text, jsonb, text, jsonb, text) to authenticated;

-- 손님(오른쪽 1): 내가 그 판의 상대일 때만, 열린 지 5분 안. 내 덱 · 필살기가 방장이 적은 것과 같아야 한다 ('bad deck' · 'bad skill')
-- → 서버에 둔 두 덱 · 필살기를 같이 돌려준다 (기기는 이것으로 판을 만든다). ← 20261208022333_siege.sql
create or replace function public.siege_pvp_join(p_match bigint, p_deck jsonb, p_skill text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); k jsonb := public._siege_const(); m public.siege_matches; d text[];
begin
  perform public._require_open('siege');
  select * into m from public.siege_matches where id = p_match for update;
  if m.id is null or m.guest <> me then raise exception 'no match'; end if;
  -- 덱을 서버에 두기 전에 연 판
  if m.decks is null or m.skills is null then raise exception 'old rules'; end if;
  perform public._siege_profile(me);
  if m.joined_at is null then
    if m.created_at < now() - make_interval(mins => (k->>'joinMin')::int) then raise exception 'too late'; end if;
    d := public._siege_check_deck(me, p_deck);
    if to_jsonb(d) <> m.decks->1 then raise exception 'bad deck'; end if;
    if p_skill is null or p_skill <> (m.skills->>1) then raise exception 'bad skill'; end if;
    update public.siege_matches set joined_at = now(), status = 'playing' where id = m.id;
  end if;
  return jsonb_build_object('match', m.id, 'seed', m.seed, 'host', m.host, 'guest', m.guest, 'mode', m.mode, 'rules', m.rules,
    'decks', m.decks, 'skills', m.skills);
end $$;
revoke all on function public.siege_pvp_join(bigint, jsonb, text) from public, anon;
grant execute on function public.siege_pvp_join(bigint, jsonb, text) to authenticated;

-- ---------- 기록 ----------

drop function if exists public.siege_pvp_verified(bigint, uuid, jsonb, jsonb, jsonb, jsonb);

-- 한 판 기록 (부른 쪽이 판 줄을 잠근 채로). p_data = { result, stats: [방장, 손님], bans, inputs, by } — 없으면 기다리던 보고(claim).
-- 20261223112024_siege_fun.sql 의 siege_pvp_verified 가 하던 일 그대로 (Elo · 승패 · 자주 쓴 영웅 · 엽전 · 해피코인 · 다시 보기 · 하루 미션),
-- 덱 · 필살기는 판에 적힌 것. → { m0, m1 } (두 사람의 하루 미션 모양), 기록하지 않았으면 null
create or replace function public._siege_pvp_record(p_match bigint, p_data jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.siege_matches; k jsonb := public._siege_const(); e jsonb := k->'econ'; x jsonb; res jsonb; st jsonb;
  w int; ra int; rb int; d int := 0; s numeric; c0 int; c1 int; g0 boolean; g1 boolean; h text;
  quick boolean; rated boolean; early boolean; v_m0 jsonb; v_m1 jsonb; v_in jsonb;
begin
  select * into m from public.siege_matches where id = p_match;
  x := coalesce(p_data, m.claim);
  if m.id is null or m.status <> 'playing' or x is null or m.decks is null then return null; end if;
  res := x->'result'; st := x->'stats';
  w := (res->>'winner')::int;
  if w is null or w not in (-1, 0, 1) then return null; end if;
  quick := m.mode = 'quick';
  -- 같은 두 사람의 빠른 대전은 하루 rated_pair_day 판까지만 Elo · 승패에 센다 (그 뒤는 친구 대전처럼 점수 없이)
  rated := quick and (select count(*) from public.siege_matches o
    where o.status = 'done' and o.mode = 'quick' and o.id <> m.id
      and ((o.host = m.host and o.guest = m.guest) or (o.host = m.guest and o.guest = m.host))
      and o.ended_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul')) < public._siege_pvp_const('rated_pair_day');
  -- 시작하자마자(30초 = 600틱 안) 항복한 판: 엽전 · 해피코인 없음 (혼자하기 siege_finish_verified 의 quick 과 같은 기준)
  early := (res->>'quitBy') is not null and coalesce((res->>'ticks')::int, 0) < public._siege_pvp_const('early_ticks');
  perform public._siege_profile(m.host);
  perform public._siege_profile(m.guest);
  -- 두 줄을 같은 순서로 잠근다
  perform 1 from public.siege_profiles where user_id in (m.host, m.guest) order by user_id for update;
  if rated then
    select rating into ra from public.siege_profiles where user_id = m.host;
    select rating into rb from public.siege_profiles where user_id = m.guest;
    s := case w when 0 then 1 when 1 then 0 else 0.5 end;
    d := round((e->>'eloK')::int * (s - 1 / (1 + power(10::numeric, (rb - ra)::numeric / 400))))::int;
    update public.siege_profiles set rating = rating + d, rating_at = now(),
      wins = wins + (case when w = 0 then 1 else 0 end), losses = losses + (case when w = 1 then 1 else 0 end),
      draws = draws + (case when w = -1 then 1 else 0 end), updated_at = now()
      where user_id = m.host;
    update public.siege_profiles set rating = rating - d, rating_at = now(),
      wins = wins + (case when w = 1 then 1 else 0 end), losses = losses + (case when w = 0 then 1 else 0 end),
      draws = draws + (case when w = -1 then 1 else 0 end), updated_at = now()
      where user_id = m.guest;
    -- 자주 쓴 영웅
    for h in select jsonb_array_elements_text(m.decks->0) loop
      update public.siege_profiles set hero_use = hero_use || jsonb_build_object(h, coalesce((hero_use->>h)::int, 0) + 1) where user_id = m.host;
    end loop;
    for h in select jsonb_array_elements_text(m.decks->1) loop
      update public.siege_profiles set hero_use = hero_use || jsonb_build_object(h, coalesce((hero_use->>h)::int, 0) + 1) where user_id = m.guest;
    end loop;
  end if;
  if early then
    c0 := 0; c1 := 0; g0 := false; g1 := false;
  else
    c0 := public._siege_pvp_coins(m.host, (e->>(case w when 0 then 'pvpWin' when 1 then 'pvpLose' else 'pvpDraw' end))::int);
    c1 := public._siege_pvp_coins(m.guest, (e->>(case w when 1 then 'pvpWin' when 0 then 'pvpLose' else 'pvpDraw' end))::int);
    g0 := public._grant_sia_coin(m.host, 'siege', 'pvp:' || m.id::text);
    g1 := public._grant_sia_coin(m.guest, 'siege', 'pvp:' || m.id::text);
  end if;
  update public.siege_matches set status = 'done', winner = w, ended_at = now(), recorded_by = (x->>'by')::uuid,
    bans = x->'bans', result = res - 'heroes', claim = null,
    deltas = jsonb_build_array(
      jsonb_build_object('delta', case when rated then d else 0 end, 'coins', c0, 'sia', g0, 'rated', rated),
      jsonb_build_object('delta', case when rated then -d else 0 end, 'coins', c1, 'sia', g1, 'rated', rated))
    where id = m.id;
  -- 다시 보기: 빠른 대전의 입력 목록을 보관한다 (크기 한도 안, 최근 replayKeep 판만)
  v_in := x->'inputs';
  if quick and not early and jsonb_typeof(v_in) = 'array' and octet_length(v_in::text) <= (k->>'replayMaxBytes')::int then
    insert into public.siege_replays (match_id, host, guest, seed, rules, decks, skills, bans, inputs, winner, ticks)
      values (m.id, m.host, m.guest, m.seed, m.rules, m.decks, m.skills, x->'bans', v_in, w, coalesce((res->>'ticks')::int, 0))
      on conflict (match_id) do nothing;
    delete from public.siege_replays where match_id <= (
      select match_id from public.siege_replays order by match_id desc offset (k->>'replayKeep')::int limit 1);
  end if;
  -- 하루 미션: 판이 기록될 때 한 번, 두 사람 모두 (stats = [방장 0편, 손님 1편]). 'siege' 미션 표가 아직 없으면 건너뛴다
  if jsonb_typeof(st) = 'array' and jsonb_array_length(st) = 2 and public._mission_const('siege') is not null then
    if jsonb_typeof(st->0) = 'object' then v_m0 := public._mission_add('siege', m.host, st->0); end if;
    if jsonb_typeof(st->1) = 'object' then v_m1 := public._mission_add('siege', m.guest, st->1); end if;
  end if;
  return jsonb_build_object('m0', v_m0, 'm1', v_m1);
end $$;
revoke all on function public._siege_pvp_record(bigint, jsonb) from public, anon, authenticated;

-- 이긴 사람(무승부)만 보내고 기다린 판을 기록한다 (그 사람이 낀 판). ← 20261207073856 _war_pvp_settle
-- 한 번에 한 판만: 기록은 판마다 두 사람의 siege_profiles 줄을 잠근다 — 한 트랜잭션이 여러 판(다른 상대)을 이어 잠그면
-- 다른 트랜잭션과 거꾸로 물릴 수 있다. 남은 판은 다음 호출(siege_state 는 화면을 열 때마다 온다)이 기록한다.
create or replace function public._siege_pvp_settle(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare i bigint;
begin
  for i in
    select id from public.siege_matches
      where (host = p_user or guest = p_user) and status = 'playing' and claim_at is not null
        and claim_at < now() - make_interval(mins => public._siege_pvp_const('pending_min'))
        and joined_at < now() - make_interval(mins => public._siege_pvp_const('settle_min'))
      order by claim_at limit 1
      for update skip locked
  loop
    perform public._siege_pvp_record(i);
  end loop;
end $$;
revoke all on function public._siege_pvp_settle(uuid) from public, anon, authenticated;

-- siege-finish (service_role): p_reporter 의 기기가 보낸 입력을 서버에 둔 덱 · 필살기로 다시 돌린 결과.
--   p_result = { winner, ticks, quitBy, … } · { void: true } (무효) · null (지금 상태만 묻기)
--   p_stats  = [방장 통계, 손님 통계] (하루 미션),  p_extra = { bans: [0편 덱의 금지 칸, 1편 덱의 금지 칸], inputs: 입력 목록 }
-- → { ok, winner(기록된 판만), recorded(이 호출이 기록), done, pending(내 보고가 상대를 기다림), disputed,
--     rating, delta, coins, gotCoin, state, missions }     'no match' · 'not player' · 'not joined' · 'bad result' · 'too fast'
create or replace function public.siege_pvp_report_verified(p_match bigint, p_reporter uuid, p_result jsonb, p_stats jsonb default null, p_extra jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.siege_matches; side int; w int; t int; mine int; other int; bn jsonb; x jsonb; rec jsonb; v_mis jsonb;
begin
  select * into m from public.siege_matches where id = p_match for update;
  if m.id is null then raise exception 'no match'; end if;
  if p_reporter is null or p_reporter not in (m.host, m.guest) then raise exception 'not player'; end if;
  if m.joined_at is null then raise exception 'not joined'; end if;
  side := case when p_reporter = m.host then 0 else 1 end;
  if p_result is not null and jsonb_typeof(p_result) = 'object' and m.status = 'playing' then
    mine := case side when 0 then m.claim_host else m.claim_guest end;
    other := case side when 0 then m.claim_guest else m.claim_host end;
    if (p_result->>'void') = 'true' then
      w := -2;
    else
      w := (p_result->>'winner')::int;
      t := (p_result->>'ticks')::int;
      bn := public._siege_bans(p_extra->'bans', m.mode = 'quick');
      if w is null or w not in (-1, 0, 1) or t is null or t < 0 or bn is null then raise exception 'bad result'; end if;
      -- 판 길이가 손님이 들어온 뒤 흐른 시간보다 길 수 없다 (기기의 판은 그 뒤에 시작해 1초에 tps 틱씩만 간다)
      if t > extract(epoch from (now() - m.joined_at)) * (public._siege_const()->>'tps')::int then raise exception 'too fast'; end if;
    end if;
    if mine is null then
      -- 처음 보낸 결과만 남긴다
      if side = 0 then update public.siege_matches set claim_host = w where id = m.id;
      else update public.siege_matches set claim_guest = w where id = m.id; end if;
    end if;
    x := jsonb_build_object('result', p_result - 'heroes', 'stats', p_stats, 'bans', bn, 'inputs', p_extra->'inputs', 'by', p_reporter);
    if w = -2 or other = -2
       -- 같은 사람이 다른 결과를 또 보냈다 (기다리는 '내가 이김' 뒤에 '내가 짐' 등)
       or (mine is not null and mine <> w)
       -- 두 사람 결과가 다르다 (이긴 편 · 밴)
       or (other is not null and (other <> w or (m.claim->'bans') is distinct from bn)) then
      update public.siege_matches set status = 'disputed', ended_at = now(), claim = null where id = m.id;
      -- TODO(pvp_disputes): 어긋난 판 수를 사람별로 센다 — 다른 갈래의 20261224234417_pvp_disputes.sql 이 들어온 뒤
      --   perform public._pvp_dispute_add(m.host, 'siege', 'pvp:' || m.id::text);
      --   perform public._pvp_dispute_add(m.guest, 'siege', 'pvp:' || m.id::text);
      -- 를 여기에 (새 마이그레이션에서 이 함수를 다시 정의해) 넣는다. 지금은 그 표 · 함수에 기대지 않는다.
    elsif other = w or (w in (0, 1) and w <> side) then
      -- 두 사람이 같은 결과 · 또는 보낸 사람이 진 사람
      rec := public._siege_pvp_record(m.id, x);
      v_mis := case side when 0 then rec->'m0' else rec->'m1' end;
      if jsonb_typeof(v_mis) <> 'object' then v_mis := null; end if;
    elsif mine is null then
      -- 이긴 사람(무승부)만 보냈다: 상대 보고를 기다린다
      update public.siege_matches set claim_at = now(), claim = x where id = m.id;
    end if;
  end if;
  -- 한 호출은 판을 하나만 기록한다 (_siege_pvp_settle 머리말)
  if rec is null then perform public._siege_pvp_settle(p_reporter); end if;
  -- 기다리던 이 판을 settle 이 기록했을 수도 있다
  select * into m from public.siege_matches where id = p_match;
  return jsonb_build_object('ok', true,
    'winner', case when m.status = 'done' then m.winner end,
    'recorded', rec is not null, 'done', m.status = 'done', 'disputed', m.status = 'disputed',
    'pending', m.status = 'playing' and coalesce((case side when 0 then m.claim_host else m.claim_guest end) in (-1, 0, 1), false),
    'rating', (select rating from public.siege_profiles where user_id = p_reporter),
    'delta', case when m.status = 'done' then (m.deltas->side->>'delta')::int end,
    'coins', case when m.status = 'done' then (m.deltas->side->>'coins')::int end,
    'gotCoin', case when m.status = 'done' then (m.deltas->side->>'sia')::boolean end,
    'state', public._siege_state(p_reporter), 'missions', v_mis);
end $$;
revoke all on function public.siege_pvp_report_verified(bigint, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.siege_pvp_report_verified(bigint, uuid, jsonb, jsonb, jsonb) to service_role;

-- ---------- 화면이 부르는 것 ----------

-- ← 20261208022333_siege.sql + 기다리던 1:1 결과 기록 (_siege_pvp_settle)
create or replace function public.siege_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me();
begin
  perform public._siege_profile(me);
  perform public._siege_pvp_settle(me);
  return public._siege_state(me);
end $$;
revoke all on function public.siege_state() from public, anon;
grant execute on function public.siege_state() to authenticated;
