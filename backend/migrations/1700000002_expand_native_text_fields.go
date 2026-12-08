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
				return fmt.Errorf("find collection %q when expanding text fields: %w", definition.name, err)
			}

			changed := false
			for _, fieldDefinition := range parseFieldDefinitions(definition.fields) {
				if fieldDefinition.kind != "text" {
					continue
				}
				field, ok := collection.Fields.GetByName(fieldDefinition.name).(*core.TextField)
				if !ok || field.Max != 0 {
					continue
				}
				field.Max = 10_000_000
				changed = true
			}
			if changed {
				if err := app.Save(collection); err != nil {
					return fmt.Errorf("expand text fields in collection %q: %w", definition.name, err)
				}
			}
		}
		return nil
	}, nil)
}
