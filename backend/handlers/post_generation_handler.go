package handlers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

type postGenerationResult struct {
	Copy        string `json:"copy"`
	VisualBrief string `json:"visual_brief"`
	Hashtags    string `json:"hashtags"`
	Summary     string `json:"summary"`
}

func RegisterPostGenerationRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.POST("/api/calendar/posts/{id}/generate", generatePostContent).Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<16))
		return e.Next()
	})
}

// generatePostContent drafts a new version of one post. Nothing is saved: the user reads the
// draft and applies it, which (for an approved post) sends it back for approval.
func generatePostContent(e *core.RequestEvent) error {
	var input struct {
		Instruction string `json:"instruction"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid generation request.", err)
	}
	if err := RequireUserModule(e, "calendar"); err != nil {
		return err
	}
	post, err := e.App.FindRecordById("social_posts", e.Request.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("Post not found.", nil)
	}
	if err != nil {
		return e.InternalServerError("Could not load the post.", err)
	}
	if post.GetString("status") == "published" {
		return e.JSON(http.StatusConflict, map[string]string{"message": "This post is already published."})
	}
	entry, err := e.App.FindRecordById("calendar_entries", post.GetString("entry"))
	if err != nil {
		return e.InternalServerError("Could not load the post's calendar entry.", err)
	}

	context := map[string]any{
		"entry": map[string]string{
			"title": entry.GetString("title"), "description": entry.GetString("description"),
			"publish_date": entry.GetString("publish_date"), "notes": entry.GetString("execution_notes"),
		},
		"post": map[string]string{
			"platform": post.GetString("platform"), "format": post.GetString("format"),
			"current_copy": post.GetString("copy"), "visual_brief": post.GetString("visual_brief"), "hashtags": post.GetString("hashtags"),
		},
	}
	if note := post.GetString("review_note"); note != "" {
		context["reviewer_feedback"] = note
	}
	if campaign, err := e.App.FindRecordById("marketing_campaigns", post.GetString("campaign")); err == nil {
		brief := map[string]string{}
		for _, field := range []string{"name", "objective", "purpose", "start_date", "end_date"} {
			brief[field] = campaign.GetString(field)
		}
		context["campaign"] = brief
		var workflow campaignWorkflowState
		if campaign.UnmarshalJSONField("workflow", &workflow) == nil {
			for _, channel := range workflow.Channels {
				if channel.Platform == post.GetString("platform") {
					context["channel"] = channel
				}
			}
		}
	}

	config, err := loadAITemplateConfig()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}
	content, err := runCampaignModel(e, config, 150*time.Second, func(useSkill bool, knowledge string) []aiTemplateMessage {
		return postGenerationMessages(context, input.Instruction, knowledge, useSkill)
	})
	if err == nil {
		var result postGenerationResult
		if result, err = parsePostGeneration(content); err == nil {
			return e.JSON(http.StatusOK, result)
		}
	}
	e.App.Logger().Error("Post generation failed", "post", post.Id, "error", err)
	return e.JSON(http.StatusBadGateway, map[string]string{"message": "Could not write the post. Try again, or check the server provider configuration."})
}

func postGenerationMessages(context map[string]any, instruction, knowledge string, useSkill bool) []aiTemplateMessage {
	system := `You are the campaign manager for THOB (thob.studio). Rewrite ONE social media post for the platform given, keeping its calendar topic.

The post must support THOB's own sales and marketing and follow THOB's style from the BUSINESS KNOWLEDGE. Use only services, claims and clients stated there; never invent prices, statistics or results; never present anything marked coming soon or planned as available. THOB is a 3D studio; customer industries are not its products.
If reviewer feedback is given, fix exactly what it asks. If the user gives an instruction, follow it. Otherwise write a stronger version of the current post.

` + postWritingRules + `

Output ONLY a valid JSON object, without markdown or code fences:
{"copy": "the full post text", "visual_brief": "...", "hashtags": "...", "summary": "one sentence on what you changed"}`
	if knowledge != "" {
		system += "\n\n=== BUSINESS KNOWLEDGE (THOB) ===\n" + knowledge + "\n=== END BUSINESS KNOWLEDGE ==="
	}
	if useSkill {
		system += "\n\nUse the thob-campaign-manager skill: read its SKILL.md and the reference files it points to; they hold the BUSINESS KNOWLEDGE and platform playbooks. Return only the JSON object described above."
	}
	data, _ := json.MarshalIndent(context, "", "  ")
	user := "Post to rewrite:\n" + string(data)
	if strings.TrimSpace(instruction) != "" {
		user += "\n\nInstruction from the user: " + strings.TrimSpace(instruction)
	}
	return []aiTemplateMessage{{Role: "system", Content: system}, {Role: "user", Content: user}}
}

func parsePostGeneration(content string) (postGenerationResult, error) {
	var result postGenerationResult
	text := strings.TrimSpace(content)
	if start, end := strings.Index(text, "{"), strings.LastIndex(text, "}"); start >= 0 && end > start {
		text = text[start : end+1]
	}
	if err := json.Unmarshal([]byte(text), &result); err != nil {
		return result, errors.New("AI returned an empty, truncated, or invalid post")
	}
	result.Copy = strings.TrimSpace(result.Copy)
	if result.Copy == "" || len(result.Copy) > 20_000 {
		return result, errors.New("AI returned no usable post copy")
	}
	result.VisualBrief = truncate(strings.TrimSpace(result.VisualBrief), 5_000)
	result.Hashtags = truncate(strings.TrimSpace(result.Hashtags), 1_000)
	return result, nil
}
