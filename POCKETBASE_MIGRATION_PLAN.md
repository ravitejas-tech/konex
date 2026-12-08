# Scoutr PocketBase migration plan

## Target architecture

- Replace the FastAPI/SQLAlchemy runtime with a PocketBase application embedded in Go. Keep collection definitions and data/schema migrations in Go; do not introduce PocketBase JavaScript hooks or migrations.
- Move the React frontend to PocketBase's native collection/auth APIs. A JavaScript SDK is optional; the current frontend uses its existing Axios client against PocketBase's REST API. Keep non-CRUD operations (Gmail, LLM generation, proposal rendering/PDF, domain checks, scheduled reminders) in Go server hooks or Go services exposed as custom PocketBase routes.
- The Python implementation has been removed from the working tree; it remains available in git history.
- Preserve external integrations and credentials through environment configuration. Do not put secrets or production data in migrations or source control.

## Repository inventory

- `backend/app/main.py` is the FastAPI entry point. It registers 17 router modules, initializes and backfills the SQLAlchemy database, seeds users/roles/lookups, recovers interrupted email blasts, and starts a reminder loop.
- `backend/app/models/` contains leads, campaigns, email blasts, sender accounts, domains, calendar configuration/entries, email templates, proposals/versions/statuses/activities, notifications, roles/users, VPI scoring, contact requests, pipeline stages/deals/tasks/activities, signatures, and stamps.
- `backend/app/routers/` exposes auth, leads, campaigns, email, email blasts/templates, senders/Gmail OAuth, domains, calendar, proposals/signatures, notifications, roles/users, pipeline, VPI scoring, and contact requests.
- `backend/app/services/` contains CSV parsing, domain reputation checks, S3 file storage, Gmail, LLM generation, notification delivery, proposal numbering/PDF extraction/PDF generation, reminders, and scoring.
- `frontend/src/` has 20+ application pages/components using a shared Axios `/api` client and a Zustand token/user store. Authentication, route guards, and role/module navigation depend on the current API response shape.
- Deployment is defined by `docker-compose.scoutr.yml`, separate Python and frontend Dockerfiles, `frontend/nginx.app.conf`, Vite proxy configuration, and `.drone.yml`.
- No tracked test suite was present in the repository inventory.

## Backup and data assessment

The workspace includes `.docs/backups/scoutr-2026-09-11-074057.db` (SQLite, about 1.9 MB). It is ignored by the repository's `*.db` rule and is not tracked; keep it local and use it as an input, never as a file to modify or commit. The one-time importer accepts an explicit source path and records/reports a checksum before import. The owner selected this workspace backup for the initial migration; its age still makes a fresh production snapshot mandatory before production cutover.

The backup has 30 application tables and 4,536 total records, with these record counts:

| Table | Rows | Target collection / note |
|---|---:|---|
| `leads` | 3,087 | `leads` |
| `campaigns` | 13 | `email_blasts` (legacy model maps this table to blasts) |
| `campaign_leads` | 1,111 | `email_blast_leads` |
| `users` | 14 | `users` auth collection; preserve account identity and password access |
| `roles` | 5 | `roles` |
| `sender_accounts` | 4 | `sender_accounts`; handle OAuth secrets as sensitive data |
| `domains` | 2 | `domains` |
| `calendar_entries` | 72 | `calendar_entries` |
| `calendar_formats` | 10 | `calendar_formats` |
| `calendar_pillars` | 6 | `calendar_pillars` |
| `calendar_platforms` | 8 | `calendar_platforms` |
| `calendar_tags` | 12 | `calendar_tags` |
| `email_templates` | 2 | `email_templates` |
| `notifications` | 16 | `notifications` |
| `proposals` | 4 | `proposals` |
| `proposal_activities` | 48 | `proposal_activities` |
| `proposal_statuses` | 5 | `proposal_statuses` |
| `deals` | 0 | `deals`; still create and validate the collection |
| `deal_stages` | 8 | `deal_stages` |
| `deal_tasks` | 0 | `deal_tasks` |
| `deal_activities` | 0 | `deal_activities` |
| `contact_requests` | 9 | `contact_requests` |
| `marketing_campaigns` | 5 | `marketing_campaigns` (distinct from email blasts) |
| `lead_lists` | 1 | `lead_lists` |
| `lead_list_members` | 2 | `lead_list_members` |
| `lead_vpi_answers` | 17 | `lead_vpi_answers` |
| `lead_vpi_scores` | 1 | `lead_vpi_scores` |
| `vpi_categories` | 6 | `vpi_categories` |
| `vpi_questions` | 17 | `vpi_questions` |
| `vpi_options` | 51 | `vpi_options` |

This is a dated backup, not proof of the current live database state. The backup's `proposals` schema predates fields currently used by the Python models (including version, deal, PDF snapshot, and approval metadata); missing values must be explicitly defaulted or left empty according to the new collection schema. The backup has no `proposal_versions`, signature/stamp tables, or current runtime-only data. `campaigns` and `marketing_campaigns` are different concepts and must not be conflated. The backup contains database data only; proposal attachments stored in S3-compatible storage are not included and need a separate inventory/copy/verification step.

## Work plan

### 1. Establish the Go/PocketBase application

- Add a Go module pinned to a verified PocketBase release and a custom `main.go` that registers Go migrations, server routes, CORS, and static/API serving as needed.
- Define native collections for every persisted model, including auth users and relation fields. Add collection API rules and server-side checks equivalent to the existing role/module authorization.
- Move seed data and idempotent schema upgrades from `database.py` into versioned Go migrations. Keep generated migrations reversible where safe.
- Add persistent PocketBase data storage, health checks, environment examples, and a deployment plan compatible with the chosen Go runtime workflow. Locally, run the backend directly with `go run . serve`; do not switch production deployment before cutover criteria pass.

### 2. Implement a one-time, restart-safe SQLite import

- Read the supplied backup in read-only mode; also support a separately selected newer SQLite source if the owner identifies one before cutover.
- Take and record a source checksum, SQLite integrity check, source schema, and per-table counts before writing any PocketBase records.
- Use native PocketBase IDs and `relation` fields throughout application collections. Preserve source integer IDs only in the superuser-only `migration_mappings` collection (`collection_name`, `source_id`, `record_id`) for audit/reconciliation and repeatable imports.
- Transform booleans, enums, JSON/text snapshots, and source nulls into PocketBase field values. Dates are currently preserved in source text form and need normalized/round-trip testing before all date-dependent UI surfaces move over. Handle `campaigns`/`marketing_campaigns` distinctly and leave post-backup fields empty where source columns don't exist.
- Make import idempotent using the private source-to-native mappings; expose dry-run mode, source checksum, per-table progress and count checks, and explicit row/relation errors. Never silently skip an invalid row.
- Migrate S3 files separately: inventory, copy to the selected storage target, preserve stable file references, and compare counts/checksums before cutover.
- Reconcile every source table's row count against imported records, validate all mapped relations, compare representative content without printing sensitive values, and persist an import report. Do not change or delete the source backup.

### 3. Port application behavior

- Authentication: replace JWT/password handling with PocketBase auth; the importer preserves and verifies existing bcrypt hashes. PocketBase username/password auth, auth refresh, module-list hydration, and module-scoped collection rules are now implemented and smoke-tested. Finish role-change propagation, user management, and auth UX before cutover.
- CRUD: migrate all current router operations and the frontend's list, filtering, sorting, paging, validation, and error semantics to native collection calls/rules.
- Workflows: port campaign sending/batching; proposal approvals, revisions, Gmail threading, numbering, status history and PDF workflows; pipeline stage/activity/task behavior; VPI scoring; calendar configuration; notifications and reminder scheduling.
- Integrations: move Gmail OAuth/email sending, LLM, DNS/domain checks, proposal PDF processing, and S3 operations to Go services or explicitly supported PocketBase custom routes. Keep credentials server-side.
- Files: confirm PocketBase file storage or a supported S3 adapter meets current upload/download, public approval/attachment, and retention behavior before replacing S3.
- Frontend: replace Python-specific Axios endpoints with PocketBase native APIs, update all API call sites, data/ID types, auth hydration, protected routes, module guards, and file URLs.

### 4. Cutover and verification

- Run Go formatting, unit/integration tests for migration and critical workflows, frontend lint/build, Go build, and container build.
- Test from a clean local PocketBase data directory, then test importing the backup into a disposable instance. Verify repeat imports do not duplicate records and failures leave a recoverable state.
- Run old and new backends against separate database copies; compare all screens and high-risk workflows, including auth/role access, blast sending, proposal approval/revision/PDF/signature, pipeline, calendar, and VPI.
- Before any production cutover, take a fresh SQLite backup and S3 inventory, stop writes, import/verify, switch deployment and frontend configuration together, and retain a documented rollback to the untouched Python image and original DB.
- Remove Python runtime and deployment only after manual frontend/backend confirmation and owner approval.

## Cutover blockers / decisions to resolve before production

- Confirm whether the dated workspace backup is the intended source or whether a fresh production SQLite export is required. The backup is not tracked and may not represent current production data.
- Confirm the existing bcrypt hashes can be migrated into PocketBase auth without resetting accounts; otherwise explicitly authorize a password-reset/invitation path. Do not silently replace credentials.
- Inventory the S3 bucket and confirm the target for proposal attachments before treating the database import as complete.
- Confirm production and local PocketBase URLs, allowed origins, admin bootstrap method, persistent data volume, and HTTPS/proxy arrangement without committing credentials.

## Work started on this branch

- Added a Go PocketBase 0.40.5 application directly in `backend/`, with versioned Go migrations. PocketBase 0.40.5 requires Go 1.27. Local startup is `make dev-backend` (`cd backend && go run . serve`); no PocketBase Docker runtime is used.
- Added native collections for all source tables plus current model tables absent from the backup. `users` is a PocketBase auth collection that accepts username or email identity; user records retain their existing bcrypt hashes and link to a role record. Both Go API guards and PocketBase collection rules resolve module access from the related `roles` record. No modules are stored on users. Notifications stay owner-scoped, and contact requests keep public create-only access. Migration 14 removes the empty `legacy_records` scaffold collection (and refuses to discard a nonempty staging collection).
- Replaced the staging importer with a Go importer that opens SQLite read-only, checks integrity, reports checksum/table counts, maps source tables to native collections, preserves source IDs in private mappings, links known foreign keys through PocketBase relations, verifies password hashes, and reconciles imported counts. `campaigns` maps to `email_blasts`; `campaign_leads` maps to `email_blast_leads`.
- Migration 14 preserves existing native record IDs and S3 prefixes, resolves/validates relations, then removes `legacy_id` and duplicate numeric foreign-key fields from application collections. Proposal version uniqueness uses native relations. Numeric notification destinations are rewritten to native proposal links; old numeric bookmarks/API IDs are no longer supported. The upgrade is transactional and fails explicitly on unresolved references. Back up the PocketBase data using its backup facility before restarting the Go server to apply it; rollback requires restoring that backup, not a down migration. Tests use disposable databases and have not changed the user's running database.
- Reimported all 4,536 backup rows into the simplified schema and verified repeat-import stability of every native ID, all relation targets, and imported S3 prefixes. Added existing-schema upgrade/rollback tests, private-mapping access checks, and native pipeline/task/activity/proposal workflow tests.
- Migration 15 changes `users.role` from text to a required, single-select relation to `roles`. Existing role names are resolved transactionally; missing roles stop the migration with the affected username instead of silently assigning access. The PocketBase dashboard now selects a role record. User-management requests submit role IDs, while login/refresh expand the selected role for its name and modules. Renaming a role preserves assignments, and admin-only guards and proposal assignee filters resolve the related role. Backup imports resolve source role names to native role IDs. Account IDs, password hashes, and active flags are preserved.
- Migration 16 removes `users.modules` and changes collection rules to `@request.auth.role.modules:each ?= "module"`. `roles.modules` becomes a native multi-select (preserving all existing values, including custom modules) so exact membership works through PocketBase relation rules. No role-to-user synchronization is needed. Server permission changes take effect on the next request with the existing token; frontend navigation permissions refresh on login/auth refresh. Tests cover direct-record reads/writes, grants/revocations, and preserved custom modules.
- Validated the dated backup in a fresh disposable PocketBase data directory: 30 tables / 4,536 rows imported; repeat-import idempotency was previously verified. Username login, module-scoped listing/creation, active-user defaults, qualified-lead-to-pipeline conversion, signature APIs, and health checks passed HTTP smoke tests. Go tests/vet/build pass; frontend production builds passed in the workflow slices.
- The frontend now uses native PocketBase auth, leads/CSV, dashboard statistics, contact requests, marketing campaigns, calendar/configuration, templates, users/roles, notifications, VPI configuration/evaluation, senders, domains, email blasts, pipeline, and the proposal lifecycle. Go implements email-blast send/import, pipeline CRUD/tasks/activities, AI generation, VPI scoring, DNS checks, Gmail OAuth and Gmail thread reads, signatures/stamps, S3-backed proposal attachments, lead-to-outreach qualification, proposal approvals/revisions/status/activities, and scheduled reminder/expiry processing. S3/Gmail production credentials and live delivery remain unverified.
- User authentication is restricted by the users collection's `is_active = true` auth rule. PocketBase booleans default to false, so new user creation defaults `is_active` to true only when omitted, while an intentionally supplied false still disables the account. New users must have a valid role; role→module mapping in `roles` is the sole authorization source for Go guards and collection rules. The frontend derives its permission display from the expanded role, not a user field. Existing inactive accounts must be explicitly enabled by an administrator in PocketBase before login. Migrations normalize the legacy `deals` module to `pipeline` and repair the initial access-rule syntax.
- Proposal PDFs now render self-contained editor HTML through an isolated Gotenberg/Chromium service, and stored sent-version PDFs download from S3. Gotenberg is launched locally with `docker compose -f docker-compose.pdf-renderer.yml up -d`; set `GOTENBERG_URL` in the Go process. Live authenticated rendering passed with the real frontend's default document: 469,471 bytes and all 13 pages. Print pagination was corrected to omit screen spacing. PDF extraction, preview HTML, follow-up, PDF-backed Gmail dispatch, and authority auto-send remain unavailable and return explicit HTTP 503 responses; see `backend/PROPOSALS.md`. The dispatch port must preserve MIME, threading, snapshot, and audit semantics rather than return a success-shaped placeholder. The Go proposal routes preserve the existing `scoutr/` S3 keys through `storage_path`, but live storage credentials and a separate object inventory/reconciliation have not been tested. Production deployment cutover and rollback validation remain pending. Keep the Python runtime until parity, file inventory, and rollback validation are complete.

To import the selected backup into PocketBase, stop the server first and run from the repository root:

```sh
cd backend
go run ./scripts/import-sqlite --source ../.docs/backups/scoutr-2026-09-11-074057.db --dry-run
go run ./scripts/import-sqlite --source ../.docs/backups/scoutr-2026-09-11-074057.db
go run . serve
```

The importer applies registered Go migrations itself and writes to `PB_DATA_DIR` (or `./pb_data` by default). These commands do not modify the source backup.

The Go application and its importer, migrations, module files, environment example, and PocketBase data directory now live directly under `backend/`; there is no nested PocketBase project folder. The Python source has been removed (see `CLEANUP_PLAN.md`); Go code lives in `backend/handlers`, `backend/services` and `backend/migrations`.

## Post-port cleanup

Migration 18 replaces the text `created_at`/`updated_at` columns with native `created`/`updated`
autodate fields (values preserved), merges `users.full_name` into `users.name` and drops the unused
`users.avatar`. The importer maps legacy `created_at`/`updated_at`/`users.full_name` onto the new fields.
The sample-lead seeding command has been removed. See `CLEANUP_PLAN.md`.
