-- 126: 시아집사 — 관리자 계정(profiles.is_admin, 시험용)은 게임에 들어올 때마다(nyang_state(p_entry => true))
--   엽전(nyang_profiles.coins)과 시아코인(wallets.sia_coins)이 10,000 으로 맞춰진다.
--   102(돌격대·핑거·열두길) · 048 디펜스 · 055 서바이벌 · 099 마을과 같은 방식. 일반 사용자는 영향이 없다.
--   nyang_state 는 123 그대로 옮기고 관리자 갈래만 더한다 (권한 · security definer · search_path 도 같다).
--   잠금 순서: _nyang_me 가 지갑을 만들고 프로필 줄을 잠근 뒤 지갑 — 다른 집사 RPC(_nyang_pay)와 같다.

create or replace function public.nyang_state(p_entry boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._nyang_me(); t bigint := public._nyang_now(); c public.nyang_cats; v_away bigint := 0; va bigint;
begin
  for c in select * from public.nyang_cats where user_id = me order by slot for update loop
    c := public._nyang_settle(c, t);
    -- 고양이마다 선물을 물어 왔는지 (rules.ts 의 rollPresent)
    if p_entry then c := public._nyang_roll_present(me, c, t); end if;
    perform public._nyang_save(c);
  end loop;
  if p_entry then
    select visit_at into va from public.nyang_profiles where user_id = me;
    v_away := case when va > 0 then greatest(0, t - va) else 0 end;
    update public.nyang_profiles set visit_at = t where user_id = me;
  end if;
  perform public._nyang_pay(me);
  -- 126: 관리자 계정(시험용)은 들어올 때마다 엽전과 시아코인을 1만으로 맞춘다 — 밀린 시아코인을 준 뒤에, 화면에 1만이 보이게 (102 의 다른 게임과 같은 방식)
  if p_entry and exists (select 1 from public.profiles where id = me and is_admin) then
    update public.nyang_profiles set coins = 10000 where user_id = me;
    update public.wallets set sia_coins = 10000 where user_id = me;
  end if;
  return jsonb_build_object('state', public._nyang_json(me, t), 'away', v_away);
end $$;
revoke all on function public.nyang_state(boolean) from public, anon;
grant execute on function public.nyang_state(boolean) to authenticated;
