package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

func init() {
	m.Register(relateUserRoles, nil)
}

func relateUserRoles(app core.App) error {
	return app.RunInTransaction(func(tx core.App) error {
		roles, err := tx.FindCollectionByNameOrId("roles")
		if err != nil {
			return err
		}
		users, err := tx.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		roleRecords, err := tx.FindAllRecords(roles)
		if err != nil {
			return err
		}
		byName := map[string]*core.Record{}
		byID := map[string]*core.Record{}
		for _, role := range roleRecords {
			byName[role.GetString("name")] = role
			byID[role.Id] = role
		}
		records, err := tx.FindAllRecords(users)
		if err != nil {
			return err
		}
		assignments := map[string]*core.Record{}
		for _, user := range records {
			value := user.GetString("role")
			role := byName[value]
			if role == nil {
				role = byID[value]
			}
			if role == nil {
				return fmt.Errorf("cannot migrate user %q: role %q does not exist; assign a valid role before retrying", user.GetString("username"), value)
			}
			assignments[user.Id] = role
		}
		users.Fields.RemoveByName("role")
		users.Fields.Add(&core.RelationField{
			Name: "role", CollectionId: roles.Id, MaxSelect: 1, Required: true,
		})
		if err := tx.Save(users); err != nil {
			return fmt.Errorf("create users.role relation: %w", err)
		}
		for _, user := range records {
			updated, err := tx.FindRecordById(users.Id, user.Id)
			if err != nil {
				return err
			}
			role := assignments[user.Id]
			updated.Set("role", role.Id)
			updated.Set("modules", role.GetStringSlice("modules"))
			if err := tx.Save(updated); err != nil {
				return fmt.Errorf("migrate role for user %q: %w", user.GetString("username"), err)
			}
		}
		// Authentication responses may expand the current user's own role.
		roles.ViewRule = types.Pointer(`id = @request.auth.role || @request.auth.modules:each ?= "users"`)
		return tx.Save(roles)
	})
}
