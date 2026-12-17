-- 관리자가 해피코인 보내기 (2026-12-17 주인). 로비 관리자 설정 → 🎁 해피코인 보내기.
-- 해피코인 1개 = 100원으로 본다: 한 사람에게 한 번에 1~1,000개 (주인이 정한 한도), 보낸 것은 모두 coin_gifts 에 남는다.
-- 지갑(wallets.sia_coins)에 바로 넣고 sia_coin_logs 에는 쓰지 않는다 (그 표는 "끝낸 한 판"이라는 뜻).
-- 번 코인이 아니라서 업적(_ach_stats 의 coins)에는 넣지 않는다.
create table if not exists public.coin_gifts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  coins int not null check (coins between 1 and 1000),
  memo text not null default '',
  batch uuid not null,
  sent_by uuid references auth.users(id) on delete set null,
  sent_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists coin_gifts_user_idx on public.coin_gifts (user_id) where seen_at is null;
-- 한 번 보내기(batch)에 한 사람은 한 줄: 같은 요청이 두 번 와도 두 번 주지 않는다
create unique index if not exists coin_gifts_batch_user_idx on public.coin_gifts (batch, user_id);
create index if not exists coin_gifts_sent_idx on public.coin_gifts (sent_at desc);
alter table public.coin_gifts enable row level security;
revoke all on table public.coin_gifts from public, anon, authenticated;

-- 관리자만: p_user 한 사람에게, null 이면 관리자를 뺀 모두에게 p_coins 개씩. { count, coins, total, again }
-- p_batch = 화면이 보내기마다 만드는 uuid. 응답이 끊겨 같은 것을 다시 보내면 주지 않고 그때 결과를 돌려준다 (again = true)
create or replace function public.admin_send_coins(p_user uuid, p_coins int, p_memo text, p_batch uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  memo text := left(btrim(regexp_replace(coalesce(p_memo, ''), '\s+', ' ', 'g')), 60);
  b uuid := p_batch;
  r record;
  n int := 0;
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  if p_coins is null or p_coins not between 1 and 1000 then raise exception 'bad coins'; end if;
  if b is null then raise exception 'bad batch'; end if;
  -- 같은 요청이 동시에 두 번 와도 하나씩 (트랜잭션이 끝날 때까지 잠근다)
  perform pg_advisory_xact_lock(hashtextextended('coin_gift:' || b::text, 0));
  select count(*)::int into n from public.coin_gifts where batch = b;
  if n > 0 then
    return (select jsonb_build_object('count', n, 'coins', min(coins), 'total', sum(coins)::int, 'again', true) from public.coin_gifts where batch = b);
  end if;
  if p_user is not null and not exists (select 1 from public.profiles where id = p_user) then raise exception 'no user'; end if;
  for r in
    select id from public.profiles
    where (p_user is not null and id = p_user) or (p_user is null and not is_admin)
    order by id
  loop
    -- 프로필 줄을 먼저 잠근다 (_delete_character 와 같은 순서): 그 사이 캐릭터가 지워졌으면 건너뛴다
    perform 1 from public.profiles where id = r.id for update;
    if not found then continue; end if;
    perform public._ensure_wallet(r.id);
    perform 1 from public.wallets where user_id = r.id for update;
    update public.wallets set sia_coins = sia_coins + p_coins where user_id = r.id;
    insert into public.coin_gifts (user_id, coins, memo, batch, sent_by) values (r.id, p_coins, memo, b, me);
    n := n + 1;
  end loop;
  return jsonb_build_object('count', n, 'coins', p_coins, 'total', n * p_coins, 'again', false);
end $$;
revoke all on function public.admin_send_coins(uuid, int, text, uuid) from public, anon;
grant execute on function public.admin_send_coins(uuid, int, text, uuid) to authenticated;

-- 관리자만: 최근 보낸 기록 (한 번 보낸 것 = 한 줄) [{ at, coins, count, memo, to }]
create or replace function public.admin_coin_gifts(p_limit int default 10) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('at', t.at, 'coins', t.coins, 'count', t.cnt, 'memo', t.memo, 'to', t.who) order by t.at desc), '[]'::jsonb)
  into out
  from (
    select g.batch, min(g.sent_at) at, min(g.coins) coins, count(*)::int cnt, min(g.memo) memo,
      case when count(*) = 1 then (select p.nickname from public.profiles p where p.id = min(g.user_id::text)::uuid) end who
    from public.coin_gifts g
    group by g.batch
    order by min(g.sent_at) desc
    limit least(greatest(coalesce(p_limit, 10), 1), 50)
  ) t;
  return out;
end $$;
revoke all on function public.admin_coin_gifts(int) from public, anon;
grant execute on function public.admin_coin_gifts(int) to authenticated;

-- 받은 사람: 아직 안 본 선물을 돌려주고 본 것으로 적는다 (로비에서 한 번만 보인다) [{ coins, memo }]
create or replace function public.coin_gift_notices() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); out jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  with seen as (
    update public.coin_gifts set seen_at = now()
    where user_id = me and seen_at is null
    returning id, coins, memo
  )
  select coalesce(jsonb_agg(jsonb_build_object('coins', coins, 'memo', memo) order by id), '[]'::jsonb) into out from seen;
  return out;
end $$;
revoke all on function public.coin_gift_notices() from public, anon;
grant execute on function public.coin_gift_notices() to authenticated;
