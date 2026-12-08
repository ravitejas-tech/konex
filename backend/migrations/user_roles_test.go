package migrations

import (
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

func TestUserRoleRelationMigration(t *testing.T) {
	for _, invalid := range []bool{false, true} {
		t.Run(map[bool]string{false: "preserves assignment", true: "rolls back missing role"}[invalid], func(t *testing.T) {
			app, err := tests.NewTestApp(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			defer app.Cleanup()
			users, err := app.FindCollectionByNameOrId("users")
			if err != nil {
				t.Fatal(err)
			}
			roles, err := app.FindCollectionByNameOrId("roles")
			if err != nil {
				t.Fatal(err)
			}
			roles.ViewRule = roles.ListRule
			if err := app.Save(roles); err != nil {
				t.Fatal(err)
			}
			users.Fields.RemoveByName("role")
			users.Fields.Add(&core.TextField{Name: "role"})
			if err := app.Save(users); err != nil {
				t.Fatal(err)
			}
			user := core.NewRecord(users)
			user.SetEmail("role-upgrade@example.test")
			user.SetPassword("test-password-12345")
			user.Set("username", "role-upgrade")
			user.Set("is_active", true)
			roleName := "accounts"
			if invalid {
				roleName = "missing-role"
			}
			user.Set("role", roleName)
			if err := app.Save(user); err != nil {
				t.Fatal(err)
			}
			hash := user.GetString("password:hash")
			err = relateUserRoles(app)
			if invalid {
				if err == nil || !strings.Contains(err.Error(), "missing-role") {
					t.Fatalf("missing role must fail explicitly: %v", err)
				}
				users, err = app.FindCollectionByNameOrId("users")
				if err != nil {
					t.Fatal(err)
				}
				if _, ok := users.Fields.GetByName("role").(*core.TextField); !ok {
					t.Fatal("failed migration did not restore text schema")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			users, err = app.FindCollectionByNameOrId("users")
			if err != nil {
				t.Fatal(err)
			}
			field, ok := users.Fields.GetByName("role").(*core.RelationField)
			if !ok || !field.Required || field.MaxSelect != 1 || field.CollectionId != roles.Id || field.CascadeDelete {
				t.Fatalf("expected required non-cascading single role relation, got %#v", field)
			}
			updated, err := app.FindRecordById("users", user.Id)
			if err != nil {
				t.Fatal(err)
			}
			role, err := app.FindRecordById("roles", updated.GetString("role"))
			if err != nil || role.GetString("name") != "accounts" || updated.GetString("password:hash") != hash || !updated.GetBool("is_active") {
				t.Fatal("migration changed account identity, access, or credentials")
			}
		})
	}
}
