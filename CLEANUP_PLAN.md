# Post-port cleanup plan

Findings after the Python → Go/PocketBase port, and what was done about each.

## 1. Leftover Python code and tooling
**Found:** `backend/app/` (FastAPI app, ~90 files), `requirements.txt`, a Python `Dockerfile`,
`backend/.venv`, `__pycache__` dirs, Python-oriented `.env.example`, uvicorn in
`docker-compose.scoutr.yml`, `nginx.app.conf` proxying to `backend:8000`, a VS Code task that
activates `.venv` and runs uvicorn (this is what kept the venv "running").
Nothing in the Go code reads from `backend/app` (the proposal HTML template lives in the frontend).

**Fix:** delete all of it; replace the Dockerfile, compose file, nginx proxy, `.env.example`,
`.gitignore` and the VS Code tasks with Go/PocketBase equivalents.
`backend/scoutr.db` (old SQLite dev DB) and `backend/.env` are git-ignored local data and are
**left in place** — the DB may be the only source for `import-sqlite`.

## 2. Go layout
**Found:** 13 feature files all in `package main` at `backend/`, plus `migrations/` and `cmd/`.
Coupling between files is tiny (only `authz` helpers, `email` send helpers and two renderer calls).

**Fix:**
```
backend/
  main.go                     entry point (mirrors the nimbus server layout)
  handlers/                   *_handler.go routes + hooks, access_guard.go
  services/                   Gmail, reminder scheduler, lead outreach
  migrations/                 schema + seed migrations
  scripts/import-sqlite/      one-time legacy importer
```
Run with `cd backend && go run . serve`.

## 3. Collections
**Found:** every collection carries a text `created_at`/`updated_at` next to (or instead of)
PocketBase's own timestamps; `users` has both the built-in `name` and a custom `full_name`; unused
built-in `avatar`.

**Fix (new migration, existing data preserved):**
- add `created`/`updated` autodate fields to every app collection, back-filled from the old text columns, then drop `created_at`/`updated_at`;
- `users.full_name` → `users.name` (copied, then dropped); drop `avatar`;
- Go handlers and the frontend read/write `created`/`updated`/`name`; the importer maps legacy column names onto the new ones.

**Deliberately not changed here** (higher risk, needs its own pass with data): free-text username
references (`owner`, `created_by`, `assigned_to`, `notifications.user`, …) that could become
`users` relations, and snapshot columns on `proposals`/`email_blast_leads` (`lead_name`,
`sender_email`, …) that are intentional point-in-time copies.

## 4. Sample data
**Found:** `seed-sample-leads` CLI command (six fictional `[Sample]` leads + deals) wired into
`main.go`. The local `pb_data` currently has no sample rows.
**Fix:** removed the CLI command; fictional sample data is now seeded once, only under `go run`, on a
fresh local DB (`services/sample_data_service.go`). Required defaults (roles, pipeline stages) stay.

## 5. Verification
`go build ./... && go vet ./... && go test ./...`, `tsc` on the frontend, and boot the server
against a throw-away data dir to confirm migrations apply cleanly.
