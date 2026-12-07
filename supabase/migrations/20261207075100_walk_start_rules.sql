-- 시아산책: walk_start 가 기기의 규칙 판(WALK_RULES)을 받아, 서버와 다르면 목숨을 쓰기 전에 'old rules' 로 거절한다 (2026-12-07 검사).
--   예전에는 탭을 연 뒤 새 규칙이 배포되면 walk_start 가 목숨을 하나 깎고, 판을 다 한 뒤 walk-finish 가 'old rules' 로 버렸다.
-- 189 의 정의 그대로 + p_rules (기본 null = 검사 안 함: 이 배포 전에 연 탭은 규칙 판이 같아 그대로 시작된다).
-- 인자가 하나 늘어 예전 (int, text) 함수는 지운다 (두 개가 있으면 이름 붙인 2인자 호출이 어느 쪽인지 모른다).

drop function if exists public.walk_start(int, text);

create or replace function public.walk_start(p_stage int default null, p_character text default 'rat', p_rules int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.walk_profiles; adm boolean; lv record; left_ int; nxt int; at timestamptz; rid uuid; sd bigint;
  k jsonb := public._walk_const(); n int := (k->>'stages')::int;
begin
  perform public._require_open('walk');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 이 탭의 규칙 판이 서버와 다르면 목숨을 쓰기 전에 거절 (끝을 보내면 walk-finish 가 'old rules' 로 버린다)
  if p_rules is not null and p_rules <> (k->>'rules')::int then raise exception 'old rules'; end if;
  if p_stage is not null and (p_stage < 1 or p_stage > n) then raise exception 'bad stage'; end if;
  perform public._check_character(me, p_character, 'walk');
  r := public._walk_row(me);
  adm := public._walk_is_admin(me);
  if not adm then
    if p_stage is null and r.cleared < n then raise exception 'locked endless'; end if;
    if p_stage is not null and p_stage > r.cleared + 1 then raise exception 'locked stage'; end if;
    if p_character = any(public._walk_zodiac()) and not (p_character = any(public._walk_unlocked(r.cleared, false))) then
      raise exception 'locked character';
    end if;
  end if;
  select * into lv from public._walk_refill(me);
  left_ := lv.o_lives; nxt := lv.o_next;
  if not adm then
    if left_ < 1 then raise exception 'no lives'; end if;
    select lives_at into at from public.walk_profiles where user_id = me;
    left_ := left_ - 1;
    update public.walk_profiles set lives = left_, lives_at = coalesce(at, now()) where user_id = me;
    if at is null then nxt := (k->>'regenSec')::int; end if;
  end if;
  perform public._walk_pay_owed(me);
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.walk_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  sd := floor(random() * 2147483647)::bigint;
  insert into public.walk_runs (user_id, stage, seed, character) values (me, p_stage, sd, p_character) returning walk_runs.id into rid;
  update public.walk_profiles set character = p_character, updated_at = now() where user_id = me;
  return jsonb_build_object('run', rid, 'stage', p_stage, 'seed', sd, 'lives', left_, 'nextLife', nxt);
end $$;
revoke all on function public.walk_start(int, text, int) from public, anon;
grant execute on function public.walk_start(int, text, int) to authenticated;
