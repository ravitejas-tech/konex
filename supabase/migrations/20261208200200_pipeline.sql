create or replace function private.pipeline_trim(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(
    coalesce(value, ''),
    E' \t\n\r\f\x0B\u0085                 　'
  )
$$;

-- Same rule as leadOutreachPriority in _shared/pipeline/outreach.ts.
create or replace function private.lead_outreach_priority(tag text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when t = '' or strpos(t, 'cold') > 0 then null
    when strpos(t, 'hot') > 0 or strpos(t, 'high') > 0 or strpos(t, 'priority') > 0 then 'high'
    when strpos(t, 'warm') > 0 then 'medium'
  end
  from (select lower(private.pipeline_trim(tag)) as t) as normalized
$$;

-- Adds each of the deal's lead's synced emails to the deal timeline once, dated when it was sent or received.
create or replace function private.mirror_lead_messages_to_deal(p_deal uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead uuid;
  v_lead_name text;
  v_external_id text;
  v_message record;
  v_added integer := 0;
begin
  select d.lead into v_lead from public.deals d where d.id = p_deal for update;
  if v_lead is null then
    return 0;
  end if;
  if not exists (select 1 from public.lead_messages m where m.lead = v_lead) then
    return 0;
  end if;
  select l."name" into v_lead_name from public.leads l where l.id = v_lead;
  if not found then
    raise exception 'find lead %: not found', v_lead;
  end if;

  for v_message in
    select * from public.lead_messages m
    where m.lead = v_lead
    order by m.sent_at nulls first, m.created, m.id
  loop
    v_external_id := v_message."source" || ':' || v_message.external_id;
    continue when exists (
      select 1 from public.deal_activities a where a.deal = p_deal and a.external_id = v_external_id
    );
    insert into public.deal_activities (deal, external_id, "type", actor, new_value, description, created)
    values (
      p_deal,
      v_external_id,
      case when v_message.direction = 'reply' then 'email_received' else 'email_sent' end,
      case
        when v_message.direction = 'reply' then
          case when private.pipeline_trim(v_lead_name) = '' then v_message.from_email else v_lead_name end
        when private.pipeline_trim(v_message.from_email) = '' then 'Explee'
        else v_message.from_email
      end,
      v_message.intent,
      case
        when private.pipeline_trim(v_message.subject) <> '' then
          'Subject: ' || private.pipeline_trim(v_message.subject) || E'\n\n' || private.pipeline_trim(v_message.body_text)
        else private.pipeline_trim(v_message.body_text)
      end,
      coalesce(v_message.sent_at, clock_timestamp())
    );
    v_added := v_added + 1;
  end loop;
  return v_added;
end;
$$;

-- Keeps the Outreach Pipeline in sync with lead tags. Deals created without an acting user belong to 'admin'.
create or replace function private.sync_lead_outreach_deal(p_lead public.leads, p_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tag text := private.pipeline_trim(p_lead.tag);
  v_priority text := private.lead_outreach_priority(p_lead.tag);
  v_actor text := case when private.pipeline_trim(p_username) = '' then 'admin' else p_username end;
  v_tags text;
  v_deal uuid;
begin
  if v_priority is null then
    return;
  end if;
  v_tags := concat_ws(', ', nullif(v_tag, ''), nullif(private.pipeline_trim(p_lead.category), ''));

  select d.id into v_deal
  from public.deals d
  where d.lead = p_lead.id
  order by d.created, d.id
  limit 1;
  if v_deal is null and private.pipeline_trim(p_lead.email) <> '' then
    select d.id into v_deal
    from public.deals d
    where d.stage = 'lead'
      and d.lead is null
      and lower(private.pipeline_trim(d.contact_email)) = lower(private.pipeline_trim(p_lead.email))
    order by d.created, d.id
    limit 1;
  end if;

  if v_deal is not null then
    update public.deals d
    set tags = v_tags,
        priority = v_priority,
        lead = p_lead.id,
        contact_name = p_lead."name",
        contact_email = p_lead.email,
        contact_phone = p_lead.phone,
        company = p_lead.company
    where d.id = v_deal;
    return;
  end if;

  insert into public.deals (
    title, lead, contact_name, contact_email, contact_phone, company, stage, priority, tags,
    industry, client_type, city, "state", country, address, owner, created_by, "source"
  )
  values (
    p_lead."name" || ' - ' || case when private.pipeline_trim(p_lead.company) = '' then 'Outreach' else p_lead.company end,
    p_lead.id,
    p_lead."name",
    p_lead.email,
    p_lead.phone,
    p_lead.company,
    'lead',
    v_priority,
    v_tags,
    p_lead.industry,
    p_lead.category,
    p_lead.city,
    p_lead."state",
    p_lead.country,
    concat_ws(
      ', ',
      nullif(private.pipeline_trim(p_lead.city), ''),
      nullif(private.pipeline_trim(p_lead."state"), ''),
      nullif(private.pipeline_trim(p_lead.country), '')
    ),
    v_actor,
    v_actor,
    case when private.pipeline_trim(p_lead."source") = '' then 'Lead Qualification Tag' else p_lead."source" end
  )
  returning id into v_deal;

  insert into public.deal_activities (deal, "type", actor, description, created)
  values (v_deal, 'created', v_actor, format('Auto-qualified into Outreach Pipeline from Lead Tag ''%s''', v_tag), clock_timestamp());
end;
$$;

revoke execute on function private.mirror_lead_messages_to_deal(uuid) from public, anon, authenticated;
revoke execute on function private.sync_lead_outreach_deal(public.leads, text) from public, anon, authenticated;

-- The Explee sync sets app.skip_lead_outreach when it updates a lead that was already qualified: those keep their deal as is.
create or replace function private.leads_sync_outreach_deal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.skip_lead_outreach', true), '') = 'on' then
    return null;
  end if;
  perform private.sync_lead_outreach_deal(new, coalesce(private.current_username(), ''));
  return null;
end;
$$;

create trigger sync_outreach_deal
after insert or update on public.leads
for each row execute function private.leads_sync_outreach_deal();

-- A failed mirror is logged and never blocks the deal.
create or replace function private.deals_mirror_lead_messages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.lead is null then
    return null;
  end if;
  begin
    perform private.mirror_lead_messages_to_deal(new.id);
  exception when others then
    raise warning 'mirror Explee thread into deal %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

create trigger mirror_lead_messages
after insert on public.deals
for each row execute function private.deals_mirror_lead_messages();

create table private.explee_sync_state (
  id boolean primary key default true check (id),
  running boolean not null default false,
  run_id uuid,
  started_at timestamptz,
  scheduled_at timestamptz,
  last_run_at timestamptz,
  last_result jsonb,
  last_error text not null default ''
);
alter table private.explee_sync_state enable row level security;
revoke all on private.explee_sync_state from public, anon, authenticated;
insert into private.explee_sync_state (id) values (true) on conflict do nothing;

-- The endpoint syncs only once EXPLEE_SYNC_INTERVAL has passed since its last slot; "0" or no EXPLEE_API_KEY means never.
select cron.schedule('explee-sync', '* * * * *', $$select private.call_api('/api/internal/cron/explee-sync')$$);
