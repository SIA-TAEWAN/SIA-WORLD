-- 출석 체크 시아코인 (로비 출석 카드 — shared/attendance.js)
--
-- 하루(한국 시간, _kst_today() = daily_today() 와 같은 날) 한 번 출석하면 시아코인 10개.
-- 연속 출석 7일째 · 14일째 · 21일째 … (7의 배수인 날)에는 100개를 더 준다. 하루라도 빠지면 연속 1일부터.
-- 칩 · 냥 +10,000 출석 보너스는 그대로 (가입한 날은 _ensure_wallet 이 받은 것으로 쳐서 칩 · 냥은 주지 않는다).
--
-- 바뀐 점 (092_attendance_streak_notice.sql 대비):
--   · 시아코인: 3일째 1개 · 7일마다 3개 → 매일 10개 + 7일마다 100개
--   · 가입한 날에도 시아코인 10개 (연속 1일째). 오늘 attendance_logs 줄이 없으면 시아코인을 준다 —
--     칩 · 냥은 예전처럼 last_attendance_date 가 오늘이 아닐 때만.
--   · 같은 날 두 번 주지 않는 잠금: 지갑 줄 for update (같은 사람의 호출을 한 줄로 세움) + attendance_logs (user_id, day) 기본 키.
--   · 코인은 wallets.sia_coins 에 바로 더한다 (sia_coin_logs 에 넣지 않는다: 그 표는 '게임 한 판' 기록이라
--     my_play_counts · 랭킹 탭 순서 · 주말 이벤트 판정 · 15초 / 하루 100개 제한에 잡히면 안 된다).
--   · attendance_logs.sia_bonus = 그날 준 시아코인 전부 (10 + 보너스).
--   · 결과에 siaDaily(오늘 받은 기본 코인) · siaBonus(연속 보너스) · siaGot(합) 를 더한다.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _attendance_bonus(int)   ← 092_attendance_streak_notice.sql
--   claim_attendance()       ← 092_attendance_streak_notice.sql

-- 매일 주는 시아코인 (shared/wallet.js 의 ATTEND_DAILY_COINS 와 같다)
create or replace function public._attendance_daily_coins() returns int
language sql immutable as $$ select 10 $$;
revoke all on function public._attendance_daily_coins() from public, anon, authenticated;

-- 연속 N일째에 더 주는 시아코인: 7의 배수인 날 100 (shared/wallet.js 의 attendanceBonus 와 같다)
create or replace function public._attendance_bonus(p_streak int) returns int
language sql immutable as $$
  select case when p_streak is null or p_streak <= 0 then 0 when p_streak % 7 = 0 then 100 else 0 end
$$;
revoke all on function public._attendance_bonus(int) from public, anon, authenticated;

-- 출석: 오늘(한국 시간) 처음이면 시아코인 10 (+ 7일마다 100), 칩 · 냥 각 +10,000 (가입한 날 빼고)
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
        chips = chips + case when got then 10000 else 0 end,
        nyang = nyang + case when got then 10000 else 0 end,
        last_attendance_date = today, attendance_streak = st
      where user_id = me returning * into w;
      if got then
        insert into public.wallet_logs (user_id, currency, amount, reason)
        values (me, 'chips', 10000, 'attendance'), (me, 'nyang', 10000, 'attendance');
      end if;
    end if;
  end if;
  return public._wallet_json(w) || jsonb_build_object('granted', got, 'siaDaily', daily, 'siaBonus', bonus, 'siaGot', daily + bonus);
end $$;
revoke all on function public.claim_attendance() from public, anon;
grant execute on function public.claim_attendance() to authenticated;
