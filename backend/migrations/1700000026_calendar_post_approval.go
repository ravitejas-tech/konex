package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

func init() {
	m.Register(addCalendarPostApproval, nil)
}

// addCalendarPostApproval makes human approval of AI-written content a recorded fact:
// entries carry an ai_generated flag, posts record who approved them and when, and the
// posts' status and approval fields can only be changed through the review endpoint.
func addCalendarPostApproval(app core.App) error {
	entries, err := app.FindCollectionByNameOrId("calendar_entries")
	if err != nil {
		return err
	}
	if entries.Fields.GetByName("ai_generated") == nil {
		entries.Fields.Add(&core.BoolField{Name: "ai_generated"})
		if err := app.Save(entries); err != nil {
			return fmt.Errorf("add ai_generated to calendar_entries: %w", err)
		}
	}

	posts, err := app.FindCollectionByNameOrId("social_posts")
	if err != nil {
		return err
	}
	for _, field := range []core.Field{
		&core.TextField{Name: "approved_by"},
		&core.DateField{Name: "approved_at"},
		&core.TextField{Name: "review_note", Max: 2_000},
	} {
		if posts.Fields.GetByName(field.GetName()) == nil {
			posts.Fields.Add(field)
		}
	}
	module := `@request.auth.role.modules:each ?= "calendar"`
	// Users edit copy and visuals directly, but approval state moves only through the review endpoint.
	locked := module + ` && @request.body.status:isset = false && @request.body.approved_by:isset = false` +
		` && @request.body.approved_at:isset = false && @request.body.review_note:isset = false`
	// Migration 25 first shipped these rules against a non-existent @request.auth.modules; set them all here.
	posts.ListRule = types.Pointer(module)
	posts.ViewRule = types.Pointer(module)
	posts.DeleteRule = types.Pointer(module)
	posts.CreateRule = types.Pointer(module + ` && @request.body.status:isset = false`)
	posts.UpdateRule = types.Pointer(locked)
	if err := app.Save(posts); err != nil {
		return fmt.Errorf("update social_posts approval fields: %w", err)
	}

	// Posts written before approval existed: they came from the AI workflow and are unreviewed.
	if _, err := app.DB().NewQuery(
		`UPDATE calendar_entries SET ai_generated = 1 WHERE id IN (SELECT entry FROM social_posts)`,
	).Execute(); err != nil {
		return err
	}
	_, err = app.DB().NewQuery(`UPDATE social_posts SET status = 'in_review' WHERE status = 'draft'`).Execute()
	return err
}
