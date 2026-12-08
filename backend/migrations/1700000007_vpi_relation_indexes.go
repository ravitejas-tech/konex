package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		for _, item := range []struct {
			collection string
			oldIndex   string
			newIndex   string
			fields     string
			where      string
		}{
			{
				collection: "lead_vpi_answers",
				oldIndex:   "idx_lead_vpi_answers_unique_lead_id_question_id",
				newIndex:   "idx_lead_vpi_answers_unique_lead_question",
				fields:     "lead,question",
				where:      "lead != '' AND question != ''",
			},
			{
				collection: "lead_vpi_scores",
				oldIndex:   "idx_lead_vpi_scores_unique_lead_id",
				newIndex:   "idx_lead_vpi_scores_unique_lead",
				fields:     "lead",
				where:      "lead != ''",
			},
		} {
			collection, err := app.FindCollectionByNameOrId(item.collection)
			if err != nil {
				return fmt.Errorf("find VPI collection %q: %w", item.collection, err)
			}
			collection.RemoveIndex(item.oldIndex)
			collection.AddIndex(item.newIndex, true, item.fields, item.where)
			if err := app.Save(collection); err != nil {
				return fmt.Errorf("save VPI relation index for %q: %w", item.collection, err)
			}
		}
		return nil
	}, nil)
}
