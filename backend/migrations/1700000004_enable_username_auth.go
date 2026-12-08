package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return fmt.Errorf("find users collection to enable username login: %w", err)
		}
		collection.PasswordAuth.IdentityFields = []string{"email", "username"}
		if err := app.Save(collection); err != nil {
			return fmt.Errorf("enable username login for users collection: %w", err)
		}
		return nil
	}, nil)
}
