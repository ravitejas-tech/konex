package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(addSocialPostPublishDate, nil)
}

// addSocialPostPublishDate lets one post sit on a different calendar day than its entry.
// Empty means the post follows the entry's publish_date.
func addSocialPostPublishDate(app core.App) error {
	posts, err := app.FindCollectionByNameOrId("social_posts")
	if err != nil {
		return err
	}
	if posts.Fields.GetByName("publish_date") != nil {
		return nil
	}
	posts.Fields.Add(&core.TextField{Name: "publish_date", Max: 10})
	if err := app.Save(posts); err != nil {
		return fmt.Errorf("add publish_date to social_posts: %w", err)
	}
	return nil
}
