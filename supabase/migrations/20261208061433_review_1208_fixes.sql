-- 12-08 전체검사 반영
-- 카지노 주간리그 _league_apply (마지막 정의 20261207050049): deltas 에 없는 자리 = 이번 판에 참가하지 않은 자리는 건너뛴다.
-- 블랙잭에서 '이번 판 쉬기' · 베팅 시간 초과로 쉰 판도 10판 중 1판으로 세던 것 (자동 시작을 켠 채 자리를 비우면 칩 하나 안 걸고 10판이 사라졌다).
-- 판 도중 베팅한 뒤 나간 자리는 스탠드로 deltas 에 남아 지금처럼 1판으로 센다.

create or replace function public._league_apply(p_room uuid, p_round int, p_deltas jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; s public.room_seats; e public.league_entries; d bigint; applied bigint;
begin
  select * into rm from public.game_rooms where id = p_room;
  if not found or rm.league_week is null then return false; end if;
  -- 정산(_league_settle)과 겹치지 않게 그 주마다 한 줄로 세운다 (잠금 순서: 이 잠금 → 지갑 → 리그 줄, 정산도 이 잠금 → 지갑)
  perform pg_advisory_xact_lock(hashtext('league:' || rm.league_week::text));
  -- 정산이 끝난 주의 판은 반영하지 않는다 (일요일 밤에 시작해 정산 뒤에 끝난 판)
  if exists (select 1 from public.league_weeks where week = rm.league_week and settled_at is not null) then return true; end if;
  for s in select * from public.room_seats where room_id = p_room and user_id is not null order by user_id loop
    perform public._ensure_wallet(s.user_id);
    perform 1 from public.wallets where user_id = s.user_id for update;
    select * into e from public.league_entries where week = rm.league_week and user_id = s.user_id for update;
    if not found then continue; end if;
    -- 이번 판에 참가하지 않은 자리(블랙잭 쉬기 · 베팅 시간 초과, 포커 · 홀덤 칩 모자라 빠짐)는 판 수에 넣지 않는다
    if not (p_deltas ? s.seat_no::text) then continue; end if;
    d := coalesce((p_deltas ->> s.seat_no::text)::bigint, 0);
    applied := greatest(d, -e.chips);
    update public.league_entries set
      chips = chips + applied,
      plays = plays + 1,
      reached_at = case when applied <> 0 then now() else reached_at end,
      updated_at = now()
    where week = e.week and user_id = e.user_id;
    -- 시아코인 판 보상 대신 '판을 끝냈다' 만 (주말 이벤트 판정)
    perform public._mark_play(s.user_id, rm.game, 'league:' || p_room || ':' || p_round);
  end loop;
  return true;
end $$;
revoke all on function public._league_apply(uuid, int, jsonb) from public, anon, authenticated;

-- 서울 이전: 019_cron.sql 이 적은 functions_url 은 옛 시드니 주소. 운영은 이전 도구가 이미 바꿨지만 (12-08 확인)
-- 마이그레이션만으로 새로 만드는 DB 에서도 cron_tick → game-timeout 이 새 프로젝트로 가게 한다.
update public.app_config set value = 'https://yusssvwpkbnqgdrgnvpc.supabase.co/functions/v1'
where key = 'functions_url' and value like '%ssbopykmgqrjrrtfespm%';
