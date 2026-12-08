package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

func TestPostLifecycle(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterCalendarApproval(app)

	users, _ := app.FindCollectionByNameOrId("users")
	user := core.NewRecord(users)
	user.SetEmail("publisher@example.test")
	user.SetPassword("test-password-12345")
	user.Set("username", "publisher")
	user.Set("is_active", true)
	adminRole, _ := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	user.Set("role", adminRole.Id)
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	token, _ := user.NewAuthToken()

	entries, _ := app.FindCollectionByNameOrId("calendar_entries")
	entry := core.NewRecord(entries)
	entry.Set("title", "Launch")
	entry.Set("content_format", "post")
	entry.Set("status", "in_progress")
	entry.Set("ai_generated", true)
	if err := app.Save(entry); err != nil {
		t.Fatal(err)
	}
	postsCollection, _ := app.FindCollectionByNameOrId("social_posts")
	newPost := func(platform, status, copy string) *core.Record {
		post := core.NewRecord(postsCollection)
		post.Set("entry", entry.Id)
		post.Set("platform", platform)
		post.Set("copy", copy)
		post.Set("status", status)
		if err := app.Save(post); err != nil {
			t.Fatal(err)
		}
		return post
	}
	linkedin := newPost("linkedin", "rejected", "copy")
	empty := newPost("x", "draft", "")

	router, _ := apis.NewRouter(app)
	if err := app.OnServe().Trigger(&core.ServeEvent{App: app, Router: router}); err != nil {
		t.Fatal(err)
	}
	mux, _ := router.BuildMux()
	act := func(post *core.Record, body map[string]any) *httptest.ResponseRecorder {
		body["post_ids"] = []string{post.Id}
		data, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/api/calendar/posts/review", bytes.NewReader(data))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", token)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}
	reload := func(r *core.Record) *core.Record {
		fresh, _ := app.FindRecordById(r.Collection().Name, r.Id)
		return fresh
	}

	// Content -> Approval: a post without copy cannot be submitted.
	if rec := act(empty, map[string]any{"action": "submit"}); rec.Code != http.StatusConflict {
		t.Fatalf("empty post submit should conflict, got %d", rec.Code)
	}
	if rec := act(linkedin, map[string]any{"action": "submit"}); rec.Code != http.StatusOK || reload(linkedin).GetString("status") != "in_review" {
		t.Fatalf("submit: %d %s", rec.Code, rec.Body)
	}
	// Publishing skips approval: not allowed.
	if rec := act(linkedin, map[string]any{"action": "publish"}); rec.Code != http.StatusConflict {
		t.Fatalf("publishing an unapproved post should conflict, got %d", rec.Code)
	}
	act(linkedin, map[string]any{"action": "approve"})

	// Scheduling needs a time.
	if rec := act(linkedin, map[string]any{"action": "schedule"}); rec.Code != http.StatusBadRequest {
		t.Fatalf("schedule without a time should fail, got %d", rec.Code)
	}
	if rec := act(linkedin, map[string]any{"action": "schedule", "scheduled_at": "2026-11-03T09:30:00Z"}); rec.Code != http.StatusOK {
		t.Fatalf("schedule: %d %s", rec.Code, rec.Body)
	}
	if got := reload(linkedin).GetDateTime("scheduled_at").String(); got != "2026-11-03 09:30:00.000Z" {
		t.Fatalf("scheduled_at = %q", got)
	}
	// The entry is not fully scheduled while the X post is still in content.
	if reload(entry).GetString("status") != "in_progress" {
		t.Fatal("entry must not be scheduled while another post is unapproved")
	}

	if rec := act(linkedin, map[string]any{"action": "unschedule"}); rec.Code != http.StatusOK || reload(linkedin).GetString("status") != "approved" {
		t.Fatalf("unschedule: %d", rec.Code)
	}
	if rec := act(linkedin, map[string]any{"action": "publish", "published_url": "javascript:alert(1)"}); rec.Code != http.StatusBadRequest {
		t.Fatalf("non-http live link should be rejected, got %d", rec.Code)
	}
	if rec := act(linkedin, map[string]any{"action": "publish", "published_url": "https://www.linkedin.com/feed/update/1"}); rec.Code != http.StatusOK {
		t.Fatalf("publish: %d %s", rec.Code, rec.Body)
	}
	published := reload(linkedin)
	if published.GetString("status") != "published" || published.GetString("published_by") != "publisher" || published.GetString("published_at") == "" {
		t.Fatalf("publication not recorded: %v", published.PublicExport())
	}

	// Once the last post is live too, the entry follows.
	app.Delete(reload(empty))
	act(linkedin, map[string]any{"action": "reopen"}) // published posts cannot be reopened
	if reload(linkedin).GetString("status") != "published" {
		t.Fatal("a published post must stay published")
	}
	if rec := act(linkedin, map[string]any{"action": "publish"}); rec.Code != http.StatusConflict {
		t.Fatalf("publishing twice should conflict, got %d", rec.Code)
	}
	if err := syncEntryStatus(app, entry.Id); err != nil {
		t.Fatal(err)
	}
	if reload(entry).GetString("status") != "published" {
		t.Fatalf("entry with every post live should be published, got %s", reload(entry).GetString("status"))
	}
}

func TestParsePostGeneration(t *testing.T) {
	result, err := parsePostGeneration("```json\n{\"copy\":\" New copy \",\"visual_brief\":\"render\",\"hashtags\":\"#3d\",\"summary\":\"tightened\"}\n```")
	if err != nil || result.Copy != "New copy" || result.Summary != "tightened" {
		t.Fatalf("got %+v, %v", result, err)
	}
	if _, err := parsePostGeneration(`{"copy":"  "}`); err == nil {
		t.Fatal("empty copy must be rejected")
	}
}
