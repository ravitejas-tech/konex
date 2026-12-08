package migrations

import (
	"fmt"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		roles, err := app.FindRecordsByFilter("roles", "", "", 0, 0)
		if err != nil {
			return fmt.Errorf("load roles to migrate the deals module alias: %w", err)
		}
		for _, role := range roles {
			modules := role.GetStringSlice("modules")
			if !moduleContains(modules, "deals") || moduleContains(modules, "pipeline") {
				continue
			}
			role.Set("modules", append(modules, "pipeline"))
			if err := app.Save(role); err != nil {
				return fmt.Errorf("add pipeline access to legacy deals role %q: %w", role.GetString("name"), err)
			}
		}

		for _, role := range roles {
			users, err := app.FindRecordsByFilter(
				"users",
				"role = {:role}",
				"",
				0,
				0,
				dbx.Params{"role": role.GetString("name")},
			)
			if err != nil {
				return fmt.Errorf("find users for role %q while migrating modules: %w", role.GetString("name"), err)
			}
			for _, user := range users {
				user.Set("modules", role.GetStringSlice("modules"))
				if err := app.Save(user); err != nil {
					return fmt.Errorf("update modules for user %q: %w", user.GetString("username"), err)
				}
			}
		}
		return nil
	}, nil)
}

func moduleContains(modules []string, target string) bool {
	for _, module := range modules {
		if module == target {
			return true
		}
	}
	return false
}
