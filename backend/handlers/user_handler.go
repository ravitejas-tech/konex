package handlers

import (
	"github.com/pocketbase/pocketbase/core"

	"github.com/thob/scoutr/backend/services"
)

// RegisterUserHooks defaults new users to active unless the request says otherwise.
func RegisterUserHooks(app core.App) {
	app.OnRecordCreateRequest("users").BindFunc(func(e *core.RecordRequestEvent) error {
		info, err := e.RequestInfo()
		if err != nil {
			return err
		}
		if _, hasActiveFlag := info.Body["is_active"]; !hasActiveFlag {
			e.Record.Set("is_active", true)
		}
		return e.Next()
	})
}

// RegisterLeadHooks keeps the Outreach Pipeline in sync with lead tags.
func RegisterLeadHooks(app core.App) {
	sync := func(e *core.RecordRequestEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		if err := services.AutoCreateLeadOutreachDeal(e.App, e.Record, e.Auth.GetString("username")); err != nil {
			return e.InternalServerError("Lead was saved, but its Outreach Pipeline update failed.", err)
		}
		return nil
	}
	app.OnRecordCreateRequest("leads").BindFunc(sync)
	app.OnRecordUpdateRequest("leads").BindFunc(sync)
}
