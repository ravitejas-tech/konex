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
				return fmt.Errorf("find collection %q to update access rules: %w", definition.name, err)
			}
			if definition.isUsers && collection.Fields.GetByName("modules") == nil {
				collection.Fields.Add(&core.SelectField{
					Name:      "modules",
					MaxSelect: len(roleModules),
					Values:    roleModules,
				})
			}
			applyNativeCollectionRules(definition.name, collection)
			if err := app.Save(collection); err != nil {
				return fmt.Errorf("update access rules for collection %q: %w", definition.name, err)
			}
		}
		return nil
	}, nil)
}
