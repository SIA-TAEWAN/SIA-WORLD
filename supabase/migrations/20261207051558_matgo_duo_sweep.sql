-- 맞고 두 사람 판의 자리 비우기 기준 고침 (전체검사 12-07).
-- 20261205064947 은 사람이 둘인 판을 d.state->>'duo' 로 골랐는데, duo 표시는 state.solo.duo 에 있다 (runner.ts start).
-- 그래서 두 사람 판도 혼자 하는 판처럼 30분을 기다려, 떠난 사람의 차례를 남은 사람이 오래 기다렸다. 이제 두 사람 판은 018 그대로 60초.
create or replace function public.sweep_rooms() returns void
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  for x in select s.room_id, s.user_id from public.room_seats s
    where s.user_id is not null and not s.left_game and s.last_seen < now() - interval '60 seconds'
      and not (
        s.last_seen > now() - interval '30 minutes'
        and exists (
          select 1 from public.game_rooms r join public.game_decks d on d.room_id = r.id
          where r.id = s.room_id and r.status = 'playing'
            and d.state ? 'solo' and coalesce((d.state->'solo'->>'duo')::boolean, false) = false
        )
      ) loop
    perform public._leave(x.user_id, x.room_id);
  end loop;
  for x in select room_id, pending_user_id from public.room_seats
    where pending_user_id is not null and last_seen < now() - interval '60 seconds' loop
    perform public._leave(x.pending_user_id, x.room_id);
  end loop;
  -- 사람이 하나도 없는 대기 방
  delete from public.game_rooms r where r.status = 'waiting'
    and not exists (select 1 from public.room_seats s where s.room_id = r.id and (s.user_id is not null or s.pending_user_id is not null));
end $$;

revoke all on function public.sweep_rooms() from public, anon, authenticated;
grant execute on function public.sweep_rooms() to service_role;
