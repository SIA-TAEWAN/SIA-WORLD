-- 174: 내 비밀번호 바꾸기 (로비 닉네임 창의 '🔑 비밀번호 바꾸기')
-- change_password(p_old, p_new): 지금 비밀번호가 맞으면 새 비밀번호로 바꾼다. 로그인돼 있는 기기는 그대로다.
--   오류: 'not logged in' · 'wrong password' · 'bad password' (새 비밀번호 6~72자, 가입과 같은 아래쪽 한도 · bcrypt 가 보는 길이)
-- 관리자 초기화(173)로 비밀번호가 아이디와 같아진 사람이 스스로 다시 바꾸는 길이다.

create or replace function public.change_password(p_old text, p_new text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  cur text;
begin
  if uid is null then raise exception 'not logged in'; end if;
  select u.encrypted_password into cur from auth.users u where u.id = uid for update;
  if not found then raise exception 'not logged in'; end if;
  if coalesce(p_old, '') = '' or cur is null or cur <> crypt(p_old, cur) then raise exception 'wrong password'; end if;
  if char_length(coalesce(p_new, '')) not between 6 and 72 then raise exception 'bad password'; end if;
  update auth.users set encrypted_password = crypt(p_new, gen_salt('bf', 10)), updated_at = now() where id = uid;
end $$;
revoke all on function public.change_password(text, text) from public, anon;
grant execute on function public.change_password(text, text) to authenticated;
