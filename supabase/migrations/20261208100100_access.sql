create schema if not exists private;
grant usage on schema private to anon, authenticated;

create or replace function private.current_role_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.role from public.users u where u.id = auth.uid() and u.is_active
$$;

create or replace function private.current_username()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.username from public.users u where u.id = auth.uid() and u.is_active
$$;

create or replace function private.has_module(module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.users u
    join public.roles r on r.id = u.role
    where u.id = auth.uid() and u.is_active and module = any (r.modules)
  )
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.users u
    join public.roles r on r.id = u.role
    where u.id = auth.uid() and u.is_active and r.name = 'admin'
  )
$$;

grant execute on all functions in schema private to anon, authenticated;

alter table public.ai_skills enable row level security;
create policy "ai_skills read" on public.ai_skills for select to authenticated using ((select private.is_admin()));
create policy "ai_skills create" on public.ai_skills for insert to authenticated with check ((select private.is_admin()));
create policy "ai_skills update" on public.ai_skills for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "ai_skills delete" on public.ai_skills for delete to authenticated using ((select private.is_admin()));

alter table public.analytics_connections enable row level security;

alter table public.analytics_oauth_states enable row level security;

alter table public.analytics_posts enable row level security;
create policy "analytics_posts read" on public.analytics_posts for select to authenticated using ((select private.has_module('analytics')));

alter table public.brand_assets enable row level security;
create policy "brand_assets read" on public.brand_assets for select to authenticated using ((select private.is_admin()));
create policy "brand_assets create" on public.brand_assets for insert to authenticated with check ((select private.is_admin()));
create policy "brand_assets update" on public.brand_assets for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "brand_assets delete" on public.brand_assets for delete to authenticated using ((select private.is_admin()));

alter table public.brand_knowledge enable row level security;
create policy "brand_knowledge read" on public.brand_knowledge for select to authenticated using ((select private.is_admin()));
create policy "brand_knowledge create" on public.brand_knowledge for insert to authenticated with check ((select private.is_admin()));
create policy "brand_knowledge update" on public.brand_knowledge for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "brand_knowledge delete" on public.brand_knowledge for delete to authenticated using ((select private.is_admin()));

alter table public.calendar_entries enable row level security;
create policy "calendar_entries read" on public.calendar_entries for select to authenticated using ((select private.has_module('calendar')));
create policy "calendar_entries create" on public.calendar_entries for insert to authenticated with check ((select private.has_module('calendar')));
create policy "calendar_entries update" on public.calendar_entries for update to authenticated using ((select private.has_module('calendar'))) with check ((select private.has_module('calendar')));
create policy "calendar_entries delete" on public.calendar_entries for delete to authenticated using ((select private.has_module('calendar')));

alter table public.calendar_formats enable row level security;
create policy "calendar_formats read" on public.calendar_formats for select to authenticated using ((select private.has_module('calendar')));
create policy "calendar_formats create" on public.calendar_formats for insert to authenticated with check ((select private.has_module('calendar')));
create policy "calendar_formats update" on public.calendar_formats for update to authenticated using ((select private.has_module('calendar'))) with check ((select private.has_module('calendar')));
create policy "calendar_formats delete" on public.calendar_formats for delete to authenticated using ((select private.has_module('calendar')));

alter table public.calendar_pillars enable row level security;
create policy "calendar_pillars read" on public.calendar_pillars for select to authenticated using ((select private.has_module('calendar')));
create policy "calendar_pillars create" on public.calendar_pillars for insert to authenticated with check ((select private.has_module('calendar')));
create policy "calendar_pillars update" on public.calendar_pillars for update to authenticated using ((select private.has_module('calendar'))) with check ((select private.has_module('calendar')));
create policy "calendar_pillars delete" on public.calendar_pillars for delete to authenticated using ((select private.has_module('calendar')));

alter table public.calendar_platforms enable row level security;
create policy "calendar_platforms read" on public.calendar_platforms for select to authenticated using ((select private.has_module('calendar')));
create policy "calendar_platforms create" on public.calendar_platforms for insert to authenticated with check ((select private.has_module('calendar')));
create policy "calendar_platforms update" on public.calendar_platforms for update to authenticated using ((select private.has_module('calendar'))) with check ((select private.has_module('calendar')));
create policy "calendar_platforms delete" on public.calendar_platforms for delete to authenticated using ((select private.has_module('calendar')));

alter table public.calendar_tags enable row level security;
create policy "calendar_tags read" on public.calendar_tags for select to authenticated using ((select private.has_module('calendar')));
create policy "calendar_tags create" on public.calendar_tags for insert to authenticated with check ((select private.has_module('calendar')));
create policy "calendar_tags update" on public.calendar_tags for update to authenticated using ((select private.has_module('calendar'))) with check ((select private.has_module('calendar')));
create policy "calendar_tags delete" on public.calendar_tags for delete to authenticated using ((select private.has_module('calendar')));

alter table public.company_stamps enable row level security;
create policy "company_stamps read" on public.company_stamps for select to authenticated using ((select private.has_module('proposals')));

alter table public.contact_requests enable row level security;
create policy "contact_requests read" on public.contact_requests for select to authenticated using ((select private.has_module('contact_requests')));
create policy "contact_requests create" on public.contact_requests for insert to anon, authenticated with check (true);
create policy "contact_requests update" on public.contact_requests for update to authenticated using ((select private.has_module('contact_requests'))) with check ((select private.has_module('contact_requests')));
create policy "contact_requests delete" on public.contact_requests for delete to authenticated using ((select private.has_module('contact_requests')));

alter table public.deal_activities enable row level security;
create policy "deal_activities read" on public.deal_activities for select to authenticated using ((select private.has_module('pipeline')));
create policy "deal_activities create" on public.deal_activities for insert to authenticated with check ((select private.has_module('pipeline')));
create policy "deal_activities update" on public.deal_activities for update to authenticated using ((select private.has_module('pipeline'))) with check ((select private.has_module('pipeline')));
create policy "deal_activities delete" on public.deal_activities for delete to authenticated using ((select private.has_module('pipeline')));

alter table public.deal_stages enable row level security;
create policy "deal_stages read" on public.deal_stages for select to authenticated using ((select private.has_module('pipeline')));
create policy "deal_stages create" on public.deal_stages for insert to authenticated with check ((select private.has_module('pipeline')));
create policy "deal_stages update" on public.deal_stages for update to authenticated using ((select private.has_module('pipeline'))) with check ((select private.has_module('pipeline')));
create policy "deal_stages delete" on public.deal_stages for delete to authenticated using ((select private.has_module('pipeline')));

alter table public.deal_tasks enable row level security;
create policy "deal_tasks read" on public.deal_tasks for select to authenticated using ((select private.has_module('pipeline')));
create policy "deal_tasks create" on public.deal_tasks for insert to authenticated with check ((select private.has_module('pipeline')));
create policy "deal_tasks update" on public.deal_tasks for update to authenticated using ((select private.has_module('pipeline'))) with check ((select private.has_module('pipeline')));
create policy "deal_tasks delete" on public.deal_tasks for delete to authenticated using ((select private.has_module('pipeline')));

alter table public.deals enable row level security;
create policy "deals read" on public.deals for select to authenticated using ((select private.has_module('pipeline')));
create policy "deals create" on public.deals for insert to authenticated with check ((select private.has_module('pipeline')));
create policy "deals update" on public.deals for update to authenticated using ((select private.has_module('pipeline'))) with check ((select private.has_module('pipeline')));
create policy "deals delete" on public.deals for delete to authenticated using ((select private.has_module('pipeline')));

alter table public.design_settings enable row level security;
create policy "design_settings read" on public.design_settings for select to authenticated using ((select private.is_admin()));
create policy "design_settings update" on public.design_settings for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

alter table public.domains enable row level security;
create policy "domains read" on public.domains for select to authenticated using ((select private.has_module('domains')));
create policy "domains create" on public.domains for insert to authenticated with check ((select private.has_module('domains')));
create policy "domains update" on public.domains for update to authenticated using ((select private.has_module('domains'))) with check ((select private.has_module('domains')));
create policy "domains delete" on public.domains for delete to authenticated using ((select private.has_module('domains')));

alter table public.email_blast_leads enable row level security;
create policy "email_blast_leads read" on public.email_blast_leads for select to authenticated using ((select private.has_module('email_blasts')));
create policy "email_blast_leads create" on public.email_blast_leads for insert to authenticated with check ((select private.has_module('email_blasts')));
create policy "email_blast_leads update" on public.email_blast_leads for update to authenticated using ((select private.has_module('email_blasts'))) with check ((select private.has_module('email_blasts')));
create policy "email_blast_leads delete" on public.email_blast_leads for delete to authenticated using ((select private.has_module('email_blasts')));

alter table public.email_blasts enable row level security;
create policy "email_blasts read" on public.email_blasts for select to authenticated using ((select private.has_module('email_blasts')));
create policy "email_blasts create" on public.email_blasts for insert to authenticated with check ((select private.has_module('email_blasts')));
create policy "email_blasts update" on public.email_blasts for update to authenticated using ((select private.has_module('email_blasts'))) with check ((select private.has_module('email_blasts')));
create policy "email_blasts delete" on public.email_blasts for delete to authenticated using ((select private.has_module('email_blasts')));

alter table public.email_templates enable row level security;
create policy "email_templates read" on public.email_templates for select to authenticated using ((select private.has_module('email_templates')));
create policy "email_templates create" on public.email_templates for insert to authenticated with check ((select private.has_module('email_templates')));
create policy "email_templates update" on public.email_templates for update to authenticated using ((select private.has_module('email_templates'))) with check ((select private.has_module('email_templates')));
create policy "email_templates delete" on public.email_templates for delete to authenticated using ((select private.has_module('email_templates')));

alter table public.gmail_oauth_states enable row level security;

alter table public.lead_list_members enable row level security;
create policy "lead_list_members read" on public.lead_list_members for select to authenticated using ((select private.has_module('leads')));
create policy "lead_list_members create" on public.lead_list_members for insert to authenticated with check ((select private.has_module('leads')));
create policy "lead_list_members update" on public.lead_list_members for update to authenticated using ((select private.has_module('leads'))) with check ((select private.has_module('leads')));
create policy "lead_list_members delete" on public.lead_list_members for delete to authenticated using ((select private.has_module('leads')));

alter table public.lead_lists enable row level security;
create policy "lead_lists read" on public.lead_lists for select to authenticated using ((select private.has_module('leads')));
create policy "lead_lists create" on public.lead_lists for insert to authenticated with check ((select private.has_module('leads')));
create policy "lead_lists update" on public.lead_lists for update to authenticated using ((select private.has_module('leads'))) with check ((select private.has_module('leads')));
create policy "lead_lists delete" on public.lead_lists for delete to authenticated using ((select private.has_module('leads')));

alter table public.lead_messages enable row level security;
create policy "lead_messages read" on public.lead_messages for select to authenticated using ((select private.has_module('leads')));

alter table public.lead_vpi_answers enable row level security;
create policy "lead_vpi_answers read" on public.lead_vpi_answers for select to authenticated using ((select private.has_module('users')));
create policy "lead_vpi_answers create" on public.lead_vpi_answers for insert to authenticated with check ((select private.has_module('users')));
create policy "lead_vpi_answers update" on public.lead_vpi_answers for update to authenticated using ((select private.has_module('users'))) with check ((select private.has_module('users')));
create policy "lead_vpi_answers delete" on public.lead_vpi_answers for delete to authenticated using ((select private.has_module('users')));

alter table public.lead_vpi_scores enable row level security;
create policy "lead_vpi_scores read" on public.lead_vpi_scores for select to authenticated using ((select private.has_module('users')));
create policy "lead_vpi_scores create" on public.lead_vpi_scores for insert to authenticated with check ((select private.has_module('users')));
create policy "lead_vpi_scores update" on public.lead_vpi_scores for update to authenticated using ((select private.has_module('users'))) with check ((select private.has_module('users')));
create policy "lead_vpi_scores delete" on public.lead_vpi_scores for delete to authenticated using ((select private.has_module('users')));

alter table public.leads enable row level security;
create policy "leads read" on public.leads for select to authenticated using ((select private.has_module('leads')));
create policy "leads create" on public.leads for insert to authenticated with check ((select private.has_module('leads')));
create policy "leads update" on public.leads for update to authenticated using ((select private.has_module('leads'))) with check ((select private.has_module('leads')));
create policy "leads delete" on public.leads for delete to authenticated using ((select private.has_module('leads')));

alter table public.marketing_campaigns enable row level security;
create policy "marketing_campaigns read" on public.marketing_campaigns for select to authenticated using ((select private.has_module('campaigns')));
create policy "marketing_campaigns create" on public.marketing_campaigns for insert to authenticated with check ((select private.has_module('campaigns')));
create policy "marketing_campaigns update" on public.marketing_campaigns for update to authenticated using ((select private.has_module('campaigns'))) with check ((select private.has_module('campaigns')));
create policy "marketing_campaigns delete" on public.marketing_campaigns for delete to authenticated using ((select private.has_module('campaigns')));

alter table public.notifications enable row level security;
create policy "notifications read" on public.notifications for select to authenticated using ((select auth.uid()) is not null and "user" = (select private.current_username()));
create policy "notifications create" on public.notifications for insert to authenticated with check ((select auth.uid()) is not null);
create policy "notifications update" on public.notifications for update to authenticated using ((select auth.uid()) is not null and "user" = (select private.current_username())) with check ((select auth.uid()) is not null and "user" = (select private.current_username()));
create policy "notifications delete" on public.notifications for delete to authenticated using ((select auth.uid()) is not null and "user" = (select private.current_username()));

alter table public.proposal_activities enable row level security;
create policy "proposal_activities read" on public.proposal_activities for select to authenticated using ((select private.has_module('proposals')));
create policy "proposal_activities create" on public.proposal_activities for insert to authenticated with check ((select private.has_module('proposals')));
create policy "proposal_activities update" on public.proposal_activities for update to authenticated using ((select private.has_module('proposals'))) with check ((select private.has_module('proposals')));
create policy "proposal_activities delete" on public.proposal_activities for delete to authenticated using ((select private.has_module('proposals')));

alter table public.proposal_statuses enable row level security;
create policy "proposal_statuses read" on public.proposal_statuses for select to authenticated using ((select private.has_module('proposals')));
create policy "proposal_statuses create" on public.proposal_statuses for insert to authenticated with check ((select private.has_module('proposals')));
create policy "proposal_statuses update" on public.proposal_statuses for update to authenticated using ((select private.has_module('proposals'))) with check ((select private.has_module('proposals')));
create policy "proposal_statuses delete" on public.proposal_statuses for delete to authenticated using ((select private.has_module('proposals')));

alter table public.proposal_versions enable row level security;
create policy "proposal_versions read" on public.proposal_versions for select to authenticated using ((select private.has_module('proposals')));
create policy "proposal_versions create" on public.proposal_versions for insert to authenticated with check ((select private.has_module('proposals')));
create policy "proposal_versions update" on public.proposal_versions for update to authenticated using ((select private.has_module('proposals'))) with check ((select private.has_module('proposals')));
create policy "proposal_versions delete" on public.proposal_versions for delete to authenticated using ((select private.has_module('proposals')));

alter table public.proposals enable row level security;
create policy "proposals read" on public.proposals for select to authenticated using ((select private.has_module('proposals')));
create policy "proposals create" on public.proposals for insert to authenticated with check ((select private.has_module('proposals')));
create policy "proposals update" on public.proposals for update to authenticated using ((select private.has_module('proposals'))) with check ((select private.has_module('proposals')));
create policy "proposals delete" on public.proposals for delete to authenticated using ((select private.has_module('proposals')));

alter table public.roles enable row level security;
create policy "roles read" on public.roles for select to authenticated using (id = (select private.current_role_id()) or (select private.has_module('users')));
create policy "roles create" on public.roles for insert to authenticated with check ((select private.is_admin()));
create policy "roles update" on public.roles for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "roles delete" on public.roles for delete to authenticated using ((select private.is_admin()));

alter table public.sender_accounts enable row level security;
create policy "sender_accounts read" on public.sender_accounts for select to authenticated using ((select private.has_module('senders')));
create policy "sender_accounts create" on public.sender_accounts for insert to authenticated with check ((select private.has_module('senders')));
create policy "sender_accounts update" on public.sender_accounts for update to authenticated using ((select private.has_module('senders'))) with check ((select private.has_module('senders')));
create policy "sender_accounts delete" on public.sender_accounts for delete to authenticated using ((select private.has_module('senders')));

alter table public.social_posts enable row level security;
create policy "social_posts read" on public.social_posts for select to authenticated using ((select private.has_module('calendar')));
create policy "social_posts create" on public.social_posts for insert to authenticated with check ((select private.has_module('calendar')));
create policy "social_posts update" on public.social_posts for update to authenticated using ((select private.has_module('calendar'))) with check ((select private.has_module('calendar')));
create policy "social_posts delete" on public.social_posts for delete to authenticated using ((select private.has_module('calendar')));

alter table public.user_signatures enable row level security;
create policy "user_signatures read" on public.user_signatures for select to authenticated using ((select private.has_module('proposals')) and username = (select private.current_username()));

alter table public.users enable row level security;
create policy "users read" on public.users for select to authenticated using (id = (select auth.uid()) or (select private.has_module('users')));

alter table public.visual_generations enable row level security;
create policy "visual_generations read" on public.visual_generations for select to authenticated using ((select private.is_admin()));

alter table public.vpi_categories enable row level security;
create policy "vpi_categories read" on public.vpi_categories for select to authenticated using ((select private.has_module('users')));
create policy "vpi_categories create" on public.vpi_categories for insert to authenticated with check ((select private.has_module('users')));
create policy "vpi_categories update" on public.vpi_categories for update to authenticated using ((select private.has_module('users'))) with check ((select private.has_module('users')));
create policy "vpi_categories delete" on public.vpi_categories for delete to authenticated using ((select private.has_module('users')));

alter table public.vpi_options enable row level security;
create policy "vpi_options read" on public.vpi_options for select to authenticated using ((select private.has_module('users')));
create policy "vpi_options create" on public.vpi_options for insert to authenticated with check ((select private.has_module('users')));
create policy "vpi_options update" on public.vpi_options for update to authenticated using ((select private.has_module('users'))) with check ((select private.has_module('users')));
create policy "vpi_options delete" on public.vpi_options for delete to authenticated using ((select private.has_module('users')));

alter table public.vpi_questions enable row level security;
create policy "vpi_questions read" on public.vpi_questions for select to authenticated using ((select private.has_module('users')));
create policy "vpi_questions create" on public.vpi_questions for insert to authenticated with check ((select private.has_module('users')));
create policy "vpi_questions update" on public.vpi_questions for update to authenticated using ((select private.has_module('users'))) with check ((select private.has_module('users')));
create policy "vpi_questions delete" on public.vpi_questions for delete to authenticated using ((select private.has_module('users')));

revoke select, insert, update on public.sender_accounts from anon, authenticated;
grant select (id, "name", email, is_default, created) on public.sender_accounts to authenticated;
grant insert ("name", email, is_default), update ("name", email, is_default) on public.sender_accounts to authenticated;

revoke insert, update on public.social_posts from anon, authenticated;
grant insert (
  entry, campaign, platform, format, copy, visual_brief, hashtags, scheduled_at, approved_by, approved_at,
  review_note, published_at, published_url, published_by, visual, visual_prompt, visual_status,
  visual_request_id, visual_error, "references", video, visual_generator, publish_date
) on public.social_posts to authenticated;
grant update (entry, campaign, platform, format, copy, visual_brief, hashtags, "references", publish_date)
  on public.social_posts to authenticated;
