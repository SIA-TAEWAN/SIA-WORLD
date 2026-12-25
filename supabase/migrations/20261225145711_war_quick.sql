-- 시아대전 빠른 대전 + 실력 점수 (games/war/PRD.md '빠른 대전'), 그리고 게임들이 같이 쓰는 '빠른 대전 줄'.
--
-- 무엇이 생기나
--   quick_seeks            빠른 대전에서 상대를 찾는 사람의 줄 (게임 · 사람마다 하나). 서버가 여기서 두 사람을 짝짓는다.
--                          시아대전이 처음 쓰고 시아탱크가 이어 쓴다 (시아벽바둑은 판 줄이 곧 찾는 줄이라 wall-action 이 직접 짝짓는다).
--   _quick_const · _quick_fits · _quick_seek · _quick_open
--                          짝짓기 (안에서만 부른다). 숫자는 supabase/functions/_shared/rating.ts · _shared/quick.ts 와 같다
--                          (games/war/tests/quick-sql.test.ts · scripts/pg-check.ts 가 견준다).
--   war_quick(ver, how, drop)   찾기 한 걸음 (화면이 2초마다 부른다) · 그만 찾기('stop') · 쉬기('rest', 화면을 가렸다).
--                          찾기는 서버가 아는 판본(_war_const().rules × 100 + _war_pvp_const('proto'))의 기기만 한다 — 다르면 'old rules'
--                          (옛 탭 둘이 짝이 되면 판을 열어도 서로 시작하지 못하거나, 끝난 판이 'old rules' 로 거절돼 기록되지 않는다)
--   war_quick_open(code)        짝이 된 두 사람이 방에서 만났다 → 서버가 판을 연다 (판에 quick_at 이 적힌다 = 점수가 걸린 판)
--   war_pvp_void(room)          막 열린 1:1 판을 없던 일로 한다 (방 · 빠른 대전 모두) — 아래 '판 접기'
--   war_pvp_status(room)        이 판이 지금 어떻게 됐나 (방 · 빠른 대전 모두) — 비웠다 돌아온 기기가 상대에게서 답을 못 받을 때 묻는다
--   war_pvp_matches.quick_at · rated · rated_at
--                          빠른 대전 판 표시(짝이 된 때) · 점수 결과 {"by": [[청 전, 후], [홍 전, 후]]} 또는 {"skip": "pair" | "gone"} · 점수를 매긴 때.
--                          자리(청 · 홍) 순서로 적고 사람 id 는 적지 않는다.
--   war_profiles.rating · rated_wins · rated_losses · rating_at
--                          실력 점수 (1000 에서 시작) · 점수에 들어간 승 · 패 · 지금 점수가 된 때
--   war_profiles.void_n · void_at
--                          내가 열었다가 무른 판 수 · 그 셈을 시작한 때 (join_min 5분 동안만 센다 — 아래 '판 접기')
--   war_rating_ranking     실력 점수 순 랭킹 (뷰, 관리자는 빠진다 — rank_profiles)
--
-- 짝짓기 규칙 (_quick_seek) — 게임마다 한 번에 하나씩 (pg_advisory_xact_lock) 돌아간다
--   · 찾는 사람은 줄을 하나 갖는다. since = 찾기 시작한 때 (기다린 시간), touched_at = 마지막으로 부른 때.
--     staleMs(8초) 안에 부른 줄만 살아 있다 (남이 고를 수 있다). 죽은 줄은 다시 부르면 살아나고,
--     keepMs(60초) 안에 돌아오면 기다린 시간을 잇고, 그보다 오래 쉬었으면 지금부터 다시 센다.
--   · 고르기: 같은 판본(ver) · 살아 있는 줄 · 서로 차단하지 않은 사람 · 이번에 못 만난 적 없는 사람 가운데,
--     점수 차가 _quick_fits 안인 사람 (150 → 30초 뒤 400 → 50초 뒤 누구나, 둘 중 오래 기다린 쪽 기준) → 점수가 가장 가까운 사람 → 먼저 온 사람.
--   · 짝이 되면 두 줄에 같은 code(만날 방) · 자리(seat 0 · 1, 서버가 무작위로)가 적힌다. 판은 아직 없다:
--     두 기기가 그 방에서 만나 한쪽이 <game>_quick_open 을 불러야 열린다 — 그래서 한쪽이 사라졌으면 판이 시작되지 않는다.
--   · 못 만났으면 (기기가 drop 으로 알리거나 meetMs 20초가 지남) 두 줄을 풀고 기다린 시간은 그대로 둔다.
--     상대가 그동안 부르지 않았으면(사라짐) 그것으로 끝이고, 둘 다 부르고 있었는데 못 만났으면 서로를 다시 고르지 않고(avoid)
--     실패를 하나씩 센다 — maxFails(3)번이면 그 사람의 찾기를 끝낸다 (연결이 안 되는 기기가 남의 시간을 계속 쓰지 않게).
--   · 'stop' 은 내 줄을 지우고, 'rest' 는 내 줄을 죽은 줄로 만든다. 만나는 중이었으면 상대 줄을 풀어 준다. 이미 열린 판은 건드리지 않는다.
--
-- 점수 규칙 — 전적에 들어가는 판에서만, 들어가는 그때 (_war_pvp_record)
--   빠른 대전 판만. 방에서 한 판은 점수가 없다 (아는 사람끼리 점수를 주고받지 못하게) — war_pvp_open 으로 연 판에는 quick_at 이 없다.
--   이긴 사람 +g, 진 사람 −g (g = _rating_gain: 1 이상, 실력이 같으면 16, 0점 아래로는 안 내려간다). 항복 · 끊김으로 진 것도 진 것이다.
--   무승부 · 두 기기의 결과가 어긋난 판은 전적처럼 점수도 없다. 이긴 사람만 결과를 보낸 판은 전적과 같이 열두 시간쯤 뒤에 반영된다.
--   같은 두 사람의 빠른 대전은 하루(한국 시간) 10판까지만 점수에 들어간다 — 그 뒤 판은 전적 · 해피코인만 (rated = {"skip":"pair"}).
--   해피코인은 그대로다: 빠른 대전 판도 1:1 판 하나로 war_pvp_record_verified 가 주던 그대로. 새로 주는 것은 없다.
--
-- 판 접기 (war_pvp_void) — 기기는 상대가 보낸 말만 믿고 판을 접지 않는다
--   상대가 '판에 못 들어왔다'(refuse) · '만나기를 그만뒀다'(bye)고 알려 온 판을 기기가 그냥 접으면 내 보고가 없다.
--   그러면 상대 혼자 보낸 '내가 이김'(기록 [['q', 내 진영]] 하나면 된다)이 settle_min 뒤에 전적 · 점수 · 해피코인으로 기록된다.
--   그래서 기기는 접기 전에 war_pvp_void 를 부르고, 서버가 그 판을 지웠을 때(true)만 접는다. 지운 판은 누구의 기록도 되지 않는다.
--   들어가다 만 판(손님: 들어가기가 서버에 닿았는데 기기는 판을 시작하지 않았다) · 열다 만 판(방장)도 이것으로 지운다.
--   지울 수 있는 판: 손님이 아직 안 들어온 판, 또는 손님이 들어온 지 void_sec(30초) 안이고 부른 사람의 보고가 아직 없는 판.
--   30초 안에는 한 판이 끝날 수 없다 (항복한 사람의 '내가 졌다'는 바로 기록돼 더는 지울 수 없다) → 지고 있는 판을 무를 수는 없다.
--   판을 지우는 것으로 얻는 것은 '기록 없음'뿐이고, 그것은 전부터 누구나 할 수 있었다 (다른 결과를 보내면 disputed).
--   판을 연 사람이 무른 판은 '손님이 아직 안 들어온 판' 수에 join_min 동안 그대로 센다 (void_n — open_max 10):
--   열고 무르기를 되풀이해 씨앗(선공 · 사건)을 골라 가며 판을 열지 못한다. 무르기가 없던 때와 같은 한도다.
--   빠른 대전 판에는 연 지 quick_join_sec(30초) 안에만 들어갈 수 있다 (방 판은 join_min 5분 그대로):
--   들어가지 않은 판은 기록되지 않으므로, 들어가지 않은 채 판을 두다가 불리하면 끝내 들어가지 않는 것으로 기록을 피할 수 있었다.
--   정상 기기는 'start' 를 받자마자 들어간다 (못 들어가면 'refuse' 로 알려 판이 접힌다).
--   남는 것: 고친 기기는 판이 열리고 1분쯤 안에는 여전히 흔적 없이 판을 무를 수 있다 (열기 → 들어가기 30초 → 무르기 30초).
--   그 뒤에는 다른 결과를 보내 어긋나게 하는 길뿐이고, 그것은 pvp_disputes 에 남는다.
--
-- 다시 정의하는 함수 (이전 최신 정의):
--   _war_pvp_const(text)               — 20261207073856_war_pvp_settle_wait_longer.sql 그대로 + void_sec · quick_join_sec · proto
--   war_pvp_join(text)                 — 189_require_open.sql 그대로 + 빠른 대전 판은 quick_join_sec 안에만
--   war_pvp_open(text, uuid, int)      — 189_require_open.sql 그대로. 몸통을 _war_pvp_open 으로 옮겼다 (빠른 대전도 같은 한도 · 치우기를 쓴다)
--   _war_pvp_record(text)              — 20261218035941_review_2026_12_18.sql 그대로 + 빠른 대전 판의 점수 (_war_rate)
--   war_pvp_report_verified(…, jsonb)  — 20261224234420_war_pvp_dispute_count.sql 그대로 + 결과에 quick · rated
--   war_state()                        — 178_war_pvp_match.sql 그대로 + rating · ratedWins · ratedLosses
--
-- 확인: cd games/war && npm run pgcheck -- <pglite 폴더>

-- ================= 빠른 대전 줄 (공용) =================

create table if not exists public.quick_seeks (
  game text not null check (game ~ '^[a-z][a-z0-9]{1,19}$'),
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- 기기의 대전 판본 (같은 판본끼리만 짝이 된다)
  ver int not null,
  -- 찾기를 부른 때의 실력 점수 (게임의 표에서 읽어 넣는다)
  rating int not null,
  since timestamptz not null default now(),
  touched_at timestamptz not null default now(),
  -- 이번 찾기에서 만나지 못한 횟수 · 그 상대들 (찾는 동안만 사는 값이다: 줄은 그만 찾으면 지워지고, 버려진 줄은 gcMin 뒤 치운다)
  fails smallint not null default 0,
  avoid uuid[] not null default '{}',
  -- 짝 (없으면 찾는 중)
  peer uuid references public.profiles(id) on delete cascade,
  code text,
  seat smallint check (seat in (0, 1)),
  paired_at timestamptz,
  -- 판을 연 때 (<game>_quick_open)
  opened_at timestamptz,
  primary key (game, user_id),
  check (peer is null or peer <> user_id),
  check ((peer is null) = (code is null) and (peer is null) = (seat is null) and (peer is null) = (paired_at is null)),
  check (opened_at is null or peer is not null)
);
create index if not exists quick_seeks_live_idx on public.quick_seeks (game, touched_at) where peer is null;
create index if not exists quick_seeks_peer_idx on public.quick_seeks (peer) where peer is not null;
alter table public.quick_seeks enable row level security;
revoke all on public.quick_seeks from public, anon, authenticated;

-- 숫자 한 벌 (supabase/functions/_shared/rating.ts 의 PAIR_WINDOW · PAIR_WIDEN_MS, _shared/quick.ts 의 QUICK_STALE_MS · QUICK_KEEP_MS · QUICK_HOLD_MS)
create or replace function public._quick_const() returns jsonb language sql immutable as $$
  select '{"staleMs": 8000, "keepMs": 60000, "meetMs": 20000, "gcMin": 10, "maxFails": 3,
           "window": [150, 400, null], "widenMs": [30000, 50000]}'::jsonb
$$;
revoke all on function public._quick_const() from public, anon, authenticated;

-- 두 사람이 짝이 될 수 있나: 점수 차 p_gap · 둘 중 더 오래 기다린 쪽이 기다린 시간 p_waited_ms (_shared/rating.ts pairFits)
create or replace function public._quick_fits(p_gap int, p_waited_ms bigint) returns boolean language sql immutable as $$
  select abs(p_gap) <= coalesce((c->'window'->>(case
      when p_waited_ms >= (c->'widenMs'->>1)::bigint then 2
      when p_waited_ms >= (c->'widenMs'->>0)::bigint then 1
      else 0 end))::int, 2147483647)
  from (select public._quick_const() as c) x
$$;
revoke all on function public._quick_fits(int, bigint) from public, anon, authenticated;

-- 찾기 한 걸음. p_how: null = 찾는다 · 'stop' = 그만 찾는다 · 'rest' = 쉰다. p_drop = 만나지 못한 짝의 code. p_skip = 이번에 고르지 않을 사람.
-- → {"state": "none"} (찾지 않는다. "why": "meet" = 여러 번 만나지 못해 끝냈다)
--   {"state": "wait", "waited": ms}
--   {"state": "pair", "waited": ms, "code", "peer", "seat", "opened": 판이 열렸나, "fresh": 이번 부름에서 짝이 됐나}
create or replace function public._quick_seek(p_game text, p_user uuid, p_ver int, p_rating int, p_how text, p_drop text, p_skip uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c jsonb := public._quick_const();
  stale interval := make_interval(secs => (c->>'staleMs')::numeric / 1000);
  keep interval := make_interval(secs => (c->>'keepMs')::numeric / 1000);
  meet interval := make_interval(secs => (c->>'meetMs')::numeric / 1000);
  gc interval := make_interval(mins => (c->>'gcMin')::int);
  max_fails int := (c->>'maxFails')::int;
  t timestamptz; me public.quick_seeks; o public.quick_seeks;
  v_code text; v_seat int; fresh boolean := false; gone boolean;
begin
  perform pg_advisory_xact_lock(hashtext('quick:' || p_game));
  t := clock_timestamp();
  -- 치우기: 버려진 줄
  delete from public.quick_seeks
    where game = p_game and greatest(touched_at, coalesce(paired_at, touched_at), coalesce(opened_at, touched_at)) < t - gc;
  select * into me from public.quick_seeks where game = p_game and user_id = p_user;

  if p_how = 'stop' then
    if me.user_id is not null then
      if me.peer is not null and me.opened_at is null then
        update public.quick_seeks set peer = null, code = null, seat = null, paired_at = null
          where game = p_game and user_id = me.peer and peer = p_user and code = me.code and opened_at is null;
      end if;
      delete from public.quick_seeks where game = p_game and user_id = p_user;
    end if;
    return jsonb_build_object('state', 'none');
  end if;

  if p_how = 'rest' then
    -- 열린 판은 건드리지 않는다 (화면이 정한다)
    if me.user_id is null or me.opened_at is not null then return jsonb_build_object('state', 'none'); end if;
    if me.peer is not null then
      -- 만나는 중에 화면을 가렸다: 짝을 푼다 (상대는 그대로 찾는다) — 보지 않는 사이에 판이 열리지 않게
      update public.quick_seeks set peer = null, code = null, seat = null, paired_at = null
        where game = p_game and user_id = me.peer and peer = p_user and code = me.code and opened_at is null;
      update public.quick_seeks set peer = null, code = null, seat = null, paired_at = null, touched_at = t - stale - interval '1 millisecond'
        where game = p_game and user_id = p_user;
    elsif me.touched_at > t - stale then
      -- 이미 죽은 줄은 다시 쓰지 않는다 (쉬기를 되풀이해도 기다린 시간을 잇는 동안이 늘어나지 않게)
      update public.quick_seeks set touched_at = t - stale - interval '1 millisecond' where game = p_game and user_id = p_user;
    end if;
    return jsonb_build_object('state', 'none');
  end if;

  if me.peer is not null then
    if me.opened_at is null and (p_drop = me.code or me.paired_at < t - meet) then
      -- 못 만났다: 두 줄을 푼다 (기다린 시간은 그대로). 상대가 그동안 부르지 않았으면 사라진 것이고,
      -- 둘 다 부르고 있었으면 서로 다시 고르지 않고 실패를 하나씩 센다
      select touched_at < t - stale into gone from public.quick_seeks where game = p_game and user_id = me.peer;
      gone := coalesce(gone, true);
      update public.quick_seeks set peer = null, code = null, seat = null, paired_at = null,
          fails = fails + case when gone then 0 else 1 end, avoid = case when gone then avoid else array_append(avoid, p_user) end
        where game = p_game and user_id = me.peer and peer = p_user and code = me.code and opened_at is null;
      update public.quick_seeks set peer = null, code = null, seat = null, paired_at = null,
          fails = fails + case when gone then 0 else 1 end, avoid = case when gone then avoid else array_append(avoid, me.peer) end
        where game = p_game and user_id = p_user returning * into me;
    elsif me.opened_at is not null and p_drop = me.code then
      -- 판은 열렸는데 시작하지 못했다: 내 줄만 푼다 (상대 줄은 상대가 부를 때 풀린다)
      update public.quick_seeks set peer = null, code = null, seat = null, paired_at = null, opened_at = null,
          fails = fails + 1, avoid = array_append(avoid, me.peer)
        where game = p_game and user_id = p_user returning * into me;
    elsif me.opened_at is not null and me.opened_at < t - meet then
      -- 끝난 판의 줄: 새로 찾는다
      delete from public.quick_seeks where game = p_game and user_id = p_user;
      me := null;
    else
      -- 만나는 중 (또는 방금 열렸다)
      update public.quick_seeks set touched_at = t where game = p_game and user_id = p_user;
      return jsonb_build_object('state', 'pair', 'waited', floor(extract(epoch from (t - me.since)) * 1000)::bigint,
        'code', me.code, 'peer', me.peer, 'seat', me.seat, 'opened', me.opened_at is not null, 'fresh', false);
    end if;
  end if;

  -- 내 줄: 없으면 새로, 오래 쉬었으면 지금부터 다시 센다
  if me.user_id is null then
    insert into public.quick_seeks (game, user_id, ver, rating, since, touched_at) values (p_game, p_user, p_ver, p_rating, t, t)
      returning * into me;
  elsif me.touched_at < t - keep then
    update public.quick_seeks set ver = p_ver, rating = p_rating, since = t, touched_at = t, fails = 0, avoid = '{}'
      where game = p_game and user_id = p_user returning * into me;
  else
    update public.quick_seeks set ver = p_ver, rating = p_rating, touched_at = t
      where game = p_game and user_id = p_user returning * into me;
  end if;
  if me.fails >= max_fails then
    delete from public.quick_seeks where game = p_game and user_id = p_user;
    return jsonb_build_object('state', 'none', 'why', 'meet');
  end if;

  -- 고르기
  select s.* into o from public.quick_seeks s
  where s.game = p_game and s.user_id <> p_user and s.peer is null and s.ver = me.ver
    and s.touched_at > t - stale and s.fails < max_fails
    and not (s.user_id = any (coalesce(p_skip, '{}'::uuid[])))
    and not (s.user_id = any (me.avoid)) and not (p_user = any (s.avoid))
    and not exists (select 1 from public.user_blocks b
                    where (b.user_id = p_user and b.blocked = s.user_id) or (b.user_id = s.user_id and b.blocked = p_user))
    and public._quick_fits(s.rating - me.rating, floor(extract(epoch from (t - least(s.since, me.since))) * 1000)::bigint)
  order by abs(s.rating - me.rating), s.since, s.user_id
  limit 1;
  if o.user_id is not null then
    v_code := 'q' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);
    v_seat := case when random() < 0.5 then 0 else 1 end;
    update public.quick_seeks set peer = p_user, code = v_code, seat = 1 - v_seat, paired_at = t
      where game = p_game and user_id = o.user_id;
    update public.quick_seeks set peer = o.user_id, code = v_code, seat = v_seat, paired_at = t
      where game = p_game and user_id = p_user returning * into me;
    return jsonb_build_object('state', 'pair', 'waited', floor(extract(epoch from (t - me.since)) * 1000)::bigint,
      'code', me.code, 'peer', me.peer, 'seat', me.seat, 'opened', false, 'fresh', true);
  end if;
  return jsonb_build_object('state', 'wait', 'waited', floor(extract(epoch from (t - me.since)) * 1000)::bigint);
end $$;
revoke all on function public._quick_seek(text, uuid, int, int, text, text, uuid[]) from public, anon, authenticated;

-- 짝이 된 두 사람의 판을 연다 (한 번만). → {"peer", "seat": 부른 사람의 자리, "paired_at"}. 짝이 풀렸거나 이미 열렸으면 'no pair'
create or replace function public._quick_open(p_game text, p_user uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.quick_seeks; o public.quick_seeks; t timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('quick:' || p_game));
  t := clock_timestamp();
  select * into me from public.quick_seeks where game = p_game and user_id = p_user;
  if me.user_id is null or me.peer is null or me.code is distinct from p_code or me.opened_at is not null then raise exception 'no pair'; end if;
  select * into o from public.quick_seeks where game = p_game and user_id = me.peer;
  if o.user_id is null or o.peer is distinct from p_user or o.code is distinct from p_code or o.opened_at is not null then raise exception 'no pair'; end if;
  update public.quick_seeks set opened_at = t where game = p_game and user_id in (p_user, me.peer);
  return jsonb_build_object('peer', me.peer, 'seat', me.seat, 'paired_at', me.paired_at);
end $$;
revoke all on function public._quick_open(text, uuid, text) from public, anon, authenticated;

-- ================= 시아대전 =================

alter table public.war_pvp_matches add column if not exists quick_at timestamptz;
alter table public.war_pvp_matches add column if not exists rated jsonb;
alter table public.war_pvp_matches add column if not exists rated_at timestamptz;
alter table public.war_profiles add column if not exists rating int not null default 1000 check (rating >= 0);
alter table public.war_profiles add column if not exists rated_wins int not null default 0 check (rated_wins >= 0);
alter table public.war_profiles add column if not exists rated_losses int not null default 0 check (rated_losses >= 0);
alter table public.war_profiles add column if not exists rating_at timestamptz;
-- 내가 열었다가 무른 판 (war_pvp_void): void_at 부터 join_min 동안의 수. 그 뒤의 첫 무르기에서 1 부터 다시 센다
alter table public.war_profiles add column if not exists void_n int not null default 0 check (void_n >= 0);
alter table public.war_profiles add column if not exists void_at timestamptz;

-- 1:1 판 열기의 몸통 (189_require_open.sql war_pvp_open 그대로 — 부른 사람 확인 · _require_open 은 겉 함수가 한다). p_quick = 짝이 된 때 (방에서 연 판은 null)
create or replace function public._war_pvp_open(p_me uuid, p_code text, p_opp uuid, p_side int, p_quick timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; no bigint; sd int; k text; ok int;
begin
  if p_code is null or p_code !~ '^[a-z0-9]{4,24}$' or p_side is null or p_side not in (0, 1)
     or p_opp is null or p_opp = p_me or not exists (select 1 from public.profiles where id = p_opp) then
    raise exception 'bad game';
  end if;
  perform public._war_pvp_settle(p_me);
  -- 치우기: 손님이 끝내 안 들어온 판 · 사흘 지난 판 (기록은 war_pvp_results 에 남는다)
  delete from public.war_pvp_matches
    where (joined_at is null and created_at < now() - make_interval(mins => public._war_pvp_const('join_min')))
       or created_at < now() - interval '3 days';
  -- 같은 두 사람은 하루 PAIR_PER_DAY 판 (손님이 들어온 판만 센다)
  select count(*) into n from public.war_pvp_matches
    where joined_at is not null and created_at > now() - interval '24 hours' and ((blue = p_me and red = p_opp) or (blue = p_opp and red = p_me));
  if n >= public._war_pvp_const('pair_per_day') then raise exception 'daily limit'; end if;
  -- 손님이 아직 안 들어온 판은 몇 개까지만 (아무 사람에게나 판을 마구 열어 표를 키우지 못하게)
  select count(*) into n from public.war_pvp_matches where host = p_me and joined_at is null;
  -- 내가 열었다가 무른 판도 join_min 동안 같이 센다 (war_pvp_void — 무르면 줄이 지워져 위 셈에서 빠진다)
  n := n + coalesce((select void_n from public.war_profiles
                     where user_id = p_me and void_at > now() - make_interval(mins => public._war_pvp_const('join_min'))), 0);
  if n >= public._war_pvp_const('open_max') then raise exception 'busy'; end if;
  sd := floor(random() * 2147483647)::int;
  no := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  for i in 1..20 loop
    k := p_code || ':' || no::text;
    insert into public.war_pvp_matches (room_key, blue, red, host, seed, rules, quick_at)
      values (k, case p_side when 0 then p_me else p_opp end, case p_side when 0 then p_opp else p_me end, p_me, sd,
        (public._war_const()->>'rules')::int, p_quick)
      on conflict (room_key) do nothing;
    get diagnostics ok = row_count;
    if ok = 1 then return jsonb_build_object('no', no, 'seed', sd); end if;
    no := no + 1;
  end loop;
  raise exception 'busy';
end $$;
revoke all on function public._war_pvp_open(uuid, text, uuid, int, timestamptz) from public, anon, authenticated;

-- war_pvp_open: 189_require_open.sql 그대로 (몸통은 _war_pvp_open) — 방에서 여는 판은 점수가 없다
create or replace function public.war_pvp_open(p_code text, p_opp uuid, p_side int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  perform public._require_open('war');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  return public._war_pvp_open(me, p_code, p_opp, p_side, null);
end $$;
revoke all on function public.war_pvp_open(text, uuid, int) from public, anon;
grant execute on function public.war_pvp_open(text, uuid, int) to authenticated;

-- 1:1 숫자: 20261207073856_war_pvp_settle_wait_longer.sql 그대로 + void_sec (손님이 들어온 판을 없던 일로 할 수 있는 초.
--   _shared/war/duel.ts PVP_VOID_MS 와 같다 — games/war/scripts/pg-check.ts 가 견준다)
--   + quick_join_sec (빠른 대전 판에 손님이 들어갈 수 있는 초. 기기 쪽 숫자는 없다: 손님은 'start' 를 받자마자 들어간다)
--   + proto (1:1 메시지 판본. games/war/src/net/rooms.ts PVP_PROTO 와 같다 — tests/quick-api.test.ts 가 견준다. 둘은 같은 배포로 나간다)
create or replace function public._war_pvp_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'pair_per_day' then 20
    when 'pending_min' then 3
    when 'join_min' then 5
    when 'open_max' then 10
    when 'settle_min' then 720
    when 'void_sec' then 30
    when 'quick_join_sec' then 30
    when 'proto' then 1
  end
$$;
revoke all on function public._war_pvp_const(text) from public, anon, authenticated;

-- 막 열린 판을 없던 일로 한다 (그 판의 두 사람 가운데 누구든). true = 서버에 그 판이 (이제) 없다 → 기기는 판을 접어도 된다.
--   까닭과 쓰임은 이 파일 맨 위 '판 접기'.
--   · 없는 판 · 내 판이 아닌 판: true (접을 판이 서버에 없다. 남의 판이 있는지는 알려 주지 않는다)
--   · 기록됐거나 · 어긋났거나 · 무승부로 닫힌 판: false (그대로 둔다)
--   · 손님이 아직 안 들어온 판: 지운다 (기록될 수 없는 판이다. 뒤늦은 war_pvp_join 은 'no game')
--   · 손님이 들어온 판: 들어온 지 void_sec 안이고 부른 사람의 보고가 아직 없으면 지운다, 아니면 false.
--     상대의 보고가 먼저 와 있어도 지운다 — 이 시간 안의 '내가 이김'은 판을 둬서 나올 수 없고, 진 사람의 '내가 졌다'는 바로 기록돼 open 이 아니다.
--   · 판을 연 사람이 지운 판은 void_n 에 센다 (그 사람이 다음에 여는 판의 open_max 셈에 join_min 동안 들어간다 — _war_pvp_open).
--   닫기만 하므로 _require_open 을 부르지 않는다 (닫힌 게임에서도 열어 둔 판은 접을 수 있어야 한다).
create or replace function public.war_pvp_void(p_room text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); m public.war_pvp_matches;
  win interval := make_interval(mins => public._war_pvp_const('join_min'));
begin
  if me is null then raise exception 'need login'; end if;
  select * into m from public.war_pvp_matches where room_key = p_room for update;
  if m.room_key is null or me not in (m.blue, m.red) then return true; end if;
  if m.state <> 'open' then return false; end if;
  -- (숫자를 읽지 못하면 무를 수 없는 쪽으로: coalesce 0)
  if m.joined_at is not null
     and ((case when me = m.blue then m.claim_blue else m.claim_red end) is not null
          or m.joined_at < now() - make_interval(secs => coalesce(public._war_pvp_const('void_sec'), 0))) then
    return false;
  end if;
  delete from public.war_pvp_matches where room_key = p_room;
  if me = m.host then
    insert into public.war_profiles (user_id, void_n, void_at) values (me, 1, now())
    on conflict (user_id) do update set
      void_n = case when public.war_profiles.void_at > now() - win then public.war_profiles.void_n + 1 else 1 end,
      void_at = case when public.war_profiles.void_at > now() - win then public.war_profiles.void_at else now() end;
  end if;
  return true;
end $$;
revoke all on function public.war_pvp_void(text) from public, anon;
grant execute on function public.war_pvp_void(text) to authenticated;

-- 이 판이 지금 어떻게 됐나 (그 판의 두 사람이 묻는다). 자리를 비웠다 돌아온 기기가 방에서 상대의 답을 못 받으면 이것부터 본다:
--   끝난 판인 줄 모르고 혼자 이어 가면 '상대가 2분 넘게 없다'며 자기가 이긴 것으로 보고해, 상대가 먼저 보낸 결과와 어긋난다 (disputed — 이긴 사람의 기록이 사라진다).
--   · 'win' · 'lose' : 기록됐다 (부른 사람이 이겼다 · 졌다)
--   · 'claimed'      : 열려 있는데 상대의 보고가 와 있다 = 상대 기기에서는 끝난 판이다. 상대의 말일 뿐이라, 잠깐 비웠던 기기는 이것만 믿고 그만두지 않는다:
--                      고친 기기가 '내가 이김'을 먼저 보내고 조용히 있으면 어긋남도 남기지 않고 이기게 된다 (games/war/src/ui/pvp.ts CLAIM_TRUST_MS)
--   · 'open'         : 열려 있고 상대의 보고가 없다 → 이어 가도 된다
--   · 'none'         : 이어 갈 판도 기록도 없다 (지운 판 · 어긋났거나 무승부로 닫힌 판 · 내 판이 아닌 판 — 남의 판이 있는지는 알려 주지 않는다)
--   읽기만 하므로 _require_open 을 부르지 않는다 (게임이 닫혀도 두던 판은 끝까지 간다).
create or replace function public.war_pvp_status(p_room text) returns text
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); m public.war_pvp_matches; w uuid;
begin
  if me is null then raise exception 'need login'; end if;
  select winner into w from public.war_pvp_results where room_key = p_room and me in (winner, loser);
  if w is not null then return case when w = me then 'win' else 'lose' end; end if;
  select * into m from public.war_pvp_matches where room_key = p_room;
  if m.room_key is null or me not in (m.blue, m.red) or m.state <> 'open' then return 'none'; end if;
  return case when (case when me = m.blue then m.claim_red else m.claim_blue end) is null then 'open' else 'claimed' end;
end $$;
revoke all on function public.war_pvp_status(text) from public, anon;
grant execute on function public.war_pvp_status(text) to authenticated;

-- war_pvp_join: 189_require_open.sql 그대로 + 빠른 대전 판은 연 지 quick_join_sec 안에만 들어갈 수 있다 (이 파일 맨 위 '판 접기')
create or replace function public.war_pvp_join(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m public.war_pvp_matches; late interval;
begin
  perform public._require_open('war');
  if me is null then raise exception 'need login'; end if;
  select * into m from public.war_pvp_matches where room_key = p_room for update;
  if m.room_key is null or me not in (m.blue, m.red) or me = m.host then raise exception 'no game'; end if;
  if m.joined_at is null then
    late := case when m.quick_at is not null then make_interval(secs => public._war_pvp_const('quick_join_sec'))
                 else make_interval(mins => public._war_pvp_const('join_min')) end;
    -- (숫자를 읽지 못하면 들어갈 수 없는 쪽으로)
    if late is null or m.created_at < now() - late then raise exception 'too late'; end if;
    update public.war_pvp_matches set joined_at = now() where room_key = p_room;
  end if;
  return jsonb_build_object('seed', m.seed, 'players', jsonb_build_array(m.blue, m.red), 'rules', m.rules);
end $$;
revoke all on function public.war_pvp_join(text) from public, anon;
grant execute on function public.war_pvp_join(text) to authenticated;

-- 빠른 대전 찾기 한 걸음 (화면이 2초마다) · 그만 찾기 · 쉬기. p_ver = 기기의 대전 판본 (ROOM_VERSION) — 서버의 판본과 다르면 찾지 못한다
-- → _quick_seek 의 답 + 짝이면 name · rating (상대 닉네임 · 점수) + mine (내 점수)
create or replace function public.war_quick(p_ver int, p_how text default null, p_drop text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.war_profiles; q jsonb; skip uuid[]; lim int := public._war_pvp_const('pair_per_day');
begin
  -- 그만 찾기 · 쉬기는 게임이 닫힌 뒤에도 돼야 한다 (내 줄을 닫을 뿐이다)
  if p_how is null then perform public._require_open('war'); end if;
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if (p_how is not null and p_how not in ('stop', 'rest')) or (p_how is null and (p_ver is null or p_ver < 1))
     or (p_drop is not null and p_drop !~ '^[a-z0-9]{4,24}$') then
    raise exception 'bad game';
  end if;
  if p_how is null then
    -- (숫자를 읽지 못하면 찾을 수 없는 쪽으로: null 과는 늘 다르다)
    if p_ver is distinct from (public._war_const()->>'rules')::int * 100 + public._war_pvp_const('proto') then raise exception 'old rules'; end if;
    r := public._war_row(me);
    -- 오늘 판을 다 한 상대는 고르지 않는다 (_war_pvp_open 이 'daily limit' 으로 거절한다)
    select array_agg(x.other) into skip from (
      select case when m.blue = me then m.red else m.blue end as other
      from public.war_pvp_matches m
      where m.joined_at is not null and m.created_at > now() - interval '24 hours' and (m.blue = me or m.red = me)
      group by 1 having count(*) >= lim) x;
  else
    select * into r from public.war_profiles where user_id = me;
  end if;
  q := public._quick_seek('war', me, coalesce(p_ver, 0), coalesce(r.rating, (public._rating_const()->>'start')::int), p_how, p_drop, skip);
  if q->>'state' = 'pair' then
    q := q || jsonb_build_object(
      'name', (select nickname from public.profiles where id = (q->>'peer')::uuid),
      'rating', coalesce((select rating from public.war_profiles where user_id = (q->>'peer')::uuid), (public._rating_const()->>'start')::int));
  end if;
  return q || jsonb_build_object('mine', coalesce(r.rating, (public._rating_const()->>'start')::int));
end $$;
revoke all on function public.war_quick(int, text, text) from public, anon;
grant execute on function public.war_quick(int, text, text) to authenticated;

-- 짝이 된 두 사람이 방에서 만났다: 판을 연다 (둘 중 방장이 부른다). 진영은 서버가 정한 자리 그대로 (0 청 · 1 홍)
create or replace function public.war_quick_open(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); q jsonb;
begin
  perform public._require_open('war');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_code is null or p_code !~ '^[a-z0-9]{4,24}$' then raise exception 'bad game'; end if;
  q := public._quick_open('war', me, p_code);
  return public._war_pvp_open(me, p_code, (q->>'peer')::uuid, (q->>'seat')::int, (q->>'paired_at')::timestamptz);
end $$;
revoke all on function public.war_quick_open(text) from public, anon;
grant execute on function public.war_quick_open(text) to authenticated;

-- 빠른 대전 판 하나의 점수 (_war_pvp_record 만 부른다 — 그 판을 전적에 넣은 바로 뒤, 같은 트랜잭션)
create or replace function public._war_rate(p_room text, p_winner uuid, p_loser uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.war_pvp_matches; rw int; rl int; gain int; n int; res jsonb; t timestamptz := clock_timestamp();
  cap int := (public._rating_const()->>'pairPerDay')::int;
begin
  select * into m from public.war_pvp_matches where room_key = p_room;
  if m.room_key is null or m.quick_at is null or m.rated is not null then return m.rated; end if;
  if p_winner is null or p_loser is null or p_winner = p_loser then
    res := jsonb_build_object('skip', 'gone');
  else
    -- 같은 두 사람의 판은 한 번에 하나씩 (오늘 판 수 세기 → 두 줄 고치기)
    perform pg_advisory_xact_lock(hashtext('war-rate:' || least(p_winner::text, p_loser::text) || ':' || greatest(p_winner::text, p_loser::text)));
    select count(*) into n from public.war_pvp_matches x
    where x.quick_at is not null and x.rated ? 'by' and x.room_key <> p_room
      and x.rated_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul')
      and ((x.blue = p_winner and x.red = p_loser) or (x.blue = p_loser and x.red = p_winner));
    if n >= cap then
      res := jsonb_build_object('skip', 'pair');
    else
      -- 두 사람의 줄을 id 순으로 잠근다 (다른 판이 같은 사람을 고칠 때 엇갈리지 않게). 줄은 war_pvp_record_verified 가 방금 만들었다
      perform 1 from public.war_profiles where user_id in (p_winner, p_loser) order by user_id for update;
      select rating into rw from public.war_profiles where user_id = p_winner;
      select rating into rl from public.war_profiles where user_id = p_loser;
      if rw is null or rl is null then
        res := jsonb_build_object('skip', 'gone');
      else
        gain := public._rating_gain(rw, rl);
        update public.war_profiles set rating = rw + gain, rated_wins = rated_wins + 1, rating_at = t, updated_at = t where user_id = p_winner;
        update public.war_profiles set rating = greatest(0, rl - gain), rated_losses = rated_losses + 1, rating_at = t, updated_at = t where user_id = p_loser;
        -- 자리 순서 [청, 홍] 으로 적는다 (사람 id 는 판에 남기지 않는다)
        res := jsonb_build_object('by', case when m.blue = p_winner
          then jsonb_build_array(jsonb_build_array(rw, rw + gain), jsonb_build_array(rl, greatest(0, rl - gain)))
          else jsonb_build_array(jsonb_build_array(rl, greatest(0, rl - gain)), jsonb_build_array(rw, rw + gain)) end);
      end if;
    end if;
  end if;
  update public.war_pvp_matches set rated = res, rated_at = t where room_key = p_room;
  return res;
end $$;
revoke all on function public._war_rate(text, uuid, uuid) from public, anon, authenticated;

-- _war_pvp_record: 20261218035941_review_2026_12_18.sql 그대로 + 빠른 대전 판의 점수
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
  -- 빠른 대전 판: 전적에 들어간 그 판에서만 점수가 움직인다 (해피코인 · 미션과는 따로다)
  if m.quick_at is not null and coalesce((out->>'recorded')::boolean, false) then
    perform public._war_rate(m.room_key, w, l);
  end if;
  -- 하루 미션: 판이 기록될 때 한 번, 두 사람 모두.
  -- (review 12-18) 둘이 모인 지 _coin_min_sec('war') 초가 안 된 판(바로 항복)은 세지 않는다 — 판당 코인(_coin_play_ok)과 같은 기준
  if now() - coalesce(m.joined_at, m.created_at) >= make_interval(secs => public._coin_min_sec('war')) then
    perform public._war_pvp_missions(m);
  end if;
  return out;
end $$;
revoke all on function public._war_pvp_record(text) from public, anon, authenticated;

-- war_pvp_report_verified: 20261224234420_war_pvp_dispute_count.sql 그대로 + 결과에 quick (빠른 대전 판인가) · rated (부른 사람의 점수 변화)
create or replace function public.war_pvp_report_verified(p_room text, p_user uuid, p_claim int, p_turns int, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.war_pvp_matches; side int; mine int; other int; w uuid; l uuid; cref text := 'pvp:' || p_room;
  d date := public._daily_day(); b_coins int; b_done text[]; gm public.game_missions; v_mis jsonb;
begin
  select * into m from public.war_pvp_matches where room_key = p_room for update;
  if m.room_key is null or p_user not in (m.blue, m.red) then raise exception 'no game'; end if;
  if m.joined_at is null then raise exception 'not joined'; end if;
  if p_claim is null or p_claim not in (-1, 0, 1)
     or (p_turns is not null and (p_turns < 1 or p_turns > (public._war_const()->>'turns')::int)) then
    raise exception 'bad result';
  end if;
  -- 하루 미션: 이 호출 전 부른 사람의 오늘 줄 (이 호출로 받은 것만 알리려고)
  select coins, done into b_coins, b_done from public.game_missions where user_id = p_user and game = 'war' and day = d;
  if m.mission_stats is null and jsonb_typeof(p_stats) = 'array' and jsonb_array_length(p_stats) = 2 then
    update public.war_pvp_matches set mission_stats = p_stats where room_key = p_room;
    m.mission_stats := p_stats;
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
      perform public._pvp_dispute_add('war', array[p_user], p_room);
    elsif other is not null and other <> p_claim then
      update public.war_pvp_matches set state = 'disputed' where room_key = p_room;
      m.state := 'disputed';
      -- 누가 고쳤는지는 가릴 수 없다: 두 사람 모두 한 번 센다
      perform public._pvp_dispute_add('war', array[m.blue, m.red], p_room);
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
  -- 기다리던 이 판을 settle 이 기록했을 수도 있다 (빠른 대전 판이면 점수도 그때 매겨진다)
  select state, rated into m.state, m.rated from public.war_pvp_matches where room_key = p_room;
  if p_claim in (0, 1) then
    w := case p_claim when 0 then m.blue else m.red end;
    l := case p_claim when 0 then m.red else m.blue end;
  end if;
  -- 하루 미션: 이 호출 동안 (이 판 · settle 이 기록한 다른 판으로) 부른 사람의 오늘 줄이 바뀌었으면 그 모양
  if public._mission_const('war') is not null then
    select * into gm from public.game_missions where user_id = p_user and game = 'war' and day = d;
    if gm.user_id is not null and (b_coins is null or gm.coins <> b_coins or gm.done <> b_done
        or m.state = 'recorded') then
      v_mis := public._mission_view('war', d, gm.stats, gm.done, gm.bonus, gm.coins, gm.coins - coalesce(b_coins, 0),
        coalesce((select array_agg(x) from unnest(gm.done) x where not (x = any (coalesce(b_done, '{}'::text[])))), '{}'::text[]));
    end if;
  end if;
  return jsonb_build_object(
    'recorded', m.state = 'recorded',
    'pending', m.state = 'open' and p_claim in (0, 1),
    'disputed', m.state = 'disputed',
    'winnerWins', case when w is null then null else (select pvp_wins from public.war_profiles where user_id = w) end,
    'gotCoin', exists (select 1 from public.sia_coin_logs where user_id = p_user and game = 'war' and ref = cref),
    'missions', v_mis,
    'quick', m.quick_at is not null,
    -- 부른 사람의 점수: {"before", "after"} · 점수가 없는 까닭 {"skip"} · 아직 기록 전이면 null
    'rated', case when m.rated ? 'by' then jsonb_build_object('before', m.rated->'by'->side->0, 'after', m.rated->'by'->side->1)
                  when m.rated ? 'skip' then m.rated else null end);
end $$;
revoke all on function public.war_pvp_report_verified(text, uuid, int, int, jsonb) from public, anon, authenticated;
grant execute on function public.war_pvp_report_verified(text, uuid, int, int, jsonb) to service_role;

-- war_state: 178_war_pvp_match.sql 그대로 + 실력 점수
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
    'rating', r.rating, 'ratedWins', r.rated_wins, 'ratedLosses', r.rated_losses,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0)) || public._war_ranks(me);
end $$;
revoke all on function public.war_state() from public, anon;
grant execute on function public.war_state() to authenticated;

-- 실력 점수 순 랭킹: 점수에 들어간 판이 하나라도 있는 사람 (관리자는 빠진다). 같은 점수면 먼저 그 점수가 된 사람이 위
create or replace view public.war_rating_ranking as
  select r.user_id, p.nickname, r.rating,
    public._rating_tier(r.rating)->>'name' as tier, public._rating_tier(r.rating)->>'id' as tier_id,
    r.rated_wins as wins, r.rated_losses as losses, r.rating_at as reached_at,
    (row_number() over (order by r.rating desc, r.rating_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.war_profiles r join public.rank_profiles p on p.id = r.user_id
  where r.rated_wins + r.rated_losses > 0;
revoke all on public.war_rating_ranking from anon, authenticated;
grant select on public.war_rating_ranking to anon, authenticated;
