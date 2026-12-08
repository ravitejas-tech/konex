package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		for _, definition := range nativeCollections {
			collection, err := app.FindCollectionByNameOrId(definition.name)
			if err != nil {
				return fmt.Errorf("find collection %q to update multi-select access rules: %w", definition.name, err)
			}
			applyNativeCollectionRules(definition.name, collection)
			if err := app.Save(collection); err != nil {
				return fmt.Errorf("update multi-select access rules for collection %q: %w", definition.name, err)
			}
		}
		return nil
	}, nil)
}
