package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

func TestSocialAnalyticsMigration(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()

	collections := map[string]*core.Collection{}
	for _, name := range []string{"analytics_connections", "analytics_posts", "analytics_oauth_states"} {
		collection, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Fatalf("collection %s: %v", name, err)
		}
		collections[name] = collection
	}
	if collections["analytics_connections"].ListRule != nil {
		t.Fatal("analytics_connections list rule must be nil")
	}
	wantRule := `@request.auth.role.modules:each ?= "analytics"`
	posts := collections["analytics_posts"]
	if posts.ListRule == nil || *posts.ListRule != wantRule {
		t.Fatalf("analytics_posts list rule = %v, want %q", posts.ListRule, wantRule)
	}

	roles, err := app.FindCollectionByNameOrId("roles")
	if err != nil {
		t.Fatal(err)
	}
	modules, ok := roles.Fields.GetByName("modules").(*core.SelectField)
	if !ok || !moduleContains(modules.Values, "analytics") {
		t.Fatal("roles.modules must offer analytics")
	}
	for role, want := range map[string]bool{"admin": true, "sales_executive": false} {
		record, err := app.FindFirstRecordByData("roles", "name", role)
		if err != nil {
			t.Fatal(err)
		}
		if got := moduleContains(record.GetStringSlice("modules"), "analytics"); got != want {
			t.Fatalf("role %s has analytics = %v, want %v", role, got, want)
		}
	}

	save := func() error {
		record := core.NewRecord(posts)
		record.Set("platform", "instagram")
		record.Set("account_id", "acct")
		record.Set("external_id", "ext-1")
		record.Set("posted_at", "2026-01-01 00:00:00.000Z")
		return app.Save(record)
	}
	if err := save(); err != nil {
		t.Fatalf("first post: %v", err)
	}
	if err := save(); err == nil {
		t.Fatal("duplicate platform+external_id must fail")
	}
}
