-- 해피에이스 3D 시나리오 모드 (2026-12-23 주인): 임무 3개 → 6개, 앞 임무를 끝내야 다음 임무가 열린다.
-- 임무 표는 games/ace3d/src/rules.ts 의 MISSION 과 같다 (tests/rules.test.ts). 확인: scripts/pg-ace3d.ts

-- 세 번째 임무의 내용이 바뀌었다 (함대 + 에이스 → 함대만): 그 임무의 옛 최고 기록은 지운다 (게임을 열기 전이라 관리자 시험 기록뿐)
delete from public.ace3d_best where mission >= 2;
delete from public.ace3d_runs where mission >= 2;

alter table public.ace3d_runs drop constraint if exists ace3d_runs_mission_check;
alter table public.ace3d_runs add constraint ace3d_runs_mission_check check (mission between 0 and 5);
alter table public.ace3d_best drop constraint if exists ace3d_best_mission_check;
alter table public.ace3d_best add constraint ace3d_best_mission_check check (mission between 0 and 5);

-- win_kills = 이기려면 격추해야 하는 수, top = 한 대의 가장 높은 점수
create or replace function public._ace3d_missions() returns table (mission int, lim int, kills int, base_min int, base_max int, win_kills int, top int)
language sql immutable as $$
  values (0, 300, 9, 4500, 4500, 9, 500), (1, 240, 7, 4800, 6300, 4, 1200), (2, 300, 7, 4000, 5500, 4, 1000),
         (3, 330, 9, 5600, 6600, 7, 1200), (4, 420, 10, 8000, 8000, 10, 1000), (5, 360, 7, 5000, 6000, 5, 3000)
$$;
revoke all on function public._ace3d_missions() from public, anon, authenticated;

-- all = 모든 임무가 열려 있다 (관리자)
create or replace function public._ace3d_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'best', coalesce((select jsonb_object_agg(b.mission, b.score) from public.ace3d_best b where b.user_id = p_user), '{}'::jsonb),
    'siaCoins', coalesce((select w.sia_coins from public.wallets w where w.user_id = p_user), 0),
    'all', coalesce((select p.is_admin from public.profiles p where p.id = p_user), false))
$$;
revoke all on function public._ace3d_json(uuid) from public, anon, authenticated;

-- (← 20261223091817_ace3d.sql + 임무 범위 0~5 · 잠금)
create or replace function public.ace3d_start(p_mission int, p_diff int) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid;
begin
  perform public._require_open('ace3d');
  if me is null then raise exception 'need login'; end if;
  -- 같은 사람의 시작은 한 번에 하나씩 (열린 판 하나)
  -- no key update: 끝내기(ace3d_finish)가 기록 · 코인 줄을 넣으며 profiles 에 거는 FK 잠금과 부딪치지 않게 (교착 방지)
  perform 1 from public.profiles where id = me for no key update;
  if not found then raise exception 'need login'; end if;
  if p_mission is null or p_mission not between 0 and 5 or p_diff is null or p_diff not between 0 and 2 then raise exception 'bad mission'; end if;
  -- 시나리오: 앞 임무를 끝낸 사람만 (관리자는 모두 열려 있다)
  if p_mission > 0 and not exists (select 1 from public.ace3d_best b where b.user_id = me and b.mission = p_mission - 1)
     and not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'locked mission'; end if;
  -- 끝내지 않은 판은 버리고, 오래된 판은 지운다
  delete from public.ace3d_runs where user_id = me and (finished_at is null or finished_at < now() - interval '30 days');
  insert into public.ace3d_runs (user_id, mission, diff) values (me, p_mission, p_diff) returning id into rid;
  return rid;
end $$;
revoke all on function public.ace3d_start(int, int) from public, anon;
grant execute on function public.ace3d_start(int, int) to authenticated;
