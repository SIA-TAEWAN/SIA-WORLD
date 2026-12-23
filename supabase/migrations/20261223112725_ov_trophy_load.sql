-- 오픈빌리지: 다른 게임 트로피 장식 + 새 기능의 이름표 (games/openvillage/NEXT.md, 2026-12-23).
-- ov_load 만 다시 정의한다 (20261205053830_openvillage.sql 의 것에 두 가지를 더했다 — 나머지는 그대로):
--   1. 'trophy': 트로피 장식을 놓을 수 있는지 규칙(data.ts TROPHY_NEED)이 볼 숫자. 읽기만 한다 (다른 게임의 표는 바꾸지 않는다)
--        dodgeChamps = 시아피구 리그 우승 수 (쉬움 · 보통 · 어려움 합, dodge_profiles.league.<단계>.champs)
--        dodgeHard   = 그중 어려움 우승 수
--        siegeStars  = 시아공성전 모은 별 (siege_profiles.total_stars)
--        siegeRating = 시아공성전 대전 점수 (siege_profiles.rating, 대전을 한 판도 안 했으면 0)
--   2. names: 건물 주인뿐 아니라 땅 JSON 에 나오는 다른 사람들도 (서리 중인 도둑 · 흔적을 남긴 사람 · 축제탑 기부자 ·
--      이번 주 서리 기록 · 수배된 사람 · 황금 작물을 가져간 사람) — 화면이 이름을 보여 줄 수 있게
-- 해피코인 · 지갑은 건드리지 않는다 (읽기만). service_role 만 부른다 (Edge Function openvillage-action).

create or replace function public.ov_load(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.ov_profiles; w public.ov_world; names jsonb; plays jsonb; coins bigint; adm boolean; nick text;
  st jsonb; it jsonb; trophy jsonb; lg jsonb; stars int; rating int;
begin
  perform public._require_open('openvillage', p_user);
  select p.nickname, coalesce(p.is_admin, false) into nick, adm from public.profiles p where p.id = p_user;
  if p_user is null or nick is null then raise exception 'need login'; end if;
  insert into public.ov_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into pr from public.ov_profiles where user_id = p_user;
  select * into w from public.ov_world where id = 1;
  if not found then
    insert into public.ov_world (id) values (1) on conflict (id) do nothing;
    select * into w from public.ov_world where id = 1;
  end if;
  st := case when jsonb_typeof(w.state) = 'object' then w.state else '{}'::jsonb end;
  it := case when jsonb_typeof(st->'items') = 'object' then st->'items' else '{}'::jsonb end;
  -- 땅에 나오는 사람들의 닉네임
  select coalesce(jsonb_object_agg(p.id::text, p.nickname), '{}'::jsonb) into names
  from public.profiles p
  where p.id::text in (
    select e.value->>'o' from jsonb_each(it) e
    union
    select e.value->'heist'->>'by' from jsonb_each(it) e where jsonb_typeof(e.value->'heist') = 'object'
    union
    select m.value->>'by' from jsonb_each(it) e
      cross join lateral jsonb_array_elements(case when jsonb_typeof(e.value->'marks') = 'array' then e.value->'marks' else '[]'::jsonb end) m
    union
    select k from jsonb_each(it) e
      cross join lateral jsonb_object_keys(case when jsonb_typeof(e.value->'donors') = 'object' then e.value->'donors' else '{}'::jsonb end) k
    union
    select jsonb_object_keys(case when jsonb_typeof(st->'coop'->'donors') = 'object' then st->'coop'->'donors' else '{}'::jsonb end)
    union
    select jsonb_object_keys(case when jsonb_typeof(st->'week'->'seori') = 'object' then st->'week'->'seori' else '{}'::jsonb end)
    union
    select st->'wanted'->>'uid'
    union
    select st->'event'->>'by'
  );
  -- 몬스터 주민 조건: 다른 게임을 한 판 수 (시아코인 기록)
  select coalesce(jsonb_object_agg(l.game, l.n), '{}'::jsonb) into plays
  from (select game, count(*) as n from public.sia_coin_logs where user_id = p_user and game in ('defense', 'survival', 'card', 'dungeon') group by game) l;
  -- 트로피 장식 조건: 시아피구 리그 우승 · 시아공성전 별 / 대전 점수 (줄이 없으면 0)
  select d.league into lg from public.dodge_profiles d where d.user_id = p_user;
  select s.total_stars, case when s.wins + s.losses + s.draws > 0 then s.rating else 0 end into stars, rating
  from public.siege_profiles s where s.user_id = p_user;
  trophy := jsonb_build_object(
    'dodgeChamps',
      (case when lg->'easy'->>'champs' ~ '^[0-9]{1,6}$' then (lg->'easy'->>'champs')::int else 0 end)
      + (case when lg->'normal'->>'champs' ~ '^[0-9]{1,6}$' then (lg->'normal'->>'champs')::int else 0 end)
      + (case when lg->'hard'->>'champs' ~ '^[0-9]{1,6}$' then (lg->'hard'->>'champs')::int else 0 end),
    'dodgeHard', case when lg->'hard'->>'champs' ~ '^[0-9]{1,6}$' then (lg->'hard'->>'champs')::int else 0 end,
    'siegeStars', coalesce(stars, 0),
    'siegeRating', coalesce(rating, 0));
  perform public._ensure_wallet(p_user);
  select sia_coins into coins from public.wallets where user_id = p_user;
  return jsonb_build_object(
    'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'state', pr.state, 'version', pr.version,
    'world', w.state, 'worldVersion', w.version,
    'nickname', nick, 'admin', adm, 'names', names, 'plays', plays, 'trophy', trophy, 'coins', coalesce(coins, 0));
end $$;
revoke all on function public.ov_load(uuid) from public, anon, authenticated;
grant execute on function public.ov_load(uuid) to service_role;
