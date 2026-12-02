-- 시아마을 163 검토 반영
-- 1. 148 이 거절만 하는 껍데기로 남겨 둔 예전 칭찬 RPC village_praise(uuid) 를 지운다 (138 ~ 147 의 탭은 이제 없다)
-- 2. 구경 화면의 건물에 쌓기 시작한 시각 accAt (ms) 을 더한다: 구경하는 수박밭이 익었는지 화면이 규칙(isRipe)으로 그린다.
--    규칙은 Edge Function / 화면에만 있다 — SQL 은 저장된 시각을 보낼 뿐 (accStart 와 같은 식: 쌓아 둔 몫이 있으면 acc_from, 아니면 last_collected_at)

drop function if exists public.village_praise(uuid);

-- 구경 화면 (163 과 같고 건물마다 accAt 만 더했다)
create or replace function public._village_visit_json(p_me uuid, p_user uuid, p_now timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'userId', v.user_id, 'nickname', p.nickname, 'name', v.village_name, 'level', v.level, 'prosperity', v.prosperity,
    'landStage', v.land_stage, 'mine', v.user_id = p_me, 'seoriWins', v.seori_wins, 'fishDex', jsonb_array_length(v.fish_dex), 'specDex', jsonb_array_length(v.spec_dex),
    'praised', exists (select 1 from public.village_praises x where x.from_user_id = p_me and x.to_user_id = p_user and x.day = public._village_kst_day(p_now)),
    'praiseLeft', greatest(0, public._village_praise_per_day()
      - (select count(*) from public.village_praises x where x.from_user_id = p_me and x.day = public._village_kst_day(p_now)))::int,
    'buildings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'type', b.type, 'x', b.x, 'y', b.y,
        'level', b.level + case when b.state = 'upgrading' and b.finish_at <= p_now then 1 else 0 end,
        'state', case when b.state = 'building' and b.finish_at > p_now then 'building' else 'done' end, 'dir', b.dir,
        'accAt', coalesce(public._village_ms(case when b.banked > 0 and b.acc_from is not null then b.acc_from else b.last_collected_at end), 0)) order by b.created_at, b.id)
      from public.village_buildings b where b.user_id = p_user and b.state <> 'stored'), '[]'::jsonb),
    'residents', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.resident, 'affinity', r.affinity, 'building', r.building_id) order by d.ord)
      from public.village_residents r join public._village_residents() d on d.id = r.resident where r.user_id = p_user), '[]'::jsonb))
  from public.village_profiles v join public.profiles p on p.id = v.user_id where v.user_id = p_user
$$;
revoke all on function public._village_visit_json(uuid, uuid, timestamptz) from public, anon, authenticated;
