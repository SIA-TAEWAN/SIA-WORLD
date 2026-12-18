-- 친구 초대 해피코인 이벤트 (2026-12-18 주인): 내 초대 링크로 친구가 가입하면 나는 50개, 친구는 100개. 한 사람이 5명까지.
--   해피코인 1개 = 100원으로 본다. 계정을 여러 개 만들어 받아 가는 것을 막으려고 (20261217065157_new_account_reward_lock.sql 의 규칙:
--   "판을 하지 않아도 주는 보상은 _reward_lock 을 본다") 코인은 가입한 친구의 새 계정 잠금이 풀릴 때
--   (가입 3일 뒤 + 서버가 확인한 10판) 두 사람에게 함께 들어간다. 그때까지는 '기다리는 중'.
--   초대 링크 = 로비 주소 + ?inv=<코드> (shared/invite.js). 가입한 직후 화면이 invite_accept(코드) 를 부른다.
--   지갑(wallets.sia_coins)에 바로 넣고 sia_coin_logs 에는 쓰지 않는다 (그 표는 "끝낸 한 판"). 번 코인이 아니라 업적(_ach_stats coins)에도 넣지 않는다.

-- 값: 초대한 사람 · 초대받은 사람 코인, 한 사람이 초대할 수 있는 수, 가입 뒤 초대를 적을 수 있는 시간
create or replace function public._invite_const() returns jsonb
language sql immutable as $$
  select jsonb_build_object('inviter', 50, 'invitee', 100, 'max', 5, 'joinHours', 24);
$$;
revoke all on function public._invite_const() from public, anon, authenticated;

-- 내 초대 코드. paid = 지금까지 보상을 받은 초대 수 (초대받은 캐릭터가 지워져도 줄지 않는다 → 5명 한도를 다시 채울 수 없다)
create table if not exists public.invite_codes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique check (code ~ '^[a-z0-9]{10}$'),
  paid int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;
revoke all on table public.invite_codes from public, anon, authenticated;

-- 초대 한 건 (초대받은 사람마다 한 줄: 한 계정은 한 번만 초대받는다)
create table if not exists public.invites (
  invitee uuid primary key references public.profiles(id) on delete cascade,
  inviter uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  inviter_coins int not null default 0,
  invitee_coins int not null default 0,
  inviter_seen boolean not null default false,
  invitee_seen boolean not null default false,
  check (inviter <> invitee)
);
create index if not exists invites_inviter_idx on public.invites (inviter);
alter table public.invites enable row level security;
revoke all on table public.invites from public, anon, authenticated;

-- 내 코드 (없으면 만든다)
create or replace function public._invite_code(p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  select code into c from public.invite_codes where user_id = p_user;
  if c is not null then return c; end if;
  for i in 1..8 loop
    begin
      insert into public.invite_codes (user_id, code)
      values (p_user, substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
      on conflict (user_id) do nothing;
      select code into c from public.invite_codes where user_id = p_user;
      if c is not null then return c; end if;
    exception when unique_violation then
      null; -- 코드가 겹쳤다: 다시 뽑는다
    end;
  end loop;
  raise exception 'try again';
end $$;
revoke all on function public._invite_code(uuid) from public, anon, authenticated;

-- 가입한 직후: 초대 코드를 적는다. { ok, nick (초대한 사람), again }
--   새 계정만 (프로필을 만든 지 joinHours 안, 캐릭터를 지우고 다시 만든 계정 · 관리자는 안 됨), 자기 자신 안 됨, 한 번만,
--   초대한 사람이 이미 max 명(받은 것 + 기다리는 것)이면 'invite full'.
create or replace function public.invite_accept(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  k jsonb := public._invite_const();
  pr public.profiles;
  ic public.invite_codes;
  n int;
begin
  if me is null then raise exception 'need login'; end if;
  if p_code is null or p_code !~ '^[a-z0-9]{10}$' then raise exception 'bad invite'; end if;
  select * into pr from public.profiles where id = me for update;
  if not found then raise exception 'need character'; end if;
  if exists (select 1 from public.invites where invitee = me) then
    return jsonb_build_object('ok', true, 'again', true,
      'nick', (select p.nickname from public.invites i join public.profiles p on p.id = i.inviter where i.invitee = me));
  end if;
  if pr.is_admin
     or pr.created_at < now() - make_interval(hours => (k->>'joinHours')::int)
     or exists (select 1 from public.character_resets where user_id = me) then
    raise exception 'invite late';
  end if;
  -- 초대한 사람의 코드 줄을 잠근다: 같은 사람에게 동시에 여럿이 가입해도 max 를 넘지 않는다
  select * into ic from public.invite_codes where code = p_code for update;
  if not found or ic.user_id = me then raise exception 'bad invite'; end if;
  select count(*)::int into n from public.invites where inviter = ic.user_id and paid_at is null;
  if ic.paid + n >= (k->>'max')::int then raise exception 'invite full'; end if;
  insert into public.invites (invitee, inviter) values (me, ic.user_id);
  return jsonb_build_object('ok', true, 'again', false,
    'nick', (select nickname from public.profiles where id = ic.user_id));
end $$;
revoke all on function public.invite_accept(text) from public, anon;
grant execute on function public.invite_accept(text) to authenticated;

-- p_user 가 낀 초대 가운데 줄 수 있게 된 것을 준다 (초대받은 계정의 잠금이 풀린 것) → 준 건수
create or replace function public._invite_settle(p_user uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._invite_const();
  r record;
  n int := 0;
  give_a int; give_b int;
begin
  for r in
    select i.invitee, i.inviter from public.invites i
    where (i.invitee = p_user or i.inviter = p_user) and i.paid_at is null
    order by i.created_at, i.invitee
    for update
  loop
    continue when public._reward_lock(r.invitee) is not null;
    -- 한도 줄을 잠그고 다시 센다 (지금까지 받은 수가 max 면 초대한 사람 몫은 없다 — invite_accept 가 막으므로 평소엔 오지 않는다)
    perform public._invite_code(r.inviter);
    perform 1 from public.invite_codes where user_id = r.inviter for update;
    give_a := case when (select paid from public.invite_codes where user_id = r.inviter) < (k->>'max')::int
                   then (k->>'inviter')::int else 0 end;
    give_b := (k->>'invitee')::int;
    perform public._ensure_wallet(r.inviter);
    perform public._ensure_wallet(r.invitee);
    -- 두 지갑은 언제나 id 순서로 잠근다 (서로 엇갈려 기다리지 않게)
    perform 1 from public.wallets where user_id in (r.inviter, r.invitee) order by user_id for update;
    update public.wallets set sia_coins = sia_coins + give_a where user_id = r.inviter;
    update public.wallets set sia_coins = sia_coins + give_b where user_id = r.invitee;
    update public.invite_codes set paid = paid + 1 where user_id = r.inviter and give_a > 0;
    update public.invites set paid_at = now(), inviter_coins = give_a, invitee_coins = give_b where invitee = r.invitee;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._invite_settle(uuid) from public, anon, authenticated;

-- 로비 카드: 줄 수 있는 것을 주고 내 상태를 돌려준다.
-- { code, max, inviterCoins, inviteeCoins, paid, waiting: [닉네임], left, mine: null | { from, paid, lock },
--   notices: [{ kind: 'inviter' | 'invitee', coins, nick }] (한 번만), siaCoins }
create or replace function public.invite_status() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  k jsonb := public._invite_const();
  v_code text; v_paid int; v_wait jsonb; v_mine jsonb; v_notes jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me) then raise exception 'need character'; end if;
  v_code := public._invite_code(me);
  perform public._invite_settle(me);
  select paid into v_paid from public.invite_codes where user_id = me;
  select coalesce(jsonb_agg(p.nickname order by i.created_at), '[]'::jsonb) into v_wait
  from public.invites i join public.profiles p on p.id = i.invitee
  where i.inviter = me and i.paid_at is null;
  select jsonb_build_object('from', p.nickname, 'paid', i.paid_at is not null,
           'lock', case when i.paid_at is null then public._reward_lock(me) end)
  into v_mine
  from public.invites i join public.profiles p on p.id = i.inviter where i.invitee = me;
  with a as (
    update public.invites i set inviter_seen = true
    where i.inviter = me and i.paid_at is not null and not i.inviter_seen
    returning i.invitee as other, i.inviter_coins as coins, i.paid_at
  ), b as (
    update public.invites i set invitee_seen = true
    where i.invitee = me and i.paid_at is not null and not i.invitee_seen
    returning i.inviter as other, i.invitee_coins as coins, i.paid_at
  ), u as (
    select 'inviter' as kind, other, coins, paid_at from a where coins > 0
    union all
    select 'invitee', other, coins, paid_at from b where coins > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', u.kind, 'coins', u.coins,
           'nick', (select nickname from public.profiles where id = u.other)) order by u.paid_at), '[]'::jsonb)
  into v_notes from u;
  return jsonb_build_object(
    'code', v_code, 'max', (k->>'max')::int, 'inviterCoins', (k->>'inviter')::int, 'inviteeCoins', (k->>'invitee')::int,
    'paid', v_paid, 'waiting', v_wait,
    'left', greatest(0, (k->>'max')::int - v_paid - jsonb_array_length(v_wait)),
    'mine', v_mine, 'notices', v_notes,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0));
end $$;
revoke all on function public.invite_status() from public, anon;
grant execute on function public.invite_status() to authenticated;
