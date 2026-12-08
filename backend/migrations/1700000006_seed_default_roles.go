package migrations

import (
	"database/sql"
	"fmt"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("roles")
		if err != nil {
			return fmt.Errorf("find roles collection for default role seed: %w", err)
		}
		defaults := []struct {
			name    string
			label   string
			modules []string
		}{
			{name: "admin", label: "Admin", modules: roleModules},
			{
				name:  "sales_executive",
				label: "Sales Executive",
				modules: []string{
					"dashboard", "leads", "pipeline", "campaigns", "email_blasts",
					"email_templates", "proposals", "senders", "domains", "calendar",
				},
			},
			{name: "accounts", label: "Accounts Team", modules: []string{"dashboard", "proposals", "proposal_approval"}},
			{name: "project_manager", label: "Project Manager", modules: []string{"dashboard", "proposals"}},
		}

		for _, definition := range defaults {
			_, err := app.FindFirstRecordByFilter(collection.Id, "name = {:name}", dbx.Params{"name": definition.name})
			if err == nil {
				continue
			}
			if err != sql.ErrNoRows {
				return fmt.Errorf("find default role %q: %w", definition.name, err)
			}
			record := core.NewRecord(collection)
			record.Set("name", definition.name)
			record.Set("label", definition.label)
			record.Set("modules", definition.modules)
			record.Set("is_system", true)
			if err := app.Save(record); err != nil {
				return fmt.Errorf("create default role %q: %w", definition.name, err)
			}
		}
		return nil
	}, nil)
}
