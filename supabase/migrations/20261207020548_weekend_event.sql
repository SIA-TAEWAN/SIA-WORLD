-- 주말 이벤트 (로비 배너 — shared/weekend.js)
--
-- 토 · 일(한국 시간)에 정해진 게임 하나를 한 판만 끝내면 시아코인 100개 (주말마다 한 번).
--
-- 판정: 게임마다 따로 훅을 넣지 않고, 이미 남는 기록에서 "이번 주말(토요일 0시 KST 부터) 그 게임을 한 판 끝냈나" 를 본다.
--   · sia_coin_logs  — 모든 게임이 판을 끝낼 때 _grant_sia_coin(user, '<게임 id>', ref) 로 한 줄 (맞고 · 카지노는 방의 게임 이름,
--                      AI 대전은 ai_matches.game). 15초 안에 이어서 끝낸 판 · 그날 100개를 넘긴 판은 줄이 없다
--                      → 그런 판만 했으면 다음에 기록되는 판(다음 날 판도)으로 받는다 (_grant_sia_coin 을 고치지 않으려고 받아들인 빈틈).
--   · character_play_counts.updated_at — _count_play 를 부르는 게임(탱크 · 레이스 · 배구 · 벽바둑)은 이것도 본다.
--   돌림 후보와 그 게임의 기록 id 는 _weekend_games(). 키우기(마을 · 집사 · 오픈빌리지)는 "한 판" 이 없어 뺐다
--   (마을은 판마다 코인 기록이 없고, 집사 · 오픈빌리지 기록은 돌보기 · 짓기 보상이라 "한 판" 이 아니다).
--
-- 게임 고르기:
--   · app_settings 'weekend_game' (jsonb 글자) = 'auto'(기본) | 'off'(끄기) | 후보 게임 id(지정). 관리자만 set_weekend_game 으로 바꾼다.
--   · auto: 그 주말에 처음 weekend_event() 를 부를 때, 지금 열린(game_open:<id> = true) 후보를 _weekend_games() 순서로 놓고
--     (2026-01-03 토요일부터 센 주말 번호) mod (후보 수) 번째를 골라 weekend_events 에 적는다 → 그 주말 동안 바뀌지 않는다.
--     주마다 다음 게임으로 돌아간다.
--   · 지정: 그 게임으로 이번 주말 줄을 바꾼다 (이미 받은 사람의 보상은 그대로).
--
-- 지급: weekend_event() 를 부를 때 조건이 맞으면 바로 준다 (로비에 들어올 때 자동 지급).
--   wallets.sia_coins 에 바로 더하고 weekend_claims 에 남긴다 (sia_coin_logs 에 넣지 않는다: '게임 한 판' 으로 세지 않게).
--   같은 주말 두 번 막기: 지갑 줄 for update + weekend_claims (user_id, weekend) 기본 키.

create table if not exists public.weekend_events (
  weekend date primary key check (extract(isodow from weekend) = 6),
  game text not null,
  picked_by text not null default 'auto' check (picked_by in ('auto', 'admin')),
  created_at timestamptz not null default now()
);
alter table public.weekend_events enable row level security;
revoke all on public.weekend_events from anon, authenticated;

create table if not exists public.weekend_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  weekend date not null,
  game text not null,
  coins int not null,
  created_at timestamptz not null default now(),
  primary key (user_id, weekend)
);
alter table public.weekend_claims enable row level security;
revoke all on public.weekend_claims from anon, authenticated;

insert into public.app_settings (key, value) values ('weekend_game', '"auto"'::jsonb) on conflict (key) do nothing;

-- 주말 보상 시아코인 (shared/weekend.js 의 WEEKEND_COINS 와 같다)
create or replace function public._weekend_coins() returns int
language sql immutable as $$ select 100 $$;
revoke all on function public._weekend_coins() from public, anon, authenticated;

-- 돌림 후보 (shared/games.js 순서) → 게임 id · 그 게임이 sia_coin_logs / character_play_counts 에 남기는 id 들
create or replace function public._weekend_games() returns table (id text, plays text[], ord int)
language sql immutable as $$
  select t.id, t.plays, t.ord::int from (values
    ('tank', array['tank', 'target'], 1), ('matgo', array['matgo'], 2), ('casino', array['poker', 'holdem', 'blackjack', 'roulette'], 3),
    ('race', array['race'], 4), ('volleyball', array['volleyball'], 5), ('survival', array['survival'], 6), ('defense', array['defense'], 7),
    ('charge', array['charge'], 8), ('finger', array['finger'], 9), ('twelve', array['twelve'], 10), ('tower', array['tower'], 11),
    ('card', array['card'], 12), ('pang', array['pang'], 13), ('ace', array['ace'], 14), ('block', array['block'], 15),
    ('swipe', array['swipe'], 16), ('fruit', array['fruit'], 17), ('box', array['box'], 18), ('traffic', array['traffic'], 19),
    ('wall', array['wall'], 20), ('walk', array['walk'], 21), ('bubble', array['bubble'], 22), ('war', array['war'], 23),
    ('dungeon', array['dungeon'], 24)
  ) as t(id, plays, ord)
$$;
revoke all on function public._weekend_games() from public, anon, authenticated;

-- 이 게임이 열려 있나 (_require_open 과 같이: game_open:<id> 줄이 false 가 아니면 열림. 새 게임은 줄을 꼭 넣는다)
create or replace function public._weekend_open(p_game text) returns boolean
language sql stable set search_path = public as $$
  select coalesce((select value is distinct from 'false'::jsonb from public.app_settings where key = 'game_open:' || p_game), true)
$$;
revoke all on function public._weekend_open(text) from public, anon, authenticated;

-- 주말 첫날(토요일). 주말이 아니면 null
create or replace function public._weekend_of(p_day date) returns date
language sql immutable as $$
  select case extract(isodow from p_day)::int when 6 then p_day when 7 then p_day - 1 else null end
$$;
revoke all on function public._weekend_of(date) from public, anon, authenticated;

-- 자동으로 고르는 게임 (열린 후보 가운데 주말 번호 차례). 열린 후보가 없으면 null
create or replace function public._weekend_auto_pick(p_weekend date) returns text
language sql stable set search_path = public as $$
  with c as (
    select g.id, row_number() over (order by g.ord) - 1 as i, count(*) over () as n
    from public._weekend_games() g where public._weekend_open(g.id)
  )
  select c.id from c where c.i = (((p_weekend - date '2026-01-03') / 7) % c.n + c.n) % c.n
$$;
revoke all on function public._weekend_auto_pick(date) from public, anon, authenticated;

-- 이번 주말 이벤트 (로비가 부른다). 한 판을 끝냈고 아직 안 받았으면 이때 100개를 준다.
-- → { active, weekend, game, endsAt, open, played, claimed, granted, coins, siaCoins }
--   active false 면 { active: false, off?: true, nextAt } (주중 · 관리자가 끔 · 열린 후보 없음)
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
  played := exists (select 1 from public.sia_coin_logs l where l.user_id = me and l.game = any (ps) and l.created_at >= since)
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

-- 관리자: 주말 이벤트 게임 정하기 'auto' | 'off' | 후보 게임 id → 저장한 값
-- (set_app_setting 을 고치지 않고 따로 둔다: 다른 기능과 같은 함수를 동시에 고쳐 마이그레이션 순서가 엉키지 않게)
create or replace function public.set_weekend_game(p_value text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sat date := public._weekend_of(public._kst_today());
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  if p_value is null or not (p_value in ('auto', 'off') or exists (select 1 from public._weekend_games() x where x.id = p_value)) then
    raise exception 'bad value';
  end if;
  insert into public.app_settings (key, value, updated_at, updated_by) values ('weekend_game', to_jsonb(p_value), now(), me)
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = me;
  -- 주말 중에 '자동' 으로 돌리면 이번 주말은 차례대로 다시 고른다 (관리자가 정했던 게임을 지운다)
  if p_value = 'auto' and sat is not null then
    delete from public.weekend_events where weekend = sat and picked_by = 'admin';
  end if;
  return p_value;
end $$;
revoke all on function public.set_weekend_game(text) from public, anon;
grant execute on function public.set_weekend_game(text) to authenticated;

-- 관리자 화면: 지금 값 · 후보 (열림 여부) · 이번 주말 / 다음 주말 자동 차례
create or replace function public.weekend_admin_info() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := public._kst_today(); sat date;
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  sat := coalesce(public._weekend_of(d), d + ((6 - extract(isodow from d)::int + 7) % 7));
  return jsonb_build_object(
    'setting', coalesce((select value #>> '{}' from public.app_settings where key = 'weekend_game'), 'auto'),
    'games', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'open', public._weekend_open(g.id)) order by g.ord) from public._weekend_games() g), '[]'::jsonb),
    'weekend', to_char(sat, 'YYYY-MM-DD'),
    'current', (select game from public.weekend_events where weekend = sat),
    'auto', public._weekend_auto_pick(sat));
end $$;
revoke all on function public.weekend_admin_info() from public, anon;
grant execute on function public.weekend_admin_info() to authenticated;
