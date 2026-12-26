-- 문의 · 신고 글은 1년 보관 · 캐릭터를 지워도 차단은 남는다 (2026-12-27 주인)
--
-- 1. 문의 · 신고 (support_tickets): 마지막으로 무슨 일이 있었던 때(쓴 때, 답이 달렸으면 답한 때)부터 365일이 지나면 지운다.
--    열린 글도 같다 (답하지 않은 채 1년이 지난 글).
--      _support_cleanup(일 = 365) → 지운 줄 수. 30일보다 짧게는 지우지 않는다. 매일 05:20 KST 에 cron 'sia-support-cleanup' 이 부른다
-- 2. 차단 (user_blocks): '차단당한 사람' 칸이 캐릭터(profiles)가 아니라 로그인(auth.users)을 가리킨다.
--    그 사람이 캐릭터를 지우고 같은 로그인으로 새 캐릭터를 만들어도 차단이 이어진다 (캐릭터 삭제가 차단을 벗어나는 길이 되지 않게).
--    차단한 사람이 캐릭터를 지우면 그 사람의 차단 목록은 전처럼 함께 지워진다.
--      _delete_character   20261217070123_character_delete.sql 그대로 + 7 에서 user_blocks 를 뺀다 ('바뀐 곳')
--      my_blocks           20261225090732_support_block.sql 그대로 + 캐릭터가 없는 사람은 '(지운 캐릭터)' 로 보인다
--                          (목록에서 사라지면 100명 한도만 차지하고 풀 수도 없다. 괄호는 닉네임에 쓸 수 없는 글자라 남의 이름과 겹치지 않는다)
--    신고 글의 대상 칸은 전과 같다: 캐릭터를 지우면 비워진다.
-- 확인: scripts/pg-support.ts, scripts/pg-character-delete.ts

-- ---------- 1. 문의 · 신고 1년 보관 ----------

create or replace function public._support_cleanup(p_days int default 365) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.support_tickets
   where greatest(created_at, coalesce(replied_at, created_at)) < now() - make_interval(days => greatest(coalesce(p_days, 365), 30));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._support_cleanup(int) from public, anon, authenticated;

-- 같은 이름이면 새 일정으로 바뀐다
select cron.schedule('sia-support-cleanup', '20 20 * * *', 'select public._support_cleanup(365)');

-- ---------- 2. 차단은 로그인을 따라간다 ----------

alter table public.user_blocks drop constraint if exists user_blocks_blocked_fkey;
alter table public.user_blocks add constraint user_blocks_blocked_fkey
  foreign key (blocked) references auth.users(id) on delete cascade;

create or replace function public.my_blocks() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'need login'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', b.blocked, 'name', coalesce(p.nickname, '(지운 캐릭터)'), 'at', b.created_at)
        order by b.created_at desc, p.nickname), '[]'::jsonb)
    from public.user_blocks b left join public.profiles p on p.id = b.blocked   -- 바뀐 곳
    where b.user_id = me);
end $$;
revoke all on function public.my_blocks() from public, anon;
grant execute on function public.my_blocks() to authenticated;

create or replace function public._delete_character(p_user uuid, p_by_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  me text := p_user::text;
  r record;
  w public.ov_world;
  st jsonb;
  others int;
begin
  -- 1. 프로필을 먼저 잠근다 (같은 사람을 두 번 지우거나, 지우는 사이 닉네임을 바꾸지 않게)
  perform 1 from public.profiles where id = p_user for update;
  if not found then raise exception 'no character'; end if;

  -- 2. 카드 방 (맞고 · 카지노 · 룰렛)
  for r in
    select distinct g.id, g.status, g.game from public.room_seats s join public.game_rooms g on g.id = s.room_id
    where s.user_id = p_user or s.pending_user_id = p_user
  loop
    select count(*) into others from public.room_seats s
    where s.room_id = r.id and s.user_id is not null and s.user_id <> p_user and not s.left_game;
    if r.status <> 'waiting' and r.game <> 'roulette'
       and exists (select 1 from public.room_seats s where s.room_id = r.id and s.user_id = p_user) then
      -- 판이 도는 중: 다른 사람이 있으면 그 판이 끝난 뒤에 (자리가 사라지면 정산이 꼬인다), 없으면 방째로 지운다
      if others > 0 then raise exception 'in game'; end if;
      delete from public.game_rooms where id = r.id;
    else
      perform public._leave(p_user, r.id);
      if others = 0 and not exists (select 1 from public.room_seats s where s.room_id = r.id and s.pending_user_id is not null and s.pending_user_id <> p_user) then
        delete from public.game_rooms where id = r.id;
      end if;
    end if;
  end loop;

  -- 3. 'AI <나>' 자리 (20261213040548_ai_bankroll.sql): 띠 이름 AI 로. ai_stack 은 그대로 두어 트리거가 다시 고르지 않는다
  update public.room_seats set ai_user = null, nickname = 'AI ' || public._zodiac_name(avatar)
  where ai_user = p_user and user_id is null;
  update public.game_rooms set ai_used = array_remove(ai_used, p_user) where p_user = any(ai_used);

  -- 4. 시아탱크 대기실 · 판 확인 기록: 같이 있던 사람의 방 · 판 결과가 사라지지 않게 나만 뺀다
  --    방: 내가 방장이면 남은 첫 사람에게 넘긴다 (035 의 나가기와 같다). 아무도 안 남은 방만 지운다
  update public.rooms tr set
    players = x.rest,
    host_id = case when tr.host_id = me then x.rest->0->>'id' else tr.host_id end,
    gone = array_remove(tr.gone, me),
    updated_at = now()
  from (select r2.id, coalesce((select jsonb_agg(e order by i) from jsonb_array_elements(r2.players) with ordinality t(e, i)
                                where e->>'id' is distinct from me), '[]'::jsonb) as rest
        from public.rooms r2
        where r2.host_id = me or me = any(r2.gone) or r2.players @> jsonb_build_array(jsonb_build_object('id', me))) x
  where tr.id = x.id;
  delete from public.rooms where jsonb_array_length(players) = 0;
  --    판 기록: 다른 사람이 아직 결과를 보내거나 받을 수 있으므로 (tank_match_report_verified · 매분 정산) 줄은 남기고
  --    players · claims · paid 에서 나만 뺀다. 나 혼자였던 판만 지운다 (남은 줄은 3일 뒤 정리된다)
  update public.tank_matches m set
    players = coalesce((select jsonb_agg(e order by i) from jsonb_array_elements(m.players) with ordinality t(e, i)
                        where e->>'id' is distinct from me), '[]'::jsonb),
    claims = m.claims - me,
    paid = array_remove(m.paid, p_user)
  where m.players @> jsonb_build_array(jsonb_build_object('id', me)) or m.claims ? me or p_user = any(m.paid);
  delete from public.tank_matches where jsonb_array_length(players) = 0;

  -- 5. 시아배구: 내가 지목된 상대 칸
  update public.volleyball_matches set left_claim = null where left_claim = p_user;
  update public.volleyball_matches set right_claim = null where right_claim = p_user;

  -- 6. 오픈빌리지 같이 쓰는 땅
  select * into w from public.ov_world where id = 1 for update;
  if found and jsonb_typeof(w.state) = 'object' then
    st := w.state;
    if jsonb_typeof(st->'items') = 'object' then
      st := jsonb_set(st, '{items}', coalesce((select jsonb_object_agg(k, v) from jsonb_each(st->'items') e(k, v) where v->>'o' is distinct from me), '{}'::jsonb));
    end if;
    for r in select unnest(array['seen', 'joined', 'mail', 'net']) as k loop
      if jsonb_typeof(st->r.k) = 'object' then st := jsonb_set(st, array[r.k], (st->r.k) - me); end if;
    end loop;
    if jsonb_typeof(st->'mail') = 'object' then
      st := jsonb_set(st, '{mail}', coalesce((
        select jsonb_object_agg(k, case when jsonb_typeof(v) = 'array'
          then coalesce((select jsonb_agg(case when m->>'by' = me then m - 'by' else m end order by i) from jsonb_array_elements(v) with ordinality x(m, i)), '[]'::jsonb)
          else v end)
        from jsonb_each(st->'mail') e(k, v)), '{}'::jsonb));
    end if;
    if st is distinct from w.state then
      update public.ov_world set state = st, version = version + 1, updated_at = now() where id = 1;
    end if;
  end if;
  update public.ov_profiles set state = jsonb_set(state, '{news}', coalesce((
      select jsonb_agg(case when m->>'by' = me then m - 'by' else m end order by i)
      from jsonb_array_elements(state->'news') with ordinality x(m, i)), '[]'::jsonb)),
    version = version + 1, updated_at = now()
  where user_id <> p_user and jsonb_typeof(state->'news') = 'array' and state->'news' @> jsonb_build_array(jsonb_build_object('by', me));
  -- 남이 오늘 나를 서리한 표시 (seoriDone = 건물 주인 id 들, 하루 뒤 비워진다)
  update public.ov_profiles set state = jsonb_set(state, '{seoriDone}', (state->'seoriDone') - me),
    version = version + 1, updated_at = now()
  where user_id <> p_user and jsonb_typeof(state->'seoriDone') = 'array' and state->'seoriDone' ? me;

  -- 7. auth.users 를 직접 가리키는 표 (on delete cascade 인 한 열짜리 FK 전부. 새 표도 저절로 들어온다)
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_class k on k.oid = c.conrelid
    -- public 표만: auth.identities · auth.sessions 같은 Supabase 로그인 표도 auth.users 를 cascade 로 가리키지만 로그인은 남긴다
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
      and k.relnamespace = 'public'::regnamespace
      -- user_blocks: 남이 나를 차단한 줄은 로그인을 따라 남긴다 (내 차단 목록은 9 에서 profiles 와 함께 지워진다)   -- 바뀐 곳
      and c.conrelid not in ('public.profiles'::regclass, 'public.character_resets'::regclass, 'public.race_rounds'::regclass, 'public.user_blocks'::regclass)
  loop
    execute format('delete from %s where %I = $1', r.tbl, r.col) using p_user;
  end loop;

  -- 8. 시아레이스 라운드: 다른 사람이 달린 라운드는 남기고(그 사람의 기록이 같이 지워지지 않게) 만든 사람을 그 사람으로 바꾼다
  --    (created_by 는 not null 이고, 라운드를 너무 자주 만드는지 볼 때만 쓴다)
  update public.race_rounds rr set created_by = (
      select x.user_id from public.race_runs x where x.room_key = rr.room_key and x.round = rr.round and x.user_id <> p_user
      order by x.created_at, x.user_id limit 1)
  where rr.created_by = p_user
    and exists (select 1 from public.race_runs x where x.room_key = rr.room_key and x.round = rr.round and x.user_id <> p_user);
  delete from public.race_rounds where created_by = p_user;
  -- 관리자만 쓰는 열이라 보통은 없지만, 예전에 관리자였던 사람이면 비운다
  update public.app_settings set updated_by = null where updated_by = p_user;

  -- 9. 프로필 (profiles 를 가리키는 표는 모두 cascade · set null)
  delete from public.profiles where id = p_user;

  -- 10. 기록
  insert into public.character_resets (user_id, by_admin) values (p_user, p_by_admin);
end $$;
revoke all on function public._delete_character(uuid, boolean) from public, anon, authenticated;
