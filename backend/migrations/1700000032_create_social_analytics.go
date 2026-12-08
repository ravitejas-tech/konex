package migrations

import (
	"database/sql"
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

const analyticsModule = "analytics"

var analyticsPlatforms = []string{"instagram", "youtube"}

func init() {
	m.Register(createSocialAnalytics, nil)
}

func createSocialAnalytics(app core.App) error {
	return app.RunInTransaction(func(tx core.App) error {
		collections := []*core.Collection{
			analyticsConnectionsCollection(),
			analyticsPostsCollection(),
			analyticsOAuthStatesCollection(),
		}
		for _, collection := range collections {
			if _, err := tx.FindCollectionByNameOrId(collection.Name); err == nil {
				continue
			} else if err != sql.ErrNoRows {
				return fmt.Errorf("find %s collection: %w", collection.Name, err)
			}
			if err := tx.Save(collection); err != nil {
				return fmt.Errorf("save %s collection: %w", collection.Name, err)
			}
		}
		return grantAnalyticsModule(tx)
	})
}

func analyticsConnectionsCollection() *core.Collection {
	c := core.NewBaseCollection("analytics_connections")
	c.Fields.Add(
		&core.SelectField{Name: "platform", Required: true, Values: analyticsPlatforms, MaxSelect: 1},
		&core.TextField{Name: "account_id"},
		&core.TextField{Name: "account_name"},
		&core.TextField{Name: "uploads_playlist_id"},
		&core.TextField{Name: "access_token", Max: 4000},
		&core.TextField{Name: "refresh_token", Max: 4000},
		&core.DateField{Name: "token_expires_at"},
		&core.DateField{Name: "last_synced_at"},
		&core.TextField{Name: "last_sync_error", Max: 2000},
		&core.BoolField{Name: "reconnect_required"},
	)
	c.AddIndex("idx_analytics_connections_platform", true, "platform", "")
	return c
}

func analyticsPostsCollection() *core.Collection {
	c := core.NewBaseCollection("analytics_posts")
	c.Fields.Add(
		&core.SelectField{Name: "platform", Required: true, Values: analyticsPlatforms, MaxSelect: 1},
		&core.TextField{Name: "account_id", Required: true},
		&core.TextField{Name: "external_id", Required: true},
		&core.SelectField{Name: "content_type", Values: []string{"image", "carousel", "video", "reel", "short"}, MaxSelect: 1},
		&core.TextField{Name: "title", Max: 200},
		&core.TextField{Name: "caption", Max: 10000},
		&core.TextField{Name: "permalink", Max: 2000},
		&core.TextField{Name: "thumbnail_url", Max: 4000},
		&core.DateField{Name: "posted_at", Required: true},
		&core.JSONField{Name: "metrics"},
		&core.DateField{Name: "insights_synced_at"},
		&core.DateField{Name: "synced_at"},
	)
	c.AddIndex("idx_analytics_posts_platform_external", true, "platform, external_id", "")
	c.AddIndex("idx_analytics_posts_posted_at", false, "posted_at", "")
	rule := `@request.auth.role.modules:each ?= "` + analyticsModule + `"`
	c.ListRule = &rule
	c.ViewRule = &rule
	return c
}

func analyticsOAuthStatesCollection() *core.Collection {
	c := core.NewBaseCollection("analytics_oauth_states")
	c.Fields.Add(
		&core.TextField{Name: "state_key", Required: true, Max: 64},
		&core.SelectField{Name: "platform", Required: true, Values: analyticsPlatforms, MaxSelect: 1},
		&core.TextField{Name: "username", Required: true},
		&core.TextField{Name: "expires_at", Required: true},
	)
	c.AddIndex("idx_analytics_oauth_states_key", true, "state_key", "")
	return c
}

func grantAnalyticsModule(tx core.App) error {
	roles, err := tx.FindCollectionByNameOrId("roles")
	if err != nil {
		return fmt.Errorf("find roles collection: %w", err)
	}
	field, ok := roles.Fields.GetByName("modules").(*core.SelectField)
	if !ok {
		return fmt.Errorf("roles.modules is not a select field.")
	}
	if !moduleContains(field.Values, analyticsModule) {
		field.Values = append(field.Values, analyticsModule)
		field.MaxSelect = len(field.Values)
		if err := tx.Save(roles); err != nil {
			return fmt.Errorf("add analytics to role modules: %w", err)
		}
	}
	admin, err := tx.FindFirstRecordByData("roles", "name", "admin")
	if err == sql.ErrNoRows {
		return nil
	} else if err != nil {
		return fmt.Errorf("find admin role: %w", err)
	}
	modules := admin.GetStringSlice("modules")
	if moduleContains(modules, analyticsModule) {
		return nil
	}
	admin.Set("modules", append(modules, analyticsModule))
	if err := tx.Save(admin); err != nil {
		return fmt.Errorf("grant analytics to admin role: %w", err)
	}
	return nil
}
