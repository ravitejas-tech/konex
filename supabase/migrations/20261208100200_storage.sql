insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('brand-assets', 'brand-assets', true, 15728640, array['image/png', 'image/jpeg', 'image/webp']),
  ('social-posts', 'social-posts', true, 314572800, array['image/png', 'image/jpeg', 'image/webp', 'video/mp4']),
  ('proposals', 'proposals', false, 52428800, null)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "brand-assets admin read" on storage.objects for select to authenticated
  using (bucket_id = 'brand-assets' and (select private.is_admin()));
create policy "brand-assets admin insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'brand-assets' and (select private.is_admin()));
create policy "brand-assets admin update" on storage.objects for update to authenticated
  using (bucket_id = 'brand-assets' and (select private.is_admin()));
create policy "brand-assets admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'brand-assets' and (select private.is_admin()));

create policy "social-posts calendar read" on storage.objects for select to authenticated
  using (bucket_id = 'social-posts' and (select private.has_module('calendar')));
create policy "social-posts calendar insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'social-posts' and (select private.has_module('calendar')));
create policy "social-posts calendar update" on storage.objects for update to authenticated
  using (bucket_id = 'social-posts' and (select private.has_module('calendar')));
create policy "social-posts calendar delete" on storage.objects for delete to authenticated
  using (bucket_id = 'social-posts' and (select private.has_module('calendar')));
