package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(uniqueLeadListMembers, nil)
}

// uniqueLeadListMembers keeps a lead from being in the same list twice and speeds up member lookups.
func uniqueLeadListMembers(app core.App) error {
	members, err := app.FindCollectionByNameOrId("lead_list_members")
	if err != nil {
		return err
	}
	const index = "idx_lead_list_members_unique"
	if members.GetIndex(index) != "" {
		return nil
	}
	members.AddIndex(index, true, "list,lead", "")
	if err := app.Save(members); err != nil {
		return fmt.Errorf("add lead list member index: %w", err)
	}
	return nil
}
