-- 시아공성전 판본 2 (2026-12-23): 성 필살기 선택 · 밴 1장 · 무한 방어 · 오늘의 도전 · 빠른 대전 다시 보기
--
-- 규칙은 supabase/functions/_shared/siege/ (data.ts · modes.ts · sim.ts) 한 벌. SQL 은 저장 · 권한 · 엽전만 — 점수도 siege-finish 가 계산해 넘긴다.
-- 판본 2 는 기능만 더했다: 새 칸(skills · bans · endless · daily)이 없는 판은 판본 1 과 같은 결과라 (SIEGE_RULES_COMPAT),
-- 배포 순간 진행 중이던 판본 1 판도 siege-finish 가 받아 준다. 이 파일은 더하기만 한다 (표 · 데이터 삭제 없음).
--
-- 새로 생기는 것
--   siege_profiles.skill · endless_best · endless_at · endless_day · endless_today,  siege_runs.kind · day · skill,  siege_matches.skills · bans
--   표 siege_daily (day, user_id, score, plays, coins)  ·  siege_replays (빠른 대전 입력 목록, 최근 replayKeep 판)
--   _siege_daily_seed(day)                그날 모두 같은 씨앗 (조건은 modes.ts dailyDef(seed) 가 고른다)
--   siege_save_skill(skill)               → state.  'bad skill'
--   siege_special_start(kind, deck)       kind 'daily' | 'endless' → { run, seed, levels, upgrades, rules, skill, kind, day }   'bad kind' · 'locked stage' · 덱 오류
--   siege_special_verified(run, result, score)   service_role (siege-finish): 오늘의 도전 점수 · 무한 방어 버틴 틱 기록 + 엽전
--                                         → { ok, kind, score, best, improved, place, total, coins, state }   'no run' · 'done' · 'too late' · 'too fast' · 'bad result'
--   siege_daily_ranking(day)              → { day, today, top[50], mine, total }  (관리자 제외)
--   siege_endless_ranking                 뷰 (관리자 제외) — 랭킹 창 공성 탭의 '무한 방어'
--   siege_replay_list()                   → { mine: 내 최근 5판, top: 대전 랭킹 10위 안 사람들의 최근 10판 }
--   siege_replay_get(match)               → { match, seed, rules, decks, skills, bans, names, inputs, winner, ticks }   'no match'
-- 다시 정의 (최신 정의를 그대로 옮기고 바뀐 곳만)
--   _siege_const()            20261208022333_siege.sql + rules 2 · econ(무한 방어 · 오늘의 도전) · skills · replayKeep · replayMaxBytes
--   _siege_state(uuid)        20261208022333_siege.sql + skill · endless_best · endless_today · daily
--   siege_start(text, text[]) 20261208022333_siege.sql + 필살기를 판에 적어 둔다 (답에 skill)
--   siege_pvp_verified(...)   20261216102227_siege_pvp_early_quit.sql + p_extra { skills, bans, inputs } (인자가 늘어 옛 함수를 지운다;
--                             옛 siege-finish 가 p_extra 없이 불러도 새 함수가 받는다)
--
-- 보상: 새 방식은 엽전만 (오늘의 도전 = 그날 처음 끝낸 판 dailyCoins, 무한 방어 = 버틴 틱 ÷ endlessTicksPerCoin, 하루 endlessDailyCap 까지).
--   해피코인(_grant_sia_coin) · 하루 미션(_mission_add) · 도감 · 별은 주지 않는다. 30초(600틱) 안에 그만둔 판은 엽전도 없다.
--   오늘의 도전은 사이트 공용 틀(082_daily.sql · _daily_games)에 넣지 않았다: 공용 틀은 화면에서 꺼져 있고(shared/daily.js DAILY_ON = false),
--   _daily_top_games 의 해피코인 1위 보상 대상에도 넣지 않기로 했기 때문 — 공성전 안의 하루 랭킹(siege_daily)으로 둔다.

-- ---------- 숫자 (data.ts 와 같게 — games/siege/tests/sql.test.ts 가 대조) ----------

create or replace function public._siege_const() returns jsonb language sql immutable as $$
  select '{
    "rules": 2,
    "tps": 20,
    "econ": {
      "winBase": 20, "winPerRegion": 6, "lose": 5, "firstBase": 40, "firstPerRegion": 10, "newStar": 15, "coinUpgradePct": 5,
      "pvpWin": 30, "pvpLose": 10, "pvpDraw": 15, "pvpDailyCap": 10,
      "levelA": 20, "levelB": 5, "upgradeStep": 100, "eloStart": 1000, "eloK": 32,
      "endlessTicksPerCoin": 200, "endlessDailyCap": 150, "endlessRegion": 3, "dailyCoins": 50, "dailyRegion": 1
    },
    "maxLevel": 12,
    "maxUpgrade": 5,
    "upgradeKeys": ["castle", "energy", "regen", "drum", "coin"],
    "heroes": ["rat", "ox", "tiger", "rabbit", "dragon", "snake", "horse", "sheep", "monkey", "rooster", "dog", "pig", "cat"],
    "start": ["rat", "ox", "tiger", "rabbit", "dragon", "snake"],
    "regionUnlock": {"1": "horse", "2": "sheep", "3": "monkey", "4": "rooster", "5": "dog", "6": "pig"},
    "bosses": ["bigDokkaebi", "dueoksini", "bulgasal", "jangsanbeom", "centipede", "gumiho", "guardCaptain", "yagwanggwi", "imugi", "reaper", "gangcheori", "yeomra"],
    "foes": ["imp", "wisp", "club", "water", "fox", "bamboo", "guard", "skeleton", "spirit"],
    "regions": 12,
    "regionStars": 5,
    "catNeed": 3,
    "tiers": [
      {"id": "wood", "name": "나무", "min": null}, {"id": "stone", "name": "돌", "min": 900}, {"id": "bronze", "name": "청동", "min": 1000},
      {"id": "silver", "name": "은", "min": 1100}, {"id": "gold", "name": "금", "min": 1200}, {"id": "jade", "name": "옥", "min": 1300},
      {"id": "dragon", "name": "용", "min": 1450}
    ],
    "joinMin": 5,
    "openMax": 10,
    "runHours": 24,
    "skills": ["drum", "bell", "horn"],
    "replayKeep": 300,
    "replayMaxBytes": 200000
  }'::jsonb
$$;
-- 숫자뿐이라 누구나 읽어도 된다 (랭킹 뷰가 _siege_tier 로 부른다)
grant execute on function public._siege_const() to anon, authenticated;

-- ---------- 표 · 칸 ----------

alter table public.siege_profiles
  add column if not exists skill text not null default 'drum' check (skill in ('drum', 'bell', 'horn')),
  add column if not exists endless_best int not null default 0 check (endless_best >= 0),
  add column if not exists endless_at timestamptz,
  add column if not exists endless_day date,
  add column if not exists endless_today int not null default 0;

alter table public.siege_runs
  add column if not exists kind text not null default 'stage' check (kind in ('stage', 'daily', 'endless')),
  add column if not exists day date,
  add column if not exists skill text not null default 'drum' check (skill in ('drum', 'bell', 'horn'));

alter table public.siege_matches
  add column if not exists skills jsonb,
  add column if not exists bans jsonb;

create table if not exists public.siege_daily (
  day date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  score int not null check (score >= 0),
  plays int not null default 1,
  -- 그날 받은 엽전 (처음 끝낸 판 한 번)
  coins int not null default 0,
  run_id bigint,
  best_at timestamptz not null default now(),
  primary key (day, user_id)
);
create index if not exists siege_daily_rank_idx on public.siege_daily (day, score desc, best_at);
alter table public.siege_daily enable row level security;
revoke all on public.siege_daily from anon, authenticated;

create table if not exists public.siege_replays (
  match_id bigint primary key references public.siege_matches(id) on delete cascade,
  host uuid not null references public.profiles(id) on delete cascade,
  guest uuid not null references public.profiles(id) on delete cascade,
  seed int not null,
  rules int not null,
  decks jsonb not null,
  skills jsonb,
  bans jsonb,
  inputs jsonb not null,
  winner smallint,
  ticks int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists siege_replays_host_idx on public.siege_replays (host, match_id desc);
create index if not exists siege_replays_guest_idx on public.siege_replays (guest, match_id desc);
alter table public.siege_replays enable row level security;
revoke all on public.siege_replays from anon, authenticated;

-- ---------- 안에서 쓰는 것 ----------

-- 그날의 씨앗 (0 … 2^28−1). 조건은 규칙 코드가 이 씨앗에서 고른다
create or replace function public._siege_daily_seed(p_day date) returns int
language sql immutable as $$
  select ('x' || substr(md5('siege-daily:' || to_char(p_day, 'YYYY-MM-DD')), 1, 7))::bit(28)::int
$$;
revoke all on function public._siege_daily_seed(date) from public, anon, authenticated;

-- 오늘의 도전 '몇 등 / 몇 명' (관리자 제외)
create or replace function public._siege_daily_place(p_day date, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (select score from public.siege_daily where day = p_day and user_id = p_user)
  select jsonb_build_object(
    'place', (select 1 + (select count(*)::int from public.siege_daily s join public.rank_profiles p on p.id = s.user_id
      where s.day = p_day and s.score > m.score) from mine m),
    'total', (select count(*)::int from public.siege_daily s join public.rank_profiles p on p.id = s.user_id where s.day = p_day))
$$;
revoke all on function public._siege_daily_place(date, uuid) from public, anon, authenticated;

create or replace function public._siege_state(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.siege_profiles; k jsonb := public._siege_const(); lv jsonb; t jsonb; today int; d date := public._kst_today(); dy jsonb;
begin
  select * into p from public.siege_profiles where user_id = p_user;
  select jsonb_object_agg(h, coalesce((p.levels->>h)::int, 1)) into lv from jsonb_array_elements_text(k->'heroes') h;
  t := public._siege_tier(p.rating);
  today := case when p.pvp_day = public._kst_today() then p.pvp_today else 0 end;
  select jsonb_build_object('best', s.score, 'plays', s.plays, 'coins', s.coins) into dy from public.siege_daily s where s.day = d and s.user_id = p_user;
  return jsonb_build_object(
    'skill', p.skill, 'endless_best', p.endless_best,
    'endless_today', case when p.endless_day = d then p.endless_today else 0 end,
    'daily', jsonb_build_object('day', to_char(d, 'YYYY-MM-DD'), 'seed', public._siege_daily_seed(d)) || coalesce(dy, '{}'::jsonb),
    'coins', p.coins, 'levels', lv, 'upgrades', p.upgrades, 'unlocked', to_jsonb(p.unlocked), 'decks', p.decks,
    'stages', coalesce((select jsonb_object_agg(stage, stars) from public.siege_stages where user_id = p_user), '{}'::jsonb),
    'total_stars', p.total_stars, 'cleared', p.cleared, 'codex', p.codex,
    'rating', p.rating, 'tier', t->>'name', 'tierId', t->>'id', 'wins', p.wins, 'losses', p.losses, 'draws', p.draws,
    'pvp_today', today, 'rules', (k->>'rules')::int);
end $$;
revoke all on function public._siege_state(uuid) from public, anon, authenticated;

-- ---------- 화면이 부르는 것 ----------

create or replace function public.siege_save_skill(p_skill text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me();
begin
  perform public._siege_profile(me);
  if p_skill is null or not (public._siege_const()->'skills' ? p_skill) then raise exception 'bad skill'; end if;
  update public.siege_profiles set skill = p_skill, updated_at = now() where user_id = me;
  return public._siege_state(me);
end $$;
revoke all on function public.siege_save_skill(text) from public, anon;
grant execute on function public.siege_save_skill(text) to authenticated;

create or replace function public.siege_start(p_stage text, p_deck text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); p public.siege_profiles; k jsonb := public._siege_const();
  d text[]; lv jsonb; rid bigint; sd int := floor(random() * 2147483647)::int;
begin
  perform public._require_open('siege');
  p := public._siege_profile(me);
  if p_stage is null or p_stage !~ '^([1-9]|1[0-2])-[1-3]$' then raise exception 'bad stage'; end if;
  if not public._siege_stage_open(me, p_stage) then raise exception 'locked stage'; end if;
  d := public._siege_check_deck(me, to_jsonb(p_deck));
  select jsonb_object_agg(h, coalesce((p.levels->>h)::int, 1)) into lv from unnest(d) h;
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.siege_runs where user_id = me and not done and started_at < now() - interval '2 days';
  insert into public.siege_runs (user_id, stage, seed, deck, levels, upgrades, rules, skill)
    values (me, p_stage, sd, d, lv, p.upgrades, (k->>'rules')::int, p.skill) returning id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'levels', lv, 'upgrades', p.upgrades, 'rules', (k->>'rules')::int, 'skill', p.skill);
end $$;
revoke all on function public.siege_start(text, text[]) from public, anon;
grant execute on function public.siege_start(text, text[]) to authenticated;

-- 오늘의 도전 · 무한 방어 시작. 열림: 혼자하기 dailyRegion / endlessRegion 지역의 보스 성(x-3)을 깬 사람
create or replace function public.siege_special_start(p_kind text, p_deck text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); p public.siege_profiles; k jsonb := public._siege_const();
  d text[]; lv jsonb; rid bigint; sd int; dy date := public._kst_today(); need int;
begin
  perform public._require_open('siege');
  p := public._siege_profile(me);
  if p_kind is null or p_kind not in ('daily', 'endless') then raise exception 'bad kind'; end if;
  need := (k->'econ'->>(case when p_kind = 'daily' then 'dailyRegion' else 'endlessRegion' end))::int;
  if not exists (select 1 from public.siege_stages where user_id = me and stage = need::text || '-3') then raise exception 'locked stage'; end if;
  d := public._siege_check_deck(me, to_jsonb(p_deck));
  select jsonb_object_agg(h, coalesce((p.levels->>h)::int, 1)) into lv from unnest(d) h;
  sd := case when p_kind = 'daily' then public._siege_daily_seed(dy) else floor(random() * 2147483647)::int end;
  delete from public.siege_runs where user_id = me and not done and started_at < now() - interval '2 days';
  insert into public.siege_runs (user_id, stage, seed, deck, levels, upgrades, rules, kind, day, skill)
    values (me, p_kind, sd, d, lv, p.upgrades, (k->>'rules')::int, p_kind, case when p_kind = 'daily' then dy end, p.skill) returning id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'levels', lv, 'upgrades', p.upgrades, 'rules', (k->>'rules')::int,
    'skill', p.skill, 'kind', p_kind, 'day', to_char(dy, 'YYYY-MM-DD'));
end $$;
revoke all on function public.siege_special_start(text, text[]) from public, anon;
grant execute on function public.siege_special_start(text, text[]) to authenticated;

-- siege-finish (service_role): 오늘의 도전 · 무한 방어 판을 다시 돌린 결과. p_score = 오늘의 도전 점수 (modes.ts dailyScore), 무한 방어는 버틴 틱
create or replace function public.siege_special_verified(p_run bigint, p_result jsonb, p_score int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.siege_runs; k jsonb := public._siege_const(); e jsonb := k->'econ'; p public.siege_profiles;
  w int; tk int; sc int; c int := 0; quick boolean; old int; best int; improved boolean; today date := public._kst_today();
  got int; pl jsonb; n int;
begin
  select * into ru from public.siege_runs where id = p_run for update;
  if ru.id is null or ru.kind not in ('daily', 'endless') then raise exception 'no run'; end if;
  if ru.done then raise exception 'done'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'runHours')::int) then raise exception 'too late'; end if;
  w := (p_result->>'winner')::int; tk := (p_result->>'ticks')::int;
  if w is null or w not in (-1, 0, 1) or tk is null or tk < 0 or p_score is null or p_score < 0 then raise exception 'bad result'; end if;
  -- 2배속까지: 판 시간의 절반보다 (5초 여유) 빨리 끝날 수 없다 (siege_finish_verified 와 같은 식)
  if extract(epoch from (now() - ru.started_at)) + 5 < tk::numeric / ((k->>'tps')::int * 2) then raise exception 'too fast'; end if;
  -- 30초(600틱) 안에 그만둔 판: 엽전 없음
  quick := (p_result->>'quitBy') = '0' and tk < 600;
  p := public._siege_profile(ru.user_id);
  select * into p from public.siege_profiles where user_id = ru.user_id for update;

  if ru.kind = 'daily' then
    sc := p_score;
    select score, coins into old, got from public.siege_daily where day = ru.day and user_id = ru.user_id for update;
    -- 엽전: 그날 처음 끝낸 판 한 번 (날이 지나 끝낸 판은 그 판을 시작한 날로 적되 엽전은 그날 것이 남아 있을 때만)
    if not quick and coalesce(got, 0) = 0 then c := (e->>'dailyCoins')::int; end if;
    insert into public.siege_daily as t (day, user_id, score, coins, run_id) values (ru.day, ru.user_id, sc, c, ru.id)
    on conflict (day, user_id) do update set
      plays = t.plays + 1,
      coins = t.coins + excluded.coins,
      run_id = case when excluded.score > t.score then excluded.run_id else t.run_id end,
      best_at = case when excluded.score > t.score then now() else t.best_at end,
      score = greatest(t.score, excluded.score);
    improved := old is null or sc > old;
    best := greatest(sc, coalesce(old, sc));
    pl := public._siege_daily_place(ru.day, ru.user_id);
  else
    sc := tk;
    if not quick then
      n := case when p.endless_day = today then p.endless_today else 0 end;
      c := greatest(0, least(tk / (e->>'endlessTicksPerCoin')::int, (e->>'endlessDailyCap')::int - n));
      update public.siege_profiles set endless_day = today, endless_today = n + c where user_id = ru.user_id;
    end if;
    improved := sc > p.endless_best;
    best := greatest(sc, p.endless_best);
    if improved then update public.siege_profiles set endless_best = sc, endless_at = now() where user_id = ru.user_id; end if;
    pl := jsonb_build_object(
      'place', (select r.place from public.siege_endless_ranking r where r.user_id = ru.user_id),
      'total', (select count(*)::int from public.siege_endless_ranking));
  end if;

  update public.siege_profiles set coins = coins + c, updated_at = now() where user_id = ru.user_id;
  update public.siege_runs set done = true, finished_at = now(), winner = w, stars = 0, coins = c, result = p_result where id = ru.id;
  return jsonb_build_object('ok', true, 'kind', ru.kind, 'score', sc, 'best', best, 'improved', improved,
    'place', (pl->>'place')::int, 'total', (pl->>'total')::int, 'coins', c,
    'day', case when ru.day is null then null else to_char(ru.day, 'YYYY-MM-DD') end, 'state', public._siege_state(ru.user_id));
end $$;
revoke all on function public.siege_special_verified(bigint, jsonb, int) from public, anon, authenticated;
grant execute on function public.siege_special_verified(bigint, jsonb, int) to service_role;

-- 오늘의 도전 하루 순위: 상위 50 + 내 기록 (관리자 제외, 동점은 먼저 낸 사람). 30일 전까지
create or replace function public.siege_daily_ranking(p_day text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := public._siege_me(); d date; top jsonb; mine jsonb; total int; today date := public._kst_today();
begin
  begin
    d := coalesce(nullif(p_day, '')::date, today);
  exception when others then
    raise exception 'bad day';
  end;
  if d > today or d < today - 30 then raise exception 'bad day'; end if;
  with ranked as (
    select s.user_id, s.score, s.plays, p.nickname,
      rank() over (order by s.score desc) as place,
      row_number() over (order by s.score desc, s.best_at asc, s.user_id) as rn
    from public.siege_daily s join public.rank_profiles p on p.id = s.user_id
    where s.day = d
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object('place', r.place, 'nickname', r.nickname, 'score', r.score, 'me', r.user_id = me) order by r.rn)
      from ranked r where r.rn <= 50), '[]'::jsonb),
    (select jsonb_build_object('place', r.place, 'score', r.score, 'plays', r.plays) from ranked r where r.user_id = me),
    (select count(*)::int from ranked)
  into top, mine, total;
  return jsonb_build_object('day', to_char(d, 'YYYY-MM-DD'), 'today', to_char(today, 'YYYY-MM-DD'), 'seed', public._siege_daily_seed(d),
    'top', top, 'mine', mine, 'total', total);
end $$;
revoke all on function public.siege_daily_ranking(text) from public, anon;
grant execute on function public.siege_daily_ranking(text) to authenticated;

-- 무한 방어 랭킹 (관리자 제외): 버틴 틱 → 먼저 낸 사람
create or replace view public.siege_endless_ranking as
  select s.user_id, p.nickname, s.endless_best as ticks, s.endless_at as reached_at,
    (row_number() over (order by s.endless_best desc, s.endless_at asc, s.user_id))::int as place,
    (count(*) over ())::int as total
  from public.siege_profiles s join public.rank_profiles p on p.id = s.user_id
  where s.endless_best > 0;
revoke all on public.siege_endless_ranking from anon, authenticated;
grant select on public.siege_endless_ranking to anon, authenticated;

-- ---------- 1:1 (밴 · 필살기 · 다시 보기) ----------

drop function if exists public.siege_pvp_verified(bigint, uuid, jsonb, jsonb, jsonb);

-- siege-finish (service_role): p_reporter 가 보낸 양쪽 입력을 다시 돌린 결과. 처음 온 보고 하나만 기록한다.
-- p_extra = { skills: [0편, 1편], bans: [0편 덱의 금지 칸, 1편 덱의 금지 칸], inputs: 입력 목록 } (없어도 된다)
create or replace function public.siege_pvp_verified(p_match bigint, p_reporter uuid, p_result jsonb, p_decks jsonb, p_stats jsonb default null, p_extra jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.siege_matches; k jsonb := public._siege_const(); e jsonb := k->'econ';
  w int; side int; rec boolean := false; ra int; rb int; d int := 0; s numeric; c0 int; c1 int; g0 boolean; g1 boolean; h text;
  quick boolean; early boolean; v_mis jsonb; v_m0 jsonb; v_m1 jsonb; v_in jsonb;
begin
  select * into m from public.siege_matches where id = p_match for update;
  if m.id is null then raise exception 'no match'; end if;
  if p_reporter is null or p_reporter not in (m.host, m.guest) then raise exception 'not player'; end if;
  if m.joined_at is null then raise exception 'not joined'; end if;
  side := case when p_reporter = m.host then 0 else 1 end;
  if m.status <> 'done' then
    w := (p_result->>'winner')::int;
    if w is null or w not in (-1, 0, 1) or p_decks is null or jsonb_typeof(p_decks) <> 'array' or jsonb_array_length(p_decks) <> 2 then
      raise exception 'bad result';
    end if;
    quick := m.mode = 'quick';
    -- 시작하자마자(30초 = 600틱 안) 항복한 판: 엽전 · 해피코인 없음 (혼자하기 siege_finish_verified 의 quick 과 같은 기준)
    early := (p_result->>'quitBy') is not null and coalesce((p_result->>'ticks')::int, 0) < 600;
    perform public._siege_profile(m.host);
    perform public._siege_profile(m.guest);
    -- 두 줄을 같은 순서로 잠근다
    perform 1 from public.siege_profiles where user_id in (m.host, m.guest) order by user_id for update;
    if quick then
      select rating into ra from public.siege_profiles where user_id = m.host;
      select rating into rb from public.siege_profiles where user_id = m.guest;
      s := case w when 0 then 1 when 1 then 0 else 0.5 end;
      d := round((e->>'eloK')::int * (s - 1 / (1 + power(10::numeric, (rb - ra)::numeric / 400))))::int;
      update public.siege_profiles set rating = rating + d, rating_at = now(),
        wins = wins + (case when w = 0 then 1 else 0 end), losses = losses + (case when w = 1 then 1 else 0 end),
        draws = draws + (case when w = -1 then 1 else 0 end), updated_at = now()
        where user_id = m.host;
      update public.siege_profiles set rating = rating - d, rating_at = now(),
        wins = wins + (case when w = 1 then 1 else 0 end), losses = losses + (case when w = 0 then 1 else 0 end),
        draws = draws + (case when w = -1 then 1 else 0 end), updated_at = now()
        where user_id = m.guest;
      -- 자주 쓴 영웅
      for h in select jsonb_array_elements_text(p_decks->0) loop
        update public.siege_profiles set hero_use = hero_use || jsonb_build_object(h, coalesce((hero_use->>h)::int, 0) + 1) where user_id = m.host;
      end loop;
      for h in select jsonb_array_elements_text(p_decks->1) loop
        update public.siege_profiles set hero_use = hero_use || jsonb_build_object(h, coalesce((hero_use->>h)::int, 0) + 1) where user_id = m.guest;
      end loop;
    end if;
    if early then
      c0 := 0; c1 := 0; g0 := false; g1 := false;
    else
      c0 := public._siege_pvp_coins(m.host, (e->>(case w when 0 then 'pvpWin' when 1 then 'pvpLose' else 'pvpDraw' end))::int);
      c1 := public._siege_pvp_coins(m.guest, (e->>(case w when 1 then 'pvpWin' when 0 then 'pvpLose' else 'pvpDraw' end))::int);
      g0 := public._grant_sia_coin(m.host, 'siege', 'pvp:' || m.id::text);
      g1 := public._grant_sia_coin(m.guest, 'siege', 'pvp:' || m.id::text);
    end if;
    update public.siege_matches set status = 'done', winner = w, decks = p_decks, ended_at = now(), recorded_by = p_reporter,
      skills = p_extra->'skills', bans = p_extra->'bans',
      result = p_result - 'heroes',
      deltas = jsonb_build_array(
        jsonb_build_object('delta', case when quick then d else 0 end, 'coins', c0, 'sia', g0),
        jsonb_build_object('delta', case when quick then -d else 0 end, 'coins', c1, 'sia', g1))
      where id = m.id;
    rec := true;
    -- 다시 보기: 빠른 대전의 입력 목록을 보관한다 (크기 한도 안, 최근 replayKeep 판만)
    v_in := p_extra->'inputs';
    if quick and not early and jsonb_typeof(v_in) = 'array' and octet_length(v_in::text) <= (k->>'replayMaxBytes')::int then
      insert into public.siege_replays (match_id, host, guest, seed, rules, decks, skills, bans, inputs, winner, ticks)
        values (m.id, m.host, m.guest, m.seed, m.rules, p_decks, p_extra->'skills', p_extra->'bans', v_in, w, coalesce((p_result->>'ticks')::int, 0))
        on conflict (match_id) do nothing;
      delete from public.siege_replays where match_id <= (
        select match_id from public.siege_replays order by match_id desc offset (k->>'replayKeep')::int limit 1);
    end if;
    -- 하루 미션: 처음 기록하는 보고에서 두 사람 모두 (p_stats = [방장 0편, 손님 1편]). 'siege' 미션 표가 아직 없으면 건너뛴다
    if jsonb_typeof(p_stats) = 'array' and jsonb_array_length(p_stats) = 2 and public._mission_const('siege') is not null then
      if jsonb_typeof(p_stats->0) = 'object' then v_m0 := public._mission_add('siege', m.host, p_stats->0); end if;
      if jsonb_typeof(p_stats->1) = 'object' then v_m1 := public._mission_add('siege', m.guest, p_stats->1); end if;
      v_mis := case when side = 0 then v_m0 else v_m1 end;
    end if;
    select * into m from public.siege_matches where id = p_match;
  end if;
  return jsonb_build_object('ok', true, 'winner', m.winner, 'recorded', rec,
    'rating', (select rating from public.siege_profiles where user_id = p_reporter),
    'delta', (m.deltas->side->>'delta')::int, 'coins', (m.deltas->side->>'coins')::int, 'gotCoin', (m.deltas->side->>'sia')::boolean,
    'state', public._siege_state(p_reporter), 'missions', v_mis);
end $$;
revoke all on function public.siege_pvp_verified(bigint, uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.siege_pvp_verified(bigint, uuid, jsonb, jsonb, jsonb, jsonb) to service_role;

-- 다시 보기 목록: 내 최근 5판 + 대전 랭킹 10위 안 사람들의 최근 10판 (빠른 대전만 보관된다)
create or replace function public.siege_replay_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := public._siege_me(); mine jsonb; top jsonb;
begin
  select coalesce(jsonb_agg(x.j order by x.match_id desc), '[]'::jsonb) into mine from (
    select r.match_id, jsonb_build_object('match', r.match_id, 'at', r.created_at, 'ticks', r.ticks, 'winner', r.winner, 'rules', r.rules,
      'names', jsonb_build_array(h.nickname, g.nickname), 'decks', r.decks, 'me', case when r.host = me then 0 else 1 end) as j
    from public.siege_replays r join public.profiles h on h.id = r.host join public.profiles g on g.id = r.guest
    where r.host = me or r.guest = me
    order by r.match_id desc limit 5) x;
  select coalesce(jsonb_agg(x.j order by x.match_id desc), '[]'::jsonb) into top from (
    select r.match_id, jsonb_build_object('match', r.match_id, 'at', r.created_at, 'ticks', r.ticks, 'winner', r.winner, 'rules', r.rules,
      'names', jsonb_build_array(h.nickname, g.nickname), 'decks', r.decks,
      'place', (select min(k.place) from public.siege_pvp_ranking k where k.user_id in (r.host, r.guest))) as j
    from public.siege_replays r join public.profiles h on h.id = r.host join public.profiles g on g.id = r.guest
    where exists (select 1 from public.siege_pvp_ranking k where k.place <= 10 and k.user_id in (r.host, r.guest))
    order by r.match_id desc limit 10) x;
  return jsonb_build_object('mine', mine, 'top', top);
end $$;
revoke all on function public.siege_replay_list() from public, anon;
grant execute on function public.siege_replay_list() to authenticated;

create or replace function public.siege_replay_get(p_match bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := public._siege_me(); r public.siege_replays;
begin
  select * into r from public.siege_replays where match_id = p_match;
  if r.match_id is null then raise exception 'no match'; end if;
  return jsonb_build_object('match', r.match_id, 'seed', r.seed, 'rules', r.rules, 'decks', r.decks, 'skills', r.skills, 'bans', r.bans,
    'names', jsonb_build_array((select nickname from public.profiles where id = r.host), (select nickname from public.profiles where id = r.guest)),
    'inputs', r.inputs, 'winner', r.winner, 'ticks', r.ticks, 'me', case when r.host = me then 0 when r.guest = me then 1 else -1 end);
end $$;
revoke all on function public.siege_replay_get(bigint) from public, anon;
grant execute on function public.siege_replay_get(bigint) to authenticated;
