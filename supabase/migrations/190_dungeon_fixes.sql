-- 190 시아던전 검사 고친 것 (176_dungeon.sql · 189_require_open.sql 위에)
--
-- 1. 그만뒀다 이어하기가 이어하기보다 낫던 것: dungeon_load 가 저장 지점(save_state)을 그대로 돌려줘서 그 뒤 쓴 이어하기 · 0 이 된 점수 ·
--    '이어하기 없이 깸' 보너스가 되살아났다. 이제 dungeon-finish 가 조각마다 이어하기 상태(resume_state =
--    _shared/dungeon/server.ts resumeState(저장 지점, 지금 상태): 남은 이어하기는 적은 쪽 · 쓴 수는 많은 쪽 · 저장 뒤 이어하기 한 사람 점수 0)를
--    만들어 넘기고(p_resume), dungeon_load 는 그것을 돌려준다. 규칙은 TS 에만 — SQL 은 저장만.
--    저장 지점이 아직 없는 판(1장 처음)도 판 처음 상태를 기준으로 resume_state 가 있다.
-- 2. 이어한 둘이 판에 손님이 다시 안 들어왔는데 손님도 시아코인 · 둘이 최고 · 팀 랭킹을 받던 것: dungeon_load 가 loaded_at · loaded_seq 를 적고,
--    손님은 joined_at >= loaded_at 일 때만 판에 있는 것으로 친다 (아니면 방장 혼자 = alone 처럼 시아코인만).
--    이어한 뒤 방장이 조각을 보낸 다음에야 처음 들어오는 손님은 'started' (없는 동안 깬 장을 받지 않게 — 손님 기기도 그 판에 끼어들 수 없다).
-- 3. 틱 없는 조각을 끝없이 받던 것: 끝 조각이 아니면 'bad result' (명령 수 한도는 Edge Function 의 replayChunk).
-- 4. 속도 확인을 모아 쓸 수 있던 것 (판 시작부터만 셈): 이번 조각 틱 / 60 ≤ 앞 조각을 저장한 뒤 지난 초 × 1.05 + 30 도 본다.
-- 5. 손님이 방장이 시작한 뒤(seq 0) 다른 직업으로 다시 join 해서 직업을 바꾸던 것: 'same class' (같은 직업 다시 join 은 그대로 됨).
-- 6. 조각 한도 54,000 → 36,000틱 (기기 자르기 36,000 → 24,000, server.ts SERVER) — 둘이 하기 조각이 Edge Function CPU 한도에 가깝던 것.
-- 7. 손님이 나간 둘이 판의 답에 혼자 랭킹 순위(rank)가 끼던 것: 둘이 판은 rank = null.
-- 상점 · 갈림길 입구도 저장 지점 (server.ts isSavePoint) — dungeon_state 의 saved / savedDuo 에 at (저장 지점의 phase: intro · shop · route).
-- 규칙 버전 3 → 4 (보스 2단계 알림 · 상자 물건 한도 · 저장 지점이 바뀜): 안 끝난 예전 판은 dungeon_state 가 닫고 staleSave 를 한 번 켠다.

-- ---------- 상수 ----------

create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 4, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;

-- ---------- 표 ----------

alter table public.dungeon_runs add column if not exists resume_state jsonb;
alter table public.dungeon_runs add column if not exists loaded_at timestamptz;
alter table public.dungeon_runs add column if not exists loaded_seq int;
-- 놀이 시간 장부: 지금까지 받은 틱이 다 놀아졌다고 볼 수 있는 시각 (조각마다 틱/60초씩 앞으로). 쉬던 시간은 10분까지만 모아 둔다
alter table public.dungeon_runs add column if not exists paced_at timestamptz;

-- 끝난 판은 이어하기 상태를 두지 않는다 (판을 닫는 곳이 여럿 — 새 판 · 규칙 바뀜 · 끝 조각)
create or replace function public._dungeon_runs_drop_resume() returns trigger language plpgsql set search_path = public as $$
begin
  if new.finished_at is not null then new.resume_state := null; end if;
  return new;
end $$;
revoke all on function public._dungeon_runs_drop_resume() from public, anon, authenticated;
drop trigger if exists dungeon_runs_drop_resume on public.dungeon_runs;
create trigger dungeon_runs_drop_resume before update on public.dungeon_runs
  for each row execute function public._dungeon_runs_drop_resume();

-- ---------- 화면이 부르는 것 ----------

-- dungeon_state: 176 그대로 + saved / savedDuo 에 at (저장 지점이 장 시작 · 상점 · 갈림길)
create or replace function public.dungeon_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.dungeon_profiles; rk int; sv jsonb; duo jsonb; stale boolean; v_days int := (public._dungeon_const()->>'maxDays')::int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  pr := public._dungeon_profile(me);
  perform public._dungeon_drop_stale(me);
  select stale_save into stale from public.dungeon_profiles where user_id = me;
  if stale then update public.dungeon_profiles set stale_save = false where user_id = me; end if;
  select place into rk from public.dungeon_solo_ranking where user_id = me;
  select jsonb_build_object('run', r.id, 'cls', r.host_class, 'chapter', coalesce(r.save_chapter, 1), 'region', coalesce(r.save_region, 'rat'),
      'at', coalesce(r.save_state->>'phase', 'intro'), 'best', r.best, 'savedAt', coalesce(r.saved_at, r.started_at))
    into sv from public.dungeon_runs r
    where r.host = me and r.mode = 'solo' and r.finished_at is null and r.seq > 0 and r.started_at > now() - make_interval(days => v_days)
    order by r.updated_at desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('run', r.id, 'host', r.host = me,
      'partner', case when r.host = me then r.guest else r.host end,
      'partnerNick', (select nickname from public.profiles where id = case when r.host = me then r.guest else r.host end),
      'myClass', case when r.host = me then r.host_class else r.guest_class end,
      'partnerClass', case when r.host = me then r.guest_class else r.host_class end,
      'chapter', coalesce(r.save_chapter, 1), 'region', coalesce(r.save_region, 'rat'), 'at', coalesce(r.save_state->>'phase', 'intro'),
      'best', r.best, 'savedAt', coalesce(r.saved_at, r.started_at))
      order by r.updated_at desc), '[]'::jsonb)
    into duo from public.dungeon_runs r
    where (r.host = me or r.guest = me) and r.mode = 'duo' and r.guest is not null and r.finished_at is null and r.seq > 0
      and r.started_at > now() - make_interval(days => v_days)
      and not public._dungeon_save_alone(r.save_state);
  return jsonb_build_object(
    'bestSolo', pr.best_solo, 'bestSoloChapter', pr.best_solo_chapter, 'bestSoloClass', pr.best_solo_class, 'bestDuo', pr.best_duo,
    'maxChapter', pr.max_chapter, 'regions', to_jsonb(pr.regions), 'normalEnding', pr.normal_ending, 'trueEnding', pr.true_ending,
    'endings', to_jsonb(pr.endings), 'plays', pr.plays, 'soloRank', rk,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'isAdmin', coalesce((select is_admin from public.profiles where id = me), false),
    'rules', (public._dungeon_const()->>'rules')::int, 'saved', sv, 'savedDuo', duo, 'staleSave', coalesce(stale, false));
end $$;
revoke all on function public.dungeon_state() from public, anon;
grant execute on function public.dungeon_state() to authenticated;

-- dungeon_join: 189 그대로 (맨 앞 _require_open) + 이미 들어온 손님이 다른 직업으로 다시 join 하면 거절 · 이어한 뒤 늦게 들어오면 거절
create or replace function public.dungeon_join(p_run uuid, p_class text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dungeon_runs; k int := (public._dungeon_const()->>'rules')::int;
begin
  perform public._require_open('dungeon');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into r from public.dungeon_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.mode <> 'duo' then raise exception 'not duo'; end if;
  if r.host = me then raise exception 'own run'; end if;
  if r.finished_at is not null then raise exception 'started'; end if;
  if r.rules <> k then raise exception 'old rules'; end if;
  if not public._dungeon_class_ok(p_class) then raise exception 'bad class'; end if;
  perform public._dungeon_profile(me);
  if r.seq > 0 then
    -- 이어하는 둘이 판: 그 판의 손님만, 그때 직업 그대로
    if r.guest is distinct from me then raise exception 'full'; end if;
    if p_class <> r.guest_class then raise exception 'same class'; end if;
    -- 저장 지점에서 손님이 이미 나간 판 (방장이 혼자 계속): 손님은 들어와도 놀 수 없다
    if public._dungeon_save_alone(r.save_state) then raise exception 'started'; end if;
    -- 이어하기(dungeon_load) 뒤 아직 안 들어왔는데 방장이 벌써 조각을 보냄: 늦음 (그 사이 깬 장은 손님 몫이 아님)
    if r.loaded_at is not null and (r.joined_at is null or r.joined_at < r.loaded_at) and r.seq > coalesce(r.loaded_seq, r.seq) then
      raise exception 'started';
    end if;
    perform public._dungeon_pay_owed(me);
    update public.dungeon_runs set joined_at = now() where id = r.id returning * into r;
    return public._dungeon_run_json(r, r.state);
  end if;
  if r.guest is not null and r.guest <> me then raise exception 'full'; end if;
  -- 이미 들어온 손님의 다시 join (시작 신호를 다시 받음): 같은 직업만 — 방장이 시작한 판의 직업을 바꾸지 않게
  if r.guest = me and r.guest_class is not null and p_class <> r.guest_class then raise exception 'same class'; end if;
  if r.started_at < now() - interval '2 hours' then raise exception 'started'; end if;
  if p_class = r.host_class then raise exception 'same class'; end if;
  -- 같은 두 사람의 다른 안 끝난 둘이 판(저장)은 닫는다 (짝마다 하나)
  update public.dungeon_runs set finished_at = now(), state = null, save_state = null,
    result = coalesce(result, '{}'::jsonb) || '{"closed": "new run"}'::jsonb
  where id <> r.id and mode = 'duo' and finished_at is null
    and ((host = r.host and guest = me) or (host = me and guest = r.host));
  perform public._dungeon_pay_owed(me);
  update public.dungeon_runs set guest = me, guest_class = p_class, joined_at = now() where id = r.id returning * into r;
  return public._dungeon_run_json(r, null);
end $$;
revoke all on function public.dungeon_join(uuid, text) from public, anon;
grant execute on function public.dungeon_join(uuid, text) to authenticated;

-- dungeon_load: 189 그대로 (맨 앞 _require_open) + 저장 지점 대신 이어하기 상태(resume_state) · loaded_at
create or replace function public.dungeon_load(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dungeon_runs; k jsonb := public._dungeon_const();
begin
  perform public._require_open('dungeon');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into r from public.dungeon_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.host <> me then raise exception 'not host'; end if;
  if r.finished_at is not null then raise exception 'already finished'; end if;
  -- 규칙이 바뀐 판: 거절만 (닫기는 dungeon_state 의 _dungeon_drop_stale 이 — raise 는 이 함수의 변경을 되돌리므로)
  if r.rules <> (k->>'rules')::int then raise exception 'old rules'; end if;
  if r.started_at < now() - make_interval(days => (k->>'maxDays')::int) then raise exception 'too late'; end if;
  perform public._dungeon_pay_owed(me);
  -- 이어하기 상태(저장 지점 + 그 뒤 쓴 이어하기)로 되돌리고 seq 를 둘 올린다 (다른 탭 · 예전 기기가 보내던 조각은 이제 'stale seq').
  -- + 1 이 아니라 + 2: 예전 탭이 'stale seq, 서버 seq = 내 seq + 1' 을 '답만 잃은 내 묶음' 으로 잘못 알지 않게 (ChunkSender)
  -- loaded_at: 둘이 판은 이 뒤에 손님이 다시 join 해야 손님 몫을 준다
  update public.dungeon_runs set state = coalesce(resume_state, save_state), seq = seq + 2, chapter = coalesce(save_chapter, 1),
    loaded_at = now(), loaded_seq = seq + 2, paced_at = now(), updated_at = now()
    where id = r.id returning * into r;
  return public._dungeon_run_json(r, r.state);
end $$;
revoke all on function public.dungeon_load(uuid) from public, anon;
grant execute on function public.dungeon_load(uuid) to authenticated;

-- ---------- 기록 (dungeon-finish 만) ----------

drop function if exists public.dungeon_finish_verified(uuid, uuid, int, int, jsonb, boolean, text, text, boolean, jsonb);

-- 176 그대로 + p_resume (이어하기 상태) · 틱 없는 조각 거절 · 앞 조각 뒤 지난 시간 확인 · 이어한 둘이 판의 손님은 다시 join 했을 때만 ·
-- 둘이 판의 rank = null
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
      update public.dungeon_profiles set max_chapter = greatest(max_chapter, v_cl),
        regions = (select coalesce(array_agg(distinct x order by x), '{}'::text[]) from unnest(regions || v_path) x where x <> '')
      where user_id = u;
      if r.mode = 'solo' and v_best > pr.best_solo then
        update public.dungeon_profiles set best_solo = v_best, best_solo_chapter = v_ch, best_solo_class = cls, best_solo_at = now() where user_id = u;
      end if;
      if r.mode = 'duo' and not alone and v_best > pr.best_duo then
        update public.dungeon_profiles set best_duo = v_best where user_id = u;
      end if;
      -- 판 수 · 엔딩도 끝까지 판에 있던 사람만 (나간 손님에게 엔딩이 열리지 않게)
      if v_final then
        update public.dungeon_profiles set plays = plays + 1,
          normal_ending = normal_ending or won, true_ending = true_ending or true_end,
          endings = case when won and ending <> '' and not (ending = any(endings)) then array_append(endings, ending) else endings end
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
