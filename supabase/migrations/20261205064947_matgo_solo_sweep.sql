-- 맞고 혼자 하는 판: 화면을 잠깐 떠나도 60초 만에 자리에서 빼지 않는다 (전체검사 12-05).
-- 혼자 하는 판(game_decks.state 에 solo 가 있고 duo 가 아님)은 기기가 판 전체를 두고 서버는 30분(runner SOLO_DEADLINE_MS)을 기다리는데,
-- sweep_rooms 가 last_seen 60초로 그 사람을 _leave 시켜 서버 AI 가 남은 판을 끝까지 두고 정산했다 (아이폰에서 다른 앱을 1분 보면 판을 잃음).
-- 이제 그런 자리는 30분까지 기다린다. 나머지(여럿이 하는 판 · 대기 중 · 손님 자리)는 018 그대로 60초.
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
            and d.state ? 'solo' and coalesce((d.state->>'duo')::boolean, false) = false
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
