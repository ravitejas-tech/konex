package services

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"maps"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

const (
	defaultAnalyticsSyncInterval = 24 * time.Hour
	instagramRefreshWindow       = 7 * 24 * time.Hour
	instagramRecentWindow        = 30 * 24 * time.Hour
	// maxAnalyticsSyncErrorRunes matches the Max of analytics_connections.last_sync_error in the migration.
	maxAnalyticsSyncErrorRunes = 2000
)

// ErrAnalyticsSyncRunning is returned when a sync is asked for while another one runs.
var ErrAnalyticsSyncRunning = errors.New("an analytics sync is already running")

type AnalyticsClients struct {
	Instagram *InstagramClient
	YouTube   *YouTubeClient
}

// PlatformSyncResult counts what one sync of one platform changed.
type PlatformSyncResult struct {
	Platform        string `json:"platform"`
	Upserted        int    `json:"upserted"`
	Deleted         int    `json:"deleted"`
	InsightsFetched int    `json:"insights_fetched"`
	InsightsPending bool   `json:"insights_pending"`
	Error           string `json:"error"`
}

var analyticsSyncState struct {
	mu      sync.Mutex
	running bool
	cancel  context.CancelFunc
	done    chan struct{}
}

// AnalyticsSyncInterval reads ANALYTICS_SYNC_INTERVAL (a Go duration, "0" turns the schedule off).
func AnalyticsSyncInterval() time.Duration {
	raw := strings.TrimSpace(os.Getenv("ANALYTICS_SYNC_INTERVAL"))
	if raw == "" {
		return defaultAnalyticsSyncInterval
	}
	interval, err := time.ParseDuration(raw)
	if err != nil {
		log.Printf("invalid ANALYTICS_SYNC_INTERVAL %q, using %s", raw, defaultAnalyticsSyncInterval)
		return defaultAnalyticsSyncInterval
	}
	return interval
}

// RegisterAnalyticsSync schedules the analytics sync of every connected platform.
func RegisterAnalyticsSync(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		if interval := AnalyticsSyncInterval(); interval > 0 {
			go runAnalyticsScheduler(e.App, interval, AnalyticsClients{Instagram: NewInstagramClient(), YouTube: NewYouTubeClient()})
		}
		return e.Next()
	})
}

func runAnalyticsScheduler(app core.App, interval time.Duration, clients AnalyticsClients) {
	// An hourly check lets a restart skip a sync that ran recently without pushing the next one a full interval out.
	tick := min(interval, time.Hour)
	ticker := time.NewTicker(tick)
	defer ticker.Stop()
	for {
		if analyticsSyncDue(app, interval-tick) {
			if _, err := RunAnalyticsSync(context.Background(), app, clients); err != nil && !errors.Is(err, ErrAnalyticsSyncRunning) {
				log.Printf("analytics sync failed: %v", err)
			}
		}
		<-ticker.C
	}
}

// analyticsSyncDue reports whether no working connection has synced within maxAge.
func analyticsSyncDue(app core.App, maxAge time.Duration) bool {
	conns, err := app.FindRecordsByFilter("analytics_connections",
		"account_id != '' && reconnect_required = false", "-last_synced_at", 1, 0)
	if err != nil {
		log.Printf("check the analytics sync schedule: %v", err)
		return true
	}
	return len(conns) > 0 && time.Since(conns[0].GetDateTime("last_synced_at").Time()) >= maxAge
}

func AnalyticsSyncRunning() bool {
	analyticsSyncState.mu.Lock()
	defer analyticsSyncState.mu.Unlock()
	return analyticsSyncState.running
}

// beginAnalyticsSync takes the sync lock and returns the context the run must use, so StopAnalyticsSync can cancel it.
func beginAnalyticsSync(parent context.Context) (context.Context, bool) {
	s := &analyticsSyncState
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.running {
		return nil, false
	}
	ctx, cancel := context.WithCancel(parent)
	s.running, s.cancel, s.done = true, cancel, make(chan struct{})
	return ctx, true
}

func endAnalyticsSync() {
	s := &analyticsSyncState
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cancel()
	close(s.done)
	s.running, s.cancel, s.done = false, nil, nil
}

// StopAnalyticsSync cancels a running sync and waits up to timeout for it to end.
// It returns false when the sync still runs after timeout.
func StopAnalyticsSync(timeout time.Duration) bool {
	s := &analyticsSyncState
	s.mu.Lock()
	if !s.running {
		s.mu.Unlock()
		return true
	}
	s.cancel()
	done := s.done
	s.mu.Unlock()
	select {
	case <-done:
		return true
	case <-time.After(timeout):
		return false
	}
}

// RunAnalyticsSync syncs every connected platform, one after the other.
func RunAnalyticsSync(ctx context.Context, app core.App, clients AnalyticsClients) ([]PlatformSyncResult, error) {
	runCtx, ok := beginAnalyticsSync(ctx)
	if !ok {
		return nil, ErrAnalyticsSyncRunning
	}
	defer endAnalyticsSync()
	return syncAnalyticsConnections(runCtx, app, clients)
}

// StartAnalyticsSync starts a sync in the background and returns at once.
func StartAnalyticsSync(app core.App, clients AnalyticsClients) error {
	return StartAnalyticsSyncAfter(app, clients, func() error { return nil })
}

// StartAnalyticsSyncAfter runs prepare under the sync lock, then starts a sync.
// A running sync saves its own copy of each connection, so a connection change must never run beside it.
func StartAnalyticsSyncAfter(app core.App, clients AnalyticsClients, prepare func() error) error {
	runCtx, ok := beginAnalyticsSync(context.Background())
	if !ok {
		return ErrAnalyticsSyncRunning
	}
	if err := prepare(); err != nil {
		endAnalyticsSync()
		return err
	}
	go func() {
		defer endAnalyticsSync()
		if _, err := syncAnalyticsConnections(runCtx, app, clients); err != nil {
			log.Printf("analytics sync failed: %v", err)
		}
	}()
	return nil
}

// syncAnalyticsConnections keeps going after a platform fails, so one platform never blocks the other.
func syncAnalyticsConnections(ctx context.Context, app core.App, clients AnalyticsClients) ([]PlatformSyncResult, error) {
	conns, err := app.FindRecordsByFilter("analytics_connections", "account_id != ''", "platform", 0, 0)
	if err != nil {
		return nil, fmt.Errorf("list analytics connections: %w", err)
	}
	results := []PlatformSyncResult{}
	for _, conn := range conns {
		if ctx.Err() != nil {
			// A stopped run leaves the platforms it has not reached untouched.
			break
		}
		var result PlatformSyncResult
		switch conn.GetString("platform") {
		case "instagram":
			result, err = SyncInstagram(ctx, app, clients.Instagram, conn)
		case "youtube":
			result, err = SyncYouTube(ctx, app, clients.YouTube, conn)
		default:
			continue
		}
		if err != nil {
			log.Printf("%s analytics sync failed: %v", result.Platform, err)
		}
		results = append(results, result)
	}
	return results, nil
}

// SyncInstagram stores every media item of the connected account and then fetches insights,
// least recently fetched first, until Instagram rate-limits the calls.
func SyncInstagram(ctx context.Context, app core.App, c *InstagramClient, conn *core.Record) (PlatformSyncResult, error) {
	result := PlatformSyncResult{Platform: "instagram"}
	token := conn.GetString("access_token")
	syncErr := ""
	expiresAt := conn.GetDateTime("token_expires_at").Time()
	if time.Until(expiresAt) < instagramRefreshWindow {
		newToken, expiresIn, err := c.RefreshToken(ctx, token)
		switch {
		case err != nil && !expiresAt.After(time.Now()):
			return failAnalyticsSync(app, conn, result, fmt.Errorf("%w: %v", ErrReconnectRequired, err))
		case err != nil:
			// The stored token still works, so the sync goes on and the next run retries the refresh.
			syncErr = fmt.Sprintf("refresh instagram token: %v", err)
		default:
			token = newToken
			conn.Set("access_token", token)
			conn.Set("token_expires_at", time.Now().Add(expiresIn))
			if err := app.Save(conn); err != nil {
				return failAnalyticsSync(app, conn, result, fmt.Errorf("save refreshed instagram token: %w", err))
			}
		}
	}

	accountID := conn.GetString("account_id")
	media, err := c.AllMedia(ctx, accountID, token)
	if err != nil {
		return failAnalyticsSync(app, conn, result, err)
	}
	listed := map[string]bool{}
	for _, m := range media {
		listed[m.ID] = true
		p := MapInstagramMedia(m)
		saved, err := upsertAnalyticsPost(app, accountID, p, func(stored map[string]int) map[string]int {
			// Insight keys come from a separate call, so the listing only replaces the counts it carries.
			delete(stored, "likes")
			delete(stored, "comments")
			maps.Copy(stored, p.Metrics)
			return stored
		})
		if err != nil {
			return failAnalyticsSync(app, conn, result, err)
		}
		if saved {
			result.Upserted++
		}
	}
	if result.Deleted, err = deleteUnlistedAnalyticsPosts(app, "instagram", accountID, listed); err != nil {
		return failAnalyticsSync(app, conn, result, err)
	}

	posts, err := app.FindRecordsByFilter("analytics_posts", "platform = 'instagram' && account_id = {:account}",
		"insights_synced_at", 0, 0, dbx.Params{"account": accountID})
	if err != nil {
		return failAnalyticsSync(app, conn, result, fmt.Errorf("list instagram posts: %w", err))
	}
	// Recent posts still change, so they refresh first on every run; older posts share what is left of the rate limit.
	recentSince := time.Now().Add(-instagramRecentWindow)
	slices.SortStableFunc(posts, func(a, b *core.Record) int {
		aRecent := a.GetDateTime("posted_at").Time().After(recentSince)
		bRecent := b.GetDateTime("posted_at").Time().After(recentSince)
		switch {
		case aRecent && !bRecent:
			return -1
		case bRecent && !aRecent:
			return 1
		}
		return 0
	})
	insightsErr := ""
	for _, post := range posts {
		insights, err := c.Insights(ctx, post.GetString("external_id"), token)
		if errors.Is(err, ErrRateLimited) {
			// InsightsPending reports the rate limit, so it is not a sync error.
			result.InsightsPending = true
			break
		}
		// A stopped run or a rejected token would only mark the rest of the queue as fetched with no data.
		// The stop is checked first: it can arrive after a call succeeded, when err is nil.
		if ctx.Err() != nil {
			return failAnalyticsSync(app, conn, result, ctx.Err())
		}
		if errors.Is(err, ErrReconnectRequired) {
			return failAnalyticsSync(app, conn, result, err)
		}
		if err != nil {
			// The post moves to the back of the queue and keeps its last good values.
			insightsErr = err.Error()
			post.Set("insights_synced_at", time.Now())
			if err := app.Save(post); err != nil {
				return failAnalyticsSync(app, conn, result, fmt.Errorf("save insights of post %s: %w", post.GetString("external_id"), err))
			}
			continue
		}
		metrics := storedAnalyticsMetrics(post)
		maps.Copy(metrics, insights)
		post.Set("metrics", metrics)
		post.Set("insights_synced_at", time.Now())
		if err := app.Save(post); err != nil {
			return failAnalyticsSync(app, conn, result, fmt.Errorf("save insights of post %s: %w", post.GetString("external_id"), err))
		}
		result.InsightsFetched++
	}
	// Some posts never return insights (for example, posts older than the business account), so only a total failure is an error.
	if insightsErr != "" && result.InsightsFetched == 0 && syncErr == "" {
		syncErr = insightsErr
	}
	result.Error = syncErr
	return result, finishAnalyticsSync(app, conn, syncErr)
}

// SyncYouTube stores every public, finished upload of the connected channel.
func SyncYouTube(ctx context.Context, app core.App, c *YouTubeClient, conn *core.Record) (PlatformSyncResult, error) {
	result := PlatformSyncResult{Platform: "youtube"}
	token, err := c.AccessToken(ctx, os.Getenv("GMAIL_CLIENT_ID"), os.Getenv("GMAIL_CLIENT_SECRET"), conn.GetString("refresh_token"))
	if err != nil {
		return failAnalyticsSync(app, conn, result, err)
	}
	ids, err := c.AllUploadIDs(ctx, token, conn.GetString("uploads_playlist_id"))
	if err != nil {
		return failAnalyticsSync(app, conn, result, err)
	}
	videos, err := c.Videos(ctx, token, slices.DeleteFunc(ids, func(id string) bool { return id == "" }))
	if err != nil {
		return failAnalyticsSync(app, conn, result, err)
	}

	accountID := conn.GetString("account_id")
	kept := map[string]bool{}
	for _, v := range videos {
		p, ok := MapYouTubeVideo(v)
		if !ok {
			continue
		}
		kept[p.ExternalID] = true
		saved, err := upsertAnalyticsPost(app, accountID, p, func(map[string]int) map[string]int { return p.Metrics })
		if err != nil {
			return failAnalyticsSync(app, conn, result, err)
		}
		if saved {
			result.Upserted++
		}
	}
	if result.Deleted, err = deleteUnlistedAnalyticsPosts(app, "youtube", accountID, kept); err != nil {
		return failAnalyticsSync(app, conn, result, err)
	}
	return result, finishAnalyticsSync(app, conn, "")
}

// PurgeOtherAccountPosts deletes the platform's posts that belong to any account but accountID.
func PurgeOtherAccountPosts(app core.App, platform, accountID string) error {
	posts, err := app.FindRecordsByFilter("analytics_posts", "platform = {:platform} && account_id != {:account}",
		"", 0, 0, dbx.Params{"platform": platform, "account": accountID})
	if err != nil {
		return fmt.Errorf("list %s posts of other accounts: %w", platform, err)
	}
	for _, post := range posts {
		if err := app.Delete(post); err != nil {
			return fmt.Errorf("delete %s post %s: %w", platform, post.GetString("external_id"), err)
		}
	}
	return nil
}

// upsertAnalyticsPost saves p by (platform, external_id). It returns false for a post it skips.
// mergeMetrics receives the stored metrics and returns the metrics to save.
func upsertAnalyticsPost(app core.App, accountID string, p AnalyticsPost, mergeMetrics func(stored map[string]int) map[string]int) (bool, error) {
	if p.PostedAt.IsZero() {
		log.Printf("skip %s post %s: it has no valid publish date", p.Platform, p.ExternalID)
		return false, nil
	}
	record, err := app.FindFirstRecordByFilter("analytics_posts", "platform = {:platform} && external_id = {:id}",
		dbx.Params{"platform": p.Platform, "id": p.ExternalID})
	if errors.Is(err, sql.ErrNoRows) {
		collection, findErr := app.FindCollectionByNameOrId("analytics_posts")
		if findErr != nil {
			return false, findErr
		}
		record = core.NewRecord(collection)
		record.Set("platform", p.Platform)
		record.Set("external_id", p.ExternalID)
	} else if err != nil {
		return false, fmt.Errorf("find %s post %s: %w", p.Platform, p.ExternalID, err)
	}
	record.Set("account_id", accountID)
	record.Set("content_type", p.ContentType)
	record.Set("title", p.Title)
	record.Set("caption", p.Caption)
	record.Set("permalink", p.Permalink)
	record.Set("thumbnail_url", p.ThumbnailURL)
	record.Set("posted_at", p.PostedAt)
	record.Set("metrics", mergeMetrics(storedAnalyticsMetrics(record)))
	record.Set("synced_at", time.Now())
	if err := app.Save(record); err != nil {
		return false, fmt.Errorf("save %s post %s: %w", p.Platform, p.ExternalID, err)
	}
	return true, nil
}

func deleteUnlistedAnalyticsPosts(app core.App, platform, accountID string, listed map[string]bool) (int, error) {
	posts, err := app.FindRecordsByFilter("analytics_posts", "platform = {:platform} && account_id = {:account}",
		"", 0, 0, dbx.Params{"platform": platform, "account": accountID})
	if err != nil {
		return 0, fmt.Errorf("list %s posts: %w", platform, err)
	}
	deleted := 0
	for _, post := range posts {
		if listed[post.GetString("external_id")] {
			continue
		}
		if err := app.Delete(post); err != nil {
			return deleted, fmt.Errorf("delete %s post %s: %w", platform, post.GetString("external_id"), err)
		}
		deleted++
	}
	return deleted, nil
}

// storedAnalyticsMetrics returns an empty map for a post with no metrics yet.
func storedAnalyticsMetrics(record *core.Record) map[string]int {
	metrics := map[string]int{}
	if err := record.UnmarshalJSONField("metrics", &metrics); err != nil || metrics == nil {
		return map[string]int{}
	}
	return metrics
}

func finishAnalyticsSync(app core.App, conn *core.Record, syncErr string) error {
	conn.Set("last_synced_at", time.Now())
	setAnalyticsSyncError(conn, syncErr)
	if err := app.Save(conn); err != nil {
		return fmt.Errorf("save %s connection: %w", conn.GetString("platform"), err)
	}
	return nil
}

// failAnalyticsSync stores err on the connection. The clients strip tokens from their errors.
func failAnalyticsSync(app core.App, conn *core.Record, result PlatformSyncResult, err error) (PlatformSyncResult, error) {
	result.Error = err.Error()
	if errors.Is(err, context.Canceled) {
		// A stopped run is not a platform failure, and the sync that replaces it writes the real status.
		return result, err
	}
	setAnalyticsSyncError(conn, result.Error)
	if errors.Is(err, ErrReconnectRequired) {
		conn.Set("reconnect_required", true)
	}
	if saveErr := app.Save(conn); saveErr != nil {
		log.Printf("save %s connection: %v", conn.GetString("platform"), saveErr)
	}
	return result, err
}

// setAnalyticsSyncError cuts text to the field's Max, so a long error never blocks the save.
func setAnalyticsSyncError(conn *core.Record, text string) {
	if r := []rune(text); len(r) > maxAnalyticsSyncErrorRunes {
		text = string(r[:maxAnalyticsSyncErrorRunes])
	}
	conn.Set("last_sync_error", text)
}
