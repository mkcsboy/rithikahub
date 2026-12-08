-- Private bucket for staff photos. Path: <profile id>/<file name>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('staff-photos', 'staff-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp']);

create policy staff_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'staff-photos' and public.my_role() is not null and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.my_role() = 'owner'
    or public.shares_branch(((storage.foldername(name))[1])::uuid)
  )
);

create policy staff_photos_add on storage.objects for insert to authenticated with check (
  bucket_id = 'staff-photos' and public.can_manage_staff(((storage.foldername(name))[1])::uuid)
);
