-- 계정 목록을 최근 가입 순으로 (주인 2026-12-18: 운영자 페이지 '해피월드 → 계정')
--  admin_list_accounts() 가 가입 시각(created_at)도 돌려주고, 최근에 가입한 사람이 위로 온다.
--  가입 시각 = 로그인 계정(auth.users)을 만든 때 — 캐릭터를 지우고 다시 만들어도 바뀌지 않는다. 없으면 프로필을 만든 때.
--  돌려주는 열이 바뀌어 create or replace 로는 안 된다 (20261218014428_admin_ops.sql 의 정의를 지우고 다시 만든다).
drop function if exists public.admin_list_accounts();
create function public.admin_list_accounts()
returns table (id uuid, login_id text, nickname text, is_admin boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin) then raise exception 'not admin'; end if;
  return query
    select p.id, p.login_id, p.nickname, p.is_admin, coalesce(u.created_at, p.created_at)
    from public.profiles p left join auth.users u on u.id = p.id
    order by coalesce(u.created_at, p.created_at) desc nulls last, p.login_id;
end $$;
revoke all on function public.admin_list_accounts() from public, anon;
grant execute on function public.admin_list_accounts() to authenticated;
