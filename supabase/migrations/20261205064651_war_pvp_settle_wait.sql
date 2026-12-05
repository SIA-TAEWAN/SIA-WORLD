-- 시아대전 1:1: 이긴 사람 혼자 보낸 결과는 '판이 끝났을 만한 때'가 지나야 기록한다 (전체검사 12-05).
-- 178 은 그 결과가 온 때(claim_at)부터 3분만 기다렸다. 그래서 판 처음에 아무나 war-finish 로 ['q', 상대 진영] 한 줄을 보내면
-- (상대가 항복한 기록 — 규칙상 맞는 기록이다) 3분 뒤 이긴 것으로 기록됐고, 끝까지 둔 상대의 진짜 결과는 이미 기록된 판이라 버려졌다.
-- 이제 들어온 지(joined_at) settle_min 분(12턴 × 명령 60초 + 전투 · 행동 시간을 넉넉히) 이 지나야 혼자 보낸 결과를 기록한다.
-- 그 전에 상대 결과가 오면 178 대로: 같으면 기록, 다르면 disputed.
create or replace function public._war_pvp_settle(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  for k in
    select room_key from public.war_pvp_matches
      where (blue = p_user or red = p_user) and state = 'open' and claim_at is not null
        and claim_at < now() - make_interval(mins => public._war_pvp_const('pending_min'))
        and joined_at < now() - interval '60 minutes'
      order by claim_at limit 5
      for update skip locked
  loop
    perform public._war_pvp_record(k);
  end loop;
end $$;
revoke all on function public._war_pvp_settle(uuid) from public, anon, authenticated;
