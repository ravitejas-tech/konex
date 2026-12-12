# Konex

Konex is "Keeper of Network Email Execution": a small app for sending personal emails in bulk from
your own Gmail account. It is **not** a CRM. The whole product is:

| UI name | What it is | Table(s) |
| --- | --- | --- |
| Overview | Stats: emails sent, delivery rate, contacts, campaigns, weekly chart, things that need attention | `overview_stats()` RPC |
| Campaigns | Write a message (with optional attached files), pick contacts, send in batches, watch progress, pause/resume | `email_blasts`, `email_blast_leads`, `email_blast_jobs` |
| Contacts | Name, email, phone, company; add one or import a CSV; send some to a teammate, who accepts or declines | `leads`, `contact_shares`, `contact_share_items` |
| Templates | Reusable subject + HTML body with `{name}` `{company}` `{email}` `{phone}` `{sender_name}`, plus attached files | `email_templates` |
| Settings | Email accounts (Gmail OAuth), People (anyone can add or deactivate people), change password | `sender_accounts`, `users` |

The public landing page (`/`) presents Konex to job seekers (switching jobs, laid off, freshers,
returning after a break) as an email blaster that automates outreach to recruiters. The page shows no
prices and never mentions getting recruiter/HR contacts or how many; every button opens WhatsApp
("Get started"), where the team shares pricing. Business plans, offered on WhatsApp only: a pack of 50
recruiter (HR) contacts (₹50), email blast, meaning Campaigns, as a one-time ₹50 unlock, or both for
₹90. Prices and the WhatsApp number live in `frontend/src/constants/plans.ts`. The public
pages are pre-rendered for search engines and AI answer engines (see `.claude/rules/frontend.md`); the site URL
for canonical links and the sitemap lives in `frontend/src/constants/site.ts`.

Each person's data is their own: every row has an `owner`, and nobody sees another person's
contacts, templates, campaigns, Gmail accounts or stats. Sharing copies contacts only after the
receiver accepts.

Do not add pipeline, proposals, marketing, analytics, roles or other CRM features back unless the
user asks. Table names keep their old names (`leads`, `email_blasts`, …); the UI says Contacts,
Campaigns, Email accounts and People. Use the UI names in anything a person reads.

## Architecture

- `frontend/`: React 18 + Vite + TypeScript + Tailwind + react-query. Mobile-first "Konex Clay"
  design (claymorphism). Talks to Supabase directly with supabase-js for plain table work (RLS
  applies) and to the `api` Edge Function for anything with rules, Gmail or secrets.
- `supabase/`: hosted Supabase only. Postgres with RLS, Supabase Auth (email + password), one Edge
  Function `api` (Deno + Hono), `pg_cron` calling `/api/internal/cron/*`. There is no other server
  and no Docker.
- Design source of truth: the "Konex mobile redesign (Claymorphism)" canvas,
  https://claude.ai/artifact/4r3prJnD993jGRs41rS2tG. New screens are designed there first.

Rules load automatically when you touch matching files:
- `.claude/rules/design-system.md`: colours, type, clay surfaces, components, mobile vs desktop.
- `.claude/rules/frontend.md`: React, data access, routing, state, testing the UI.
- `.claude/rules/backend.md`: Edge Function, migrations, RLS and grants, cron, deploys.

Skills: `konex-screen` (build or change a screen), `supabase-change` (change the database or the
Edge Function and ship it safely).

## Commands

```sh
cd frontend && yarn dev                      # http://localhost:5180 against the hosted project
cd frontend && node_modules/.bin/tsc -b      # type-check (must be clean)
cd frontend && node_modules/.bin/vite build && node scripts/prerender.mjs  # production build + pre-rendered public pages

cd supabase/functions/api && deno check index.ts
cd supabase/functions/api && deno lint ..
cd supabase/functions/api && deno test --allow-env --allow-net=none ../_shared/ routes/
```

The frontend reads `VITE_*` values from the repo-root `.env`. The global `yarn` is v1; the
lockfile is Yarn 4, so run installs with a Yarn 4 binary (`yarn set version` is not committed).

## Working rules

- Never print, paste or commit secrets. `.env` holds the Supabase secret key, database URL, access
  token and cron secret; read values into environment variables without echoing them.
- Anything that changes the hosted project (migrations, function deploys, secrets, auth settings)
  needs the user's go-ahead for that change. The Supabase CLI refuses production changes in agent
  mode without `--yes`; only pass it after the user agreed.
- The database is shared by everyone using the app: prefer additive, reversible migrations and say
  clearly when one drops data.
- Code comments: don't add explanatory comments unless the surrounding code already uses them;
  put the reasoning in the commit message instead.
- Commits and pushes only when the user asks. No AI attribution in commit messages or PRs.
