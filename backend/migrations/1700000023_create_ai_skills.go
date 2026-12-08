package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

func init() {
	m.Register(createAISkills, nil)
}

// createAISkills records which Claude Agent Skills this app has published, so campaign
// planning knows the skill id and whether the knowledge base has changed since.
func createAISkills(app core.App) error {
	if _, err := app.FindCollectionByNameOrId("ai_skills"); err == nil {
		return nil
	}
	collection := core.NewBaseCollection("ai_skills")
	collection.Fields.Add(
		&core.TextField{Name: "name", Required: true},
		&core.TextField{Name: "skill_id", Required: true},
		&core.TextField{Name: "version_id"},
		&core.TextField{Name: "content_hash"},
		&core.DateField{Name: "published_at"},
		&core.AutodateField{Name: "created", OnCreate: true},
		&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
	)
	collection.AddIndex("idx_ai_skills_name", true, "name", "")
	rule := types.Pointer(adminRoleRule)
	collection.ListRule, collection.ViewRule = rule, rule
	collection.CreateRule, collection.UpdateRule, collection.DeleteRule = rule, rule, rule
	if err := app.Save(collection); err != nil {
		return fmt.Errorf("create ai_skills collection: %w", err)
	}
	return nil
}
