-- 엘리멘탈 듀얼 '다시 보기' (games/hduel): 끝난 내 판을 기기가 같은 규칙 코드(_shared/hduel)로 다시 돌려 본다. 보기만 한다 — 여기에는 읽기뿐이고
-- 해피코인 · 미션 · 승리 수 · 랭킹 점수 · 숙련을 건드리는 것이 하나도 없다.
--
-- 새로 생기는 것
--   hduel_runs.rules        그 판을 시작한 규칙 번호 (hduel_start 가 확인한 p_rules = 그때의 _hduel_rules()). 이 파일 전에 시작한 판은 null 로 남는다
--                           → 화면은 '이전 버전' 으로 보여 주고 다시 돌리지 않는다 (어느 규칙으로 둔 판인지 모르므로).
--                           끝낼 때가 아니라 시작할 때 적는다: 규칙을 올리는 배포 도중(SQL 은 새 번호 · hduel-finish 는 아직 옛 코드)에 끝난 판에도
--                           그 판을 실제로 둔 번호가 남는다.
--   hduel_replay_list()     → [{ id, kind, oppName, level, winner, rounds, at, rules }]   내 끝난 판 중 입력 기록(log)이 있는 최근 5판, 새 것부터.   'need login'
--                           (끝내지 않고 나가서 패배로 닫힌 판은 기록이 없어 나오지 않는다)
--   hduel_replay_get(run)   → { id, seed, deck, kind, oppDeck, oppName, level, log, rules, winner, rounds, at }   내 판만.   'need login' · 'no run'
--                           oppDeck 이 null 이면 AI 덱: 화면이 hduel-finish 와 같은 식 aiDeck(seed, kind) 로 만든다. 남의 판 · 없는 판 · 기록 없는 판은 모두 'no run'
--   hduel_runs_replay_idx   (user_id, finished_at desc) — 목록이 내 판을 다 훑지 않게 (기록이 있는 끝난 판만)
-- 다시 정의 (최신 정의를 그대로 옮기고 바뀐 곳만)
--   hduel_start(text[], text, int, uuid)   20261223110350_hduel_fun.sql + 판을 만드는 insert 에 rules 한 칸 (그 한 줄만 바뀌었다 — scripts/pg-hduel-replay.ts 가 본문을 견준다)
--
-- 두 읽기 함수는 _require_open 을 부르지 않는다 (판을 시작하지 않는다). 표는 여전히 기기가 직접 못 읽는다.

alter table public.hduel_runs add column if not exists rules int;   -- 그 판을 시작한 규칙 번호 (이 열이 생기기 전의 판은 null)
create index if not exists hduel_runs_replay_idx on public.hduel_runs (user_id, finished_at desc) where finished_at is not null and log is not null;

-- 시작: 20261223110350_hduel_fun.sql 의 정의 그대로 + 판에 규칙 번호를 적는다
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
  insert into public.hduel_runs (user_id, seed, deck, opp_kind, opp_deck, opp_user, opp_name, level, rules) values (me, sd, p_deck, p_opp, od, ou, onm, lv, p_rules) returning id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'kind', p_opp, 'oppDeck', to_jsonb(od), 'oppName', onm, 'level', lv);
end $$;
revoke all on function public.hduel_start(text[], text, int, uuid) from public, anon;
grant execute on function public.hduel_start(text[], text, int, uuid) to authenticated;

-- 다시 보기 목록: 내 끝난 판 중 입력 기록이 있는 최근 5판 (새 것부터). 기록(log)은 싣지 않는다
create or replace function public.hduel_replay_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'need login'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.opp_kind, 'oppName', t.opp_name, 'level', t.level,
      'winner', t.winner, 'rounds', t.rounds, 'at', t.finished_at, 'rules', t.rules) order by t.finished_at desc, t.id)
    from (select r.id, r.opp_kind, r.opp_name, r.level, r.winner, r.rounds, r.finished_at, r.rules from public.hduel_runs r
      where r.user_id = me and r.finished_at is not null and r.log is not null
      order by r.finished_at desc, r.id limit 5) t), '[]'::jsonb);
end $$;
revoke all on function public.hduel_replay_list() from public, anon, authenticated;
grant execute on function public.hduel_replay_list() to authenticated;

-- 다시 볼 판 하나: 규칙이 그 판을 다시 돌리는 데 쓰는 것 모두 (씨앗 · 내 덱 · 상대 · 탑 단계 · 입력 기록 · 규칙 번호) + 적혀 있는 결과. 내 판만
create or replace function public.hduel_replay_get(p_run uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.hduel_runs;
begin
  if me is null then raise exception 'need login'; end if;
  select * into r from public.hduel_runs where id = p_run and user_id = me and finished_at is not null and log is not null;
  if r.id is null then raise exception 'no run'; end if;
  return jsonb_build_object('id', r.id, 'seed', r.seed, 'deck', to_jsonb(r.deck), 'kind', r.opp_kind, 'oppDeck', to_jsonb(r.opp_deck), 'oppName', r.opp_name,
    'level', r.level, 'log', r.log, 'rules', r.rules, 'winner', r.winner, 'rounds', r.rounds, 'at', r.finished_at);
end $$;
revoke all on function public.hduel_replay_get(uuid) from public, anon, authenticated;
grant execute on function public.hduel_replay_get(uuid) to authenticated;
