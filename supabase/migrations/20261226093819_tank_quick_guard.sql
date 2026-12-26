-- 시아탱크 빠른 대전: 상대가 모르는 점수 판을 만들지 못하게
--
-- 점수 판은 한쪽 기기의 start_game 하나로 열리고, 상대는 서버의 답('play' — tank_quick · tank_quick_room)으로 판이 있다는 것을 안다.
-- 그 답을 받을 수 없는 사람은 본 적 없는 판에서 진다 (그 사람의 탱크는 AI 가 두거나, 상대가 지어낸 기록에 '시간 초과'로 적힌다).
--
-- 1. 짝이 된 뒤 사라진 사람과는 판이 열리지 않는다 (start_game)
--    두 사람이 앉은 뒤 한쪽의 기기가 꺼지거나 끊기면 '그만 찾기'가 서버에 닿지 않아 짝이 그대로 남는다. 짝을 푸는 것(만나지 못한 지 meetMs 20초)은
--    누군가 _quick_seek 를 부를 때 하는 일이라, 남은 쪽이 찾기를 부르지 않고 기다렸다가 몇 분 뒤에 start_game 을 부르면 판이 열렸다.
--    그래서 상대가 staleMs(8초) 안에 서버를 불렀고 (화면은 만나는 동안에도 2초마다 부른다) 짝이 된 지 meetMs 안일 때만 연다.
--    거절은 예전부터 있던 'no pair' 다: 화면은 못 만난 것으로 알리고 이어서 찾는다. 상대가 사라진 것이면 실패로 세지 않는다 (_quick_seek).
--    (화면은 상대가 방 채널에 보일 때만, 짝이 된 지 12초 안에만 시작한다. 이것은 화면이 고쳐졌거나 접속 표시가 늦을 때의 확인이다.
--     시아대전은 판이 열린 뒤 30초 안에 들어와야 하는 것(war_pvp_join), 시아벽바둑은 6초 안의 확인이 같은 일을 한다.)
--
-- 2. 빠른 대전 방에서 end_game 은 부른 사람만 나간 것으로 적는다 (end_game — quit_game 과 같다: 둘 다 끝냈으면 방이 지워진다)
--    _tank_quick_live 는 방이 게임 중인 것으로 '하고 있는 판'을 안다. end_game 은 방에 앉은 사람이면 누구나 판 중에도 방을 닫을 수 있어서,
--    고친 기기가 start_game 바로 뒤에 end_game(방, 1, '{}') 을 부르면 방이 지워지고 상대는 판이 있었는지도 모른 채 다시 찾았다.
--    고친 기기는 20초 뒤 지어낸 기록으로 '내가 이김'을 보내고, 60분 뒤 상대의 점수 · 전적이 내려갔다.
--    이제 판을 끝낸 사람에게는 그 판을 더 알리지 않고, 끝내지 않은 사람에게는 계속 알린다 (판 중에 끊겼다 돌아온 사람도 그 판의 결과를 본다).
--    빠른 대전 방은 다시 시작되지 않으므로 대기 중으로 돌릴 까닭이 없다. 방에서 하는 판은 그대로다 (점수가 없고, 끝나면 게임방으로 돌아가 다시 시작한다).
--
-- 남는 것: 판이 열리는 순간 연결이 끊겨 2분 넘게 돌아오지 못한 사람. 신호가 없는 방은 2분 뒤 없는 방으로 치므로(_tank_quick_live · sweep_rooms),
--    상대가 고친 기기여서 신호를 보내지 않으면 그 판을 알릴 길이 없다. 정상 화면은 판 중에도 결과 화면에서도 30초마다 신호를 보낸다.
--    끊는 것은 상대가 고를 수 없고, 정상 화면과 하던 판이라도 2분을 비우면 AI 가 둔 결과로 기록된다.
--
-- 20261225172149 머리말의 '상대를 골라 점수를 주고받을 수 없다'는 앉는 길 이야기다. 찾는 사람이 적을 때 한 사람의 두 계정이 같이 찾으면 서로 만날 수 있다 —
--    그것을 묶는 것은 같은 두 사람의 점수 판 하루 10판이다 (_rating_const).
--
-- 다시 정의하는 함수 (이전 최신 정의):
--   start_game(uuid, text, bigint)      — 20261225172149_tank_quick.sql 그대로 + 1
--   end_game(uuid, int, text[], int)    — 185_tank_verify.sql 그대로 + 2
--
-- 테스트 모드의 같은 규칙: games/tank/src/net/localQuick.ts startGame · endGame. 확인: cd games/tank && npm run pgcheck -- <pglite 폴더>

create or replace function public.start_game(p_id uuid, p_host text, p_seed bigint) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare r public.rooms; sd bigint; e jsonb; seats jsonb := '[]'::jsonb; qc text; q jsonb; k jsonb := public._quick_const(); t timestamptz;
begin
  perform public._require_open('tank');
  perform public._tank_me(p_host);
  perform public._tank_match_settle(auth.uid());
  select quick_code into qc from public.rooms where id = p_id;
  if qc is not null then
    -- 줄 → 방 차례로 잠근다 (tank_quick_seat 과 같은 차례. tank_quick 은 같은 줄 잠금 아래에서 방을 읽기만 한다)
    perform pg_advisory_xact_lock(hashtext('quick:tank'));
    select * into r from public.rooms where id = p_id for update;
    -- 첫 판만 · 두 사람이 다 앉아 있을 때만 (한 판이 끝난 방은 다시 시작되지 않는다)
    if not found or r.status <> 'waiting' or r.game_no <> 0 or jsonb_array_length(r.players) <> 2
       or not exists (select 1 from jsonb_array_elements(r.players) x where x->>'id' = p_host) then
      raise exception 'no pair';
    end if;
    -- 상대의 기기가 아직 찾고 있을 때만: staleMs 안에 서버를 불렀고 (화면은 만나는 동안에도 2초마다 부른다) 짝이 된 지 meetMs 안
    t := clock_timestamp();
    if not exists (select 1 from public.quick_seeks o where o.game = 'tank' and o.peer = auth.uid() and o.code = qc
        and o.touched_at >= t - make_interval(secs => (k->>'staleMs')::numeric / 1000)
        and o.paired_at >= t - make_interval(secs => (k->>'meetMs')::numeric / 1000)) then
      raise exception 'no pair';
    end if;
    -- 짝이 아직 살아 있을 때만, 한 번만 (풀렸거나 이미 열었으면 'no pair')
    q := public._quick_open('tank', auth.uid(), qc);
    if not exists (select 1 from jsonb_array_elements(r.players) x where x->>'id' = q->>'peer') then raise exception 'no pair'; end if;
    -- 설정은 서버가 정한다. 부른 사람이 방장이 된다 (둘 중 먼저 부른 쪽이 연다). 고른 탱크는 여기서 처음 방에 적힌다 (quick_seeks.pick)
    update public.rooms set map = 'random', mode = 'normal', wind = 'normal', speed = 1.5, host_id = p_host,
      players = (select jsonb_agg(x || jsonb_build_object('items', '[]'::jsonb, 'ready', true,
                   'tank', coalesce((select k.pick from public.quick_seeks k where k.game = 'tank' and k.code = qc and k.user_id::text = x->>'id'), 'random'),
                   'team', case when x->>'id' = p_host then (q->>'seat')::int else 1 - (q->>'seat')::int end) order by ord)
                 from jsonb_array_elements(r.players) with ordinality as t(x, ord))
      where id = p_id;
  end if;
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
  insert into public.tank_matches (room_id, game_no, seed, rules, map, mode, wind, players, practice, quick_at)
  values (r.id, r.game_no, sd, public._tank_const('rules'), r.map, coalesce(r.mode, 'normal'), coalesce(r.wind, 'normal'), r.players, r.map = 'target',
    case when qc is not null then (q->>'paired_at')::timestamptz end)
  on conflict (room_id, game_no) do update set
    seed = excluded.seed, rules = excluded.rules, map = excluded.map, mode = excluded.mode, wind = excluded.wind,
    players = excluded.players, practice = excluded.practice, created_at = now(), claims = '{}'::jsonb, paid = '{}',
    claim_at = null, turns = null, winner = null, state = 'open',
    quick_at = excluded.quick_at, rated = null, rated_at = null;
  return r;
end $$;
revoke all on function public.start_game(uuid, text, bigint) from public, anon;
grant execute on function public.start_game(uuid, text, bigint) to authenticated;

create or replace function public.end_game(p_id uuid, p_game_no int, p_present text[], p_winner int default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.rooms; rest jsonb;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  perform public._tank_match_settle(auth.uid());
  select * into r from public.rooms where id = p_id for update;
  if not found or r.status <> 'playing' or r.game_no <> p_game_no then return; end if;
  if not exists (select 1 from jsonb_array_elements(r.players) x where x->>'id' = auth.uid()::text) then raise exception 'not in room'; end if;
  -- 빠른 대전 방: 부른 사람만 나간 것으로 적는다. 상대에게는 판이 있다고 계속 알린다 (이 파일 맨 위 2)
  if r.quick_code is not null then
    perform public._quit_game_unchecked(p_id, auth.uid()::text);
    return;
  end if;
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
