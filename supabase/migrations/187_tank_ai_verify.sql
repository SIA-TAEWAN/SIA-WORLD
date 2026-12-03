-- 187: 시아탱크 AI 1:1 결과도 서버가 다시 돌려 정한다 (185 에 이어서. 전에는 ai_match_finish(p_won) 이 기기가 보낸 승패를 그대로 믿었다)
--
-- 전적 · 시아코인에 반영되는 AI 판(보통 · 어려움, 게임 모드 일반)은 이제
--   tank_ai_start(...)            ai_match_start('tank') 와 같이 판을 열고(예전 미완료 판 패배 마감 · 하루 한도 그대로),
--                                 서버가 씨앗을 정해 판 설정(내 탱크 · 아이템 · AI 탱크 · 맵 · 바람 · 서든데스 · 관리자)과 함께 ai_matches 에 남긴다.
--                                 탱크(열두빛 · 잠긴 고양이) · 아이템 값은 _tank_check_player(185)로 본다. → { id, seed, min_sec, today, per_day, rules }
--   tank-finish (mode 'ai')       기기가 보낸 턴 기록을 처음부터 다시 돌린다: 내 턴은 기록대로, AI 턴은 서버가 같은 씨앗의 AI 를 직접 돌려
--                                 기록과 똑같은지 본다 (supabase/functions/_shared/tank/replay.ts replayAi). 한 번에 AI 턴 10개까지 —
--                                 남으면 tank_ai_progress_verified 로 확인한 곳(턴 수 · AI 난수 상태 · 앞 기록 지문)을 남기고 이어서.
--   ai_match_finish_verified      (service_role 만) ai_match_finish 와 같은 마감 · 전적 · 시아코인 · 고양이 판 수. 무승부(null)는 기록 없이 마감.
--                                 시아배구도 188 에서 이 함수를 쓴다 (배구는 무승부가 없어 null 이면 'bad result').
--   tank_ai_forfeit(id)           나가기: 최소 시간이 지났으면 패배로 마감(시아코인 없음), 아니면 판을 지운다. 자기에게 불리한 것만 할 수 있다.
--   ai_match_finish · ai_match_draw   탱크 판은 받지 않는다 ('use tank-finish'). 배구는 188 전까지 그대로 ai_match_finish 를 쓴다.
-- ai_match_cancel · 버려진 판 패배 마감(다음 시작 때) · 하루 30판 · 최소 20초는 056 그대로.

-- ---------- 1. 표: 씨앗 · 판 설정 · 확인 진행 ----------

alter table public.ai_matches add column if not exists seed bigint;
alter table public.ai_matches add column if not exists setup jsonb;
alter table public.ai_matches add column if not exists progress jsonb;

-- ---------- 2. 판 시작 ----------

-- p_difficulty 'normal' | 'hard', p_tank 'random' 또는 가진 탱크, p_items 아이템 id 배열(3칸 · 1,000포인트),
-- p_opp_tank 'random' 또는 12지신, p_map 'random' 또는 백발백중이 아닌 맵, p_wind 'slow' | 'normal' | 'fast', p_sudden 서든데스.
create or replace function public.tank_ai_start(
  p_difficulty text, p_tank text, p_items jsonb, p_opp_tank text, p_map text, p_wind text, p_sudden boolean
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r jsonb; s bigint; adm boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 이긴 쪽만 보내고 기다리던 온라인 판도 기록 (185)
  perform public._tank_match_settle(me);
  perform public._tank_check_player(me, p_tank, p_items);
  if p_opp_tank is null or p_opp_tank not in ('random','rat','ox','tiger','rabbit','dragon','snake','horse','sheep','monkey','rooster','dog','pig') then
    raise exception 'bad tank';
  end if;
  if p_map is null or p_map not in ('random', 'valley', 'sky', 'sphinx', 'ledge') then raise exception 'bad map'; end if;
  if p_wind is null or p_wind not in ('slow', 'normal', 'fast') then raise exception 'bad wind'; end if;
  -- 판 열기 · 예전 판 마감 · 난이도 확인은 ai_match_start 그대로 (같은 사람 · 같은 게임 잠금도 거기서)
  r := public.ai_match_start('tank', p_difficulty, null);
  s := floor(random() * 4294967296)::bigint;
  select coalesce(p.is_admin, false) into adm from public.profiles p where p.id = me;
  update public.ai_matches
  set seed = s,
      setup = jsonb_build_object(
        'rules', public._tank_const('rules'), 'difficulty', p_difficulty, 'tank', p_tank, 'items', coalesce(p_items, '[]'::jsonb),
        'opp_tank', p_opp_tank, 'map', p_map, 'wind', p_wind, 'sudden', coalesce(p_sudden, false), 'admin', adm),
      progress = null
  where id = (r->>'id')::uuid;
  return r || jsonb_build_object('seed', s, 'rules', public._tank_const('rules'));
end $$;
revoke all on function public.tank_ai_start(text, text, jsonb, text, text, text, boolean) from public, anon;
grant execute on function public.tank_ai_start(text, text, jsonb, text, text, text, boolean) to authenticated;

-- ---------- 3. 확인 진행 (tank-finish 만) ----------

-- 앞 호출에서 확인한 곳이 p_from 일 때만 바꾼다 (같은 판을 두 번 동시에 확인해도 한쪽만 남는다). → 바꿨는가
create or replace function public.tank_ai_progress_verified(p_user uuid, p_id uuid, p_from int, p_progress jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.ai_matches set progress = p_progress
  where id = p_id and user_id = p_user and game = 'tank' and finished_at is null
    and coalesce((progress->>'turns')::int, 0) = coalesce(p_from, 0);
  return found;
end $$;
revoke all on function public.tank_ai_progress_verified(uuid, uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.tank_ai_progress_verified(uuid, uuid, int, jsonb) to service_role;

-- ---------- 4. 다시 돌려 정한 결과로 마감 (service_role 만 · 탱크 187, 배구 188) ----------

-- 072 ai_match_finish 와 같은 일을 p_user 로 한다. p_won null = 무승부(탱크만): 기록 · 시아코인 없이 마감 → { status: 'draw' }.
-- 거절: 'no match' · 'already finished' · 'too early' · 'too late' · 'bad result' (ai_match_finish 와 같은 말).
create or replace function public.ai_match_finish_verified(p_user uuid, p_id uuid, p_won boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t timestamptz := clock_timestamp(); m public.ai_matches;
  age numeric; n int; ok boolean; coin boolean := false; w int := 0; l int := 0;
begin
  if p_user is null then raise exception 'no match'; end if;
  select * into m from public.ai_matches where id = p_id;
  if not found or m.user_id <> p_user then raise exception 'no match'; end if;
  perform pg_advisory_xact_lock(hashtext('ai-match:' || p_user::text || ':' || m.game));
  select * into m from public.ai_matches where id = p_id for update;
  if not found then raise exception 'no match'; end if;
  if m.finished_at is not null then raise exception 'already finished'; end if;
  age := extract(epoch from (t - m.started_at));
  if age > public._ai_match_const('max_sec') then raise exception 'too late'; end if;
  if p_won is null then
    -- 무승부: 탱크만 (058 ai_match_draw 와 같다 — 최소 시간 없이)
    if m.game <> 'tank' then raise exception 'bad result'; end if;
    update public.ai_matches set finished_at = t, won = null, counted = false where id = m.id;
    return jsonb_build_object('status', 'draw');
  end if;
  if age < public._ai_match_const(m.game || '_min_sec') then raise exception 'too early'; end if;

  ok := public._ai_match_close(m, p_won, t);
  n := public._ai_match_today(p_user, m.game);
  if ok then
    coin := public._grant_sia_coin(p_user, m.game, 'ai:' || m.id::text);
    perform public._count_play(p_user, m.game);
  end if;
  if m.game = 'tank' then
    select pp.wins, pp.losses into w, l from public.player_points pp where pp.user_id = p_user;
  else
    select r.wins, r.losses into w, l from public.volleyball_rankings r where r.user_id = p_user;
  end if;
  return jsonb_build_object('status', 'done', 'counted', ok, 'coin', coin,
    'wins', coalesce(w, 0), 'losses', coalesce(l, 0), 'today', n, 'per_day', public._ai_match_const('per_day'));
end $$;
revoke all on function public.ai_match_finish_verified(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.ai_match_finish_verified(uuid, uuid, boolean) to service_role;

-- ---------- 5. 나가기 (자기에게 불리한 것만) ----------

-- 내 끝내지 않은 탱크 AI 판: 최소 시간이 지났으면 패배로 마감(전적 패 +1, 시아코인 없음), 아니면 지운다.
-- → { status: 'lost' | 'cancelled' | 'none', wins, losses }
create or replace function public.tank_ai_forfeit(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t timestamptz := clock_timestamp(); m public.ai_matches; age numeric; st text; w int := 0; l int := 0;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into m from public.ai_matches where id = p_id;
  if not found or m.user_id <> me or m.game <> 'tank' then return jsonb_build_object('status', 'none'); end if;
  perform pg_advisory_xact_lock(hashtext('ai-match:' || me::text || ':tank'));
  select * into m from public.ai_matches where id = p_id for update;
  if not found or m.finished_at is not null then return jsonb_build_object('status', 'none'); end if;
  age := extract(epoch from (t - m.started_at));
  if age > public._ai_match_const('max_sec') then
    delete from public.ai_matches where id = m.id;
    st := 'none';
  elsif age >= public._ai_match_const('tank_min_sec') then
    perform public._ai_match_close(m, false, t);
    st := 'lost';
  else
    delete from public.ai_matches where id = m.id;
    st := 'cancelled';
  end if;
  select pp.wins, pp.losses into w, l from public.player_points pp where pp.user_id = me;
  return jsonb_build_object('status', st, 'wins', coalesce(w, 0), 'losses', coalesce(l, 0));
end $$;
revoke all on function public.tank_ai_forfeit(uuid) from public, anon;
grant execute on function public.tank_ai_forfeit(uuid) to authenticated;

-- ---------- 6. 기기가 보낸 승패 · 무승부는 탱크 판에서 받지 않는다 ----------

-- 072 ai_match_finish 그대로 + 탱크 판 거절 (배구는 188 전까지 그대로)
create or replace function public.ai_match_finish(p_id uuid, p_won boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); t timestamptz := clock_timestamp(); m public.ai_matches;
  age numeric; n int; ok boolean; coin boolean := false; w int := 0; l int := 0;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_won is null then raise exception 'bad result'; end if;
  select * into m from public.ai_matches where id = p_id;
  if not found or m.user_id <> me then raise exception 'no match'; end if;
  -- 탱크 AI 판은 tank-finish 가 다시 돌려 정한다 (187)
  if m.game = 'tank' then raise exception 'use tank-finish'; end if;
  perform pg_advisory_xact_lock(hashtext('ai-match:' || me::text || ':' || m.game));
  select * into m from public.ai_matches where id = p_id for update;
  if not found then raise exception 'no match'; end if;
  if m.finished_at is not null then raise exception 'already finished'; end if;
  age := extract(epoch from (t - m.started_at));
  if age < public._ai_match_const(m.game || '_min_sec') then raise exception 'too early'; end if;
  if age > public._ai_match_const('max_sec') then raise exception 'too late'; end if;

  ok := public._ai_match_close(m, p_won, t);
  n := public._ai_match_today(me, m.game);
  if ok then
    coin := public._grant_sia_coin(me, m.game, 'ai:' || m.id::text);
    perform public._count_play(me, m.game);
  end if;

  if m.game = 'tank' then
    select pp.wins, pp.losses into w, l from public.player_points pp where pp.user_id = me;
  else
    select r.wins, r.losses into w, l from public.volleyball_rankings r where r.user_id = me;
  end if;
  return jsonb_build_object('status', 'done', 'counted', ok, 'coin', coin,
    'wins', coalesce(w, 0), 'losses', coalesce(l, 0), 'today', n, 'per_day', public._ai_match_const('per_day'));
end $$;
revoke all on function public.ai_match_finish(uuid, boolean) from public, anon;
grant execute on function public.ai_match_finish(uuid, boolean) to authenticated;

-- 058 ai_match_draw: 탱크 판 전용이었으므로 이제 아무 판도 받지 않는다 (지는 판을 무승부로 닫지 못하게). 무승부는 tank-finish 가 정한다
create or replace function public.ai_match_draw(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'use tank-finish';
end $$;
revoke all on function public.ai_match_draw(uuid) from public, anon, authenticated;
