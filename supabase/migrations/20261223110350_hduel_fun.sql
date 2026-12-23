-- 해피듀얼 규칙 3 + 새 모드: 칸 효과 · 역전 마나 · 지휘(응원) (화면 HDUEL_RULES 3), 도전의 탑, 고른 사람의 덱과 겨루기, 유닛 숙련.
create or replace function public._hduel_rules() returns int language sql immutable as $$ select 3 $$;
revoke all on function public._hduel_rules() from public, anon, authenticated;

alter table public.hduel_profiles add column if not exists mastery jsonb not null default '{}'::jsonb;  -- 유닛 → 그 유닛을 덱에 넣고 이긴 판 수
alter table public.hduel_profiles add column if not exists tower int not null default 0;                -- 도전의 탑: 깬 단계
alter table public.hduel_runs add column if not exists level int not null default 0;                    -- 도전의 탑: 이 판의 단계
alter table public.hduel_runs drop constraint if exists hduel_runs_opp_kind_check;
alter table public.hduel_runs add constraint hduel_runs_opp_kind_check check (opp_kind in ('easy', 'normal', 'hard', 'saved', 'friend', 'tower'));

create or replace function public._hduel_json(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.hduel_profiles; done int; need int[] := public._hduel_pick_wins();
begin
  select * into pr from public.hduel_profiles where user_id = p_user;
  done := cardinality(pr.units) - cardinality(public._hduel_starters());
  return jsonb_build_object('units', to_jsonb(pr.units), 'deck', to_jsonb(pr.deck), 'wins', pr.wins, 'rating', pr.rating, 'rated', pr.rated,
    'offer', to_jsonb(pr.offer), 'nextPick', case when done >= cardinality(need) then null else greatest(need[done + 1] - pr.wins, 0) end,
    'mastery', pr.mastery, 'tower', pr.tower,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;
revoke all on function public._hduel_json(uuid) from public, anon, authenticated;

-- 겨룰 수 있는 사람들 (덱을 저장한 사람, 점수 높은 순 50명. 관리자 · 나는 없다)
create or replace function public.hduel_people() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.user_id, 'name', t.nickname, 'rating', t.rating, 'deck', to_jsonb(t.deck)) order by t.rating desc, t.user_id)
    from (select h.user_id, p.nickname, h.rating, h.deck from public.hduel_profiles h join public.rank_profiles p on p.id = h.user_id
      where h.user_id <> me and h.deck is not null and array_ndims(h.deck) = 1 and cardinality(h.deck) = 5
      order by h.rating desc, h.user_id limit 50) t), '[]'::jsonb);
end $$;
revoke all on function public.hduel_people() from public, anon;
grant execute on function public.hduel_people() to authenticated;

-- 시작: p_opp 에 'friend'(p_target 의 저장된 덱, 랭킹 점수는 바뀌지 않는다) · 'tower'(도전의 탑, 다음 단계) 를 더했다
drop function if exists public.hduel_start(text[], text, int);
create or replace function public.hduel_start(p_deck text[], p_opp text, p_rules int, p_target uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.hduel_profiles; sd bigint; rid uuid; od text[]; ou uuid; onm text; old record; n int; lv int := 0;
begin
  perform public._require_open('hduel');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_rules is distinct from public._hduel_rules() then raise exception 'old rules'; end if;
  if p_opp is null or p_opp not in ('easy', 'normal', 'hard', 'saved', 'friend', 'tower') then raise exception 'bad deck'; end if;
  insert into public.hduel_profiles (user_id) values (me) on conflict (user_id) do nothing;
  select * into pr from public.hduel_profiles where user_id = me for update;
  -- 1차원 배열만 (2차원 '{{…}}' 도 cardinality 5 · <@ 를 통과한다: 그런 덱이 저장되면 그 덱과 겨루는 사람의 판이 확인되지 않는다)
  if p_deck is null or array_ndims(p_deck) is distinct from 1 or array_position(p_deck, null) is not null or cardinality(p_deck) <> 5 or (select count(distinct u) from unnest(p_deck) u) <> 5 or not (p_deck <@ pr.units) then raise exception 'bad deck'; end if;
  -- 끝내지 않고 나간 저장된 덱 대결은 진 것으로 친다 (씨앗을 아는 기기가 질 판만 버리지 못하게). 그 상대와 오늘 처음일 때만 점수 −10
  for old in select id, opp_user from public.hduel_runs where user_id = me and finished_at is null and opp_kind = 'saved' and opp_user is not null loop
    insert into public.hduel_rated_days (user_id, opp_user, day) values (me, old.opp_user, public._daily_day()) on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      update public.hduel_profiles set rating = rating - least(10, rating), rated = rated + 1, rated_at = now() where user_id = me returning * into pr;
    end if;
    update public.hduel_runs set finished_at = now(), winner = 1, rounds = 0 where id = old.id;
  end loop;
  if p_opp = 'saved' then
    -- 점수가 가까운 사람의 덱 (조금 섞는다). 관리자 · 나 · 덱이 없는 사람은 빼고
    select h.user_id, h.deck, p.nickname into ou, od, onm
      from public.hduel_profiles h join public.rank_profiles p on p.id = h.user_id
      where h.user_id <> me and h.deck is not null and array_ndims(h.deck) = 1 and cardinality(h.deck) = 5
      order by abs(h.rating - pr.rating) + random() * 200 limit 1;
    if ou is null then raise exception 'no opponent'; end if;
  elsif p_opp = 'friend' then
    select h.user_id, h.deck, p.nickname into ou, od, onm
      from public.hduel_profiles h join public.rank_profiles p on p.id = h.user_id
      where h.user_id = p_target and h.user_id <> me and h.deck is not null and array_ndims(h.deck) = 1 and cardinality(h.deck) = 5;
    if ou is null then raise exception 'no opponent'; end if;
  elsif p_opp = 'tower' then
    lv := least(pr.tower + 1, 99);
  end if;
  update public.hduel_profiles set deck = p_deck where user_id = me;
  delete from public.hduel_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  sd := floor(random() * 4294967296)::bigint;
  insert into public.hduel_runs (user_id, seed, deck, opp_kind, opp_deck, opp_user, opp_name, level) values (me, sd, p_deck, p_opp, od, ou, onm, lv) returning id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'kind', p_opp, 'oppDeck', to_jsonb(od), 'oppName', onm, 'level', lv);
end $$;
revoke all on function public.hduel_start(text[], text, int, uuid) from public, anon;
grant execute on function public.hduel_start(text[], text, int, uuid) to authenticated;

-- 끝: 이긴 판은 덱의 유닛마다 숙련 +1, 도전의 탑은 깬 단계를 올린다. 랭킹 점수는 'saved' 만
create or replace function public.hduel_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.hduel_runs; pr public.hduel_profiles; w int := (p_result->>'winner')::int; rn int := (p_result->>'rounds')::int;
  counted boolean; got boolean := false; delta int := 0; n int; v_mis jsonb; u text;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if w is null or w not in (-1, 0, 1) or rn is null or rn < 1 or rn > 5 then raise exception 'bad result'; end if;
  insert into public.hduel_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into pr from public.hduel_profiles where user_id = p_user for update;
  select * into ru from public.hduel_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - interval '6 hours' then raise exception 'too late'; end if;
  -- 건너뛰기를 눌러도 라운드마다 준비 · 결과에 몇 초는 걸린다
  if extract(epoch from (now() - ru.started_at)) < rn * 3 then raise exception 'too fast'; end if;
  update public.hduel_runs set finished_at = now(), winner = w, rounds = rn, log = p_log where id = ru.id;

  counted := ru.opp_kind <> 'easy';   -- AI 쉬움은 연습: 승리 수 · 코인 · 미션 · 숙련에 세지 않는다
  if counted and w = 0 then
    update public.hduel_profiles set wins = wins + 1 where user_id = p_user;
    foreach u in array ru.deck loop
      update public.hduel_profiles set mastery = jsonb_set(mastery, array[u], to_jsonb(coalesce((mastery->>u)::int, 0) + 1)) where user_id = p_user;
    end loop;
    if ru.opp_kind = 'tower' then update public.hduel_profiles set tower = greatest(tower, ru.level) where user_id = p_user; end if;
  end if;
  if ru.opp_kind = 'saved' and ru.opp_user is not null and w in (0, 1) then
    insert into public.hduel_rated_days (user_id, opp_user, day) values (p_user, ru.opp_user, public._daily_day()) on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      delta := case when w = 0 then 20 else -least(10, pr.rating) end;
      update public.hduel_profiles set rating = rating + delta, rated = rated + 1, rated_at = now() where user_id = p_user;
    end if;
    delete from public.hduel_rated_days where user_id = p_user and day < public._daily_day() - 7;
  end if;
  if counted then
    got := public._grant_sia_coin(p_user, 'hduel', 'run:' || ru.id);
    v_mis := public._mission_add('hduel', p_user, coalesce(p_result->'stats', '{}'::jsonb));
  end if;
  perform public._hduel_offer(p_user);
  return jsonb_build_object('winner', w, 'counted', counted, 'gotCoin', got, 'delta', delta, 'profile', public._hduel_json(p_user), 'missions', v_mis);
end $$;
revoke all on function public.hduel_finish_verified(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.hduel_finish_verified(uuid, uuid, jsonb, jsonb) to service_role;
