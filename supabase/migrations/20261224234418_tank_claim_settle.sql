-- 보안 점검 12-25: 시아탱크 온라인 판 — 이긴 팀만 보낸 결과를 판이 아직 진행 중일 때 기록하지 않는다 + 어긋난 판 세기.
--
-- 전에는 (185 · 20261208070324_tank_missions.sql)
--   이긴 팀 사람만 보낸 결과는 claim_at 뒤 pending_min(3분)이 지나면 기록됐다. tank-finish 는 보낸 사람의 기록 하나로 판을 다시
--   돌리는데 그 기록에는 모든 사람의 턴이 들어 있다 → 판이 시작되고 20초 뒤 '내 팀이 이긴' 지어낸 기록을 올리면, 진짜 판이
--   3분 20초보다 길 때 정직한 사람의 결과보다 먼저 기록되고 그 뒤에 온 결과는 버려졌다.
-- 이제
--   1) 이긴 팀만 보낸 결과는 아래 둘 중 하나일 때만 기록한다 (_tank_match_due · 둘 다 claim_at 뒤 pending_min 은 그대로):
--        · 아직 결과를 보내지 않은 사람이 모두 그 판에서 스스로 나갔다 (quit_game — 본인만 부를 수 있다. tank_matches.quit 에 남긴다).
--          나간 사람은 끝까지의 기록이 없어 결과를 보낼 수 없으므로 더 기다릴 것이 없다.
--        · 판을 연 지 settle_min(60분)이 지났다: 서든데스(30턴 뒤 물이 차오름)와 턴 시간 30초로 한 판은 이보다 훨씬 짧다.
--          방이 '대기'로 돌아갔는지는 보지 않는다 — end_game 은 방 사람이면 누구나 부를 수 있어 지어낸 사람이 직접 부를 수 있다.
--   2) 다시 돌린 턴 수가 판이 열린 뒤 흐른 시간에 비해 너무 많으면 받지 않는다 ('too fast'): 한 턴에 적어도 turn_ms(1초).
--      (쏘면 날아가는 시간 + 다음 턴까지 0.7초↑, 넘기기 0.9초 — 정직한 빠른 판도 평균 1초보다 훨씬 길다)
--   3) 결과가 어긋나 disputed 가 된 판은 결과를 보낸 사람마다 pvp_disputes 에 한 번 센다 (20261224234417_pvp_disputes.sql).
--      어긋난 판을 '각자 자기 턴만 믿고' 다시 맞추지는 않는다: 턴이 서버를 거치지 않아, 자기 턴을 나중에 고쳐 올린 사람과
--      상대 턴을 지어낸 사람을 두 기록만으로 가릴 수 없다 (자기 턴만 믿으면 진 사람이 자기 수를 고쳐 이긴 판을 만들 수 있다).
-- 기기 쪽: 답 모양은 그대로 (pending 이 길어질 뿐). 'too fast' 는 전부터 있던 거절 말이라 옛 탭도 그대로 다룬다.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _tank_const(text)                                  ← 20261207050348_ai_human_rules.sql (+ settle_min · turn_ms)
--   quit_game(uuid, text)                              ← 036_hardening.sql (겉 함수: 본인 확인 뒤 _quit_game_unchecked)
--   _tank_match_settle_due(int) · _tank_match_settle(uuid) ← 185_tank_verify.sql
--   tank_match_report_verified(…, p_stats)             ← 20261208070324_tank_missions.sql

create or replace function public._tank_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'rules' then 2          -- supabase/functions/_shared/tank/replay.ts TANK_RULES
    when 'min_sec' then 20       -- 이보다 짧은 온라인 판은 기록하지 않는다 (예전 end_game 과 같게)
    when 'target_min_sec' then 8 -- 백발백중 판은 다섯 발 · 날아가는 시간이 있다
    when 'pending_min' then 3    -- 이긴 쪽만 보낸 결과를 기다리는 분
    when 'settle_min' then 60    -- 이긴 쪽만 보냈고 나머지가 스스로 나가지 않았으면, 판을 연 뒤 이만큼(분) 지나야 기록한다
    when 'turn_ms' then 1000     -- 한 턴에 적어도 걸리는 시간 (다시 돌린 턴 수 × 이 값보다 빨리 온 결과는 받지 않는다)
    when 'budget' then 1000      -- 아이템 포인트 (START_POINTS)
    when 'slots' then 3          -- 아이템 칸 (ITEM_SLOTS)
  end
$$;
revoke all on function public._tank_const(text) from public, anon, authenticated;

-- 그 판에서 스스로 나간 사람 (quit_game). 방이 지워지거나 대기로 돌아가도 남는다
alter table public.tank_matches add column if not exists quit text[] not null default '{}';

-- 게임 중 [나가기] (036 겉 함수 그대로 + 진행 중인 판 줄에 나갔다고 남긴다)
create or replace function public.quit_game(p_id uuid, p_player text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._tank_me(p_player);
  select * into r from public.rooms where id = p_id for update;
  if found and r.status = 'playing' then
    update public.tank_matches set quit = quit || p_player
      where room_id = p_id and game_no = r.game_no and state = 'open' and not (p_player = any(quit))
        and players @> jsonb_build_array(jsonb_build_object('id', p_player));
  end if;
  perform public._quit_game_unchecked(p_id, p_player);
end $$;
revoke all on function public.quit_game(uuid, text) from public, anon;
grant execute on function public.quit_game(uuid, text) to authenticated;

-- 이긴 쪽만 보낸 판을 이제 기록해도 되는가 (맨 위 1)
create or replace function public._tank_match_due(m public.tank_matches) returns boolean
language sql stable security definer set search_path = public as $$
  select m.state = 'open' and not m.practice and m.claim_at is not null
    and m.claim_at < now() - make_interval(mins => public._tank_const('pending_min'))
    and (
      m.created_at < now() - make_interval(mins => public._tank_const('settle_min'))
      or not exists (
        select 1 from jsonb_array_elements(m.players) e
        where (e->>'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and not (m.claims ? (e->>'id')) and not ((e->>'id') = any(m.quit)))
    )
$$;
revoke all on function public._tank_match_due(public.tank_matches) from public, anon, authenticated;

-- 185 그대로 + _tank_match_due
create or replace function public._tank_match_settle_due(p_limit int) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select t.id, t.claims from public.tank_matches t
      where t.state = 'open' and not t.practice and t.claim_at is not null
        and t.claim_at < now() - make_interval(mins => public._tank_const('pending_min'))
        and public._tank_match_due(t)
      order by t.claim_at limit greatest(coalesce(p_limit, 5), 0)
      for update skip locked
  loop
    perform public._tank_match_record(r.id, (select min(value::int) from jsonb_each_text(r.claims)));
  end loop;
end $$;
revoke all on function public._tank_match_settle_due(int) from public, anon, authenticated;

create or replace function public._tank_match_settle(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  perform public._tank_match_settle_due(5);
  if p_user is null then return; end if;
  for r in
    select t.id, t.claims from public.tank_matches t
      where t.state = 'open' and not t.practice and t.claim_at is not null
        and t.claim_at < now() - make_interval(mins => public._tank_const('pending_min'))
        and t.players @> jsonb_build_array(jsonb_build_object('id', p_user::text))
        and public._tank_match_due(t)
      order by t.claim_at limit 5
      for update skip locked
  loop
    -- 기다리는 동안 다른 결과가 왔으면 report 가 이미 disputed 로 바꿨다: 여기 오는 판은 모두 같은 결과
    perform public._tank_match_record(r.id, (select min(value::int) from jsonb_each_text(r.claims)));
  end loop;
end $$;
revoke all on function public._tank_match_settle(uuid) from public, anon, authenticated;

-- ---------- tank-finish (service_role): 한 사람이 다시 돌려 본 결과 ----------
-- 20261208070324_tank_missions.sql 그대로 + 턴 수 대 시간 확인 · 어긋난 판 세기
create or replace function public.tank_match_report_verified(p_match uuid, p_user uuid, p_claim int, p_turns int, p_score int default null,
  p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.tank_matches; me_team int; mine int; others int; humans int; claimed int; c int;
  b int; n int; best int;
  was_paid boolean; gm0 public.game_missions; gm1 public.game_missions; v_mis jsonb := null; d date := public._daily_day();
begin
  select * into m from public.tank_matches where id = p_match for update;
  if m.id is null then raise exception 'no game'; end if;
  select (e->>'team')::int into me_team from jsonb_array_elements(m.players) e where e->>'id' = p_user::text limit 1;
  if me_team is null then raise exception 'no game'; end if;
  if clock_timestamp() < m.created_at + make_interval(secs => public._tank_const('min_sec')) then raise exception 'too fast'; end if;
  if p_turns is null or p_turns < 1 or p_turns > 400 then raise exception 'bad result'; end if;
  -- 판이 열린 뒤 흐른 시간으로는 둘 수 없는 턴 수 (지어낸 긴 기록)
  if clock_timestamp() < m.created_at + make_interval(secs => p_turns * public._tank_const('turn_ms') / 1000.0) then raise exception 'too fast'; end if;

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
  was_paid := p_user = any(m.paid);
  select * into gm0 from public.game_missions where user_id = p_user and game = 'tank' and day = d;
  mine := (m.claims->>p_user::text)::int;
  if mine is null then
    m.claims := m.claims || jsonb_build_object(p_user::text, p_claim);
    update public.tank_matches set claims = m.claims,
      -- 하루 미션: 처음 보낸 결과와 함께 판 통계를 남긴다 (판이 기록되어 _tank_match_pay 가 줄 때 더한다)
      mission_stats = case when jsonb_typeof(p_stats) = 'object' then mission_stats || jsonb_build_object(p_user::text, p_stats) else mission_stats end
      where id = p_match;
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
      -- 누가 고쳤는지는 가릴 수 없다: 결과를 보낸 사람마다 한 번 센다 (혼자 말을 바꾼 것이면 그 사람만)
      perform public._pvp_dispute_add('tank',
        case when others > 0 then array(select key::uuid from jsonb_each_text(m.claims)) else array[p_user] end, p_match::text);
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
      -- 이긴 팀만 보냈다: 다른 사람의 결과를 기다린다 (_tank_match_due)
      update public.tank_matches set turns = p_turns, claim_at = coalesce(claim_at, now()) where id = p_match;
    end if;
  elsif m.state = 'recorded' and p_claim = m.winner and coalesce(mine, p_claim) = p_claim then
    -- 기록된 뒤에 같은 결과를 보낸 사람 (끝까지 남은 사람): 시아코인 · 판 수
    perform public._tank_match_pay(p_match, p_user);
  end if;
  perform public._tank_match_settle(p_user);
  select state, winner into m.state, c from public.tank_matches where id = p_match;
  -- 하루 미션: 이번 호출로 그 사람에게 판이 주어졌으면 (_tank_match_pay 가 더했다) 오늘 미션 + 이번에 받은 코인 · 깬 미션
  if not was_paid and exists (select 1 from public.tank_matches where id = p_match and p_user = any(paid))
     and public._mission_const('tank') is not null then
    select * into gm1 from public.game_missions where user_id = p_user and game = 'tank' and day = d;
    if gm1.user_id is not null then
      v_mis := public._mission_view('tank', d, gm1.stats, gm1.done, gm1.bonus, gm1.coins, gm1.coins - coalesce(gm0.coins, 0),
        array(select x from unnest(gm1.done) x where not (x = any (coalesce(gm0.done, '{}'::text[])))));
    end if;
  end if;
  return jsonb_build_object(
    'recorded', m.state = 'recorded',
    'pending', m.state = 'open' and p_claim in (0, 1),
    'disputed', m.state = 'disputed',
    'winner', c,
    'gotCoin', exists (select 1 from public.sia_coin_logs where user_id = p_user and game = 'tank' and ref = m.room_id || ':' || m.game_no),
    'missions', v_mis);
end $$;
revoke all on function public.tank_match_report_verified(uuid, uuid, int, int, int, jsonb) from public, anon, authenticated;
grant execute on function public.tank_match_report_verified(uuid, uuid, int, int, int, jsonb) to service_role;
