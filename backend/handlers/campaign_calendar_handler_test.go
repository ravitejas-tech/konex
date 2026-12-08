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

func testCampaign(start, end string) *core.Record {
	collection := core.NewBaseCollection("marketing_campaigns")
	collection.Fields.Add(&core.TextField{Name: "start_date"}, &core.TextField{Name: "end_date"})
	record := core.NewRecord(collection)
	record.Set("start_date", start)
	record.Set("end_date", end)
	return record
}

func TestCleanCalendarEntriesEnforcesApprovedPlan(t *testing.T) {
	channels := []campaignChannel{
		{Platform: "linkedin", Formats: []string{"post", "carousel"}},
		{Platform: "x", Formats: []string{"thread"}},
	}
	entries := []calendarEntryDraft{
		{Title: "Kiosk demo", PublishDate: "2026-11-10", Posts: []calendarPostDraft{
			{Platform: "LinkedIn", Format: "reel", Copy: " Book a consultation. "}, // format not approved
			{Platform: "linkedin", Format: "post", Copy: "duplicate platform"},
			{Platform: "instagram", Format: "post", Copy: "platform not approved"},
			{Platform: "x", Format: "thread", Copy: ""}, // empty copy
		}},
		{Title: "Outside dates", PublishDate: "2027-03-01", Posts: []calendarPostDraft{{Platform: "x", Copy: "late"}}},
		{Title: "No posts left", PublishDate: "2026-11-12", Posts: []calendarPostDraft{{Platform: "instagram", Copy: "x"}}},
		{Title: "Bad date", PublishDate: "next week", Posts: []calendarPostDraft{{Platform: "x", Copy: "x"}}},
	}
	got := cleanCalendarEntries(entries, channels, testCampaign("2026-11-01", "2026-12-31"))
	if len(got) != 1 || got[0].Title != "Kiosk demo" {
		t.Fatalf("want only the first entry, got %+v", got)
	}
	posts := got[0].Posts
	if len(posts) != 1 || posts[0].Platform != "linkedin" || posts[0].Format != "post" || posts[0].Copy != "Book a consultation." {
		t.Fatalf("posts not cleaned: %+v", posts)
	}
}

func TestCleanCalendarEntriesWithoutDateRangeKeepsValidDates(t *testing.T) {
	channels := []campaignChannel{{Platform: "x", Formats: nil}}
	got := cleanCalendarEntries([]calendarEntryDraft{{Title: "t", PublishDate: "2026-05-05", Posts: []calendarPostDraft{{Platform: "x", Copy: "c"}}}}, channels, testCampaign("", ""))
	if len(got) != 1 || got[0].Posts[0].Format != "post" {
		t.Fatalf("got %+v", got)
	}
}

func TestParseCalendarEntriesRejectsEmptyResult(t *testing.T) {
	campaign := testCampaign("2026-11-01", "2026-12-31")
	if _, err := parseCalendarEntries(`{"entries":[]}`, []campaignChannel{{Platform: "x"}}, campaign); err == nil {
		t.Fatal("no entries must be an error")
	}
	if _, err := parseCalendarEntries("nope", nil, campaign); err == nil {
		t.Fatal("invalid JSON must be an error")
	}
	entries, err := parseCalendarEntries("```json\n{\"entries\":[{\"title\":\"a\",\"publish_date\":\"2026-11-02\",\"posts\":[{\"platform\":\"x\",\"copy\":\"c\"}]}]}\n```",
		[]campaignChannel{{Platform: "x"}}, campaign)
	if err != nil || len(entries) != 1 {
		t.Fatalf("got %v, %v", entries, err)
	}
}

func TestSlugify(t *testing.T) {
	if got := slugify(" Retail Kiosk & 3D! "); got != "retail_kiosk_3d" {
		t.Fatalf("got %q", got)
	}
}

func TestCampaignCalendarSaveAndReset(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterCampaignCalendarRoutes(app)

	users, _ := app.FindCollectionByNameOrId("users")
	user := core.NewRecord(users)
	user.SetEmail("calendar-test@example.test")
	user.SetPassword("test-password-12345")
	user.Set("username", "calendar-test")
	user.Set("is_active", true)
	adminRole, err := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	if err != nil {
		t.Fatal(err)
	}
	user.Set("role", adminRole.Id)
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	token, _ := user.NewAuthToken()

	campaigns, _ := app.FindCollectionByNameOrId("marketing_campaigns")
	campaign := core.NewRecord(campaigns)
	campaign.Set("name", "Launch")
	campaign.Set("start_date", "2026-11-01")
	campaign.Set("end_date", "2026-12-31")
	campaign.Set("workflow", map[string]any{"channels": []map[string]any{
		{"platform": "linkedin", "audience": "a", "angle": "b", "formats": []string{"post"}},
		{"platform": "x", "audience": "a", "angle": "b", "formats": []string{"thread"}},
	}})
	if err := app.Save(campaign); err != nil {
		t.Fatal(err)
	}

	router, _ := apis.NewRouter(app)
	if err := app.OnServe().Trigger(&core.ServeEvent{App: app, Router: router}); err != nil {
		t.Fatal(err)
	}
	mux, _ := router.BuildMux()
	post := func(path string, body any) *httptest.ResponseRecorder {
		data, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(data))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", token)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}

	entries := []calendarEntryDraft{{
		Title: "Kiosk demo", PublishDate: "2026-11-10", Phase: "Capture demand", Pillar: "Retail Kiosk", Description: "d",
		Posts: []calendarPostDraft{{Platform: "linkedin", Format: "post", Copy: "li copy"}, {Platform: "x", Format: "thread", Copy: "x copy"}},
	}}
	if rec := post("/api/campaigns/calendar/save", calendarRequest{CampaignID: campaign.Id, Entries: entries}); rec.Code != http.StatusOK {
		t.Fatalf("save: %d %s", rec.Code, rec.Body)
	}
	savedEntries, _ := app.FindAllRecords("calendar_entries")
	savedPosts, _ := app.FindAllRecords("social_posts")
	if len(savedEntries) != 1 || len(savedPosts) != 2 {
		t.Fatalf("want 1 entry and 2 posts, got %d and %d", len(savedEntries), len(savedPosts))
	}
	entry := savedEntries[0]
	if entry.GetString("campaign") != campaign.Id || entry.GetString("platforms") != "linkedin,x" || entry.GetString("content_pillar") != "retail_kiosk" {
		t.Fatalf("entry fields wrong: platforms=%q pillar=%q", entry.GetString("platforms"), entry.GetString("content_pillar"))
	}
	if _, err := app.FindFirstRecordByFilter("calendar_platforms", `slug = "linkedin"`); err != nil {
		t.Fatalf("platform config row missing: %v", err)
	}

	if rec := post("/api/campaigns/calendar/save", calendarRequest{CampaignID: campaign.Id, Entries: entries}); rec.Code != http.StatusConflict {
		t.Fatalf("second save should conflict, got %d", rec.Code)
	}
	if rec := post("/api/campaigns/calendar/reset", calendarRequest{CampaignID: campaign.Id}); rec.Code != http.StatusOK {
		t.Fatalf("reset: %d %s", rec.Code, rec.Body)
	}
	if left, _ := app.FindAllRecords("calendar_entries"); len(left) != 0 {
		t.Fatalf("entries not deleted: %d", len(left))
	}
	if left, _ := app.FindAllRecords("social_posts"); len(left) != 0 {
		t.Fatalf("posts should cascade-delete with their entry: %d", len(left))
	}
	if rec := post("/api/campaigns/calendar/save", calendarRequest{CampaignID: campaign.Id, Entries: entries}); rec.Code != http.StatusOK {
		t.Fatalf("save after reset should work: %d %s", rec.Code, rec.Body)
	}
}
