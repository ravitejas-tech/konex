package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

func init() {
	m.Register(createExpleeSync, nil)
}

// createExpleeSync adds what the Explee sync needs: the Explee handles on leads, a
// lead_messages collection holding each lead's email thread, and an external_id on
// deal_activities so mirrored emails are written to a deal's timeline only once.
func createExpleeSync(app core.App) error {
	return app.RunInTransaction(func(tx core.App) error {
		leads, err := tx.FindCollectionByNameOrId("leads")
		if err != nil {
			return err
		}
		for _, name := range []string{"explee_person_id", "explee_campaign_id"} {
			if leads.Fields.GetByName(name) == nil {
				leads.Fields.Add(&core.TextField{Name: name})
			}
		}
		leads.AddIndex("idx_leads_explee_person_id", false, "explee_person_id", "")
		if err := tx.Save(leads); err != nil {
			return err
		}

		activities, err := tx.FindCollectionByNameOrId("deal_activities")
		if err != nil {
			return err
		}
		if activities.Fields.GetByName("external_id") == nil {
			activities.Fields.Add(&core.TextField{Name: "external_id"})
		}
		activities.AddIndex("idx_deal_activities_external_id", false, "deal, external_id", "")
		if err := tx.Save(activities); err != nil {
			return err
		}

		if _, err := tx.FindCollectionByNameOrId("lead_messages"); err == nil {
			return nil
		}
		messages := core.NewBaseCollection("lead_messages")
		messages.Fields.Add(
			&core.RelationField{Name: "lead", CollectionId: leads.Id, MaxSelect: 1, Required: true, CascadeDelete: true},
			&core.TextField{Name: "source", Required: true},
			&core.TextField{Name: "external_id", Required: true},
			&core.SelectField{Name: "direction", Values: []string{"sent", "reply"}, MaxSelect: 1, Required: true},
			&core.TextField{Name: "from_email"},
			&core.TextField{Name: "to_email"},
			&core.TextField{Name: "subject", Max: 10_000},
			&core.TextField{Name: "body_text", Max: 10_000_000},
			&core.TextField{Name: "intent"},
			&core.DateField{Name: "sent_at"},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		messages.AddIndex("idx_lead_messages_external_id", true, "source, external_id", "")
		messages.AddIndex("idx_lead_messages_lead_sent_at", false, "lead, sent_at", "")
		// Threads are written only by the sync; people with the leads module read them.
		rule := types.Pointer(`@request.auth.role.modules:each ?= "leads"`)
		messages.ListRule = rule
		messages.ViewRule = rule
		return tx.Save(messages)
	})
}
