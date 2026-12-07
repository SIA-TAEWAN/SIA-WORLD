-- 12-07 검사: 카드배틀 숙련 랭킹(card_mastery_ranking, 20261206002023) 동점 순서 '그 단계를 처음 깬 때'가 틀리던 것.
--   뷰는 status = 'over' 인 판만 봤는데, 128 은 3막을 넘긴 업로드(숨은 4막 시작 포함)에서 클리어를 센다 →
--   4막을 하는 중이거나 버린 판은 빠져 영웅 줄을 고친 시각(나중 클리어마다 늦어진다)으로, 4막에서 죽은 판은 죽은 시각으로 잡혔다.
--   고침: card_heroes.best_at = best 가 올라간(클리어를 센) 시각을 card_finish_verified 가 직접 적고, 뷰는 그것을 쓴다.
--   card_finish_verified 는 128 의 마지막 정의 그대로 + best_at 한 줄 (규칙 결과는 같아서 RULES_VERSION 은 그대로).

alter table public.card_heroes add column if not exists best_at timestamptz;

-- 예전 줄 채우기: 그 영웅 · 그 단계의 보통 판 중 3막을 넘긴 판의 가장 이른 마지막 업로드 시각과 영웅 줄 고친 시각 중 이른 것
-- (둘 다 실제로 처음 깬 때보다 늦지 않다 — 정확한 시각은 남아 있지 않다)
update public.card_heroes h set best_at = least(
    (select min(r.updated_at) from public.card_runs r
      where r.user_id = h.user_id and r.hero = h.hero and r.mode = 'normal' and r.acts >= 3 and r.mastery = h.best),
    h.updated_at)
where h.best >= 0 and h.best_at is null;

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

  if v_over then update public.card_runs set status = 'over', finished_at = now() where id = rn.id; end if;
  return jsonb_build_object('result', jsonb_build_object(
    'mode', rn.mode, 'acts', v_acts, 'floors', v_floors, 'over', v_over, 'cleared', cleared,
    'newCoins', new_coins, 'coins', (select c.coins from public.card_runs c where c.id = rn.id),
    'mastery', coalesce(hero_lv, 0), 'daily', v_daily, 'endless', v_endless));
end $$;
revoke all on function public.card_finish_verified(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.card_finish_verified(uuid, uuid, jsonb, jsonb) to service_role;

-- 이전 뷰가 쓰던 판 색인은 더 쓰지 않는다
drop index if exists public.card_runs_clear_idx;

-- 숙련 랭킹: 열 · 권한은 20261206002023 그대로, '처음 깬 때' = 최고 단계 영웅들의 best_at 중 가장 이른 것
create or replace view public.card_mastery_ranking as
  with per as (
    select h.user_id,
      max(h.best) as top,
      sum(h.clears)::int as clears,
      max(h.updated_at) as touched
    from public.card_heroes h
    where h.best >= 0
    group by h.user_id
  ), ranked as (
    select per.user_id, per.top, per.clears,
      (select count(*) from public.card_heroes h2 where h2.user_id = per.user_id and h2.best = per.top)::int as heroes,
      (select h3.hero from public.card_heroes h3 where h3.user_id = per.user_id and h3.best = per.top
         order by h3.clears desc, h3.hero limit 1) as hero,
      coalesce((select min(h4.best_at) from public.card_heroes h4 where h4.user_id = per.user_id and h4.best = per.top),
        per.touched) as achieved_at
    from per
  )
  select k.user_id, p.nickname, k.top as best_mastery, k.heroes, k.clears, k.hero, k.achieved_at,
    (row_number() over (order by k.top desc, k.heroes desc, k.clears desc, k.achieved_at asc, k.user_id))::int as place,
    (count(*) over ())::int as total
  from ranked k join public.profiles p on p.id = k.user_id
  where not coalesce(p.is_admin, false);
revoke all on public.card_mastery_ranking from anon, authenticated;
grant select on public.card_mastery_ranking to anon, authenticated;
