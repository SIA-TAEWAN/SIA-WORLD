-- 시아에이스: 쉬움 난이도를 없앴다 (12-01 #136) — 배포 전에 열린 탭이 쉬움으로 판을 시작하지 못하게 서버도 막는다.
-- 보스 러시 · 끝없는 모드 기록은 난이도와 상관없이 한 줄이라, 쉬움 판이 그 랭킹에 올라가던 길을 닫는다.
-- 예전 줄(ace_runs.difficulty = 'easy', ace_records 'arcade_easy')은 그대로 둔다 (열 검사도 그대로).
-- 121 의 ace_start 와 같고 난이도 목록만 ('normal', 'hard').

create or replace function public.ace_start(p_mode text, p_difficulty text, p_ship text, p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.ace_profiles; adm boolean; u int; rid uuid;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('arcade', 'rush', 'endless') or p_difficulty is null or p_difficulty not in ('normal', 'hard') then raise exception 'bad mode'; end if;
  r := public._ace_row(me);
  adm := public._ace_is_admin(me);
  -- 모드 열림: 보스 러시 = 아케이드 전체 클리어, 끝없는 모드 = 스테이지 6 클리어
  if not adm and ((p_mode = 'rush' and not r.all_clear) or (p_mode = 'endless' and r.cleared < 6)) then raise exception 'locked mode'; end if;
  -- 기체
  u := public._ace_ship_unlock(p_ship);
  if u is null then raise exception 'bad ship'; end if;
  if u < 0 then perform public._check_character(me, p_ship, 'ace');
  elsif not adm and r.cleared < u then raise exception 'locked ship'; end if;
  -- 아케이드는 1스테이지부터 (관리자는 시험용으로 어디서든)
  if p_mode = 'arcade' and (p_stage is null or p_stage < 1 or p_stage > 12 or (p_stage <> 1 and not adm)) then raise exception 'bad stage'; end if;
  -- 오래된 판 정리 (끝을 보내지 않은 판은 하루가 지나면 지운다)
  delete from public.ace_runs where user_id = me and started_at < now() - interval '1 day';
  insert into public.ace_runs (user_id, mode, difficulty, ship, first_stage, stage_at)
    values (me, p_mode, p_difficulty, p_ship, coalesce(p_stage, 1), coalesce(p_stage, 1))
    returning ace_runs.id into rid;
  return jsonb_build_object('run', rid);
end $$;
revoke all on function public.ace_start(text, text, text, int) from public, anon;
grant execute on function public.ace_start(text, text, text, int) to authenticated;
