---
paths:
  - "supabase/**"
---

# Backend rules (Supabase)

## Edge Function `api`

- One function, `supabase/functions/api/index.ts`, Hono router with `strict: false`. Each area is a
  module in `api/routes/` exporting a Hono app with full paths (`/api/email/campaigns/:id/...`).
  Shared code lives in `supabase/functions/_shared/`.
- Deployed with `verify_jwt = false` (OAuth callbacks arrive without a token); every route checks
  the user itself with `requireAuth` / `currentUser(c)` from `_shared/auth.ts`. Cron routes use
  `requireCronSecret` and return 202 at once, doing the work in `runInBackground`.
- Errors: throw the helpers from `_shared/http.ts` (`badRequest`, `notFound`, …); the client gets
  `{status, message, data}`. Read bodies with `readJSON(c, limit)`.
- Database: `sql` from `_shared/db.ts` (postgres.js through the transaction pooler). Keep query
  pipelining off (`max_pipeline: 0`): the pooler stalls on pipelined queries from Edge Functions.
  Prefer one query over many parallel ones. For multi-step writes use `transaction(async (tx) => …)`
  from `_shared/db.ts`, never `sql.begin`: with pipelining off, postgres.js refuses `sql.begin` with
  `UNSAFE_TRANSACTION`, so the helper runs BEGIN/COMMIT on a reserved connection instead.
  Check ids with `isUUID` before querying.
- The function connects as the database owner and bypasses RLS, so enforce access in code.
- Gmail: `_shared/gmail.ts` (token refresh, MIME building, sending). Never log tokens.

## Database changes

- Never edit a migration that has been applied. Add a new file
  `supabase/migrations/<YYYYMMDDHHMMSS>_<what>.sql`.
- New tables in `public`: enable RLS, add policies, and **grant** exactly the matching operations to
  `authenticated` (new projects don't grant tables to the API roles automatically; without the grant
  the browser gets "permission denied"). `service_role` already has default privileges.
- Access model: every active person has the same access. Policies use `(select private.is_member())`.
  Secrets (Gmail tokens, OAuth states, job queues) get no browser access at all.
- Columns: text `not null default ''`, numbers `double precision not null default 0`, booleans
  `not null default false`, timestamps `timestamptz`, relations `uuid` foreign keys.
- Functions: `security definer` only when needed, always `set search_path = ''` and fully
  qualified names.
- Scheduled work: `cron.schedule('<name>', '<cron>', $$select private.call_api('/api/internal/cron/<name>')$$)`.
  The function URL and cron secret come from Vault (`api_base_url`, `cron_secret`).

## Verifying and shipping

Follow the `supabase-change` skill. In short: `deno check`, `deno lint`, `deno test`; dry-run new
migrations against the hosted database inside a rolled-back transaction; then, with the user's
go-ahead, `supabase db push` and `supabase functions deploy api --use-api`, and smoke-test.
