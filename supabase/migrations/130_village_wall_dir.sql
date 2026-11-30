-- 시아마을: 돌담 방향 (가로 · 왼쪽 세로 · 오른쪽 세로)
--   village_buildings.dir: 0 가로(앞에서 본 토막) · 1 칸 왼쪽 끝에 세로 · 2 칸 오른쪽 끝에 세로. 돌담(stonewall)만 쓴다
--   village_turn(p_id, p_dir): 돌담의 방향을 바꾼다 (보관함에 있지 않은 돌담만. 자원 · 번영도는 바뀌지 않는다)
--   _village_state_json (077 이 마지막) · _village_visit_json (052 가 마지막): 건물마다 'dir' 을 더 보낸다. 나머지는 그대로

alter table public.village_buildings add column if not exists dir smallint not null default 0;
alter table public.village_buildings drop constraint if exists village_buildings_dir_check;
alter table public.village_buildings add constraint village_buildings_dir_check check (dir between 0 and 2);

create or replace function public._village_state_json(p_user uuid, p_now timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  perform public._village_refresh(p_user, p_now);
  select jsonb_build_object(
    'now', public._village_ms(p_now),
    'admin', public._village_admin(p_user),
    'sia', coalesce((select w.sia_coins from public.wallets w where w.user_id = p_user), 0),
    'catOwned', public._village_cat_owned(p_user),
    'profile', jsonb_build_object(
      'name', p.village_name, 'level', p.level, 'exp', p.exp,
      'resources', jsonb_build_object('special', 0) || p.resources, 'landStage', p.land_stage,
      'prosperity', p.prosperity, 'prosperityAt', public._village_ms(p.prosperity_at), 'praiseCount', p.praise_count,
      'praised', coalesce((select jsonb_agg(x.to_user_id order by x.created_at, x.to_user_id) from public.village_praises x
                           where x.from_user_id = p_user and x.day = public._village_kst_day(p_now)), '[]'::jsonb),
      'goal', p.goal, 'goalProgress', p.goal_progress,
      'marketDay', p.market_day, 'marketSold', p.market_sold,
      'feastFrom', coalesce(public._village_ms(p.feast_from), 0), 'feastUntil', coalesce(public._village_ms(p.feast_until), 0), 'feastPct', p.feast_pct,
      'reqSeq', p.req_seq, 'dailyDay', p.daily_day, 'dailyBonusDay', p.daily_bonus_day, 'roosterDay', p.rooster_day),
    'buildings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'type', b.type, 'level', b.level, 'x', coalesce(b.x, 0), 'y', coalesce(b.y, 0), 'state', b.state,
        'finishAt', public._village_ms(b.finish_at), 'startAt', public._village_ms(b.started_at),
        'collectedAt', public._village_ms(b.last_collected_at), 'jobN', b.job_n, 'banked', b.banked,
        'accFrom', case when b.banked > 0 then coalesce(public._village_ms(b.acc_from), 0) else 0 end, 'dir', b.dir) order by b.created_at, b.id)
      from public.village_buildings b where b.user_id = p_user), '[]'::jsonb),
    'residents', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.resident, 'affinity', r.affinity, 'building', r.building_id, 'gifted', r.gifted) order by d.ord)
      from public.village_residents r join public._village_residents() d on d.id = r.resident where r.user_id = p_user), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(q.content || jsonb_build_object('slot', q.slot, 'state', q.state, 'readyAt', coalesce(public._village_ms(q.ready_at), 0)) order by q.slot)
      from public.village_requests q where q.user_id = p_user and q.kind = 'resident'), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(q.content || jsonb_build_object('slot', q.slot, 'progress', q.progress, 'claimed', q.state = 'claimed') order by q.slot)
      from public.village_requests q where q.user_id = p_user and q.kind = 'daily'), '[]'::jsonb),
    'monuments', coalesce((
      select jsonb_agg(m.monument order by d.ord)
      from public.village_monuments m join public._village_monument_defs() d on d.monument = m.monument where m.user_id = p_user), '[]'::jsonb))
  into res
  from public.village_profiles p where p.user_id = p_user;
  return res;
end $$;
revoke all on function public._village_state_json(uuid, timestamptz) from public, anon, authenticated;

-- ---------- 고양이 구매 조건 (071 의 _character_progress 가 이름으로 찾아 부른다) ----------

-- 땅 넓히기 3단계(14×14). need 는 games/village/src/data/residents.ts 의 CAT_LAND_STAGE 와 같아야 한다 (tests/sql.test.ts)
create or replace function public._cat_progress_village(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('have', coalesce((select p.land_stage from public.village_profiles p where p.user_id = p_user), 0), 'need', 3)
$$;
revoke all on function public._village_state_json(uuid, timestamptz) from public, anon, authenticated;

create or replace function public._village_visit_json(p_me uuid, p_user uuid, p_now timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'userId', v.user_id, 'nickname', p.nickname, 'name', v.village_name, 'level', v.level, 'prosperity', v.prosperity,
    'landStage', v.land_stage, 'mine', v.user_id = p_me,
    'praised', exists (select 1 from public.village_praises x where x.from_user_id = p_me and x.to_user_id = p_user and x.day = public._village_kst_day(p_now)),
    'praiseLeft', greatest(0, public._village_const('praise_per_day')::int
      - (select count(*) from public.village_praises x where x.from_user_id = p_me and x.day = public._village_kst_day(p_now)))::int,
    'buildings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'type', b.type, 'x', b.x, 'y', b.y,
        'level', b.level + case when b.state = 'upgrading' and b.finish_at <= p_now then 1 else 0 end,
        'state', case when b.state = 'building' and b.finish_at > p_now then 'building' else 'done' end, 'dir', b.dir) order by b.created_at, b.id)
      from public.village_buildings b where b.user_id = p_user and b.state <> 'stored'), '[]'::jsonb),
    'residents', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.resident, 'affinity', r.affinity, 'building', r.building_id) order by d.ord)
      from public.village_residents r join public._village_residents() d on d.id = r.resident where r.user_id = p_user), '[]'::jsonb))
  from public.village_profiles v join public.profiles p on p.id = v.user_id where v.user_id = p_user
$$;
revoke all on function public._village_visit_json(uuid, uuid, timestamptz) from public, anon, authenticated;

-- 돌담 방향 바꾸기
create or replace function public.village_turn(p_id uuid, p_dir int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t timestamptz; b public.village_buildings;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._village_profile_row(me);
  t := clock_timestamp();
  perform public._village_settle(me, t);
  if p_dir is null or p_dir not between 0 and 2 then raise exception 'bad dir'; end if;
  select * into b from public.village_buildings where id = p_id and user_id = me for update;
  if not found then raise exception 'no building'; end if;
  if b.type <> 'stonewall' then raise exception 'cannot turn'; end if;
  if b.state = 'stored' then raise exception 'stored'; end if;
  update public.village_buildings set dir = p_dir where id = b.id;
  return public._village_state_json(me, t);
end $$;
revoke all on function public.village_turn(uuid, int) from public, anon;
grant execute on function public.village_turn(uuid, int) to authenticated;
