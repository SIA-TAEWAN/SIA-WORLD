-- 129 시아블록 테마: 판과 블록 모양만 바꾸는 꾸미기 (점수 · 규칙과 상관없음)
--   테마 5가지 (games/block/src/ui/themes.ts 의 THEME_IDS · THEME_PRICE 와 같이 고친다 — tests/sql.test.ts)
--   기본 테마 'basic' 은 누구나 무료.
--   block_themes()            → { owned: [..], current, price, siaCoins }
--   block_buy_theme(theme)    → { ok: true, siaCoins, owned, current } | { ok: false, reason: 'owned' | 'coin', owned, current, siaCoins, price }
--                               사면 바로 그 테마를 쓴다. 'bad theme'
--   block_set_theme(theme)    → { current }   'bad theme' · 'not owned'

create or replace function public._block_theme_ids() returns text[]
language sql immutable as $$ select array['jelly', 'gem', 'wood', 'neon', 'xmas']::text[] $$;
revoke all on function public._block_theme_ids() from public, anon, authenticated;

create or replace function public._block_theme_price() returns int
language sql immutable as $$ select 50 $$;
revoke all on function public._block_theme_price() from public, anon, authenticated;

create table if not exists public.block_owned_themes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  theme text not null,
  price int not null check (price >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, theme)
);
alter table public.block_owned_themes enable row level security;
revoke all on public.block_owned_themes from anon, authenticated;

create table if not exists public.block_theme_pick (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme text not null default 'basic'
);
alter table public.block_theme_pick enable row level security;
revoke all on public.block_theme_pick from anon, authenticated;

create or replace function public._block_theme_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'owned', coalesce((select jsonb_agg(theme order by created_at) from public.block_owned_themes where user_id = p_user), '[]'::jsonb),
    'current', coalesce((select theme from public.block_theme_pick where user_id = p_user), 'basic'),
    'price', public._block_theme_price(),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0))
$$;
revoke all on function public._block_theme_json(uuid) from public, anon, authenticated;

create or replace function public.block_themes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  return public._block_theme_json(me);
end $$;
revoke all on function public.block_themes() from public, anon;
grant execute on function public.block_themes() to authenticated;

create or replace function public.block_buy_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); price int := public._block_theme_price(); bal bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = any(public._block_theme_ids())) then raise exception 'bad theme'; end if;
  perform public._ensure_wallet(me);
  -- 지갑 줄을 먼저 잠가서 두 번 눌러도 한 번만 빠진다
  select sia_coins into bal from public.wallets where user_id = me for update;
  if exists (select 1 from public.block_owned_themes where user_id = me and theme = p_theme) then
    return public._block_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  if bal < price then
    return public._block_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'coin');
  end if;
  perform public._spend_sia_coin(me, price, 'block', 'theme:' || p_theme);
  insert into public.block_owned_themes (user_id, theme, price) values (me, p_theme, price);
  insert into public.block_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return public._block_theme_json(me) || jsonb_build_object('ok', true);
end $$;
revoke all on function public.block_buy_theme(text) from public, anon;
grant execute on function public.block_buy_theme(text) to authenticated;

create or replace function public.block_set_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = 'basic' or p_theme = any(public._block_theme_ids())) then raise exception 'bad theme'; end if;
  if p_theme <> 'basic' and not exists (select 1 from public.block_owned_themes where user_id = me and theme = p_theme) then
    raise exception 'not owned';
  end if;
  insert into public.block_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return jsonb_build_object('current', p_theme);
end $$;
revoke all on function public.block_set_theme(text) from public, anon;
grant execute on function public.block_set_theme(text) to authenticated;
