-- 엘리멘탈 나이츠: 해피코인으로 사기 (월정액 · 시즌 패스 · 꾸러미, 1 코인 = 100원 — 값은 그 게임의 숫자표).
-- 게임 기록은 다른 데이터베이스에 있다. 그 게임의 Edge Function(sia-pay)이 산 사람의 토큰으로 아래 두 함수를 부른다:
--   knights_wallet(주문 번호들): 남은 코인 + 그 가운데 이미 낸 주문과 낸 코인 (낸 뒤 끊겼을 때 그 게임이 물건을 마저 주려고)
--   knights_pay(주문 번호, 코인): 지갑에서 쓴다. 같은 주문 번호로는 한 번만 빠지고, 다시 부르면 그때 낸 코인을 알려 준다
-- 사람이 직접 불러도 자기 코인만 쓴다. 낸 값이 주문과 맞는지는 그 게임이 확인한다 (다르면 아무것도 주지 않는다).
-- 쓴 기록은 sia_coin_spends (game 'knights', ref = 주문 번호).

create or replace function public.knights_wallet(p_refs uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._require_open('knights');
  if cardinality(p_refs) > 100 then raise exception 'bad order'; end if;
  perform public._ensure_wallet(me);
  return jsonb_build_object(
    'coins', (select sia_coins from public.wallets where user_id = me),
    'paid', coalesce((select jsonb_object_agg(ref, amount) from public.sia_coin_spends
                      where user_id = me and game = 'knights' and ref = any(p_refs::text[])), '{}'::jsonb));
end $$;
revoke all on function public.knights_wallet(uuid[]) from public, anon, authenticated;
grant execute on function public.knights_wallet(uuid[]) to authenticated;

create or replace function public.knights_pay(p_ref uuid, p_amount int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  bal bigint;
  done int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._require_open('knights');
  if p_ref is null or p_amount is null or p_amount < 1 or p_amount > 1000 then raise exception 'bad order'; end if;
  perform public._ensure_wallet(me);
  -- 지갑 줄을 먼저 잠가서 같은 주문이 동시에 두 번 와도 한 번만 빠진다
  select sia_coins into bal from public.wallets where user_id = me for update;
  select amount into done from public.sia_coin_spends where user_id = me and game = 'knights' and ref = p_ref::text;
  if done is null then
    if bal < p_amount then return jsonb_build_object('ok', false, 'reason', 'coin', 'coins', bal); end if;
    perform public._spend_sia_coin(me, p_amount, 'knights', p_ref::text);
    bal := bal - p_amount;
    done := p_amount;
  end if;
  return jsonb_build_object('ok', true, 'coins', bal, 'paid', done);
end $$;
revoke all on function public.knights_pay(uuid, int) from public, anon, authenticated;
grant execute on function public.knights_pay(uuid, int) to authenticated;
