-- 시아벽바둑 빠른 대전 + 실력 점수 (games/wall/PRD.md '빠른 대전').
--
-- 무엇이 생기나
--   wall_games.quick_at   빠른 대전 판 표시 = 방장이 상대를 찾기 시작한 때 (null = 방에서 한 판 · AI 판).
--                         찾는 동안은 status 'waiting' 인 줄이다. 방 목록 · 초대 링크로는 들어갈 수 없다 (wall-action 이 거른다)
--   wall_games.rated      끝난 빠른 대전 판의 점수 결과 (wall_record 만 쓴다, 판 저장은 이 칸을 건드리지 않는다):
--                         {"by": [[방장 전, 후], [상대 전, 후]]} 또는 {"skip": "short" | "draw" | "pair" | "gone"}.
--                         자리 순서로 적고 사람 id 는 적지 않는다 (캐릭터를 지운 사람의 id 가 상대의 판에 남지 않게 — guest 는 그때 null 이 된다)
--   wall_rankings.rating · rated_wins · rated_losses · rating_at
--                         실력 점수 (1000 에서 시작) · 점수에 들어간 승 · 패 · 지금 점수가 된 때
--   _rating_const · _rating_gain · _rating_tier
--                         실력 점수 공용 (시아대전 · 시아탱크의 빠른 대전도 이것을 쓴다).
--                         숫자는 supabase/functions/_shared/rating.ts 와 같다 (games/wall/scripts/pg-check.ts 가 견준다)
--   wall_rating_ranking   실력 점수 순 랭킹 (뷰, 관리자는 빠진다 — rank_profiles)
--
-- 점수 규칙 — wall_record 가 전적에 넣는 판에서만 (20초 안에 끝난 판 · 무승부는 전적처럼 점수도 없다):
--   빠른 대전 판만. 방에서 한 판 · 재대결 · AI 판은 점수가 없다 (아는 사람끼리 점수를 주고받지 못하게).
--   이긴 사람 +g, 진 사람 −g (g = _rating_gain: 1 이상, 실력이 같으면 16, 0점 아래로는 안 내려간다).
--   나가거나 시간을 3번 넘겨 진 것도 진 것이다.
--   같은 두 사람의 빠른 대전은 하루(한국 시간) 10판까지만 점수에 들어간다 — 그 뒤 판은 전적 · 해피코인만 (rated = {"skip":"pair"}).
--   해피코인은 그대로다: 빠른 대전 판도 1:1 판 하나로 _grant_sia_coin('wall', 'pvp:<id>') 한 번. 새로 주는 것은 없다.
--
-- 다시 정의하는 함수 (이전 최신 정의):
--   wall_record — 20261208070356_wall_missions.sql 그대로 + 빠른 대전 판의 점수 (_wall_rate) + 결과에 rated.

alter table public.wall_games add column if not exists quick_at timestamptz;
alter table public.wall_games add column if not exists rated jsonb;
alter table public.wall_rankings add column if not exists rating int not null default 1000 check (rating >= 0);
alter table public.wall_rankings add column if not exists rated_wins int not null default 0 check (rated_wins >= 0);
alter table public.wall_rankings add column if not exists rated_losses int not null default 0 check (rated_losses >= 0);
alter table public.wall_rankings add column if not exists rating_at timestamptz;

-- 같은 두 사람의 오늘 점수 판 세기 (_wall_rate)
create index if not exists wall_games_quick_done_idx on public.wall_games (host, guest, done_at)
  where quick_at is not null and status = 'done';

-- ---------- 실력 점수 공용 ----------

-- 숫자 한 벌 (_shared/rating.ts 의 RATING_START · RATING_K · RATED_PAIR_DAY · RATING_TIERS)
create or replace function public._rating_const() returns jsonb language sql immutable as $$
  select '{
    "start": 1000, "k": 32, "pairPerDay": 10,
    "tiers": [
      {"id": "wood", "name": "나무", "min": null}, {"id": "stone", "name": "돌", "min": 900}, {"id": "bronze", "name": "청동", "min": 1000},
      {"id": "silver", "name": "은", "min": 1100}, {"id": "gold", "name": "금", "min": 1200}, {"id": "jade", "name": "옥", "min": 1300},
      {"id": "dragon", "name": "용", "min": 1450}
    ]
  }'::jsonb
$$;
revoke all on function public._rating_const() from public, anon, authenticated;

-- 이긴 사람이 얻는 점수 (진 사람은 그만큼 잃는다). 1 이상, K × (1 − 이긴 사람이 이길 것으로 본 비율)
create or replace function public._rating_gain(p_winner int, p_loser int) returns int language sql immutable as $$
  select greatest(1, round(((public._rating_const()->>'k')::int
    * (1 - 1 / (1 + power(10::double precision, (p_loser - p_winner) / 400.0::double precision))))::numeric)::int)
$$;
revoke all on function public._rating_gain(int, int) from public, anon, authenticated;

-- 점수의 등급 {id, name, min}. 랭킹 뷰가 쓰므로 뷰를 읽는 사람이 부를 수 있어야 한다 (숫자 표는 닫아 두고 이것만 연다)
create or replace function public._rating_tier(p_rating int) returns jsonb
language sql immutable security definer set search_path = public as $$
  select t from jsonb_array_elements(public._rating_const()->'tiers') with ordinality as x(t, i)
  where coalesce((t->>'min')::int, -2147483648) <= coalesce(p_rating, 0)
  order by i desc limit 1
$$;
revoke all on function public._rating_tier(int) from public;
grant execute on function public._rating_tier(int) to anon, authenticated, service_role;

-- ---------- 시아벽바둑 ----------

-- 빠른 대전 판 하나의 점수 (wall_record 만 부른다 — 그 판을 전적에 넣은 바로 뒤, 같은 트랜잭션). p_win = 이긴 자리 (0 방장 · 1 상대)
create or replace function public._wall_rate(p_id uuid, p_host uuid, p_guest uuid, p_win int, t timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  w uuid := case when p_win = 0 then p_host else p_guest end;
  l uuid := case when p_win = 0 then p_guest else p_host end;
  rw int; rl int; gain int; n int; res jsonb;
  cap int := (public._rating_const()->>'pairPerDay')::int;
begin
  if w is null or l is null or w = l then
    res := jsonb_build_object('skip', 'gone');
  else
    -- 같은 두 사람의 판은 한 번에 하나씩 (오늘 판 수 세기 → 두 줄 고치기)
    perform pg_advisory_xact_lock(hashtext('wall-rate:' || least(w::text, l::text) || ':' || greatest(w::text, l::text)));
    select count(*) into n from public.wall_games
    where quick_at is not null and status = 'done' and rated ? 'by' and id <> p_id
      and done_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul')
      and ((host = w and guest = l) or (host = l and guest = w));
    if n >= cap then
      res := jsonb_build_object('skip', 'pair');
    else
      -- 두 사람의 줄을 id 순으로 잠근다 (다른 판이 같은 사람을 고칠 때 엇갈리지 않게). 줄은 _wall_add 가 방금 만들었다
      perform 1 from public.wall_rankings where user_id in (w, l) order by user_id for update;
      select rating into rw from public.wall_rankings where user_id = w;
      select rating into rl from public.wall_rankings where user_id = l;
      if rw is null or rl is null then
        -- 캐릭터가 지워진 사람 (_wall_add 가 줄을 만들지 않는다)
        res := jsonb_build_object('skip', 'gone');
      else
        gain := public._rating_gain(rw, rl);
        update public.wall_rankings set rating = rw + gain, rated_wins = rated_wins + 1, rating_at = t, updated_at = t where user_id = w;
        update public.wall_rankings set rating = greatest(0, rl - gain), rated_losses = rated_losses + 1, rating_at = t, updated_at = t where user_id = l;
        -- 자리 순서 [방장, 상대] 로 적는다 (사람 id 는 판에 남기지 않는다)
        res := jsonb_build_object('by', case when p_win = 0
          then jsonb_build_array(jsonb_build_array(rw, rw + gain), jsonb_build_array(rl, greatest(0, rl - gain)))
          else jsonb_build_array(jsonb_build_array(rl, greatest(0, rl - gain)), jsonb_build_array(rw, rw + gain)) end);
      end if;
    end if;
  end if;
  update public.wall_games set rated = res where id = p_id;
  return res;
end $$;
revoke all on function public._wall_rate(uuid, uuid, uuid, int, timestamptz) from public, anon, authenticated;

-- 점수가 없는 빠른 대전 판에 까닭을 적는다 (두 기기 모두 결과 창에 보이게). 빠른 대전 판이 아니면 아무것도 안 한다
create or replace function public._wall_rate_skip(p_id uuid, p_quick boolean, p_why text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(p_quick, false) then return null; end if;
  update public.wall_games set rated = jsonb_build_object('skip', p_why) where id = p_id;
  return jsonb_build_object('skip', p_why);
end $$;
revoke all on function public._wall_rate_skip(uuid, boolean, text) from public, anon, authenticated;

create or replace function public.wall_record(p_id uuid, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  g public.wall_games; t timestamptz := clock_timestamp(); res jsonb; win int; reason text;
  players uuid[]; seat int; uid uuid; n int; ok boolean := true; coins jsonb := '{}'::jsonb; got boolean;
  mis jsonb := '{}'::jsonb; on_mis boolean := public._mission_const('wall') is not null;
  is_quick boolean; rate_res jsonb;
begin
  select * into g from public.wall_games where id = p_id for update;
  if not found or g.status <> 'done' or g.recorded then return jsonb_build_object('status', 'none'); end if;
  update public.wall_games set recorded = true, updated_at = t where id = p_id;
  res := g.state->'result';
  if res is null or g.started_at is null then return jsonb_build_object('status', 'none'); end if;
  -- 빠른 대전 판 (1:1 만): 점수가 없는 까닭도 판에 적는다
  is_quick := g.kind = 'pvp' and g.quick_at is not null;
  if coalesce(g.done_at, t) - g.started_at < interval '20 seconds' then
    return jsonb_build_object('status', 'short', 'rated', public._wall_rate_skip(p_id, is_quick, 'short'));
  end if;
  win := case when jsonb_typeof(res->'winner') = 'number' then (res->>'winner')::int else null end;
  if win is null then return jsonb_build_object('status', 'draw', 'rated', public._wall_rate_skip(p_id, is_quick, 'draw')); end if;
  if g.kind = 'ai' and g.level not in ('normal', 'hard') then return jsonb_build_object('status', 'easy'); end if;
  reason := coalesce(res->>'reason', '');
  players := array[g.host, g.guest];

  if g.kind = 'ai' then
    -- 하루(한국 시간) 30판까지 (시아탱크 AI 대전과 같다)
    perform pg_advisory_xact_lock(hashtext('wall-ai:' || g.host::text));
    select count(*) into n from public.wall_games
    where host = g.host and kind = 'ai' and counted and done_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul');
    ok := n < 30;
    if not ok then return jsonb_build_object('status', 'limit'); end if;
    update public.wall_games set counted = true where id = p_id;
    perform public._wall_add(g.host, win = 0, t);
    -- 나가거나 시간을 3번 넘겨 진 사람은 패만 (AI 는 나가지도 시간을 넘기지도 않는다)
    if not (reason in ('leave', 'timeout') and win <> 0) then
      got := public._grant_sia_coin(g.host, 'wall', 'ai:' || g.id::text);
      coins := jsonb_build_object(g.host::text, got);
      perform public._count_play(g.host, 'wall');
      -- 하루 미션 (wall-action 이 서버가 둔 판에서 센 통계, 없으면 판 · 승만)
      if on_mis then
        mis := jsonb_build_object(g.host::text, public._mission_add('wall', g.host, public._wall_mission_stats(p_stats, g.host, win = 0)));
      end if;
    end if;
    return jsonb_build_object('status', 'done', 'coins', coins, 'missions', mis);
  end if;

  update public.wall_games set counted = true where id = p_id;
  for seat in 0..1 loop
    uid := players[seat + 1];
    continue when uid is null;
    perform public._wall_add(uid, win = seat, t);
    -- 나가거나 시간을 3번 넘겨 진 사람은 시아코인 · 판 수 없이 패만
    continue when reason in ('leave', 'timeout') and win <> seat;
    got := public._grant_sia_coin(uid, 'wall', 'pvp:' || g.id::text);
    coins := coins || jsonb_build_object(uid::text, got);
    perform public._count_play(uid, 'wall');
    if on_mis then
      mis := mis || jsonb_build_object(uid::text, public._mission_add('wall', uid, public._wall_mission_stats(p_stats, uid, win = seat)));
    end if;
  end loop;
  -- 실력 점수: 빠른 대전 판만 (전적에 넣은 바로 뒤)
  if is_quick then rate_res := public._wall_rate(p_id, g.host, g.guest, win, t); end if;
  return jsonb_build_object('status', 'done', 'coins', coins, 'missions', mis, 'rated', rate_res);
end $$;
revoke all on function public.wall_record(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wall_record(uuid, jsonb) to service_role;

-- 실력 점수 순 랭킹: 점수에 들어간 판이 하나라도 있는 사람 (관리자는 빠진다). 같은 점수면 먼저 그 점수가 된 사람이 위
create or replace view public.wall_rating_ranking as
  select r.user_id, p.nickname, r.rating,
    public._rating_tier(r.rating)->>'name' as tier, public._rating_tier(r.rating)->>'id' as tier_id,
    r.rated_wins as wins, r.rated_losses as losses, r.rating_at as reached_at,
    (row_number() over (order by r.rating desc, r.rating_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.wall_rankings r join public.rank_profiles p on p.id = r.user_id
  where r.rated_wins + r.rated_losses > 0;
revoke all on public.wall_rating_ranking from anon, authenticated;
grant select on public.wall_rating_ranking to anon, authenticated;
