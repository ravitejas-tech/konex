insert into public.roles ("name", label, is_system, modules) values
  ('admin', 'Admin', true, array['dashboard', 'contact_requests', 'leads', 'campaigns', 'email_blasts', 'email_templates', 'proposals', 'proposal_approval', 'pipeline', 'senders', 'domains', 'calendar', 'users', 'deals', 'analytics']::text[]),
  ('sales_executive', 'Sales Executive', true, array['dashboard', 'leads', 'pipeline', 'campaigns', 'email_blasts', 'email_templates', 'proposals', 'senders', 'domains', 'calendar']::text[]),
  ('accounts', 'Accounts Team', true, array['dashboard', 'proposals', 'proposal_approval']::text[]),
  ('project_manager', 'Project Manager', true, array['dashboard', 'proposals']::text[])
on conflict do nothing;

insert into public.deal_stages ("name", slug, sort_order, is_system, win_probability, color) values
  ('Lead', 'lead', 0, false, 5, 'text-gray-500'),
  ('Qualified', 'qualified', 10, false, 20, 'text-blue-500'),
  ('Contacted', 'contacted', 20, false, 30, 'text-purple-500'),
  ('Demo Scheduled', 'demo_scheduled', 30, false, 50, 'text-orange-500'),
  ('Proposal Request', 'proposal_request', 35, false, 55, 'text-yellow-500'),
  ('Proposal Sent', 'proposal_sent', 40, false, 60, 'text-amber-500'),
  ('Negotiation', 'negotiation', 50, false, 80, 'text-pink-500'),
  ('Won', 'won', 60, true, 100, 'text-green-500'),
  ('Lost', 'lost', 70, true, 0, 'text-red-500')
on conflict do nothing;

insert into public.design_settings ("name", design_md) values ('default', '')
on conflict do nothing;
