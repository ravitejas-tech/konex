package migrations

import (
	"database/sql"
	"fmt"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// The Python backend seeded these stages on every startup; the Kanban board
// renders one column per stage, so without them no deals appear there.
func init() {
	m.Register(func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("deal_stages")
		if err != nil {
			return fmt.Errorf("find deal_stages collection for default stage seed: %w", err)
		}
		defaults := []struct {
			name           string
			slug           string
			sortOrder      int
			winProbability int
			color          string
			isSystem       bool
		}{
			{"Lead", "lead", 0, 5, "text-gray-500", false},
			{"Qualified", "qualified", 10, 20, "text-blue-500", false},
			{"Contacted", "contacted", 20, 30, "text-purple-500", false},
			{"Demo Scheduled", "demo_scheduled", 30, 50, "text-orange-500", false},
			{"Proposal Request", "proposal_request", 35, 55, "text-yellow-500", false},
			{"Proposal Sent", "proposal_sent", 40, 60, "text-amber-500", false},
			{"Negotiation", "negotiation", 50, 80, "text-pink-500", false},
			{"Won", "won", 60, 100, "text-green-500", true},
			{"Lost", "lost", 70, 0, "text-red-500", true},
		}

		for _, definition := range defaults {
			_, err := app.FindFirstRecordByFilter(collection.Id, "slug = {:slug}", dbx.Params{"slug": definition.slug})
			if err == nil {
				continue
			}
			if err != sql.ErrNoRows {
				return fmt.Errorf("find default deal stage %q: %w", definition.slug, err)
			}
			record := core.NewRecord(collection)
			record.Set("name", definition.name)
			record.Set("slug", definition.slug)
			record.Set("sort_order", definition.sortOrder)
			record.Set("win_probability", definition.winProbability)
			record.Set("color", definition.color)
			record.Set("is_system", definition.isSystem)
			if err := app.Save(record); err != nil {
				return fmt.Errorf("create default deal stage %q: %w", definition.slug, err)
			}
		}
		return nil
	}, nil)
}
