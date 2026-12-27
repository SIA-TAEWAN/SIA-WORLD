-- 엘리멘탈 던전: 시즌 랭킹. 시즌은 8주마다 바뀌고(월요일 새벽 5시, 한국 시간), 그 시즌에 깬 끝없는 심연의 깊이로 겨룬다. 캐릭터 · 장비는 시즌이 바뀌어도 그대로다.
--
-- 시즌의 진행 · 보상 · 조합 · 신화는 모두 상태(JSON) 안에 있어 규칙(_shared/edungeon)이 계산한다. 여기에는 랭킹에 쓸 값만 따로 적는다.
-- _edungeon_season(시각) 은 supabase/functions/_shared/edungeon/season.ts 의 seasonOf 와 같다 (scripts/pg-edungeon.ts 가 본다).
-- 다시 정의하는 함수 (그대로 복사 + 시즌): edungeon_commit ← 20261226075350_edungeon.sql

create or replace function public._edungeon_season(p_at timestamptz) returns int
language sql immutable as $$ select greatest(1, floor(extract(epoch from (p_at - timestamptz '2026-12-27 20:00:00+00')) / (8 * 7 * 86400))::int + 1) $$;
revoke all on function public._edungeon_season(timestamptz) from public, anon, authenticated;

alter table public.edungeon_profiles
  add column if not exists season_no int not null default 0 check (season_no >= 0),
  add column if not exists season_depth int not null default 0 check (season_depth >= 0),
  add column if not exists season_ms int not null default 0 check (season_ms >= 0),
  add column if not exists season_at timestamptz;
create index if not exists edungeon_profiles_season_idx on public.edungeon_profiles (season_no, season_depth desc, season_ms, season_at);

create or replace function public.edungeon_commit(p_user uuid, p_version bigint, p_state jsonb, p_run jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pr public.edungeon_profiles;
  depth int; dms int; better boolean; sn int; sd int; sm int; sbetter boolean; rid uuid; n int; paid int := 0;
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then raise exception 'bad state'; end if;
  select * into pr from public.edungeon_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if pr.version <> p_version then raise exception 'conflict'; end if;

  depth := least(greatest(coalesce((p_state->'abyss'->>'best')::int, 0), 0), 9999);
  dms := greatest(coalesce((p_state->'abyss'->>'ms')::int, 0), 0);
  better := depth > pr.best_depth or (depth = pr.best_depth and depth > 0 and dms < pr.best_ms);
  -- 시즌: 그 시즌에 깬 가장 깊은 심연. 번호는 서버 시각으로 정한 것만 받고, 시즌이 바뀌면 처음부터 다시 센다
  sn := public._edungeon_season(now());
  sd := case when coalesce((p_state->'season'->>'n')::int, 0) = sn then least(greatest(coalesce((p_state->'season'->>'best')::int, 0), 0), 9999) else 0 end;
  sm := greatest(coalesce((p_state->'season'->>'ms')::int, 0), 0);
  sbetter := sd > 0 and (pr.season_no <> sn or sd > pr.season_depth or (sd = pr.season_depth and sm < pr.season_ms));
  update public.edungeon_profiles set
    season_no = case when sbetter then sn else season_no end,
    season_depth = case when sbetter then sd else season_depth end,
    season_ms = case when sbetter then sm else season_ms end,
    season_at = case when sbetter then now() else season_at end,
    state = p_state, version = version + 1, updated_at = now(),
    best_depth = case when better then depth else best_depth end,
    best_ms = case when better then dms else best_ms end,
    best_at = case when better then now() else best_at end
  where user_id = p_user;

  if p_run is not null and jsonb_typeof(p_run) = 'object' then
    rid := split_part(p_run->>'id', ':', 1)::uuid;
    if p_run->>'op' = 'start' then
      -- 끝내지 않은 판은 버리고, 오래된 판은 지운다
      delete from public.edungeon_runs where user_id = p_user and (finished_at is null or finished_at < now() - interval '30 days');
      insert into public.edungeon_runs (id, user_id) values (rid, p_user);
    elsif p_run->>'op' = 'end' then
      update public.edungeon_runs set finished_at = now(), ms = (p_run->>'ms')::int, kills = (p_run->>'kills')::int, won = (p_run->>'won')::boolean
        where id = rid and user_id = p_user and finished_at is null;
      get diagnostics n = row_count;
      -- 해피코인: 60초 이상 싸우고 10마리 이상 잡은 판 (서버 시간 60초 · 간격 · 하루 한도 · 새 계정 잠금은 _grant_sia_coin 안에서).
      -- 두 수는 supabase/functions/_shared/edungeon/data.ts 의 K.coinMs · K.coinKills 와 같다 (scripts/pg-edungeon.ts 가 본다)
      if n = 1 and coalesce((p_run->>'ms')::int, 0) >= 60000 and coalesce((p_run->>'kills')::int, 0) >= 10
        and public._grant_sia_coin(p_user, 'edungeon', 'run:' || rid::text) then paid := 1; end if;
    end if;
  end if;
  return jsonb_build_object('version', pr.version + 1, 'paid', paid);
end $$;
revoke all on function public.edungeon_commit(uuid, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.edungeon_commit(uuid, bigint, jsonb, jsonb) to service_role;

-- 이번 시즌의 랭킹: 깊은 층 → 짧은 시간 → 먼저 달성한 순 (관리자 제외)
create or replace view public.edungeon_season_ranking as
  select b.user_id, p.nickname, b.season_no as season, b.season_depth as depth, b.season_ms as ms, b.season_at as achieved_at,
    (row_number() over (order by b.season_depth desc, b.season_ms asc, b.season_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.edungeon_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.season_depth > 0 and b.season_no = greatest(1, floor(extract(epoch from (now() - timestamptz '2026-12-27 20:00:00+00')) / (8 * 7 * 86400))::int + 1);
revoke all on public.edungeon_season_ranking from anon, authenticated;
grant select on public.edungeon_season_ranking to anon, authenticated;
