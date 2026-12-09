# Konex

Keeper of Network Email Execution: send personal emails in bulk from your own Gmail account.
Contacts, templates, campaigns sent in batches (with pause and resume), Gmail email accounts,
people, and an overview page. Each person's contacts, templates, campaigns, Gmail accounts and
stats are their own; people can send each other contacts, which the receiver accepts or declines.

The React frontend (`frontend/`) runs on hosted Supabase (`supabase/`): Postgres with row-level
security, Supabase Auth (email + password), one Edge Function for custom API routes, and `pg_cron`
for scheduled jobs. There is no other server.

## Layout

```
frontend/                      React 18 + Vite + TypeScript
  src/lib/supabase.ts          Supabase client, Storage helpers
  src/api/records.ts           table access through supabase-js (RLS applies)
  src/api/client.ts            axios client for the `api` Edge Function
supabase/
  config.jsonc                 Supabase CLI config (`api` runs with verify_jwt off; it checks tokens itself)
  migrations/                  schema, access rules, scheduled jobs (latest scope: *_konex_email_scope.sql)
  functions/api/               the `api` Edge Function (Hono): routes/users, email-blasts, senders
  functions/_shared/           code shared by the routes (auth, db, Gmail, campaign worker)
  scripts/create-user.mjs      creates a user from the command line
```

The browser reads and writes contacts (`leads`) and templates (`email_templates`) directly through
PostgREST (CSV import included) and loads the overview with the `overview_stats` RPC. It may
read campaigns, recipients, people and the non-secret columns of email accounts; every other write
(campaigns, people, Gmail accounts) goes through the Edge Function at
`<SUPABASE_URL>/functions/v1/api/...`. Every row has an `owner`; policies let an active person
(`private.is_member()`) reach only their own rows. Contact sharing runs through the `share_contacts`,
`accept_contact_share`, `decline_contact_share` and `cancel_contact_share` functions.

## Local development

```sh
cp .env.example .env      # fill in the values described in the file
cd frontend && yarn install && yarn dev   # http://localhost:5180, talks to the hosted project
```

The frontend reads `VITE_*` values from the repo-root `.env`. Only `VITE_*` names reach the browser.

## First user

Public sign-up is off. Create the first person from the repo root; the script asks for the password
without echoing it:

```sh
node supabase/scripts/create-user.mjs you@example.com "Your Name"
```

After that, anyone signed in can add people from Settings.

## Deploying backend changes

With the [Supabase CLI](https://supabase.com/docs/guides/cli) logged in (`SUPABASE_ACCESS_TOKEN`) and
the project linked (`supabase link --project-ref <ref>`):

```sh
supabase db push                              # apply new migrations
supabase functions deploy api --use-api       # deploy the Edge Function (no Docker needed)
supabase secrets set --env-file <file>        # function secrets, see .env.example
```

Checks before deploying:

```sh
cd supabase/functions/api
deno check index.ts
deno lint ..
deno test --allow-env --allow-net=none ../_shared/ routes/
```

Rules that are easy to miss:

- New tables are not reachable through the Data API until you grant them: add
  `grant select, insert, update, delete on public.<table> to authenticated;` (only the operations its
  policies allow) next to the table's RLS policies, using `owner = (select auth.uid()) and
  (select private.is_member())` in the policies. Secrets and job queues (`email_blast_jobs`, `gmail_oauth_states`, Gmail tokens) get no
  browser access. The function connects as the database owner and is not affected.
- The Edge Function's Postgres client runs with query pipelining off (`_shared/db.ts`). The
  transaction pooler stalls on pipelined queries from Edge Functions; keep it off.
- With pipelining off, postgres.js `sql.begin` cannot start a transaction (it fails with
  `UNSAFE_TRANSACTION`). Use `transaction(async (tx) => ...)` from `_shared/db.ts` instead.

## Scheduled jobs

`pg_cron` calls the function's `/api/internal/cron/*` routes through `private.call_api`, which reads
the function URL and shared secret from Vault (`api_base_url`, `cron_secret`; the secret must match the
function's `CRON_SECRET`).

| Job | Schedule | Work |
| --- | --- | --- |
| `email-blasts` | every minute | sends the next due batch of each campaign that is sending (paused campaigns wait) |

## Gmail

Email accounts connect through Google OAuth (`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, see
`.env.example`). Register the redirect URI
`https://<project-ref>.supabase.co/functions/v1/api/senders/gmail/callback` in Google Cloud; after
sign-in the function redirects to `<FRONTEND_URL>/settings/accounts`. When Google rejects an
account's refresh token (`invalid_grant`), the account is flagged `needs_reconnect` and shows up on
the overview until someone reconnects it.
