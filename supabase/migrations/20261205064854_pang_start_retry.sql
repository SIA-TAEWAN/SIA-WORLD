-- 시아팡팡: '시작을 다시 누른 것'은 같은 시작 요청(p_try)일 때만 같은 판을 돌려준다 (전체검사 12-05).
-- 119 · 179 는 2분 안에 같은 스테이지를 다시 시작하면 목숨을 받지 않고 같은 판을 새 시드로 돌려줬다. 그 뜻은 '시간초과로 못 받은 시작'
-- 이었지만, 다시 하기 · 지도로 갔다 다시 시작해도 똑같이 공짜 새 판이 돼 판 고르기가 됐다 (다른 기기 · 탭의 판 시드도 바꿔 버렸다).
-- 이제 화면은 시작 요청마다 p_try(uuid)를 만들고, 답을 받지 못했을 때만 같은 p_try 로 다시 보낸다 → 같은 판 · 같은 시드 · 목숨 그대로.
-- p_try 가 없거나(옛 화면) 다르면 새 판 (목숨 하나).
alter table public.pang_runs add column if not exists try_id uuid;

drop function if exists public.pang_start(int);
create or replace function public.pang_start(p_stage int, p_try uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.pang_profiles; rid uuid; sd bigint; lv record; adm boolean; left_ int; at timestamptz; nxt int;
begin
  perform public._require_open('pang');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_stage is null or p_stage < 1 or p_stage > public._pang_last() or not exists (select 1 from public._pang_stages where stage = p_stage) then raise exception 'bad stage'; end if;
  r := public._pang_row(me);
  adm := public._pang_is_admin(me);
  if not adm and p_stage > public._pang_open(r.stars) then raise exception 'locked stage'; end if;
  -- _pang_refill 이 pang_profiles 줄을 잠근다 → 같은 사람의 시작은 한 번에 하나씩 (아래 재시도 확인도 그 뒤)
  select * into lv from public._pang_refill(me);
  left_ := lv.o_lives; nxt := lv.o_next;
  -- 같은 시작 요청을 다시 보낸 것 (답을 받지 못함): 2분 안에 그 요청으로 시작한, 끝나지 않은 판을 그대로 돌려준다
  if p_try is not null then
    select pr.id, pr.seed into rid, sd from public.pang_runs pr
      where pr.user_id = me and pr.try_id = p_try and pr.stage = p_stage and pr.finished_at is null and pr.seed is not null
        and pr.started_at > now() - interval '2 minutes'
      limit 1;
    if rid is not null then
      return jsonb_build_object('run', rid, 'seed', sd, 'lives', left_, 'nextLife', nxt);
    end if;
  end if;
  if not adm then
    if left_ < 1 then raise exception 'no lives'; end if;
    select lives_at into at from public.pang_profiles where user_id = me;
    left_ := left_ - 1;
    update public.pang_profiles set lives = left_, lives_at = coalesce(at, now()) where user_id = me;
    if at is null then nxt := (public._pang_lives_const()->>'regenSec')::int; end if;
  end if;
  delete from public.pang_runs where user_id = me and started_at < now() - interval '1 day';
  sd := floor(random() * 4294967296)::bigint;
  insert into public.pang_runs (user_id, stage, seed, try_id) values (me, p_stage, sd, p_try) returning pang_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'lives', left_, 'nextLife', nxt);
end $$;
revoke all on function public.pang_start(int, uuid) from public, anon;
grant execute on function public.pang_start(int, uuid) to authenticated;
