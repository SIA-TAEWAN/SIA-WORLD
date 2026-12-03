-- 시아에이스: 판 기록을 서버가 다시 돌려 보고 남긴다 (ace-finish Edge Function).
--
-- 전에는 ace_clear · ace_finish 가 기기가 보낸 점수 · 시간 · 스테이지를 상한만 보고 받았다 (직접 부르면 아케이드 최고점 ·
-- 보스 러시 90초 · 끝없는 모드 시간 · 기체 해금 · 시아코인을 플레이 없이 얻을 수 있었다). 이제:
--   ace_start(p_mode, p_difficulty, p_ship, p_stage) → { run, seed, rules }   씨앗은 서버가 고른다 (나머지는 140 과 같다)
--   기기는 스텝(1/60초)마다 입력을 기록해 조각으로 ace-finish 에 보낸다 (스테이지를 깰 때 · 4분마다 · 판 끝).
--   ace-finish 가 supabase/functions/_shared/ace/ (기기와 같은 시뮬레이션) 로 앞 조각까지의 상태(ace_runs.state)에서 이어 돌려
--   점수 · 격추 · 시간 · 깬 스테이지 · 보스 러시 완주를 스스로 세고 ace_finish_verified(service_role 만)로 남긴다.
--   ace_finish_verified(p_user, p_run, p_seq, p_ticks, p_state, p_log, p_final, p_result)
--     → { seq, final, cleared, unlocked (새로 연 기체 배열), gotCoin, siaCoins, best }
--     'no run' · 'already finished' · 'old rules' · 'stale seq' · 'too late' · 'too fast' · 'bad result'
--   ace_clear · ace_finish (기기 숫자를 믿던 함수)는 지운다.
-- 기록 · 랭킹 · 해금 · 시아코인 규칙은 124 의 ace_finish · 121 의 ace_clear 와 같다. 바뀐 것: 싸우는 중에 끝낸 판(그만하기)은 기록 · 시아코인 없음,
-- 시아코인은 15초 넘게 한 판만 (_ace_verify_const.coinMinSec).
-- 숫자는 _shared/ace/replay.ts 의 SERVER · ACE_RULES 와 같다 (games/ace/tests/sql.test.ts 가 비교).

alter table public.ace_runs add column if not exists seed bigint;
alter table public.ace_runs add column if not exists rules int;
alter table public.ace_runs add column if not exists seq int not null default 0;
alter table public.ace_runs add column if not exists ticks int not null default 0;
alter table public.ace_runs add column if not exists state jsonb;
alter table public.ace_runs add column if not exists result jsonb;

-- 받은 입력 기록 (나중에 다시 확인할 수 있게, 14일 보관)
create table if not exists public.ace_run_logs (
  run_id uuid not null references public.ace_runs(id) on delete cascade,
  seq int not null,
  log text not null,
  created_at timestamptz not null default now(),
  primary key (run_id, seq)
);
alter table public.ace_run_logs enable row level security;
revoke all on public.ace_run_logs from anon, authenticated;

create or replace function public._ace_rules() returns int language sql immutable as $$ select 1 $$;
revoke all on function public._ace_rules() from public, anon, authenticated;

create or replace function public._ace_verify_const() returns jsonb language sql immutable as $$
  select '{"chunkTicks": 28800, "timeSlack": 30, "maxHours": 6, "coinMinSec": 15}'::jsonb
$$;
revoke all on function public._ace_verify_const() from public, anon, authenticated;

-- 140 의 ace_start + 씨앗 · 규칙 판본
create or replace function public.ace_start(p_mode text, p_difficulty text, p_ship text, p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.ace_profiles; adm boolean; u int; rid uuid; v_seed bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('arcade', 'rush', 'endless') or p_difficulty is null or p_difficulty not in ('normal', 'hard') then raise exception 'bad mode'; end if;
  r := public._ace_row(me);
  adm := public._ace_is_admin(me);
  -- 모드 열림: 보스 러시 = 아케이드 전체 클리어, 끝없는 모드 = 스테이지 6 클리어
  if not adm and ((p_mode = 'rush' and not r.all_clear) or (p_mode = 'endless' and r.cleared < 6)) then raise exception 'locked mode'; end if;
  -- 기체
  u := public._ace_ship_unlock(p_ship);
  if u is null then raise exception 'bad ship'; end if;
  if u < 0 then perform public._check_character(me, p_ship, 'ace');
  elsif not adm and r.cleared < u then raise exception 'locked ship'; end if;
  -- 아케이드는 1스테이지부터 (관리자는 시험용으로 어디서든)
  if p_mode = 'arcade' and (p_stage is null or p_stage < 1 or p_stage > 12 or (p_stage <> 1 and not adm)) then raise exception 'bad stage'; end if;
  -- 오래된 판 정리 (끝을 보내지 않은 판은 하루, 끝난 판은 입력 기록과 함께 14일 뒤 지운다)
  delete from public.ace_runs where user_id = me
    and ((finished_at is null and started_at < now() - interval '1 day') or started_at < now() - interval '14 days');
  v_seed := floor(random() * 2147483647)::bigint;
  insert into public.ace_runs (user_id, mode, difficulty, ship, first_stage, stage_at, seed, rules)
    values (me, p_mode, p_difficulty, p_ship, coalesce(p_stage, 1), coalesce(p_stage, 1), v_seed, public._ace_rules())
    returning ace_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', v_seed, 'rules', public._ace_rules());
end $$;
revoke all on function public.ace_start(text, text, text, int) from public, anon;
grant execute on function public.ace_start(text, text, text, int) to authenticated;

-- 기기 숫자를 믿던 함수는 지운다 (배포 전에 열린 탭은 '기록을 보내지 못했어요' — 새로 고치면 새 방식)
drop function if exists public.ace_clear(uuid, int);
drop function if exists public.ace_finish(uuid, int, int, int, int, int, boolean);

-- 조각 하나 저장 (ace-finish 만 부른다). p_ticks = 이 판에서 받은 스텝 합, p_state = 이 조각까지 돌린 상태 (끝이면 null),
-- p_result = 서버가 다시 돌려 센 결과 (_shared/ace/replay.ts RunResult)
create or replace function public.ace_finish_verified(p_user uuid, p_run uuid, p_seq int, p_ticks int, p_state jsonb, p_log text, p_final boolean, p_result jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._ace_verify_const(); ru public.ace_runs; r public.ace_profiles;
  v_score int; v_rank int; v_kills int; v_sec int; v_stage int; v_cleared int; v_done boolean; v_playing boolean;
  newly jsonb := null; rmode text := null; val int := null; got boolean := false; best int := 0; old int;
begin
  select * into ru from public.ace_runs where id = p_run for update;
  if ru.id is null or ru.user_id <> p_user then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.rules is distinct from public._ace_rules() then raise exception 'old rules'; end if;
  if p_seq is null or p_seq <> ru.seq then raise exception 'stale seq'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  if p_ticks is null or p_ticks < ru.ticks or p_ticks > ru.ticks + (k->>'chunkTicks')::int then raise exception 'bad result'; end if;
  -- 게임 시간이 실제로 지난 시간보다 길 수 없다
  if p_ticks::numeric / 60 > extract(epoch from (now() - ru.started_at)) + (k->>'timeSlack')::int then raise exception 'too fast'; end if;
  if p_result is null or jsonb_typeof(p_result) <> 'object' or p_result->>'mode' is distinct from ru.mode then raise exception 'bad result'; end if;

  v_score := least(greatest(coalesce((p_result->>'score')::bigint, 0), 0), 2000000000);
  v_rank := least(greatest(coalesce((p_result->>'rankScore')::bigint, 0), 0), 2000000000);
  v_kills := least(greatest(coalesce((p_result->>'kills')::bigint, 0), 0), 2000000000);
  v_sec := least(greatest(coalesce((p_result->>'seconds')::bigint, 0), 0), 2000000000);
  v_stage := least(greatest(coalesce((p_result->>'stage')::int, 0), 0), 12);
  v_cleared := least(greatest(coalesce((p_result->>'cleared')::int, 0), 0), 12);
  v_done := coalesce((p_result->>'done')::boolean, false);
  v_playing := coalesce((p_result->>'playing')::boolean, false);

  -- 아케이드: 깬 스테이지 → 기체 해금 (121 ace_clear 와 같다)
  if ru.mode = 'arcade' and v_cleared >= ru.first_stage then
    r := public._ace_row(p_user);
    select * into r from public.ace_profiles where user_id = p_user for update;
    if v_cleared > r.cleared then
      -- 다시 보낸 조각이 클리어 둘 이상을 묶어 와도 그 사이 기체를 모두 알린다
      newly := (select jsonb_agg(s order by i) from unnest(array['tiger','rabbit','snake','horse','sheep','monkey','rooster','dog','pig']) with ordinality as t(s, i) where i > r.cleared and i <= v_cleared);
      update public.ace_profiles set cleared = v_cleared, all_clear = all_clear or v_cleared >= 12, updated_at = now() where user_id = p_user;
    elsif v_cleared >= 12 and not r.all_clear then
      update public.ace_profiles set all_clear = true, updated_at = now() where user_id = p_user;
    end if;
  end if;

  update public.ace_runs set seq = seq + 1, ticks = p_ticks, state = case when p_final then null else p_state end, result = p_result,
    stage_at = case when ru.mode = 'arcade' then greatest(stage_at, v_cleared + 1) else stage_at end,
    finished_at = case when p_final then now() end,
    score = case when p_final then v_score else score end, rank_score = case when p_final then v_rank else rank_score end,
    kills = case when p_final then v_kills else kills end, seconds = case when p_final then v_sec else seconds end
  where id = ru.id;
  insert into public.ace_run_logs (run_id, seq, log) values (ru.id, p_seq, left(coalesce(p_log, ''), 1000000)) on conflict (run_id, seq) do nothing;

  -- 판 끝: 기록 · 시아코인 (싸우는 중에 그만둔 판은 없음)
  if p_final and not v_playing then
    perform public._ace_row(p_user);
    update public.ace_profiles set plays = plays + 1, updated_at = now() where user_id = p_user;
    if ru.mode = 'arcade' then rmode := 'arcade_' || ru.difficulty; val := v_rank;
    elsif ru.mode = 'rush' then if v_done then rmode := 'rush'; val := v_sec; end if;
    else rmode := 'endless'; val := v_sec;
    end if;
    if rmode is not null and val > 0 then
      select value into old from public.ace_records where user_id = p_user and mode = rmode for update;
      if old is null then
        insert into public.ace_records (user_id, mode, value, ship, stage) values (p_user, rmode, val, ru.ship, v_stage);
      elsif (rmode = 'rush' and val < old) or (rmode <> 'rush' and val > old) then
        update public.ace_records set value = val, ship = ru.ship, stage = v_stage, achieved_at = now() where user_id = p_user and mode = rmode;
      end if;
      best := coalesce((select value from public.ace_records where user_id = p_user and mode = rmode), 0);
    end if;
    if p_ticks >= (k->>'coinMinSec')::int * 60 then got := public._grant_sia_coin(p_user, 'ace', 'run:' || ru.id::text); end if;
  end if;

  return jsonb_build_object('seq', p_seq + 1, 'final', coalesce(p_final, false), 'cleared', (select cleared from public.ace_profiles where user_id = p_user),
    'unlocked', coalesce(newly, '[]'::jsonb), 'gotCoin', got, 'best', best,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;
revoke all on function public.ace_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.ace_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) to service_role;
