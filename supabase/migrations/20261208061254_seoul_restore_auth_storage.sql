-- 서울 이전(2026-12-08) 뒤 되살리기: public 밖 스키마에 걸려 있던 것들은 스키마 덤프에 들어가지 않아
-- 새 프로젝트에 빠졌고, 마이그레이션 기록은 '이미 적용'으로 옮겨져 db push 도 다시 돌리지 않았다.
--  1. auth.users 의 가입 트리거 on_auth_user_created (015) — 없으면 새로 가입한 사람의 profiles 가 안 생긴다.
--  2. storage.objects 의 nyang-photos 권한 4개 (20261207013004) — 없으면 시아집사 사진 그림을 못 올린다.
-- 둘 다 원래 정의 그대로, 여러 번 돌려도 같다. auth / storage 스키마가 없는 곳(PGlite 검사)에서는 건너뛴다.

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'auth') then return; end if;
  drop trigger if exists on_auth_user_created on auth.users;
  create trigger on_auth_user_created after insert on auth.users
    for each row execute function public.handle_new_user();
end $$;

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then return; end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('nyang-photos', 'nyang-photos', false, 524288, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = 524288, allowed_mime_types = array['image/jpeg'];

  drop policy if exists nyang_photos_select on storage.objects;
  drop policy if exists nyang_photos_insert on storage.objects;
  drop policy if exists nyang_photos_update on storage.objects;
  drop policy if exists nyang_photos_delete on storage.objects;
  create policy nyang_photos_select on storage.objects for select to authenticated
    using (bucket_id = 'nyang-photos' and (storage.foldername(name))[1] = auth.uid()::text);
  create policy nyang_photos_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'nyang-photos' and (storage.foldername(name))[1] = auth.uid()::text);
  create policy nyang_photos_update on storage.objects for update to authenticated
    using (bucket_id = 'nyang-photos' and (storage.foldername(name))[1] = auth.uid()::text)
    with check (bucket_id = 'nyang-photos' and (storage.foldername(name))[1] = auth.uid()::text);
  create policy nyang_photos_delete on storage.objects for delete to authenticated
    using (bucket_id = 'nyang-photos' and (storage.foldername(name))[1] = auth.uid()::text);
exception when insufficient_privilege then
  raise warning 'nyang-photos: storage 권한 없음 (%) — 사진 그림은 저장되지 않는다', sqlerrm;
end $$;
