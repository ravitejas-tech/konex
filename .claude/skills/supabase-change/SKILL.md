---
name: supabase-change
description: Change Konex's backend safely - add or alter tables, RLS policies, grants, Postgres functions, cron jobs, or Edge Function routes in supabase/, then verify and ship them to the hosted Supabase project. Use for any task that touches supabase/migrations or supabase/functions.
---

# Changing the Konex backend

Konex runs on hosted Supabase only (Postgres + RLS, Auth, one Edge Function `api`, pg_cron). The
backend rules in `.claude/rules/backend.md` apply; this skill is the step-by-step.

## 1. Make the change

- **Schema**: new file `supabase/migrations/<UTC timestamp>_<what>.sql`. Never edit an applied one.
  For every new or changed table: `enable row level security`, an `owner` column, policies using
  `owner = (select auth.uid()) and (select private.is_member())`, and explicit `grant select|insert|update|delete … to authenticated`
  matching those policies. Secrets and queues get no grants.
- **Route**: add it to the right module in `supabase/functions/api/routes/` (or a new module mounted
  in `api/index.ts`). Start with `requireAuth`, validate input with `readJSON` + `badRequest`, use
  `sql` (one query where you can, `transaction(async (tx) => …)` from `_shared/db.ts` for multi-step writes; never `sql.begin`).
- **Scheduled work**: an `/api/internal/cron/<job>` route with `requireCronSecret` that answers 202
  and runs `runInBackground`, plus `cron.schedule` in the migration.
- If the frontend relies on the change, update `frontend/src/api/<area>.ts` in the same piece of work.

## 2. Verify locally

```sh
cd supabase/functions/api
deno check index.ts
deno lint ..
deno test --allow-env --allow-net=none ../_shared/ routes/
```

Add a Deno test for new pure logic (parsing, validation, message building).

## 3. Dry-run migrations against the hosted database

Runs the files inside one transaction and rolls it back, so nothing is kept. It reads the database
URL from the environment; load the repo `.env` without printing it:

```sh
cd <repo root>
set -a && . ./.env && set +a
deno run --allow-net --allow-env --allow-read .claude/skills/supabase-change/scripts/dryrun-migrations.ts \
  supabase/migrations/<new file>.sql
```

Fix any `FAIL` before going further.

## 4. Ship (needs the user's go-ahead)

Tell the user what will change on the hosted project (tables dropped or altered, routes added) and
get a yes first. Load `.env` into the environment without echoing it (`set -a; . ./.env; set +a`).
The direct database host is IPv6-only and often unreachable, so push through the session pooler
(the transaction pooler URL with port 5432 instead of 6543). There is no `supabase/config.toml`, so
pass `--no-verify-jwt` on every deploy (the Gmail OAuth callback arrives without a token).

```sh
SESSION_URL="${DB_POOLER_URL/:6543/:5432}"
supabase db push --remote="$SESSION_URL" --skip-vault --dry-run   # lists what will apply
supabase db push --remote="$SESSION_URL" --skip-vault --yes        # applies it
supabase functions deploy api --use-api --no-verify-jwt --remote="$SUPABASE_PROJECT_REF" --yes
```

If `supabase` is not installed, the Homebrew download cache usually still holds the release tarball
(`~/Library/Caches/Homebrew/downloads/*supabase_*_darwin_arm64.tar.gz`); extract it to the scratchpad.

New Edge Function secrets: `supabase secrets set --env-file <temporary file>` and delete the file
right after. Names starting with `SUPABASE_` are reserved.

## 5. Smoke-test

- `GET <SUPABASE_URL>/functions/v1/api/health` returns 200.
- Call each changed route with a temporary user (create it with the Auth admin API using the secret
  key, sign in with the publishable key, delete it afterwards), including one anonymous call that
  must be refused.
- Read `cron.job_run_details` / `net._http_response` through the Management API for cron changes.
- Remove anything the test created.
