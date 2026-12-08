package handlers

import (
	"errors"
	"net/http"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thob/scoutr/backend/services"
)

// RegisterExpleeRoutes lets the Leads page see the Explee sync and run it on demand.
func RegisterExpleeRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		group := e.Router.Group("/api/explee").Bind(apis.RequireAuth("users"))
		group.GET("/status", getExpleeSyncStatus)
		group.POST("/sync", runExpleeSync)
		return e.Next()
	})
}

func getExpleeSyncStatus(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "leads"); err != nil {
		return err
	}
	return e.JSON(http.StatusOK, services.CurrentExpleeSyncStatus())
}

func runExpleeSync(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "leads"); err != nil {
		return err
	}
	result, err := services.RunExpleeSync(e.Request.Context(), e.App)
	switch {
	case errors.Is(err, services.ErrExpleeNotConfigured):
		return e.Error(http.StatusServiceUnavailable, "Explee is not configured on the server (EXPLEE_API_KEY).", nil)
	case errors.Is(err, services.ErrExpleeSyncRunning):
		return e.Error(http.StatusConflict, "An Explee sync is already running.", nil)
	case err != nil:
		return e.Error(http.StatusBadGateway, "Explee sync failed: "+err.Error(), err)
	}
	return e.JSON(http.StatusOK, result)
}
