alter table public.visual_generations
  add column submitted_at timestamptz,
  add column lease_until timestamptz;

create index idx_visual_generations_request_id on public.visual_generations (request_id) where request_id <> '';

create table public.analytics_sync_state (
  id integer primary key default 1,
  run_id uuid,
  started_at timestamptz,
  heartbeat_at timestamptz,
  cancel_requested boolean not null default false,
  check (id = 1)
);
insert into public.analytics_sync_state (id) values (1);
alter table public.analytics_sync_state enable row level security;
revoke all on public.analytics_sync_state from anon, authenticated;

create index idx_analytics_posts_account on public.analytics_posts (platform, account_id);

select cron.schedule('visual-generations', '* * * * *', $$select private.call_api('/api/internal/cron/visual-generations')$$);
select cron.schedule('analytics-sync', '0 * * * *', $$select private.call_api('/api/internal/cron/analytics-sync')$$);
