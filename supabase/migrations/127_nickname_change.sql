-- 127: 로비에서 닉네임 바꾸기 (2026-11-30)
-- set_nickname(p_nickname): 내 닉네임을 바꾼다. 규칙은 가입과 같다 (한글·영문·숫자 2~8자, 겹치면 안 된다 — profiles 의 check · unique).
--   오류: 'not logged in' · 'bad nickname' · 'nickname taken'. 같은 닉네임이면 아무것도 하지 않고 그대로 돌려준다.
-- 지금까지는 열 권한(015: grant update (nickname))으로 직접 고칠 수 있었다 → 서버 함수로만 바꾸게 막는다 (상태 변경은 security definer 함수로).
-- 방 자리(game_seats.nickname)처럼 그때 이름을 적어 둔 곳은 그대로다 (다음 판부터 새 이름).

create or replace function public.set_nickname(p_nickname text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  nick text := trim(coalesce(p_nickname, ''));
  cur text;
begin
  if uid is null then
    raise exception 'not logged in';
  end if;
  if nick !~ '^[가-힣a-zA-Z0-9]{2,8}$' then
    raise exception 'bad nickname';
  end if;
  select nickname into cur from public.profiles where id = uid for update;
  if not found then
    raise exception 'not logged in';
  end if;
  if cur = nick then
    return nick;
  end if;
  if exists (select 1 from public.profiles where nickname = nick and id <> uid) then
    raise exception 'nickname taken';
  end if;
  begin
    update public.profiles set nickname = nick where id = uid;
  exception when unique_violation then
    raise exception 'nickname taken';
  end;
  return nick;
end;
$$;

revoke all on function public.set_nickname(text) from public, anon;
grant execute on function public.set_nickname(text) to authenticated;

revoke update on public.profiles from anon, authenticated;
revoke update (nickname) on public.profiles from anon, authenticated;
