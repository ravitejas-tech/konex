-- Files attached to templates and campaigns. Each file lives in the private "attachments" bucket at
-- <owner id>/<random id>/<file name>; a template or campaign lists its files in `attachments` as
-- [{path, name, size, type}]. Applying a template to a campaign copies the list, so both can point at
-- the same file. Files nothing points at are removed by the daily attachments-cleanup job.

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 15728640)
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit;

create policy "attachments read own" on storage.objects for select to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.is_member())
  );
create policy "attachments upload own" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.is_member())
  );

create or replace function private.attachments_valid(p_owner uuid, p_items jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_items) = 'array'
    and jsonb_array_length(p_items) <= 10
    and not exists (
      select 1
      from jsonb_array_elements(p_items) a(item)
      where jsonb_typeof(a.item) <> 'object'
        or jsonb_typeof(a.item -> 'path') is distinct from 'string'
        or jsonb_typeof(a.item -> 'name') is distinct from 'string'
        or jsonb_typeof(a.item -> 'size') is distinct from 'number'
        or jsonb_typeof(a.item -> 'type') is distinct from 'string'
        or not starts_with(a.item ->> 'path', p_owner::text || '/')
        or char_length(a.item ->> 'path') > 1024
        or btrim(a.item ->> 'name') = ''
        or char_length(a.item ->> 'name') > 200
    )
$$;

grant execute on function private.attachments_valid(uuid, jsonb) to authenticated, service_role;

alter table public.email_templates
  add column attachments jsonb not null default '[]'::jsonb,
  add constraint email_templates_attachments_valid check (private.attachments_valid(owner, attachments));
alter table public.email_blasts
  add column attachments jsonb not null default '[]'::jsonb,
  add constraint email_blasts_attachments_valid check (private.attachments_valid(owner, attachments));

select cron.schedule('attachments-cleanup', '23 3 * * *', $$select private.call_api('/api/internal/cron/attachments-cleanup')$$);
