package handlers

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

func TestParseLearningEntries(t *testing.T) {
	content := "```json\n{\"entries\":[" +
		"{\"title\":\" Kiosk demos convert \",\"category\":\"PROOF\",\"content\":\"Retail leads asked for demos.\"}," +
		"{\"title\":\"Odd\",\"category\":\"made-up\",\"content\":\"Falls back to learned.\"}," +
		"{\"title\":\"\",\"category\":\"learned\",\"content\":\"no title\"}]}\n```"
	entries, err := parseLearningEntries(content)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 2 {
		t.Fatalf("want 2 valid entries, got %d", len(entries))
	}
	if entries[0].Title != "Kiosk demos convert" || entries[0].Category != "proof" {
		t.Errorf("entry not cleaned: %+v", entries[0])
	}
	if entries[1].Category != "learned" {
		t.Errorf("unknown category should fall back to learned, got %q", entries[1].Category)
	}
}

func TestParseLearningEntriesAllowsEmpty(t *testing.T) {
	entries, err := parseLearningEntries(`{"entries": []}`)
	if err != nil || len(entries) != 0 {
		t.Fatalf("empty list should parse cleanly, got %v, %v", entries, err)
	}
	if _, err := parseLearningEntries("not json"); err == nil {
		t.Fatal("invalid response should error")
	}
}

func TestLearningDraftMessagesNameTheSource(t *testing.T) {
	messages := learningDraftMessages("email template", map[string]string{"subject": "Quick question"}, "Two replies from furniture brands", "")
	if !strings.Contains(messages[0].Content, "future email templates") || !strings.Contains(messages[0].Content, "subject line") {
		t.Errorf("system prompt not tailored to email templates: %s", messages[0].Content)
	}
	if !strings.HasPrefix(messages[1].Content, "Email template:") || !strings.Contains(messages[1].Content, "Quick question") {
		t.Errorf("user message missing the template: %s", messages[1].Content)
	}
}

func TestTemplateLearningsSaveIntoTheEmailBucket(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterCampaignLearningRoutes(app)

	users, _ := app.FindCollectionByNameOrId("users")
	user := core.NewRecord(users)
	user.SetEmail("learning-test@example.test")
	user.SetPassword("test-password-12345")
	user.Set("username", "learning-test")
	user.Set("is_active", true)
	role, err := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	if err != nil {
		t.Fatal(err)
	}
	user.Set("role", role.Id)
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	token, _ := user.NewAuthToken()
	templates, _ := app.FindCollectionByNameOrId("email_templates")
	template := core.NewRecord(templates)
	template.Set("name", "Intro")
	template.Set("subject", "Quick question")
	if err := app.Save(template); err != nil {
		t.Fatal(err)
	}

	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	if err := app.OnServe().Trigger(&core.ServeEvent{App: app, Router: router}); err != nil {
		t.Fatal(err)
	}
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	send := func(body string, status int) {
		t.Helper()
		request := httptest.NewRequest(http.MethodPost, "/api/email-templates/learnings/save", strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", token)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if response.Code != status {
			t.Fatalf("status = %d, want %d: %s", response.Code, status, response.Body.String())
		}
	}
	entry := `{"title":"Short subjects get replies","category":"learned","content":"Three-word subjects got the most replies."}`
	send(`{"template_id":"missingrecordid","entries":[`+entry+`]}`, 404)
	role.Set("modules", []string{"campaigns"})
	if err := app.Save(role); err != nil {
		t.Fatal(err)
	}
	send(`{"template_id":"`+template.Id+`","entries":[`+entry+`]}`, 403)
	role.Set("modules", []string{"email_templates"})
	if err := app.Save(role); err != nil {
		t.Fatal(err)
	}
	send(`{"template_id":"`+template.Id+`","entries":[`+entry+`]}`, 200)

	saved, err := app.FindFirstRecordByFilter("brand_knowledge", "title = 'Short subjects get replies'")
	if err != nil {
		t.Fatal(err)
	}
	if saved.GetString("bucket") != "email_templates" || saved.GetString("email_template") != template.Id ||
		saved.GetBool("is_active") || saved.GetString("source") != "learned" {
		t.Errorf("learning saved wrongly: bucket=%q template=%q active=%v source=%q", saved.GetString("bucket"),
			saved.GetString("email_template"), saved.GetBool("is_active"), saved.GetString("source"))
	}
	// Inactive until an admin reviews it, so it must not reach prompts yet.
	if strings.Contains(loadBrandKnowledge(app), "Short subjects get replies") {
		t.Error("unreviewed learning leaked into the knowledge prompt")
	}
	saved.Set("is_active", true)
	if err := app.Save(saved); err != nil {
		t.Fatal(err)
	}
	knowledge := loadBrandKnowledge(app)
	campaignAt, emailAt := strings.Index(knowledge, "## Campaign knowledge"), strings.Index(knowledge, "## Email template knowledge")
	if campaignAt < 0 || emailAt < campaignAt || strings.Index(knowledge, "Short subjects get replies") < emailAt {
		t.Errorf("knowledge not grouped by bucket:\n%s", knowledge)
	}
}
