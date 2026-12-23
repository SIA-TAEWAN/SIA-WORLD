-- 무료 충전 횟수 하루 3번 → 5번 (칩 · 냥 따로, 2026-12-23, 주인 요청).
-- 한 번에 30,000, 잔액 조건(최소 입장 금액 · 10,000 보다 적을 때), 관리자는 제한 없음은 그대로.
-- _wallet_json 은 108_admin_refill.sql, refill 은 20261213004139_refill_30000.sql 을 그대로 옮기고 3 만 5 로 바꿨다.

create or replace function public._wallet_json(w public.wallets) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'chips', w.chips,
    'nyang', w.nyang,
    'siaCoins', w.sia_coins,
    'chipsRefillsLeft', case when w.refill_date = public._kst_today() then greatest(0, 5 - w.chips_refills_today) else 5 end,
    'nyangRefillsLeft', case when w.refill_date = public._kst_today() then greatest(0, 5 - w.nyang_refills_today) else 5 end,
    'streak', case when w.last_attendance_date >= public._kst_today() - 1 then greatest(w.attendance_streak, 1) else 0 end,
    'refillUnlimited', exists (select 1 from public.profiles p where p.id = w.user_id and p.is_admin)
  )
$$;
revoke all on function public._wallet_json(public.wallets) from public, anon, authenticated;

create or replace function public.refill(p_currency text, p_min_required bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w public.wallets; today date := public._kst_today(); bal bigint; used int; added bigint := 30000; need bigint;
  admin boolean;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if p_currency not in ('chips', 'nyang') then raise exception 'bad currency'; end if;
  admin := exists (select 1 from public.profiles where id = auth.uid() and is_admin);
  select r.base_unit * 50 into need from public.room_seats s join public.game_rooms r on r.id = s.room_id
  where s.user_id = auth.uid() and not s.left_game
    and (case when r.game = 'matgo' then 'nyang' else 'chips' end) = p_currency
  limit 1;
  need := coalesce(need, 5000);
  perform public._ensure_wallet(auth.uid());
  select * into w from public.wallets where user_id = auth.uid() for update;
  if w.refill_date is distinct from today then
    update public.wallets set chips_refills_today = 0, nyang_refills_today = 0, refill_date = today
    where user_id = auth.uid() returning * into w;
  end if;
  bal := case when p_currency = 'chips' then w.chips else w.nyang end;
  used := case when p_currency = 'chips' then w.chips_refills_today else w.nyang_refills_today end;
  if bal >= need or bal >= 10000 then
    return public._wallet_json(w) || jsonb_build_object('ok', false, 'reason', 'enough');
  end if;
  if used >= 5 and not admin then
    return public._wallet_json(w) || jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  if p_currency = 'chips' then
    update public.wallets set chips = chips + added, chips_refills_today = chips_refills_today + 1 where user_id = auth.uid() returning * into w;
  else
    update public.wallets set nyang = nyang + added, nyang_refills_today = nyang_refills_today + 1 where user_id = auth.uid() returning * into w;
  end if;
  insert into public.wallet_logs (user_id, currency, amount, reason) values (auth.uid(), p_currency, added, 'refill');
  return public._wallet_json(w) || jsonb_build_object('ok', true, 'added', added);
end $$;
revoke all on function public.refill(text, bigint) from public, anon;
grant execute on function public.refill(text, bigint) to authenticated;
