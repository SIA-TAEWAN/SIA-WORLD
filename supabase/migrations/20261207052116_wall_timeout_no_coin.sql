-- 시아벽바둑: 시간을 3번 넘겨 진 사람(자리를 비운 사람)도 나간 사람과 같게 패만 — 시아코인 · 판 수 없음 (PRD: 나간 사람은 코인 없음).
-- 1:1 의 진 쪽, AI 판의 사람 모두. 나머지는 20261205143037_wall.sql 의 wall_record 그대로.
create or replace function public.wall_record(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  g public.wall_games; t timestamptz := clock_timestamp(); res jsonb; win int; reason text;
  players uuid[]; seat int; uid uuid; n int; ok boolean := true; coins jsonb := '{}'::jsonb; got boolean;
begin
  select * into g from public.wall_games where id = p_id for update;
  if not found or g.status <> 'done' or g.recorded then return jsonb_build_object('status', 'none'); end if;
  update public.wall_games set recorded = true, updated_at = t where id = p_id;
  res := g.state->'result';
  if res is null or g.started_at is null then return jsonb_build_object('status', 'none'); end if;
  if coalesce(g.done_at, t) - g.started_at < interval '20 seconds' then return jsonb_build_object('status', 'short'); end if;
  win := case when jsonb_typeof(res->'winner') = 'number' then (res->>'winner')::int else null end;
  if win is null then return jsonb_build_object('status', 'draw'); end if;
  if g.kind = 'ai' and g.level not in ('normal', 'hard') then return jsonb_build_object('status', 'easy'); end if;
  reason := coalesce(res->>'reason', '');
  players := array[g.host, g.guest];

  if g.kind = 'ai' then
    -- 하루(한국 시간) 30판까지 (시아탱크 AI 대전과 같다)
    perform pg_advisory_xact_lock(hashtext('wall-ai:' || g.host::text));
    select count(*) into n from public.wall_games
    where host = g.host and kind = 'ai' and counted and done_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul');
    ok := n < 30;
    if not ok then return jsonb_build_object('status', 'limit'); end if;
    update public.wall_games set counted = true where id = p_id;
    perform public._wall_add(g.host, win = 0, t);
    -- 나가거나 시간을 3번 넘겨 진 사람은 패만 (AI 는 나가지도 시간을 넘기지도 않는다)
    if not (reason in ('leave', 'timeout') and win <> 0) then
      got := public._grant_sia_coin(g.host, 'wall', 'ai:' || g.id::text);
      coins := jsonb_build_object(g.host::text, got);
      perform public._count_play(g.host, 'wall');
    end if;
    return jsonb_build_object('status', 'done', 'coins', coins);
  end if;

  update public.wall_games set counted = true where id = p_id;
  for seat in 0..1 loop
    uid := players[seat + 1];
    continue when uid is null;
    perform public._wall_add(uid, win = seat, t);
    -- 나가거나 시간을 3번 넘겨 진 사람은 시아코인 · 판 수 없이 패만
    continue when reason in ('leave', 'timeout') and win <> seat;
    got := public._grant_sia_coin(uid, 'wall', 'pvp:' || g.id::text);
    coins := coins || jsonb_build_object(uid::text, got);
    perform public._count_play(uid, 'wall');
  end loop;
  return jsonb_build_object('status', 'done', 'coins', coins);
end $$;
revoke all on function public.wall_record(uuid) from public, anon, authenticated;
grant execute on function public.wall_record(uuid) to service_role;
