-- 125: 11-30 전체검사 반영
--   1. card_finish_verified (112) — 보통 판에서 숨은 4막(어둑시니)에 쓰러져도 3막까지 깼으면 클리어로 센다
--      (영웅 클리어 +1 · 다음 숙련 단계 · 고양이 조건). 규칙 결과는 같아서 RULES_VERSION 은 그대로.
--   2. apply_round_result (119) — 맞고 나가리(뻑 보너스 없음, deltas 모두 0)도 한 판으로 시아코인.

-- ---------- 1. 카드배틀 클리어 ----------
create or replace function public.card_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_log jsonb) returns jsonb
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
  -- 125: 숨은 4막에서 쓰러져도 3막까지 깼으면 클리어 (정예 3마리↑ 로 3막을 깨면 일반 엔딩 없이 4막으로 간다)
  if rn.mode = 'normal' and v_over and (v_ending is not null or v_acts >= 3) then
    cleared := true;
    insert into public.card_heroes as h (user_id, hero, mastery, best, clears)
      values (p_user, rn.hero, least(rn.mastery + 1, public._card_const('mastery_open')), rn.mastery, 1)
    on conflict (user_id, hero) do update set
      clears = h.clears + 1,
      mastery = greatest(h.mastery, least(rn.mastery + 1, public._card_const('mastery_open'))),
      best = greatest(h.best, rn.mastery),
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

  if v_over then update public.card_runs set status = 'over', finished_at = now() where id = rn.id; end if;
  return jsonb_build_object('result', jsonb_build_object(
    'mode', rn.mode, 'acts', v_acts, 'floors', v_floors, 'over', v_over, 'cleared', cleared,
    'newCoins', new_coins, 'coins', (select c.coins from public.card_runs c where c.id = rn.id),
    'mastery', coalesce(hero_lv, 0), 'daily', v_daily, 'endless', v_endless));
end $$;
revoke all on function public.card_finish_verified(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.card_finish_verified(uuid, uuid, jsonb, jsonb) to service_role;

-- ---------- 2. 판 정산 ----------
create or replace function public.apply_round_result(p_room uuid, p_round int, p_deltas jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; s public.room_seats; d bigint; cur text; bal bigint; applied bigint; n int; played boolean;
  pool boolean; short numeric := 0; won numeric := 0;
begin
  select * into rm from public.game_rooms where id = p_room for update;
  if not found then return false; end if;
  insert into public.game_results (room_id, round_no, game, deltas) values (p_room, p_round, rm.game, p_deltas)
  on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  cur := case when rm.game = 'matgo' then 'nyang' else 'chips' end;
  pool := rm.game in ('poker', 'holdem');
  -- 취소된 판(아무 돈도 오가지 않음)은 코인을 주지 않는다
  select exists (select 1 from jsonb_each_text(coalesce(p_deltas, '{}'::jsonb)) x where x.value::numeric <> 0) into played;
  -- (118) 블랙잭은 건 자리만 deltas 에 있다: 모두 무승부여도 한 판
  -- 125: 맞고는 판이 끝나야만 정산되므로 deltas 가 모두 0인 나가리도 한 판
  if rm.game = 'matgo' and not played then
    played := exists (select 1 from jsonb_object_keys(coalesce(p_deltas, '{}'::jsonb)));
  end if;
  if rm.game = 'blackjack' and not played then
    played := exists (select 1 from jsonb_object_keys(coalesce(p_deltas, '{}'::jsonb)));
  end if;
  -- (119) 포커·홀덤: 팟을 똑같이 나눈 판도 한 판. 취소된 판은 참가자 2명 미만이라 deltas 키가 1개 이하
  if pool and not played then
    played := (select count(*) from jsonb_object_keys(coalesce(p_deltas, '{}'::jsonb))) >= 2;
  end if;

  -- (118) 포커·홀덤: 진 사람 잔액이 모자란 만큼 이긴 몫을 덜 준다 (칩이 생기지 않게)
  if pool then
    for s in select * from public.room_seats where room_id = p_room and user_id is not null order by user_id loop
      d := coalesce((p_deltas ->> s.seat_no::text)::bigint, 0);
      if d >= 0 then continue; end if;
      perform public._ensure_wallet(s.user_id);
      select chips into bal from public.wallets where user_id = s.user_id for update;
      if -d > greatest(bal, 0) then short := short + (-d - greatest(bal, 0)); end if;
    end loop;
    -- (119) 덜 대상은 사람 자리의 이긴 몫만 (AI 몫은 지갑에 들어가지 않는다)
    select coalesce(sum(greatest(coalesce((p_deltas ->> rs.seat_no::text)::numeric, 0), 0)), 0) into won
      from public.room_seats rs where rs.room_id = p_room and rs.user_id is not null;
  end if;

  for s in select * from public.room_seats where room_id = p_room and user_id is not null loop
    if played and rm.game <> 'roulette' and not s.left_game and p_deltas ? s.seat_no::text then
      perform public._grant_sia_coin(s.user_id, rm.game, p_room || ':' || p_round);
    end if;
    d := coalesce((p_deltas ->> s.seat_no::text)::bigint, 0);
    if pool and short > 0 and won > 0 and d > 0 then
      d := d - least(d, ceil(short * d / won)::bigint);
    end if;
    if d = 0 then continue; end if;
    perform public._ensure_wallet(s.user_id);
    select case when cur = 'nyang' then nyang else chips end into bal from public.wallets where user_id = s.user_id for update;
    applied := greatest(d, -bal);
    if cur = 'nyang' then update public.wallets set nyang = nyang + applied where user_id = s.user_id;
    else update public.wallets set chips = chips + applied where user_id = s.user_id; end if;
    insert into public.wallet_logs (user_id, currency, amount, reason, game_id)
    values (s.user_id, cur, applied, 'game', rm.game || ':' || p_room || ':' || p_round);
  end loop;
  return true;
end $$;
revoke all on function public.apply_round_result(uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.apply_round_result(uuid, int, jsonb) to service_role;
