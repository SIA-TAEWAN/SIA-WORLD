-- 멈춘 종: 보스 기록 도전이 '깬 것이 서버에 없는 저장' 에서 조용히 거절되던 것 (← 20261227093000_ebell.sql 의 ebell_finish)
--
-- 깬 구역은 다시 싸우지 않으므로, 깼을 때의 끝내기가 서버에 닿지 못한 저장(연결이 끊겼던 판)은 ebell_cleared 를 채울 길이 없었다.
-- 기기는 제 저장만 보고 기록 도전을 열어 "내 기록" 을 보여 주는데, 서버는 locked zone 으로 거절해 랭킹에는 오르지 않았다.
-- 바뀐 것은 그 한 곳뿐이다: 이긴 기록 도전은 거절하지 않고 깬 것으로 같이 적는다. 시간 · 값 검사는 그대로다.

create or replace function public.ebell_finish(p_run uuid, p_won boolean, p_secs int, p_challenge boolean, p_diff int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); ru public.ebell_runs; z record; elapsed numeric; first boolean := false; better boolean := false; got boolean := false; n int; lo int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into ru from public.ebell_runs where id = p_run and user_id = me for update;
  if not found then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  select * into z from public._ebell_zones() x where x.zone = ru.zone;
  if p_won is null or p_secs is null or p_challenge is null or p_diff is null or p_diff not between 0 and 2 or p_secs not between 0 and 3600 then raise exception 'bad result'; end if;
  if p_challenge and z.kind <> 'boss' then raise exception 'bad result'; end if;
  -- 이긴 판의 가장 짧은 시간: 보스는 20초 (자동 조종으로 가장 빠른 것이 40초대), 그 밖의 구역은 8초
  lo := case when z.kind = 'boss' then 20 else 8 end;
  if p_won and p_secs < lo then raise exception 'bad result'; end if;
  -- 서버가 잰 시간: 싸운 시간보다 짧을 수 없다 (여유 3초). 대화 · 멈춘 시간이 있어 길 수는 있다
  elapsed := extract(epoch from (now() - ru.started_at));
  if elapsed < p_secs - 3 then raise exception 'too early'; end if;
  if elapsed > 21600 then raise exception 'too late'; end if;

  update public.ebell_runs set finished_at = now(), won = p_won, secs = p_secs, challenge = p_challenge where id = ru.id;
  if p_won then
    if p_challenge then
      -- 기록 도전은 깬 보스에서만 열린다 (기기가 그렇게 연다). 깬 것이 서버에 안 적힌 채(그때 연결이 끊겼던 저장)로 온 도전은
      -- 거절하지 않고 깬 것으로 같이 적는다: 깬 기록도 어차피 기기가 알려 주는 값이라, 거절해도 막는 것이 없고 그 저장은 영영 기록을 못 올린다
      insert into public.ebell_cleared (user_id, zone) values (me, ru.zone) on conflict do nothing;
      insert into public.ebell_best as b (user_id, zone, secs) values (me, ru.zone, p_secs)
        on conflict (user_id, zone) do update set secs = excluded.secs, achieved_at = now() where excluded.secs < b.secs;
      get diagnostics n = row_count; better := n > 0;
    else
      insert into public.ebell_cleared (user_id, zone) values (me, ru.zone) on conflict do nothing;
      get diagnostics n = row_count; first := n > 0;
    end if;
    -- 해피코인: 처음 깬 구역 · 이긴 보스 (서버 시간 60초 · 간격 · 하루 한도 · 새 계정 잠금은 _grant_sia_coin 안에서)
    if first or z.kind = 'boss' then got := public._grant_sia_coin(me, 'ebell', 'run:' || ru.id::text); end if;
  end if;
  return jsonb_build_object('gotCoin', got, 'first', first, 'newBest', better,
    'place', (select r.place from public.ebell_ranking r where r.user_id = me),
    'coins', (select w.sia_coins from public.wallets w where w.user_id = me));
end $$;
revoke all on function public.ebell_finish(uuid, boolean, int, boolean, int) from public, anon;
grant execute on function public.ebell_finish(uuid, boolean, int, boolean, int) to authenticated;
