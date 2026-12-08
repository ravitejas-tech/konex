package migrations

import (
	"database/sql"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		if _, err := app.FindCollectionByNameOrId("legacy_records"); err == nil {
			return nil
		} else if err != sql.ErrNoRows {
			return err
		}

		collection := core.NewBaseCollection("legacy_records")
		collection.Fields.Add(
			&core.TextField{Name: "source_table", Required: true, Max: 100},
			&core.TextField{Name: "legacy_id", Required: true, Max: 255},
			&core.JSONField{Name: "payload", Required: true},
		)
		collection.AddIndex(
			"idx_legacy_records_source_key",
			true,
			"source_table, legacy_id",
			"",
		)

		return app.Save(collection)
	}, func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("legacy_records")
		if err != nil {
			if err == sql.ErrNoRows {
				return nil
			}
			return err
		}

		return app.Delete(collection)
	})
}
