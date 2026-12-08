package migrations

import (
	"database/sql"
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		if _, err := app.FindCollectionByNameOrId("gmail_oauth_states"); err == nil {
			return nil
		} else if err != sql.ErrNoRows {
			return fmt.Errorf("find Gmail OAuth state collection: %w", err)
		}

		collection := core.NewBaseCollection("gmail_oauth_states")
		collection.Fields.Add(
			&core.TextField{Name: "state_key", Required: true, Max: 64},
			&core.TextField{Name: "username", Required: true, Max: 255},
			&core.TextField{Name: "name", Required: true, Max: 255},
			&core.BoolField{Name: "is_default"},
			&core.TextField{Name: "sender_id", Max: 30},
			&core.TextField{Name: "expires_at", Required: true, Max: 64},
		)
		collection.AddIndex("idx_gmail_oauth_states_key", true, "state_key", "")
		collection.ListRule = nil
		collection.ViewRule = nil
		collection.CreateRule = nil
		collection.UpdateRule = nil
		collection.DeleteRule = nil
		collection.AddIndex("idx_gmail_oauth_states_expires", false, "expires_at", "")
		if err := app.Save(collection); err != nil {
			return fmt.Errorf("save Gmail OAuth state collection: %w", err)
		}
		return nil
	}, nil)
}
