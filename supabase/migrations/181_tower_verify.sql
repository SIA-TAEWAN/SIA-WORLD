-- 181: 시아의탑 — 층마다 서버가 다시 돌려 보고 저장한다 (기기가 보낸 진행 JSON 을 믿지 않는다)
--   예전(104 · 106 · 107): tower_save(p_data, p_cleared) 가 기기가 보낸 레벨·엽전·층을 범위만 보고 저장 → RPC 만 불러도 몇 초 만에
--   100층 · 레벨 99 · 층마다 시아코인을 받을 수 있었다.
--   이제 (루트 CLAUDE.md '다시 돌리기' 방식, 시아던전 장처럼 한 층 = 한 조각):
--   - tower_begin(p_floor)  층 하나를 시작: 판 번호 · 서버가 고른 씨앗 · 그때의 진행(run_data = 판 처음 상태)을 적고 돌려준다.
--                           p_floor 는 '지금 층' 말고 고를 수 있는 것만 (1층 다시 · 체크포인트로 돌아가기 · 다 오른 뒤 체크포인트/100층).
--   - Edge Function tower-finish 가 입력 기록을 같은 규칙(supabase/functions/_shared/tower)으로 다시 돌린 뒤
--     tower_finish_verified(service_role 만)로 진행 · 최고 층 · 레벨 · 처음 깬 층 시아코인을 저장하고, 층이 끝났으면 다음 판을 연다.
--   - tower_save 는 없앤다 (기기가 진행을 직접 쓰는 길을 막는다). tower_state · tower_set_look · tower_ranking 은 그대로.
--   이미 저장된 진행은 그대로 첫 판의 처음 상태가 된다.
-- 최신 정의: tower_state 106 · tower_set_look 107 · _tower_look_price 175 · tower_ranking 132 (모두 그대로 둔다)

-- ---------- 1. 판 칸 ----------
alter table public.tower_profiles
  add column if not exists run_no bigint not null default 0,
  add column if not exists run_seed bigint,
  add column if not exists run_data jsonb,
  add column if not exists run_at timestamptz,
  add column if not exists run_open boolean not null default false;

-- 규칙 판본 (supabase/functions/_shared/tower/replay.ts 의 TOWER_RULES 와 같이 올린다)
create or replace function public._tower_rules() returns int language sql immutable as $$ select 1 $$;
revoke all on function public._tower_rules() from public, anon, authenticated;

-- ---------- 2. 옛 저장 막기 ----------
drop function if exists public.tower_save(jsonb, int);

-- ---------- 3. 층 시작 ----------
create or replace function public.tower_begin(p_floor int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.tower_profiles; d jsonb; fresh boolean; cur int; cp int; f int; seed bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._tower_row(me);
  perform public._ensure_wallet(me);
  select * into r from public.tower_profiles where user_id = me for update;
  if r.look is null then raise exception 'no look'; end if;
  d := case when jsonb_typeof(r.data) = 'object' then r.data else '{}'::jsonb end;
  -- 층 배치 씨앗 (계정마다 하나): 처음이면 서버가 정한다 (기기 · tower-finish 가 같은 처음 진행을 만들게)
  if not public._tower_int_ok(d, 'seed', 0, 2147483647) then
    d := d || jsonb_build_object('seed', floor(random() * 2147483647)::bigint);
  end if;
  fresh := not public._tower_int_ok(d, 'level', 1, 99);
  cur := case when public._tower_int_ok(d, 'floor', 1, 100) then (d->>'floor')::int else 1 end;
  cp := case when public._tower_int_ok(d, 'checkpoint', 1, 91) then (d->>'checkpoint')::int else 1 end;
  f := coalesce(p_floor, cur);
  if fresh then
    if f <> 1 then raise exception 'bad floor'; end if;
  elsif f = cur then
    null;
  elsif r.best_floor >= 100 and f between 1 and 91 and (f - 1) % 10 = 0 then
    -- 다 오른 뒤: 고른 체크포인트부터 (progress.ts climbAgain)
    d := jsonb_set(jsonb_set(d, '{floor}', to_jsonb(f)), '{checkpoint}', to_jsonb(f));
  elsif r.best_floor >= 100 and f = 100 then
    d := jsonb_set(jsonb_set(d, '{floor}', '100'::jsonb), '{checkpoint}', '91'::jsonb);
  elsif f = 1 or f = cp then
    -- 1층부터 다시 · 체크포인트로 돌아가기
    d := jsonb_set(d, '{floor}', to_jsonb(f));
  else
    raise exception 'bad floor';
  end if;
  seed := floor(random() * 2147483647)::bigint;
  update public.tower_profiles set data = d, run_no = run_no + 1, run_seed = seed, run_data = d, run_at = now(), run_open = true
  where user_id = me returning * into r;
  return jsonb_build_object('runNo', r.run_no, 'seed', seed, 'rules', public._tower_rules(), 'data', d,
    'bestFloor', r.best_floor, 'siaCoins', public._tower_sia(me));
end $$;
revoke all on function public.tower_begin(int) from public, anon;
grant execute on function public.tower_begin(int) to authenticated;

-- ---------- 4. 다시 돌려 본 결과 저장 (tower-finish 만) ----------
-- p_end: clear (층을 깼다) · dead (쓰러졌다) · save (층 안 — 메뉴·상점에서 바꾼 것). p_data = 서버가 다시 돌려 나온 진행
create or replace function public.tower_finish_verified(p_user uuid, p_run bigint, p_end text, p_ticks int, p_data jsonb, p_cleared int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.tower_profiles; best int; got boolean := false; miss int; saved_at timestamptz; seed bigint; nxt jsonb := null;
begin
  select * into r from public.tower_profiles where user_id = p_user for update;
  if not found then raise exception 'no run'; end if;
  if not r.run_open or r.run_no <> p_run then raise exception 'stale run'; end if;
  if p_end not in ('clear', 'dead', 'save') or p_ticks is null or p_ticks < 0 then raise exception 'bad result'; end if;
  -- 실제 시간보다 빨리 돈 기록은 안 된다 (멈춤 · 메뉴는 시간만 더 든다. 기기 화면은 1/60초씩만 돌린다)
  if clock_timestamp() < r.run_at + make_interval(secs => p_ticks / 60.0 * 0.95 - 2) then raise exception 'too fast'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or length(p_data::text) > 32768
    or not public._tower_int_ok(p_data, 'level', 1, 99)
    or not public._tower_int_ok(p_data, 'exp', 0, 1e12)
    or not public._tower_int_ok(p_data, 'coins', 0, 1e12)
    or not public._tower_int_ok(p_data, 'floor', 1, 100)
    or not public._tower_int_ok(p_data, 'checkpoint', 1, 91)
    or not public._tower_int_ok(p_data, 'best', 0, 100) then
    raise exception 'bad result';
  end if;
  if (p_end = 'clear') <> (p_cleared is not null) or (p_cleared is not null and (p_cleared < 1 or p_cleared > 100 or p_cleared > r.best_floor + 1)) then
    raise exception 'bad result';
  end if;
  best := greatest(r.best_floor, coalesce(p_cleared, 0));

  update public.tower_profiles set
    data = p_data,
    level = (p_data->>'level')::int,
    best_floor = best,
    best_at = case when best > r.best_floor then now() else best_at end,
    updated_at = now()
  where user_id = p_user
  returning updated_at into saved_at;
  -- 층이 끝났으면 다음 판을 연다 (다음 층 · 쓰러진 층 처음부터 — 기기는 이 씨앗으로 바로 이어 오른다)
  if p_end in ('clear', 'dead') then
    seed := floor(random() * 2147483647)::bigint;
    update public.tower_profiles set run_no = run_no + 1, run_seed = seed, run_data = p_data, run_at = now(), run_open = true
    where user_id = p_user returning run_no into p_run;
    nxt := jsonb_build_object('runNo', p_run, 'seed', seed);
  end if;
  -- 시아코인: 층마다 평생 한 번 (107 그대로 — 15초 간격 · 하루 한도로 못 받은 층은 다음 저장 때 하나씩)
  if p_cleared is not null then
    got := public._grant_sia_coin(p_user, 'tower', 'floor:' || p_cleared::text);
  end if;
  if not got and best > 0 then
    select f into miss from generate_series(1, best) f
    where not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'tower' and l.ref = 'floor:' || f::text)
    order by f limit 1;
    if miss is not null then got := public._grant_sia_coin(p_user, 'tower', 'floor:' || miss::text); end if;
  end if;
  return jsonb_build_object('bestFloor', best, 'gotCoin', got, 'siaCoins', public._tower_sia(p_user), 'data', p_data, 'run', nxt,
    'savedAt', floor(extract(epoch from saved_at) * 1000)::bigint);
end $$;
revoke all on function public.tower_finish_verified(uuid, bigint, text, int, jsonb, int) from public, anon, authenticated;
grant execute on function public.tower_finish_verified(uuid, bigint, text, int, jsonb, int) to service_role;
