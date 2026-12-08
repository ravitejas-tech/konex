package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(linkBrandKnowledgeToCampaign, nil)
}

// linkBrandKnowledgeToCampaign records which campaign a learned entry came from. Deleting the
// campaign keeps the lesson, so the link is not cascading.
func linkBrandKnowledgeToCampaign(app core.App) error {
	knowledge, err := app.FindCollectionByNameOrId("brand_knowledge")
	if err != nil {
		return err
	}
	if knowledge.Fields.GetByName("campaign") != nil {
		return nil
	}
	campaigns, err := app.FindCollectionByNameOrId("marketing_campaigns")
	if err != nil {
		return err
	}
	knowledge.Fields.Add(&core.RelationField{Name: "campaign", CollectionId: campaigns.Id, MaxSelect: 1})
	return app.Save(knowledge)
}
