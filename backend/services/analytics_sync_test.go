package services

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	_ "github.com/thob/scoutr/backend/migrations"
)

const igTestMedia = `{"id":"%s","caption":"%s","media_type":"IMAGE","permalink":"https://ig/p","timestamp":"2026-10-01T10:00:00+0000","like_count":%d,"comments_count":2}`

func newAnalyticsTestApp(t *testing.T) *tests.TestApp {
	t.Helper()
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(app.Cleanup)
	return app
}

func saveAnalyticsRecord(t *testing.T, app core.App, collection string, fields map[string]any) *core.Record {
	t.Helper()
	c, err := app.FindCollectionByNameOrId(collection)
	if err != nil {
		t.Fatal(err)
	}
	record := core.NewRecord(c)
	for k, v := range fields {
		record.Set(k, v)
	}
	if err := app.Save(record); err != nil {
		t.Fatalf("save %s: %v", collection, err)
	}
	return record
}

func saveIGConnection(t *testing.T, app core.App, expiresIn time.Duration) *core.Record {
	return saveAnalyticsRecord(t, app, "analytics_connections", map[string]any{
		"platform": "instagram", "account_id": "acct", "access_token": "TOKEN",
		"token_expires_at": time.Now().Add(expiresIn),
	})
}

func saveYTConnection(t *testing.T, app core.App) *core.Record {
	return saveAnalyticsRecord(t, app, "analytics_connections", map[string]any{
		"platform": "youtube", "account_id": "chan", "refresh_token": "RT", "uploads_playlist_id": "UU",
	})
}

func saveAnalyticsPost(t *testing.T, app core.App, platform, account, externalID string, extra map[string]any) *core.Record {
	fields := map[string]any{
		"platform": platform, "account_id": account, "external_id": externalID,
		"posted_at": "2026-09-01 00:00:00.000Z",
	}
	for k, v := range extra {
		fields[k] = v
	}
	return saveAnalyticsRecord(t, app, "analytics_posts", fields)
}

func findAnalyticsPost(app core.App, platform, externalID string) (*core.Record, error) {
	return app.FindFirstRecordByFilter("analytics_posts", "platform = {:p} && external_id = {:id}",
		dbx.Params{"p": platform, "id": externalID})
}

func postMetrics(t *testing.T, record *core.Record) map[string]int {
	t.Helper()
	m := map[string]int{}
	if err := record.UnmarshalJSONField("metrics", &m); err != nil {
		t.Fatal(err)
	}
	return m
}

func reloadRecord(t *testing.T, app core.App, record *core.Record) *core.Record {
	t.Helper()
	fresh, err := app.FindRecordById(record.Collection().Name, record.Id)
	if err != nil {
		t.Fatal(err)
	}
	return fresh
}

// newIGTestServer serves the media listing and routes insights calls to insights.
func newIGTestServer(t *testing.T, media string, insights http.HandlerFunc) *InstagramClient {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/v26.0/acct/media":
			fmt.Fprintf(w, `{"data":[%s]}`, media)
		case strings.HasSuffix(r.URL.Path, "/insights") && insights != nil:
			insights(w, r)
		default:
			t.Errorf("unexpected request %s", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	return newTestInstagramClient(srv)
}

func newYTTestServer(t *testing.T) *YouTubeClient {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/token":
			fmt.Fprint(w, `{"access_token":"AT"}`)
		case "/playlistItems":
			fmt.Fprint(w, `{"items":[{"contentDetails":{"videoId":"v1"}},{"contentDetails":{"videoId":"v2"}},{"contentDetails":{"videoId":"v3"}},{"contentDetails":{"videoId":""}}]}`)
		case "/videos":
			if strings.Contains(r.URL.Query().Get("id"), ",,") || strings.HasSuffix(r.URL.Query().Get("id"), ",") {
				t.Errorf("empty video id sent: %q", r.URL.Query().Get("id"))
			}
			fmt.Fprint(w, `{"items":[
			 {"id":"v1","snippet":{"title":"Public","publishedAt":"2026-10-01T10:00:00Z","liveBroadcastContent":"none"},"statistics":{"viewCount":"10","likeCount":"3"},"contentDetails":{"duration":"PT10M"},"status":{"privacyStatus":"public"}},
			 {"id":"v2","snippet":{"title":"Unlisted","publishedAt":"2026-10-01T10:00:00Z","liveBroadcastContent":"none"},"statistics":{},"contentDetails":{"duration":"PT10M"},"status":{"privacyStatus":"unlisted"}},
			 {"id":"v3","snippet":{"title":"Soon","publishedAt":"2026-10-01T10:00:00Z","liveBroadcastContent":"upcoming"},"statistics":{},"contentDetails":{"duration":"P0D"},"status":{"privacyStatus":"public"}}
			]}`)
		default:
			t.Errorf("unexpected request %s", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	return newTestYouTubeClient(srv)
}

func TestSyncInstagramUpsertsAndKeepsInsights(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	saveAnalyticsPost(t, app, "instagram", "acct", "m1", map[string]any{"metrics": map[string]int{"views": 100, "reach": 90, "likes": 1}})
	client := newIGTestServer(t, fmt.Sprintf(igTestMedia, "m1", "Hello", 5), func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	})

	result, err := SyncInstagram(context.Background(), app, client, conn)
	if err != nil {
		t.Fatal(err)
	}
	if !result.InsightsPending || result.Upserted != 1 || result.Platform != "instagram" {
		t.Fatalf("unexpected result: %+v", result)
	}
	post, err := findAnalyticsPost(app, "instagram", "m1")
	if err != nil {
		t.Fatal(err)
	}
	if got, want := postMetrics(t, post), map[string]int{"views": 100, "reach": 90, "likes": 5, "comments": 2}; !reflect.DeepEqual(got, want) {
		t.Fatalf("metrics = %v, want %v", got, want)
	}
}

func TestSyncInstagramRateLimitStopsInsights(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	conn.Set("last_sync_error", "old error")
	if err := app.Save(conn); err != nil {
		t.Fatal(err)
	}
	calls := 0
	media := fmt.Sprintf(igTestMedia, "m1", "a", 1) + "," + fmt.Sprintf(igTestMedia, "m2", "b", 1)
	client := newIGTestServer(t, media, func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.WriteHeader(http.StatusTooManyRequests)
	})

	result, err := SyncInstagram(context.Background(), app, client, conn)
	if err != nil {
		t.Fatal(err)
	}
	if calls != 1 || !result.InsightsPending || result.Error != "" {
		t.Fatalf("calls = %d, result = %+v", calls, result)
	}
	if got := reloadRecord(t, app, conn).GetString("last_sync_error"); got != "" {
		t.Fatalf("last_sync_error = %q, want empty", got)
	}
}

func TestSyncInstagramRefreshFailure(t *testing.T) {
	for _, tc := range []struct {
		name          string
		expiresIn     time.Duration
		wantReconnect bool
	}{
		{"expired token", -time.Hour, true},
		{"3 days left", 3 * 24 * time.Hour, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := newAnalyticsTestApp(t)
			conn := saveIGConnection(t, app, tc.expiresIn)
			listed := false
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/refresh_access_token":
					w.WriteHeader(http.StatusInternalServerError)
				case "/v26.0/acct/media":
					listed = true
					fmt.Fprintf(w, `{"data":[%s]}`, fmt.Sprintf(igTestMedia, "m1", "Hello", 5))
				default:
					fmt.Fprint(w, `{"data":[]}`)
				}
			}))
			defer srv.Close()

			_, err := SyncInstagram(context.Background(), app, newTestInstagramClient(srv), conn)
			stored := reloadRecord(t, app, conn)
			if stored.GetBool("reconnect_required") != tc.wantReconnect || stored.GetString("last_sync_error") == "" {
				t.Fatalf("reconnect_required = %v, last_sync_error = %q", stored.GetBool("reconnect_required"), stored.GetString("last_sync_error"))
			}
			if tc.wantReconnect {
				if !errors.Is(err, ErrReconnectRequired) || listed {
					t.Fatalf("want a stop with ErrReconnectRequired, got err = %v, listed = %v", err, listed)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if _, err := findAnalyticsPost(app, "instagram", "m1"); err != nil {
				t.Fatalf("the sync must go on with the current token: %v", err)
			}
		})
	}
}

func TestSyncInstagramTruncatesLongError(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		fmt.Fprintf(w, `{"error":{"message":"%s"}}`, strings.Repeat("x", 3000))
	}))
	defer srv.Close()

	if _, err := SyncInstagram(context.Background(), app, newTestInstagramClient(srv), conn); err == nil {
		t.Fatal("want an error")
	}
	if got := len([]rune(reloadRecord(t, app, conn).GetString("last_sync_error"))); got != 2000 {
		t.Fatalf("last_sync_error has %d characters, want 2000", got)
	}
}

func TestSyncInstagramInsightsOrder(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	saveAnalyticsPost(t, app, "instagram", "acct", "recent", map[string]any{"insights_synced_at": time.Now().Add(-24 * time.Hour)})
	saveAnalyticsPost(t, app, "instagram", "acct", "old", map[string]any{"insights_synced_at": time.Now().Add(-48 * time.Hour)})
	saveAnalyticsPost(t, app, "instagram", "acct", "never", nil)
	var mu sync.Mutex
	var order []string
	media := strings.Join([]string{
		fmt.Sprintf(igTestMedia, "recent", "a", 1), fmt.Sprintf(igTestMedia, "old", "b", 1), fmt.Sprintf(igTestMedia, "never", "c", 1),
	}, ",")
	client := newIGTestServer(t, media, func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		order = append(order, strings.Split(r.URL.Path, "/")[2])
		mu.Unlock()
		fmt.Fprint(w, `{"data":[{"name":"reach","values":[{"value":7}]}]}`)
	})

	result, err := SyncInstagram(context.Background(), app, client, conn)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"never", "old", "recent"}; !reflect.DeepEqual(order, want) {
		t.Fatalf("insights order = %v, want %v", order, want)
	}
	if result.InsightsFetched != 3 || result.InsightsPending {
		t.Fatalf("unexpected result: %+v", result)
	}
	post, _ := findAnalyticsPost(app, "instagram", "never")
	if post.GetDateTime("insights_synced_at").IsZero() || postMetrics(t, post)["reach"] != 7 {
		t.Fatalf("insights not stored: %v", post.Get("metrics"))
	}
}

func TestSyncInstagramDeletesMissingPosts(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	saveAnalyticsPost(t, app, "instagram", "acct", "gone", nil)
	saveAnalyticsPost(t, app, "youtube", "acct", "other-platform", nil)
	client := newIGTestServer(t, fmt.Sprintf(igTestMedia, "m1", "Hello", 5), func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"data":[]}`)
	})

	result, err := SyncInstagram(context.Background(), app, client, conn)
	if err != nil {
		t.Fatal(err)
	}
	if result.Deleted != 1 {
		t.Fatalf("Deleted = %d, want 1", result.Deleted)
	}
	if _, err := findAnalyticsPost(app, "instagram", "gone"); err == nil {
		t.Fatal("missing post must be deleted")
	}
	if _, err := findAnalyticsPost(app, "youtube", "other-platform"); err != nil {
		t.Fatalf("post of another platform must stay: %v", err)
	}
}

func TestSyncInstagramPartialListingWritesNothing(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	old := saveAnalyticsPost(t, app, "instagram", "acct", "old", map[string]any{"metrics": map[string]int{"likes": 1}})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("page") == "2" {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		fmt.Fprintf(w, `{"data":[%s,%s],"paging":{"next":"http://%s/v26.0/acct/media?page=2"}}`,
			fmt.Sprintf(igTestMedia, "m1", "New", 5), fmt.Sprintf(igTestMedia, "old", "Old", 9), r.Host)
	}))
	defer srv.Close()

	if _, err := SyncInstagram(context.Background(), app, newTestInstagramClient(srv), conn); err == nil {
		t.Fatal("want an error for a failed page")
	}
	if _, err := findAnalyticsPost(app, "instagram", "m1"); err == nil {
		t.Fatal("no post may be created from a partial listing")
	}
	stored := reloadRecord(t, app, old)
	if postMetrics(t, stored)["likes"] != 1 || stored.GetString("updated") != old.GetString("updated") {
		t.Fatal("no post may be updated from a partial listing")
	}
	if reloadRecord(t, app, conn).GetString("last_sync_error") == "" {
		t.Fatal("last_sync_error must be set")
	}
}

func TestSyncInstagramNoCaptionStillListed(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	client := newIGTestServer(t, fmt.Sprintf(igTestMedia, "m1", "", 5), func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"data":[]}`)
	})

	if _, err := SyncInstagram(context.Background(), app, client, conn); err != nil {
		t.Fatal(err)
	}
	post, err := findAnalyticsPost(app, "instagram", "m1")
	if err != nil {
		t.Fatal(err)
	}
	if post.GetString("title") != "" {
		t.Fatalf("title = %q, want empty", post.GetString("title"))
	}
}

func TestSyncInstagramRefreshesTokenNearExpiry(t *testing.T) {
	for _, tc := range []struct {
		name        string
		expiresIn   time.Duration
		wantRefresh bool
	}{
		{"3 days left", 3 * 24 * time.Hour, true},
		{"30 days left", 30 * 24 * time.Hour, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := newAnalyticsTestApp(t)
			conn := saveIGConnection(t, app, tc.expiresIn)
			refreshes := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/refresh_access_token":
					refreshes++
					fmt.Fprint(w, `{"access_token":"NEW","expires_in":5184000}`)
				case "/v26.0/acct/media":
					fmt.Fprint(w, `{"data":[]}`)
				}
			}))
			defer srv.Close()

			if _, err := SyncInstagram(context.Background(), app, newTestInstagramClient(srv), conn); err != nil {
				t.Fatal(err)
			}
			stored := reloadRecord(t, app, conn)
			if !tc.wantRefresh {
				if refreshes != 0 || stored.GetString("access_token") != "TOKEN" {
					t.Fatalf("refreshes = %d, token = %q", refreshes, stored.GetString("access_token"))
				}
				return
			}
			expires := stored.GetDateTime("token_expires_at").Time()
			if refreshes != 1 || stored.GetString("access_token") != "NEW" || time.Until(expires) < 59*24*time.Hour {
				t.Fatalf("refreshes = %d, token = %q, expires = %s", refreshes, stored.GetString("access_token"), expires)
			}
		})
	}
}

func TestSyncYouTubeFiltersAndDeletes(t *testing.T) {
	t.Setenv("GMAIL_CLIENT_ID", "id")
	t.Setenv("GMAIL_CLIENT_SECRET", "secret")
	app := newAnalyticsTestApp(t)
	conn := saveYTConnection(t, app)
	saveAnalyticsPost(t, app, "youtube", "chan", "gone", nil)

	result, err := SyncYouTube(context.Background(), app, newYTTestServer(t), conn)
	if err != nil {
		t.Fatal(err)
	}
	if result.Upserted != 1 || result.Deleted != 1 {
		t.Fatalf("unexpected result: %+v", result)
	}
	posts, err := app.FindRecordsByFilter("analytics_posts", "platform = 'youtube'", "", 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(posts) != 1 || posts[0].GetString("external_id") != "v1" {
		t.Fatalf("want only v1 stored, got %d posts", len(posts))
	}
	if got, want := postMetrics(t, posts[0]), map[string]int{"views": 10, "likes": 3}; !reflect.DeepEqual(got, want) {
		t.Fatalf("metrics = %v, want %v", got, want)
	}
}

func TestSyncYouTubeInvalidGrant(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveYTConnection(t, app)
	old := saveAnalyticsPost(t, app, "youtube", "chan", "old", nil)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		fmt.Fprint(w, `{"error":"invalid_grant"}`)
	}))
	defer srv.Close()

	if _, err := SyncYouTube(context.Background(), app, newTestYouTubeClient(srv), conn); !errors.Is(err, ErrReconnectRequired) {
		t.Fatalf("want ErrReconnectRequired, got %v", err)
	}
	if !reloadRecord(t, app, conn).GetBool("reconnect_required") {
		t.Fatal("reconnect_required must be true")
	}
	if reloadRecord(t, app, old).GetString("updated") != old.GetString("updated") {
		t.Fatal("posts must stay untouched")
	}
}

func TestRunAnalyticsSyncOnePlatformFailureDoesNotStopOther(t *testing.T) {
	app := newAnalyticsTestApp(t)
	saveIGConnection(t, app, 30*24*time.Hour)
	saveYTConnection(t, app)
	igSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer igSrv.Close()

	results, err := RunAnalyticsSync(context.Background(), app, AnalyticsClients{
		Instagram: newTestInstagramClient(igSrv), YouTube: newYTTestServer(t),
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 2 {
		t.Fatalf("want 2 results, got %+v", results)
	}
	for _, r := range results {
		if (r.Platform == "instagram") != (r.Error != "") {
			t.Fatalf("unexpected result: %+v", r)
		}
	}
	if _, err := findAnalyticsPost(app, "youtube", "v1"); err != nil {
		t.Fatalf("youtube post must be stored: %v", err)
	}
}

func TestStartAnalyticsSyncRejectsConcurrentRun(t *testing.T) {
	app := newAnalyticsTestApp(t)
	saveIGConnection(t, app, 30*24*time.Hour)
	entered, release := make(chan struct{}), make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(entered)
		<-release
		fmt.Fprint(w, `{"data":[]}`)
	}))
	defer srv.Close()
	clients := AnalyticsClients{Instagram: newTestInstagramClient(srv), YouTube: newTestYouTubeClient(srv)}

	if err := StartAnalyticsSync(app, clients); err != nil {
		t.Fatal(err)
	}
	<-entered
	if err := StartAnalyticsSync(app, clients); !errors.Is(err, ErrAnalyticsSyncRunning) {
		t.Fatalf("want ErrAnalyticsSyncRunning, got %v", err)
	}
	if !AnalyticsSyncRunning() {
		t.Fatal("AnalyticsSyncRunning must be true during a run")
	}
	close(release)
	for deadline := time.Now().Add(5 * time.Second); AnalyticsSyncRunning(); {
		if time.Now().After(deadline) {
			t.Fatal("the run did not finish")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestPurgeOtherAccountPosts(t *testing.T) {
	app := newAnalyticsTestApp(t)
	saveAnalyticsPost(t, app, "instagram", "A", "a1", nil)
	saveAnalyticsPost(t, app, "instagram", "B", "b1", nil)
	saveAnalyticsPost(t, app, "youtube", "A", "y1", nil)

	if err := PurgeOtherAccountPosts(app, "instagram", "B"); err != nil {
		t.Fatal(err)
	}
	if _, err := findAnalyticsPost(app, "instagram", "a1"); err == nil {
		t.Fatal("post of account A must be purged")
	}
	for _, p := range [][2]string{{"instagram", "b1"}, {"youtube", "y1"}} {
		if _, err := findAnalyticsPost(app, p[0], p[1]); err != nil {
			t.Fatalf("%s post %s must stay: %v", p[0], p[1], err)
		}
	}
}

func TestAnalyticsSyncInterval(t *testing.T) {
	for raw, want := range map[string]time.Duration{"": 24 * time.Hour, "0": 0, "6h": 6 * time.Hour, "junk": 24 * time.Hour} {
		t.Setenv("ANALYTICS_SYNC_INTERVAL", raw)
		if got := AnalyticsSyncInterval(); got != want {
			t.Errorf("ANALYTICS_SYNC_INTERVAL=%q: got %s, want %s", raw, got, want)
		}
	}
}

func TestSyncInstagramFailedInsightsRotate(t *testing.T) {
	for _, tc := range []struct {
		name      string
		failAll   bool
		wantError bool
	}{
		{"one call fails", false, false},
		{"every call fails", true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := newAnalyticsTestApp(t)
			conn := saveIGConnection(t, app, 30*24*time.Hour)
			media := fmt.Sprintf(igTestMedia, "bad", "a", 1) + "," + fmt.Sprintf(igTestMedia, "good", "b", 1)
			client := newIGTestServer(t, media, func(w http.ResponseWriter, r *http.Request) {
				if tc.failAll || strings.Contains(r.URL.Path, "/bad/") {
					w.WriteHeader(http.StatusBadRequest)
					fmt.Fprint(w, `{"error":{"message":"unsupported","code":100}}`)
					return
				}
				fmt.Fprint(w, `{"data":[{"name":"reach","values":[{"value":7}]}]}`)
			})

			result, err := SyncInstagram(context.Background(), app, client, conn)
			if err != nil {
				t.Fatal(err)
			}
			if (result.Error != "") != tc.wantError {
				t.Fatalf("result.Error = %q, want error: %v", result.Error, tc.wantError)
			}
			bad, _ := findAnalyticsPost(app, "instagram", "bad")
			if bad.GetDateTime("insights_synced_at").IsZero() {
				t.Fatal("a failed post keeps a zero insights_synced_at, so it stays first in the queue")
			}
			if _, ok := postMetrics(t, bad)["reach"]; ok {
				t.Fatal("a failed insights call wrote a reach value")
			}
		})
	}
}

func TestStopAnalyticsSyncCancelsRun(t *testing.T) {
	app := newAnalyticsTestApp(t)
	saveIGConnection(t, app, 30*24*time.Hour)
	yt := saveYTConnection(t, app)
	entered := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(entered)
		<-r.Context().Done()
	}))
	defer srv.Close()

	if err := StartAnalyticsSync(app, AnalyticsClients{Instagram: newTestInstagramClient(srv), YouTube: newTestYouTubeClient(srv)}); err != nil {
		t.Fatal(err)
	}
	<-entered
	if !StopAnalyticsSync(5 * time.Second) {
		t.Fatal("the sync did not stop")
	}
	if AnalyticsSyncRunning() {
		t.Fatal("AnalyticsSyncRunning must be false after a stop")
	}
	if got := reloadRecord(t, app, yt).GetString("last_sync_error"); got != "" {
		t.Fatalf("a stopped run must not touch the platform it had not reached, got error %q", got)
	}
}

func TestSyncInstagramReconnectDuringInsights(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	calls := 0
	media := fmt.Sprintf(igTestMedia, "m1", "a", 1) + "," + fmt.Sprintf(igTestMedia, "m2", "b", 1)
	client := newIGTestServer(t, media, func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.WriteHeader(http.StatusBadRequest)
		fmt.Fprint(w, `{"error":{"message":"Session has been invalidated","code":190}}`)
	})

	if _, err := SyncInstagram(context.Background(), app, client, conn); !errors.Is(err, ErrReconnectRequired) {
		t.Fatalf("want ErrReconnectRequired, got %v", err)
	}
	if calls != 1 {
		t.Fatalf("insights calls = %d, want 1", calls)
	}
	if !reloadRecord(t, app, conn).GetBool("reconnect_required") {
		t.Fatal("reconnect_required must be true")
	}
	for _, id := range []string{"m1", "m2"} {
		post, err := findAnalyticsPost(app, "instagram", id)
		if err != nil {
			t.Fatal(err)
		}
		if !post.GetDateTime("insights_synced_at").IsZero() {
			t.Fatalf("post %s must not be marked as fetched", id)
		}
	}
}

func TestSyncInstagramInsightsRecentFirst(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	recentAt := time.Now().Add(-48 * time.Hour).UTC().Format("2006-01-02T15:04:05-0700")
	media := fmt.Sprintf(igTestMedia, "old", "a", 1) + "," +
		fmt.Sprintf(`{"id":"new","caption":"b","media_type":"IMAGE","permalink":"https://ig/p","timestamp":"%s","like_count":1}`, recentAt)
	// The recent post was fetched more recently, so the old order would refresh the old post first.
	saveAnalyticsPost(t, app, "instagram", "acct", "new", map[string]any{"insights_synced_at": time.Now().Add(-time.Hour)})
	var fetched []string
	client := newIGTestServer(t, media, func(w http.ResponseWriter, r *http.Request) {
		if len(fetched) == 1 {
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		fetched = append(fetched, strings.Split(r.URL.Path, "/")[2])
		fmt.Fprint(w, `{"data":[{"name":"reach","values":[{"value":5}]}]}`)
	})

	if _, err := SyncInstagram(context.Background(), app, client, conn); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(fetched, []string{"new"}) {
		t.Fatalf("fetched %v, want the recent post first", fetched)
	}
}

func TestAnalyticsSyncDue(t *testing.T) {
	app := newAnalyticsTestApp(t)
	if analyticsSyncDue(app, time.Hour) {
		t.Fatal("no connections: nothing is due")
	}
	ig := saveIGConnection(t, app, 30*24*time.Hour)
	if !analyticsSyncDue(app, time.Hour) {
		t.Fatal("a connection that never synced is due")
	}
	ig.Set("last_synced_at", time.Now().Add(-30*time.Minute))
	if err := app.Save(ig); err != nil {
		t.Fatal(err)
	}
	if analyticsSyncDue(app, time.Hour) {
		t.Fatal("a sync 30 minutes ago is not due within an hour")
	}
	if !analyticsSyncDue(app, 10*time.Minute) {
		t.Fatal("a sync 30 minutes ago is due after 10 minutes")
	}
	ig.Set("reconnect_required", true)
	if err := app.Save(ig); err != nil {
		t.Fatal(err)
	}
	if analyticsSyncDue(app, 0) {
		t.Fatal("a connection that needs a reconnect is never due")
	}
}

// cancelAfterBody cancels the sync context once a response body has been read to the end,
// so the call itself succeeds but the run is stopped before the next step.
type cancelAfterBody struct {
	io.ReadCloser
	cancel context.CancelFunc
}

func (b cancelAfterBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	if err == io.EOF {
		b.cancel()
	}
	return n, err
}

type cancelAfterInsights struct {
	base   http.RoundTripper
	cancel context.CancelFunc
}

func (t cancelAfterInsights) RoundTrip(r *http.Request) (*http.Response, error) {
	resp, err := t.base.RoundTrip(r)
	if err == nil && strings.HasSuffix(r.URL.Path, "/insights") {
		resp.Body = cancelAfterBody{resp.Body, t.cancel}
	}
	return resp, err
}

func TestSyncInstagramStopAfterGoodInsightsCall(t *testing.T) {
	app := newAnalyticsTestApp(t)
	conn := saveIGConnection(t, app, 30*24*time.Hour)
	conn.Set("last_sync_error", "previous error")
	if err := app.Save(conn); err != nil {
		t.Fatal(err)
	}
	calls := 0
	media := fmt.Sprintf(igTestMedia, "m1", "a", 1) + "," + fmt.Sprintf(igTestMedia, "m2", "b", 1)
	client := newIGTestServer(t, media, func(w http.ResponseWriter, r *http.Request) {
		calls++
		fmt.Fprint(w, `{"data":[{"name":"reach","values":[{"value":5}]}]}`)
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	client.HTTP.Transport = cancelAfterInsights{base: client.HTTP.Transport, cancel: cancel}

	if _, err := SyncInstagram(ctx, app, client, conn); !errors.Is(err, context.Canceled) {
		t.Fatalf("want context.Canceled, got %v", err)
	}
	if calls != 1 {
		t.Fatalf("insights calls = %d, want 1", calls)
	}
	fresh := reloadRecord(t, app, conn)
	if fresh.GetString("last_sync_error") != "previous error" || fresh.GetBool("reconnect_required") {
		t.Fatalf("a stopped run must leave the connection status alone: %v", fresh.PublicExport())
	}
}
