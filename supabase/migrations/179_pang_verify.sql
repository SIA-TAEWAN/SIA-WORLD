-- 179: 시아팡팡 판 끝을 서버가 다시 돌려 확인한다 (111 · 113 · 119 · 144 위에)
--
-- 전에는 pang_finish(p_run, p_won, p_score, p_swaps) 가 기기가 보낸 이김 · 점수를 그대로 받아
-- 아무나 직접 불러 300만 점 · 별 3개 · 200판 모두 열기 · 시아코인을 얻을 수 있었고, 판 시드도 기기가 골랐다.
-- 이제 (block-finish + 122_block.sql 과 같은 '끝에 다시 돌리기' 방식):
--   pang_start(p_stage) → { run, seed, lives, nextLife }   144 그대로 + 서버가 고른 시드 (재시도로 돌려주는 판도 새 시드)
--   pang_finish_verified(user, run, result, claimed, log) : Edge Function pang-finish 가
--       supabase/functions/_shared/pang (화면과 같은 엔진)으로 시드부터 바꾸기 기록을 끝까지 다시 돌려 얻은 결과만 받는다 (service_role 만).
--       → { stars, best, gotCoin, siaCoins, lives, nextLife, lifeBack, won, score, match }
--       'bad run' (없음 · 남의 판 · 끝난 판 · 3시간 지남 · 시드 없는 옛 판) · 'bad score' (결과 모양) · 'too fast'
--   pang_finish(...) 는 지운다 (기기가 점수를 정하던 길).
-- 별 · 최고 점수 · 깬 판 · 목숨 돌려받기 · 시아코인(끝낸 판마다 1개, 이기든 지든 — 지는 판도 이동을 다 쓴 판이다)은 113 과 같다.
-- 기기가 말한 결과(claimed)와 서버 결과가 다르면 서버 결과로 기록하고 match = false (화면은 서버 기록을 다시 읽는다).
-- 규칙 판본 _pang_rules() = supabase/functions/_shared/pang/verify.ts 의 PANG_RULES (games/pang/tests/sql.test.ts 가 비교).

alter table public.pang_runs add column if not exists seed bigint check (seed between 0 and 4294967295);
alter table public.pang_runs add column if not exists log jsonb;
alter table public.pang_runs add column if not exists claim_ok boolean;

create or replace function public._pang_rules() returns int language sql immutable as $$
  select 1
$$;
revoke all on function public._pang_rules() from public, anon, authenticated;

create or replace function public.pang_start(p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.pang_profiles; rid uuid; sd bigint; lv record; adm boolean; left_ int; at timestamptz; nxt int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_stage is null or p_stage < 1 or p_stage > public._pang_last() or not exists (select 1 from public._pang_stages where stage = p_stage) then raise exception 'bad stage'; end if;
  r := public._pang_row(me);
  adm := public._pang_is_admin(me);
  if not adm and p_stage > public._pang_open(r.stars) then raise exception 'locked stage'; end if;
  -- _pang_refill 이 pang_profiles 줄을 잠근다 → 같은 사람의 시작은 한 번에 하나씩 (아래 재시도 확인도 그 뒤)
  select * into lv from public._pang_refill(me);
  left_ := lv.o_lives; nxt := lv.o_next;
  -- (119) 시간초과로 받지 못한 시작을 다시 누른 것: 2분 안에 시작한, 끝나지 않은 같은 스테이지 판을 돌려준다 (목숨은 그대로).
  -- 시드는 새로 고른다: 같은 시드를 주면 판을 보고 나갔다 2분 안에 다시 시작해 같은 판을 공짜로 거듭 볼 수 있다.
  -- (옛 시드로 아직 두고 있던 기기는 끝낼 때 다시 돌리기가 맞지 않아 거절된다. 2분 창은 처음 시작한 때부터라 늘어나지 않는다)
  select pr.id into rid from public.pang_runs pr
    where pr.user_id = me and pr.stage = p_stage and pr.finished_at is null and pr.seed is not null and pr.started_at > now() - interval '2 minutes'
    order by pr.started_at desc limit 1;
  if rid is not null then
    sd := floor(random() * 4294967296)::bigint;
    update public.pang_runs set seed = sd where id = rid;
    return jsonb_build_object('run', rid, 'seed', sd, 'lives', left_, 'nextLife', nxt);
  end if;
  if not adm then
    if left_ < 1 then raise exception 'no lives'; end if;
    select lives_at into at from public.pang_profiles where user_id = me;
    left_ := left_ - 1;
    update public.pang_profiles set lives = left_, lives_at = coalesce(at, now()) where user_id = me;
    if at is null then nxt := (public._pang_lives_const()->>'regenSec')::int; end if;
  end if;
  delete from public.pang_runs where user_id = me and started_at < now() - interval '1 day';
  sd := floor(random() * 4294967296)::bigint;
  insert into public.pang_runs (user_id, stage, seed) values (me, p_stage, sd) returning pang_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'lives', left_, 'nextLife', nxt);
end $$;
revoke all on function public.pang_start(int) from public, anon;
grant execute on function public.pang_start(int) to authenticated;

-- 기기가 결과를 정하던 함수: 지운다 (옛 탭은 실패하고, 새 버전 알림으로 새로 고친다)
drop function if exists public.pang_finish(uuid, boolean, int, int);

create or replace function public.pang_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed jsonb, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := p_user; ru public.pang_runs; st public._pang_stages; r public.pang_profiles;
  k jsonb := public._pang_const(); got boolean; n int := 0; cnt int := 0; total int := 0; key text;
  newstars jsonb; newbest jsonb; prev int; back boolean := false; lv record; mx int := (public._pang_lives_const()->>'max')::int;
  v_won boolean; sc int; sw int; ok boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'bad run'; end if;
  select * into ru from public.pang_runs where id = p_run and user_id = me for update;
  if ru.id is null or ru.finished_at is not null or ru.seed is null or ru.started_at < now() - interval '3 hours' then raise exception 'bad run'; end if;
  select * into st from public._pang_stages where stage = ru.stage;
  if jsonb_typeof(p_result->'won') is distinct from 'boolean' or jsonb_typeof(p_result->'score') is distinct from 'number'
    or jsonb_typeof(p_result->'swaps') is distinct from 'number' or (p_result->>'stage')::int is distinct from ru.stage then
    raise exception 'bad score';
  end if;
  v_won := (p_result->>'won')::boolean; sc := (p_result->>'score')::int; sw := (p_result->>'swaps')::int;
  if sc < 0 or sc > (k->>'maxScore')::int or sw < 1 then raise exception 'bad score'; end if;
  if extract(epoch from (now() - ru.started_at)) < sw * (k->>'secPerSwap')::numeric then raise exception 'too fast'; end if;
  ok := p_claimed is not null and (p_claimed->>'won')::boolean is not distinct from v_won and (p_claimed->>'score')::int is not distinct from sc;
  n := case when not v_won then 0 when sc >= st.star3 then 3 when sc >= st.star2 then 2 else 1 end;
  update public.pang_runs set finished_at = now(), won = v_won, score = sc, swaps = sw, log = p_log, claim_ok = ok where id = ru.id;

  r := public._pang_row(me);
  select * into lv from public._pang_refill(me);   -- 행을 잠근다
  select * into r from public.pang_profiles where user_id = me for update;
  key := ru.stage::text;
  newstars := r.stars; newbest := r.best;
  if n > 0 then
    prev := coalesce((r.stars->>key)::int, 0);
    back := prev = 0;
    if n > prev then newstars := jsonb_set(r.stars, array[key], to_jsonb(n)); end if;
    if sc > coalesce((r.best->>key)::int, 0) then newbest := jsonb_set(r.best, array[key], to_jsonb(sc)); end if;
  end if;
  select coalesce(sum(value::int), 0), count(*) into total, cnt from jsonb_each_text(newstars);
  update public.pang_profiles set
    stars = newstars, best = newbest,
    stars_at = case when total > r.total_stars then now() else stars_at end,
    total_stars = total, cleared = cnt, plays = plays + 1, updated_at = now(),
    lives = case when back then least(mx, lives + 1) else lives end,
    lives_at = case when back and lives + 1 >= mx then null else lives_at end
  where user_id = me;
  select * into lv from public._pang_refill(me);
  got := public._grant_sia_coin(me, 'pang', 'run:' || ru.id::text);
  return jsonb_build_object('stars', coalesce((newstars->>key)::int, 0), 'best', coalesce((newbest->>key)::int, 0), 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'lives', lv.o_lives, 'nextLife', lv.o_next, 'lifeBack', back, 'won', v_won, 'score', sc, 'match', ok);
end $$;
revoke all on function public.pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) to service_role;
