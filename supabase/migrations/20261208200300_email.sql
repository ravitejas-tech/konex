alter table public.email_blast_leads add column seq bigint generated always as identity;
create index idx_email_blast_leads_campaign_seq on public.email_blast_leads (campaign, seq);

create table public.email_blast_jobs (
  blast uuid primary key references public.email_blasts (id) on delete cascade,
  next_index integer not null default 0,
  run_sent integer not null default 0,
  run_failed integer not null default 0,
  next_batch_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  last_seq bigint not null default 0
);
create index idx_email_blast_jobs_next_batch_at on public.email_blast_jobs (next_batch_at);
alter table public.email_blast_jobs enable row level security;
revoke all on public.email_blast_jobs from anon, authenticated;

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select conname from pg_constraint
    where conrelid = 'public.gmail_oauth_states'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%sender_id%'
  loop
    execute format('alter table public.gmail_oauth_states drop constraint %I', constraint_name);
  end loop;
end;
$$;
alter table public.gmail_oauth_states
  add constraint gmail_oauth_states_sender_id_length check (char_length(sender_id) <= 64);

select cron.schedule(
  'email-blasts',
  '* * * * *',
  $$select private.call_api('/api/internal/cron/email-blasts')$$
);
