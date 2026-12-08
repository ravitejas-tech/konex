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

func TestCalendarPostApproval(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterCalendarApproval(app)

	users, _ := app.FindCollectionByNameOrId("users")
	user := core.NewRecord(users)
	user.SetEmail("approver@example.test")
	user.SetPassword("test-password-12345")
	user.Set("username", "approver")
	user.Set("is_active", true)
	adminRole, _ := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	user.Set("role", adminRole.Id)
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	token, _ := user.NewAuthToken()

	entries, _ := app.FindCollectionByNameOrId("calendar_entries")
	entry := core.NewRecord(entries)
	entry.Set("title", "AI entry")
	entry.Set("content_format", "post")
	entry.Set("status", "in_progress")
	entry.Set("ai_generated", true)
	if err := app.Save(entry); err != nil {
		t.Fatal(err)
	}
	postsCollection, _ := app.FindCollectionByNameOrId("social_posts")
	newPost := func(platform string) *core.Record {
		post := core.NewRecord(postsCollection)
		post.Set("entry", entry.Id)
		post.Set("platform", platform)
		post.Set("copy", "original copy")
		post.Set("status", "in_review")
		if err := app.Save(post); err != nil {
			t.Fatal(err)
		}
		return post
	}
	linkedin, x := newPost("linkedin"), newPost("x")

	router, _ := apis.NewRouter(app)
	if err := app.OnServe().Trigger(&core.ServeEvent{App: app, Router: router}); err != nil {
		t.Fatal(err)
	}
	mux, _ := router.BuildMux()
	call := func(method, path string, body any) *httptest.ResponseRecorder {
		data, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(data))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", token)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}
	status := func(post *core.Record) string {
		fresh, _ := app.FindRecordById("social_posts", post.Id)
		return fresh.GetString("status")
	}

	// Approval state cannot be set by writing the record directly.
	if rec := call(http.MethodPatch, "/api/collections/social_posts/records/"+linkedin.Id, map[string]any{"status": "approved"}); rec.Code == http.StatusOK {
		t.Fatal("status must not be writable through the records API")
	}
	if rec := call(http.MethodPatch, "/api/collections/social_posts/records/"+linkedin.Id, map[string]any{"copy": "edited"}); rec.Code != http.StatusOK {
		t.Fatalf("copy edits are allowed: %d %s", rec.Code, rec.Body)
	}

	// Rejecting needs a reason.
	if rec := call(http.MethodPost, "/api/calendar/posts/review", map[string]any{"post_ids": []string{x.Id}, "action": "reject"}); rec.Code != http.StatusBadRequest {
		t.Fatalf("reject without a note should fail: %d", rec.Code)
	}

	// An AI entry cannot be scheduled while posts await a human.
	entry.Set("status", "scheduled")
	if err := app.Save(entry); err == nil {
		t.Fatal("unapproved AI entry was scheduled")
	}

	// Approving records who did it and when.
	if rec := call(http.MethodPost, "/api/calendar/posts/review", map[string]any{"entry_id": entry.Id, "action": "approve"}); rec.Code != http.StatusOK {
		t.Fatalf("approve: %d %s", rec.Code, rec.Body)
	}
	approved, _ := app.FindRecordById("social_posts", linkedin.Id)
	if approved.GetString("status") != "approved" || approved.GetString("approved_by") != "approver" || approved.GetString("approved_at") == "" {
		t.Fatalf("approval not recorded: %v", approved.PublicExport())
	}
	entry, _ = app.FindRecordById("calendar_entries", entry.Id)
	entry.Set("status", "scheduled")
	if err := app.Save(entry); err != nil {
		t.Fatalf("fully approved AI entry should be schedulable: %v", err)
	}

	// Editing approved text sends it back to review.
	if rec := call(http.MethodPatch, "/api/collections/social_posts/records/"+linkedin.Id, map[string]any{"copy": "changed after approval"}); rec.Code != http.StatusOK {
		t.Fatalf("edit: %d %s", rec.Code, rec.Body)
	}
	reverted, _ := app.FindRecordById("social_posts", linkedin.Id)
	if reverted.GetString("status") != "in_review" || reverted.GetString("approved_by") != "" {
		t.Fatalf("edit should clear the approval, got %s by %q", reverted.GetString("status"), reverted.GetString("approved_by"))
	}
	if status(x) != "approved" {
		t.Fatal("other posts keep their approval")
	}

	// Reject and reopen.
	call(http.MethodPost, "/api/calendar/posts/review", map[string]any{"post_ids": []string{x.Id}, "action": "reject", "note": "too salesy"})
	rejected, _ := app.FindRecordById("social_posts", x.Id)
	if rejected.GetString("status") != "rejected" || rejected.GetString("review_note") != "too salesy" {
		t.Fatalf("rejection not recorded: %v", rejected.PublicExport())
	}
	call(http.MethodPost, "/api/calendar/posts/review", map[string]any{"post_ids": []string{x.Id}, "action": "reopen"})
	if status(x) != "in_review" {
		t.Fatal("reopen should return the post to review")
	}
}
