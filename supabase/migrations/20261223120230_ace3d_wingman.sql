-- 해피에이스 3D: 2번기 · 특수 무기(다중 · 대함 · 로켓)가 생겨 임무가 빨리 끝날 수 있다 → 이긴 판의 최소 시간 40초 → 25초.
-- (← 20261223091817_ace3d.sql 의 ace3d_finish 그대로 + 그 한 줄)
create or replace function public.ace3d_finish(p_run uuid, p_won boolean, p_time int, p_kills int, p_base int, p_hp int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); ru public.ace3d_runs; m record; elapsed numeric; s int := 0; better boolean := false; got boolean := false; n int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into ru from public.ace3d_runs where id = p_run and user_id = me for update;
  if not found then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  select * into m from public._ace3d_missions() x where x.mission = ru.mission;
  if p_won is null or p_time is null or p_kills is null or p_base is null or p_hp is null
    or p_time not between 0 and m.lim or p_kills not between 0 and m.kills or p_base not between 0 and m.base_max or p_hp not between 0 and 100
    or p_base < p_kills * 500 or p_base > p_kills * m.top then raise exception 'bad result'; end if;
  -- 이긴 판: 목표를 다 격추했고 기체가 남아 있다 (적과 만나고 모두 떨어뜨리는 데 25초는 걸린다 — 2번기 · 특수 무기가 생겨 40초에서 낮췄다)
  if p_won and (p_base < m.base_min or p_kills < m.win_kills or p_hp < 1 or p_time < 25) then raise exception 'bad result'; end if;
  -- 서버가 잰 시간: 판에 쓴 시간보다 짧을 수 없다 (여유 3초). 멈춘 시간이 있어 길 수는 있다
  elapsed := extract(epoch from (now() - ru.started_at));
  if elapsed < p_time - 3 then raise exception 'too early'; end if;
  if elapsed > 21600 then raise exception 'too late'; end if;

  if p_won then s := public._ace3d_score(m.lim, ru.diff, p_time, p_base, p_hp); end if;
  update public.ace3d_runs set finished_at = now(), won = p_won, time = p_time, kills = p_kills, base = p_base, hp = p_hp, score = s where id = ru.id;
  if p_won then
    insert into public.ace3d_best as b (user_id, mission, score, diff) values (me, ru.mission, s, ru.diff)
      on conflict (user_id, mission) do update set score = excluded.score, diff = excluded.diff, achieved_at = now() where excluded.score > b.score;
    get diagnostics n = row_count;
    better := n > 0;
  end if;
  -- 해피코인: 60초 이상 싸우고 하나라도 격추한 판 (서버 시간 60초 · 간격 · 하루 한도는 _grant_sia_coin 안에서)
  if p_time >= 60 and p_kills >= 1 then got := public._grant_sia_coin(me, 'ace3d', 'run:' || ru.id::text); end if;
  return jsonb_build_object('score', s, 'newBest', better, 'gotCoin', got,
    'place', (select r.place from public.ace3d_ranking r where r.user_id = me), 'info', public._ace3d_json(me));
end $$;
revoke all on function public.ace3d_finish(uuid, boolean, int, int, int, int) from public, anon;
grant execute on function public.ace3d_finish(uuid, boolean, int, int, int, int) to authenticated;
