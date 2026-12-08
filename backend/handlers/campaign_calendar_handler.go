package handlers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

const (
	maxCalendarEntries  = 20
	dateLayout          = "2006-01-02"
	calendarGenerateFor = 200 * time.Second
)

// postWritingRules are THOB's rules for one platform post, shared by calendar drafting and
// single-post regeneration so both write the same way.
const postWritingRules = `POSTS:
- "copy" is the final post text, ready to publish, in THOB's voice. LinkedIn 80-250 words; Facebook conversational and short; Instagram a short caption; X under 280 characters; a thread is its posts separated by a blank line.
- "visual_brief" says what image, render or video accompanies it, in one or two sentences.
- "hashtags": space-separated, LinkedIn 0-3, Instagram up to 5, X 0-2, Facebook 0-2.
- Close with the primary call to action from the knowledge on posts meant to convert.`

var platformLabels = map[string]string{"linkedin": "LinkedIn", "facebook": "Facebook", "instagram": "Instagram", "x": "X"}

type calendarPostDraft struct {
	Platform    string `json:"platform"`
	Format      string `json:"format"`
	Copy        string `json:"copy"`
	VisualBrief string `json:"visual_brief"`
	Hashtags    string `json:"hashtags"`
}

type calendarEntryDraft struct {
	Title       string              `json:"title"`
	PublishDate string              `json:"publish_date"`
	Phase       string              `json:"phase"`
	Pillar      string              `json:"pillar"`
	Description string              `json:"description"`
	Posts       []calendarPostDraft `json:"posts"`
}

type campaignChannel struct {
	Platform string   `json:"platform"`
	Audience string   `json:"audience"`
	Angle    string   `json:"angle"`
	Formats  []string `json:"formats"`
}

type campaignWorkflowState struct {
	Suggestions *campaignSuggestions `json:"suggestions"`
	Channels    []campaignChannel    `json:"channels"`
	Calendar    *struct {
		EntryIDs  []string `json:"entry_ids"`
		PostCount int      `json:"post_count"`
		CreatedAt string   `json:"created_at"`
	} `json:"calendar"`
}

type calendarRequest struct {
	CampaignID string               `json:"campaign_id"`
	Feedback   string               `json:"feedback"`
	Entries    []calendarEntryDraft `json:"entries"`
}

func RegisterCampaignCalendarRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.POST("/api/campaigns/calendar/draft", draftCampaignCalendar).Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<16))
		e.Router.POST("/api/campaigns/calendar/save", saveCampaignCalendar).Bind(apis.RequireAuth("users"), apis.BodyLimit(2<<20))
		e.Router.POST("/api/campaigns/calendar/reset", resetCampaignCalendar).Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<16))
		return e.Next()
	})
}

// loadCalendarCampaign checks module access and returns the campaign with its workflow state.
// On failure the returned record is nil and the error is the response to return.
func loadCalendarCampaign(e *core.RequestEvent, id string) (*core.Record, campaignWorkflowState, error) {
	var workflow campaignWorkflowState
	for _, module := range []string{"campaigns", "calendar"} {
		allowed, err := UserHasModule(e.App, e.Auth, module)
		if err != nil {
			return nil, workflow, e.InternalServerError("Could not resolve module access from role permissions.", err)
		}
		if !allowed {
			return nil, workflow, e.ForbiddenError("You need access to campaigns and the calendar.", nil)
		}
	}
	record, err := e.App.FindRecordById("marketing_campaigns", id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, workflow, e.NotFoundError("Campaign not found.", nil)
	}
	if err != nil {
		return nil, workflow, e.InternalServerError("Could not load the campaign.", err)
	}
	if err := record.UnmarshalJSONField("workflow", &workflow); err != nil {
		workflow = campaignWorkflowState{}
	}
	return record, workflow, nil
}

func campaignDateRange(campaign *core.Record) (start, end time.Time, ok bool) {
	start, err1 := time.Parse(dateLayout, campaign.GetString("start_date"))
	end, err2 := time.Parse(dateLayout, campaign.GetString("end_date"))
	return start, end, err1 == nil && err2 == nil && !end.Before(start)
}

func draftCampaignCalendar(e *core.RequestEvent) error {
	var input calendarRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid calendar request.", err)
	}
	campaign, workflow, err := loadCalendarCampaign(e, input.CampaignID)
	if campaign == nil {
		return err
	}
	if len(workflow.Channels) == 0 {
		return e.BadRequestError("Choose the audience and channels first.", nil)
	}
	if workflow.Calendar != nil {
		return e.JSON(http.StatusConflict, map[string]string{"message": "This campaign already has calendar entries. Start over to generate new ones."})
	}

	brief := map[string]string{}
	for _, field := range []string{"name", "description", "start_date", "end_date", "objective", "purpose", "expected_outputs"} {
		brief[field] = campaign.GetString(field)
	}
	target := 8
	if start, end, ok := campaignDateRange(campaign); ok {
		target = min(max(int(end.Sub(start).Hours()/24)/4, 4), 12)
	}
	config, err := loadAITemplateConfig()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}
	content, err := runCampaignModel(e, config, calendarGenerateFor, func(useSkill bool, knowledge string) []aiTemplateMessage {
		return calendarDraftMessages(brief, workflow, input.Feedback, target, knowledge, useSkill)
	})
	if err == nil {
		var entries []calendarEntryDraft
		if entries, err = parseCalendarEntries(content, workflow.Channels, campaign); err == nil {
			return e.JSON(http.StatusOK, map[string]any{"entries": entries})
		}
	}
	e.App.Logger().Error("Calendar draft failed", "provider", config.Provider, "error", err)
	return e.JSON(http.StatusBadGateway, map[string]string{"message": "Could not draft the calendar. Try again, or check the server provider configuration."})
}

func calendarDraftMessages(brief map[string]string, workflow campaignWorkflowState, feedback string, target int, knowledge string, useSkill bool) []aiTemplateMessage {
	system := `You are the campaign manager for THOB (thob.studio). Turn an approved campaign plan into a content calendar with ready-to-review posts for each platform.

Every post must support THOB's own sales and marketing and follow THOB's style from the BUSINESS KNOWLEDGE: its voice and tone, positioning and calls to action. Use only services, claims and clients stated there; never invent prices, statistics or results; never present anything marked coming soon or planned as available. THOB is a 3D studio; menswear, furniture and similar are customer industries, not THOB's products.

CALENDAR:
- About ` + itoa(target) + ` entries. Each entry is one topic or moment, placed on a real date inside the campaign dates, spread across the timeline phases in order (capture demand first, then convert).
- Each entry has one post per relevant platform, only from the approved channels, using only that channel's approved formats. The posts of an entry share the topic but are reshaped for each platform's audience and culture; never paste the same text everywhere. Skip a platform when the topic does not fit it.
- "pillar" is one of the campaign's content themes.

` + postWritingRules + `

Output ONLY a valid JSON object, without markdown or code fences:
{"entries":[{"title":"short topic title","publish_date":"YYYY-MM-DD","phase":"timeline phase title","pillar":"content theme title","description":"what this entry is about and why","posts":[{"platform":"linkedin|facebook|instagram|x","format":"one approved format","copy":"...","visual_brief":"...","hashtags":"..."}]}]}`
	if knowledge != "" {
		system += "\n\n=== BUSINESS KNOWLEDGE (THOB) ===\n" + knowledge + "\n=== END BUSINESS KNOWLEDGE ==="
	}
	if useSkill {
		system += "\n\nUse the thob-campaign-manager skill: read its SKILL.md and the reference files it points to; they hold the BUSINESS KNOWLEDGE and platform playbooks. Return only the JSON object described above."
	}
	plan := map[string]any{"brief": brief, "channels": workflow.Channels}
	if workflow.Suggestions != nil {
		plan["timeline"] = workflow.Suggestions.Timeline
		plan["themes"] = workflow.Suggestions.Themes
		plan["cadence"] = workflow.Suggestions.Cadence
	}
	data, _ := json.MarshalIndent(plan, "", "  ")
	user := "Approved campaign plan:\n" + string(data)
	if strings.TrimSpace(feedback) != "" {
		user += "\n\nThe user asked for changes to the previous draft: " + strings.TrimSpace(feedback)
	}
	return []aiTemplateMessage{{Role: "system", Content: system}, {Role: "user", Content: user}}
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

// cleanCalendarEntries drops anything outside the approved plan: unknown platforms, formats a
// channel did not approve, dates outside the campaign, and empty entries or posts.
func cleanCalendarEntries(entries []calendarEntryDraft, channels []campaignChannel, campaign *core.Record) []calendarEntryDraft {
	allowed := map[string]campaignChannel{}
	for _, channel := range channels {
		allowed[channel.Platform] = channel
	}
	start, end, hasRange := campaignDateRange(campaign)
	cleaned := make([]calendarEntryDraft, 0, len(entries))
	for _, entry := range entries {
		entry.Title = strings.TrimSpace(entry.Title)
		entry.Description = strings.TrimSpace(entry.Description)
		entry.Phase = strings.TrimSpace(entry.Phase)
		entry.Pillar = strings.TrimSpace(entry.Pillar)
		date, err := time.Parse(dateLayout, strings.TrimSpace(entry.PublishDate))
		if entry.Title == "" || err != nil || (hasRange && (date.Before(start) || date.After(end))) {
			continue
		}
		entry.PublishDate = date.Format(dateLayout)
		posts := make([]calendarPostDraft, 0, len(entry.Posts))
		seen := map[string]bool{}
		for _, post := range entry.Posts {
			post.Platform = strings.ToLower(strings.TrimSpace(post.Platform))
			channel, ok := allowed[post.Platform]
			post.Copy = strings.TrimSpace(post.Copy)
			if !ok || post.Copy == "" || seen[post.Platform] || len(post.Copy) > 20_000 {
				continue
			}
			post.Format = strings.ToLower(strings.TrimSpace(post.Format))
			if !slices.Contains(channel.Formats, post.Format) && len(channel.Formats) > 0 {
				post.Format = channel.Formats[0]
			}
			if post.Format == "" {
				post.Format = "post"
			}
			post.VisualBrief = truncate(strings.TrimSpace(post.VisualBrief), 5_000)
			post.Hashtags = truncate(strings.TrimSpace(post.Hashtags), 1_000)
			seen[post.Platform] = true
			posts = append(posts, post)
		}
		if len(posts) == 0 {
			continue
		}
		entry.Posts = posts
		cleaned = append(cleaned, entry)
		if len(cleaned) == maxCalendarEntries {
			break
		}
	}
	return cleaned
}

func truncate(text string, max int) string {
	if len(text) > max {
		return text[:max]
	}
	return text
}

func parseCalendarEntries(content string, channels []campaignChannel, campaign *core.Record) ([]calendarEntryDraft, error) {
	text := strings.TrimSpace(content)
	if start, end := strings.Index(text, "{"), strings.LastIndex(text, "}"); start >= 0 && end > start {
		text = text[start : end+1]
	}
	var parsed struct {
		Entries []calendarEntryDraft `json:"entries"`
	}
	if err := json.Unmarshal([]byte(text), &parsed); err != nil {
		return nil, errors.New("AI returned an empty, truncated, or invalid calendar response")
	}
	entries := cleanCalendarEntries(parsed.Entries, channels, campaign)
	if len(entries) == 0 {
		return nil, errors.New("AI returned no usable calendar entries")
	}
	return entries, nil
}

var slugPattern = regexp.MustCompile(`[^a-z0-9]+`)

func slugify(name string) string {
	return strings.Trim(slugPattern.ReplaceAllString(strings.ToLower(name), "_"), "_")
}

// ensureCalendarConfig returns the slug of a calendar config row, creating it when missing so
// generated entries show up with proper labels in the calendar filters.
func ensureCalendarConfig(tx core.App, collection, name string, order int) (string, error) {
	slug := slugify(name)
	if slug == "" {
		return "", nil
	}
	if _, err := tx.FindFirstRecordByFilter(collection, "slug = {:slug}", map[string]any{"slug": slug}); err == nil {
		return slug, nil
	} else if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	target, err := tx.FindCollectionByNameOrId(collection)
	if err != nil {
		return "", err
	}
	record := core.NewRecord(target)
	record.Set("name", name)
	record.Set("slug", slug)
	record.Set("is_active", true)
	record.Set("sort_order", order)
	return slug, tx.Save(record)
}

func saveCampaignCalendar(e *core.RequestEvent) error {
	var input calendarRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid calendar request.", err)
	}
	campaign, workflow, err := loadCalendarCampaign(e, input.CampaignID)
	if campaign == nil {
		return err
	}
	if workflow.Calendar != nil {
		return e.JSON(http.StatusConflict, map[string]string{"message": "This campaign already has calendar entries."})
	}
	entries := cleanCalendarEntries(input.Entries, workflow.Channels, campaign)
	if len(entries) == 0 {
		return e.BadRequestError("There are no valid entries to add.", nil)
	}
	entryCollection, err := e.App.FindCollectionByNameOrId("calendar_entries")
	if err != nil {
		return e.InternalServerError("Calendar is not set up.", err)
	}
	postCollection, err := e.App.FindCollectionByNameOrId("social_posts")
	if err != nil {
		return e.InternalServerError("Social posts are not set up.", err)
	}

	var entryIDs []string
	postCount := 0
	err = e.App.RunInTransaction(func(tx core.App) error {
		for i, entry := range entries {
			var platforms []string
			for _, post := range entry.Posts {
				slug, err := ensureCalendarConfig(tx, "calendar_platforms", platformLabels[post.Platform], i)
				if err != nil {
					return err
				}
				platforms = append(platforms, slug)
				if _, err := ensureCalendarConfig(tx, "calendar_formats", strings.ToUpper(post.Format[:1])+post.Format[1:], i); err != nil {
					return err
				}
			}
			pillar, err := ensureCalendarConfig(tx, "calendar_pillars", entry.Pillar, i)
			if err != nil {
				return err
			}
			record := core.NewRecord(entryCollection)
			record.Set("title", entry.Title)
			record.Set("description", entry.Description)
			record.Set("publish_date", entry.PublishDate)
			record.Set("content_format", slugify(entry.Posts[0].Format))
			record.Set("status", "in_progress")
			record.Set("content_pillar", pillar)
			record.Set("platforms", strings.Join(platforms, ","))
			record.Set("execution_notes", "Phase: "+entry.Phase)
			record.Set("progress", 0)
			record.Set("campaign", campaign.Id)
			record.Set("ai_generated", true)
			record.Set("created_by", e.Auth.GetString("username"))
			if err := tx.Save(record); err != nil {
				return err
			}
			entryIDs = append(entryIDs, record.Id)
			for _, post := range entry.Posts {
				postRecord := core.NewRecord(postCollection)
				postRecord.Set("entry", record.Id)
				postRecord.Set("campaign", campaign.Id)
				postRecord.Set("platform", post.Platform)
				postRecord.Set("format", post.Format)
				postRecord.Set("copy", post.Copy)
				postRecord.Set("visual_brief", post.VisualBrief)
				postRecord.Set("hashtags", post.Hashtags)
				postRecord.Set("status", "in_review")
				if err := tx.Save(postRecord); err != nil {
					return err
				}
				postCount++
			}
		}
		next := map[string]any{}
		_ = campaign.UnmarshalJSONField("workflow", &next)
		if next == nil {
			next = map[string]any{}
		}
		next["calendar"] = map[string]any{"entry_ids": entryIDs, "post_count": postCount, "created_at": types.NowDateTime().String()}
		campaign.Set("workflow", next)
		return tx.Save(campaign)
	})
	if err != nil {
		e.App.Logger().Error("Calendar save failed", "campaign", campaign.Id, "error", err)
		return e.InternalServerError("Could not create the calendar entries.", err)
	}
	return e.JSON(http.StatusOK, map[string]int{"entries": len(entryIDs), "posts": postCount})
}

// resetCampaignCalendar deletes the entries (and, by cascade, their posts) this workflow created.
func resetCampaignCalendar(e *core.RequestEvent) error {
	var input calendarRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid calendar request.", err)
	}
	campaign, workflow, err := loadCalendarCampaign(e, input.CampaignID)
	if campaign == nil {
		return err
	}
	if workflow.Calendar == nil {
		return e.JSON(http.StatusOK, map[string]int{"deleted": 0})
	}
	deleted := 0
	err = e.App.RunInTransaction(func(tx core.App) error {
		for _, id := range workflow.Calendar.EntryIDs {
			record, err := tx.FindRecordById("calendar_entries", id)
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			if err != nil {
				return err
			}
			if err := tx.Delete(record); err != nil {
				return err
			}
			deleted++
		}
		next := map[string]any{}
		_ = campaign.UnmarshalJSONField("workflow", &next)
		delete(next, "calendar")
		campaign.Set("workflow", next)
		return tx.Save(campaign)
	})
	if err != nil {
		return e.InternalServerError("Could not start over.", err)
	}
	return e.JSON(http.StatusOK, map[string]int{"deleted": deleted})
}
