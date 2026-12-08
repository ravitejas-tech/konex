create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function private.call_api(path text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_url text;
  cron_secret text;
begin
  select decrypted_secret into base_url from vault.decrypted_secrets where name = 'api_base_url';
  select decrypted_secret into cron_secret from vault.decrypted_secrets where name = 'cron_secret';
  if base_url is null or cron_secret is null then
    raise warning 'Vault secrets api_base_url and cron_secret must be set before scheduled jobs can run';
    return null;
  end if;
  return net.http_post(
    url := rtrim(base_url, '/') || path,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', cron_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

revoke execute on function private.call_api(text) from public, anon, authenticated;

select cron.schedule('storage-cleanup', '17 3 * * *', $$select private.call_api('/api/internal/cron/storage-cleanup')$$);
