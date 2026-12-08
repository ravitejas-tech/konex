# Scoutr

React frontend (`frontend/`) on a Go + PocketBase backend (`backend/`).

## Run locally

```sh
cd backend && cp .env.example .env   # fill in what you need
go run . serve                       # PocketBase on http://localhost:8090 (admin UI at /_/)

cd frontend && yarn dev              # http://localhost:5180, proxies /api to PocketBase
```

Sample data: under `go run`, the first start after an active user exists seeds six fictional leads plus
deals and tasks once (marker file `pb_data/.sample_data_seeded`; delete it and the sample leads to reseed).

First run: create a superuser with `cd backend && go run . superuser upsert you@example.com <password>`;
default roles and pipeline stages are seeded by migrations.

## Backend layout

```
backend/main.go        entry point: registers routes, hooks, scheduler, migrations
backend/handlers/      HTTP routes and record hooks (*_handler.go), access_guard.go for role checks
backend/services/      non-HTTP logic: Gmail, reminder scheduler, lead -> deal outreach
backend/migrations/    schema and seed migrations
backend/scripts/       one-off tools (import-sqlite)
```

`cd backend && go test ./...` runs the Go tests. Deployment: `.drone.yml` builds both images;
`docker-compose.scoutr.yml` runs them (PocketBase data lives in the `scoutr_pb_data` volume).
