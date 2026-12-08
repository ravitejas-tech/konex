package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	_ "github.com/thob/scoutr/backend/migrations"

	"github.com/thob/scoutr/backend/services"
)

const analyticsTestFrontend = "http://front.test"

// analyticsTestApp signs in "admin" (admin role), "member" (analytics module only) and "outsider" (no modules).
func analyticsTestApp(t *testing.T) *proposalTestHarness {
	t.Helper()
	t.Setenv("INSTAGRAM_APP_ID", "ig-app")
	t.Setenv("INSTAGRAM_APP_SECRET", "ig-secret")
	t.Setenv("GMAIL_CLIENT_ID", "google-app")
	t.Setenv("GMAIL_CLIENT_SECRET", "google-secret")
	t.Setenv("FRONTEND_URL", analyticsTestFrontend)
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(app.Cleanup)
	RegisterAnalyticsRoutes(app)
	h := &proposalTestHarness{app: app, tokens: map[string]string{}}
	adminRole, err := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	if err != nil {
		t.Fatal(err)
	}
	roles := map[string]*core.Record{
		"admin":    adminRole,
		"member":   h.save(t, "roles", map[string]any{"name": "analytics-member", "modules": []string{"analytics"}}),
		"outsider": h.save(t, "roles", map[string]any{"name": "analytics-outsider", "modules": []string{}}),
	}
	for username, role := range roles {
		u := h.save(t, "users", map[string]any{"email": username + "@example.test", "username": username, "password": "test-password-12345", "is_active": true, "role": role.Id})
		token, err := u.NewAuthToken()
		if err != nil {
			t.Fatal(err)
		}
		h.tokens[username] = token
	}
	r, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	if err := app.OnServe().Trigger(&core.ServeEvent{App: app, Router: r}); err != nil {
		t.Fatal(err)
	}
	if h.mux, err = r.BuildMux(); err != nil {
		t.Fatal(err)
	}
	return h
}

func analyticsSend(t *testing.T, h *proposalTestHarness, actor, method, path string, status int) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, "/api/"+path, nil)
	if actor != "" {
		req.Header.Set("Authorization", h.tokens[actor])
	}
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, req)
	if w.Code != status {
		t.Fatalf("%s %s: status %d, want %d: %s", method, path, w.Code, status, w.Body.String())
	}
	return w
}

// useFakeAnalyticsPlatforms points both clients at handler and restores the real clients after the test.
func useFakeAnalyticsPlatforms(t *testing.T, handler http.HandlerFunc) {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	previous := analyticsClients
	analyticsClients = func() services.AnalyticsClients {
		return services.AnalyticsClients{
			Instagram: &services.InstagramClient{GraphBase: srv.URL, LoginBase: srv.URL, HTTP: srv.Client()},
			YouTube:   &services.YouTubeClient{APIBase: srv.URL, TokenURL: srv.URL + "/token", HTTP: srv.Client()},
		}
	}
	t.Cleanup(func() { analyticsClients = previous })
}

// waitAnalyticsSyncIdle stops a background sync from outliving the test app.
func waitAnalyticsSyncIdle(t *testing.T) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for services.AnalyticsSyncRunning() {
		if time.Now().After(deadline) {
			t.Fatal("the analytics sync did not finish")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func analyticsState(t *testing.T, h *proposalTestHarness, platform string, expiresAt time.Time) string {
	t.Helper()
	key := platform + "-state-" + expiresAt.Format("150405.000000")
	h.save(t, "analytics_oauth_states", map[string]any{
		"state_key": key, "platform": platform, "username": "admin", "expires_at": expiresAt.UTC().Format(time.RFC3339Nano),
	})
	return key
}

func analyticsCallbackLocation(t *testing.T, h *proposalTestHarness, platform, query string) string {
	t.Helper()
	w := analyticsSend(t, h, "", "GET", "analytics/"+platform+"/callback?"+query, http.StatusFound)
	return w.Header().Get("Location")
}

func analyticsStateExists(t *testing.T, h *proposalTestHarness, key string) bool {
	t.Helper()
	_, err := h.app.FindFirstRecordByFilter("analytics_oauth_states", "state_key = {:key}", dbx.Params{"key": key})
	return err == nil
}

// fakeInstagram answers the login, token, profile and media calls for account accountID.
func fakeInstagram(accountID, username string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/access_token":
			w.Write([]byte(`{"access_token":"short-token"}`))
		case "/access_token":
			w.Write([]byte(`{"access_token":"long-token-value","expires_in":5184000}`))
		case "/v26.0/me":
			w.Write([]byte(`{"user_id":"` + accountID + `","username":"` + username + `"}`))
		case "/v26.0/" + accountID + "/media":
			w.Write([]byte(`{"data":[]}`))
		default:
			http.NotFound(w, r)
		}
	}
}

func TestAnalyticsConnectRequiresAdmin(t *testing.T) {
	h := analyticsTestApp(t)
	for _, platform := range []string{"instagram", "youtube"} {
		analyticsSend(t, h, "", "GET", "analytics/"+platform+"/connect", http.StatusUnauthorized)
		analyticsSend(t, h, "member", "GET", "analytics/"+platform+"/connect", http.StatusForbidden)
		w := analyticsSend(t, h, "admin", "GET", "analytics/"+platform+"/connect", http.StatusOK)
		var body struct{ URL string }
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		consent, err := url.Parse(body.URL)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(body.URL, "client_id=") {
			t.Fatalf("%s consent URL has no client_id: %s", platform, body.URL)
		}
		state := consent.Query().Get("state")
		record, err := h.app.FindFirstRecordByFilter("analytics_oauth_states", "state_key = {:key}", dbx.Params{"key": state})
		if err != nil || record.GetString("platform") != platform || record.GetString("username") != "admin" {
			t.Fatalf("%s state %q was not stored for the admin", platform, state)
		}
	}
}

func TestAnalyticsConnectNotConfigured(t *testing.T) {
	h := analyticsTestApp(t)
	t.Setenv("INSTAGRAM_APP_ID", "")
	t.Setenv("GMAIL_CLIENT_SECRET", "")
	analyticsSend(t, h, "admin", "GET", "analytics/instagram/connect", http.StatusServiceUnavailable)
	analyticsSend(t, h, "admin", "GET", "analytics/youtube/connect", http.StatusServiceUnavailable)
}

func TestAnalyticsStatusRequiresModule(t *testing.T) {
	h := analyticsTestApp(t)
	h.save(t, "analytics_connections", map[string]any{
		"platform": "instagram", "account_id": "A", "account_name": "thob",
		"access_token": "stored-secret-token", "last_synced_at": "2026-11-03 10:00:00.000Z",
	})
	analyticsSend(t, h, "outsider", "GET", "analytics/status", http.StatusForbidden)
	w := analyticsSend(t, h, "member", "GET", "analytics/status", http.StatusOK)
	if strings.Contains(w.Body.String(), "stored-secret-token") {
		t.Fatal("the status response leaks the stored token")
	}
	var body struct {
		Running   bool `json:"running"`
		Platforms []struct {
			Platform     string `json:"platform"`
			Configured   bool   `json:"configured"`
			Connected    bool   `json:"connected"`
			AccountName  string `json:"account_name"`
			LastSyncedAt string `json:"last_synced_at"`
		} `json:"platforms"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body.Platforms) != 2 {
		t.Fatalf("unexpected status: %s", w.Body.String())
	}
	ig, yt := body.Platforms[0], body.Platforms[1]
	if ig.Platform != "instagram" || !ig.Configured || !ig.Connected || ig.AccountName != "thob" || ig.LastSyncedAt != "2026-11-03 10:00:00.000Z" {
		t.Fatalf("unexpected instagram status: %+v", ig)
	}
	if yt.Platform != "youtube" || !yt.Configured || yt.Connected || yt.LastSyncedAt != "" {
		t.Fatalf("unexpected youtube status: %+v", yt)
	}
}

func TestAnalyticsSyncConflict(t *testing.T) {
	h := analyticsTestApp(t)
	release := make(chan struct{})
	useFakeAnalyticsPlatforms(t, func(w http.ResponseWriter, r *http.Request) {
		<-release
		w.Write([]byte(`{"data":[]}`))
	})
	t.Cleanup(func() { waitAnalyticsSyncIdle(t) })
	t.Cleanup(func() { close(release) })
	h.save(t, "analytics_connections", map[string]any{
		"platform": "instagram", "account_id": "A", "access_token": "token",
		"token_expires_at": time.Now().Add(30 * 24 * time.Hour),
	})
	analyticsSend(t, h, "outsider", "POST", "analytics/sync", http.StatusForbidden)
	w := analyticsSend(t, h, "member", "POST", "analytics/sync", http.StatusAccepted)
	if !strings.Contains(w.Body.String(), `"started":true`) {
		t.Fatalf("unexpected sync response: %s", w.Body.String())
	}
	analyticsSend(t, h, "member", "POST", "analytics/sync", http.StatusConflict)
}

func TestAnalyticsCallbackStopsRunningSync(t *testing.T) {
	h := analyticsTestApp(t)
	var mediaCalls atomic.Int32
	connect := fakeInstagram("A", "thob")
	useFakeAnalyticsPlatforms(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v26.0/A/media" && mediaCalls.Add(1) == 1 {
			// The first sync hangs until the callback cancels it.
			<-r.Context().Done()
			return
		}
		connect(w, r)
	})
	t.Cleanup(func() { waitAnalyticsSyncIdle(t) })
	h.save(t, "analytics_connections", map[string]any{
		"platform": "instagram", "account_id": "A", "access_token": "old-token",
		"token_expires_at": time.Now().Add(30 * 24 * time.Hour),
	})
	analyticsSend(t, h, "member", "POST", "analytics/sync", http.StatusAccepted)
	for mediaCalls.Load() == 0 {
		time.Sleep(5 * time.Millisecond)
	}

	state := analyticsState(t, h, "instagram", time.Now().Add(10*time.Minute))
	if got := analyticsCallbackLocation(t, h, "instagram", "code=c&state="+state); got != analyticsTestFrontend+"/analytics?instagram_connected=true" {
		t.Fatalf("callback during a sync redirected to %q", got)
	}
	waitAnalyticsSyncIdle(t)
	conn, err := h.app.FindFirstRecordByFilter("analytics_connections", "platform = 'instagram'")
	if err != nil {
		t.Fatal(err)
	}
	if conn.GetString("access_token") != "long-token-value" || conn.GetString("last_sync_error") != "" {
		t.Fatalf("the new token must win over the stopped sync: %v", conn.PublicExport())
	}
}

func TestAnalyticsCallbackInvalidState(t *testing.T) {
	h := analyticsTestApp(t)
	useFakeAnalyticsPlatforms(t, func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, `{"error":{"message":"bad code"}}`, http.StatusBadRequest)
	})
	want := analyticsTestFrontend + "/analytics?instagram_error=invalid_state"
	if got := analyticsCallbackLocation(t, h, "instagram", "code=c&state=unknown"); got != want {
		t.Fatalf("unknown state redirected to %q", got)
	}

	expired := analyticsState(t, h, "instagram", time.Now().Add(-time.Minute))
	if got := analyticsCallbackLocation(t, h, "instagram", "code=c&state="+expired); got != want {
		t.Fatalf("expired state redirected to %q", got)
	}
	if analyticsStateExists(t, h, expired) {
		t.Fatal("the expired state was not deleted")
	}

	youtubeState := analyticsState(t, h, "youtube", time.Now().Add(10*time.Minute))
	if got := analyticsCallbackLocation(t, h, "instagram", "code=c&state="+youtubeState); got != want {
		t.Fatalf("a youtube state was accepted by the instagram callback: %q", got)
	}

	reused := analyticsState(t, h, "instagram", time.Now().Add(10*time.Minute))
	if got := analyticsCallbackLocation(t, h, "instagram", "code=c&state="+reused); got != analyticsTestFrontend+"/analytics?instagram_error=token_exchange_failed" {
		t.Fatalf("first use of the state redirected to %q", got)
	}
	if got := analyticsCallbackLocation(t, h, "instagram", "code=c&state="+reused); got != want {
		t.Fatalf("reused state redirected to %q", got)
	}

	if got := analyticsCallbackLocation(t, h, "youtube", "error=access_denied"); got != analyticsTestFrontend+"/analytics?youtube_error=oauth_denied" {
		t.Fatalf("denied consent redirected to %q", got)
	}
	if got := analyticsCallbackLocation(t, h, "youtube", "code=c"); got != analyticsTestFrontend+"/analytics?youtube_error=missing_params" {
		t.Fatalf("missing state redirected to %q", got)
	}
}

func TestAnalyticsCallbackSavesConnection(t *testing.T) {
	h := analyticsTestApp(t)
	useFakeAnalyticsPlatforms(t, fakeInstagram("B", "thob"))
	t.Cleanup(func() { waitAnalyticsSyncIdle(t) })
	h.save(t, "analytics_connections", map[string]any{
		"platform": "instagram", "account_id": "B", "reconnect_required": true, "last_sync_error": "token expired",
	})
	state := analyticsState(t, h, "instagram", time.Now().Add(10*time.Minute))
	if got := analyticsCallbackLocation(t, h, "instagram", "code=c&state="+state); got != analyticsTestFrontend+"/analytics?instagram_connected=true" {
		t.Fatalf("callback redirected to %q", got)
	}
	waitAnalyticsSyncIdle(t)
	if analyticsStateExists(t, h, state) {
		t.Fatal("the state was not deleted")
	}
	conn, err := h.app.FindFirstRecordByFilter("analytics_connections", "platform = 'instagram'")
	if err != nil {
		t.Fatal(err)
	}
	if conn.GetString("account_name") != "thob" || conn.GetString("access_token") != "long-token-value" || conn.GetBool("reconnect_required") || conn.GetString("last_sync_error") != "" {
		t.Fatalf("unexpected connection: %v", conn.PublicExport())
	}
	if until := time.Until(conn.GetDateTime("token_expires_at").Time()); until < 59*24*time.Hour || until > 61*24*time.Hour {
		t.Fatalf("token_expires_at is %s away, want about 60 days", until)
	}
}

func TestAnalyticsCallbackAccountSwitchPurges(t *testing.T) {
	h := analyticsTestApp(t)
	useFakeAnalyticsPlatforms(t, fakeInstagram("B", "new-account"))
	t.Cleanup(func() { waitAnalyticsSyncIdle(t) })
	h.save(t, "analytics_connections", map[string]any{"platform": "instagram", "account_id": "A", "account_name": "old-account"})
	h.save(t, "analytics_posts", map[string]any{"platform": "instagram", "account_id": "A", "external_id": "a1", "posted_at": "2026-10-01 10:00:00.000Z"})
	youtubePost := h.save(t, "analytics_posts", map[string]any{"platform": "youtube", "account_id": "A", "external_id": "y1", "posted_at": "2026-10-01 10:00:00.000Z"})
	state := analyticsState(t, h, "instagram", time.Now().Add(10*time.Minute))
	if got := analyticsCallbackLocation(t, h, "instagram", "code=c&state="+state); got != analyticsTestFrontend+"/analytics?instagram_connected=true" {
		t.Fatalf("callback redirected to %q", got)
	}
	waitAnalyticsSyncIdle(t)
	if posts, _ := h.app.FindRecordsByFilter("analytics_posts", "platform = 'instagram' && account_id = 'A'", "", 0, 0); len(posts) != 0 {
		t.Fatalf("%d posts of the old account remain", len(posts))
	}
	if _, err := h.app.FindRecordById("analytics_posts", youtubePost.Id); err != nil {
		t.Fatal("the purge deleted a post of the other platform")
	}
	conns, _ := h.app.FindAllRecords("analytics_connections")
	if len(conns) != 1 || conns[0].GetString("account_id") != "B" {
		t.Fatal("the callback did not replace the instagram connection")
	}
}

func TestAnalyticsYouTubeCallbackSavesConnection(t *testing.T) {
	h := analyticsTestApp(t)
	channels := `{"items":[{"id":"UC1","snippet":{"title":"Thob TV"},"contentDetails":{"relatedPlaylists":{"uploads":"UU1"}}}]}`
	useFakeAnalyticsPlatforms(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/token":
			w.Write([]byte(`{"access_token":"yt-access","refresh_token":"yt-refresh"}`))
		case "/channels":
			w.Write([]byte(channels))
		case "/playlistItems":
			w.Write([]byte(`{"items":[]}`))
		default:
			http.NotFound(w, r)
		}
	})
	t.Cleanup(func() { waitAnalyticsSyncIdle(t) })
	state := analyticsState(t, h, "youtube", time.Now().Add(10*time.Minute))
	if got := analyticsCallbackLocation(t, h, "youtube", "code=c&state="+state); got != analyticsTestFrontend+"/analytics?youtube_connected=true" {
		t.Fatalf("callback redirected to %q", got)
	}
	waitAnalyticsSyncIdle(t)
	conn, err := h.app.FindFirstRecordByFilter("analytics_connections", "platform = 'youtube'")
	if err != nil {
		t.Fatal(err)
	}
	if conn.GetString("account_id") != "UC1" || conn.GetString("account_name") != "Thob TV" || conn.GetString("uploads_playlist_id") != "UU1" || conn.GetString("refresh_token") != "yt-refresh" {
		t.Fatalf("unexpected connection: %v", conn.PublicExport())
	}

	channels = `{"items":[]}`
	state = analyticsState(t, h, "youtube", time.Now().Add(10*time.Minute))
	if got := analyticsCallbackLocation(t, h, "youtube", "code=c&state="+state); got != analyticsTestFrontend+"/analytics?youtube_error=no_channel" {
		t.Fatalf("an account without a channel redirected to %q", got)
	}
}

func TestAnalyticsPostsCollectionRule(t *testing.T) {
	h := analyticsTestApp(t)
	h.save(t, "analytics_posts", map[string]any{"platform": "instagram", "account_id": "A", "external_id": "a1", "posted_at": "2026-10-01 10:00:00.000Z"})
	h.save(t, "analytics_connections", map[string]any{"platform": "instagram", "account_id": "A", "access_token": "secret"})
	items := func(actor string) int {
		w := analyticsSend(t, h, actor, "GET", "collections/analytics_posts/records", http.StatusOK)
		var body struct{ Items []any }
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return len(body.Items)
	}
	if got := items("member"); got != 1 {
		t.Fatalf("a user with the analytics module sees %d posts, want 1", got)
	}
	if got := items("outsider"); got != 0 {
		t.Fatalf("a user without the analytics module sees %d posts, want 0", got)
	}
	for _, actor := range []string{"admin", "member", "outsider"} {
		analyticsSend(t, h, actor, "GET", "collections/analytics_connections/records", http.StatusForbidden)
	}
}
