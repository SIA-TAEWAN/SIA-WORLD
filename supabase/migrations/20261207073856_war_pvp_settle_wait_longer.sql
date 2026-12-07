-- 12-07 검사: 시아대전 1:1 이긴 사람 혼자 보낸 결과를 기록하기 전 기다림 (20261205064651 의 joined_at + 60분)이 판 길이보다 짧았다.
--   1:1 한 판이 60분을 넘으면, 처음에 상대 항복 기록 ['q', 상대] 를 보낸 사람이 끝까지 둔 상대의 진짜 결과보다 먼저 기록될 수 있었다.
--   규칙(_shared/war)으로 센 가장 긴 판 (끊김 없이):
--     진영 차례 하나 = 열차 습격 고르기 30초(DUEL_TIME.raid) + 열차 액션 110초(DUEL_TIME.action)
--       + 전투 최대 6번(MAP.maxArmies 6 — 부대마다 상륙 · 이동 전투 한 번) × 150초(BTL.maxTicks)
--       + 명령 60초(DUEL_TIME.orders, 전투가 끝나 명령으로 돌아오면 다시 잰다) × 7
--       = 140 + 900 + 420 = 1460초 (요새 액션 110초는 전투 150초보다 짧다)
--     한 판 = 12턴(MAP.turns) × 두 진영 × 1460초 = 35,040초 ≈ 9시간 44분
--   → 넉넉히 (끊겼다 돌아오기 2분 · 전투 연출 · 다시 산 부대) 12시간 = 720분 (주인 승인: 가장 긴 판 + 여유).
--   판은 사흘 뒤 지워지므로(war_pvp_open) 그 안이다. 그 전에 상대 결과가 오면 178 대로 (같으면 기록, 다르면 disputed).

-- 178 의 상수 그대로 + settle_min
create or replace function public._war_pvp_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'pair_per_day' then 20
    when 'pending_min' then 3
    when 'join_min' then 5
    when 'open_max' then 10
    when 'settle_min' then 720
  end
$$;
revoke all on function public._war_pvp_const(text) from public, anon, authenticated;

-- 20261205064651 그대로, 60분 → settle_min
create or replace function public._war_pvp_settle(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  for k in
    select room_key from public.war_pvp_matches
      where (blue = p_user or red = p_user) and state = 'open' and claim_at is not null
        and claim_at < now() - make_interval(mins => public._war_pvp_const('pending_min'))
        and joined_at < now() - make_interval(mins => public._war_pvp_const('settle_min'))
      order by claim_at limit 5
      for update skip locked
  loop
    perform public._war_pvp_record(k);
  end loop;
end $$;
revoke all on function public._war_pvp_settle(uuid) from public, anon, authenticated;
