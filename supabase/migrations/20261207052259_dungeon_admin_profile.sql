-- 시아던전: 관리자 모드 판(199_dungeon_admin_mode.sql, dungeon_runs.admin)은 프로필 진행을 올리지 않는다.
-- 관리자 모드는 최대 레벨 · 엽전 무한으로 시작하므로, 그 판이 max_chapter · regions · 엔딩(normal_ending · true_ending · endings)을
-- 올리면 업적과 시아마을 기념물(던전 진행을 읽음)이 쉽게 열린다. 최고 점수 · 랭킹은 이미 dungeon-finish 가 best 0 으로 막는다.
-- 장마다 시아코인 · 판 수는 그대로 (199 설명과 같게). dungeon-finish 는 바뀌지 않는다 — SQL 이 dungeon_runs.admin 을 직접 읽는다.
-- 190_dungeon_fixes.sql 의 마지막 정의를 그대로 옮기고 위 두 곳만 바꿨다.

create or replace function public.dungeon_finish_verified(p_user uuid, p_run uuid, p_seq int, p_ticks int, p_state jsonb, p_save boolean,
  p_log text, p_cmds text, p_final boolean, p_result jsonb, p_resume jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._dungeon_const(); r public.dungeon_runs; sc int[]; pres boolean[]; users uuid[]; u uuid; i int; n int;
  v_ch int; v_cl int; v_best int; v_region text; v_path text[]; alone boolean; ending text; true_end boolean; won boolean;
  out jsonb := '[]'::jsonb; got int; pr public.dungeon_profiles; rk int; lo uuid; hi uuid; cls text; from_ch int; upto int;
  guest_in boolean; v_final boolean := coalesce(p_final, false); v_pace timestamptz;
begin
  select * into r from public.dungeon_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.host <> p_user then raise exception 'not host'; end if;
  if r.finished_at is not null then raise exception 'already finished'; end if;
  if r.mode = 'duo' and r.guest is null then raise exception 'no partner'; end if;
  if p_seq is null or p_seq <> r.seq then raise exception 'stale seq'; end if;
  if r.started_at < now() - make_interval(days => (k->>'maxDays')::int) then raise exception 'too late'; end if;
  if p_ticks is null or p_ticks < r.ticks or p_ticks > r.ticks + (k->>'chunkTicks')::int then raise exception 'bad result'; end if;
  -- 틱 없는 조각은 끝 조각만 (빈 조각으로 기록 · 줄을 채우지 않게)
  if p_ticks = r.ticks and not v_final then raise exception 'bad result'; end if;
  if p_ticks::numeric / 60 > extract(epoch from (now() - r.started_at)) + 60 then raise exception 'too fast'; end if;
  -- 이번 조각도: 장부(paced_at, 처음엔 시작 · 이어하기 시각)에서 이 조각의 놀이 시간만큼 앞으로 간 시각이 지금(+30초)을 넘으면 안 된다.
  -- 쉬던 시간은 10분까지만 모은다 (오래 열어 둔 판을 봇이 한꺼번에 보내지 않게). 끊겼다가 밀린 조각을 잇달아 보내는 것은 그 안이라 된다.
  v_pace := greatest(coalesce(r.paced_at, r.started_at), now() - interval '10 minutes')
            + make_interval(secs => (p_ticks - r.ticks)::double precision / 60 / 1.05);
  if v_pace > now() + interval '30 seconds' then raise exception 'too fast'; end if;
  if p_result is null or jsonb_typeof(p_result->'scores') <> 'array' or jsonb_typeof(p_result->'path') <> 'array' then raise exception 'bad result'; end if;
  select array_agg(least(greatest(v::int, 0), 2000000000) order by o) into sc from jsonb_array_elements_text(p_result->'scores') with ordinality t(v, o);
  if coalesce(array_length(sc, 1), 0) <> (case when r.mode = 'duo' then 2 else 1 end) then raise exception 'bad result'; end if;
  select array_agg(v = 'true' order by o) into pres from jsonb_array_elements_text(coalesce(p_result->'present', '[]'::jsonb)) with ordinality t(v, o);
  v_ch := least(greatest(coalesce((p_result->>'chapter')::int, 1), 1), (k->>'chapters')::int);
  v_cl := least(greatest(coalesce((p_result->>'cleared')::int, 0), 0), (k->>'chapters')::int);
  v_best := least(greatest(coalesce((p_result->>'best')::int, 0), 0), 2000000000);
  v_region := left(coalesce(p_result->>'region', ''), 20);
  select coalesce(array_agg(left(v, 20) order by o), '{}'::text[]) into v_path
    from (select v, o from jsonb_array_elements_text(p_result->'path') with ordinality t(v, o) limit 16) x;
  -- 이어한(dungeon_load) 둘이 판: 손님이 그 뒤 다시 들어왔을 때만 손님이 판에 있다
  guest_in := r.mode = 'duo' and r.guest is not null and (r.loaded_at is null or (r.joined_at is not null and r.joined_at >= r.loaded_at));
  alone := r.mode = 'duo' and (coalesce((p_result->>'alone')::boolean, false) or not guest_in);
  won := coalesce((p_result->>'won')::boolean, false);
  true_end := won and coalesce((p_result->>'trueEnd')::boolean, false);
  ending := left(coalesce(nullif(p_result->>'ending', ''), case when won then 'normal' else '' end), 20);
  from_ch := r.cleared;

  update public.dungeon_runs set seq = seq + 1, ticks = p_ticks, paced_at = v_pace, state = case when v_final then null else p_state end,
    save_state = case when v_final then null when p_save then p_state else save_state end,
    resume_state = case when v_final then null else coalesce(p_resume, resume_state) end,
    save_chapter = case when p_save and not v_final then v_ch else save_chapter end,
    save_region = case when p_save and not v_final then v_region else save_region end,
    saved_at = case when p_save and not v_final then now() else saved_at end,
    chapter = v_ch, cleared = greatest(cleared, v_cl),
    guest_cleared = case when guest_in and coalesce(pres[2], false) then greatest(guest_cleared, v_cl) else guest_cleared end,
    best = greatest(best, v_best), scores = sc, result = p_result, updated_at = now(), finished_at = case when v_final then now() end
  where id = r.id
  returning * into r;
  insert into public.dungeon_run_logs (run_id, seq, log, cmds) values (r.id, p_seq, left(coalesce(p_log, ''), 2000000), left(coalesce(p_cmds, ''), 200000))
    on conflict (run_id, seq) do nothing;

  users := case when r.mode = 'duo' then array[r.host, r.guest] else array[r.host] end;
  for i in 1..array_length(users, 1) loop
    u := users[i];
    pr := public._dungeon_profile(u);
    cls := case when i = 1 then r.host_class else r.guest_class end;
    got := 0;
    -- 판에 있는 사람만 (둘이 하기에서 나간 손님 · 이어하기 뒤 다시 안 들어온 손님은 받지 않는다 — guest_cleared)
    if i = 1 or (guest_in and coalesce(pres[i], false)) then
      upto := case when i = 1 then r.cleared else r.guest_cleared end;
      for n in 1..upto loop
        if not exists (select 1 from public.sia_coin_logs l where l.user_id = u and l.game = 'dungeon' and l.ref = 'run:' || r.id || ':' || n) then
          if public._grant_sia_coin(u, 'dungeon', 'run:' || r.id || ':' || n) then got := got + 1; end if;
        end if;
      end loop;
      if got = 0 then perform public._dungeon_pay_owed(u); end if;
      -- 관리자 모드 판(최대 레벨 · 엽전 무한)은 진행(깬 장 · 가 본 지역)을 올리지 않는다 — 업적 · 마을 기념물이 이걸 읽는다
      if not coalesce(r.admin, false) then
        update public.dungeon_profiles set max_chapter = greatest(max_chapter, v_cl),
          regions = (select coalesce(array_agg(distinct x order by x), '{}'::text[]) from unnest(regions || v_path) x where x <> '')
        where user_id = u;
      end if;
      if r.mode = 'solo' and v_best > pr.best_solo then
        update public.dungeon_profiles set best_solo = v_best, best_solo_chapter = v_ch, best_solo_class = cls, best_solo_at = now() where user_id = u;
      end if;
      if r.mode = 'duo' and not alone and v_best > pr.best_duo then
        update public.dungeon_profiles set best_duo = v_best where user_id = u;
      end if;
      -- 판 수 · 엔딩도 끝까지 판에 있던 사람만 (나간 손님에게 엔딩이 열리지 않게)
      if v_final then
        -- 관리자 모드 판은 판 수만 세고 엔딩은 열지 않는다
        update public.dungeon_profiles set plays = plays + 1,
          normal_ending = normal_ending or (won and not coalesce(r.admin, false)),
          true_ending = true_ending or (true_end and not coalesce(r.admin, false)),
          endings = case when won and not coalesce(r.admin, false) and ending <> '' and not (ending = any(endings)) then array_append(endings, ending) else endings end
        where user_id = u;
      end if;
    end if;
    rk := null;
    if r.mode = 'solo' then select place into rk from public.dungeon_solo_ranking where user_id = u; end if;
    out := out || jsonb_build_object('user', u, 'score', sc[i], 'coins', got,
      'best', (select case when r.mode = 'solo' then best_solo else best_duo end from public.dungeon_profiles where user_id = u), 'rank', rk,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = u), 0));
  end loop;
  if r.mode = 'duo' and not alone and v_best > 0 then
    lo := least(r.host, r.guest); hi := greatest(r.host, r.guest);
    insert into public.dungeon_duo_best as d (user_a, user_b, score, chapter, class_a, class_b, run_id, achieved_at)
      values (lo, hi, v_best, v_ch, case when lo = r.host then r.host_class else r.guest_class end, case when lo = r.host then r.guest_class else r.host_class end, r.id, now())
      on conflict (user_a, user_b) do update set score = excluded.score, chapter = excluded.chapter, class_a = excluded.class_a, class_b = excluded.class_b,
        run_id = excluded.run_id, achieved_at = excluded.achieved_at
      where excluded.score > d.score;
  end if;

  return jsonb_build_object('seq', p_seq + 1, 'final', v_final, 'saved', coalesce(p_save, false) and not v_final,
    'chapter', v_ch, 'cleared', r.cleared, 'newCleared', greatest(r.cleared - from_ch, 0), 'players', out,
    'duoRank', case when r.mode = 'duo' and not alone then (select place from public.dungeon_duo_ranking where user_a = least(r.host, r.guest) and user_b = greatest(r.host, r.guest)) end);
end $$;
-- 뷰를 읽으므로 뷰 다음에 권한을 정한다
revoke all on function public.dungeon_finish_verified(uuid, uuid, int, int, jsonb, boolean, text, text, boolean, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.dungeon_finish_verified(uuid, uuid, int, int, jsonb, boolean, text, text, boolean, jsonb, jsonb) to service_role;
