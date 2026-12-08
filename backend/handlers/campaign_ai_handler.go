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

type campaignSuggestionRequest struct {
	CampaignID string `json:"campaign_id"`
	Feedback   string `json:"feedback"`
}

type campaignSuggestions struct {
	Summary          string `json:"summary"`
	RefinedObjective string `json:"refined_objective"`
	Audiences        []struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	} `json:"audiences"`
	Platforms []struct {
		Platform string   `json:"platform"`
		Audience string   `json:"audience"`
		Angle    string   `json:"angle"`
		Formats  []string `json:"formats"`
	} `json:"platforms"`
	Themes []struct {
		Title       string `json:"title"`
		Description string `json:"description"`
	} `json:"themes"`
	Timeline []struct {
		Period      string   `json:"period"`
		Title       string   `json:"title"`
		Stage       string   `json:"stage"`
		Description string   `json:"description"`
		Audience    string   `json:"audience"`
		Platforms   []string `json:"platforms"`
		Goal        string   `json:"goal"`
	} `json:"timeline"`
	Cadence string   `json:"cadence"`
	KPIs    []string `json:"kpis"`
}

func RegisterCampaignAIRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.POST("/api/campaigns/suggest", suggestCampaignPlan).
			Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<16))
		return e.Next()
	})
}

func suggestCampaignPlan(e *core.RequestEvent) error {
	var input campaignSuggestionRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid campaign suggestion request.", err)
	}
	allowed, err := UserHasModule(e.App, e.Auth, "campaigns")
	if err != nil {
		return e.InternalServerError("Could not resolve module access from role permissions.", err)
	}
	if !allowed {
		return e.ForbiddenError("You cannot access campaigns.", nil)
	}
	record, err := e.App.FindRecordById("marketing_campaigns", input.CampaignID)
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("Campaign not found.", nil)
	}
	if err != nil {
		return e.InternalServerError("Could not load the campaign.", err)
	}
	brief := map[string]string{}
	for _, field := range []string{"name", "description", "start_date", "end_date", "objective", "purpose", "expected_outputs"} {
		brief[field] = record.GetString(field)
	}

	config, err := loadAITemplateConfig()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}
	content, err := runCampaignModel(e, config, 200*time.Second, func(useSkill bool, knowledge string) []aiTemplateMessage {
		return campaignSuggestionMessages(brief, input.Feedback, knowledge, useSkill)
	})
	if err == nil {
		var result campaignSuggestions
		if result, err = parseCampaignSuggestions(content); err == nil {
			saveCampaignSuggestions(e.App, record, result)
			return e.JSON(http.StatusOK, result)
		}
	}
	e.App.Logger().Error("Campaign suggestion failed", "provider", config.Provider, "error", err)
	return e.JSON(http.StatusBadGateway, map[string]string{
		"message": "AI suggestions failed. Check the server provider configuration or try again later.",
	})
}

// knowledgeBucketTitles orders the knowledge base buckets and names them in prompts.
var knowledgeBucketTitles = []struct{ bucket, title string }{
	{"campaigns", "Campaign knowledge"},
	{"email_templates", "Email template knowledge"},
}

// loadBrandKnowledge renders the active brand_knowledge entries of every bucket as prompt text,
// so each AI flow learns from all of them. It returns an empty string when the store is missing
// or empty so generation still works without it.
func loadBrandKnowledge(app core.App) string { return loadBrandKnowledgeFor(app, "") }

// loadBrandKnowledgeFor is loadBrandKnowledge with the given bucket first and marked as the
// primary one; the others follow as background. An empty bucket keeps the default order.
func loadBrandKnowledgeFor(app core.App, primary string) string {
	records, err := app.FindRecordsByFilter("brand_knowledge", "is_active = true", "sort_order", 0, 0)
	if err != nil {
		app.Logger().Warn("Could not load brand knowledge", "error", err)
		return ""
	}
	buckets := slices.Clone(knowledgeBucketTitles)
	slices.SortStableFunc(buckets, func(a, b struct{ bucket, title string }) int {
		return boolRank(b.bucket == primary) - boolRank(a.bucket == primary)
	})
	var out strings.Builder
	for _, bucket := range buckets {
		var section strings.Builder
		for _, record := range records {
			// Entries saved before buckets existed belong to the campaign bucket.
			if b := record.GetString("bucket"); b == bucket.bucket || (b == "" && bucket.bucket == "campaigns") {
				section.WriteString("### " + record.GetString("title") + " (" + record.GetString("category") + ")\n")
				section.WriteString(record.GetString("content") + "\n\n")
			}
		}
		if section.Len() > 0 {
			title := bucket.title
			if primary != "" {
				if bucket.bucket == primary {
					title += " (primary)"
				} else {
					title += " (background)"
				}
			}
			out.WriteString("## " + title + "\n\n" + section.String())
		}
	}
	return strings.TrimSpace(out.String())
}

func boolRank(b bool) int {
	if b {
		return 1
	}
	return 0
}

// saveCampaignSuggestions keeps the latest suggestions in the campaign's workflow state so a
// reload resumes where the user left off. A failure is logged, not fatal: the user still gets the result.
func saveCampaignSuggestions(app core.App, campaign *core.Record, suggestions campaignSuggestions) {
	workflow := map[string]any{}
	if err := campaign.UnmarshalJSONField("workflow", &workflow); err != nil || workflow == nil {
		workflow = map[string]any{}
	}
	workflow["suggestions"] = suggestions
	campaign.Set("workflow", workflow)
	if err := app.Save(campaign); err != nil {
		app.Logger().Warn("Could not save campaign suggestions", "campaign", campaign.Id, "error", err)
	}
}

// runCampaignModel sends one campaign prompt to the model. With the published skill it builds a
// lean prompt (the skill carries the knowledge); if that fails, or no skill exists, it falls back
// to the inline prompt with the knowledge base inlined.
func runCampaignModel(e *core.RequestEvent, config aiTemplateConfig, timeout time.Duration, build func(useSkill bool, knowledge string) []aiTemplateMessage) (string, error) {
	ctx, cancel := context.WithTimeout(e.Request.Context(), timeout)
	defer cancel()
	client := &http.Client{
		Timeout:       timeout,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	if skillID := publishedSkillID(e.App, config, "campaigns"); skillID != "" {
		content, err := callClaudeWithSkill(ctx, client, config, skillID, build(true, ""))
		if err == nil && content != "" {
			return content, nil
		}
		e.App.Logger().Warn("Skill planning failed; using the inline prompt", "error", err)
	}
	return callLLM(ctx, client, config, build(false, loadBrandKnowledge(e.App)))
}

func campaignSuggestionMessages(brief map[string]string, feedback, knowledge string, useSkill bool) []aiTemplateMessage {
	system := `You are the campaign manager for THOB (thob.studio). Turn a campaign brief into a concrete marketing plan.

Every campaign exists to support THOB's own sales and marketing: generate qualified leads for THOB's services and convert them into consultations. The brief is the user's idea; the BUSINESS KNOWLEDGE below is the truth about THOB. If the brief names an industry or product that conflicts with it, treat that industry as one of THOB's target customer segments, never as THOB's own product. Use only the services, claims, audiences and tone in the knowledge; never invent prices, statistics, clients or features, and do not promote anything listed as coming soon or planned as available.

Each social platform has a different audience and culture, so the plan must treat them separately:
- linkedin: professional and B2B, decision makers, thought leadership, case studies.
- facebook: community and broader reach, events, longer conversational posts.
- instagram: visual and brand, portfolio work, behind the scenes, reels, carousels and stories.
- x: short, timely, conversational, threads and quick takes.
Only use these four platform ids. Pick only the platforms that genuinely fit the campaign.

Be specific to the brief; never give generic marketing advice. If the brief is thin, make reasonable assumptions and state them in the summary.
TIMELINE: split the campaign dates into 2-5 sequential phases, in the order that most plausibly captures demand and then converts it into leads and sales (for example capture early demand, then nurture and showcase, then drive consultations and conversion, then follow up on remaining leads). Each phase names the audience segment it targets, the platforms it uses, and one concrete lead-generation or conversion goal. Anchor phases to real periods (months or date ranges) and real seasonal moments inside the campaign dates. If no dates are given, assume a sensible length and say so in the summary.
Allowed formats: post, story, blog, carousel, reel, thread, article.

Output ONLY a valid JSON object, without markdown or code fences:
{
  "summary": "2-3 sentence read of the campaign and any assumptions made",
  "refined_objective": "one sharper, measurable objective",
  "audiences": [{"name": "...", "description": "who they are and what they care about"}],
  "platforms": [{"platform": "linkedin|facebook|instagram|x", "audience": "which audience this platform reaches", "angle": "the specific angle and tone for this platform", "formats": ["post"]}],
  "themes": [{"title": "content theme", "description": "what it covers and why it supports the objective"}],
  "timeline": [{"period": "e.g. November or 1-15 Nov", "title": "short phase title, e.g. Capture early demand", "stage": "awareness|consideration|conversion|retention", "description": "what we do in this phase", "audience": "audience segment targeted", "platforms": ["linkedin|facebook|instagram|x"], "goal": "the lead-generation or conversion goal"}],
  "cadence": "recommended posting rhythm across the campaign dates",
  "kpis": ["measurable KPI"]
}`
	if knowledge != "" {
		system += "\n\n=== BUSINESS KNOWLEDGE (THOB) ===\n" + knowledge + "\n=== END BUSINESS KNOWLEDGE ==="
	}
	if useSkill {
		system += "\n\nUse the thob-campaign-manager skill: read its SKILL.md and the reference files it points to before planning. It holds the BUSINESS KNOWLEDGE and platform playbooks. Return only the JSON object described above."
	}
	data, _ := json.MarshalIndent(brief, "", "  ")
	user := "Campaign brief:\n" + string(data)
	if strings.TrimSpace(feedback) != "" {
		user += "\n\nThe user asked for changes to the previous suggestions: " + strings.TrimSpace(feedback)
	}
	return []aiTemplateMessage{{Role: "system", Content: system}, {Role: "user", Content: user}}
}

func parseCampaignSuggestions(content string) (campaignSuggestions, error) {
	var result campaignSuggestions
	text := strings.TrimSpace(content)
	if start, end := strings.Index(text, "{"), strings.LastIndex(text, "}"); start >= 0 && end > start {
		text = text[start : end+1]
	}
	if err := json.Unmarshal([]byte(text), &result); err != nil {
		return result, errors.New("AI returned an empty, truncated, or invalid suggestion response")
	}
	valid := result.Platforms[:0]
	for _, platform := range result.Platforms {
		platform.Platform = strings.ToLower(strings.TrimSpace(platform.Platform))
		switch platform.Platform {
		case "linkedin", "facebook", "instagram", "x":
			valid = append(valid, platform)
		}
	}
	result.Platforms = valid
	if strings.TrimSpace(result.Summary) == "" || len(result.Platforms) == 0 || len(result.Timeline) == 0 {
		return result, errors.New("AI response is missing a summary, platforms, or timeline")
	}
	return result, nil
}
