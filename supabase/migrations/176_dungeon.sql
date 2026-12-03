-- 176 시아던전 (games/dungeon): 다섯 모험가 벨트스크롤 협동 액션 RPG · 1인 / 2인 협동, 한 판 8장
--
-- 규칙은 supabase/functions/_shared/dungeon 에만 있다 (끝나면 다시 돌려 보기 방식, 시아보글 153 과 같은 조각 전송).
-- SQL 은 판 · 저장 지점 · 기록 · 랭킹 · 시아코인과 규칙 버전 번호만.
-- 기기가 장을 깰 때(clear) · 다음 장을 시작할 때(저장 지점) · 판이 끝날 때 · 한 장에서 10분이 넘을 때 그때까지의 기록 조각을
-- dungeon-finish 로 보내면, 함수가 앞 조각까지 돌린 상태(dungeon_runs.state)에서 이어서 돌리고 dungeon_finish_verified 로 저장한다.
-- 조각이 끝난 곳이 장 시작(phase 'intro', phaseT 0)이면 그 상태가 저장 지점(save_state)이 된다 — 나갔다 오면 그 장 처음부터 (dungeon_load).
--
--   dungeon_state()                    → { bestSolo, bestSoloChapter, bestSoloClass, bestDuo, maxChapter, regions, normalEnding, trueEnding, endings,
--                                          plays, soloRank, siaCoins, isAdmin, rules, saved, savedDuo, staleSave }
--       saved = 이어할 수 있는 혼자 판 { run, cls, chapter, region, best, savedAt } | null
--       savedDuo = 이어할 수 있는 둘이 판 [{ run, host, partner, partnerNick, myClass, partnerClass, chapter, region, best, savedAt }]
--                  (저장 지점에 나간 사람이 있는 판 = 방장이 혼자 계속한 판은 빠진다 — 둘 다에게 보이지 않음)
--       staleSave = 규칙 버전이 바뀌어 지운 저장이 있었다 (한 번만 true) → 화면이 "게임이 새로워져서 이어할 수 없어요"
--   dungeon_start(p_class, p_mode default 'solo') → { run, seed, mode, rules, seq, players: [{ cls }] }
--       혼자: 안 끝난 내 혼자 판(저장)은 끝낸다 (저장은 한 사람에 하나). 'bad mode' · 'bad class'
--       둘이: 방장이 부르고, 손님이 dungeon_join 으로 들어온다 (같은 seed · 같은 run).
--   dungeon_join(p_run, p_class)       → { run, seed, mode, rules, seq, players: [{ cls }, { cls }], state }
--       처음: 직업은 방장과 달라야 한다. 들어오면 같은 두 사람의 다른 안 끝난 둘이 판(저장)은 끝낸다 (짝마다 하나).
--       이어하기(dungeon_load 한 판): 그 판의 손님만, 그때 직업 그대로 다시 들어온다 → state = 저장 지점.
--       'no run' · 'not duo' · 'own run' · 'full' · 'started' · 'same class' · 'bad class' · 'old rules'
--   dungeon_load(p_run)                → { run, seed, mode, rules, seq, players, state, chapter }
--       이어하기: 방장(혼자 판은 본인)만. 판의 상태를 저장 지점으로 되돌리고 seq 를 둘 올린다 (예전 탭이 보내던 조각은 'stale seq',
--       서버 seq 가 예전 탭의 + 1 이 아니므로 '답만 잃은 묶음' 으로 보이지도 않는다).
--       state = null 이면 아직 저장 지점이 없다(1장 처음) → 화면이 seed 로 새로 만든다.
--       'no run' · 'not host' · 'already finished' · 'old rules' (화면이 dungeon_state 를 다시 읽으면 닫히고 staleSave) · 'too late' (maxDays 지남)
--   dungeon_finish_verified(p_user, p_run, p_seq, p_ticks, p_state, p_save, p_log, p_cmds, p_final, p_result) : service_role 만
--       p_seq = 서버가 이미 받은 조각 수 (낙관적 잠금), p_ticks = 이 판에서 받은 입력 틱 합 (이어하기로 다시 한 것 포함),
--       p_state = 이 조각까지 돌린 엔진 상태 (끝이면 null), p_save = 그 상태가 장 시작 (저장 지점),
--       p_result = { scores, best, chapter, region, cleared, path, won, ending, trueEnd, continuesUsed, present: [bool..], alone }
--       조각마다: 깬 장마다 시아코인 1개 (판에 있는 사람마다, ref 'run:<id>:<장>' — 이어하기로 같은 장을 다시 깨도 한 번),
--                 가 본 지역 · 깬 장 수 · 최고 점수(혼자 / 둘이 팀 — 끊겨 혼자 계속한 둘이 판(alone)은 랭킹에 안 올림)를 바로 저장
--                 (끝을 못 보내고 나가도 깬 것은 남는다).
--       p_final: 판 끝 (게임오버 · 엔딩 · 끝내기) → 판 수 · 엔딩 기록 (판에 남아 있던 사람만), 판을 닫는다 (더 이어할 수 없음).
--       → { seq, final, saved, chapter, cleared, players: [{ user, score, coins, best, rank, siaCoins }], duoRank }
--       'no run' · 'not host' · 'no partner' · 'already finished' · 'stale seq' · 'too fast' · 'too late' · 'bad result'
-- 확인: 입력 틱 합 / 60 ≤ 시작부터 지난 초 + 60 (기기를 빨리 돌려 만든 기록 막기), 시작 maxDays 일 안.
-- 시아코인: _grant_sia_coin 의 15초 · 하루 100개 제한으로 못 준 장 코인은 다음 dungeon_start · dungeon_join · dungeon_load ·
--   dungeon_finish_verified 때 _dungeon_pay_owed 가 하나씩 준다 (7일 안에 깬 장).
-- 랭킹 (관리자도 넣는다 — 관리자 혜택이 없는 게임, 153 시아보글과 같음):
--   dungeon_solo_ranking (혼자 최고 점수 → 도달한 장 → 먼저), dungeon_duo_ranking (두 사람 팀 최고 합 점수 → 도달한 장 → 먼저).
-- 고양이 없음 (직업 다섯은 처음부터 모두 열림 — _character_games 에 넣지 않는다).

-- ---------- 1. 상수 ----------

-- supabase/functions/_shared/dungeon 의 DUNGEON_RULES 와 server.ts SERVER 와 같다 (games/dungeon/tests/server.test.ts 가 맞춰 본다)
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 3, "chapters": 8, "chunkTicks": 54000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;

create or replace function public._dungeon_class_ok(p_class text) returns boolean language sql immutable as $$
  select coalesce(p_class = any(array['knight','mage','elf','cleric','thief']), false)
$$;
revoke all on function public._dungeon_class_ok(text) from public, anon, authenticated;

-- ---------- 2. 표 ----------

create table if not exists public.dungeon_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  best_solo int not null default 0 check (best_solo >= 0),
  best_solo_chapter int not null default 0,
  best_solo_class text,
  best_solo_at timestamptz,
  best_duo int not null default 0 check (best_duo >= 0),
  -- 깬 장 수 최고 (8 = 다 깸)
  max_chapter int not null default 0,
  -- 가 본 지역 id (지도에 표시)
  regions text[] not null default '{}'::text[],
  normal_ending boolean not null default false,
  true_ending boolean not null default false,
  -- 본 엔딩 id (지나온 길에 따라 바뀌는 엔딩 그림)
  endings text[] not null default '{}'::text[],
  plays int not null default 0,
  -- 규칙이 바뀌어 저장을 지웠다는 안내를 아직 안 보여 줬다
  stale_save boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.dungeon_profiles enable row level security;
revoke all on public.dungeon_profiles from anon, authenticated;

create table if not exists public.dungeon_runs (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references public.profiles(id) on delete cascade,
  guest uuid references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('solo', 'duo')),
  seed int not null,
  host_class text not null,
  guest_class text,
  rules int not null,
  -- 받은 조각 수(이어하기 때 하나 더) · 받은 입력 틱 합 · 이어서 돌릴 엔진 상태
  seq int not null default 0,
  ticks int not null default 0,
  state jsonb,
  -- 저장 지점 (장 시작 상태) · 그 장 번호 · 지역
  save_state jsonb,
  save_chapter int,
  save_region text,
  saved_at timestamptz,
  -- 지금 장 · 깬 장 수 (방장 / 손님이 있는 동안) · 판 최고 점수
  chapter int not null default 1,
  cleared int not null default 0,
  guest_cleared int not null default 0,
  best int not null default 0,
  scores int[],
  result jsonb,
  started_at timestamptz not null default now(),
  joined_at timestamptz,
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists dungeon_runs_host_idx on public.dungeon_runs (host, started_at desc);
create index if not exists dungeon_runs_guest_idx on public.dungeon_runs (guest, started_at desc);
alter table public.dungeon_runs enable row level security;
revoke all on public.dungeon_runs from anon, authenticated;

-- 받은 기록 조각 (확인 · 다시 보기용, 14일 뒤 지운다)
create table if not exists public.dungeon_run_logs (
  run_id uuid not null references public.dungeon_runs(id) on delete cascade,
  seq int not null,
  log text not null,
  cmds text not null default '',
  created_at timestamptz not null default now(),
  primary key (run_id, seq)
);
alter table public.dungeon_run_logs enable row level security;
revoke all on public.dungeon_run_logs from anon, authenticated;

-- 둘이 하기 팀 최고 (user_a < user_b)
create table if not exists public.dungeon_duo_best (
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  score int not null check (score >= 0),
  chapter int not null,
  class_a text,
  class_b text,
  run_id uuid,
  achieved_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
alter table public.dungeon_duo_best enable row level security;
revoke all on public.dungeon_duo_best from anon, authenticated;

-- ---------- 3. 안에서 쓰는 것 ----------

create or replace function public._dungeon_profile(p_user uuid) returns public.dungeon_profiles
language plpgsql security definer set search_path = public as $$
declare r public.dungeon_profiles;
begin
  insert into public.dungeon_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into r from public.dungeon_profiles where user_id = p_user;
  return r;
end $$;
revoke all on function public._dungeon_profile(uuid) from public, anon, authenticated;

-- 못 준 장 코인 하나 (7일 안에 움직인 판에서 깬 장 — 방장은 cleared, 손님은 함께 있는 동안 깬 guest_cleared 까지). 줬으면 true
create or replace function public._dungeon_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare rid uuid; ch int;
begin
  select r.id, n into rid, ch from public.dungeon_runs r
    cross join lateral generate_series(1, case when r.host = p_user then r.cleared else r.guest_cleared end) n
    where (r.host = p_user or r.guest = p_user) and r.updated_at > now() - interval '7 days'
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'dungeon' and l.ref = 'run:' || r.id || ':' || n)
    order by r.updated_at asc, n asc limit 1;
  if rid is null then return false; end if;
  return public._grant_sia_coin(p_user, 'dungeon', 'run:' || rid || ':' || ch);
end $$;
revoke all on function public._dungeon_pay_owed(uuid) from public, anon, authenticated;

-- 판 JSON (state 는 부르는 쪽이 정한다)
create or replace function public._dungeon_run_json(r public.dungeon_runs, p_state jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object('run', r.id, 'seed', r.seed, 'mode', r.mode, 'rules', r.rules, 'seq', r.seq, 'chapter', coalesce(r.save_chapter, 1),
    'state', p_state,
    'players', case when r.guest_class is null then jsonb_build_array(jsonb_build_object('cls', r.host_class))
      else jsonb_build_array(jsonb_build_object('cls', r.host_class), jsonb_build_object('cls', r.guest_class)) end)
$$;
revoke all on function public._dungeon_run_json(public.dungeon_runs, jsonb) from public, anon, authenticated;

-- 저장 지점에 나간 사람(mode 'gone' — 방장이 혼자 계속)이 있다: 둘이 이어하기 할 수 없는 저장 (savedDuo 에서 빼고, 손님 join 도 거절)
create or replace function public._dungeon_save_alone(p_state jsonb) returns boolean language sql immutable as $$
  select coalesce(jsonb_typeof(p_state->'players') = 'array'
    and exists (select 1 from jsonb_array_elements(p_state->'players') p where p->>'mode' = 'gone'), false)
$$;
revoke all on function public._dungeon_save_alone(jsonb) from public, anon, authenticated;

-- 규칙 버전이 지금과 다른 안 끝난 판(나와 관계된 것)을 닫는다. 저장이 있던 판이 있었으면 안내 표시를 켠다
create or replace function public._dungeon_drop_stale(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k int := (public._dungeon_const()->>'rules')::int; n int;
begin
  with gone as (
    update public.dungeon_runs set finished_at = now(), state = null, save_state = null,
      result = coalesce(result, '{}'::jsonb) || '{"closed": "rules"}'::jsonb
    where (host = p_user or guest = p_user) and finished_at is null and rules <> k
    returning save_chapter
  ) select count(*) filter (where save_chapter is not null) into n from gone;
  if n > 0 then update public.dungeon_profiles set stale_save = true where user_id = p_user; end if;
end $$;
revoke all on function public._dungeon_drop_stale(uuid) from public, anon, authenticated;

-- ---------- 4. 랭킹 ----------

create or replace view public.dungeon_solo_ranking as
  select b.user_id, p.nickname, b.best_solo as score, b.best_solo_chapter as chapter, b.best_solo_class as cls, b.best_solo_at as achieved_at,
    (row_number() over (order by b.best_solo desc, b.best_solo_chapter desc, b.best_solo_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.dungeon_profiles b join public.profiles p on p.id = b.user_id
  where b.best_solo > 0;
revoke all on public.dungeon_solo_ranking from anon, authenticated;
grant select on public.dungeon_solo_ranking to anon, authenticated;

create or replace view public.dungeon_duo_ranking as
  select d.user_a, pa.nickname as nickname_a, d.user_b, pb.nickname as nickname_b, d.score, d.chapter, d.class_a, d.class_b, d.achieved_at,
    (row_number() over (order by d.score desc, d.chapter desc, d.achieved_at asc, d.user_a, d.user_b))::int as place,
    (count(*) over ())::int as total
  from public.dungeon_duo_best d join public.profiles pa on pa.id = d.user_a join public.profiles pb on pb.id = d.user_b
  where d.score > 0;
revoke all on public.dungeon_duo_ranking from anon, authenticated;
grant select on public.dungeon_duo_ranking to anon, authenticated;

-- ---------- 5. 화면이 부르는 것 ----------

create or replace function public.dungeon_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.dungeon_profiles; rk int; sv jsonb; duo jsonb; stale boolean; v_days int := (public._dungeon_const()->>'maxDays')::int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  pr := public._dungeon_profile(me);
  perform public._dungeon_drop_stale(me);
  select stale_save into stale from public.dungeon_profiles where user_id = me;
  if stale then update public.dungeon_profiles set stale_save = false where user_id = me; end if;
  select place into rk from public.dungeon_solo_ranking where user_id = me;
  select jsonb_build_object('run', r.id, 'cls', r.host_class, 'chapter', coalesce(r.save_chapter, 1), 'region', coalesce(r.save_region, 'rat'),
      'best', r.best, 'savedAt', coalesce(r.saved_at, r.started_at))
    into sv from public.dungeon_runs r
    where r.host = me and r.mode = 'solo' and r.finished_at is null and r.seq > 0 and r.started_at > now() - make_interval(days => v_days)
    order by r.updated_at desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('run', r.id, 'host', r.host = me,
      'partner', case when r.host = me then r.guest else r.host end,
      'partnerNick', (select nickname from public.profiles where id = case when r.host = me then r.guest else r.host end),
      'myClass', case when r.host = me then r.host_class else r.guest_class end,
      'partnerClass', case when r.host = me then r.guest_class else r.host_class end,
      'chapter', coalesce(r.save_chapter, 1), 'region', coalesce(r.save_region, 'rat'), 'best', r.best, 'savedAt', coalesce(r.saved_at, r.started_at))
      order by r.updated_at desc), '[]'::jsonb)
    into duo from public.dungeon_runs r
    where (r.host = me or r.guest = me) and r.mode = 'duo' and r.guest is not null and r.finished_at is null and r.seq > 0
      and r.started_at > now() - make_interval(days => v_days)
      and not public._dungeon_save_alone(r.save_state);
  return jsonb_build_object(
    'bestSolo', pr.best_solo, 'bestSoloChapter', pr.best_solo_chapter, 'bestSoloClass', pr.best_solo_class, 'bestDuo', pr.best_duo,
    'maxChapter', pr.max_chapter, 'regions', to_jsonb(pr.regions), 'normalEnding', pr.normal_ending, 'trueEnding', pr.true_ending,
    'endings', to_jsonb(pr.endings), 'plays', pr.plays, 'soloRank', rk,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'isAdmin', coalesce((select is_admin from public.profiles where id = me), false),
    'rules', (public._dungeon_const()->>'rules')::int, 'saved', sv, 'savedDuo', duo, 'staleSave', coalesce(stale, false));
end $$;
revoke all on function public.dungeon_state() from public, anon;
grant execute on function public.dungeon_state() to authenticated;

create or replace function public.dungeon_start(p_class text, p_mode text default 'solo') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dungeon_runs;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('solo', 'duo') then raise exception 'bad mode'; end if;
  if not public._dungeon_class_ok(p_class) then raise exception 'bad class'; end if;
  perform public._dungeon_profile(me);
  -- 오래된 기록 조각 · 시작만 하고 손님이 안 온 둘이 판 정리, 저장은 한 사람에 하나 (새 혼자 판이면 예전 혼자 판을 닫는다)
  delete from public.dungeon_run_logs l using public.dungeon_runs r2 where l.run_id = r2.id and r2.host = me and l.created_at < now() - interval '14 days';
  delete from public.dungeon_runs where host = me and finished_at is null and seq = 0 and started_at < now() - interval '2 days';
  if p_mode = 'solo' then
    update public.dungeon_runs set finished_at = now(), state = null, save_state = null,
      result = coalesce(result, '{}'::jsonb) || '{"closed": "new run"}'::jsonb
    where host = me and mode = 'solo' and finished_at is null;
  end if;
  perform public._dungeon_pay_owed(me);
  insert into public.dungeon_runs (host, mode, seed, host_class, rules)
    values (me, p_mode, floor(random() * 2147483647)::int, p_class, (public._dungeon_const()->>'rules')::int)
    returning * into r;
  return public._dungeon_run_json(r, null);
end $$;
revoke all on function public.dungeon_start(text, text) from public, anon;
grant execute on function public.dungeon_start(text, text) to authenticated;

create or replace function public.dungeon_join(p_run uuid, p_class text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dungeon_runs; k int := (public._dungeon_const()->>'rules')::int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into r from public.dungeon_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.mode <> 'duo' then raise exception 'not duo'; end if;
  if r.host = me then raise exception 'own run'; end if;
  if r.finished_at is not null then raise exception 'started'; end if;
  if r.rules <> k then raise exception 'old rules'; end if;
  if not public._dungeon_class_ok(p_class) then raise exception 'bad class'; end if;
  perform public._dungeon_profile(me);
  if r.seq > 0 then
    -- 이어하는 둘이 판: 그 판의 손님만, 그때 직업 그대로
    if r.guest is distinct from me then raise exception 'full'; end if;
    if p_class <> r.guest_class then raise exception 'same class'; end if;
    -- 저장 지점에서 손님이 이미 나간 판 (방장이 혼자 계속): 손님은 들어와도 놀 수 없다
    if public._dungeon_save_alone(r.save_state) then raise exception 'started'; end if;
    perform public._dungeon_pay_owed(me);
    update public.dungeon_runs set joined_at = now() where id = r.id returning * into r;
    return public._dungeon_run_json(r, r.state);
  end if;
  if r.guest is not null and r.guest <> me then raise exception 'full'; end if;
  if r.started_at < now() - interval '2 hours' then raise exception 'started'; end if;
  if p_class = r.host_class then raise exception 'same class'; end if;
  -- 같은 두 사람의 다른 안 끝난 둘이 판(저장)은 닫는다 (짝마다 하나)
  update public.dungeon_runs set finished_at = now(), state = null, save_state = null,
    result = coalesce(result, '{}'::jsonb) || '{"closed": "new run"}'::jsonb
  where id <> r.id and mode = 'duo' and finished_at is null
    and ((host = r.host and guest = me) or (host = me and guest = r.host));
  perform public._dungeon_pay_owed(me);
  update public.dungeon_runs set guest = me, guest_class = p_class, joined_at = now() where id = r.id returning * into r;
  return public._dungeon_run_json(r, null);
end $$;
revoke all on function public.dungeon_join(uuid, text) from public, anon;
grant execute on function public.dungeon_join(uuid, text) to authenticated;

create or replace function public.dungeon_load(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dungeon_runs; k jsonb := public._dungeon_const();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into r from public.dungeon_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.host <> me then raise exception 'not host'; end if;
  if r.finished_at is not null then raise exception 'already finished'; end if;
  -- 규칙이 바뀐 판: 거절만 (닫기는 dungeon_state 의 _dungeon_drop_stale 이 — raise 는 이 함수의 변경을 되돌리므로)
  if r.rules <> (k->>'rules')::int then raise exception 'old rules'; end if;
  if r.started_at < now() - make_interval(days => (k->>'maxDays')::int) then raise exception 'too late'; end if;
  perform public._dungeon_pay_owed(me);
  -- 저장 지점으로 되돌리고 seq 를 둘 올린다 (다른 탭 · 예전 기기가 보내던 조각은 이제 'stale seq').
  -- + 1 이 아니라 + 2: 예전 탭이 'stale seq, 서버 seq = 내 seq + 1' 을 '답만 잃은 내 묶음' 으로 잘못 알지 않게 (ChunkSender)
  update public.dungeon_runs set state = save_state, seq = seq + 2, chapter = coalesce(save_chapter, 1), updated_at = now()
    where id = r.id returning * into r;
  return public._dungeon_run_json(r, r.save_state);
end $$;
revoke all on function public.dungeon_load(uuid) from public, anon;
grant execute on function public.dungeon_load(uuid) to authenticated;

-- ---------- 6. 기록 (dungeon-finish 만) ----------

create or replace function public.dungeon_finish_verified(p_user uuid, p_run uuid, p_seq int, p_ticks int, p_state jsonb, p_save boolean,
  p_log text, p_cmds text, p_final boolean, p_result jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._dungeon_const(); r public.dungeon_runs; sc int[]; pres boolean[]; users uuid[]; u uuid; i int; n int;
  v_ch int; v_cl int; v_best int; v_region text; v_path text[]; alone boolean; ending text; true_end boolean; won boolean;
  out jsonb := '[]'::jsonb; got int; pr public.dungeon_profiles; rk int; lo uuid; hi uuid; cls text; from_ch int; upto int;
begin
  select * into r from public.dungeon_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.host <> p_user then raise exception 'not host'; end if;
  if r.finished_at is not null then raise exception 'already finished'; end if;
  if r.mode = 'duo' and r.guest is null then raise exception 'no partner'; end if;
  if p_seq is null or p_seq <> r.seq then raise exception 'stale seq'; end if;
  if r.started_at < now() - make_interval(days => (k->>'maxDays')::int) then raise exception 'too late'; end if;
  if p_ticks is null or p_ticks < r.ticks or p_ticks > r.ticks + (k->>'chunkTicks')::int then raise exception 'bad result'; end if;
  if p_ticks::numeric / 60 > extract(epoch from (now() - r.started_at)) + 60 then raise exception 'too fast'; end if;
  if p_result is null or jsonb_typeof(p_result->'scores') <> 'array' or jsonb_typeof(p_result->'path') <> 'array' then raise exception 'bad result'; end if;
  select array_agg(least(greatest(v::int, 0), 2000000000) order by o) into sc from jsonb_array_elements_text(p_result->'scores') with ordinality t(v, o);
  if coalesce(array_length(sc, 1), 0) <> (case when r.mode = 'duo' then 2 else 1 end) then raise exception 'bad result'; end if;
  select array_agg(v = 'true' order by o) into pres from jsonb_array_elements_text(coalesce(p_result->'present', '[]'::jsonb)) with ordinality t(v, o);
  v_ch := least(greatest(coalesce((p_result->>'chapter')::int, 1), 1), (k->>'chapters')::int);
  v_cl := least(greatest(coalesce((p_result->>'cleared')::int, 0), 0), (k->>'chapters')::int);
  v_best := least(greatest(coalesce((p_result->>'best')::int, 0), 0), 2000000000);
  v_region := left(coalesce(p_result->>'region', ''), 20);
  select coalesce(array_agg(left(v, 20) order by o), '{}'::text[]) into v_path
    from (select v, o from jsonb_array_elements_text(p_result->'path') with ordinality t(v, o) limit 16) x;
  alone := r.mode = 'duo' and coalesce((p_result->>'alone')::boolean, false);
  won := coalesce((p_result->>'won')::boolean, false);
  true_end := won and coalesce((p_result->>'trueEnd')::boolean, false);
  ending := left(coalesce(nullif(p_result->>'ending', ''), case when won then 'normal' else '' end), 20);
  from_ch := r.cleared;

  update public.dungeon_runs set seq = seq + 1, ticks = p_ticks, state = case when p_final then null else p_state end,
    save_state = case when p_final then null when p_save then p_state else save_state end,
    save_chapter = case when p_save and not p_final then v_ch else save_chapter end,
    save_region = case when p_save and not p_final then v_region else save_region end,
    saved_at = case when p_save and not p_final then now() else saved_at end,
    chapter = v_ch, cleared = greatest(cleared, v_cl),
    guest_cleared = case when r.mode = 'duo' and coalesce(pres[2], false) then greatest(guest_cleared, v_cl) else guest_cleared end,
    best = greatest(best, v_best), scores = sc, result = p_result, updated_at = now(), finished_at = case when p_final then now() end
  where id = r.id
  returning * into r;
  insert into public.dungeon_run_logs (run_id, seq, log, cmds) values (r.id, p_seq, left(coalesce(p_log, ''), 2000000), left(coalesce(p_cmds, ''), 200000))
    on conflict (run_id, seq) do nothing;

  users := case when r.mode = 'duo' then array[r.host, r.guest] else array[r.host] end;
  for i in 1..array_length(users, 1) loop
    u := users[i];
    pr := public._dungeon_profile(u);
    cls := case when i = 1 then r.host_class else r.guest_class end;
    got := 0;
    -- 판에 있는 사람만 (둘이 하기에서 나간 손님은 그 뒤 깬 장을 받지 않는다 — guest_cleared)
    if i = 1 or coalesce(pres[i], false) then
      upto := case when i = 1 then r.cleared else r.guest_cleared end;
      for n in 1..upto loop
        if not exists (select 1 from public.sia_coin_logs l where l.user_id = u and l.game = 'dungeon' and l.ref = 'run:' || r.id || ':' || n) then
          if public._grant_sia_coin(u, 'dungeon', 'run:' || r.id || ':' || n) then got := got + 1; end if;
        end if;
      end loop;
      if got = 0 then perform public._dungeon_pay_owed(u); end if;
      update public.dungeon_profiles set max_chapter = greatest(max_chapter, v_cl),
        regions = (select coalesce(array_agg(distinct x order by x), '{}'::text[]) from unnest(regions || v_path) x where x <> '')
      where user_id = u;
      if r.mode = 'solo' and v_best > pr.best_solo then
        update public.dungeon_profiles set best_solo = v_best, best_solo_chapter = v_ch, best_solo_class = cls, best_solo_at = now() where user_id = u;
      end if;
      if r.mode = 'duo' and not alone and v_best > pr.best_duo then
        update public.dungeon_profiles set best_duo = v_best where user_id = u;
      end if;
      -- 판 수 · 엔딩도 끝까지 판에 있던 사람만 (나간 손님에게 엔딩이 열리지 않게)
      if p_final then
        update public.dungeon_profiles set plays = plays + 1,
          normal_ending = normal_ending or won, true_ending = true_ending or true_end,
          endings = case when won and ending <> '' and not (ending = any(endings)) then array_append(endings, ending) else endings end
        where user_id = u;
      end if;
    end if;
    select place into rk from public.dungeon_solo_ranking where user_id = u;
    out := out || jsonb_build_object('user', u, 'score', sc[i], 'coins', got,
      'best', (select case when r.mode = 'solo' then best_solo else best_duo end from public.dungeon_profiles where user_id = u), 'rank', rk,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = u), 0));
  end loop;
  if r.mode = 'duo' and not alone and v_best > 0 then
    lo := least(r.host, r.guest); hi := greatest(r.host, r.guest);
    insert into public.dungeon_duo_best as d (user_a, user_b, score, chapter, class_a, class_b, run_id, achieved_at)
      values (lo, hi, v_best, v_ch, case when lo = r.host then r.host_class else r.guest_class end, case when lo = r.host then r.guest_class else r.host_class end, r.id, now())
      on conflict (user_a, user_b) do update set score = excluded.score, chapter = excluded.chapter, class_a = excluded.class_a, class_b = excluded.class_b,
        run_id = excluded.run_id, achieved_at = excluded.achieved_at
      where excluded.score > d.score;
  end if;

  return jsonb_build_object('seq', p_seq + 1, 'final', coalesce(p_final, false), 'saved', coalesce(p_save, false) and not coalesce(p_final, false),
    'chapter', v_ch, 'cleared', r.cleared, 'newCleared', greatest(r.cleared - from_ch, 0), 'players', out,
    'duoRank', case when r.mode = 'duo' and not alone then (select place from public.dungeon_duo_ranking where user_a = least(r.host, r.guest) and user_b = greatest(r.host, r.guest)) end);
end $$;
-- 뷰를 읽으므로 뷰 다음에 권한을 정한다
revoke all on function public.dungeon_finish_verified(uuid, uuid, int, int, jsonb, boolean, text, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.dungeon_finish_verified(uuid, uuid, int, int, jsonb, boolean, text, text, boolean, jsonb) to service_role;

-- ---------- 7. 열기 (닫힌 채로 시작 — 관리자가 로비에서 연다) ----------

insert into public.app_settings (key, value) values ('game_open:dungeon', 'false'::jsonb) on conflict (key) do nothing;
