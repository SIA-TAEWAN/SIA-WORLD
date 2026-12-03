-- 186: 시아배구 온라인 대전 — 서버가 판을 열고, 결과는 서버가 다시 돌려 본 것만 기록한다 (전체검사 12-03)
--
-- 전에는 (034 · 036 · 107) 두 기기가 각자 점수를 보고하고(volleyball_report) 같으면 기록, 한쪽만 보고하면 10초 뒤 그 보고 하나로
-- 기록했다(volleyball_settle). 그래서
--   · 방장(점수를 계산하는 기기)이 정한 점수가 그대로 기록되고, 'leave' 보고 하나로 상대를 이탈패로 만들 수 있었다.
--   · 방장은 기기 시계(들어온 시각)로 정해졌고, 상대에게 보낸 taken 메시지 하나로 상대 기기가 '내가 나갔다'고 물러났다.
-- 이제:
--   volleyball_open(room, opp, char)  방장이 부른다. 서버가 경기 번호 · 씨앗을 정해 판을 연다 (왼쪽 = 부른 사람 = 방장).
--                                     상대가 먼저 이 방에서 나를 상대로 판을 열어 두었으면 'opponent hosts' (그 사람이 방장).
--                                     같은 두 사람 하루 30판(_volleyball_const 'pair_per_day'), 잠긴 캐릭터는 여기서 거절.
--   volleyball_join(match, char)      상대가 시작 알림을 받으면 부른다 (내가 그 판의 상대 = 동의) → live.
--   volleyball-finish (Edge Function) 두 기기가 경기 끝에(나갈 때도) 각자 몫을 올린다:
--       방장 = 자기 조작 · 쓴 상대 패킷, 상대 = 보낸 패킷 전부 · 받은 스냅샷 몇 개.
--     · 두 몫이 모이면 방장 계산을 처음부터 다시 돌려(_shared/volleyball/verify.ts) 그 점수 · 승자만 기록한다.
--       방장이 쓴 패킷이 상대가 보낸 것과 다르거나, 상대가 받은 스냅샷과 계산이 어긋나면 무효(void).
--     · 방장 몫만 있고 다시 돌린 결과가 방장의 패배면 바로 기록한다 (진 쪽은 거짓으로 질 까닭이 없다).
--     · 나간 경기(이탈)는 나간 사람이 스스로 알린 경우만 기록한다 (그 사람의 몫에 left): 나간 사람 패, 남은 사람 승.
--       AI와 혼자 하던 중에 나간 것이면(상대는 이미 없었다) 나간 사람 패만.
--     · 한쪽이 아무것도 알리지 못하고 사라졌으면(앱을 끔 등) 남은 기기의 AI 가 그 자리를 이어받는다(몫에 take).
--       남은 쪽 몫만 오면 '사라진 사람 패'를 걸어 두고(forfeit_at = 3분 뒤), 그 안에 사라진 쪽 몫이 오지 않으면
--       _volleyball_pvp_settle 이 기록한다: 사라진 사람 패, 남은 사람 승, 점수는 이어받은 때의 것 (AI 가 한 뒤는 세지 않는다).
--       그 안에 오면 두 몫으로 정한다 (둘 다 이어받았으면 무효). 정산은 두 사람의 open · join · 몫 올리기 · settle 과
--       누구든 판을 열 때의 오래된 판 정리에서 돈다 (이긴 사람이 다시 부르지 않아도 된다).
--       남은 사람의 'AI 에게 이김 · 짐'은 따로 세지 않는다 (PRD: 나가면 남은 사람 승리).
--   volleyball_part_verified · volleyball_record_verified   service_role 만 (volleyball-finish).
--   volleyball_settle(match)          이제 기록됐는지 알려 주기만 한다 (보고 하나로 기록하지 않는다).
--   volleyball_begin · volleyball_report 는 닫는다 (기기가 보낸 점수를 그대로 기록하던 길).
-- 표 · 전적 · 맞대결(090) · 시아코인 · 고양이 조건(_volleyball_finish, 072)은 그대로 쓴다.
-- 규칙 판본: _volleyball_rules() = supabase/functions/_shared/volleyball/verify.ts VOLLEY_RULES (같은 기록이 다른 결과를 내게 바뀌면 둘 다 올린다).

alter table public.volleyball_matches add column if not exists seed int;
alter table public.volleyball_matches add column if not exists rules int;
-- 각 기기가 올린 몫 (처음 것만 남긴다)
alter table public.volleyball_matches add column if not exists host_part jsonb;
alter table public.volleyball_matches add column if not exists guest_part jsonb;
-- 한쪽만 올라온 이어받기 경기: 이 시각까지 사라진 쪽 몫이 오지 않으면 forfeit_side 의 패배로 기록 (점수는 이어받은 때)
alter table public.volleyball_matches add column if not exists forfeit_side int;
alter table public.volleyball_matches add column if not exists forfeit_left int;
alter table public.volleyball_matches add column if not exists forfeit_right int;
alter table public.volleyball_matches add column if not exists forfeit_at timestamptz;
create index if not exists volleyball_matches_forfeit_idx on public.volleyball_matches (forfeit_at) where status = 'live' and forfeit_at is not null;
create index if not exists volleyball_matches_room_idx on public.volleyball_matches (room_key, status, created_at);

create or replace function public._volleyball_rules() returns int
language sql immutable as $$ select 1 $$;
revoke all on function public._volleyball_rules() from public, anon, authenticated;

-- 판 열기 숫자 (화면에는 없다)
create or replace function public._volleyball_pvp_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'join_sec' then 90          -- 판을 연 뒤 이 안에 상대가 들어와야 한다 (카운트다운 3초 + 넉넉히)
    when 'host_first_sec' then 20    -- 상대가 이 안에 나를 상대로 연 판이 있으면 그 사람이 방장
    when 'open_gap_ms' then 800      -- 한 사람이 판을 여는 최소 간격
    when 'part_hours' then 3         -- 판을 연 뒤 이 시간이 지나면 몫을 받지 않는다 (줄도 지운다)
    when 'forfeit_sec' then 180      -- 이어받기 경기: 남은 쪽 몫이 온 뒤 이만큼 사라진 쪽 몫을 기다린다
  end
$$;
revoke all on function public._volleyball_pvp_const(text) from public, anon, authenticated;

-- 판 하나: 걸어 둔 '사라진 사람 패'의 때가 지났고 아직 한쪽 몫만 있으면 기록한다
create or replace function public._volleyball_settle_one(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.volleyball_matches;
begin
  select * into m from public.volleyball_matches where id = p_match for update;
  if not found or m.status <> 'live' or m.forfeit_at is null or m.forfeit_at > clock_timestamp() then return; end if;
  if m.host_part is not null and m.guest_part is not null then return; end if;
  -- _volleyball_finish 'leave': 남은 사람(1 - 사라진 자리) 승 + 시아코인, 사라진 사람 패
  perform public._volleyball_finish(m.id, m.forfeit_left, m.forfeit_right, 1 - m.forfeit_side, 'leave', m.forfeit_side);
end $$;
revoke all on function public._volleyball_settle_one(uuid) from public, anon, authenticated;

-- 때가 지난 '사라진 사람 패'를 기록한다: p_user 의 판 (null 이면 누구의 판이든 오래된 것부터 몇 개)
create or replace function public._volleyball_pvp_settle(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k uuid;
begin
  for k in
    select id from public.volleyball_matches
      where status = 'live' and forfeit_at is not null and forfeit_at <= clock_timestamp()
        and (p_user is null or left_user_id = p_user or right_user_id = p_user)
      order by forfeit_at limit case when p_user is null then 20 else 5 end
      for update skip locked
  loop
    perform public._volleyball_settle_one(k);
  end loop;
end $$;
revoke all on function public._volleyball_pvp_settle(uuid) from public, anon, authenticated;

-- 방장: 판을 연다 → { match, no, seed, rules }
create or replace function public.volleyball_open(p_room_key text, p_opponent uuid, p_character text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t timestamptz := clock_timestamp(); n int; sd int; no bigint; new_id uuid;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_room_key is null or p_room_key !~ '^[a-z0-9]{4,24}$' then raise exception 'bad room'; end if;
  if p_opponent is null or p_opponent = me or not exists (select 1 from public.profiles where id = p_opponent) then raise exception 'bad opponent'; end if;
  -- 두 사람의 판 열기는 한 번에 하나씩: 둘 다 자기가 방장이라고 보고 동시에 열어도 먼저 연 사람만 방장이 된다
  perform pg_advisory_xact_lock(hashtext('volley-pair:' || least(me::text, p_opponent::text) || ':' || greatest(me::text, p_opponent::text)));
  perform public._check_character(me, p_character, 'volleyball');
  -- 때가 지난 '사라진 사람 패' (나 · 상대 · 그 밖의 오래된 것) 를 먼저 기록한다
  perform public._volleyball_pvp_settle(me);
  perform public._volleyball_pvp_settle(p_opponent);
  perform public._volleyball_pvp_settle(null);
  -- 정리: 시작하지 못했거나 무효가 된 줄(1시간), 끝내 기록되지 않은 줄(3시간)
  delete from public.volleyball_matches where status in ('pending', 'void') and created_at < t - interval '1 hour';
  delete from public.volleyball_matches where status = 'live' and created_at < t - make_interval(hours => public._volleyball_pvp_const('part_hours'));
  -- 상대가 방금 이 방에서 나를 상대로 판을 열었다 → 그 사람이 방장 (그 사람의 시작 알림을 기다린다)
  if exists (
    select 1 from public.volleyball_matches
    where room_key = p_room_key and status = 'pending' and left_user_id = p_opponent and left_claim = me
      and created_at > t - make_interval(secs => public._volleyball_pvp_const('host_first_sec'))
  ) then raise exception 'opponent hosts'; end if;
  if exists (
    select 1 from public.volleyball_matches
    where left_user_id = me and created_at > t - make_interval(secs => public._volleyball_pvp_const('open_gap_ms') / 1000.0)
  ) then raise exception 'too soon'; end if;
  -- 같은 두 사람은 하루(한국 시간) 30판까지 기록한다 (107 과 같은 셈)
  select count(*) into n from public.volleyball_matches
  where status = 'done' and done_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul')
    and ((left_user_id = me and right_user_id = p_opponent) or (left_user_id = p_opponent and right_user_id = me));
  if n >= public._volleyball_const('pair_per_day') then raise exception 'daily limit'; end if;
  -- 내가 열어 두고 아무도 들어오지 않은 다른 판은 무효
  update public.volleyball_matches set status = 'void', done_at = t where status = 'pending' and left_user_id = me;
  sd := floor(random() * 2147483647)::int;
  no := floor(extract(epoch from t) * 1000)::bigint;
  for i in 1..20 loop
    begin
      insert into public.volleyball_matches (room_key, match_no, created_at, left_user_id, left_character, left_joined_at, left_claim, seed, rules)
        values (p_room_key, no, t, me, p_character, t, p_opponent, sd, public._volleyball_rules())
        returning id into new_id;
      return jsonb_build_object('match', new_id, 'no', no, 'seed', sd, 'rules', public._volleyball_rules());
    exception when unique_violation then
      no := no + 1;
    end;
  end loop;
  raise exception 'busy';
end $$;
revoke all on function public.volleyball_open(text, uuid, text) from public, anon;
grant execute on function public.volleyball_open(text, uuid, text) to authenticated;

-- 상대: 방장이 연 판에 들어간다 (내가 그 판의 상대일 때만) → { seed, no, rules }
create or replace function public.volleyball_join(p_match uuid, p_character text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t timestamptz := clock_timestamp(); m public.volleyball_matches;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._volleyball_pvp_settle(me);
  select * into m from public.volleyball_matches where id = p_match for update;
  if not found or m.left_claim is distinct from me or m.left_user_id = me then raise exception 'no match'; end if;
  -- 다시 불러도 같은 답
  if m.status <> 'pending' then
    if m.right_user_id = me then return jsonb_build_object('seed', m.seed, 'no', m.match_no, 'rules', m.rules); end if;
    raise exception 'closed';
  end if;
  if m.created_at < t - make_interval(secs => public._volleyball_pvp_const('join_sec')) then raise exception 'too late'; end if;
  perform public._check_character(me, p_character, 'volleyball');
  -- 내가 열어 둔 다른 판은 무효 (한 사람은 한 번에 한 판)
  update public.volleyball_matches set status = 'void', done_at = t where status = 'pending' and left_user_id = me;
  update public.volleyball_matches
    set right_user_id = me, right_character = p_character, right_joined_at = t, right_claim = m.left_user_id, status = 'live', live_at = t
    where id = m.id;
  return jsonb_build_object('seed', m.seed, 'no', m.match_no, 'rules', m.rules);
end $$;
revoke all on function public.volleyball_join(uuid, text) from public, anon;
grant execute on function public.volleyball_join(uuid, text) to authenticated;

-- volleyball-finish (service_role): p_user 의 몫을 남긴다 (처음 것만). → 판 상태와 두 몫
--   { status, side, seed, rules, live_ms, host_part, guest_part, result(끝난 판이면 _volleyball_result) }
create or replace function public.volleyball_part_verified(p_match uuid, p_user uuid, p_part jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.volleyball_matches; side int;
begin
  -- 때가 지난 '사라진 사람 패'가 있으면 먼저 기록한다 (늦게 온 몫은 그 결과만 받는다)
  perform public._volleyball_settle_one(p_match);
  perform public._volleyball_pvp_settle(p_user);
  select * into m from public.volleyball_matches where id = p_match for update;
  if not found then raise exception 'no match'; end if;
  if p_user = m.left_user_id then side := 0;
  elsif p_user = m.right_user_id then side := 1;
  else raise exception 'not in match';
  end if;
  if p_part is null or jsonb_typeof(p_part) <> 'object' or (p_part->>'side') is distinct from side::text then raise exception 'bad part'; end if;
  if m.status = 'pending' then raise exception 'not live'; end if;
  if m.status = 'live' then
    if m.created_at < clock_timestamp() - make_interval(hours => public._volleyball_pvp_const('part_hours')) then raise exception 'too late'; end if;
    if side = 0 and m.host_part is null then
      update public.volleyball_matches set host_part = p_part, first_report_at = coalesce(first_report_at, clock_timestamp()) where id = m.id returning * into m;
    elsif side = 1 and m.guest_part is null then
      update public.volleyball_matches set guest_part = p_part, first_report_at = coalesce(first_report_at, clock_timestamp()) where id = m.id returning * into m;
    end if;
  end if;
  return jsonb_build_object(
    'status', m.status, 'side', side, 'seed', m.seed, 'rules', m.rules,
    'live_ms', floor(extract(epoch from m.live_at) * 1000),
    'host_part', case when m.status = 'live' then m.host_part end,
    'guest_part', case when m.status = 'live' then m.guest_part end,
    'result', case when m.status <> 'live' then public._volleyball_result(m, p_user) end);
end $$;
revoke all on function public.volleyball_part_verified(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.volleyball_part_verified(uuid, uuid, jsonb) to service_role;

-- volleyball-finish (service_role): 확인한 결과를 기록한다 (판이 아직 live 일 때 한 번만) → p_user 에게 보일 _volleyball_result
--   p_kind 'normal'       : 다시 돌려 본 경기 (p_left · p_right 점수, p_winner_side 3점을 얻은 자리)
--          'forfeit'      : p_leaver_side 가 스스로 나갔다 → 나간 사람 패, 남은 사람 승 (점수는 나간 때의 점수)
--          'forfeit_solo' : p_leaver_side 가 AI와 혼자 하던 중에 나갔다 (상대는 이미 없었다) → 나간 사람 패만
--          'forfeit_later': 한쪽 몫만 있고 그 기기의 AI 가 p_leaver_side 자리를 이어받았다 → 그 사람 패를 걸어 둔다
--                           (forfeit_sec 뒤 _volleyball_settle_one. 처음 건 것만, 두 몫이 모였으면 걸지 않는다)
--          'void'         : 확인이 맞지 않음 → 기록하지 않는다
create or replace function public.volleyball_record_verified(p_match uuid, p_user uuid, p_kind text, p_left int, p_right int, p_winner_side int, p_leaver_side int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.volleyball_matches; t timestamptz := clock_timestamp(); lv uuid; lc text;
begin
  select * into m from public.volleyball_matches where id = p_match for update;
  if not found then raise exception 'no match'; end if;
  if p_user is distinct from m.left_user_id and p_user is distinct from m.right_user_id then raise exception 'not in match'; end if;
  if m.status = 'live' then
    if p_kind = 'void' then
      update public.volleyball_matches set status = 'void', done_at = t where id = m.id;
    elsif p_kind = 'normal' then
      if p_winner_side not in (0, 1) or p_left not between 0 and 3 or p_right not between 0 and 3
         or (case p_winner_side when 0 then p_left else p_right end) <> public._volleyball_const('win_score') then
        raise exception 'bad result';
      end if;
      perform public._volleyball_finish(m.id, p_left, p_right, p_winner_side, 'normal', null);
    elsif p_kind = 'forfeit' then
      if p_leaver_side not in (0, 1) then raise exception 'bad result'; end if;
      -- _volleyball_finish 'leave': 남은 사람(이긴 자리)은 승 + 시아코인 + 판 수, 나간 사람은 패
      perform public._volleyball_finish(m.id, least(greatest(coalesce(p_left, 0), 0), 3), least(greatest(coalesce(p_right, 0), 0), 3), 1 - p_leaver_side, 'leave', p_leaver_side);
    elsif p_kind = 'forfeit_later' then
      if p_leaver_side not in (0, 1) or p_left not between 0 and 2 or p_right not between 0 and 2 then raise exception 'bad result'; end if;
      if m.forfeit_at is null and (m.host_part is null or m.guest_part is null) then
        update public.volleyball_matches
          set forfeit_side = p_leaver_side, forfeit_left = p_left, forfeit_right = p_right,
              forfeit_at = t + make_interval(secs => public._volleyball_pvp_const('forfeit_sec'))
          where id = m.id;
      end if;
    elsif p_kind = 'forfeit_solo' then
      if p_leaver_side not in (0, 1) then raise exception 'bad result'; end if;
      lv := case p_leaver_side when 0 then m.left_user_id else m.right_user_id end;
      lc := case p_leaver_side when 0 then m.left_character else m.right_character end;
      update public.volleyball_matches
        set status = 'done', left_score = least(greatest(coalesce(p_left, 0), 0), 3), right_score = least(greatest(coalesce(p_right, 0), 0), 3),
            winner_id = null, ended_reason = 'leave', leaver_id = lv, done_at = t
        where id = m.id;
      if lv is not null then
        insert into public.volleyball_rankings as r (user_id, wins, losses, last_character, reached_at, updated_at)
        values (lv, 0, 1, lc, t, t)
        on conflict (user_id) do update set losses = r.losses + 1, last_character = excluded.last_character, updated_at = excluded.updated_at;
      end if;
    else
      raise exception 'bad result';
    end if;
  end if;
  select * into m from public.volleyball_matches where id = p_match;
  if m.status = 'live' then return jsonb_build_object('status', 'waiting'); end if;
  return public._volleyball_result(m, p_user);
end $$;
revoke all on function public.volleyball_record_verified(uuid, uuid, text, int, int, int, int) from public, anon, authenticated;
grant execute on function public.volleyball_record_verified(uuid, uuid, text, int, int, int, int) to service_role;

-- 참가자가 부른다: 기록됐는지 알려 준다 (034 의 '보고 하나로 확정'은 없앴다. 때가 지난 '사라진 사람 패'만 여기서 기록) → { status: 'waiting' | 'done' | 'void', … }
create or replace function public.volleyball_settle(p_match uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m public.volleyball_matches;
begin
  if me is null then raise exception 'need login'; end if;
  select * into m from public.volleyball_matches where id = p_match;
  if not found then raise exception 'no match'; end if;
  if me is distinct from m.left_user_id and me is distinct from m.right_user_id then raise exception 'not in match'; end if;
  -- 걸어 둔 '사라진 사람 패'의 때가 지났으면 지금 기록한다
  perform public._volleyball_settle_one(p_match);
  select * into m from public.volleyball_matches where id = p_match;
  if m.status in ('pending', 'live') then return jsonb_build_object('status', 'waiting'); end if;
  return public._volleyball_result(m, me);
end $$;
revoke all on function public.volleyball_settle(uuid) from public, anon;
grant execute on function public.volleyball_settle(uuid) to authenticated;

-- 예전 길(기기가 보낸 점수를 그대로 기록)은 닫는다
revoke all on function public.volleyball_begin(text, bigint, int, uuid, text) from public, anon, authenticated;
revoke all on function public.volleyball_report(uuid, int, int, text) from public, anon, authenticated;
