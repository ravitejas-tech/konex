package handlers

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thob/scoutr/backend/services"
)

// analyticsClients is a package var so tests can point the clients at fake platforms.
var analyticsClients = func() services.AnalyticsClients {
	return services.AnalyticsClients{Instagram: services.NewInstagramClient(), YouTube: services.NewYouTubeClient()}
}

// analyticsSyncStopTimeout bounds how long the OAuth callback waits for a cancelled sync to end.
const analyticsSyncStopTimeout = 10 * time.Second

// analyticsOAuthApp holds the OAuth app settings of one platform.
type analyticsOAuthApp struct {
	clientID, clientSecret, redirectURI string
}

func (a analyticsOAuthApp) configured() bool {
	return a.clientID != "" && a.clientSecret != ""
}

func analyticsOAuthAppFor(platform string) analyticsOAuthApp {
	app := analyticsOAuthApp{
		clientID:     os.Getenv("GMAIL_CLIENT_ID"),
		clientSecret: os.Getenv("GMAIL_CLIENT_SECRET"),
		redirectURI:  os.Getenv("YOUTUBE_REDIRECT_URI"),
	}
	if platform == "instagram" {
		app = analyticsOAuthApp{
			clientID:     os.Getenv("INSTAGRAM_APP_ID"),
			clientSecret: os.Getenv("INSTAGRAM_APP_SECRET"),
			redirectURI:  os.Getenv("INSTAGRAM_REDIRECT_URI"),
		}
	}
	if app.redirectURI == "" {
		app.redirectURI = "http://localhost:8090/api/analytics/" + platform + "/callback"
	}
	return app
}

// RegisterAnalyticsRoutes adds the connect, callback, status and sync routes of the analytics page.
func RegisterAnalyticsRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		group := e.Router.Group("/api/analytics")
		group.GET("/instagram/connect", startInstagramAnalyticsOAuth).Bind(apis.RequireAuth("users"))
		group.GET("/instagram/callback", finishInstagramAnalyticsOAuth)
		group.GET("/youtube/connect", startYouTubeAnalyticsOAuth).Bind(apis.RequireAuth("users"))
		group.GET("/youtube/callback", finishYouTubeAnalyticsOAuth)
		group.GET("/status", getAnalyticsStatus).Bind(apis.RequireAuth("users"))
		group.POST("/sync", runAnalyticsSync).Bind(apis.RequireAuth("users"))
		return e.Next()
	})
}

func startInstagramAnalyticsOAuth(e *core.RequestEvent) error {
	if err := RequireAdminRole(e); err != nil {
		return err
	}
	oauth := analyticsOAuthAppFor("instagram")
	if !oauth.configured() {
		return e.Error(http.StatusServiceUnavailable, "Instagram is not configured on the server (INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET).", nil)
	}
	stateID, err := createAnalyticsOAuthState(e, "instagram")
	if err != nil {
		return e.InternalServerError("Could not start Instagram OAuth.", err)
	}
	params := url.Values{
		"client_id":     {oauth.clientID},
		"redirect_uri":  {oauth.redirectURI},
		"response_type": {"code"},
		"scope":         {"instagram_business_basic,instagram_business_manage_insights"},
		"state":         {stateID},
	}
	return e.JSON(http.StatusOK, map[string]string{
		"url": "https://www.instagram.com/oauth/authorize?" + params.Encode(),
	})
}

func startYouTubeAnalyticsOAuth(e *core.RequestEvent) error {
	if err := RequireAdminRole(e); err != nil {
		return err
	}
	oauth := analyticsOAuthAppFor("youtube")
	if !oauth.configured() {
		return e.Error(http.StatusServiceUnavailable, "YouTube is not configured on the server (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET).", nil)
	}
	stateID, err := createAnalyticsOAuthState(e, "youtube")
	if err != nil {
		return e.InternalServerError("Could not start YouTube OAuth.", err)
	}
	params := url.Values{
		"client_id":     {oauth.clientID},
		"redirect_uri":  {oauth.redirectURI},
		"response_type": {"code"},
		"scope":         {"https://www.googleapis.com/auth/youtube.readonly"},
		"access_type":   {"offline"},
		"prompt":        {"consent"},
		"state":         {stateID},
	}
	return e.JSON(http.StatusOK, map[string]string{
		"url": "https://accounts.google.com/o/oauth2/v2/auth?" + params.Encode(),
	})
}

func createAnalyticsOAuthState(e *core.RequestEvent, platform string) (string, error) {
	stateID, err := randomOAuthStateID()
	if err != nil {
		return "", err
	}
	collection, err := e.App.FindCollectionByNameOrId("analytics_oauth_states")
	if err != nil {
		return "", fmt.Errorf("find analytics_oauth_states collection: %w", err)
	}
	state := core.NewRecord(collection)
	state.Set("state_key", stateID)
	state.Set("platform", platform)
	state.Set("username", e.Auth.GetString("username"))
	state.Set("expires_at", time.Now().UTC().Add(10*time.Minute).Format(time.RFC3339Nano))
	if err := e.App.Save(state); err != nil {
		return "", fmt.Errorf("save analytics OAuth state: %w", err)
	}
	return stateID, nil
}

// analyticsConnector fills conn from the platform after the code exchange.
// It returns a callback error code, or "" on success.
type analyticsConnector func(ctx context.Context, oauth analyticsOAuthApp, code string, conn *core.Record) string

func finishInstagramAnalyticsOAuth(e *core.RequestEvent) error {
	return finishAnalyticsOAuth(e, "instagram", func(ctx context.Context, oauth analyticsOAuthApp, code string, conn *core.Record) string {
		client := analyticsClients().Instagram
		shortToken, err := client.ExchangeCode(ctx, code, oauth.clientID, oauth.clientSecret, oauth.redirectURI)
		if err != nil {
			return "token_exchange_failed"
		}
		token, expiresIn, err := client.LongLivedToken(ctx, shortToken, oauth.clientSecret)
		if err != nil {
			return "token_exchange_failed"
		}
		account, err := client.Account(ctx, token)
		if err != nil {
			return "profile_failed"
		}
		conn.Set("account_id", account.UserID)
		conn.Set("account_name", account.Username)
		conn.Set("access_token", token)
		conn.Set("token_expires_at", time.Now().Add(expiresIn))
		return ""
	})
}

func finishYouTubeAnalyticsOAuth(e *core.RequestEvent) error {
	return finishAnalyticsOAuth(e, "youtube", func(ctx context.Context, oauth analyticsOAuthApp, code string, conn *core.Record) string {
		client := analyticsClients().YouTube
		accessToken, refreshToken, err := client.ExchangeCode(ctx, code, oauth.clientID, oauth.clientSecret, oauth.redirectURI)
		if err != nil {
			return "token_exchange_failed"
		}
		channel, err := client.Channel(ctx, accessToken)
		if errors.Is(err, services.ErrNoYouTubeChannel) {
			return "no_channel"
		}
		if err != nil {
			return "profile_failed"
		}
		conn.Set("account_id", channel.ID)
		conn.Set("account_name", channel.Title)
		conn.Set("uploads_playlist_id", channel.UploadsPlaylistID)
		conn.Set("refresh_token", refreshToken)
		return ""
	})
}

func finishAnalyticsOAuth(e *core.RequestEvent, platform string, connect analyticsConnector) error {
	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:5180"
	}
	redirect := func(result string) error {
		return e.Redirect(http.StatusFound, frontendURL+"/analytics?"+platform+"_"+result)
	}
	query := e.Request.URL.Query()
	if query.Get("error") != "" {
		return redirect("error=oauth_denied")
	}
	code, stateID := query.Get("code"), query.Get("state")
	if code == "" || stateID == "" {
		return redirect("error=missing_params")
	}
	state, err := e.App.FindFirstRecordByFilter(
		"analytics_oauth_states",
		"state_key = {:state} && platform = {:platform}",
		dbx.Params{"state": stateID, "platform": platform},
	)
	if err != nil {
		return redirect("error=invalid_state")
	}
	expiresAt, err := time.Parse(time.RFC3339Nano, state.GetString("expires_at"))
	if err != nil || time.Now().UTC().After(expiresAt) {
		_ = e.App.Delete(state)
		return redirect("error=invalid_state")
	}
	if err := e.App.Delete(state); err != nil {
		return e.InternalServerError("Could not consume analytics OAuth state.", err)
	}
	// The admin has already consented, so a running sync gives way; the sync started below covers every platform again.
	services.StopAnalyticsSync(analyticsSyncStopTimeout)

	conn, err := e.App.FindFirstRecordByFilter("analytics_connections", "platform = {:platform}", dbx.Params{"platform": platform})
	if errors.Is(err, sql.ErrNoRows) {
		collection, collectionErr := e.App.FindCollectionByNameOrId("analytics_connections")
		if collectionErr != nil {
			return redirect("error=save_failed")
		}
		conn = core.NewRecord(collection)
		conn.Set("platform", platform)
	} else if err != nil {
		return redirect("error=save_failed")
	}
	errCode := ""
	err = services.StartAnalyticsSyncAfter(e.App, analyticsClients(), func() error {
		if errCode = connect(e.Request.Context(), analyticsOAuthAppFor(platform), code, conn); errCode != "" {
			return errors.New(errCode)
		}
		conn.Set("reconnect_required", false)
		conn.Set("last_sync_error", "")
		if err := e.App.RunInTransaction(func(txApp core.App) error {
			if err := txApp.Save(conn); err != nil {
				return fmt.Errorf("save %s connection: %w", platform, err)
			}
			return services.PurgeOtherAccountPosts(txApp, platform, conn.GetString("account_id"))
		}); err != nil {
			e.App.Logger().Error("Could not save the analytics connection.", "platform", platform, "error", err)
			errCode = "save_failed"
			return err
		}
		return nil
	})
	switch {
	case errors.Is(err, services.ErrAnalyticsSyncRunning):
		// The stopped sync did not end in time; saving now would let its stale copy of the connection overwrite the new token.
		return redirect("error=sync_running")
	case err != nil:
		return redirect("error=" + errCode)
	}
	return redirect("connected=true")
}

func getAnalyticsStatus(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "analytics"); err != nil {
		return err
	}
	platforms := make([]map[string]any, 0, 2)
	for _, platform := range []string{"instagram", "youtube"} {
		status := map[string]any{
			"platform":           platform,
			"configured":         analyticsOAuthAppFor(platform).configured(),
			"connected":          false,
			"account_name":       "",
			"last_synced_at":     "",
			"last_sync_error":    "",
			"reconnect_required": false,
		}
		conn, err := e.App.FindFirstRecordByFilter("analytics_connections", "platform = {:platform}", dbx.Params{"platform": platform})
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return e.InternalServerError("Could not load the analytics connections.", err)
		}
		if err == nil {
			status["connected"] = conn.GetString("account_id") != ""
			status["account_name"] = conn.GetString("account_name")
			status["last_synced_at"] = conn.GetString("last_synced_at")
			status["last_sync_error"] = conn.GetString("last_sync_error")
			status["reconnect_required"] = conn.GetBool("reconnect_required")
		}
		platforms = append(platforms, status)
	}
	return e.JSON(http.StatusOK, map[string]any{
		"running":   services.AnalyticsSyncRunning(),
		"platforms": platforms,
	})
}

func runAnalyticsSync(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "analytics"); err != nil {
		return err
	}
	if err := services.StartAnalyticsSync(e.App, analyticsClients()); errors.Is(err, services.ErrAnalyticsSyncRunning) {
		return e.Error(http.StatusConflict, "An analytics sync is already running.", nil)
	} else if err != nil {
		return e.InternalServerError("Could not start the analytics sync.", err)
	}
	return e.JSON(http.StatusAccepted, map[string]bool{"started": true})
}
