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
- Gmail: `_shared/gmail.ts` (token refresh, MIME building, sending). Never log tokens. Messages
  with attachments go through the upload endpoint (`sendGmail` picks it). Google OAuth asks only for
  `openid email https://www.googleapis.com/auth/gmail.send` (sensitive, not restricted: no paid security
  assessment); never ask for `https://mail.google.com/` or other read scopes. The account's address comes
  from the OpenID userinfo endpoint. Google redirects to `https://konex.spheo.online/oauth/gmail/callback`,
  which `frontend/vercel.json` forwards to the function (Edge Function secret `GMAIL_REDIRECT_URI`), so every
  authorized domain is on spheo.online. Removing an email account revokes its Google token.
- Attachments: private Storage bucket `attachments`, files at `<owner id>/<uuid>/<name>`, listed
  on `email_templates.attachments` and `email_blasts.attachments` as `[{path, name, size, type}]`.
  The browser uploads; campaign routes check each path against `storage.objects`
  (`_shared/email/attachments.ts`); the worker downloads them (`attachment-storage.ts`). Files
  nothing points at are removed daily by `attachments-cleanup`; Storage refuses direct SQL deletes.

## Database changes

- Never edit a migration that has been applied. Add a new file
  `supabase/migrations/<YYYYMMDDHHMMSS>_<what>.sql`.
- New tables in `public`: enable RLS, add policies, and **grant** exactly the matching operations to
  `authenticated` (new projects don't grant tables to the API roles automatically; without the grant
  the browser gets "permission denied"). `service_role` already has default privileges.
- Access model: every row belongs to one person (`owner uuid not null references public.users(id)`,
  `default auth.uid()` for tables the browser writes). Policies use
  `owner = (select auth.uid()) and (select private.is_member())`; child tables check their parent's
  owner. The Edge Function bypasses RLS, so every route filters by `owner = user.id` itself and sets
  `owner` on insert. People (`users`) are visible to every member. Contact sharing goes through the
  security-definer functions `share_contacts`, `accept_contact_share`, `decline_contact_share`,
  `cancel_contact_share`.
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
