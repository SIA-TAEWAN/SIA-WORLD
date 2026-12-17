-- 시아월드 캐릭터는 본인이 지우지 못하게 (2026-12-17 주인). 관리자의 admin_delete_character(가짜 계정 정리)는 그대로다.
-- delete_my_character 는 20261217070123_character_delete.sql 그대로 + 맨 앞에서 설정을 본다:
--   app_settings 'character_self_delete' = true 일 때만 지운다 (기본 false → 'delete disabled'). 다시 켜려면 그 줄만 true 로.
-- 화면(index.html)의 '캐릭터 삭제' 링크도 숨긴다.
insert into public.app_settings (key, value) values ('character_self_delete', 'false'::jsonb) on conflict (key) do nothing;

create or replace function public.delete_my_character(p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  cur text;
  adm boolean;
begin
  if uid is null then raise exception 'not logged in'; end if;
  -- 주인 2026-12-17: 본인 삭제는 꺼 둔다. app_settings 'character_self_delete' 가 true 일 때만 된다
  if coalesce((select value from public.app_settings where key = 'character_self_delete'), 'false'::jsonb) <> 'true'::jsonb then
    raise exception 'delete disabled';
  end if;
  select is_admin into adm from public.profiles where id = uid;
  if not found then raise exception 'no character'; end if;
  select u.encrypted_password into cur from auth.users u where u.id = uid;
  if not found then raise exception 'not logged in'; end if;
  if coalesce(p_password, '') = '' or cur is null or cur <> crypt(p_password, cur) then raise exception 'wrong password'; end if;
  if adm then raise exception 'admin cannot'; end if;
  if exists (select 1 from public.character_resets c where c.user_id = uid and not c.by_admin and c.at > now() - interval '24 hours') then
    raise exception 'too soon';
  end if;
  perform public._delete_character(uid, false);
end $$;
revoke all on function public.delete_my_character(text) from public, anon;
grant execute on function public.delete_my_character(text) to authenticated;
