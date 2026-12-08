package migrations

import (
	"database/sql"
	"errors"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

func compatibilitySchemaApp(t *testing.T) *tests.TestApp {
	t.Helper()
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(app.Cleanup)
	mappings, err := app.FindCollectionByNameOrId(ImportMappingsCollection)
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Delete(mappings); err != nil {
		t.Fatal(err)
	}
	for _, definition := range nativeCollections {
		c, err := app.FindCollectionByNameOrId(definition.name)
		if err != nil {
			t.Fatal(err)
		}
		c.Fields.Add(&core.TextField{Name: "legacy_id"})
		for _, relation := range RelationsForCollection(definition.name) {
			c.Fields.Add(&core.NumberField{Name: relation.SourceField})
		}
		if definition.name == "proposals" {
			c.Fields.RemoveByName("storage_path")
		}
		if err := app.Save(c); err != nil {
			t.Fatal(err)
		}
	}
	return app
}

func saveCompatibilityRecord(t *testing.T, app core.App, collection string, values map[string]any) *core.Record {
	t.Helper()
	c, err := app.FindCollectionByNameOrId(collection)
	if err != nil {
		t.Fatal(err)
	}
	record := core.NewRecord(c)
	for key, value := range values {
		record.Set(key, value)
	}
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
	return record
}

func TestNativeIDUpgradePreservesRecordsRelationsAndStorage(t *testing.T) {
	app := compatibilitySchemaApp(t)
	lead := saveCompatibilityRecord(t, app, "leads", map[string]any{"legacy_id": "7", "name": "Client", "email": "client@example.test"})
	deal := saveCompatibilityRecord(t, app, "deals", map[string]any{"legacy_id": "5", "title": "Deal", "lead_id": 7})
	p := saveCompatibilityRecord(t, app, "proposals", map[string]any{"legacy_id": "42", "lead_id": 7, "deal_id": 5, "folder_slug": "client", "proposal_number": "THB/042"})
	v := saveCompatibilityRecord(t, app, "proposal_versions", map[string]any{"legacy_id": "3", "proposal_id": 42, "version_number": 1})
	notification := saveCompatibilityRecord(t, app, "notifications", map[string]any{"legacy_id": "8", "link": "/proposals/42"})
	if err := migrateNativeRecordIDs(app); err != nil {
		t.Fatal(err)
	}
	for _, definition := range nativeCollections {
		c, err := app.FindCollectionByNameOrId(definition.name)
		if err != nil {
			t.Fatal(err)
		}
		for _, name := range append([]string{"legacy_id"}, relationSourceFields(definition.name)...) {
			if c.Fields.GetByName(name) != nil {
				t.Fatalf("%s still contains %s", definition.name, name)
			}
		}
	}
	mapped, err := FindImportedRecord(app, "proposals", "42")
	if err != nil || mapped.Id != p.Id {
		t.Fatalf("proposal mapping changed native ID: %v, %v", mapped, err)
	}
	if mapped.GetString("lead") != lead.Id || mapped.GetString("deal") != deal.Id ||
		mapped.GetString("storage_path") != "scoutr/proposals/42-client" {
		t.Fatal("proposal relations or stored object path changed")
	}
	version, err := app.FindRecordById("proposal_versions", v.Id)
	if err != nil || version.GetString("proposal") != p.Id {
		t.Fatal("proposal version lost its parent relation")
	}
	note, err := app.FindRecordById("notifications", notification.Id)
	if err != nil || note.GetString("link") != "/proposals/"+p.Id {
		t.Fatal("notification did not migrate to native route")
	}
	mappingCollection, err := app.FindCollectionByNameOrId(ImportMappingsCollection)
	if err != nil || mappingCollection.ListRule != nil || mappingCollection.ViewRule != nil || mappingCollection.CreateRule != nil ||
		mappingCollection.UpdateRule != nil || mappingCollection.DeleteRule != nil {
		t.Fatal("import mappings must remain superuser-only")
	}
	duplicate := core.NewRecord(version.Collection())
	duplicate.Set("proposal", p.Id)
	duplicate.Set("version_number", 1)
	if err := app.Save(duplicate); err == nil {
		t.Fatal("duplicate native proposal version was accepted")
	}
	other := saveCompatibilityRecord(t, app, "proposals", map[string]any{"proposal_number": "THB/043"})
	duplicate = core.NewRecord(version.Collection())
	duplicate.Set("proposal", other.Id)
	duplicate.Set("version_number", 1)
	if err := app.Save(duplicate); err != nil {
		t.Fatalf("same version number on a different proposal was rejected: %v", err)
	}
}

func TestNativeIDUpgradeRollsBackUnresolvedRelations(t *testing.T) {
	app := compatibilitySchemaApp(t)
	saveCompatibilityRecord(t, app, "deals", map[string]any{"legacy_id": "5", "title": "Orphan", "lead_id": 99})
	err := migrateNativeRecordIDs(app)
	if err == nil || !strings.Contains(err.Error(), "before removing numeric fields") {
		t.Fatalf("expected explicit unresolved relation error, got %v", err)
	}
	c, err := app.FindCollectionByNameOrId("deals")
	if err != nil || c.Fields.GetByName("legacy_id") == nil || c.Fields.GetByName("lead_id") == nil {
		t.Fatal("failed upgrade did not restore the original schema")
	}
	if _, err := app.FindCollectionByNameOrId(ImportMappingsCollection); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("failed upgrade retained partial import mappings: %v", err)
	}
}

func relationSourceFields(collection string) []string {
	var fields []string
	for _, relation := range RelationsForCollection(collection) {
		fields = append(fields, relation.SourceField)
	}
	return fields
}
