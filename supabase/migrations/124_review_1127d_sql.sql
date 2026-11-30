-- 124: 11-27 4차 전체검사에서 미룬 SQL 3건 (nyang 123 뒤)
--   1. charge_stage_tops (079) — 스테이지 1등~3등에서 관리자 빼기 (120 의 랭킹 뷰와 같게)
--   2. finger_stage_bests (080) — 스테이지 1등에서 관리자 빼기
--   3. 시아에이스: _ace_const 점수 상한을 실제 점수에 맞게 올림 (돼지호 끝없는 4분 넘으면 'bad score'),
--      ace_finish 점수 검사를 줄이기 전 스테이지로, 12스테이지 클리어 알림을 놓쳐도 all_clear.
--      src/net/api.ts LIMITS 와 같아야 한다 (games/ace/tests/sql.test.ts 가 마지막 정의를 읽는다).

-- ---------- 1. 돌격대 스테이지 1등 ----------
create or replace function public.charge_stage_tops(p_region int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  return coalesce((
    select jsonb_object_agg(g.stage_id, jsonb_build_object('top', g.top, 'total', g.total, 'mine', g.mine))
    from (
      select r.stage_id,
        jsonb_agg(jsonb_build_object('place', r.place, 'nickname', r.nickname, 'troops', r.best_troops, 'me', r.user_id = me) order by r.place)
          filter (where r.place <= 3) as top,
        max(r.total) as total,
        (jsonb_agg(jsonb_build_object('place', r.place, 'troops', r.best_troops)) filter (where r.user_id = me)) -> 0 as mine
      from (
        select s.stage_id, s.user_id, p.nickname, s.best_troops,
          (row_number() over (partition by s.stage_id order by s.best_troops desc, s.best_at asc, s.user_id))::int as place,
          (count(*) over (partition by s.stage_id))::int as total
        from public.charge_stages s
        join public.profiles p on p.id = s.user_id
        join public._charge_stages() t on t.stage_id = s.stage_id
        where t.region = p_region and s.best_troops > 0 and not coalesce(p.is_admin, false)
      ) r
      group by r.stage_id
    ) g
  ), '{}'::jsonb);
end $$;
revoke all on function public.charge_stage_tops(int) from public, anon;
grant execute on function public.charge_stage_tops(int) to authenticated;

-- ---------- 2. 핑거 스테이지 1등 ----------
create or replace function public.finger_stage_bests()
returns table (stage_id text, my_turns int, top_turns int, top_nickname text, top_is_me boolean)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'need login'; end if;
  return query
    select t.stage_id,
      (select m.best_turns from public.finger_stages m where m.user_id = me and m.stage_id = t.stage_id),
      t.best_turns, t.nickname, t.user_id = me
    from (
      select distinct on (s.stage_id) s.stage_id, s.best_turns, s.user_id, p.nickname
      from public.finger_stages s join public.profiles p on p.id = s.user_id
      where not coalesce(p.is_admin, false)
      order by s.stage_id, s.best_turns asc, s.best_at asc, s.user_id
    ) t;
end;
$$;
revoke all on function public.finger_stage_bests() from public, anon;
grant execute on function public.finger_stage_bests() to authenticated;

-- ---------- 3. 시아에이스 ----------
create or replace function public._ace_const() returns jsonb language sql immutable as $$
  select '{"minSecPerStage": 100, "scorePerStage": 900000, "bossPerStage": 50000, "killsPerSec": 6, "killsExtra": 60, "rushMinSec": 90, "rushMaxScore": 8000000, "endlessScorePerSec": 12000, "endlessScoreExtra": 100000, "timeSlack": 15, "catNeed": 5}'::jsonb
$$;
revoke all on function public._ace_const() from public, anon, authenticated;

create or replace function public.ace_finish(p_run uuid, p_score int, p_rank_score int, p_kills int, p_seconds int, p_stage int, p_done boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); ru public.ace_runs; k jsonb := public._ace_const();
  elapsed numeric; rmode text := null; val int := null; got boolean; best int := 0; old int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into ru from public.ace_runs where id = p_run and user_id = me for update;
  if ru.id is null or ru.finished_at is not null or ru.started_at < now() - interval '6 hours' then raise exception 'bad run'; end if;
  if p_score is null or p_rank_score is null or p_kills is null or p_seconds is null or p_done is null
    or p_score < 0 or p_rank_score < 0 or p_kills < 0 or p_seconds < 0 then raise exception 'bad score'; end if;
  elapsed := extract(epoch from (now() - ru.started_at));
  -- 게임 시간이 실제로 지난 시간보다 길 수 없다
  if p_seconds > elapsed + (k->>'timeSlack')::int then raise exception 'too fast'; end if;
  if p_kills > p_seconds * (k->>'killsPerSec')::int + (k->>'killsExtra')::int then raise exception 'bad score'; end if;

  if ru.mode = 'arcade' then
    -- 서버가 본 스테이지까지만 (클리어 알림을 놓쳤으면 그 앞 스테이지로 줄여서 기록한다)
    if p_stage is null or p_stage < ru.first_stage or p_stage > 12 then raise exception 'bad stage'; end if;
    -- 점수 상한은 기기가 말한 스테이지로 본다 (클리어 알림을 놓쳐도 'bad score' 로 판을 잃지 않게)
    if p_score > public._ace_score_cap(p_stage) or p_rank_score > public._ace_score_cap(p_stage) then raise exception 'bad score'; end if;
    -- 마지막(12) 스테이지 클리어 알림만 놓쳤으면 여기서 끝까지 깬 것으로 남긴다 (보스 러시가 열리게)
    if p_done and p_stage = 12 and ru.stage_at >= 12 then
      perform public._ace_row(me);
      update public.ace_profiles set cleared = greatest(cleared, 12), all_clear = true, updated_at = now()
        where user_id = me and not all_clear;
      update public.ace_runs set stage_at = 13 where id = ru.id;
    end if;
    p_stage := least(p_stage, greatest(ru.stage_at, case when p_done then 12 else 0 end), 12);
    rmode := 'arcade_' || ru.difficulty;
    val := p_rank_score;
  elsif ru.mode = 'rush' then
    if p_score > (k->>'rushMaxScore')::int then raise exception 'bad score'; end if;
    if p_done then
      if p_seconds < (k->>'rushMinSec')::int then raise exception 'too fast'; end if;
      rmode := 'rush'; val := p_seconds;
    end if;
  else
    if p_score > p_seconds * (k->>'endlessScorePerSec')::int + (k->>'endlessScoreExtra')::int then raise exception 'bad score'; end if;
    rmode := 'endless'; val := p_seconds;
  end if;

  update public.ace_runs set finished_at = now(), score = p_score, rank_score = p_rank_score, kills = p_kills, seconds = p_seconds where id = ru.id;
  perform public._ace_row(me);
  update public.ace_profiles set plays = plays + 1, updated_at = now() where user_id = me;

  if rmode is not null and val > 0 then
    select value into old from public.ace_records where user_id = me and mode = rmode for update;
    if old is null then
      insert into public.ace_records (user_id, mode, value, ship, stage) values (me, rmode, val, ru.ship, coalesce(p_stage, 0));
    elsif (rmode = 'rush' and val < old) or (rmode <> 'rush' and val > old) then
      update public.ace_records set value = val, ship = ru.ship, stage = coalesce(p_stage, 0), achieved_at = now() where user_id = me and mode = rmode;
    end if;
    best := coalesce((select value from public.ace_records where user_id = me and mode = rmode), 0);
  end if;
  got := public._grant_sia_coin(me, 'ace', 'run:' || ru.id::text);
  return jsonb_build_object('gotCoin', got, 'best', best,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0));
end $$;
revoke all on function public.ace_finish(uuid, int, int, int, int, int, boolean) from public, anon;
grant execute on function public.ace_finish(uuid, int, int, int, int, int, boolean) to authenticated;
