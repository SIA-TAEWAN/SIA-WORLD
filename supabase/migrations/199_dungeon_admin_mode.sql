-- 시아던전 관리자 모드: 관리자가 혼자 하기에서 고르면 최고 레벨 + 금화 무한으로 시작하는 판.
-- 판에 admin 표시만 둔다 — 처음 상태는 dungeon-finish 와 기기가 newRunState(seed, 직업, admin) 로 똑같이 만든다.
-- 최고 점수 · 랭킹은 남기지 않는다 (dungeon-finish 가 best 를 0 으로 보낸다).
alter table public.dungeon_runs add column if not exists admin boolean not null default false;

create or replace function public._dungeon_run_json(r public.dungeon_runs, p_state jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object('run', r.id, 'seed', r.seed, 'mode', r.mode, 'rules', r.rules, 'seq', r.seq, 'chapter', coalesce(r.save_chapter, 1),
    'state', p_state, 'admin', r.admin,
    'players', case when r.guest_class is null then jsonb_build_array(jsonb_build_object('cls', r.host_class))
      else jsonb_build_array(jsonb_build_object('cls', r.host_class), jsonb_build_object('cls', r.guest_class)) end)
$$;
revoke all on function public._dungeon_run_json(public.dungeon_runs, jsonb) from public, anon, authenticated;

-- dungeon_start: 189_require_open.sql 그대로 + p_admin (관리자 · 혼자 하기만)
drop function if exists public.dungeon_start(text, text);
create or replace function public.dungeon_start(p_class text, p_mode text default 'solo', p_admin boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dungeon_runs; adm boolean := coalesce(p_admin, false);
begin
  perform public._require_open('dungeon');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('solo', 'duo') then raise exception 'bad mode'; end if;
  if not public._dungeon_class_ok(p_class) then raise exception 'bad class'; end if;
  if adm and (p_mode <> 'solo' or not exists (select 1 from public.profiles where id = me and is_admin)) then raise exception 'not admin'; end if;
  perform public._dungeon_profile(me);
  -- 오래된 기록 조각 · 시작만 하고 손님이 안 온 둘이 판 정리, 저장은 한 사람에 하나 (새 혼자 판이면 예전 혼자 판을 닫는다)
  delete from public.dungeon_run_logs l using public.dungeon_runs r2 where l.run_id = r2.id and r2.host = me and l.created_at < now() - interval '14 days';
  delete from public.dungeon_runs where host = me and finished_at is null and seq = 0 and started_at < now() - interval '2 days';
  if p_mode = 'solo' then
    update public.dungeon_runs set finished_at = now(), state = null, save_state = null,
      result = coalesce(result, '{}'::jsonb) || '{"closed": "new run"}'::jsonb
    where host = me and mode = 'solo' and finished_at is null;
  end if;
  perform public._dungeon_pay_owed(me);
  insert into public.dungeon_runs (host, mode, seed, host_class, rules, admin)
    values (me, p_mode, floor(random() * 2147483647)::int, p_class, (public._dungeon_const()->>'rules')::int, adm)
    returning * into r;
  return public._dungeon_run_json(r, null);
end $$;
revoke all on function public.dungeon_start(text, text, boolean) from public, anon;
grant execute on function public.dungeon_start(text, text, boolean) to authenticated;
