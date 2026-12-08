create or replace function public.set_updated()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated := now();
  return new;
end;
$$;

create table public.ai_skills (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  skill_id text not null default '',
  version_id text not null default '',
  content_hash text not null default '',
  published_at timestamptz,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  check ("name" <> ''),
  check (skill_id <> '')
);
create unique index idx_ai_skills_name on public.ai_skills (name);

create table public.analytics_connections (
  id uuid primary key default gen_random_uuid(),
  platform text not null,
  account_id text not null default '',
  account_name text not null default '',
  uploads_playlist_id text not null default '',
  access_token text not null default '',
  refresh_token text not null default '',
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  last_sync_error text not null default '',
  reconnect_required boolean not null default false,
  check (platform in ('instagram', 'youtube')),
  check (char_length(access_token) <= 4000),
  check (char_length(refresh_token) <= 4000),
  check (char_length(last_sync_error) <= 2000)
);
create unique index idx_analytics_connections_platform on public.analytics_connections (platform);

create table public.analytics_oauth_states (
  id uuid primary key default gen_random_uuid(),
  state_key text not null default '',
  platform text not null,
  username text not null default '',
  expires_at text not null default '',
  check (state_key <> ''),
  check (char_length(state_key) <= 64),
  check (platform in ('instagram', 'youtube')),
  check (username <> ''),
  check (expires_at <> '')
);
create unique index idx_analytics_oauth_states_key on public.analytics_oauth_states (state_key);

create table public.analytics_posts (
  id uuid primary key default gen_random_uuid(),
  platform text not null,
  account_id text not null default '',
  external_id text not null default '',
  content_type text not null default '',
  title text not null default '',
  caption text not null default '',
  permalink text not null default '',
  thumbnail_url text not null default '',
  posted_at timestamptz not null,
  metrics jsonb,
  insights_synced_at timestamptz,
  synced_at timestamptz,
  check (platform in ('instagram', 'youtube')),
  check (account_id <> ''),
  check (external_id <> ''),
  check (content_type in ('', 'image', 'carousel', 'video', 'reel', 'short')),
  check (char_length(title) <= 200),
  check (char_length(caption) <= 10000),
  check (char_length(permalink) <= 2000),
  check (char_length(thumbnail_url) <= 4000)
);
create unique index idx_analytics_posts_platform_external on public.analytics_posts (platform, external_id);
create index idx_analytics_posts_posted_at on public.analytics_posts (posted_at);

create table public.brand_assets (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  description text not null default '',
  image text not null default '',
  is_active boolean not null default false,
  sort_order double precision not null default 0,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  check ("name" <> ''),
  check (char_length("name") <= 200),
  check (char_length(description) <= 2000),
  check (image <> '')
);

create table public.brand_knowledge (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  category text not null,
  content text not null default '',
  "source" text not null default '',
  is_active boolean not null default false,
  sort_order double precision not null default 0,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  campaign uuid,
  bucket text not null default '',
  email_template uuid,
  check (title <> ''),
  check (char_length(title) <= 200),
  check (category in ('business', 'offerings', 'audience', 'positioning', 'voice', 'visual', 'channels', 'proof', 'rules', 'learned')),
  check (content <> ''),
  check (char_length(content) <= 20000),
  check ("source" in ('', 'website', 'manual', 'learned')),
  check (bucket in ('', 'campaigns', 'email_templates'))
);

create table public.calendar_entries (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  caption text not null default '',
  description text not null default '',
  publish_date text not null default '',
  content_format text not null default '',
  status text not null default '',
  content_pillar text not null default '',
  platforms text not null default '',
  execution_notes text not null default '',
  reference_link text not null default '',
  assigned_to text not null default '',
  progress double precision not null default 0,
  tags text not null default '',
  created_by text not null default '',
  campaign uuid,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  ai_generated boolean not null default false
);

create table public.calendar_formats (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  slug text not null default '',
  is_active boolean not null default false,
  sort_order double precision not null default 0
);
create unique index idx_calendar_formats_unique_slug on public.calendar_formats (slug);

create table public.calendar_pillars (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  slug text not null default '',
  is_active boolean not null default false,
  sort_order double precision not null default 0
);
create unique index idx_calendar_pillars_unique_slug on public.calendar_pillars (slug);

create table public.calendar_platforms (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  slug text not null default '',
  is_active boolean not null default false,
  sort_order double precision not null default 0
);
create unique index idx_calendar_platforms_unique_slug on public.calendar_platforms (slug);

create table public.calendar_tags (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  slug text not null default '',
  is_active boolean not null default false,
  sort_order double precision not null default 0
);
create unique index idx_calendar_tags_unique_slug on public.calendar_tags (slug);

create table public.company_stamps (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  image_data text not null default '',
  is_active boolean not null default false,
  created_by text not null default '',
  created timestamptz not null default now()
);

create table public.contact_requests (
  id uuid primary key default gen_random_uuid(),
  store_brand_name text not null default '',
  full_name text not null default '',
  work_email text not null default '',
  message text not null default '',
  status text not null default '',
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table public.deal_activities (
  id uuid primary key default gen_random_uuid(),
  "type" text not null default '',
  actor text not null default '',
  description text not null default '',
  old_value text not null default '',
  new_value text not null default '',
  deal uuid,
  created timestamptz not null default now(),
  external_id text not null default ''
);
create index idx_deal_activities_external_id on public.deal_activities (deal, external_id);

create table public.deal_stages (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  slug text not null default '',
  sort_order double precision not null default 0,
  is_system boolean not null default false,
  win_probability double precision not null default 0,
  color text not null default ''
);
create unique index idx_deal_stages_unique_slug on public.deal_stages (slug);

create table public.deal_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  due_date text not null default '',
  is_done boolean not null default false,
  assigned_to text not null default '',
  created_by text not null default '',
  deal uuid,
  created timestamptz not null default now()
);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  company text not null default '',
  contact_name text not null default '',
  contact_email text not null default '',
  contact_phone text not null default '',
  stage text not null default '',
  amount double precision not null default 0,
  currency text not null default '',
  mrr double precision not null default 0,
  win_probability double precision not null default 0,
  "source" text not null default '',
  health text not null default '',
  priority text not null default '',
  tags text not null default '',
  expected_close_date text not null default '',
  closed_at text not null default '',
  industry text not null default '',
  client_type text not null default '',
  competitors text not null default '',
  deployment_target text not null default '',
  project_start_date text not null default '',
  subscription_start_date text not null default '',
  subscription_end_date text not null default '',
  address text not null default '',
  address2 text not null default '',
  city text not null default '',
  "state" text not null default '',
  postal_code text not null default '',
  country text not null default '',
  loss_reason text not null default '',
  loss_notes text not null default '',
  owner text not null default '',
  created_by text not null default '',
  lead uuid,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table public.design_settings (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  design_md text not null default '',
  updated_by text not null default '',
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  check ("name" <> ''),
  check (char_length(design_md) <= 200000)
);
create unique index idx_design_settings_name on public.design_settings (name);

create table public.domains (
  id uuid primary key default gen_random_uuid(),
  domain text not null default '',
  spf_status text not null default '',
  spf_record text not null default '',
  dkim_status text not null default '',
  dkim_selector text not null default '',
  dmarc_status text not null default '',
  dmarc_record text not null default '',
  is_blacklisted boolean not null default false,
  blacklists_found text not null default '',
  health_score double precision not null default 0,
  last_checked_at text not null default '',
  created timestamptz not null default now()
);
create unique index idx_domains_unique_domain on public.domains (domain);

create table public.email_blast_leads (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  email text not null default '',
  sent boolean not null default false,
  failed boolean not null default false,
  error_message text not null default '',
  sent_at text not null default '',
  campaign uuid,
  lead uuid
);

create table public.email_blasts (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  subject text not null default '',
  body_html text not null default '',
  body_text text not null default '',
  sender_name text not null default '',
  sender_email text not null default '',
  status text not null default '',
  total_recipients double precision not null default 0,
  total_sent double precision not null default 0,
  total_failed double precision not null default 0,
  batch_size double precision not null default 0,
  delay_between_batches double precision not null default 0,
  created_by text not null default '',
  sent_at text not null default '',
  error_message text not null default '',
  sender_account uuid,
  created timestamptz not null default now()
);

create table public.email_templates (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  subject text not null default '',
  body_html text not null default '',
  body_text text not null default '',
  category text not null default '',
  is_system boolean not null default false,
  created_by text not null default '',
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table public.gmail_oauth_states (
  id uuid primary key default gen_random_uuid(),
  state_key text not null default '',
  username text not null default '',
  "name" text not null default '',
  is_default boolean not null default false,
  sender_id text not null default '',
  expires_at text not null default '',
  check (state_key <> ''),
  check (char_length(state_key) <= 64),
  check (username <> ''),
  check (char_length(username) <= 255),
  check ("name" <> ''),
  check (char_length("name") <= 255),
  check (char_length(sender_id) <= 30),
  check (expires_at <> ''),
  check (char_length(expires_at) <= 64)
);
create unique index idx_gmail_oauth_states_key on public.gmail_oauth_states (state_key);
create index idx_gmail_oauth_states_expires on public.gmail_oauth_states (expires_at);

create table public.lead_list_members (
  id uuid primary key default gen_random_uuid(),
  "list" uuid,
  lead uuid
);
create unique index idx_lead_list_members_unique on public.lead_list_members (list,lead);

create table public.lead_lists (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  description text not null default '',
  created_by text not null default '',
  created timestamptz not null default now()
);

create table public.lead_messages (
  id uuid primary key default gen_random_uuid(),
  lead uuid not null,
  "source" text not null default '',
  external_id text not null default '',
  direction text not null,
  from_email text not null default '',
  to_email text not null default '',
  subject text not null default '',
  body_text text not null default '',
  intent text not null default '',
  sent_at timestamptz,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  check ("source" <> ''),
  check (external_id <> ''),
  check (direction in ('sent', 'reply')),
  check (char_length(subject) <= 10000)
);
create unique index idx_lead_messages_external_id on public.lead_messages (source, external_id);
create index idx_lead_messages_lead_sent_at on public.lead_messages (lead, sent_at);

create table public.lead_vpi_answers (
  id uuid primary key default gen_random_uuid(),
  lead uuid,
  question uuid,
  "option" uuid,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);
create unique index idx_lead_vpi_answers_unique_lead_question on public.lead_vpi_answers (lead,question) where lead is not null and question is not null;

create table public.lead_vpi_scores (
  id uuid primary key default gen_random_uuid(),
  total_score double precision not null default 0,
  category_scores text not null default '',
  evaluated_at text not null default '',
  lead uuid
);
create unique index idx_lead_vpi_scores_unique_lead on public.lead_vpi_scores (lead) where lead is not null;

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  email text not null default '',
  company text not null default '',
  phone text not null default '',
  title text not null default '',
  industry text not null default '',
  city text not null default '',
  "state" text not null default '',
  country text not null default '',
  linkedin_url text not null default '',
  website text not null default '',
  "source" text not null default '',
  category text not null default '',
  tag text not null default '',
  status text not null default '',
  notes text not null default '',
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  explee_person_id text not null default '',
  explee_campaign_id text not null default ''
);
create unique index idx_leads_unique_email on public.leads (email);
create index idx_leads_explee_person_id on public.leads (explee_person_id);

create table public.marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  description text not null default '',
  start_date text not null default '',
  end_date text not null default '',
  objective text not null default '',
  purpose text not null default '',
  expected_outputs text not null default '',
  status text not null default '',
  created_by text not null default '',
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  workflow jsonb
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  "user" text not null default '',
  title text not null default '',
  message text not null default '',
  link text not null default '',
  is_read boolean not null default false,
  created timestamptz not null default now()
);

create table public.proposal_activities (
  id uuid primary key default gen_random_uuid(),
  "type" text not null default '',
  actor text not null default '',
  description text not null default '',
  email_html text not null default '',
  old_value text not null default '',
  new_value text not null default '',
  proposal uuid,
  created timestamptz not null default now()
);

create table public.proposal_statuses (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  slug text not null default '',
  is_system boolean not null default false,
  sort_order double precision not null default 0
);
create unique index idx_proposal_statuses_unique_slug on public.proposal_statuses (slug);

create table public.proposal_versions (
  id uuid primary key default gen_random_uuid(),
  version_number double precision not null default 0,
  subject text not null default '',
  body_html text not null default '',
  change_note text not null default '',
  change_summary_json text not null default '',
  pdf_data_json text not null default '',
  pdf_filename text not null default '',
  attachment_names text not null default '',
  gmail_message_id text not null default '',
  previous_status text not null default '',
  approver_username text not null default '',
  approved_at text not null default '',
  created_by text not null default '',
  sent_by text not null default '',
  sent_at text not null default '',
  proposal uuid,
  created timestamptz not null default now()
);
create unique index idx_proposal_version on public.proposal_versions (proposal,version_number) where proposal is not null;

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  lead_name text not null default '',
  lead_email text not null default '',
  sender_name text not null default '',
  sender_email text not null default '',
  cc_emails text not null default '',
  bcc_emails text not null default '',
  subject text not null default '',
  body_html text not null default '',
  body_text text not null default '',
  pdf_data_json text not null default '',
  signature_url text not null default '',
  stamp_url text not null default '',
  approver_username text not null default '',
  approved_at text not null default '',
  rejection_reason text not null default '',
  gmail_thread_id text not null default '',
  gmail_message_id_header text not null default '',
  deadline text not null default '',
  reminder_date text not null default '',
  reminder_sent boolean not null default false,
  status text not null default '',
  assigned_accounts_user text not null default '',
  invoice_status text not null default '',
  project_manager text not null default '',
  project_status text not null default '',
  proposal_type text not null default '',
  current_version double precision not null default 0,
  proposal_number text not null default '',
  folder_slug text not null default '',
  created_by text not null default '',
  sent_at text not null default '',
  lead uuid,
  deal uuid,
  sender_account uuid,
  template uuid,
  storage_path text not null default '',
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  check (char_length(storage_path) <= 1024)
);
create unique index idx_proposals_unique_proposal_number on public.proposals (proposal_number) where proposal_number <> '';

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  label text not null default '',
  is_system boolean not null default false,
  modules text[] not null default '{}',
  check (modules <@ array['dashboard', 'contact_requests', 'leads', 'campaigns', 'email_blasts', 'email_templates', 'proposals', 'proposal_approval', 'pipeline', 'senders', 'domains', 'calendar', 'users', 'deals', 'analytics']::text[])
);
create unique index idx_roles_unique_name on public.roles (name);

create table public.sender_accounts (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  email text not null default '',
  gmail_client_id text not null default '',
  gmail_client_secret text not null default '',
  gmail_refresh_token text not null default '',
  is_default boolean not null default false,
  created timestamptz not null default now()
);
create unique index idx_sender_accounts_unique_email on public.sender_accounts (email);

create table public.social_posts (
  id uuid primary key default gen_random_uuid(),
  entry uuid not null,
  campaign uuid,
  platform text not null,
  format text not null default '',
  copy text not null default '',
  visual_brief text not null default '',
  hashtags text not null default '',
  status text not null default 'draft',
  scheduled_at timestamptz,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  approved_by text not null default '',
  approved_at timestamptz,
  review_note text not null default '',
  published_at timestamptz,
  published_url text not null default '',
  published_by text not null default '',
  visual text not null default '',
  visual_prompt text not null default '',
  visual_status text not null default '',
  visual_request_id text not null default '',
  visual_error text not null default '',
  "references" text[] not null default '{}',
  video text not null default '',
  visual_generator text not null default '',
  publish_date text not null default '',
  check (platform in ('linkedin', 'facebook', 'instagram', 'x')),
  check (char_length(copy) <= 20000),
  check (char_length(visual_brief) <= 5000),
  check (char_length(hashtags) <= 1000),
  check (status in ('draft', 'in_review', 'approved', 'rejected', 'scheduled', 'published')),
  check (char_length(review_note) <= 2000),
  check (char_length(published_url) <= 2000),
  check (char_length(visual_prompt) <= 6000),
  check (visual_status in ('', 'generating', 'ready', 'failed')),
  check (char_length(visual_error) <= 2000),
  check (char_length(publish_date) <= 10)
);
create index idx_social_posts_entry on public.social_posts (entry);

create table public.user_signatures (
  id uuid primary key default gen_random_uuid(),
  username text not null default '',
  title text not null default '',
  image_data text not null default '',
  is_default boolean not null default false,
  created timestamptz not null default now()
);

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  "name" text not null default '',
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  username text not null default '',
  is_active boolean not null default true,
  role uuid not null,
  check (email <> ''),
  check (char_length("name") <= 255),
  check (username <> '')
);
create unique index idx_users_username on public.users (username);
create unique index idx_users_email on public.users (lower(email));

create table public.visual_generations (
  id uuid primary key default gen_random_uuid(),
  post uuid,
  generator text not null default '',
  params jsonb,
  estimate_usd double precision not null default 0,
  status text not null,
  request_id text not null default '',
  error text not null default '',
  created_by text not null default '',
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  check (generator <> ''),
  check (status in ('prepared', 'queued', 'completed', 'failed', 'nsfw', 'canceled', 'discarded')),
  check (char_length(error) <= 2000)
);
create index idx_visual_generations_created on public.visual_generations (created);

create table public.vpi_categories (
  id uuid primary key default gen_random_uuid(),
  "name" text not null default '',
  description text not null default '',
  max_score double precision not null default 0,
  sort_order double precision not null default 0,
  is_active boolean not null default false,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table public.vpi_options (
  id uuid primary key default gen_random_uuid(),
  label text not null default '',
  score_value double precision not null default 0,
  sort_order double precision not null default 0,
  question uuid,
  created timestamptz not null default now()
);

create table public.vpi_questions (
  id uuid primary key default gen_random_uuid(),
  "text" text not null default '',
  sort_order double precision not null default 0,
  is_active boolean not null default false,
  category uuid,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

alter table public.brand_knowledge add foreign key (campaign) references public.marketing_campaigns (id) on delete set null;
create index on public.brand_knowledge (campaign);
alter table public.brand_knowledge add foreign key (email_template) references public.email_templates (id) on delete set null;
create index on public.brand_knowledge (email_template);
alter table public.calendar_entries add foreign key (campaign) references public.marketing_campaigns (id) on delete set null;
create index on public.calendar_entries (campaign);
alter table public.deal_activities add foreign key (deal) references public.deals (id) on delete set null;
alter table public.deal_tasks add foreign key (deal) references public.deals (id) on delete set null;
create index on public.deal_tasks (deal);
alter table public.deals add foreign key (lead) references public.leads (id) on delete set null;
create index on public.deals (lead);
alter table public.email_blast_leads add foreign key (campaign) references public.email_blasts (id) on delete set null;
create index on public.email_blast_leads (campaign);
alter table public.email_blast_leads add foreign key (lead) references public.leads (id) on delete set null;
create index on public.email_blast_leads (lead);
alter table public.email_blasts add foreign key (sender_account) references public.sender_accounts (id) on delete set null;
create index on public.email_blasts (sender_account);
alter table public.lead_list_members add foreign key ("list") references public.lead_lists (id) on delete set null;
alter table public.lead_list_members add foreign key (lead) references public.leads (id) on delete set null;
create index on public.lead_list_members (lead);
alter table public.lead_messages add foreign key (lead) references public.leads (id) on delete cascade;
alter table public.lead_vpi_answers add foreign key (lead) references public.leads (id) on delete set null;
alter table public.lead_vpi_answers add foreign key (question) references public.vpi_questions (id) on delete set null;
create index on public.lead_vpi_answers (question);
alter table public.lead_vpi_answers add foreign key ("option") references public.vpi_options (id) on delete set null;
create index on public.lead_vpi_answers ("option");
alter table public.lead_vpi_scores add foreign key (lead) references public.leads (id) on delete set null;
alter table public.proposal_activities add foreign key (proposal) references public.proposals (id) on delete set null;
create index on public.proposal_activities (proposal);
alter table public.proposal_versions add foreign key (proposal) references public.proposals (id) on delete set null;
alter table public.proposals add foreign key (lead) references public.leads (id) on delete set null;
create index on public.proposals (lead);
alter table public.proposals add foreign key (deal) references public.deals (id) on delete set null;
create index on public.proposals (deal);
alter table public.proposals add foreign key (sender_account) references public.sender_accounts (id) on delete set null;
create index on public.proposals (sender_account);
alter table public.proposals add foreign key (template) references public.email_templates (id) on delete set null;
create index on public.proposals (template);
alter table public.social_posts add foreign key (entry) references public.calendar_entries (id) on delete cascade;
alter table public.social_posts add foreign key (campaign) references public.marketing_campaigns (id) on delete cascade;
create index on public.social_posts (campaign);
alter table public.users add foreign key (role) references public.roles (id) on delete restrict;
create index on public.users (role);
alter table public.visual_generations add foreign key (post) references public.social_posts (id) on delete set null;
create index on public.visual_generations (post);
alter table public.vpi_options add foreign key (question) references public.vpi_questions (id) on delete set null;
create index on public.vpi_options (question);
alter table public.vpi_questions add foreign key (category) references public.vpi_categories (id) on delete set null;
create index on public.vpi_questions (category);

create trigger set_updated before update on public.ai_skills for each row execute function public.set_updated();
create trigger set_updated before update on public.brand_assets for each row execute function public.set_updated();
create trigger set_updated before update on public.brand_knowledge for each row execute function public.set_updated();
create trigger set_updated before update on public.calendar_entries for each row execute function public.set_updated();
create trigger set_updated before update on public.contact_requests for each row execute function public.set_updated();
create trigger set_updated before update on public.deals for each row execute function public.set_updated();
create trigger set_updated before update on public.design_settings for each row execute function public.set_updated();
create trigger set_updated before update on public.email_templates for each row execute function public.set_updated();
create trigger set_updated before update on public.lead_messages for each row execute function public.set_updated();
create trigger set_updated before update on public.lead_vpi_answers for each row execute function public.set_updated();
create trigger set_updated before update on public.leads for each row execute function public.set_updated();
create trigger set_updated before update on public.marketing_campaigns for each row execute function public.set_updated();
create trigger set_updated before update on public.proposals for each row execute function public.set_updated();
create trigger set_updated before update on public.social_posts for each row execute function public.set_updated();
create trigger set_updated before update on public.users for each row execute function public.set_updated();
create trigger set_updated before update on public.visual_generations for each row execute function public.set_updated();
create trigger set_updated before update on public.vpi_categories for each row execute function public.set_updated();
create trigger set_updated before update on public.vpi_questions for each row execute function public.set_updated();
