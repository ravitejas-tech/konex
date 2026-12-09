-- Konex is a bulk email tool only: contacts (leads), templates, campaigns (email_blasts), Gmail
-- sender accounts and people. Everything else from the old CRM goes, and every active person has
-- the same access.

-- Scheduled jobs: only the campaign sender stays.
do $$
declare
  v_job text;
begin
  foreach v_job in array array['storage-cleanup', 'proposal-reminders', 'explee-sync', 'visual-generations', 'analytics-sync'] loop
    if exists (select 1 from cron.job where jobname = v_job) then
      perform cron.unschedule(v_job);
    end if;
  end loop;
end;
$$;

-- Lead -> outreach deal and deal -> lead messages automation.
drop trigger if exists sync_outreach_deal on public.leads;
drop trigger if exists mirror_lead_messages on public.deals;
drop function if exists private.leads_sync_outreach_deal();
drop function if exists private.deals_mirror_lead_messages();
drop function if exists private.sync_lead_outreach_deal(public.leads, text);
drop function if exists private.mirror_lead_messages_to_deal(uuid);
drop function if exists private.lead_outreach_priority(text);
drop function if exists private.pipeline_trim(text);

drop policy if exists "brand-assets admin read" on storage.objects;
drop policy if exists "brand-assets admin insert" on storage.objects;
drop policy if exists "brand-assets admin update" on storage.objects;
drop policy if exists "brand-assets admin delete" on storage.objects;
drop policy if exists "social-posts calendar read" on storage.objects;
drop policy if exists "social-posts calendar insert" on storage.objects;
drop policy if exists "social-posts calendar update" on storage.objects;
drop policy if exists "social-posts calendar delete" on storage.objects;

-- Marketing, calendar, visuals, AI and analytics.
drop table if exists public.visual_generations cascade;
drop table if exists public.social_posts cascade;
drop table if exists public.calendar_entries cascade;
drop table if exists public.calendar_formats cascade;
drop table if exists public.calendar_pillars cascade;
drop table if exists public.calendar_platforms cascade;
drop table if exists public.calendar_tags cascade;
drop table if exists public.brand_knowledge cascade;
drop table if exists public.brand_assets cascade;
drop table if exists public.design_settings cascade;
drop table if exists public.ai_skills cascade;
drop table if exists public.marketing_campaigns cascade;
drop table if exists public.analytics_posts cascade;
drop table if exists public.analytics_connections cascade;
drop table if exists public.analytics_oauth_states cascade;
drop table if exists public.analytics_sync_state cascade;
drop function if exists private.social_posts_reset_approval();
drop function if exists private.calendar_entries_require_approval();

-- Proposals and pipeline.
drop table if exists public.proposal_activities cascade;
drop table if exists public.proposal_versions cascade;
drop table if exists public.proposal_statuses cascade;
drop table if exists public.proposals cascade;
drop table if exists public.user_signatures cascade;
drop table if exists public.company_stamps cascade;
drop table if exists public.deal_activities cascade;
drop table if exists public.deal_tasks cascade;
drop table if exists public.deal_stages cascade;
drop table if exists public.deals cascade;

-- VPI scoring, lists, Explee, contact requests, domains, notifications.
drop table if exists public.lead_vpi_answers cascade;
drop table if exists public.lead_vpi_scores cascade;
drop table if exists public.vpi_options cascade;
drop table if exists public.vpi_questions cascade;
drop table if exists public.vpi_categories cascade;
drop table if exists public.lead_list_members cascade;
drop table if exists public.lead_lists cascade;
drop table if exists public.lead_messages cascade;
drop table if exists private.explee_sync_state cascade;
drop table if exists public.contact_requests cascade;
drop table if exists public.domains cascade;
drop table if exists public.notifications cascade;

-- Roles and modules: replaced by private.is_member().
drop policy if exists "leads read" on public.leads;
drop policy if exists "leads create" on public.leads;
drop policy if exists "leads update" on public.leads;
drop policy if exists "leads delete" on public.leads;
drop policy if exists "email_templates read" on public.email_templates;
drop policy if exists "email_templates create" on public.email_templates;
drop policy if exists "email_templates update" on public.email_templates;
drop policy if exists "email_templates delete" on public.email_templates;
drop policy if exists "email_blasts read" on public.email_blasts;
drop policy if exists "email_blasts create" on public.email_blasts;
drop policy if exists "email_blasts update" on public.email_blasts;
drop policy if exists "email_blasts delete" on public.email_blasts;
drop policy if exists "email_blast_leads read" on public.email_blast_leads;
drop policy if exists "email_blast_leads create" on public.email_blast_leads;
drop policy if exists "email_blast_leads update" on public.email_blast_leads;
drop policy if exists "email_blast_leads delete" on public.email_blast_leads;
drop policy if exists "sender_accounts read" on public.sender_accounts;
drop policy if exists "sender_accounts create" on public.sender_accounts;
drop policy if exists "sender_accounts update" on public.sender_accounts;
drop policy if exists "sender_accounts delete" on public.sender_accounts;
drop policy if exists "users read" on public.users;

alter table public.users drop column if exists role;
drop table if exists public.roles;
drop function if exists private.has_module(text);
drop function if exists private.is_admin();
drop function if exists private.current_role_id();

create or replace function private.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.is_active)
$$;

revoke execute on function private.is_member() from public, anon;
grant execute on function private.is_member() to authenticated;

-- Contacts: name, email, phone, company. Emails are stored trimmed and lowercased and are unique.
drop index if exists public.idx_leads_explee_person_id;
alter table public.leads
  drop column if exists title,
  drop column if exists industry,
  drop column if exists city,
  drop column if exists "state",
  drop column if exists country,
  drop column if exists linkedin_url,
  drop column if exists website,
  drop column if exists "source",
  drop column if exists category,
  drop column if exists tag,
  drop column if exists status,
  drop column if exists notes,
  drop column if exists explee_person_id,
  drop column if exists explee_campaign_id;

create or replace function private.leads_normalize()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new."name" := btrim(coalesce(new."name", ''), E' \t\r\n');
  new.email := lower(btrim(coalesce(new.email, ''), E' \t\r\n'));
  new.phone := btrim(coalesce(new.phone, ''), E' \t\r\n');
  new.company := btrim(coalesce(new.company, ''), E' \t\r\n');
  return new;
end;
$$;

create trigger normalize before insert or update on public.leads
for each row execute function private.leads_normalize();

-- Rows from the old CRM that cannot meet the new rules (the database has no real data yet).
drop index if exists public.idx_leads_unique_email;
update public.leads set
  "name" = btrim("name", E' \t\r\n'),
  email = lower(btrim(email, E' \t\r\n')),
  phone = btrim(phone, E' \t\r\n'),
  company = btrim(company, E' \t\r\n');
update public.leads set "name" = split_part(email, '@', 1) where "name" = '' and email <> '';
delete from public.leads where email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
delete from public.leads l using public.leads k
where l.email = k.email and (k.created, k.id) < (l.created, l.id);

alter table public.leads
  add constraint leads_name_required check (btrim("name") <> ''),
  add constraint leads_email_required check (btrim(email) <> ''),
  add constraint leads_email_format check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
create unique index idx_leads_email on public.leads (lower(email));
create index idx_leads_created on public.leads (created);

-- Templates.
alter table public.email_templates
  drop column if exists category,
  drop column if exists is_system;
alter table public.email_templates alter column created_by set default coalesce(private.current_username(), '');

-- Sender accounts: a failed token refresh (invalid_grant) asks for a reconnect.
alter table public.sender_accounts add column if not exists needs_reconnect boolean not null default false;

-- Campaigns: explicit statuses (with paused), and when the status last changed.
update public.email_blasts set status = 'draft' where status not in ('draft', 'sending', 'paused', 'completed', 'failed');
alter table public.email_blasts
  alter column status set default 'draft',
  add constraint email_blasts_status_check check (status in ('draft', 'sending', 'paused', 'completed', 'failed')),
  add column if not exists status_changed_at timestamptz not null default now();

create or replace function private.email_blasts_status_changed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end;
$$;

create trigger status_changed before update of status on public.email_blasts
for each row execute function private.email_blasts_status_changed();

alter table public.email_blast_leads add column if not exists failed_at timestamptz;

-- Access: members read everything except secrets; contacts and templates are written from the
-- browser, everything else only through the api Edge Function.
create policy "leads read" on public.leads for select to authenticated using ((select private.is_member()));
create policy "leads create" on public.leads for insert to authenticated with check ((select private.is_member()));
create policy "leads update" on public.leads for update to authenticated using ((select private.is_member())) with check ((select private.is_member()));
create policy "leads delete" on public.leads for delete to authenticated using ((select private.is_member()));

create policy "email_templates read" on public.email_templates for select to authenticated using ((select private.is_member()));
create policy "email_templates create" on public.email_templates for insert to authenticated with check ((select private.is_member()));
create policy "email_templates update" on public.email_templates for update to authenticated using ((select private.is_member())) with check ((select private.is_member()));
create policy "email_templates delete" on public.email_templates for delete to authenticated using ((select private.is_member()));

create policy "email_blasts read" on public.email_blasts for select to authenticated using ((select private.is_member()));
create policy "email_blast_leads read" on public.email_blast_leads for select to authenticated using ((select private.is_member()));
create policy "sender_accounts read" on public.sender_accounts for select to authenticated using ((select private.is_member()));
create policy "users read" on public.users for select to authenticated using ((select private.is_member()));

revoke all on
  public.leads,
  public.email_templates,
  public.email_blasts,
  public.email_blast_leads,
  public.email_blast_jobs,
  public.sender_accounts,
  public.gmail_oauth_states,
  public.users
from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select, insert, update, delete on public.leads, public.email_templates to authenticated;
grant select on public.email_blasts, public.email_blast_leads to authenticated;
grant select (id, "name", email, is_default, needs_reconnect, created) on public.sender_accounts to authenticated;
grant select (id, username, email, "name", is_active, created) on public.users to authenticated;

grant select, insert, update, delete on
  public.leads,
  public.email_templates,
  public.email_blasts,
  public.email_blast_leads,
  public.email_blast_jobs,
  public.sender_accounts,
  public.gmail_oauth_states,
  public.users
to service_role;

-- Overview page. Times are UTC; weeks are ISO weeks (Monday to Sunday). RLS applies.
create or replace function public.overview_stats(p_period text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_week timestamp := date_trunc('week', now() at time zone 'UTC');
  v_month timestamp := date_trunc('month', now() at time zone 'UTC');
  v_from timestamptz;
  v_to timestamptz;
  v_prev_from timestamptz;
  v_starts timestamp[];
  v_series_end timestamp;
  v_sent integer;
  v_failed integer;
  v_prev integer;
  v_contacts integer;
  v_contacts_week integer;
  v_campaigns integer;
  v_sending integer;
  v_series jsonb;
  v_attention jsonb;
begin
  if p_period is null or p_period not in ('week', 'month', 'all') then
    raise exception 'p_period must be week, month or all' using errcode = '22023';
  end if;

  if p_period = 'week' then
    v_from := v_week at time zone 'UTC';
    v_to := (v_week + interval '7 days') at time zone 'UTC';
    v_prev_from := (v_week - interval '7 days') at time zone 'UTC';
    v_starts := array(select generate_series(v_week, v_week + interval '6 days', interval '1 day'));
    v_series_end := v_week + interval '7 days';
  elsif p_period = 'month' then
    v_from := v_month at time zone 'UTC';
    v_to := (v_month + interval '1 month') at time zone 'UTC';
    v_prev_from := (v_month - interval '1 month') at time zone 'UTC';
    v_starts := array[v_month] || array(
      select generate_series(date_trunc('week', v_month) + interval '7 days', v_month + interval '1 month' - interval '1 day', interval '7 days')
    );
    v_series_end := v_month + interval '1 month';
  else
    v_starts := array(select generate_series(v_month - interval '5 months', v_month, interval '1 month'));
    v_series_end := v_month + interval '1 month';
  end if;

  select
    count(*) filter (where o.sent and (v_from is null or (o.sent_at >= v_from and o.sent_at < v_to))),
    count(*) filter (where o.failed and (v_from is null or (o.failed_at >= v_from and o.failed_at < v_to))),
    count(*) filter (where o.sent and o.sent_at >= v_prev_from and o.sent_at < v_from)
  into v_sent, v_failed, v_prev
  from (
    select l.sent, l.failed, nullif(l.sent_at, '')::timestamptz as sent_at, l.failed_at
    from public.email_blast_leads l
    where l.sent or l.failed
  ) o;

  select count(*), count(*) filter (where l.created >= v_week at time zone 'UTC')
  into v_contacts, v_contacts_week
  from public.leads l;

  select
    count(*) filter (where v_from is null or (b.created >= v_from and b.created < v_to)),
    count(*) filter (where b.status = 'sending')
  into v_campaigns, v_sending
  from public.email_blasts b;

  with bounds as (
    select s.start, coalesce(lead(s.start) over (order by s.start), v_series_end) as stop
    from unnest(v_starts) as s(start)
  ),
  sends as (
    select nullif(l.sent_at, '')::timestamptz at time zone 'UTC' as at
    from public.email_blast_leads l
    where l.sent and l.sent_at <> ''
  ),
  counted as (
    select b.start, count(s.at) as sent
    from bounds b
    left join sends s on s.at >= b.start and s.at < b.stop
    group by b.start
  )
  select coalesce(jsonb_agg(jsonb_build_object('start', to_char(c.start, 'YYYY-MM-DD'), 'sent', c.sent) order by c.start), '[]'::jsonb)
  into v_series
  from counted c;

  select coalesce(jsonb_agg(a.item order by a.ord, a.at desc, a.label), '[]'::jsonb)
  into v_attention
  from (
    select 1 as ord, jsonb_build_object('kind', 'reconnect', 'sender_id', s.id, 'email', s.email) as item,
      null::timestamptz as at, s.email as label
    from public.sender_accounts s
    where s.needs_reconnect
    union all
    select 2, jsonb_build_object('kind', 'failed_campaign', 'id', b.id, 'name', b."name"), b.status_changed_at, b."name"
    from public.email_blasts b
    where b.status = 'failed' and b.status_changed_at >= v_now - interval '7 days'
  ) a;

  return jsonb_build_object(
    'period', p_period,
    'emails_sent', v_sent,
    'emails_failed', v_failed,
    'delivery_rate', case when v_sent + v_failed > 0 then round(v_sent * 100.0 / (v_sent + v_failed), 1) end,
    'emails_sent_previous', case when p_period = 'all' then null else v_prev end,
    'contacts_total', v_contacts,
    'contacts_new_week', v_contacts_week,
    'campaigns_total', v_campaigns,
    'campaigns_sending', v_sending,
    'series', v_series,
    'attention', v_attention
  );
end;
$$;

revoke execute on function public.overview_stats(text) from public, anon;
grant execute on function public.overview_stats(text) to authenticated, service_role;
