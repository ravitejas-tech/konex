package migrations

import (
	_ "embed"
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

//go:embed seed/thob-design.md
var thobDesignSystem string

var imageMimeTypes = []string{"image/png", "image/jpeg", "image/webp"}

func init() {
	m.Register(createDesignAndVisuals, nil)
}

// createDesignAndVisuals adds what AI visuals are generated from and stored in: the design
// system (seeded with THOB's DESIGN.md), a library of brand reference images, and a visual
// on each social post that only the server writes.
func createDesignAndVisuals(app core.App) error {
	admin := types.Pointer(adminRoleRule)

	if _, err := app.FindCollectionByNameOrId("design_settings"); err != nil {
		design := core.NewBaseCollection("design_settings")
		design.Fields.Add(
			&core.TextField{Name: "name", Required: true},
			&core.TextField{Name: "design_md", Max: 200_000},
			&core.TextField{Name: "updated_by"},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		design.AddIndex("idx_design_settings_name", true, "name", "")
		design.ListRule, design.ViewRule, design.UpdateRule = admin, admin, admin
		if err := app.Save(design); err != nil {
			return fmt.Errorf("create design_settings: %w", err)
		}
		record := core.NewRecord(design)
		record.Set("name", "default")
		record.Set("design_md", thobDesignSystem)
		if err := app.Save(record); err != nil {
			return fmt.Errorf("seed design_settings: %w", err)
		}
	}

	if _, err := app.FindCollectionByNameOrId("brand_assets"); err != nil {
		assets := core.NewBaseCollection("brand_assets")
		assets.Fields.Add(
			&core.TextField{Name: "name", Required: true, Max: 200},
			&core.TextField{Name: "description", Max: 2_000},
			&core.FileField{Name: "image", Required: true, MaxSelect: 1, MaxSize: 15 << 20, MimeTypes: imageMimeTypes, Thumbs: []string{"400x0"}},
			&core.BoolField{Name: "is_active"},
			&core.NumberField{Name: "sort_order"},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		assets.ListRule, assets.ViewRule = admin, admin
		assets.CreateRule, assets.UpdateRule, assets.DeleteRule = admin, admin, admin
		if err := app.Save(assets); err != nil {
			return fmt.Errorf("create brand_assets: %w", err)
		}
	}

	posts, err := app.FindCollectionByNameOrId("social_posts")
	if err != nil {
		return err
	}
	for _, field := range []core.Field{
		&core.FileField{Name: "visual", MaxSelect: 1, MaxSize: 30 << 20, MimeTypes: imageMimeTypes, Thumbs: []string{"480x0"}},
		&core.TextField{Name: "visual_prompt", Max: 6_000},
		&core.SelectField{Name: "visual_status", Values: []string{"generating", "ready", "failed"}, MaxSelect: 1},
		&core.TextField{Name: "visual_request_id"},
		&core.TextField{Name: "visual_error", Max: 2_000},
	} {
		if posts.Fields.GetByName(field.GetName()) == nil {
			posts.Fields.Add(field)
		}
	}
	rule := `@request.auth.role.modules:each ?= "calendar"`
	for _, field := range []string{
		"status", "approved_by", "approved_at", "review_note", "scheduled_at", "published_at", "published_url", "published_by",
		"visual", "visual_prompt", "visual_status", "visual_request_id", "visual_error",
	} {
		rule += " && @request.body." + field + ":isset = false"
	}
	posts.UpdateRule = types.Pointer(rule)
	if err := app.Save(posts); err != nil {
		return fmt.Errorf("add visual fields to social_posts: %w", err)
	}
	return nil
}
