package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

const maxLearningsPerCampaign = 5

var knowledgeCategories = []string{
	"business", "offerings", "audience", "positioning", "voice", "visual", "channels", "proof", "rules", "learned",
}

type learningEntry struct {
	Title    string `json:"title"`
	Category string `json:"category"`
	Content  string `json:"content"`
}

type learningDraftRequest struct {
	CampaignID string `json:"campaign_id"`
	TemplateID string `json:"template_id"`
	Outcome    string `json:"outcome"`
}

type learningSaveRequest struct {
	CampaignID string          `json:"campaign_id"`
	TemplateID string          `json:"template_id"`
	Entries    []learningEntry `json:"entries"`
}

// learningSource is the record a lesson is learned from and the knowledge bucket it feeds.
type learningSource struct {
	kind      string // "campaign" or "email template", used in prompts
	bucket    string
	linkField string
	record    *core.Record
	brief     map[string]string
}

func RegisterCampaignLearningRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.POST("/api/campaigns/learnings/draft", draftCampaignLearnings).
			Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<17))
		e.Router.POST("/api/campaigns/learnings/save", saveCampaignLearnings).
			Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<17))
		e.Router.POST("/api/email-templates/learnings/draft", draftTemplateLearnings).
			Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<17))
		e.Router.POST("/api/email-templates/learnings/save", saveTemplateLearnings).
			Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<17))
		return e.Next()
	})
}

// loadLearningSource checks module access and returns the record a lesson is learned from,
// or an error response.
func loadLearningSource(e *core.RequestEvent, module, collection, kind, id string) (*core.Record, error) {
	allowed, err := UserHasModule(e.App, e.Auth, module)
	if err != nil {
		return nil, e.InternalServerError("Could not resolve module access from role permissions.", err)
	}
	if !allowed {
		return nil, e.ForbiddenError("You cannot access "+kind+"s.", nil)
	}
	record, err := e.App.FindRecordById(collection, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, e.NotFoundError(strings.ToUpper(kind[:1])+kind[1:]+" not found.", nil)
	}
	if err != nil {
		return nil, e.InternalServerError("Could not load the "+kind+".", err)
	}
	return record, nil
}

func campaignLearningSource(e *core.RequestEvent, id string) (learningSource, error) {
	record, err := loadLearningSource(e, "campaigns", "marketing_campaigns", "campaign", id)
	if record == nil {
		return learningSource{}, err
	}
	brief := map[string]string{}
	for _, field := range []string{"name", "description", "start_date", "end_date", "objective", "purpose", "expected_outputs", "status"} {
		brief[field] = record.GetString(field)
	}
	return learningSource{kind: "campaign", bucket: "campaigns", linkField: "campaign", record: record, brief: brief}, nil
}

// maxTemplateBodyForLearning keeps a long HTML template from crowding out the user's account.
const maxTemplateBodyForLearning = 12_000

func templateLearningSource(e *core.RequestEvent, id string) (learningSource, error) {
	record, err := loadLearningSource(e, "email_templates", "email_templates", "email template", id)
	if record == nil {
		return learningSource{}, err
	}
	body := firstNonEmpty(strings.TrimSpace(record.GetString("body_text")), record.GetString("body_html"))
	if len(body) > maxTemplateBodyForLearning {
		body = body[:maxTemplateBodyForLearning]
	}
	brief := map[string]string{
		"name": record.GetString("name"), "category": record.GetString("category"),
		"subject": record.GetString("subject"), "body": body,
	}
	return learningSource{kind: "email template", bucket: "email_templates", linkField: "email_template", record: record, brief: brief}, nil
}

func draftCampaignLearnings(e *core.RequestEvent) error {
	var input learningDraftRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid learning request.", err)
	}
	return draftLearnings(e, input.Outcome, func() (learningSource, error) { return campaignLearningSource(e, input.CampaignID) })
}

func draftTemplateLearnings(e *core.RequestEvent) error {
	var input learningDraftRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid learning request.", err)
	}
	return draftLearnings(e, input.Outcome, func() (learningSource, error) { return templateLearningSource(e, input.TemplateID) })
}

// draftLearnings turns a campaign or template and the user's account of how it went into
// proposed knowledge entries. Nothing is saved; the user reviews the drafts first.
func draftLearnings(e *core.RequestEvent, outcome string, load func() (learningSource, error)) error {
	if len(strings.TrimSpace(outcome)) < 20 {
		return e.BadRequestError("Describe how it went (results, what worked, what did not).", nil)
	}
	source, err := load()
	if source.record == nil {
		return err
	}

	config, err := loadAITemplateConfig()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}
	ctx, cancel := context.WithTimeout(e.Request.Context(), 90*time.Second)
	defer cancel()
	content, err := callLLM(ctx, &http.Client{
		Timeout:       90 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}, config, learningDraftMessages(source.kind, source.brief, outcome, loadBrandKnowledge(e.App)))
	if err == nil {
		var entries []learningEntry
		if entries, err = parseLearningEntries(content); err == nil {
			return e.JSON(http.StatusOK, map[string]any{"entries": entries})
		}
	}
	e.App.Logger().Error("Learning draft failed", "source", source.kind, "provider", config.Provider, "error", err)
	return e.JSON(http.StatusBadGateway, map[string]string{
		"message": "Could not draft learnings. Check the server provider configuration or try again later.",
	})
}

// learningLessonHints says what a durable lesson looks like for each kind of source.
var learningLessonHints = map[string]string{
	"campaign":       "an audience that responded, a platform or format that worked or flopped, a message or call to action that converted, timing, a mistake to avoid",
	"email template": "a subject line or opening that got replies, a length or structure that worked, a call to action that converted, an audience or industry that responded, wording that put people off",
}

func learningDraftMessages(kind string, brief map[string]string, outcome, knowledge string) []aiTemplateMessage {
	system := `You maintain the knowledge base that guides THOB's (thob.studio) marketing campaigns and sales emails.
Given a ` + kind + ` and the user's account of how it performed, propose 0 to 3 durable lessons worth remembering.

A good lesson is reusable in future ` + kind + `s (` + learningLessonHints[kind] + `). It is standalone and specific enough to act on.
Rules:
- Use ONLY what the user's account states. Never invent results, numbers or causes. State uncertainty plainly.
- Do not repeat anything already in the existing knowledge; skip lessons that are one-off trivia about this single ` + kind + `.
- If the account holds nothing durable, return an empty list.
- Category must be one of: ` + strings.Join(knowledgeCategories, ", ") + `. Use "learned" unless another category clearly fits.
- Title under 80 characters. Content 1-4 sentences.

Output ONLY a valid JSON object, without markdown or code fences:
{"entries": [{"title": "...", "category": "learned", "content": "..."}]}`
	if knowledge != "" {
		system += "\n\n=== EXISTING KNOWLEDGE ===\n" + knowledge + "\n=== END EXISTING KNOWLEDGE ==="
	}
	data, _ := json.MarshalIndent(brief, "", "  ")
	return []aiTemplateMessage{
		{Role: "system", Content: system},
		{Role: "user", Content: strings.ToUpper(kind[:1]) + kind[1:] + ":\n" + string(data) + "\n\nHow it went:\n" + strings.TrimSpace(outcome)},
	}
}

func parseLearningEntries(content string) ([]learningEntry, error) {
	text := strings.TrimSpace(content)
	if start, end := strings.Index(text, "{"), strings.LastIndex(text, "}"); start >= 0 && end > start {
		text = text[start : end+1]
	}
	var result struct {
		Entries []learningEntry `json:"entries"`
	}
	if err := json.Unmarshal([]byte(text), &result); err != nil {
		return nil, errors.New("AI returned an empty, truncated, or invalid learnings response")
	}
	entries := make([]learningEntry, 0, len(result.Entries))
	for _, entry := range result.Entries {
		if cleaned, ok := cleanLearningEntry(entry); ok {
			entries = append(entries, cleaned)
		}
	}
	return entries, nil
}

func cleanLearningEntry(entry learningEntry) (learningEntry, bool) {
	entry.Title = strings.TrimSpace(entry.Title)
	entry.Content = strings.TrimSpace(entry.Content)
	entry.Category = strings.ToLower(strings.TrimSpace(entry.Category))
	if !slices.Contains(knowledgeCategories, entry.Category) {
		entry.Category = "learned"
	}
	if entry.Title == "" || entry.Content == "" || len(entry.Title) > 200 || len(entry.Content) > 20_000 {
		return entry, false
	}
	return entry, true
}

func saveCampaignLearnings(e *core.RequestEvent) error {
	var input learningSaveRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid learning request.", err)
	}
	return saveLearnings(e, input.Entries, func() (learningSource, error) { return campaignLearningSource(e, input.CampaignID) })
}

func saveTemplateLearnings(e *core.RequestEvent) error {
	var input learningSaveRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid learning request.", err)
	}
	return saveLearnings(e, input.Entries, func() (learningSource, error) { return templateLearningSource(e, input.TemplateID) })
}

// saveLearnings stores approved drafts as inactive "learned" entries in the source's bucket.
// They only reach future prompts once an admin switches them on in the knowledge base.
func saveLearnings(e *core.RequestEvent, entries []learningEntry, load func() (learningSource, error)) error {
	source, err := load()
	if source.record == nil {
		return err
	}
	if len(entries) == 0 || len(entries) > maxLearningsPerCampaign {
		return e.BadRequestError("Send between 1 and 5 entries.", nil)
	}
	collection, err := e.App.FindCollectionByNameOrId("brand_knowledge")
	if err != nil {
		return e.InternalServerError("Knowledge base is not set up.", err)
	}
	saved := 0
	err = e.App.RunInTransaction(func(tx core.App) error {
		for _, draft := range entries {
			entry, ok := cleanLearningEntry(draft)
			if !ok {
				continue
			}
			record := core.NewRecord(collection)
			record.Set("title", entry.Title)
			record.Set("category", entry.Category)
			record.Set("content", entry.Content)
			record.Set("source", "learned")
			record.Set("bucket", source.bucket)
			record.Set("is_active", false)
			record.Set("sort_order", 1000)
			record.Set(source.linkField, source.record.Id)
			if err := tx.Save(record); err != nil {
				return err
			}
			saved++
		}
		return nil
	})
	if err != nil {
		return e.InternalServerError("Could not save the learnings.", err)
	}
	if saved == 0 {
		return e.BadRequestError("None of the entries were valid.", nil)
	}
	return e.JSON(http.StatusOK, map[string]int{"saved": saved})
}
