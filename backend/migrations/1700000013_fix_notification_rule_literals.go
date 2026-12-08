package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("notifications")
		if err != nil {
			return fmt.Errorf("find notifications collection to repair access rules: %w", err)
		}
		applyNativeCollectionRules("notifications", collection)
		if err := app.Save(collection); err != nil {
			return fmt.Errorf("repair notification access rules: %w", err)
		}
		return nil
	}, nil)
}
