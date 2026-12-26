-- 시아대전 1:1: 바로 끝낸 판이 늦게 기록되면 해피코인 · 하루 미션을 받던 것 (2026-12-26 전체 검사)
--
-- 판당 코인과 하루 미션은 둘이 모인 지 _coin_min_sec('war') 초(30초)가 넘은 판만 준다. 그 끝을 '결과를 적은 때'로 쟀는데,
-- 이긴 쪽만 결과를 보낸 판은 상대를 기다리느라 12시간 뒤에 적는다 (_war_pvp_const settle_min 720).
-- 그래서 한 사람의 두 계정이 들어오자마자 끝내고 이긴 쪽만 보내면 1초짜리 판도 12시간짜리로 세어 둘 다 받았다.
-- → 끝을 첫 결과가 온 때(war_pvp_matches.claim_at)로 잰다. 진 쪽이 바로 보낸 판 · 30초 넘게 둔 판은 전과 같다.
--
--   _coin_play_ok(uuid, text, text)  — 20261217031117_coin_economy_limits.sql 그대로 + 대전 1:1 의 끝 시각, 판 줄이 지워졌으면 주지 않음
--   _war_pvp_record(text)            — 20261225145711_war_quick.sql 그대로 + 하루 미션도 _coin_play_ok 로 (사람마다)
-- 밀린 코인(_war_pay_owed)은 _coin_play_ok 를 부르므로 같은 답을 쓴다. 지급 양 · 하루 한도 · 점수(_war_rate)는 그대로다.
-- 막지 않는 것: 두 기기가 짜고 결과를 30초 뒤에 보낸 판 (서버는 판이 언제 끝났는지 모른다 — 하루 한도로만 막는다).
-- 확인: games/war/scripts/pg-check.ts, scripts/pg-coin-limits.ts

create or replace function public._coin_play_ok(p_user uuid, p_game text, p_ref text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare need int := public._coin_min_sec(p_game); rid text; secs numeric; tk int; won boolean;
begin
  if need is null then return true; end if;
  if p_game = 'dodge' and p_ref like 'pvp:%' then
    -- 1:1 = 'pvp:<방>:<판 번호>' : 첫 알림(줄이 생긴 때)부터 정산까지.
    -- (두 기기 모두 시작 알림이 빠지고 보고로 줄이 생긴 드문 경기는 그 사이가 짧아 코인이 없다)
    select extract(epoch from (coalesce(m.settled_at, now()) - m.created_at)) into secs from public.dodge_pvp m
      where m.room = substring(p_ref from '^pvp:(.*):[0-9]+$') and m.match = substring(p_ref from ':([0-9]+)$')::int
        and p_user in (m.host, m.guest)
      order by m.settled_at desc nulls last limit 1;
    need := (public._dodge_const()->>'minWinSec')::int;
  elsif p_game = 'war' and p_ref like 'pvp:%' then
    -- 대전 1:1 = 'pvp:<방 열쇠>' : 둘이 모인 때부터 첫 결과가 온 때까지 (밀린 코인으로 다시 와도 같은 값)   -- 바뀐 곳
    --   결과를 적은 때로 재지 않는다: 이긴 사람만 보낸 판은 상대를 기다려 settle_min(12시간) 뒤에 적는다 (claim_at = 그 결과가 온 때)
    --   진 사람이 스스로 보냈으면 그 사람은 그때까지다 (settle_min 안에 적힌 판은 진 사람이 보낸 것이다) —
    --   상대가 판 처음에 '내가 이김'을 미리 보내 두어도 끝까지 둔 사람은 받는다
    select extract(epoch from (
        case when p_user = r.loser and r.created_at < m.joined_at + make_interval(mins => public._war_pvp_const('settle_min')) then r.created_at
             else coalesce(m.claim_at, r.created_at, now()) end - coalesce(m.joined_at, m.created_at))) into secs
      from public.war_pvp_matches m left join public.war_pvp_results r on r.room_key = m.room_key
      where m.room_key = substr(p_ref, 5);
    -- 판 줄은 사흘 뒤 지운다(_war_pvp_open). 얼마나 둔 판인지 모르면 주지 않는다 (밀린 코인은 적힌 지 사흘까지 보므로 그 뒤에도 묻는다)
    if not found then return false; end if;
  elsif p_game = 'dodge' and p_ref like 'run:%' then
    select extract(epoch from (coalesce(d.finished_at, now()) - d.started_at)), d.won into secs, won
      from public.dodge_runs d where d.id = substr(p_ref, 5)::uuid;
    if won then need := (public._dodge_const()->>'minWinSec')::int; end if;
  elsif p_ref like 'run:%' or p_game in ('charge', 'finger') then
    rid := case when p_ref like 'run:%' then substr(p_ref, 5) else p_ref end;
    execute format('select extract(epoch from (coalesce(finished_at, now()) - started_at)), %s from public.%I where id = $1::%s',
      case when p_game in ('walk', 'bubble') then 'coalesce(ticks, 0)' else 'null::int' end,
      p_game || '_runs', case when p_game = 'siege' then 'bigint' else 'uuid' end)
      into secs, tk using rid;
  end if;
  if secs is null then return true; end if;
  return secs >= need and (tk is null or tk >= need * 60);
exception when invalid_text_representation or numeric_value_out_of_range then
  return true;   -- 판 번호 모양이 아닌 ref
end $$;
revoke all on function public._coin_play_ok(uuid, text, text) from public, anon, authenticated;

create or replace function public._war_pvp_record(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.war_pvp_matches; c int; w uuid; l uuid; out jsonb;
begin
  select * into m from public.war_pvp_matches where room_key = p_room;
  c := coalesce(m.claim_blue, m.claim_red);
  if m.room_key is null or m.state <> 'open' or c is null or c not in (0, 1) or coalesce(m.claim_red, c) <> c then return null; end if;
  w := case c when 0 then m.blue else m.red end;
  l := case c when 0 then m.red else m.blue end;
  out := public.war_pvp_record_verified(m.room_key, w, l, m.turns);
  update public.war_pvp_matches set state = 'recorded' where room_key = p_room;
  -- 빠른 대전 판: 전적에 들어간 그 판에서만 점수가 움직인다 (해피코인 · 미션과는 따로다)
  if m.quick_at is not null and coalesce((out->>'recorded')::boolean, false) then
    perform public._war_rate(m.room_key, w, l);
  end if;
  -- 하루 미션: 판이 기록될 때 한 번. 판당 코인과 같은 기준을 사람마다 본다 (_coin_play_ok: 바로 끝낸 판은 세지 않는다)   -- 바뀐 곳
  if not public._coin_play_ok(m.blue, 'war', 'pvp:' || p_room) then m.mission_stats := jsonb_set(m.mission_stats, '{0}', 'null'); end if;
  if not public._coin_play_ok(m.red, 'war', 'pvp:' || p_room) then m.mission_stats := jsonb_set(m.mission_stats, '{1}', 'null'); end if;
  perform public._war_pvp_missions(m);
  return out;
end $$;
revoke all on function public._war_pvp_record(text) from public, anon, authenticated;
