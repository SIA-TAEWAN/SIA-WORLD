-- 시아피구 연승전: 이긴 경기의 답만 못 받았을 때(통신 끊김 · 시간초과) 다시 보내면 '이미 기록한 경기'로 연승이 끝나던 것.
-- 서버는 이미 이긴 것으로 적고 다음 경기도 열어 두었으므로, 다시 온 같은 요청에는 그 다음 경기를 돌려준다 (기록 · 코인은 한 번만).
-- 20261223112415_dodge_fun.sql 의 정의에서 '바뀐 곳' 만 다르다.

create or replace function public.dodge_streak_finish(p_run uuid, p_won boolean, p_stats jsonb, p_out text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); k jsonb := public._dodge_const(); r public.dodge_profiles; ru public.dodge_runs; s public.dodge_streaks;
  reason text; again boolean := false; age numeric; got boolean := false; nxt jsonb; o text[] := coalesce(p_out, '{}'::text[]); nb boolean := false; ended boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._dodge_row(me);
  select * into r from public.dodge_profiles where user_id = me for update;   -- 같은 사람의 끝은 하나씩
  select * into ru from public.dodge_runs where id = p_run and user_id = me for update;
  if ru.id is null or ru.streak is null then raise exception 'no run'; end if;
  select * into s from public.dodge_streaks where id = ru.streak and user_id = me for update;
  if s.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null or s.ended_at is not null or s.run is distinct from ru.id then
    reason := 'done';
    -- 바뀐 곳: 이긴 경기를 기록했는데 답만 못 받아 다시 온 요청 → 이미 열어 둔 다음 경기를 그대로 돌려준다 (다시 기록하지 않는다)
    if p_won and ru.won and ru.finished_at is not null and s.ended_at is null then
      select jsonb_build_object('run', n.id, 'seed', n.seed, 'level', n.level, 'stage', n.stage, 'n', s.wins + 1) into nxt
        from public.dodge_runs n
        where n.id = s.run and n.finished_at is null
          and not exists (select 1 from public.dodge_runs x where x.streak = s.id and x.id <> ru.id and x.finished_at > ru.finished_at);
      if nxt is not null then
        again := true;
        reason := null;
        nb := s.wins = r.streak_best and r.streak_at = ru.finished_at;
        got := exists (select 1 from public.sia_coin_logs where user_id = me and game = 'dodge' and ref = 'run:' || ru.id::text);
      end if;
    end if;
  else
    age := extract(epoch from (now() - ru.started_at));
    if p_won is null or not public._dodge_stats_ok(p_stats) then reason := 'bad stats';
    elsif age > (k->>'maxHours')::int * 3600 then reason := 'too old';
    elsif p_won and age < (k->>'minWinSec')::int then reason := 'too fast';
    -- 탈락 명단: 내 팀 선수만 · 겹치지 않게 · 빠진 채 시작한 선수는 그대로 탈락 · 이겼다면 많아야 3명 (4명이면 진 경기)
    elsif p_won and (array_position(o, null) is not null or coalesce(array_length(o, 1), 0) > 3
        or (select count(distinct x) from unnest(o) x) <> coalesce(array_length(o, 1), 0)
        or not (o <@ s.team) or not (s.out <@ o)) then reason := 'bad stats';
    end if;
  end if;

  if again then
    null;   -- 바뀐 곳: 앞의 요청이 이미 기록했다
  elsif reason is null then
    update public.dodge_runs set finished_at = now(), won = p_won, stats = p_stats where id = ru.id;
    if p_won then
      -- 맨 앞(가장 오래 빠져 있던) 한 명이 돌아온다
      update public.dodge_streaks set wins = wins + 1, out = coalesce(o[2:], '{}'::text[]) where id = s.id;
      nb := s.wins + 1 > r.streak_best;
      if nb then
        update public.dodge_profiles set streak_best = s.wins + 1, streak_at = now(), updated_at = now() where user_id = me;
      end if;
    else
      update public.dodge_streaks set ended_at = now() where id = s.id;
    end if;
    -- 리그와 같은 규칙: 끝낸 경기 1개 (ref 'run:<id>' — 시간 · 간격 · 하루 한도는 _grant_sia_coin 이 본다)
    got := public._grant_sia_coin(me, 'dodge', 'run:' || ru.id::text);
    if p_won then nxt := public._dodge_streak_next(s.id); end if;
  elsif reason <> 'done' then
    -- 기록하지 않은 판: 닫고 연승전도 끝낸다
    update public.dodge_runs set finished_at = now(), won = false, stats = p_stats where id = ru.id;
    update public.dodge_streaks set ended_at = now() where id = s.id;
  end if;

  select * into r from public.dodge_profiles where user_id = me;
  select * into s from public.dodge_streaks where id = s.id;
  ended := s.ended_at is not null;
  return jsonb_build_object('recorded', reason is null, 'reason', reason, 'won', coalesce(p_won, false) and reason is null,
    'ended', ended, 'wins', s.wins, 'best', r.streak_best, 'newBest', nb, 'out', to_jsonb(s.out), 'next', nxt,
    'gotCoin', got, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'streakRank', (select place from public.dodge_ranking where user_id = me and mode = 'streak'),
    'uniforms', to_jsonb(public._dodge_uniforms(me)));
end $$;
revoke all on function public.dodge_streak_finish(uuid, boolean, jsonb, text[]) from public, anon;
grant execute on function public.dodge_streak_finish(uuid, boolean, jsonb, text[]) to authenticated;
