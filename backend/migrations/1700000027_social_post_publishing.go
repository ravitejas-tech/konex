package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

func init() {
	m.Register(addSocialPostPublishing, nil)
}

// addSocialPostPublishing records when, where and by whom a post went live, and extends the
// locked fields so scheduling and publishing, like approval, only move through the review endpoint.
func addSocialPostPublishing(app core.App) error {
	posts, err := app.FindCollectionByNameOrId("social_posts")
	if err != nil {
		return err
	}
	for _, field := range []core.Field{
		&core.DateField{Name: "published_at"},
		&core.TextField{Name: "published_url", Max: 2_000},
		&core.TextField{Name: "published_by"},
	} {
		if posts.Fields.GetByName(field.GetName()) == nil {
			posts.Fields.Add(field)
		}
	}
	rule := `@request.auth.role.modules:each ?= "calendar"`
	for _, field := range []string{
		"status", "approved_by", "approved_at", "review_note", "scheduled_at", "published_at", "published_url", "published_by",
	} {
		rule += " && @request.body." + field + ":isset = false"
	}
	posts.UpdateRule = types.Pointer(rule)
	if err := app.Save(posts); err != nil {
		return fmt.Errorf("add publishing fields to social_posts: %w", err)
	}
	return nil
}
