-- 시아피구 1:1 대전 고침 (2026-12-09 검사)
--  · 두 보고로 정산할 때도 두 기기가 모두 시작을 알린(begin) 경기만 — 닫힌 게임(begin 이 'game closed')에서는 점수 · 해피코인이 들어가지 않는다
--    (보고도 게임이 열려 있으면 내 시작 알림을 겸한다 — begin 이 통신 문제로 빠진 정상 경기가 묻히지 않게)
--  · 끝나지 않은 경기 줄은 한 사람 20개까지, 보고의 score 크기 제한
-- 함수 본문은 20261208012054_dodge.sql 의 것에 위 줄만 더했다.

create or replace function public._dodge_pvp_try(p_room text, p_match int, p_host uuid, p_guest uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  m public.dodge_pvp; w uuid; l uuid; rw int; rl int; d int; k jsonb := public._dodge_const();
  rep jsonb; who uuid; c text; ref text := 'pvp:' || p_room || ':' || p_match::text;
begin
  -- 잠그는 순서: 두 사람 줄 (user_id 순) → 경기 줄. 모든 경로가 같은 순서라 서로 기다리다 멈추지 않는다
  perform public._dodge_row(p_host);
  perform public._dodge_row(p_guest);
  perform 1 from public.dodge_profiles where user_id in (p_host, p_guest) order by user_id for update;
  select * into m from public.dodge_pvp where room = p_room and match = p_match and host = p_host and guest = p_guest for update;
  if m.room is null or m.status <> 'waiting' then return false; end if;
  if m.report_host is not null and m.report_guest is not null then
    -- 두 보고가 있어도 두 기기가 모두 시작을 알린 경기만 (닫힌 게임에서는 begin 이 막히므로 정산되지 않는다)
    if not (m.begun_host and m.begun_guest) then return false; end if;
    if (m.report_host->>'winner') is distinct from (m.report_guest->>'winner') then
      update public.dodge_pvp set status = 'void', settled_at = now() where room = p_room and match = p_match and host = p_host and guest = p_guest;
      return true;
    end if;
    w := (m.report_host->>'winner')::uuid;
  else
    -- 한쪽 보고만 있으면: 두 기기가 모두 시작을 알린 경기만 (지어낸 경기로 남의 점수를 깎지 못하게)
    rep := coalesce(m.report_host, m.report_guest);
    if rep is null or not (m.begun_host and m.begun_guest) then return false; end if;
    if rep->>'reason' = 'forfeit' then
      w := (rep->>'winner')::uuid;
    elsif (rep->>'at')::timestamptz <= now() - make_interval(secs => (k->>'leftWaitSec')::int) then
      -- 'left' 와 'normal' (상대가 결과를 보내기 전에 나감) 모두 첫 보고 뒤 기다린 다음 보낸 쪽 결과로
      -- (킥오프 시각 기준이면 2분 넘게 걸린 경기는 두 번째 보고를 기다리지 않고 바로 정산돼 맞춰 보기가 사라진다)
      w := (rep->>'winner')::uuid;
    else
      return false;
    end if;
  end if;
  l := case when w = m.host then m.guest else m.host end;
  select rating into rw from public.dodge_profiles where user_id = w;
  select rating into rl from public.dodge_profiles where user_id = l;
  d := greatest(1, round((k->>'eloK')::int * (1 - 1 / (1 + power(10::numeric, (rl - rw)::numeric / 400))))::int);
  update public.dodge_profiles set rating = rating + d, pvp_wins = pvp_wins + 1, pvp_at = now(), updated_at = now() where user_id = w;
  update public.dodge_profiles set rating = rating - d, pvp_losses = pvp_losses + 1, pvp_at = now(), updated_at = now() where user_id = l;
  -- 보고에 적힌 팀을 쓴 횟수에 더한다
  foreach who in array array[m.host, m.guest] loop
    rep := case when who = m.host then m.report_host else m.report_guest end;
    if rep is null or jsonb_typeof(rep->'team') <> 'array' then continue; end if;
    for c in select distinct x from jsonb_array_elements_text(rep->'team') x loop
      update public.dodge_profiles set char_uses = jsonb_set(char_uses, array[c], to_jsonb(coalesce((char_uses->>c)::int, 0) + 1))
        where user_id = who;
    end loop;
  end loop;
  update public.dodge_pvp set status = 'done', winner = w, delta = d, settled_at = now()
    where room = p_room and match = p_match and host = p_host and guest = p_guest;
  perform public._grant_sia_coin(m.host, 'dodge', ref);
  perform public._grant_sia_coin(m.guest, 'dodge', ref);
  return true;
end $$;
revoke all on function public._dodge_pvp_try(text, int, uuid, uuid) from public, anon, authenticated;

create or replace function public.dodge_pvp_begin(p_room text, p_match int, p_host uuid, p_guest uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._require_open('dodge');
  if p_room is null or length(p_room) > 100 or p_match is null or p_host is null or p_guest is null or p_host = p_guest
     or me not in (p_host, p_guest) then
    raise exception 'bad match';
  end if;
  if (select count(*) from public.profiles where id in (p_host, p_guest)) <> 2 then raise exception 'bad match'; end if;
  -- 끝나지 않은 경기 줄을 한 사람이 끝없이 만들지 못하게 (상대의 정리가 느려진다). 내가 시작을 알린 줄만 센다 — 남이 내 이름으로 만든 줄로 나를 막지 못하게
  if not exists (select 1 from public.dodge_pvp where room = p_room and match = p_match and host = p_host and guest = p_guest)
     and (select count(*) from public.dodge_pvp where ((host = me and begun_host) or (guest = me and begun_guest)) and status = 'waiting') >= 20 then
    raise exception 'too many matches';
  end if;
  insert into public.dodge_pvp (room, match, host, guest) values (p_room, p_match, p_host, p_guest) on conflict do nothing;
  if me = p_host then
    update public.dodge_pvp set begun_host = true where room = p_room and match = p_match and host = p_host and guest = p_guest and status = 'waiting';
  else
    update public.dodge_pvp set begun_guest = true where room = p_room and match = p_match and host = p_host and guest = p_guest and status = 'waiting';
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.dodge_pvp_begin(text, int, uuid, uuid) from public, anon;
grant execute on function public.dodge_pvp_begin(text, int, uuid, uuid) to authenticated;

create or replace function public.dodge_pvp_report(p_room text, p_match int, p_host uuid, p_guest uuid, p_winner uuid,
  p_reason text, p_score jsonb, p_team text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m public.dodge_pvp; other uuid; col text; r public.dodge_profiles; d int := 0;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- _require_open 은 begin 에만: 경기 도중 게임이 닫혀도 이미 시작한 경기의 결과는 받는다
  if p_room is null or length(p_room) > 100 or p_match is null or p_host is null or p_guest is null or p_host = p_guest
     or me not in (p_host, p_guest) then
    raise exception 'bad match';
  end if;
  if (select count(*) from public.profiles where id in (p_host, p_guest)) <> 2 then raise exception 'bad match'; end if;
  other := case when me = p_host then p_guest else p_host end;
  if p_winner is null or p_winner not in (p_host, p_guest) then raise exception 'bad winner'; end if;
  if p_reason is null or p_reason not in ('normal', 'forfeit', 'left') then raise exception 'bad reason'; end if;
  if (p_reason = 'forfeit' and p_winner <> other) or (p_reason = 'left' and p_winner <> me) then raise exception 'bad winner'; end if;
  if p_team is null or array_length(p_team, 1) is distinct from 4 or array_position(p_team, null) is not null
     or (select count(distinct x) from unnest(p_team) x) <> 4
     or exists (select 1 from unnest(p_team) x where not (x = any(public._character_ids()))) then
    raise exception 'bad team';
  end if;
  if p_score is not null and pg_column_size(p_score) > 2000 then raise exception 'bad score'; end if;
  perform public._dodge_row(me);
  col := case when me = p_host then 'host' else 'guest' end;

  -- 끝나지 않은 경기 줄을 한 사람이 끝없이 만들지 못하게 (상대의 정리가 느려진다). 내가 시작을 알린 줄만 센다 — 남이 내 이름으로 만든 줄로 나를 막지 못하게
  if not exists (select 1 from public.dodge_pvp where room = p_room and match = p_match and host = p_host and guest = p_guest)
     and (select count(*) from public.dodge_pvp where ((host = me and begun_host) or (guest = me and begun_guest)) and status = 'waiting') >= 20 then
    raise exception 'too many matches';
  end if;
  insert into public.dodge_pvp (room, match, host, guest) values (p_room, p_match, p_host, p_guest) on conflict do nothing;
  perform public._dodge_row(other);
  perform 1 from public.dodge_profiles where user_id in (p_host, p_guest) order by user_id for update;
  -- (잠그는 순서를 지킨다: 프로필 줄 다음에 경기 줄)
  -- 시작 알림(begin)이 통신 문제로 빠졌어도 게임이 열려 있으면 보고가 내 시작 알림을 겸한다 (닫힌 게임이면 그대로 둔다)
  begin
    perform public._require_open('dodge');
    update public.dodge_pvp set begun_host = begun_host or col = 'host', begun_guest = begun_guest or col = 'guest'
      where room = p_room and match = p_match and host = p_host and guest = p_guest and status = 'waiting';
  exception when raise_exception then
    null;
  end;
  select * into m from public.dodge_pvp where room = p_room and match = p_match and host = p_host and guest = p_guest for update;
  if m.status = 'waiting' and (case when col = 'host' then m.report_host else m.report_guest end) is null then
    if col = 'host' then
      update public.dodge_pvp set report_host = jsonb_build_object('winner', p_winner, 'reason', p_reason, 'score', p_score,
        'team', to_jsonb(p_team), 'at', now()) where room = p_room and match = p_match and host = p_host and guest = p_guest;
    else
      update public.dodge_pvp set report_guest = jsonb_build_object('winner', p_winner, 'reason', p_reason, 'score', p_score,
        'team', to_jsonb(p_team), 'at', now()) where room = p_room and match = p_match and host = p_host and guest = p_guest;
    end if;
    perform public._dodge_pvp_try(p_room, p_match, p_host, p_guest);
  end if;

  select * into m from public.dodge_pvp where room = p_room and match = p_match and host = p_host and guest = p_guest;
  if m.status = 'done' then d := case when m.winner = me then m.delta else -m.delta end; end if;
  select * into r from public.dodge_profiles where user_id = me;
  return jsonb_build_object('status', m.status, 'rating', r.rating, 'delta', d, 'wins', r.pvp_wins, 'losses', r.pvp_losses);
end $$;
revoke all on function public.dodge_pvp_report(text, int, uuid, uuid, uuid, text, jsonb, text[]) from public, anon;
grant execute on function public.dodge_pvp_report(text, int, uuid, uuid, uuid, text, jsonb, text[]) to authenticated;
