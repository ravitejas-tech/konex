# Native proposal lifecycle slice

## Wiring

Proposal routes are registered from `main.go` via `handlers.RegisterProposalRoutes(app)`.

Build the whole module (`go build ./...`). Existing
native collection/relation migrations and imported proposal statuses must already
be applied. No production data directories are changed by this slice.

The Proposal list, detail, create, approval, and revision UI use
`frontend/src/api/proposals.ts`, which maps `/proposals/...` to
`/api/proposal-lifecycle/...` on the authenticated PocketBase transport. There is
no Python fallback. Pipeline proposal editors, number checks, and PDF downloads
also use the native proposal transport; pipeline CRUD uses its Go custom routes.

## Implemented routes

Paths below are relative to `/api/proposal-lifecycle`:

| Method | Path | Behavior |
| --- | --- | --- |
| GET, POST | `/`, or empty path | Paginated/filterable list; system proposal creation |
| GET | `/{id}` | Snapshots, resolved names/status, sent counts, revision differences |
| GET, POST | `/statuses` | Configured statuses; custom status creation |
| DELETE | `/statuses/{id}` | Refuses system or in-use statuses |
| GET | `/assignees` | Active proposal-enabled users, optional role filter |
| GET | `/next-number`, `/number-check` | Compatible THB numbering and uniqueness checks |
| GET | `/{id}/activities` | Stored activities plus real, deduplicated Gmail inbound reply sync |
| GET | `/{id}/versions` | Newest-first versions, immutable sent metadata and live draft differences |
| POST | `/{id}/approve` | Role-based authority signoff with `auto_send: false` |
| POST | `/{id}/reject`, `/{id}/resubmit` | Rejection feedback and resubmission for authority review |
| POST | `/{id}/revise`, `/{id}/revise/cancel` | Draft next version; restore prior sent snapshot/approval on cancel |
| POST | `/{id}/submit-revision` | Sales submission for approval; validates future deadline, reminder and content |
| PATCH | `/{id}/pdf-data` | Unsent editor data, signature/stamp; strips version label and locks sent numbers |
| PATCH | `/{id}/status` | Configured non-workflow statuses, Signed assignment, revision guard |
| PATCH | `/{id}/schedule` | Deadline/reminder validation, reminder rearming, expired reopening |
| PATCH | `/{id}/invoice` | Assigned user/admin only; exactly one forward invoice step |
| PATCH | `/{id}/handover`, `/{id}/project` | Validated active assignees; kickoff requires completed invoice |
| POST | `/{id}/responses` | Manual client response history and optional non-workflow status |
| POST, DELETE | `/{id}/attachments`, `/{id}/attachments/{filename}` | Real S3 replacement uploads / deletion |
| GET | `/{id}/saved-attachments/{filename}` | Authenticated S3 download |
| GET | `/{id}/versions/{number}/pdf` | Exact stored S3 PDF; never regenerates a missing snapshot |
| GET | `/{id}/download-pdf` | Latest sent version's exact stored S3 PDF |
| POST | `/render-pdf` | Renders self-contained HTML from the proposal editor through Gotenberg |
| GET | `/{id}/thread` | Real Gmail thread and MIME body/attachment metadata |
| GET | `/{id}/thread/{message}/attachments/{attachment}` | Gmail bytes after verifying membership in this proposal's thread |

Only native PocketBase record IDs are accepted for records and relations.
JSON request/response keys such as `lead_id` retain their familiar names but carry
native string IDs; duplicate numeric foreign-key fields are no longer stored.
Version uniqueness is enforced on `proposal,version_number`. Templates use the
`email_templates` collection and are linked through the `template` relation.

Mutation payloads are allowlisted. Actors, timestamps, approval ownership, sent
state, version counters/snapshots and activity fields cannot be supplied by the
client. Direct PocketBase create/update/delete requests against `proposals`,
`proposal_versions`, `proposal_activities`, and `proposal_statuses` are refused;
internal `app.Save` and import/migration workflows still work.

Every route requires an active authenticated user and the stored role's
`proposals` module. Approve/reject additionally require the stored role's
`proposal_approval` module, not an admin-name shortcut or a client permission flag.
`users.role` is a required single relation to `roles`; role-name filters (such as
the assignee `role=accounts` query) resolve that relation rather than comparing
the stored relation ID to a role name.
Modules are stored only on roles. Native collection rules use
`@request.auth.role.modules:each` and Go guards read the related role directly;
user records have no duplicated module permissions.
Generic status/response controls cannot bypass approval, rejection, revision,
resubmission, or dispatch. Sent versions cannot be re-approved/rejected internally.
These are intentional audit-hardening differences from permissive legacy routes.
Lifecycle changes and their activities/notifications share a database transaction.

## S3, Gmail, and PDF renderer requirements

S3 uses PocketBase's existing filesystem dependency, **not** PocketBase's record
file directory. Configure `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`,
`S3_SECRET_ACCESS_KEY`, and optionally `S3_ENDPOINT_URL` and
`S3_FORCE_PATH_STYLE`. Environment variables must be exported to the Go process;
this slice does not introduce another environment-file loader.

Imported proposals preserve their existing `scoutr/proposals/{old-id}[-{folder_slug}]`
prefix in `storage_path`; no objects are renamed or copied. New proposals freeze a
native-ID prefix in that same field. Attachments remain under `/attachments/...`
and frozen PDFs under `/versions/v{number}/{pdf_filename}`.
Uploads use the legacy replacement semantics and a 15 MiB combined limit.
If S3 is not configured, list/read return `saved_attachments: null` and
`attachments_available: false`, not a fabricated empty list. Configured storage
errors fail explicitly. S3 and SQLite cannot share a transaction: upload failure
after creation returns `X-Proposal-Id` for the persisted draft; failed replacements
may leave some uploaded objects and can be retried. Attachment changes are not
claimed to be atomically rolled back with database changes.

PDF rendering uses the separate Gotenberg/Chromium service configured by
`GOTENBERG_URL`. Start the local renderer with
`docker compose -f docker-compose.pdf-renderer.yml up -d`; its port is bound to
localhost only. The local service disables Chromium JavaScript and HTTP(S)
resource loads and restricts file access to its temporary conversion directory.
The authenticated render route accepts the editor's complete,
self-contained HTML document, rejects scripts and external asset references, and
returns a bounded PDF response. The UI renders unsent editor drafts and uses
their frozen S3 files for sent versions; a missing sent snapshot is never
regenerated from mutable client state. Missing configuration returns 503;
an unreachable or failing configured renderer returns 502.

Live verification passed against local Gotenberg with HTML generated by the real
frontend renderer: a 469,471-byte PDF with 13 pages, matching all 13 frontend pages.
Print styles remove screen padding/gaps so preview spacing does not create extra
PDF pages. The opt-in Go integration test accepts `GOTENBERG_TEST_URL` and
`PROPOSAL_TEST_HTML` (a file generated with `renderProposalHtml(data,
{interactive: false})`); run `go test -count=1 -v -run
'^TestProposalRenderPDFLive$' .` from `backend/`.

Gmail reads use the related sender's refresh token and its stored client
credentials, with `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` environment overrides.
If the sender was deleted, the default account is used as in the legacy router.
The Google grant must permit Gmail reads (for example `gmail.readonly` or
`gmail.modify`); send-only grants must be reauthorized. Thread/read errors are
explicit rather than silently returning no replies. Gmail HTTP requests have
timeouts; tests mock token, thread, and attachment responses.

Saved attachment UI downloads and previews use Authorization headers and blob
URLs, not access tokens in query strings.

## Exact unported functionality

The following registered routes return **503**, without pretending to send email:

- `GET /{id}/preview-html`
- `POST /extract-pdf`
- `POST /add`
- `PATCH /{id}/manual`
- `GET /sow-templates`
- `POST /{id}/follow-up`
- `POST /{id}/dispatch` and the native `/send` alias

Also unavailable:

- `POST /{id}/approve` when `auto_send` is omitted or true: no approval, activity,
  or version changes are committed.
- Authority `POST /{id}/submit-revision`: no revision submission or send audit is
  committed. Sales submissions work.
- Authority creation: as with legacy auto-send failure, an approved draft is
  persisted, then 503 includes `X-Proposal-Id`. No sent timestamp/version is made.
- Missing stored version PDFs: 503 explicitly requires a stored frozen snapshot;
  stored PDFs are downloaded normally.

PDF extraction still requires the workflow in
the removed Python `proposal_pdf_extract` service (see git history). Browser previews use the existing
frontend renderer, and `POST /render-pdf` sends that rendered HTML to Gotenberg.
Creation requires valid `pdf_data_json` from the editor rather than inventing
server SOW defaults. The frontend already carries curated SOW templates.

Dispatch still needs the full PDF-backed Gmail MIME workflow: generated PDF,
saved attachment filtering, first-send Message-ID capture, thread-preserving
revision replies, frozen version/attachment snapshots, frozen difference summary,
and durable delivery audit. Follow-up MIME sending (including optional generated
PDF) and manual add/edit/extraction are explicitly deferred, even where a
non-PDF subset would be possible. Existing OAuth connectivity is not represented
as delivery success.

Pipeline, email, AI, domains, signatures, lead qualification, and the scheduler
are implemented in adjacent Go integration slices. Invoice routes track
lifecycle state only, as in Python; they do not generate invoices.

## Validation

`proposals_test.go` exercises real registered routes over an isolated temporary
PocketBase app, including role/permission enforcement, forged audit payloads,
relations/numbering, pagination, blocked sends and rollback, revisions, assignment,
invoice progression, statuses, S3 upload/download/delete/frozen PDFs and Gmail
thread parsing, ownership checks, and idempotent reply syncing. S3 and Gmail
network calls use local mocks, never production credentials or data directories.
