-- 시아집사 사진: 찍은 순간의 방 화면(JPEG)을 Storage 버킷 nyang-photos 에 '<user_id>/<사진 id>.jpg' 로 둔다.
-- 사진 정보(고양이 · 행동 · 시각)는 그대로 nyang_album, 그림이 없는 옛 사진은 앨범이 예전처럼 다시 그린다.
-- 비공개 버킷: 내 폴더만 읽기 · 쓰기 · 지우기 (앨범은 서명된 주소로 본다).
-- storage 스키마가 없는 곳(PGlite 검사)에서는 건너뛴다.
-- storage 를 건드리는 첫 마이그레이션: 권한이 모자라면 배포를 멈추지 않고 경고만 (그림 없이 예전 다시 그리기로 보인다).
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
