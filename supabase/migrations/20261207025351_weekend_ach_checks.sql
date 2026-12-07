-- 주말 이벤트 판정 빈틈 · 업적 확인 비용 (2026-12-07)
--
-- 1. play_marks: 코인을 못 준 판(15초 안에 이어서 끝낸 판 · 그날 100개를 넘긴 판)을 (user, game, ref, 처음 본 때) 로 남긴다.
--    코인을 준 판은 sia_coin_logs 가 그 기록이다. 판마다(ref) 처음 본 때만 적고 다시 오면 그대로 둔다:
--    못 받은 코인을 나중에 다시 주는 길(_box_pay_owed · _walk/_bubble/_war/_dungeon 의 pay_owed, box_claim_owed 등)은 예전 판의 ref 로
--    _grant_sia_coin 을 다시 부르므로, 그 시각으로 "판을 끝냈다" 가 새로 잡히면 안 된다 (금요일 판의 밀린 코인을 토요일에 받으려다 주말 보상).
--    이미 sia_coin_logs 에 있는 ref(같은 판 다시 보내기)도 적지 않는다.
--    sia_coin_logs 에 0코인 줄을 넣지 않는 까닭: 그 표의 줄 수가 하루 100개 한도 · 15초 간격(_grant_sia_coin 자신),
--    my_play_counts(115, 랭킹 탭 순서) · 업적 '끝낸 판 수'(_ach_stats plays) · 받은 시아코인 합계에 그대로 쓰이기 때문이다.
--    → 그 계산들은 전혀 바뀌지 않는다 (sia_coin_logs 에 줄이 늘지 않는다).
--    잠금 순서: 지갑 줄(for update) 다음에 play_marks — 지갑을 먼저 잠그고 _grant_sia_coin 을 부르는 함수(카드 게임 정산 등)와 엇갈리지 않게.
--    이 파일 전에 끝낸 판은 표에 없으므로, 그 판의 밀린 코인을 처음 다시 줄 때 한 번은 그때 끝낸 판으로 잡힌다 (옮겨 가는 동안 한 번뿐).
--    weekend_event() 는 sia_coin_logs · character_play_counts 와 함께 이 표도 본다.
--
-- 2. check_achievements(): 로비에 들어올 때마다 _ach_stats(게임 기록 표 ~45번) + _ach_firsts(랭킹 뷰 ~28번)를 세던 것을 줄인다.
--    ach_checks 에 마지막으로 센 때를 적고, 10분 안이면서 그 뒤로 새 활동이 없으면 세지 않고 { fresh: [], skipped: true } 를 돌려준다.
--    새 활동(하나라도 마지막으로 센 때 30초 전 이후면 10분과 상관없이 바로 센다 — 30초: 센 것과 겹쳐 끝난 판의 시각(트랜잭션 시작)이
--    센 때보다 앞설 수 있어서):
--      sia_coin_logs · play_marks(판을 끝냄) · game_visits.last_at(게임에 들어감 — 게임을 하고 로비로 돌아온 경우) · attendance_logs(출석) ·
--      user_cosmetics(상점) · weekend_claims(주말 보상) · daily_top_rewards(오늘의 도전 1위 보상)
--    로비는 fresh(새로 깬 업적 알림)만 쓴다. 내 프로필은 get_profile 이 따로 센다 (바뀌지 않음).
--    10분 안에 남이 내 1등을 가져가는 등 내 활동 없이 바뀌는 값은 다음 확인(10분 뒤)에 반영된다 — 업적은 한 번 깨면 그대로라 늦게 뜰 뿐 잃지 않는다.

-- ---------- 1. 판 끝낸 표시 ----------

create table if not exists public.play_marks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  ref text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, game, ref)
);
create index if not exists play_marks_user_time_idx on public.play_marks (user_id, created_at desc);
alter table public.play_marks enable row level security;
revoke all on public.play_marks from anon, authenticated;

-- 코인을 못 준 판 표시 (처음 본 ref 만. 이미 코인을 받은 ref = 같은 판 다시 보내기는 적지 않는다). _grant_sia_coin 이 지갑 줄을 잠근 뒤에만 부른다
create or replace function public._mark_play(p_user uuid, p_game text, p_ref text) returns void
language sql security definer set search_path = public as $$
  insert into public.play_marks (user_id, game, ref)
  select p_user, p_game, p_ref
  where not exists (select 1 from public.sia_coin_logs where user_id = p_user and game = p_game and ref = p_ref)
  on conflict (user_id, game, ref) do nothing
$$;
revoke all on function public._mark_play(uuid, text, text) from public, anon, authenticated;

-- 036 의 정의에 play_marks 두 곳만 더했다 (나머지는 같다)
create or replace function public._grant_sia_coin(p_user uuid, p_game text, p_ref text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_user is null or p_game is null or p_ref is null then return false; end if;
  if not exists (select 1 from public.profiles where id = p_user) then return false; end if;
  perform public._ensure_wallet(p_user);
  -- 같은 사람의 요청은 한 번에 하나씩 (아래 확인이 겹치지 않게)
  perform 1 from public.wallets where user_id = p_user for update;
  if exists (select 1 from public.sia_coin_logs where user_id = p_user and created_at > now() - interval '15 seconds') then
    perform public._mark_play(p_user, p_game, p_ref);
    return false;
  end if;
  -- 하루(한국 시간) 100개까지
  select count(*) into n from public.sia_coin_logs
  where user_id = p_user and created_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul');
  if n >= 100 then
    perform public._mark_play(p_user, p_game, p_ref);
    return false;
  end if;
  insert into public.sia_coin_logs (user_id, game, ref) values (p_user, p_game, p_ref) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  update public.wallets set sia_coins = sia_coins + 1 where user_id = p_user;
  return true;
end $$;
revoke all on function public._grant_sia_coin(uuid, text, text) from public, anon, authenticated;

-- ---------- 2. 주말 이벤트: play_marks 도 본다 (20261207020548 의 정의에 played 판정 한 줄만 더했다) ----------

create or replace function public.weekend_event() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); d date := public._kst_today(); sat date := public._weekend_of(public._kst_today());
  setting text; g text; ps text[]; since timestamptz; played boolean; claimed boolean; granted boolean := false; n int;
  coins int := public._weekend_coins();
  next_sat date := d + ((6 - extract(isodow from d)::int + 7) % 7);
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  setting := coalesce((select value #>> '{}' from public.app_settings where key = 'weekend_game'), 'auto');
  if sat is null or setting = 'off' then
    return jsonb_build_object('active', false, 'off', setting = 'off', 'coins', coins,
      'nextAt', (case when sat is null then next_sat else sat + 7 end)::timestamp at time zone 'Asia/Seoul');
  end if;
  if exists (select 1 from public._weekend_games() x where x.id = setting) then
    -- 관리자가 정한 게임: 이번 주말 줄을 그 게임으로
    insert into public.weekend_events (weekend, game, picked_by) values (sat, setting, 'admin')
    on conflict (weekend) do update set game = excluded.game, picked_by = 'admin'
      where public.weekend_events.game is distinct from excluded.game;
  elsif not exists (select 1 from public.weekend_events where weekend = sat) then
    g := public._weekend_auto_pick(sat);
    if g is not null then
      insert into public.weekend_events (weekend, game, picked_by) values (sat, g, 'auto') on conflict (weekend) do nothing;
    end if;
  end if;
  select e.game into g from public.weekend_events e where e.weekend = sat;
  if g is null then
    return jsonb_build_object('active', false, 'coins', coins, 'nextAt', (sat + 7)::timestamp at time zone 'Asia/Seoul');
  end if;
  select x.plays into ps from public._weekend_games() x where x.id = g;
  ps := coalesce(ps, array[g]);
  since := sat::timestamp at time zone 'Asia/Seoul';
  claimed := exists (select 1 from public.weekend_claims where user_id = me and weekend = sat);
  played := exists (select 1 from public.play_marks m where m.user_id = me and m.game = any (ps) and m.created_at >= since)
    or exists (select 1 from public.sia_coin_logs l where l.user_id = me and l.game = any (ps) and l.created_at >= since)
    or exists (select 1 from public.character_play_counts c where c.user_id = me and c.game = any (ps) and c.updated_at >= since);
  if played and not claimed then
    perform public._ensure_wallet(me);
    perform 1 from public.wallets where user_id = me for update;
    insert into public.weekend_claims (user_id, weekend, game, coins) values (me, sat, g, coins) on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      update public.wallets set sia_coins = sia_coins + coins where user_id = me;
      granted := true;
    end if;
    claimed := true;
  end if;
  return jsonb_build_object('active', true, 'weekend', to_char(sat, 'YYYY-MM-DD'), 'game', g,
    'endsAt', (sat + 2)::timestamp at time zone 'Asia/Seoul', 'open', public._weekend_open(g),
    'played', played, 'claimed', claimed, 'granted', granted, 'coins', coins,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0));
end $$;
revoke all on function public.weekend_event() from public, anon;
grant execute on function public.weekend_event() to authenticated;

-- ---------- 3. 업적 확인 간격 ----------

create table if not exists public.ach_checks (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  checked_at timestamptz not null
);
alter table public.ach_checks enable row level security;
revoke all on public.ach_checks from anon, authenticated;

-- 다시 세지 않고 넘길 간격
create or replace function public._ach_check_gap() returns interval
language sql immutable as $$ select interval '10 minutes' $$;
revoke all on function public._ach_check_gap() from public, anon, authenticated;

-- 아래 확인이 이 사람의 1위 보상을 훑지 않게 (기본 키는 (game, day), 있던 색인은 안 본 것만)
create index if not exists daily_top_rewards_user_time_idx on public.daily_top_rewards (user_id, created_at desc);

-- p_since 뒤로 이 사람의 새 활동(업적 값이 바뀔 수 있는 일)이 있었나
create or replace function public._ach_active_since(p_user uuid, p_since timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sia_coin_logs where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.play_marks where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.game_visits where user_id = p_user and last_at >= p_since)
    or exists (select 1 from public.attendance_logs where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.user_cosmetics where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.weekend_claims where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.daily_top_rewards where user_id = p_user and created_at >= p_since)
$$;
revoke all on function public._ach_active_since(uuid, timestamptz) from public, anon, authenticated;

-- 20261207023636 의 정의 앞에 간격 확인을 붙였다 (세는 부분은 같다)
create or replace function public.check_achievements() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  st jsonb;
  fresh jsonb;
  last timestamptz;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 같은 사람의 확인은 한 번에 하나씩 (두 탭이 동시에 들어와도 한 번만 센다)
  insert into public.ach_checks (user_id, checked_at) values (me, '-infinity') on conflict (user_id) do nothing;
  select checked_at into last from public.ach_checks where user_id = me for update;
  if last > now() - public._ach_check_gap() and not public._ach_active_since(me, last - interval '30 seconds') then
    return jsonb_build_object('fresh', '[]'::jsonb, 'skipped', true,
      'title', (select title from public.user_style where user_id = me));
  end if;
  update public.ach_checks set checked_at = now() where user_id = me;
  st := public._ach_stats(me);
  with got as (
    insert into public.user_achievements (user_id, ach_id)
    select me, d.id from public._ach_defs() d
    where coalesce((st ->> d.stat)::numeric, 0) >= d.need
    on conflict do nothing
    returning ach_id
  )
  select coalesce(jsonb_agg(ach_id), '[]'::jsonb) into fresh from got;
  return jsonb_build_object(
    'fresh', fresh,
    'list', public._ach_list(me, st),
    'title', (select title from public.user_style where user_id = me),
    'stats', st);
end $$;
revoke all on function public.check_achievements() from public, anon;
grant execute on function public.check_achievements() to authenticated;
