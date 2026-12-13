-- 출석 칩 · 냥 보상 10,000 → 30,000 (2026-12-13 주인 요청). 나머지는 20261207020547_attendance_coins.sql 그대로.
-- 출석: 오늘(한국 시간) 처음이면 시아코인 10 (+ 7일마다 100), 칩 · 냥 각 +30,000 (가입한 날 빼고)
-- → { granted (칩 · 냥을 받았나), siaDaily, siaBonus, siaGot, streak, chips, nyang, siaCoins, ... }
create or replace function public.claim_attendance() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); w public.wallets; today date := public._kst_today();
  got boolean := false; st int; daily int := 0; bonus int := 0; n int;
begin
  if me is null then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  -- 같은 사람의 출석은 한 번에 하나씩 (아래 확인이 겹치지 않게)
  select * into w from public.wallets where user_id = me for update;
  if not exists (select 1 from public.attendance_logs where user_id = me and day = today) then
    -- 연속 일수: 어제 받았으면 +1, 오늘 이미 칩 · 냥을 받은 것으로 친 날(가입한 날)이면 지금 일수 그대로(최소 1), 아니면 1
    st := case
      when w.last_attendance_date = today - 1 then greatest(w.attendance_streak, 1) + 1
      when w.last_attendance_date = today then greatest(w.attendance_streak, 1)
      else 1 end;
    daily := public._attendance_daily_coins();
    bonus := public._attendance_bonus(st);
    insert into public.attendance_logs (user_id, day, streak, sia_bonus)
    values (me, today, st, daily + bonus)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n = 0 then
      daily := 0; bonus := 0;
    else
      got := w.last_attendance_date is distinct from today;
      update public.wallets set
        sia_coins = sia_coins + daily + bonus,
        chips = chips + case when got then 30000 else 0 end,
        nyang = nyang + case when got then 30000 else 0 end,
        last_attendance_date = today, attendance_streak = st
      where user_id = me returning * into w;
      if got then
        insert into public.wallet_logs (user_id, currency, amount, reason)
        values (me, 'chips', 30000, 'attendance'), (me, 'nyang', 30000, 'attendance');
      end if;
    end if;
  end if;
  return public._wallet_json(w) || jsonb_build_object('granted', got, 'siaDaily', daily, 'siaBonus', bonus, 'siaGot', daily + bonus);
end $$;
revoke all on function public.claim_attendance() from public, anon;
grant execute on function public.claim_attendance() to authenticated;
