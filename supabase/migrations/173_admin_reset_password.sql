-- 173: 관리자가 로비에서 계정의 비밀번호를 초기화한다 (초기화하면 비밀번호 = 그 계정의 아이디)
-- · admin_list_accounts()        관리자만: 모든 계정의 id · 아이디 · 닉네임 (아이디는 남에게 안 보이는 열이라(098) 함수로만)
-- · admin_reset_password(p_user) 관리자만: auth.users 의 비밀번호를 아이디로 바꾼다. 바꾼 계정의 아이디를 돌려준다
-- 로그인은 Supabase Auth 가 bcrypt 로 확인하므로 같은 방식(crypt + gen_salt('bf'))으로 넣는다.
-- 아이디는 4~16자라 가입 때의 '6자 이상'보다 짧을 수 있지만, 로그인은 길이를 따지지 않는다.

create or replace function public.admin_list_accounts()
returns table (id uuid, login_id text, nickname text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin) then raise exception 'not admin'; end if;
  return query select p.id, p.login_id, p.nickname from public.profiles p order by p.login_id;
end $$;
revoke all on function public.admin_list_accounts() from public, anon;
grant execute on function public.admin_list_accounts() to authenticated;

create or replace function public.admin_reset_password(p_user uuid)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare lid text;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin) then raise exception 'not admin'; end if;
  select p.login_id into lid from public.profiles p where p.id = p_user;
  if lid is null then raise exception 'user not found'; end if;
  update auth.users set encrypted_password = crypt(lid, gen_salt('bf', 10)), updated_at = now() where id = p_user;
  if not found then raise exception 'user not found'; end if;
  return lid;
end $$;
revoke all on function public.admin_reset_password(uuid) from public, anon;
grant execute on function public.admin_reset_password(uuid) to authenticated;
