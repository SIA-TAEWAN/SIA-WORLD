-- 시아탱크 빠른 대전 + 실력 점수 (games/tank/PRD.md '빠른 대전').
--
-- 줄 · 짝짓기는 시아대전과 같은 것을 쓴다: quick_seeks · _quick_seek · _quick_open (규칙은 20261225145711_war_quick.sql 맨 위).
-- 점수 숫자도 같은 것: _rating_const · _rating_gain · _rating_tier (20261225121802_wall_quick.sql).
--
-- 무엇이 생기나
--   tank_quick(ver, how, drop)   찾기 한 걸음 (화면이 2초마다 부른다) · 그만 찾기('stop') · 쉬기('rest', 화면을 가렸다).
--                                내가 낀 빠른 대전 판이 이미 시작됐으면 무엇을 물었든 {"state":"play","room":방} 으로 답한다 — 아래 '시작된 판은 서버가 알려 준다'
--   tank_quick_seat(code, tank)  짝이 된 두 사람이 저마다 부른다: 그 짝의 방에 앉는다 (먼저 부른 사람이 방을 만든다)
--   tank_quick_room()            내가 낀, 지금 하고 있는 빠른 대전 판의 방 (없으면 null) — 새로고침한 기기가 판으로 돌아갈 때 읽는다
--   tank_match_status(room, no)  내가 낀 온라인 판이 지금 어떻게 됐나 (읽기만, 보통 방도) — 아래 '비웠다 돌아온 기기'
--   rooms.quick_code             빠른 대전 방 표시 (짝의 code). 보통 방은 null
--   quick_seeks.pick             짝이 된 사람이 고른 탱크 — 판이 시작될 때까지 여기에만 있다 (기기가 읽지 못하는 표)
--   tank_matches.quick_at · rated · rated_at
--                                빠른 대전 판 표시(짝이 된 때) · 점수 결과 {"by": [[0팀 전, 후], [1팀 전, 후]]} 또는 {"skip": "pair" | "gone"} · 점수를 매긴 때.
--                                팀(0 · 1) 순서로 적고 사람 id 는 적지 않는다.
--   player_points.rating · rated_wins · rated_losses · rating_at
--                                실력 점수 (1000 에서 시작) · 점수에 들어간 승 · 패 · 지금 점수가 된 때.
--                                (points 는 그대로 1,000 고정이다 — 035_tank_fixed_points.sql. 아이템 포인트이지 실력이 아니다)
--   tank_rating_ranking          실력 점수 순 랭킹 (뷰, 관리자는 빠진다 — rank_profiles)
--
-- 흐름
--   1. 두 기기가 tank_quick 을 2초마다 부른다 → 서버가 두 사람을 짝짓는다 (같은 code · 자리 0 / 1).
--   2. 저마다 tank_quick_seat(code, 고른 탱크) → 그 짝의 방에 앉는다. 방은 대기실 목록에 나오지 않는다
--      (lobby '~quick' — 주소의 ?l= 로는 고를 수 없는 이름이다. 화면은 방 id 로 읽는다).
--   3. 두 기기가 방 채널에서 서로 보이면 둘 중 누구든 start_game 을 부른다. 빠른 대전 방의 start_game 은
--        · 그 방의 첫 판만 · 두 사람이 다 앉아 있을 때만 · 짝이 아직 살아 있을 때만 연다 (_quick_open — 한 번만 된다)
--        · 설정은 서버가 정한다: 랜덤 맵 · 일반 모드 · 바람 보통 · 1.5배 · 아이템 없음 · 팀 = 서버가 정한 자리
--        · 두 사람이 고른 탱크를 이때 방에 적는다 (그 전에는 두 자리 모두 '랜덤'으로 보인다)
--        · 판에 quick_at 을 적는다 = 점수가 걸린 판
--      방에서 방장이 고칠 수 있는 것(맵 · 모드 · 속도 · 팀)은 시작할 때 덮어쓰므로 빠른 대전 판에 닿지 않는다.
--   4. 판은 보통 온라인 판과 똑같이 흐른다 (기기끼리 턴을 주고받고, 끝나면 tank-finish 가 다시 돌려 tank_match_report_verified).
--   5. 판이 전적에 들어가는 그때 (_tank_match_record) 점수가 움직인다 (_tank_rate).
--
-- 빠른 대전 방에 앉는 길은 tank_quick_seat 하나다
--   join_room 은 빠른 대전 방을 받지 않는다 (자리에 없는 사람에게는 '없는 방'). 그래서 그 방의 두 자리는 서버가 짝지은 두 사람이고,
--   상대를 골라 점수를 주고받을 수 없다. 판이 끝난 방은 다시 시작되지 않는다 ('한 판 더'는 고른 상대와의 판이다).
--   상대의 탱크를 보고 고르지도 못한다: 방 줄(rooms)은 누구나 읽으므로 고른 탱크는 시작할 때까지 방에 적지 않고 (quick_seeks.pick),
--   앉은 뒤에는 바꿀 수 없다 (다시 앉아도 그대로이고, update_player 는 빠른 대전 방에서 아무것도 하지 않는다).
--
-- 시작된 판은 서버가 알려 준다 (tank_quick 의 답 'play') — 기기가 판이 열린 줄 모르고 떠나는 일이 없게
--   한쪽이 만나기를 그만두는(그만 찾기 · 화면 가림 · 못 만남 알림) 바로 그때 다른 쪽이 판을 시작할 수 있다. 그만둔 기기가 모르고 떠나면
--   서버에는 그 사람이 낀 판이 열려 있고, 그 판은 AI 가 자리를 이어받아 끝까지 가서 전적 · 점수로 기록된다.
--   start_game 과 tank_quick 은 같은 잠금(quick:tank) 아래에서 차례로 돈다. 그래서 둘 중 하나다:
--     · 그만두기가 먼저 닿았다 → 두 줄의 짝이 풀린다. 뒤에 온 start_game 은 _quick_open 에서 'no pair' 로 거절된다 (판이 없다)
--     · start_game 이 먼저 닿았다 → 판이 열렸다. 뒤에 온 tank_quick 은 (무엇을 물었든) {"state":"play","room":방} 으로 답하고,
--       기기는 찾기를 멈추고 그 판으로 들어간다. 찾는 걸음에서는 줄을 건드리지 않는다 (판 중에 다른 상대와 짝이 되지 않게).
--   '내가 낀, 지금 하고 있는 판' (_tank_quick_live): 빠른 대전 방이 게임 중이고 · 내 자리가 있고 · 내가 나간 사람(gone)이 아니고 ·
--   그 판에 내 결과를 아직 보내지 않았고 · 방의 신호가 2분 안에 있었다. 판이 끝났거나 내가 나간 뒤에는 보통 찾기로 돌아간다.
--   신호가 2분 없는 방은 아무도 없는 방이라 sweep_rooms 가 지운다 (아직 지우지 않았어도 하고 있는 판이 아니다).
--   이것을 서버 시각으로 정하고 기기는 방 줄의 시각을 보지 않는다: 시계가 몇 분 빠른 기기는 하던 판을 오래된 판으로 보고 스스로 나가게 된다.
--   떠나는 기기가 대기 중인 방에서 자리를 빼는 것은 예전부터 있던 leave_room 이다 (못 빼도 그 방은 시작되지 않고 2분 뒤 치워진다).
--
-- 옛 판본 탭
--   판본(CLIENT_VERSION)이 다른 두 기기는 같은 판을 다르게 계산하므로 같은 판본끼리만 짝이 된다 (_quick_seek 의 ver). 새 판본이 나온 뒤에도 열려 있는
--   옛 탭은 아무리 찾아도 만날 사람이 없다 → 찾는 걸음에서 지금 판본 (_tank_const 'client') 이 아니면 'old rules' 로 거절하고, 화면이 새로고침을 권한다.
--   그만 찾기 · 쉬기는 옛 탭도 된다. CLIENT_VERSION 을 올릴 때는 같은 푸시에서 _tank_const 의 client 도 올린다 (games/tank/tests/quick-sql.test.ts 가 견준다).
--
-- 비웠다 돌아온 기기 (tank_match_status)
--   화면을 가렸거나 연결이 끊겼던 기기는 방의 다른 기기에게 판 상태를 먼저 청한다. 아무도 답하지 않으면 (상대도 비웠다 · 나갔다 · 판이 끝나고 방도 나갔다)
--   가진 상태로 혼자 이어 가기 전에 서버에 묻는다: 이미 끝난 판을 이어서 끝내면 다른 결과를 보내게 되고, 그러면 제대로 끝낸 사람의 판까지 기록되지 않는다 (disputed).
--     open     아무도 결과를 보내지 않았다 → 이어 간다
--     claimed  다른 사람의 결과만 와 있다 (내 결과는 아직) — 얼마나 비웠는지는 기기가 보고 정한다 (games/tank/src/net/online.ts CLAIM_TRUST_MS)
--     sent     내 결과는 이미 보냈다 · win · lose = 전적에 들어간 판의 내 승패 · draw · disputed
--     none     그런 판이 없다, 또는 내가 낀 판이 아니다 (남의 판은 있는지도 알려 주지 않는다)
--
-- 점수 규칙 — 전적에 들어가는 판에서만, 들어가는 그때 (_tank_match_record)
--   빠른 대전 판만. 방에서 한 판은 점수가 없다 (아는 사람끼리 점수를 주고받지 못하게).
--   이긴 사람 +g, 진 사람 −g (g = _rating_gain: 1 이상, 실력이 같으면 16, 0점 아래로는 안 내려간다).
--   승패는 전적과 같다: 도중에 나간 사람의 탱크는 AI 가 이어받고, 그 판이 끝난 대로 정해진다.
--   무승부 · 기기마다 결과가 어긋난 판 · 20초 안에 끝난 판은 전적처럼 점수도 없다.
--   이긴 사람만 결과를 보낸 판은 전적과 같이 늦게 반영된다 (상대가 스스로 나갔으면 3분, 아니면 한 시간쯤 뒤 — 20261224234418_tank_claim_settle.sql).
--   같은 두 사람의 빠른 대전은 하루(한국 시간) 10판까지만 점수에 들어간다 — 그 뒤 판은 전적 · 해피코인만 (rated = {"skip":"pair"}).
--   해피코인은 그대로다: 빠른 대전 판도 온라인 판 하나로 _tank_match_pay 가 주던 그대로. 새로 주는 것은 없다.
--
-- 다시 정의하는 함수 (이전 최신 정의):
--   start_game(uuid, text, bigint)     — 189_require_open.sql 그대로 + 빠른 대전 방
--   join_room(uuid, jsonb)             — 189_require_open.sql 그대로 + 빠른 대전 방은 받지 않는다
--   update_player(uuid, jsonb)         — 065_tank_room_auth.sql 그대로 + 빠른 대전 방에서는 아무것도 하지 않는다
--   _tank_match_record(uuid, int)      — 185_tank_verify.sql 그대로 + 빠른 대전 판의 점수 (_tank_rate)
--   tank_match_report_verified(…)      — 20261224234418_tank_claim_settle.sql 그대로 + 결과에 quick · rated · team
--   _tank_const(text)                  — 20261224234418_tank_claim_settle.sql 그대로 + client
--
-- 확인: cd games/tank && npm run pgcheck -- <pglite 폴더>

alter table public.rooms add column if not exists quick_code text check (quick_code is null or quick_code ~ '^[a-z0-9]{4,24}$');
create unique index if not exists rooms_quick_code_key on public.rooms (quick_code) where quick_code is not null;
-- 짝이 된 뒤 시작할 때까지 맡아 두는 고른 탱크 (tank_quick_seat 이 적고 start_game 이 방에 옮긴다). 줄이 다른 짝으로 넘어가면 그 방에 앉을 때 다시 적힌다
alter table public.quick_seeks add column if not exists pick text;
alter table public.tank_matches add column if not exists quick_at timestamptz;
alter table public.tank_matches add column if not exists rated jsonb;
alter table public.tank_matches add column if not exists rated_at timestamptz;
-- 같은 두 사람의 오늘 점수 판 세기 (_tank_rate)
create index if not exists tank_matches_rated_idx on public.tank_matches (rated_at) where quick_at is not null;
alter table public.player_points add column if not exists rating int not null default 1000 check (rating >= 0);
alter table public.player_points add column if not exists rated_wins int not null default 0 check (rated_wins >= 0);
alter table public.player_points add column if not exists rated_losses int not null default 0 check (rated_losses >= 0);
alter table public.player_points add column if not exists rating_at timestamptz;

-- _tank_const: 20261224234418_tank_claim_settle.sql 그대로 + client (이 파일 맨 위 '옛 판본 탭')
create or replace function public._tank_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'rules' then 2          -- supabase/functions/_shared/tank/replay.ts TANK_RULES
    when 'client' then 6         -- games/tank/src/net/room.ts CLIENT_VERSION (빠른 대전을 찾을 수 있는 기기 판본)
    when 'min_sec' then 20       -- 이보다 짧은 온라인 판은 기록하지 않는다 (예전 end_game 과 같게)
    when 'target_min_sec' then 8 -- 백발백중 판은 다섯 발 · 날아가는 시간이 있다
    when 'pending_min' then 3    -- 이긴 쪽만 보낸 결과를 기다리는 분
    when 'settle_min' then 60    -- 이긴 쪽만 보냈고 나머지가 스스로 나가지 않았으면, 판을 연 뒤 이만큼(분) 지나야 기록한다 (20261224234418 맨 위의 계산)
    when 'turn_ms' then 1000     -- 한 턴에 적어도 걸리는 시간 (다시 돌린 턴 수 × 이 값보다 빨리 온 결과는 받지 않는다)
    when 'budget' then 1000      -- 아이템 포인트 (START_POINTS)
    when 'slots' then 3          -- 아이템 칸 (ITEM_SLOTS)
  end
$$;
revoke all on function public._tank_const(text) from public, anon, authenticated;

-- 내가 낀, 지금 하고 있는 빠른 대전 판의 방 (없으면 빈 줄). 뜻은 이 파일 맨 위 '시작된 판은 서버가 알려 준다'
create or replace function public._tank_quick_live(p_user uuid) returns public.rooms
language sql stable security definer set search_path = public as $$
  select r.* from public.rooms r
  where r.quick_code is not null and r.status = 'playing'
    and r.players @> jsonb_build_array(jsonb_build_object('id', p_user::text))
    and not (p_user::text = any (r.gone))
    -- 신호가 끊긴 방 (sweep_rooms 와 같은 2분 — games/tank/tests/quick-sql.test.ts 가 견준다)
    and r.updated_at > now() - interval '2 minutes'
    and not exists (select 1 from public.tank_matches m where m.room_id = r.id and m.game_no = r.game_no and m.claims ? p_user::text)
  order by r.started_at desc nulls last
  limit 1
$$;
revoke all on function public._tank_quick_live(uuid) from public, anon, authenticated;

-- 새로고침한 기기가 하던 빠른 대전 판으로 돌아갈 때 읽는다 (읽기만 한다. 방 줄은 누구나 읽을 수 있다 — rooms 정책)
--   → 방 줄 (jsonb) 또는 null
create or replace function public.tank_quick_room() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.rooms;
begin
  if auth.uid() is null then return null; end if;
  r := public._tank_quick_live(auth.uid());
  if r.id is null then return null; end if;
  return to_jsonb(r);
end $$;
revoke all on function public.tank_quick_room() from public, anon;
grant execute on function public.tank_quick_room() to authenticated;

-- 내가 낀 온라인 판이 지금 어떻게 됐나 (읽기만 한다 — 그래서 게임이 닫힌 뒤에도 답한다). 답의 뜻은 이 파일 맨 위 '비웠다 돌아온 기기'
create or replace function public.tank_match_status(p_room uuid, p_game_no int) returns text
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); m public.tank_matches; t int;
begin
  if me is null then raise exception 'need login'; end if;
  select * into m from public.tank_matches where room_id = p_room and game_no = p_game_no;
  if m.id is null then return 'none'; end if;
  select (e->>'team')::int into t from jsonb_array_elements(m.players) e where e->>'id' = me::text limit 1;
  if t is null then return 'none'; end if;
  if m.state = 'recorded' then return case when m.winner = t then 'win' else 'lose' end; end if;
  if m.state <> 'open' then return m.state; end if;
  if m.claims ? me::text then return 'sent'; end if;
  return case when m.claims <> '{}'::jsonb then 'claimed' else 'open' end;
end $$;
revoke all on function public.tank_match_status(uuid, int) from public, anon;
grant execute on function public.tank_match_status(uuid, int) to authenticated;

-- 빠른 대전 찾기 한 걸음 (화면이 2초마다) · 그만 찾기 · 쉬기. p_ver = 기기의 판본 (CLIENT_VERSION — 지금 판본이 아니면 찾지 못한다: 'old rules')
-- → _quick_seek 의 답 + 짝이면 name · rating (상대 닉네임 · 점수) + mine (내 점수)
--   내가 낀 판이 이미 시작됐으면 {"state": "play", "room": 방 줄, "mine"} (무엇을 물었든)
create or replace function public.tank_quick(p_ver int, p_how text default null, p_drop text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); mine int; q jsonb; live public.rooms; start int := (public._rating_const()->>'start')::int;
begin
  -- 그만 찾기 · 쉬기는 게임이 닫힌 뒤에도 돼야 한다 (내 줄을 닫을 뿐이다)
  if p_how is null then perform public._require_open('tank'); end if;
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if (p_how is not null and p_how not in ('stop', 'rest')) or (p_how is null and (p_ver is null or p_ver < 1))
     or (p_drop is not null and p_drop !~ '^[a-z0-9]{4,24}$') then
    raise exception 'bad game';
  end if;
  if p_how is null and p_ver is distinct from public._tank_const('client') then raise exception 'old rules'; end if;
  select rating into mine from public.player_points where user_id = me;
  mine := coalesce(mine, start);
  -- start_game 과 같은 잠금 아래에서 본다 (_quick_seek 도 같은 잠금을 다시 잡는다 — 한 트랜잭션 안에서는 그냥 지나간다)
  perform pg_advisory_xact_lock(hashtext('quick:tank'));
  live := public._tank_quick_live(me);
  -- 판 중에 찾는 걸음: 줄을 건드리지 않는다 (다른 상대와 짝이 되면 안 된다)
  if live.id is not null and p_how is null then
    return jsonb_build_object('state', 'play', 'room', to_jsonb(live), 'mine', mine);
  end if;
  q := public._quick_seek('tank', me, coalesce(p_ver, 0), mine, p_how, p_drop, null);
  -- 그만 찾기 · 쉬기가 판이 열린 뒤에 닿았다: 줄은 닫되 (열린 판의 짝은 건드리지 않는다) 판이 있다고 알린다
  if live.id is not null then
    return jsonb_build_object('state', 'play', 'room', to_jsonb(live), 'mine', mine);
  end if;
  if q->>'state' = 'pair' then
    q := q || jsonb_build_object(
      'name', (select nickname from public.profiles where id = (q->>'peer')::uuid),
      'rating', coalesce((select rating from public.player_points where user_id = (q->>'peer')::uuid), start));
  end if;
  return q || jsonb_build_object('mine', mine);
end $$;
revoke all on function public.tank_quick(int, text, text) from public, anon;
grant execute on function public.tank_quick(int, text, text) to authenticated;

-- 짝이 된 방에 앉는다 (두 사람이 저마다 부른다). → 방 줄
--   · 짝이 살아 있을 때만: 내 줄과 상대 줄이 서로를 같은 code 로 가리키고, 판이 아직 열리지 않았다. 아니면 'no pair'
--   · 자리: 아이템 없음, 팀 = 서버가 정한 자리. 탱크는 '랜덤'으로 적고, 고른 것(못 쓰는 탱크는 막지 않고 랜덤으로 고친다 — _tank_clean_seat)은
--     내 줄(pick)에 둔다 — 방 줄은 누구나 읽으므로, 먼저 앉은 사람의 탱크를 보고 고르지 못하게
--   · 다시 불러도 자리는 그대로다 (앉은 뒤에는 탱크를 바꾸지 못한다)
create or replace function public.tank_quick_seat(p_code text, p_tank text) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); nick text; s public.quick_seeks; o public.quick_seeks; r public.rooms; p jsonb;
begin
  perform public._require_open('tank');
  if me is null then raise exception 'need login'; end if;
  select nickname into nick from public.profiles where id = me;
  if nick is null then raise exception 'need login'; end if;
  if p_code is null or p_code !~ '^[a-z0-9]{4,24}$' then raise exception 'bad game'; end if;
  -- 줄 → 방 차례로 잠근다 (start_game 과 같은 차례)
  perform pg_advisory_xact_lock(hashtext('quick:tank'));
  select * into s from public.quick_seeks where game = 'tank' and user_id = me;
  if s.user_id is null or s.peer is null or s.code is distinct from p_code or s.opened_at is not null then raise exception 'no pair'; end if;
  select * into o from public.quick_seeks where game = 'tank' and user_id = s.peer;
  if o.user_id is null or o.peer is distinct from me or o.code is distinct from p_code or o.opened_at is not null then raise exception 'no pair'; end if;
  select * into r from public.rooms where quick_code = p_code for update;
  if found and exists (select 1 from jsonb_array_elements(r.players) x where x->>'id' = me::text) then return r; end if;
  p := public._tank_clean_seat(jsonb_build_object('id', me::text, 'name', nick, 'tank', coalesce(p_tank, 'random'), 'items', '[]'::jsonb))
       || jsonb_build_object('team', s.seat, 'ready', true);
  update public.quick_seeks set pick = p->>'tank' where game = 'tank' and user_id = me;
  p := p || jsonb_build_object('tank', 'random');
  if r.id is null then
    insert into public.rooms (lobby, name, map, mode, wind, speed, players, host_id, quick_code)
      values ('~quick', '빠른 대전', 'random', 'normal', 'normal', 1.5, jsonb_build_array(p), me::text, p_code)
      returning * into r;
  elsif r.status <> 'waiting' or r.game_no <> 0 or jsonb_array_length(r.players) <> 1
        or exists (select 1 from jsonb_array_elements(r.players) x where x->>'id' <> s.peer::text) then
    -- 이미 시작했거나 끝난 방 · 짝이 아닌 사람이 앉아 있는 방
    raise exception 'no pair';
  else
    update public.rooms set players = r.players || jsonb_build_array(p), updated_at = now() where id = r.id returning * into r;
  end if;
  return r;
end $$;
revoke all on function public.tank_quick_seat(text, text) from public, anon;
grant execute on function public.tank_quick_seat(text, text) to authenticated;

-- join_room: 189_require_open.sql 그대로 + 빠른 대전 방은 받지 않는다 (자리에 없는 사람에게는 '없는 방' — _join_room_unchecked 의 말과 같다)
create or replace function public.join_room(p_id uuid, p_player jsonb) returns public.rooms
language plpgsql security definer set search_path = public as $$
begin
  if not public._tank_in_room(p_id) then
    perform public._require_open('tank');
    if exists (select 1 from public.rooms where id = p_id and quick_code is not null) then raise exception 'room not found'; end if;
  end if;
  perform public._tank_me(p_player->>'id');
  return public._join_room_unchecked(p_id, p_player);
end $$;
revoke all on function public.join_room(uuid, jsonb) from public, anon;
grant execute on function public.join_room(uuid, jsonb) to authenticated;

-- update_player: 065_tank_room_auth.sql 그대로 + 빠른 대전 방에서는 아무것도 하지 않는다 (앉은 뒤에는 탱크 · 팀을 바꾸지 못한다)
create or replace function public.update_player(p_id uuid, p_player jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._tank_me(p_player->>'id');
  if exists (select 1 from public.rooms where id = p_id and quick_code is not null) then return; end if;
  perform public._update_player_unchecked(p_id, p_player);
end $$;
revoke all on function public.update_player(uuid, jsonb) from public, anon;
grant execute on function public.update_player(uuid, jsonb) to authenticated;

-- start_game: 189_require_open.sql 그대로 + 빠른 대전 방 (이 파일 맨 위 '흐름' 3)
create or replace function public.start_game(p_id uuid, p_host text, p_seed bigint) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare r public.rooms; sd bigint; e jsonb; seats jsonb := '[]'::jsonb; qc text; q jsonb;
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

-- 빠른 대전 판 하나의 점수 (_tank_match_record 만 부른다 — 그 판을 전적에 넣은 바로 뒤, 같은 트랜잭션)
create or replace function public._tank_rate(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.tank_matches; w uuid; l uuid; rw int; rl int; gain int; n int; res jsonb; t timestamptz := clock_timestamp();
  cap int := (public._rating_const()->>'pairPerDay')::int;
  re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  select * into m from public.tank_matches where id = p_id;
  if m.id is null or m.quick_at is null or m.rated is not null or m.state <> 'recorded' or m.winner is null or m.winner not in (0, 1) then
    return m.rated;
  end if;
  -- 빠른 대전 판은 두 사람 · 팀 0 과 1 이다 (start_game 이 그렇게 연다)
  if jsonb_array_length(m.players) = 2 then
    select (e->>'id')::uuid into w from jsonb_array_elements(m.players) e where (e->>'team')::int = m.winner and (e->>'id') ~ re limit 1;
    select (e->>'id')::uuid into l from jsonb_array_elements(m.players) e where (e->>'team')::int <> m.winner and (e->>'id') ~ re limit 1;
  end if;
  if w is null or l is null or w = l then
    res := jsonb_build_object('skip', 'gone');
  else
    -- 같은 두 사람의 판은 한 번에 하나씩 (오늘 판 수 세기 → 두 줄 고치기)
    perform pg_advisory_xact_lock(hashtext('tank-rate:' || least(w::text, l::text) || ':' || greatest(w::text, l::text)));
    select count(*) into n from public.tank_matches x
    where x.quick_at is not null and x.rated ? 'by' and x.id <> p_id
      and x.rated_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul')
      and x.players @> jsonb_build_array(jsonb_build_object('id', w::text))
      and x.players @> jsonb_build_array(jsonb_build_object('id', l::text));
    if n >= cap then
      res := jsonb_build_object('skip', 'pair');
    else
      -- 두 사람의 줄을 id 순으로 잠근다. 줄은 _tank_match_record 가 방금 만들었다 (캐릭터를 지운 사람은 줄이 없다 → 점수 없음)
      perform 1 from public.player_points where user_id in (w, l) order by user_id for update;
      select rating into rw from public.player_points where user_id = w;
      select rating into rl from public.player_points where user_id = l;
      if rw is null or rl is null then
        res := jsonb_build_object('skip', 'gone');
      else
        gain := public._rating_gain(rw, rl);
        update public.player_points set rating = rw + gain, rated_wins = rated_wins + 1, rating_at = t, updated_at = t where user_id = w;
        update public.player_points set rating = greatest(0, rl - gain), rated_losses = rated_losses + 1, rating_at = t, updated_at = t where user_id = l;
        -- 팀 순서 [0, 1] 로 적는다 (사람 id 는 점수 결과에 남기지 않는다)
        res := jsonb_build_object('by', case when m.winner = 0
          then jsonb_build_array(jsonb_build_array(rw, rw + gain), jsonb_build_array(rl, greatest(0, rl - gain)))
          else jsonb_build_array(jsonb_build_array(rl, greatest(0, rl - gain)), jsonb_build_array(rw, rw + gain)) end);
      end if;
    end if;
  end if;
  update public.tank_matches set rated = res, rated_at = t where id = p_id;
  return res;
end $$;
revoke all on function public._tank_rate(uuid) from public, anon, authenticated;

-- _tank_match_record: 185_tank_verify.sql 그대로 + 빠른 대전 판의 점수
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
  -- 빠른 대전 판: 전적에 들어간 그 판에서만 점수가 움직인다 (해피코인 · 미션과는 따로다)
  if m.quick_at is not null then perform public._tank_rate(p_id); end if;
  for k in select key from jsonb_each_text(m.claims) where value::int = c loop
    perform public._tank_match_pay(p_id, k::uuid);
  end loop;
end $$;
revoke all on function public._tank_match_record(uuid, int) from public, anon, authenticated;

-- ---------- tank-finish (service_role): 한 사람이 다시 돌려 본 결과 ----------
-- 20261224234418_tank_claim_settle.sql 그대로 + 결과에 quick (빠른 대전 판인가) · rated (그 판의 점수 결과, 아직이면 null) · team (보낸 사람의 팀)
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
      -- 먼저 결과를 보내고 자리에 없는 사람의 코인이 간격 때문에 빠졌으면 다음 cron 이 준다
      perform public._tank_match_owe(p_match);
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
  select state, winner, rated into m.state, c, m.rated from public.tank_matches where id = p_match;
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
    'missions', v_mis,
    'quick', m.quick_at is not null, 'rated', m.rated, 'team', me_team);
end $$;
revoke all on function public.tank_match_report_verified(uuid, uuid, int, int, int, jsonb) from public, anon, authenticated;
grant execute on function public.tank_match_report_verified(uuid, uuid, int, int, int, jsonb) to service_role;

-- 실력 점수 순 랭킹: 점수에 들어간 판이 하나라도 있는 사람 (관리자는 빠진다). 같은 점수면 먼저 그 점수가 된 사람이 위.
-- 열은 wall_rating_ranking · war_rating_ranking 과 같다 (랭킹 창이 같은 함수로 읽는다 — shared/ranking-dialog.js getRatingRanking)
create or replace view public.tank_rating_ranking as
  select r.user_id, p.nickname, r.rating,
    public._rating_tier(r.rating)->>'name' as tier, public._rating_tier(r.rating)->>'id' as tier_id,
    r.rated_wins as wins, r.rated_losses as losses, r.rating_at as reached_at,
    (row_number() over (order by r.rating desc, r.rating_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.player_points r join public.rank_profiles p on p.id = r.user_id
  where r.rated_wins + r.rated_losses > 0;
revoke all on public.tank_rating_ranking from anon, authenticated;
grant select on public.tank_rating_ranking to anon, authenticated;
