-- Proposal records change only through the /api/proposal-lifecycle routes; the browser keeps read access.
drop policy "proposals create" on public.proposals;
drop policy "proposals update" on public.proposals;
drop policy "proposals delete" on public.proposals;
drop policy "proposal_versions create" on public.proposal_versions;
drop policy "proposal_versions update" on public.proposal_versions;
drop policy "proposal_versions delete" on public.proposal_versions;
drop policy "proposal_activities create" on public.proposal_activities;
drop policy "proposal_activities update" on public.proposal_activities;
drop policy "proposal_activities delete" on public.proposal_activities;
drop policy "proposal_statuses create" on public.proposal_statuses;
drop policy "proposal_statuses update" on public.proposal_statuses;
drop policy "proposal_statuses delete" on public.proposal_statuses;

-- Proposal PDFs, signatures and company stamps are removed; proposals go out as email only.
alter table public.proposals
  drop column pdf_data_json,
  drop column signature_url,
  drop column stamp_url;
alter table public.proposal_versions
  drop column pdf_data_json,
  drop column pdf_filename,
  drop column change_summary_json;
drop table public.user_signatures;
drop table public.company_stamps;

insert into public.proposal_statuses ("name", slug, is_system, sort_order) values
  ('Draft', 'draft', true, 0),
  ('Sent', 'sent', true, 1),
  ('Signed', 'signed', true, 2),
  ('Rejected', 'rejected', true, 3),
  ('Expired', 'expired', true, 4)
on conflict (slug) do nothing;

select cron.schedule(
  'proposal-reminders',
  '*/5 * * * *',
  $$select private.call_api('/api/internal/cron/proposal-reminders')$$
);
