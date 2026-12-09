-- Every contact, template, campaign and Gmail account belongs to one person, and people can send
-- each other contacts. Rows that already exist go to the person who joined first.

alter table public.leads add column owner uuid references public.users(id);
alter table public.email_templates add column owner uuid references public.users(id);
alter table public.email_blasts add column owner uuid references public.users(id);
alter table public.sender_accounts add column owner uuid references public.users(id);
alter table public.gmail_oauth_states add column owner uuid references public.users(id) on delete cascade;

update public.leads set owner = (select u.id from public.users u order by u.created, u.id limit 1) where owner is null;
update public.email_templates set owner = (select u.id from public.users u order by u.created, u.id limit 1) where owner is null;
update public.email_blasts set owner = (select u.id from public.users u order by u.created, u.id limit 1) where owner is null;
update public.sender_accounts set owner = (select u.id from public.users u order by u.created, u.id limit 1) where owner is null;
delete from public.gmail_oauth_states;

alter table public.leads alter column owner set not null, alter column owner set default auth.uid();
alter table public.email_templates alter column owner set not null, alter column owner set default auth.uid();
alter table public.email_blasts alter column owner set not null;
alter table public.sender_accounts alter column owner set not null;
alter table public.gmail_oauth_states alter column owner set not null;

drop index if exists public.idx_leads_email;
drop index if exists public.idx_leads_created;
create unique index idx_leads_owner_email on public.leads (owner, lower(email));
create index idx_leads_owner_created on public.leads (owner, created);
create index idx_email_templates_owner on public.email_templates (owner);
create index idx_email_blasts_owner_created on public.email_blasts (owner, created);
drop index if exists public.idx_sender_accounts_unique_email;
create unique index idx_sender_accounts_owner_email on public.sender_accounts (owner, email);

-- Access: each person reads and changes only their own rows.
drop policy if exists "leads read" on public.leads;
drop policy if exists "leads create" on public.leads;
drop policy if exists "leads update" on public.leads;
drop policy if exists "leads delete" on public.leads;
drop policy if exists "email_templates read" on public.email_templates;
drop policy if exists "email_templates create" on public.email_templates;
drop policy if exists "email_templates update" on public.email_templates;
drop policy if exists "email_templates delete" on public.email_templates;
drop policy if exists "email_blasts read" on public.email_blasts;
drop policy if exists "email_blast_leads read" on public.email_blast_leads;
drop policy if exists "sender_accounts read" on public.sender_accounts;

create policy "leads read" on public.leads for select to authenticated
  using (owner = (select auth.uid()) and (select private.is_member()));
create policy "leads create" on public.leads for insert to authenticated
  with check (owner = (select auth.uid()) and (select private.is_member()));
create policy "leads update" on public.leads for update to authenticated
  using (owner = (select auth.uid()) and (select private.is_member()))
  with check (owner = (select auth.uid()));
create policy "leads delete" on public.leads for delete to authenticated
  using (owner = (select auth.uid()) and (select private.is_member()));

create policy "email_templates read" on public.email_templates for select to authenticated
  using (owner = (select auth.uid()) and (select private.is_member()));
create policy "email_templates create" on public.email_templates for insert to authenticated
  with check (owner = (select auth.uid()) and (select private.is_member()));
create policy "email_templates update" on public.email_templates for update to authenticated
  using (owner = (select auth.uid()) and (select private.is_member()))
  with check (owner = (select auth.uid()));
create policy "email_templates delete" on public.email_templates for delete to authenticated
  using (owner = (select auth.uid()) and (select private.is_member()));

create policy "email_blasts read" on public.email_blasts for select to authenticated
  using (owner = (select auth.uid()) and (select private.is_member()));
create policy "email_blast_leads read" on public.email_blast_leads for select to authenticated
  using (
    (select private.is_member())
    and exists (select 1 from public.email_blasts b where b.id = campaign and b.owner = (select auth.uid()))
  );
create policy "sender_accounts read" on public.sender_accounts for select to authenticated
  using (owner = (select auth.uid()) and (select private.is_member()));

grant select (owner) on public.sender_accounts to authenticated;

-- Sharing: a person sends a snapshot of some of their contacts; the receiver accepts or declines.
create table public.contact_shares (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references public.users(id),
  recipient uuid not null references public.users(id),
  note text not null default '',
  status text not null default 'pending',
  total double precision not null default 0,
  added double precision not null default 0,
  skipped double precision not null default 0,
  created timestamptz not null default now(),
  answered timestamptz,
  constraint contact_shares_status_check check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  constraint contact_shares_not_self check (sender <> recipient),
  constraint contact_shares_note_length check (char_length(note) <= 1000)
);
create index idx_contact_shares_recipient on public.contact_shares (recipient, status, created desc);
create index idx_contact_shares_sender on public.contact_shares (sender, created desc);

create table public.contact_share_items (
  id uuid primary key default gen_random_uuid(),
  share uuid not null references public.contact_shares(id) on delete cascade,
  seq integer not null default 0,
  "name" text not null default '',
  email text not null default '',
  phone text not null default '',
  company text not null default ''
);
create index idx_contact_share_items_share on public.contact_share_items (share, seq);

alter table public.contact_shares enable row level security;
alter table public.contact_share_items enable row level security;

create policy "contact_shares read" on public.contact_shares for select to authenticated
  using ((select private.is_member()) and (sender = (select auth.uid()) or recipient = (select auth.uid())));
create policy "contact_share_items read" on public.contact_share_items for select to authenticated
  using (
    (select private.is_member())
    and exists (
      select 1 from public.contact_shares s
      where s.id = share and (s.sender = (select auth.uid()) or s.recipient = (select auth.uid()))
    )
  );

revoke all on public.contact_shares, public.contact_share_items from anon, authenticated;
grant select on public.contact_shares, public.contact_share_items to authenticated;
grant select, insert, update, delete on public.contact_shares, public.contact_share_items to service_role;

create or replace function public.share_contacts(p_recipient uuid, p_lead_ids uuid[], p_note text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_share uuid;
  v_count integer;
begin
  if v_me is null or not private.is_member() then
    raise exception 'Sign in to share contacts.' using errcode = '42501';
  end if;
  if p_recipient is null or p_recipient = v_me then
    raise exception 'Choose someone else to send these contacts to.';
  end if;
  if not exists (select 1 from public.users u where u.id = p_recipient and u.is_active) then
    raise exception 'That person can''t receive contacts right now.';
  end if;
  if coalesce(array_length(p_lead_ids, 1), 0) = 0 then
    raise exception 'Pick at least one contact to send.';
  end if;
  if array_length(p_lead_ids, 1) > 10000 then
    raise exception 'You can send up to 10,000 contacts at a time.';
  end if;

  insert into public.contact_shares (sender, recipient, note)
  values (v_me, p_recipient, left(btrim(coalesce(p_note, '')), 1000))
  returning id into v_share;

  insert into public.contact_share_items (share, seq, "name", email, phone, company)
  select v_share, row_number() over (order by l."name", l.email), l."name", l.email, l.phone, l.company
  from public.leads l
  where l.owner = v_me and l.id = any(p_lead_ids);
  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'None of those contacts are yours to send.';
  end if;
  update public.contact_shares set total = v_count where id = v_share;
  return v_share;
end;
$$;

create or replace function public.accept_contact_share(p_share uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_share public.contact_shares;
  v_added integer;
begin
  if v_me is null or not private.is_member() then
    raise exception 'Sign in to accept contacts.' using errcode = '42501';
  end if;
  select * into v_share from public.contact_shares s where s.id = p_share and s.recipient = v_me for update;
  if not found then
    raise exception 'This share no longer exists.';
  end if;
  if v_share.status <> 'pending' then
    raise exception 'This share was already %.', v_share.status;
  end if;

  insert into public.leads (owner, "name", email, phone, company)
  select v_me, i."name", i.email, i.phone, i.company
  from public.contact_share_items i
  where i.share = p_share
  order by i.seq
  on conflict (owner, (lower(email))) do nothing;
  get diagnostics v_added = row_count;

  update public.contact_shares
  set status = 'accepted', answered = now(), added = v_added, skipped = greatest(v_share.total - v_added, 0)
  where id = p_share;
  delete from public.contact_share_items where share = p_share;
  return jsonb_build_object('added', v_added, 'skipped', greatest(v_share.total - v_added, 0));
end;
$$;

create or replace function public.decline_contact_share(p_share uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if auth.uid() is null or not private.is_member() then
    raise exception 'Sign in to decline contacts.' using errcode = '42501';
  end if;
  select s.status into v_status from public.contact_shares s
  where s.id = p_share and s.recipient = auth.uid() for update;
  if not found then
    raise exception 'This share no longer exists.';
  end if;
  if v_status <> 'pending' then
    raise exception 'This share was already %.', v_status;
  end if;
  update public.contact_shares set status = 'declined', answered = now() where id = p_share;
  delete from public.contact_share_items where share = p_share;
end;
$$;

create or replace function public.cancel_contact_share(p_share uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if auth.uid() is null or not private.is_member() then
    raise exception 'Sign in to cancel a share.' using errcode = '42501';
  end if;
  select s.status into v_status from public.contact_shares s
  where s.id = p_share and s.sender = auth.uid() for update;
  if not found then
    raise exception 'This share no longer exists.';
  end if;
  if v_status <> 'pending' then
    raise exception 'This share was already %.', v_status;
  end if;
  update public.contact_shares set status = 'cancelled', answered = now() where id = p_share;
  delete from public.contact_share_items where share = p_share;
end;
$$;

create or replace function public.contact_share_contacts(p_share uuid)
returns table (id uuid, seq integer, "name" text, email text, phone text, company text, already_yours boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select i.id, i.seq, i."name", i.email, i.phone, i.company,
    exists (
      select 1 from public.leads l
      where l.owner = (select auth.uid()) and lower(l.email) = lower(i.email)
    ) as already_yours
  from public.contact_share_items i
  where i.share = p_share
$$;

revoke execute on function public.share_contacts(uuid, uuid[], text) from public, anon;
revoke execute on function public.accept_contact_share(uuid) from public, anon;
revoke execute on function public.decline_contact_share(uuid) from public, anon;
revoke execute on function public.cancel_contact_share(uuid) from public, anon;
revoke execute on function public.contact_share_contacts(uuid) from public, anon;
grant execute on function public.share_contacts(uuid, uuid[], text) to authenticated, service_role;
grant execute on function public.accept_contact_share(uuid) to authenticated, service_role;
grant execute on function public.decline_contact_share(uuid) to authenticated, service_role;
grant execute on function public.cancel_contact_share(uuid) to authenticated, service_role;
grant execute on function public.contact_share_contacts(uuid) to authenticated, service_role;

-- Overview: RLS now limits every count to the signed-in person; contacts sent to them come first.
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
    select 0 as ord, jsonb_build_object('kind', 'incoming_share', 'id', cs.id, 'from', u."name", 'count', cs.total::integer) as item,
      cs.created as at, u."name" as label
    from public.contact_shares cs
    join public.users u on u.id = cs.sender
    where cs.recipient = (select auth.uid()) and cs.status = 'pending'
    union all
    select 1, jsonb_build_object('kind', 'reconnect', 'sender_id', s.id, 'email', s.email),
      null::timestamptz, s.email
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
