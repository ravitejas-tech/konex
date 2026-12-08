package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

func init() {
	m.Register(addVisualGenerations, nil)
}

// addVisualGenerations adds per-post reference media, a video output for reels and stories, and
// a log of every Higgsfield generation with its quoted price, which the spending caps are summed from.
func addVisualGenerations(app core.App) error {
	posts, err := app.FindCollectionByNameOrId("social_posts")
	if err != nil {
		return err
	}
	for _, field := range []core.Field{
		&core.FileField{
			Name: "references", MaxSelect: 12, MaxSize: 100 << 20,
			MimeTypes: []string{"image/png", "image/jpeg", "image/webp", "video/mp4"}, Thumbs: []string{"200x0"},
		},
		&core.FileField{Name: "video", MaxSelect: 1, MaxSize: 300 << 20, MimeTypes: []string{"video/mp4"}},
		&core.TextField{Name: "visual_generator"},
	} {
		if posts.Fields.GetByName(field.GetName()) == nil {
			posts.Fields.Add(field)
		}
	}
	// References are the user's own inputs and stay editable; every output field is server-written.
	rule := `@request.auth.role.modules:each ?= "calendar"`
	for _, field := range []string{
		"status", "approved_by", "approved_at", "review_note", "scheduled_at", "published_at", "published_url", "published_by",
		"visual", "visual_prompt", "visual_status", "visual_request_id", "visual_error", "video", "visual_generator",
	} {
		rule += " && @request.body." + field + ":isset = false"
	}
	posts.UpdateRule = types.Pointer(rule)
	if err := app.Save(posts); err != nil {
		return fmt.Errorf("add reference and video fields to social_posts: %w", err)
	}

	if _, err := app.FindCollectionByNameOrId("visual_generations"); err == nil {
		return nil
	}
	log := core.NewBaseCollection("visual_generations")
	log.Fields.Add(
		// Not cascading: spend history must survive the post being deleted.
		&core.RelationField{Name: "post", CollectionId: posts.Id, MaxSelect: 1},
		&core.TextField{Name: "generator", Required: true},
		&core.JSONField{Name: "params", MaxSize: 1 << 20},
		&core.NumberField{Name: "estimate_usd"},
		&core.SelectField{
			Name: "status", Required: true, MaxSelect: 1,
			Values: []string{"prepared", "queued", "completed", "failed", "nsfw", "canceled", "discarded"},
		},
		&core.TextField{Name: "request_id"},
		&core.TextField{Name: "error", Max: 2_000},
		&core.TextField{Name: "created_by"},
		&core.AutodateField{Name: "created", OnCreate: true},
		&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
	)
	log.AddIndex("idx_visual_generations_created", false, "created", "")
	// Written only by the server; admins can read the spend history.
	log.ListRule = types.Pointer(adminRoleRule)
	log.ViewRule = types.Pointer(adminRoleRule)
	if err := app.Save(log); err != nil {
		return fmt.Errorf("create visual_generations: %w", err)
	}
	return nil
}
