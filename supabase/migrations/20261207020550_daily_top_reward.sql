-- 오늘의 도전 1위 보상 (로비 알림 — shared/daily-top.js)
--
-- 하루(한국 시간)가 끝나면 오늘의 도전 게임(_daily_games())마다 그날 최종 1위에게 시아코인 50개.
--   · 1위 = daily_scores 그날 점수가 가장 큰 사람, 같으면 먼저 기록한 사람(best_at), 그래도 같으면 user_id (daily_ranking 의 줄 순서와 같다).
--     관리자는 보상에서 뺀다 (관리자 모드 · 시험 판) — 관리자가 순위 1위면 그다음 사람이 받는다.
--   · 정산과 기록이 겹치지 않게 (게임, 날) 마다 pg_advisory_xact_lock 으로 한 줄로 세운다
--   · pg_cron 'sia-daily-top' 이 매일 00:10 KST (15:10 UTC) 에 _daily_top_settle_due() → 어제(와 혹시 빠진 사흘 전까지)를 정산
--   · daily_top_rewards (game, day) 기본 키: 같은 날 같은 게임은 한 번만 준다 (cron 이 두 번 돌아도, 손으로 다시 불러도)
--   · 코인은 wallets.sia_coins 에 바로 더한다 (sia_coin_logs 에 넣지 않는다: '게임 한 판' 기록으로 세지 않게)
--   · 정산이 끝난 (게임, 날) 에는 _daily_record 가 더 이상 기록하지 않는다 (자정을 넘겨 끝난 어제 판이 1위를 바꾸지 않게) →
--     결과 { late: true } (화면은 '정산이 끝나 기록되지 않았어요')
--   · 받은 사람은 로비에서 daily_top_notices() 로 한 번 본다 (돌려준 줄은 seen_at 을 적어 다음에는 안 나온다)
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _daily_record(uuid, text, bigint, jsonb, text, date)  ← 082_daily.sql

create table if not exists public.daily_top_rewards (
  game text not null,
  day date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  score bigint not null,
  coins int not null,
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (game, day)
);
create index if not exists daily_top_rewards_unseen_idx on public.daily_top_rewards (user_id) where seen_at is null;
alter table public.daily_top_rewards enable row level security;
revoke all on public.daily_top_rewards from anon, authenticated;

-- 1위 보상 시아코인 (shared/daily-top.js 의 DAILY_TOP_COINS 와 같다)
create or replace function public._daily_top_coins() returns int
language sql immutable as $$ select 50 $$;
revoke all on function public._daily_top_coins() from public, anon, authenticated;

-- 082 그대로 + 정산이 끝난 (게임, 날) 이면 기록하지 않고 late 를 돌려준다
create or replace function public._daily_record(
  p_user uuid, p_game text, p_score bigint, p_detail jsonb, p_ref text, p_day date default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d date := coalesce(p_day, public._daily_day());
  old_score bigint;
  improved boolean;
begin
  if p_user is null then raise exception 'need login'; end if;
  if not (p_game = any (public._daily_games())) then raise exception 'bad game'; end if;
  if p_score is null then raise exception 'bad result'; end if;
  if d < public._daily_day() - 1 or d > public._daily_day() then raise exception 'bad day'; end if;

  -- 그날 정산(_daily_top_settle)과 겹치지 않게 (게임, 날) 마다 한 줄로 세운다
  perform pg_advisory_xact_lock(hashtext('daily-top:' || p_game || ':' || d::text));
  select score into old_score from public.daily_scores
    where game = p_game and day = d and user_id = p_user;
  if exists (select 1 from public.daily_top_rewards where game = p_game and day = d) then
    -- best = 순위에 실제로 있는 기록 (없으면 null)
    return jsonb_build_object('day', to_char(d, 'YYYY-MM-DD'), 'improved', false, 'late', true,
      'best', old_score, 'first', old_score is null);
  end if;

  -- 60일 넘은 기록은 가끔 지운다 (순위는 30일까지만 읽음)
  if random() < 0.01 then
    delete from public.daily_scores where day < public._daily_day() - 60;
  end if;

  -- 한 문장으로 넣거나 고친다 (같은 사람 첫 기록이 동시에 두 번 와도 겹치지 않게)
  insert into public.daily_scores as t (game, day, user_id, score, detail, run_ref)
    values (p_game, d, p_user, p_score, coalesce(p_detail, '{}'::jsonb), p_ref)
  on conflict (game, day, user_id) do update set
    plays = t.plays + 1,
    score = greatest(t.score, excluded.score),
    detail = case when excluded.score > t.score then excluded.detail else t.detail end,
    run_ref = case when excluded.score > t.score then excluded.run_ref else t.run_ref end,
    best_at = case when excluded.score > t.score then now() else t.best_at end;
  improved := old_score is null or p_score > old_score;
  return jsonb_build_object('day', to_char(d, 'YYYY-MM-DD'), 'improved', improved,
    'best', greatest(p_score, coalesce(old_score, p_score)), 'first', old_score is null);
end;
$$;
revoke all on function public._daily_record(uuid, text, bigint, jsonb, text, date) from public, anon, authenticated;

-- 그날 1위 정산 (오늘 이전의 날만) → 이번에 준 수
create or replace function public._daily_top_settle(p_day date) returns int
language plpgsql security definer set search_path = public as $$
declare g text; top record; n int; given int := 0; coins int := public._daily_top_coins();
begin
  -- 이 기능을 넣은 날(2026-12-07)부터의 날만
  if p_day is null or p_day >= public._daily_day() or p_day < date '2026-12-07' then return 0; end if;
  foreach g in array public._daily_games() loop
    -- _daily_record 와 같은 잠금: 정산하는 동안 그날 기록이 바뀌지 않게
    perform pg_advisory_xact_lock(hashtext('daily-top:' || g || ':' || p_day::text));
    if exists (select 1 from public.daily_top_rewards where game = g and day = p_day) then continue; end if;
    -- 관리자는 빼고 (관리자 모드 · 시험 판이 보상을 가져가지 않게)
    select s.user_id, s.score into top from public.daily_scores s join public.profiles p on p.id = s.user_id
      where s.game = g and s.day = p_day and not coalesce(p.is_admin, false)
      order by s.score desc, s.best_at asc, s.user_id limit 1;
    if top.user_id is null then continue; end if;
    insert into public.daily_top_rewards (game, day, user_id, score, coins) values (g, p_day, top.user_id, top.score, coins)
    on conflict (game, day) do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      perform public._ensure_wallet(top.user_id);
      update public.wallets set sia_coins = sia_coins + coins where user_id = top.user_id;
      given := given + 1;
    end if;
  end loop;
  return given;
end $$;
revoke all on function public._daily_top_settle(date) from public, anon, authenticated;

-- cron: 어제까지 사흘 (한 번 빠져도 다음 날 채운다. 그보다 오래된 날은 _daily_record 도 기록을 받지 않는다)
create or replace function public._daily_top_settle_due() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; i int;
begin
  for i in reverse 3..1 loop
    n := n + public._daily_top_settle(public._daily_day() - i);
  end loop;
  return n;
end $$;
revoke all on function public._daily_top_settle_due() from public, anon, authenticated;

-- 같은 이름이면 새 일정으로 바뀐다
select cron.schedule('sia-daily-top', '10 15 * * *', 'select public._daily_top_settle_due()');

-- 로비: 아직 안 본 1위 보상 → [{ game, day, coins, score }] (돌려준 줄은 본 것으로 적는다)
create or replace function public.daily_top_notices() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); out jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  with seen as (
    update public.daily_top_rewards set seen_at = now()
    where user_id = me and seen_at is null and day >= public._daily_day() - 14
    returning game, day, coins, score
  )
  select coalesce(jsonb_agg(jsonb_build_object('game', game, 'day', to_char(day, 'YYYY-MM-DD'), 'coins', coins, 'score', score)
    order by day desc, game), '[]'::jsonb) into out from seen;
  return out;
end $$;
revoke all on function public.daily_top_notices() from public, anon;
grant execute on function public.daily_top_notices() to authenticated;
