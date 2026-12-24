-- 해피소환사 이벤트 (games/hsummon/CLAUDE.md '이벤트'). 숫자 · 기간의 규칙은 supabase/functions/_shared/hsummon/events.ts 한 벌.
--
-- 이 파일이 맡는 것 (서버만 알 수 있거나, 여러 사람을 한꺼번에 봐야 하는 것):
--   1) 이벤트 기간 설정: app_settings 'hsummon_events' = { "open": <시작 ms>, "pulls": [<시작 ms>, <끝 ms>] } (0 = 꺼짐).
--      hsummon_load 가 'ev' 로 내보내고 규칙이 상태(evc)에 적는다. 관리자: admin_hsummon_events() · admin_hsummon_set_event(key, from, to).
--   2) 서버 우편(hsummon_grants)에 종류(kind) · 참조(ref) · 보상(reward jsonb)을 더한다 — 탑 순위(dia)뿐 아니라 쿠폰도 같은 길로 간다:
--      hsummon_load 의 inbox → 규칙이 게임 우편에 넣음 → hsummon_commit 이 같은 트랜잭션에서 delivered 로 표시 (한 번만).
--   3) 쿠폰: hsummon_coupons (글자 · 보상 · 기간 · 전체 횟수) · hsummon_coupon_uses (계정마다 한 번) · hsummon_coupon_tries (틀린 입력 제한).
--      hsummon_coupon_redeem(user, code) 는 service_role(Edge Function)만 부른다. 쿠폰 글자는 기기로 나가지 않는다.
--      관리자: admin_hsummon_coupon(...) 만들기 · admin_hsummon_coupons() 목록 · admin_hsummon_coupon_off(code) 끄기.
--   4) 탑 주간 순위 정산을 늦게 돌아도 되게: 아직 정산하지 않은 지난 주들을 모두 (주마다 한 번만 — hsummon_weeks_done).
--
-- 주말 2배 · 오픈 출석 · 누적 뽑기 · 복귀 선물은 상태(state jsonb) 안에서 규칙이 서버 시각으로 처리한다 — SQL 에 숫자를 두지 않는다.
-- 새 계정 보상 잠금(_reward_lock)은 '플레이 없이 나오는 해피코인'을 막는 것이다. 이 게임은 해피코인을 주지 않고(다이아 · 뽑기권은 계정 밖으로
-- 나가지 못하는 게임 재화), 탑 순위는 서버가 다시 돌려 확인한 전투로만 오르므로 여기에는 걸지 않는다.

-- ---------- 1) 이벤트 기간 ----------
insert into public.app_settings (key, value) values ('hsummon_events', '{"open": 0, "pulls": [0, 0]}'::jsonb) on conflict (key) do nothing;

create or replace function public.admin_hsummon_events() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  return coalesce((select value from public.app_settings where key = 'hsummon_events'), '{"open": 0, "pulls": [0, 0]}'::jsonb);
end $$;
revoke all on function public.admin_hsummon_events() from public, anon;
grant execute on function public.admin_hsummon_events() to authenticated;

-- p_key 'open': p_from 에 오픈 출석을 시작 (null = 끔; 기간은 규칙의 EV.open.days). p_key 'pulls': p_from ~ p_to 동안 누적 뽑기 (p_from null = 끔).
-- 진행 중인 이벤트의 시작 시각을 바꾸면 새 이벤트로 본다 (모두 처음부터) — 일찍 끝내려면 끄기만 한다.
create or replace function public.admin_hsummon_set_event(p_key text, p_from timestamptz, p_to timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  a bigint := case when p_from is null then 0 else floor(extract(epoch from p_from) * 1000)::bigint end;
  b bigint := case when p_to is null then 0 else floor(extract(epoch from p_to) * 1000)::bigint end;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  insert into public.app_settings (key, value) values ('hsummon_events', '{"open": 0, "pulls": [0, 0]}'::jsonb) on conflict (key) do nothing;
  select value into v from public.app_settings where key = 'hsummon_events' for update;
  if jsonb_typeof(v) <> 'object' then v := '{"open": 0, "pulls": [0, 0]}'::jsonb; end if;
  if p_key = 'open' then
    if a < 0 then raise exception 'bad value'; end if;
    -- 켜져 있는 이벤트의 시작을 다른 시각으로 바로 바꾸지 못한다 (모두 처음부터 다시 받게 된다) — 먼저 끈다
    if a <> 0 and coalesce((v->>'open')::bigint, 0) not in (0, a) then raise exception 'turn off first'; end if;
    v := jsonb_set(v, '{open}', to_jsonb(a));
  elsif p_key = 'pulls' then
    if a = 0 then
      v := jsonb_set(v, '{pulls}', '[0, 0]'::jsonb);
    else
      if a < 0 or b <= a or b - a > 90::bigint * 86400000 then raise exception 'bad value'; end if;
      if coalesce((v->'pulls'->>0)::bigint, 0) not in (0, a) then raise exception 'turn off first'; end if;
      v := jsonb_set(v, '{pulls}', jsonb_build_array(a, b));
    end if;
  else
    raise exception 'bad value';
  end if;
  update public.app_settings set value = v, updated_at = now(), updated_by = auth.uid() where key = 'hsummon_events';
  return v;
end $$;
revoke all on function public.admin_hsummon_set_event(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_hsummon_set_event(text, timestamptz, timestamptz) to authenticated;

-- ---------- 2) 서버 우편: 종류 · 참조 · 보상 ----------
alter table public.hsummon_grants add column if not exists kind text not null default 'tower';
alter table public.hsummon_grants add column if not exists ref text;
alter table public.hsummon_grants add column if not exists reward jsonb;
alter table public.hsummon_grants alter column week drop not null;
alter table public.hsummon_grants alter column place drop not null;
alter table public.hsummon_grants alter column dia drop not null;
alter table public.hsummon_grants drop constraint if exists hsummon_grants_has_reward;
alter table public.hsummon_grants add constraint hsummon_grants_has_reward
  check (dia is not null or (reward is not null and jsonb_typeof(reward) = 'object'));
-- 같은 사람에게 같은 것(종류 + 참조)은 한 번만 (탑 순위는 원래의 unique (user_id, week))
create unique index if not exists hsummon_grants_ref_idx on public.hsummon_grants (user_id, kind, ref) where ref is not null;

-- 보상 한 통의 상한 (규칙 events.ts 의 EV.coupon.cap 과 같다 — scripts/pg-hsummon.ts 가 견준다)
create or replace function public._hsummon_reward_cap() returns jsonb language sql immutable as $$
  select '{"dia": 1000, "gold": 1000000, "exp": 5000, "stone": 100, "tc": 30, "tg": 30, "hsel": 1, "pick": 1}'::jsonb
$$;
revoke all on function public._hsummon_reward_cap() from public, anon, authenticated;

-- 보상 jsonb 가 쓸 수 있는 꼴인가: 아는 칸만, 1 이상 상한 이하의 정수, 하나 이상
create or replace function public._hsummon_reward_ok(p_reward jsonb) returns boolean language plpgsql immutable as $$
declare k text; v jsonb; cap jsonb := public._hsummon_reward_cap(); n int := 0; x numeric;
begin
  if p_reward is null or jsonb_typeof(p_reward) <> 'object' then return false; end if;
  for k, v in select * from jsonb_each(p_reward) loop
    if not (cap ? k) or jsonb_typeof(v) <> 'number' then return false; end if;
    x := (v #>> '{}')::numeric;
    if x <> floor(x) or x < 1 or x > (cap ->> k)::numeric then return false; end if;
    n := n + 1;
  end loop;
  return n > 0;
end $$;
revoke all on function public._hsummon_reward_ok(jsonb) from public, anon, authenticated;

-- 읽기 (20261224040947_hsummon.sql 그대로 + inbox 에 reward, 이벤트 설정 ev). 우편은 한 번에 20통까지 (나머지는 다음 읽기에)
create or replace function public.hsummon_load(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.hsummon_profiles;
begin
  perform public._require_open('hsummon', p_user);
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  perform public._ensure_wallet(p_user);
  insert into public.hsummon_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into pr from public.hsummon_profiles where user_id = p_user;
  return jsonb_build_object(
    'state', pr.state, 'version', pr.version,
    'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'sia', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
    'ev', (select value from public.app_settings where key = 'hsummon_events'),
    'inbox', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'dia', g.dia, 'reward', g.reward) order by g.id)
                       from (select * from public.hsummon_grants where user_id = p_user and delivered_at is null order by id limit 20) g), '[]'::jsonb));
end $$;
revoke all on function public.hsummon_load(uuid) from public, anon, authenticated;
grant execute on function public.hsummon_load(uuid) to service_role;

-- ---------- 3) 쿠폰 ----------
create table if not exists public.hsummon_coupons (
  code text primary key check (code ~ '^[A-Z0-9-]{4,24}$'),
  title text not null check (char_length(title) between 1 and 40),
  -- 손으로 넣는 줄(SQL 편집기)도 같은 확인을 거친다
  reward jsonb not null check (public._hsummon_reward_ok(reward)),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- 전체 사용 횟수 제한 (null = 없음)
  max_uses int check (max_uses > 0),
  used int not null default 0 check (used >= 0),
  created_at timestamptz not null default now()
);
alter table public.hsummon_coupons enable row level security;
revoke all on public.hsummon_coupons from anon, authenticated;

create table if not exists public.hsummon_coupon_uses (
  code text not null references public.hsummon_coupons(code) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  used_at timestamptz not null default now(),
  primary key (code, user_id)
);
create index if not exists hsummon_coupon_uses_user_idx on public.hsummon_coupon_uses (user_id);
alter table public.hsummon_coupon_uses enable row level security;
revoke all on public.hsummon_coupon_uses from anon, authenticated;

-- 틀린 쿠폰 입력 (10분에 5번까지)
create table if not exists public.hsummon_coupon_tries (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists hsummon_coupon_tries_user_idx on public.hsummon_coupon_tries (user_id, at);
alter table public.hsummon_coupon_tries enable row level security;
revoke all on public.hsummon_coupon_tries from anon, authenticated;

-- 쿠폰 쓰기 (Edge Function 만): 되면 서버 우편 한 통을 넣는다. 결과는 { ok, title } 또는 { ok: false, error } —
-- 틀린 입력을 세어 두어야 하므로 거절을 예외로 던지지 않는다 (예외는 그 기록까지 되돌린다).
--   bad coupon 없는 글자 (아직 시작 전인 것도) · coupon expired 기간이 지남 · coupon used 이 계정이 이미 씀 · coupon ended 전체 횟수가 참 · coupon wait 틀린 입력이 많음
create or replace function public.hsummon_coupon_redeem(p_user uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.hsummon_coupons;
  v_code text := upper(btrim(coalesce(p_code, '')));
  fails int;
  n int;
begin
  perform public._require_open('hsummon', p_user);
  -- 같은 사람의 쿠폰 입력은 한 번에 하나씩 (틀린 횟수 세기 · 두 번 쓰기가 겹치지 않게)
  perform 1 from public.hsummon_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;

  select count(*) into fails from public.hsummon_coupon_tries where user_id = p_user and at > now() - interval '10 minutes';
  if fails >= 5 then return jsonb_build_object('ok', false, 'error', 'coupon wait'); end if;

  if v_code ~ '^[A-Z0-9-]{4,24}$' then
    select * into c from public.hsummon_coupons where code = v_code for update;
  end if;
  if c.code is null or now() < c.starts_at then
    delete from public.hsummon_coupon_tries where user_id = p_user and at < now() - interval '1 day';
    insert into public.hsummon_coupon_tries (user_id) values (p_user);
    return jsonb_build_object('ok', false, 'error', 'bad coupon');
  end if;
  if now() >= c.expires_at then return jsonb_build_object('ok', false, 'error', 'coupon expired'); end if;
  if exists (select 1 from public.hsummon_coupon_uses where code = c.code and user_id = p_user) then
    return jsonb_build_object('ok', false, 'error', 'coupon used');
  end if;
  if c.max_uses is not null and c.used >= c.max_uses then return jsonb_build_object('ok', false, 'error', 'coupon ended'); end if;

  -- 우편 줄이 먼저다: 같은 코드를 지웠다 다시 만든 쿠폰이면 옛 줄이 있어 새로 안 들어간다 → 쓴 것으로 답한다 (횟수도 안 센다)
  insert into public.hsummon_grants (user_id, kind, ref, title, reward)
    values (p_user, 'coupon', c.code, c.title, c.reward)
    on conflict (user_id, kind, ref) where ref is not null do nothing;
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('ok', false, 'error', 'coupon used'); end if;
  insert into public.hsummon_coupon_uses (code, user_id) values (c.code, p_user) on conflict do nothing;
  update public.hsummon_coupons set used = used + 1 where code = c.code;
  return jsonb_build_object('ok', true, 'title', c.title);
end $$;
revoke all on function public.hsummon_coupon_redeem(uuid, text) from public, anon, authenticated;
grant execute on function public.hsummon_coupon_redeem(uuid, text) to service_role;

-- 관리자: 쿠폰 만들기. p_reward 예: {"dia": 100, "tc": 3} (칸 · 상한은 _hsummon_reward_cap). p_max_uses null = 횟수 제한 없음
create or replace function public.admin_hsummon_coupon(
  p_code text, p_title text, p_reward jsonb, p_expires timestamptz, p_max_uses int default null, p_starts timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_code text := upper(btrim(coalesce(p_code, ''))); v_title text := btrim(coalesce(p_title, '')); v_from timestamptz := coalesce(p_starts, now());
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  if v_code !~ '^[A-Z0-9-]{4,24}$' then raise exception 'bad code'; end if;
  if char_length(v_title) not between 1 and 40 then raise exception 'bad title'; end if;
  if not public._hsummon_reward_ok(p_reward) then raise exception 'bad reward'; end if;
  if p_expires is null or p_expires <= v_from or p_expires <= now() or p_expires > now() + interval '366 days' then raise exception 'bad expiry'; end if;
  if p_max_uses is not null and p_max_uses < 1 then raise exception 'bad value'; end if;
  if exists (select 1 from public.hsummon_coupons where code = v_code) then raise exception 'coupon exists'; end if;
  insert into public.hsummon_coupons (code, title, reward, starts_at, expires_at, max_uses)
    values (v_code, v_title, p_reward, v_from, p_expires, p_max_uses);
  return jsonb_build_object('code', v_code, 'title', v_title, 'reward', p_reward, 'startsAt', v_from, 'expiresAt', p_expires, 'maxUses', p_max_uses);
end $$;
revoke all on function public.admin_hsummon_coupon(text, text, jsonb, timestamptz, int, timestamptz) from public, anon;
grant execute on function public.admin_hsummon_coupon(text, text, jsonb, timestamptz, int, timestamptz) to authenticated;

create or replace function public.admin_hsummon_coupons() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'title', c.title, 'reward', c.reward, 'startsAt', c.starts_at,
      'expiresAt', c.expires_at, 'maxUses', c.max_uses, 'used', c.used) order by c.created_at desc)
    from public.hsummon_coupons c), '[]'::jsonb);
end $$;
revoke all on function public.admin_hsummon_coupons() from public, anon;
grant execute on function public.admin_hsummon_coupons() to authenticated;

-- 관리자: 쿠폰 끄기 (지금 만료시킨다 — 이미 받은 것은 그대로)
create or replace function public.admin_hsummon_coupon_off(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  update public.hsummon_coupons set expires_at = least(expires_at, now()) where code = v_code;
  if not found then raise exception 'no coupon'; end if;
  return public.admin_hsummon_coupons();
end $$;
revoke all on function public.admin_hsummon_coupon_off(text) from public, anon;
grant execute on function public.admin_hsummon_coupon_off(text) to authenticated;

-- ---------- 4) 탑 주간 순위 정산: 늦게 돌아도, 두 번 돌아도 ----------
-- 아직 정산하지 않은 지난 주(최근 8주 안)를 모두 본다. 주마다 hsummon_weeks_done 에 먼저 줄을 넣고, 넣은 쪽만 보상을 만든다
-- (동시에 두 번 돌면 뒤의 것은 그 줄에서 기다렸다가 아무것도 하지 않는다). 보상 줄도 unique (user_id, week) 라 두 번 들어가지 않는다.
-- 순위는 그 주에 새로 오른 층수 — 서버가 전투를 다시 돌려 저장한 값(hsummon_commit)만 쓴다. 관리자는 뺀다 (rank_profiles).
-- 프로필에는 이번 주와 바로 앞에 활동한 주의 기록만 남는다: 한 주 넘게 늦은 정산은 그 뒤로 두 주 더 활동한 사람의 그 주 기록을 보지 못한다.
create or replace function public._hsummon_settle_due() returns int
language plpgsql security definer set search_path = public as $$
declare cur int := public._hsummon_week(now()); w int; n int := 0; k int;
begin
  for w in
    select x.w from (
      select b.week as w from public.hsummon_profiles b where b.week_gain > 0
      union select b.pweek from public.hsummon_profiles b where b.pweek_gain > 0
      union select cur - 1) x
    where x.w < cur and x.w >= cur - 8 and not exists (select 1 from public.hsummon_weeks_done d where d.week = x.w)
    order by x.w
  loop
    insert into public.hsummon_weeks_done (week) values (w) on conflict (week) do nothing;
    if not found then continue; end if;
    with gains as (
      select b.user_id,
        case when b.week = w then b.week_gain else b.pweek_gain end as gain,
        case when b.week = w then b.week_at else b.pweek_at end as at
      from public.hsummon_profiles b join public.rank_profiles p on p.id = b.user_id
      where (b.week = w and b.week_gain > 0) or (b.pweek = w and b.pweek_gain > 0)
    ), ranked as (
      select user_id, gain, (row_number() over (order by gain desc, at asc nulls last, user_id))::int as place from gains
    )
    insert into public.hsummon_grants (user_id, kind, week, place, title, dia)
      select user_id, 'tower', w, place, '끝없는 탑 주간 ' || place || '위 보상', public._hsummon_week_prize(place)
      from ranked where place <= 10
      on conflict (user_id, week) do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end $$;
revoke all on function public._hsummon_settle_due() from public, anon, authenticated;
