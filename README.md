# Konex

Leads, sales pipeline, proposals, email outreach and marketing campaigns in one workspace.

The React frontend (`frontend/`) runs on hosted Supabase (`supabase/`): Postgres with row-level
security, Supabase Auth (email + password), Storage, one Edge Function for custom API routes, and
`pg_cron` for scheduled jobs. There is no other server.

## Layout

```
frontend/                      React 18 + Vite + TypeScript
  src/lib/supabase.ts          Supabase client, Storage helpers
  src/api/records.ts           table access through supabase-js (RLS applies)
  src/api/client.ts            axios client for the `api` Edge Function
supabase/
  config.jsonc                 Supabase CLI config (`api` runs with verify_jwt off; it checks tokens itself)
  migrations/                  schema, access rules, storage buckets, seed data, scheduled jobs
  functions/api/               the `api` Edge Function (Hono); routes/ holds one module per area
  functions/_shared/           code shared by the routes (auth, db, storage, Gmail, AI providers, ...)
  scripts/create-user.mjs      creates a user from the command line
```

The browser reads and writes plain tables directly through PostgREST; the policies in
`supabase/migrations/*_access.sql` decide what each role may touch. Anything with business rules,
external APIs or secrets goes through the Edge Function at `<SUPABASE_URL>/functions/v1/api/...`.

## Local development

```sh
cp .env.example .env      # fill in the values described in the file
cd frontend && yarn install && yarn dev   # http://localhost:5180, talks to the hosted project
```

The frontend reads `VITE_*` values from the repo-root `.env`. Only `VITE_*` names reach the browser.

## First user

Public sign-up is off. Create the first admin from the repo root; the script asks for the password
without echoing it:

```sh
node supabase/scripts/create-user.mjs you@example.com yourname admin "Your Name"
```

After that, admins add users from the Users page.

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
  policies allow) next to the table's RLS policies. The function connects as the database owner and
  is not affected.
- The Edge Function's Postgres client runs with query pipelining off (`_shared/db.ts`). The
  transaction pooler stalls on pipelined queries from Edge Functions; keep it off.

## Scheduled jobs

`pg_cron` calls the function's `/api/internal/cron/*` routes through `private.call_api`, which reads
the function URL and shared secret from Vault (`api_base_url`, `cron_secret`; the secret must match the
function's `CRON_SECRET`).

| Job | Schedule | Work |
| --- | --- | --- |
| `email-blasts` | every minute | sends the next due batch of each running email blast |
| `visual-generations` | every minute | finishes AI visual renders still in progress |
| `explee-sync` | every minute | runs the Explee sync when `EXPLEE_SYNC_INTERVAL` has passed |
| `proposal-reminders` | every 5 minutes | proposal reminder emails and expiry |
| `analytics-sync` | hourly | Instagram / YouTube sync when `ANALYTICS_SYNC_INTERVAL` has passed |
| `storage-cleanup` | daily 03:17 UTC | removes Storage files whose record was deleted |

## Integrations

Optional; each feature reports that it is not configured until its secrets are set (see `.env.example`):
an LLM provider for AI drafting, Higgsfield for post visuals, Google OAuth for Gmail senders and
YouTube analytics, a Meta app for Instagram analytics, and Explee for outreach sync. OAuth redirect URIs
point at the Edge Function, e.g. `https://<project-ref>.supabase.co/functions/v1/api/senders/gmail/callback`.
