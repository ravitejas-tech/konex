package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

func init() {
	m.Register(createSocialPosts, nil)
}

// createSocialPosts adds the per-platform posts that hang off a calendar entry. Deleting the
// entry or its campaign removes the posts, since a post means nothing without them.
func createSocialPosts(app core.App) error {
	if _, err := app.FindCollectionByNameOrId("social_posts"); err == nil {
		return nil
	}
	entries, err := app.FindCollectionByNameOrId("calendar_entries")
	if err != nil {
		return err
	}
	campaigns, err := app.FindCollectionByNameOrId("marketing_campaigns")
	if err != nil {
		return err
	}
	collection := core.NewBaseCollection("social_posts")
	collection.Fields.Add(
		&core.RelationField{Name: "entry", CollectionId: entries.Id, MaxSelect: 1, Required: true, CascadeDelete: true},
		&core.RelationField{Name: "campaign", CollectionId: campaigns.Id, MaxSelect: 1, CascadeDelete: true},
		&core.SelectField{Name: "platform", Values: []string{"linkedin", "facebook", "instagram", "x"}, MaxSelect: 1, Required: true},
		&core.TextField{Name: "format"},
		&core.TextField{Name: "copy", Max: 20_000},
		&core.TextField{Name: "visual_brief", Max: 5_000},
		&core.TextField{Name: "hashtags", Max: 1_000},
		&core.SelectField{
			Name:      "status",
			Values:    []string{"draft", "in_review", "approved", "rejected", "scheduled", "published"},
			MaxSelect: 1, Required: true,
		},
		&core.DateField{Name: "scheduled_at"},
		&core.AutodateField{Name: "created", OnCreate: true},
		&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
	)
	collection.AddIndex("idx_social_posts_entry", false, "entry", "")
	rule := types.Pointer(`@request.auth.role.modules:each ?= "calendar"`)
	collection.ListRule, collection.ViewRule = rule, rule
	collection.CreateRule, collection.UpdateRule, collection.DeleteRule = rule, rule, rule
	if err := app.Save(collection); err != nil {
		return fmt.Errorf("create social_posts collection: %w", err)
	}
	return nil
}
