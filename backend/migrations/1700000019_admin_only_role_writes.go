package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

const adminRoleRule = `@request.auth.role.name = "admin"`

func init() {
	m.Register(restrictRoleWritesToAdmin, nil)
}

// restrictRoleWritesToAdmin keeps roles readable for user management (and for a user's
// own role) but lets only admins create, edit or delete them.
func restrictRoleWritesToAdmin(app core.App) error {
	roles, err := app.FindCollectionByNameOrId("roles")
	if err != nil {
		return err
	}
	roles.CreateRule = types.Pointer(adminRoleRule)
	roles.UpdateRule = types.Pointer(adminRoleRule)
	roles.DeleteRule = types.Pointer(adminRoleRule)
	return app.Save(roles)
}
