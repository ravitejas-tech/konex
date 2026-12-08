package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(addCampaignWorkflowState, nil)
}

// addCampaignWorkflowState adds the JSON blob holding a campaign's workflow progress: the
// saved timeline suggestions and the channels chosen from them.
func addCampaignWorkflowState(app core.App) error {
	campaigns, err := app.FindCollectionByNameOrId("marketing_campaigns")
	if err != nil {
		return err
	}
	if campaigns.Fields.GetByName("workflow") != nil {
		return nil
	}
	campaigns.Fields.Add(&core.JSONField{Name: "workflow", MaxSize: 2 << 20})
	return app.Save(campaigns)
}
