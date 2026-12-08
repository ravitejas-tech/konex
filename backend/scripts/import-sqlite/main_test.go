package main

import (
	"database/sql"
	"testing"

	"github.com/pocketbase/pocketbase/tests"
	"github.com/thob/scoutr/backend/migrations"
)

func TestImportUsesPrivateMappingsAndNativeRelations(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	source, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer source.Close()
	for _, query := range []string{
		`CREATE TABLE leads (id INTEGER PRIMARY KEY, name TEXT, email TEXT)`,
		`CREATE TABLE deals (id INTEGER PRIMARY KEY, title TEXT, lead_id INTEGER)`,
		`CREATE TABLE proposals (id INTEGER PRIMARY KEY, proposal_number TEXT, folder_slug TEXT, lead_id INTEGER, deal_id INTEGER)`,
		`INSERT INTO leads VALUES (7, 'Client', 'client@example.test')`,
		`INSERT INTO deals VALUES (5, 'Deal', 7)`,
		`INSERT INTO proposals VALUES (42, 'THB/042', 'client', 7, 5)`,
	} {
		if _, err := source.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	tables := []string{"leads", "deals", "proposals"}
	ids := map[string]string{}
	for pass := 0; pass < 2; pass++ {
		for _, name := range tables {
			c, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				t.Fatal(err)
			}
			count, err := importTable(app, c, source, name)
			if err != nil || count != 1 {
				t.Fatalf("pass %d, import %s: count %d, error %v", pass, name, count, err)
			}
			records, err := app.FindAllRecords(name)
			if err != nil || len(records) != 1 {
				t.Fatalf("pass %d duplicated %s", pass, name)
			}
			if pass == 0 {
				ids[name] = records[0].Id
			} else if records[0].Id != ids[name] {
				t.Fatalf("repeat import changed %s native ID", name)
			}
		}
		if err := linkNativeRelations(app, source, tables); err != nil {
			t.Fatal(err)
		}
		p, err := migrations.FindImportedRecord(app, "proposals", "42")
		if err != nil || p.GetString("lead") != ids["leads"] || p.GetString("deal") != ids["deals"] ||
			p.GetString("storage_path") != "scoutr/proposals/42-client" {
			t.Fatalf("pass %d lost native relations or S3 path: %v", pass, err)
		}
	}
}

func TestImportMergesMigrationSeededDealStages(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	seeded, err := app.FindFirstRecordByData("deal_stages", "slug", "won")
	if err != nil {
		t.Fatalf("migration did not seed the won stage: %v", err)
	}
	source, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer source.Close()
	for _, query := range []string{
		`CREATE TABLE deal_stages (id INTEGER PRIMARY KEY, name TEXT, slug TEXT, sort_order INTEGER)`,
		`INSERT INTO deal_stages VALUES (7, 'Closed Won', 'won', 65)`,
	} {
		if _, err := source.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	c, err := app.FindCollectionByNameOrId("deal_stages")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := importTable(app, c, source, "deal_stages"); err != nil {
		t.Fatalf("import seeded stage: %v", err)
	}
	stages, err := app.FindAllRecords("deal_stages")
	if err != nil {
		t.Fatal(err)
	}
	won, err := migrations.FindImportedRecord(app, "deal_stages", "7")
	if err != nil || won.Id != seeded.Id || won.GetString("name") != "Closed Won" || len(stages) != 9 {
		t.Fatalf("import duplicated or skipped the seeded stage: %d stages, %v", len(stages), err)
	}
}
