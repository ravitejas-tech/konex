package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		for _, name := range []string{"user_signatures", "company_stamps"} {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return fmt.Errorf("find collection %q to secure its access rules: %w", name, err)
			}
			applyNativeCollectionRules(name, collection)
			if err := app.Save(collection); err != nil {
				return fmt.Errorf("secure access rules for collection %q: %w", name, err)
			}
		}
		return nil
	}, nil)
}
