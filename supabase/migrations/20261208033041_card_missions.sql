-- 시아카드배틀 하루 미션 (하루 미션 틀: 20261207085547_puzzle_missions_cleanup.sql 의 game_missions · _mission_add · mission_today).
--   미션 표는 supabase/functions/_shared/card/missions.ts (missionConst(MISSIONS) = _mission_const('card') — 그 줄은 공용 마이그레이션이 넣는다).
--   카드배틀은 한 판을 막마다 여러 번 올리므로, card-finish 는 '기록한 곳까지의 판 전체' 누계 통계를 p_stats 로 넘기고
--   여기서 지난번 누계(card_runs.mission_stats, 새 열)를 빼서 늘어난 만큼만 _mission_add('card') 에 더한다.
--   (이 파일 전에 시작해 이미 올린 판은 mission_stats 가 비어 있어, 첫 업로드에서 그때까지를 한 번에 센다)
--
-- 다시 정의하는 함수 (이전 최신 정의):
--   card_finish_verified — 20261207073854_card_mastery_best_at.sql 그대로 + 인자 p_stats jsonb default null + 하루 미션 + 결과에 missions.
--     옛 4인자 함수는 지운다 (배포 중 옛 Edge Function 이 이름 붙인 4개 인자로 부르면 새 함수가 받는다: p_stats 는 null → 미션은 세지 않음)

alter table public.card_runs add column if not exists mission_stats jsonb;

drop function if exists public.card_finish_verified(uuid, uuid, jsonb, jsonb);
create or replace function public.card_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_log jsonb, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  rn public.card_runs;
  v_rules int; v_len int; v_acts int; v_floors int; v_elites int; v_bosses int; v_hp int; v_over boolean; v_dead boolean; v_ending text;
  new_coins int := 0;
  v_daily jsonb;
  v_score bigint;
  v_endless jsonb;
  old_best int;
  hero_lv int;
  cleared boolean := false;
  -- 하루 미션
  k jsonb; key text; ma bigint; mb bigint; v_seen jsonb; v_delta jsonb; v_mis jsonb;
begin
  if p_user is null or p_run is null or p_result is null or jsonb_typeof(p_result) <> 'object'
    or p_log is null or jsonb_typeof(p_log) <> 'array' then raise exception 'bad result'; end if;
  begin
    v_rules := (p_result ->> 'rules')::int;
    v_len := (p_result ->> 'logLen')::int;
    v_acts := (p_result ->> 'acts')::int;
    v_floors := (p_result ->> 'floors')::int;
    v_elites := (p_result ->> 'elites')::int;
    v_bosses := (p_result ->> 'bosses')::int;
    v_hp := (p_result ->> 'hp')::int;
    v_over := (p_result ->> 'over')::boolean;
    v_dead := coalesce((p_result ->> 'dead')::boolean, false);
    v_ending := nullif(p_result ->> 'ending', '');
  exception when others then raise exception 'bad result';
  end;
  if v_rules is distinct from public._card_const('rules') then raise exception 'old rules'; end if;
  if v_len is null or v_acts is null or v_floors is null or v_elites is null or v_bosses is null or v_hp is null or v_over is null
    or v_len <> jsonb_array_length(p_log) or v_len > public._card_const('max_log')
    or v_acts < 0 or v_floors < 0 or v_elites < 0 or v_bosses < 0 or v_hp < 0 or v_acts <> v_bosses or v_elites > v_floors
    or (v_ending is not null and v_ending not in ('normal', 'true')) or (v_ending is not null and (not v_over or v_dead))
  then raise exception 'bad result'; end if;

  -- 잠금 순서는 언제나 지갑 → 판 (card_start 와 같게)
  if exists (select 1 from public.profiles where id = p_user) then
    perform public._ensure_wallet(p_user);
    perform 1 from public.wallets where user_id = p_user for update;
  end if;
  select * into rn from public.card_runs where id = p_run for update;
  if not found or rn.user_id <> p_user then raise exception 'no run'; end if;
  if rn.status <> 'active' then raise exception 'already finished'; end if;
  if v_ending is not null and rn.mode = 'endless' then raise exception 'bad result'; end if;
  -- 예전 기록(늦게 도착한 앞 막 업로드)은 받지 않는다. 같은 길이(아직 진행 중)는 바뀐 것이 없다
  if v_len < rn.log_len or (v_len = rn.log_len and not v_over) then raise exception 'stale'; end if;
  if v_acts < rn.acts or v_floors < rn.floors then raise exception 'bad result'; end if;
  -- 앞부분이 이미 기록한 입력과 같아야 한다
  if rn.log_len > 0 and (select jsonb_agg(e order by i) from jsonb_array_elements(p_log) with ordinality t(e, i) where i <= rn.log_len) is distinct from rn.log then
    raise exception 'bad log';
  end if;

  update public.card_runs set log = p_log, log_len = v_len, acts = v_acts, floors = v_floors, elites = v_elites, hp = v_hp,
    ending = v_ending, dead = v_dead, updated_at = now() where id = rn.id;

  -- 시아코인: 깬 막마다 1 (오늘의 도전 없음). 같은 막은 ref 가 같아 한 번만 · 15초·하루 한도는 _grant_sia_coin 안에서.
  -- 이 판을 먼저, 그다음 다른 판에서 못 받은 막 (판이 끝났어도 — 다음 업로드·다음 판 시작 때 받는다, _card_pay_owed)
  new_coins := public._card_pay_owed(p_user, rn.id);

  -- 보통 판 클리어: 그 영웅 클리어 +1, 다음 숙련 단계 열림 (최대 mastery_open)
  -- 128: 3막을 처음 넘긴 업로드에서 한 번 센다 — 일반 엔딩(판 끝)이든 숨은 4막 시작이든.
  --      (125 는 판이 끝나야 셌기에, 4막에 들어간 뒤 판을 버리면 클리어가 빠졌다) 이미 3막을 넘긴 판(rn.acts >= 3)은 다시 세지 않는다
  if rn.mode = 'normal' and v_acts >= 3 and rn.acts < 3 then
    cleared := true;
    insert into public.card_heroes as h (user_id, hero, mastery, best, clears, best_at)
      values (p_user, rn.hero, least(rn.mastery + 1, public._card_const('mastery_open')), rn.mastery, 1, now())
    on conflict (user_id, hero) do update set
      clears = h.clears + 1,
      mastery = greatest(h.mastery, least(rn.mastery + 1, public._card_const('mastery_open'))),
      best = greatest(h.best, rn.mastery),
      -- 숙련 랭킹 동점 순서: 깬 최고 단계가 올라간 때만 시각을 바꾼다
      best_at = case when rn.mastery > h.best then now() else h.best_at end,
      updated_at = now();
  end if;
  select h.mastery into hero_lv from public.card_heroes h where h.user_id = p_user and h.hero = rn.hero;

  -- 끝없는 모드: 올라간 칸 최고 기록 (막마다 · 판 끝)
  if rn.mode = 'endless' and v_floors > 0 then
    select e.best_floors into old_best from public.card_endless e where e.user_id = p_user for update;
    if old_best is null or v_floors > old_best then
      insert into public.card_endless (user_id, best_floors, acts, hero, achieved_at) values (p_user, v_floors, v_acts, rn.hero, now())
      on conflict (user_id) do update set best_floors = excluded.best_floors, acts = excluded.acts, hero = excluded.hero, achieved_at = excluded.achieved_at;
    end if;
    v_endless := jsonb_build_object('floors', v_floors, 'best', greatest(v_floors, coalesce(old_best, 0)), 'improved', old_best is null or v_floors > old_best);
  end if;

  -- 오늘의 도전: 판이 끝나면 점수 (그날 첫 판만, 그제보다 오래된 판은 넣지 않는다)
  if rn.mode = 'daily' and v_over then
    v_score := v_floors * public._card_const('score_floor') + v_elites * public._card_const('score_elite')
      + v_bosses * public._card_const('score_boss') + greatest(v_hp, 0);
    update public.card_runs set score = v_score where id = rn.id;
    if rn.first_of_day and rn.day >= public._daily_day() - 1 and rn.day <= public._daily_day() then
      v_daily := public._daily_record(p_user, 'card', v_score,
        jsonb_build_object('floors', v_floors, 'elites', v_elites, 'bosses', v_bosses, 'hp', v_hp, 'hero', rn.hero, 'ending', v_ending),
        rn.id::text, rn.day) || jsonb_build_object('recorded', true, 'score', v_score);
    else
      v_daily := jsonb_build_object('day', to_char(rn.day, 'YYYY-MM-DD'), 'recorded', false, 'score', v_score);
    end if;
  end if;

  -- 하루 미션: 확인된 업로드마다 (보통 · 끝없는 · 오늘의 도전 모두). p_stats = 기록한 곳까지의 판 전체 누계 (card-finish 가 다시 돌리며 센다).
  -- 지난번 누계(card_runs.mission_stats)를 빼서 늘어난 만큼만 더한다 (max 통계는 그대로 — 큰 값만 남는다).
  -- p_stats 가 없으면(옛 Edge Function) · 미션 표가 아직 없으면 세지 않는다 (missions = null)
  k := public._mission_const('card');
  if k is not null and jsonb_typeof(p_stats) = 'object' then
    v_seen := '{}'::jsonb; v_delta := '{}'::jsonb;
    for key in select jsonb_array_elements_text(k->'stats') loop
      mb := case when jsonb_typeof(p_stats->key) = 'number' then least(greatest(0, floor((p_stats->>key)::numeric)), 1000000000)::bigint else 0 end;
      ma := case when jsonb_typeof(rn.mission_stats->key) = 'number' then (rn.mission_stats->>key)::bigint else 0 end;
      v_seen := v_seen || jsonb_build_object(key, greatest(ma, mb));
      v_delta := v_delta || jsonb_build_object(key, case when k->'max' ? key then mb else greatest(0, mb - ma) end);
    end loop;
    v_mis := public._mission_add('card', p_user, v_delta);
    update public.card_runs set mission_stats = v_seen where id = rn.id;
  end if;

  if v_over then update public.card_runs set status = 'over', finished_at = now() where id = rn.id; end if;
  return jsonb_build_object('result', jsonb_build_object(
    'mode', rn.mode, 'acts', v_acts, 'floors', v_floors, 'over', v_over, 'cleared', cleared,
    'newCoins', new_coins, 'coins', (select c.coins from public.card_runs c where c.id = rn.id),
    'mastery', coalesce(hero_lv, 0), 'daily', v_daily, 'endless', v_endless, 'missions', v_mis));
end $$;
revoke all on function public.card_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.card_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) to service_role;
