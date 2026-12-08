package migrations

import (
	"slices"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

func TestRemoveUserModulesPreservesRolePermissions(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	roles, err := app.FindCollectionByNameOrId("roles")
	if err != nil {
		t.Fatal(err)
	}
	roles.Fields.RemoveByName("modules")
	roles.Fields.Add(&core.JSONField{Name: "modules"})
	if err := app.Save(roles); err != nil {
		t.Fatal(err)
	}
	role := saveCompatibilityRecord(t, app, "roles", map[string]any{
		"name": "custom-role", "modules": []string{"leads", "custom-module"},
	})
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	users.Fields.Add(&core.SelectField{Name: "modules", Values: roleModules, MaxSelect: len(roleModules)})
	if err := app.Save(users); err != nil {
		t.Fatal(err)
	}
	user := saveCompatibilityRecord(t, app, "users", map[string]any{
		"username": "module-upgrade", "email": "modules@example.test", "password": "test-password-12345",
		"role": role.Id, "is_active": true, "modules": []string{"users"},
	})
	if err := removeUserModules(app); err != nil {
		t.Fatal(err)
	}
	updated, err := app.FindRecordById("users", user.Id)
	if err != nil || updated.Collection().Fields.GetByName("modules") != nil || updated.GetString("role") != role.Id {
		t.Fatal("user field was not removed or role assignment changed")
	}
	updatedRole, err := app.FindRecordById("roles", role.Id)
	if err != nil || !slices.Equal(updatedRole.GetStringSlice("modules"), []string{"leads", "custom-module"}) {
		t.Fatal("role module conversion lost existing custom permissions")
	}
	if _, ok := updatedRole.Collection().Fields.GetByName("modules").(*core.SelectField); !ok {
		t.Fatal("role modules are not a native multi-select")
	}
	collections, err := app.FindAllCollections()
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range collections {
		for _, rule := range []*string{c.ListRule, c.ViewRule, c.CreateRule, c.UpdateRule, c.DeleteRule, c.ManageRule, c.AuthRule} {
			if rule != nil && strings.Contains(*rule, "@request.auth.modules") {
				t.Fatalf("%s still depends on removed user modules", c.Name)
			}
		}
	}
}
