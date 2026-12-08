package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/types"
)

const (
	maxBrandReferences = 4
	visualWaitLimit    = 15 * time.Minute
	preparedLifetime   = 30 * time.Minute
	imageOutputLimit   = 30 << 20
	videoOutputLimit   = 300 << 20
)

// startVisualWorker runs the wait-and-store step in the background; tests replace it.
var startVisualWorker = func(app core.App, client *higgsfieldClient, postID, requestID string) {
	go finishVisualGeneration(app, client, postID, requestID)
}

// budgetMu makes "check the month's spend, then reserve this request" one step, so two people
// generating at once cannot both slip under the cap.
var budgetMu sync.Mutex

// visualBudget is the spending policy: a monthly ceiling and a ceiling per request, in USD.
type visualBudget struct {
	MonthlyLimit float64 `json:"monthly_limit"`
	MaxRequest   float64 `json:"max_request"`
	Spent        float64 `json:"spent"`
	Remaining    float64 `json:"remaining"`
}

func envUSD(name string, fallback float64) float64 {
	if value, err := strconv.ParseFloat(strings.TrimSpace(os.Getenv(name)), 64); err == nil && value >= 0 {
		return value
	}
	return fallback
}

// monthlySpend sums the quoted price of this calendar month's requests that Higgsfield charges for.
// Failed, moderated, canceled and discarded requests cost nothing and are left out.
func monthlySpend(app core.App) (float64, error) {
	start := time.Now().UTC()
	start = time.Date(start.Year(), start.Month(), 1, 0, 0, 0, 0, time.UTC)
	var row struct {
		Total sql.NullFloat64 `db:"total"`
	}
	err := app.DB().NewQuery(
		`SELECT SUM(estimate_usd) AS total FROM visual_generations WHERE status IN ('queued', 'completed') AND created >= {:start}`,
	).Bind(dbx.Params{"start": start.Format(types.DefaultDateLayout)}).One(&row)
	return row.Total.Float64, err
}

func currentBudget(app core.App) (visualBudget, error) {
	budget := visualBudget{
		MonthlyLimit: envUSD("HIGGSFIELD_MONTHLY_BUDGET_USD", 20),
		MaxRequest:   envUSD("HIGGSFIELD_MAX_REQUEST_USD", 2),
	}
	spent, err := monthlySpend(app)
	budget.Spent = math.Round(spent*1000) / 1000
	budget.Remaining = math.Max(0, math.Round((budget.MonthlyLimit-spent)*1000)/1000)
	return budget, err
}

func RegisterPostVisualRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		auth := apis.RequireAuth("users")
		e.Router.GET("/api/visuals/generators", listVisualGenerators).Bind(auth)
		e.Router.GET("/api/visuals/budget", getVisualBudget).Bind(auth)
		e.Router.POST("/api/calendar/posts/{id}/visual/prepare", prepareVisual).Bind(auth, apis.BodyLimit(1<<16))
		e.Router.POST("/api/calendar/posts/{id}/visual/confirm", confirmVisual).Bind(auth, apis.BodyLimit(1<<16))
		e.Router.POST("/api/calendar/posts/{id}/visual/discard", discardVisual).Bind(auth, apis.BodyLimit(1<<16))
		e.Router.POST("/api/calendar/posts/{id}/visual/cancel", cancelVisual).Bind(auth)
		if err := e.Next(); err != nil {
			return err
		}
		// Pick up generations that were still running when the server last stopped.
		resumeVisualGenerations(e.App)
		return nil
	})
}

func listVisualGenerators(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "calendar"); err != nil {
		return err
	}
	type option struct {
		visualGenerator
		Formats []string `json:"formats"`
	}
	formats := []string{"post", "carousel", "article", "blog", "thread", "story", "reel"}
	list := make([]option, 0, len(visualGenerators))
	for _, generator := range visualGenerators {
		offered := []string{}
		for _, format := range formats {
			if generator.offeredFor(format) {
				offered = append(offered, format)
			}
		}
		list = append(list, option{visualGenerator: generator, Formats: offered})
	}
	defaults := map[string]string{}
	for _, format := range formats {
		defaults[format] = defaultGenerator(format)
	}
	return e.JSON(http.StatusOK, map[string]any{"generators": list, "defaults": defaults})
}

func getVisualBudget(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "calendar"); err != nil {
		return err
	}
	budget, err := currentBudget(e.App)
	if err != nil {
		return e.InternalServerError("Could not read the visual budget.", err)
	}
	return e.JSON(http.StatusOK, budget)
}

func loadVisualPost(e *core.RequestEvent) (*core.Record, error) {
	if err := RequireUserModule(e, "calendar"); err != nil {
		return nil, err
	}
	post, err := e.App.FindRecordById("social_posts", e.Request.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, e.NotFoundError("Post not found.", nil)
	}
	if err != nil {
		return nil, e.InternalServerError("Could not load the post.", err)
	}
	return post, nil
}

// prepareVisual does everything short of spending: Claude writes the prompt, references are
// uploaded, and Higgsfield quotes the exact price. The user then confirms or discards.
func prepareVisual(e *core.RequestEvent) error {
	var options visualOptions
	if err := e.BindBody(&options); err != nil {
		return e.BadRequestError("Invalid visual request.", err)
	}
	post, err := loadVisualPost(e)
	if post == nil {
		return err
	}
	switch {
	case post.GetString("status") == "scheduled" || post.GetString("status") == "published":
		return e.JSON(http.StatusConflict, map[string]string{"message": "Unschedule this post before changing its visual."})
	case post.GetString("visual_status") == "generating":
		return e.JSON(http.StatusConflict, map[string]string{"message": "A visual is already being generated for this post."})
	}
	format := post.GetString("format")
	if options.Generator == "" {
		options.Generator = defaultGenerator(format)
	}
	generator, ok := findGenerator(options.Generator)
	if !ok || !generator.offeredFor(format) {
		return e.BadRequestError("That generator is not available for a "+format+".", nil)
	}
	options = generator.normalize(options)
	client, err := newHiggsfieldClient()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}
	config, err := loadAITemplateConfig()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}

	ctx, cancel := contextWithTimeout(e.Request.Context(), 4*time.Minute)
	defer cancel()
	refs, err := gatherReferences(ctx, e.App, client, post, generator, options)
	if err != nil {
		return e.JSON(http.StatusBadGateway, map[string]string{"message": "Could not send the reference media to Higgsfield: " + err.Error()})
	}
	if generator.StartImage && refs.start == "" {
		return e.BadRequestError("This generator animates a start frame: generate an image visual first, or add a reference image.", nil)
	}
	if generator.NeedsRefs && len(refs.images)+len(refs.videos) == 0 {
		return e.BadRequestError("This generator needs at least one reference image or video on the post.", nil)
	}

	context := visualContext(e.App, post)
	aspect := visualAspectRatio(post.GetString("platform"), format)
	design := loadDesignSystem(e.App)
	content, err := runCampaignModel(e, config, 120*time.Second, func(useSkill bool, knowledge string) []aiTemplateMessage {
		return visualPromptMessages(context, design, options.Instruction, aspect, generator, knowledge, useSkill)
	})
	var brief visualBrief
	if err == nil {
		brief, err = parseVisualBrief(content)
	}
	if err != nil {
		e.App.Logger().Error("Visual prompt failed", "post", post.Id, "error", err)
		return e.JSON(http.StatusBadGateway, map[string]string{"message": "Could not write the visual brief. Try again, or check the server AI configuration."})
	}

	body := generator.build(generatorInput{
		Prompt: brief.Prompt, Images: refs.images, Videos: refs.videos, StartImage: refs.start,
		Aspect: aspect, Audience: channelAudience(e.App, post), Options: options,
	})
	usd, err := client.estimate(ctx, generator.endpoint, body)
	if err != nil {
		return e.JSON(http.StatusBadGateway, map[string]string{"message": "Higgsfield could not price this request, so nothing was generated: " + err.Error()})
	}
	collection, err := e.App.FindCollectionByNameOrId("visual_generations")
	if err != nil {
		return e.InternalServerError("Visual log is not set up.", err)
	}
	generation := core.NewRecord(collection)
	generation.Set("post", post.Id)
	generation.Set("generator", generator.Key)
	generation.Set("params", map[string]any{"body": body, "summary": brief.Summary, "options": options})
	generation.Set("estimate_usd", usd)
	generation.Set("status", "prepared")
	generation.Set("created_by", e.Auth.GetString("username"))
	if err := e.App.Save(generation); err != nil {
		return e.InternalServerError("Could not record the prepared visual.", err)
	}
	budget, err := currentBudget(e.App)
	if err != nil {
		return e.InternalServerError("Could not read the visual budget.", err)
	}
	return e.JSON(http.StatusOK, map[string]any{
		"generation_id": generation.Id, "usd": usd, "summary": brief.Summary, "prompt": brief.Prompt,
		"generator": generator.Key, "references": map[string]int{"images": len(refs.images), "videos": len(refs.videos)},
		"has_start_image": refs.start != "", "budget": budget,
	})
}

type preparedRequest struct {
	Body    map[string]any `json:"body"`
	Summary string         `json:"summary"`
}

// confirmVisual spends: it re-checks the caps, locks the post, and submits exactly the request
// that was priced, using the generation id as idempotency key so a retry cannot charge twice.
func confirmVisual(e *core.RequestEvent) error {
	var input struct {
		GenerationID string `json:"generation_id"`
		Prompt       string `json:"prompt"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid visual request.", err)
	}
	post, err := loadVisualPost(e)
	if post == nil {
		return err
	}
	generation, err := e.App.FindRecordById("visual_generations", input.GenerationID)
	if err != nil || generation.GetString("post") != post.Id {
		return e.NotFoundError("Prepared visual not found.", nil)
	}
	if generation.GetString("status") != "prepared" {
		return e.JSON(http.StatusConflict, map[string]string{"message": "This visual was already sent or discarded."})
	}
	if time.Since(generation.GetDateTime("created").Time()) > preparedLifetime {
		generation.Set("status", "discarded")
		_ = e.App.Save(generation)
		return e.JSON(http.StatusConflict, map[string]string{"message": "This price quote expired. Prepare the visual again."})
	}
	generator, ok := findGenerator(generation.GetString("generator"))
	if !ok {
		return e.BadRequestError("Unknown generator.", nil)
	}
	var prepared preparedRequest
	if err := generation.UnmarshalJSONField("params", &prepared); err != nil || prepared.Body == nil {
		return e.InternalServerError("The prepared request is unreadable.", err)
	}
	client, err := newHiggsfieldClient()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}
	ctx, cancel := contextWithTimeout(e.Request.Context(), 90*time.Second)
	defer cancel()

	usd := generation.GetFloat("estimate_usd")
	if prompt := truncate(strings.TrimSpace(input.Prompt), 5_000); prompt != "" && prompt != prepared.Body["prompt"] {
		// An edited prompt is priced again so the cap check uses the real amount.
		prepared.Body["prompt"] = prompt
		if usd, err = client.estimate(ctx, generator.endpoint, prepared.Body); err != nil {
			return e.JSON(http.StatusBadGateway, map[string]string{"message": "Higgsfield could not price the edited prompt: " + err.Error()})
		}
		generation.Set("estimate_usd", usd)
		generation.Set("params", map[string]any{"body": prepared.Body, "summary": prepared.Summary})
	}

	budgetMu.Lock()
	budget, err := currentBudget(e.App)
	if err != nil {
		budgetMu.Unlock()
		return e.InternalServerError("Could not read the visual budget.", err)
	}
	switch {
	case usd > budget.MaxRequest:
		budgetMu.Unlock()
		return e.JSON(http.StatusPaymentRequired, map[string]string{"message": fmt.Sprintf("This visual costs $%.3f, above the $%.2f limit per request. Pick a cheaper option.", usd, budget.MaxRequest)})
	case usd > budget.Remaining:
		budgetMu.Unlock()
		return e.JSON(http.StatusPaymentRequired, map[string]string{"message": fmt.Sprintf("This visual costs $%.3f but only $%.3f of this month's $%.2f budget is left.", usd, budget.Remaining, budget.MonthlyLimit)})
	}
	if !claimPostForVisual(e.App, post.Id) {
		budgetMu.Unlock()
		return e.JSON(http.StatusConflict, map[string]string{"message": "A visual is already being generated for this post."})
	}
	// Reserve the spend before submitting, so a concurrent request sees it.
	generation.Set("status", "queued")
	if err := e.App.Save(generation); err != nil {
		budgetMu.Unlock()
		releasePostVisual(e.App, post.Id, "")
		return e.InternalServerError("Could not reserve the visual budget.", err)
	}
	budgetMu.Unlock()

	requestID, err := client.submit(ctx, generator.endpoint, prepared.Body, generation.Id)
	if err != nil {
		generation.Set("status", "failed")
		generation.Set("error", err.Error())
		_ = e.App.Save(generation)
		releasePostVisual(e.App, post.Id, "")
		e.App.Logger().Error("Higgsfield submit failed", "post", post.Id, "error", err)
		return e.JSON(http.StatusBadGateway, map[string]string{"message": "Higgsfield did not accept the request: " + err.Error()})
	}
	generation.Set("request_id", requestID)
	_ = e.App.Save(generation)

	post, err = e.App.FindRecordById("social_posts", post.Id)
	if err != nil {
		return e.InternalServerError("Could not reload the post.", err)
	}
	post.Set("visual_request_id", requestID)
	post.Set("visual_prompt", prepared.Body["prompt"])
	post.Set("visual_generator", generator.Key)
	if err := e.App.Save(post); err != nil {
		e.App.Logger().Error("Could not record the visual request", "post", post.Id, "error", err)
	}
	startVisualWorker(e.App, client, post.Id, requestID)
	return e.JSON(http.StatusAccepted, map[string]any{"status": "generating", "usd": usd})
}

func discardVisual(e *core.RequestEvent) error {
	var input struct {
		GenerationID string `json:"generation_id"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid request.", err)
	}
	post, err := loadVisualPost(e)
	if post == nil {
		return err
	}
	generation, err := e.App.FindRecordById("visual_generations", input.GenerationID)
	if err == nil && generation.GetString("post") == post.Id && generation.GetString("status") == "prepared" {
		generation.Set("status", "discarded")
		_ = e.App.Save(generation)
	}
	return e.NoContent(http.StatusNoContent)
}

// cancelVisual stops a render that Higgsfield has not started yet, which refunds it.
func cancelVisual(e *core.RequestEvent) error {
	post, err := loadVisualPost(e)
	if post == nil {
		return err
	}
	requestID := post.GetString("visual_request_id")
	if post.GetString("visual_status") != "generating" || requestID == "" {
		return e.JSON(http.StatusConflict, map[string]string{"message": "Nothing is being generated for this post."})
	}
	client, err := newHiggsfieldClient()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}
	ctx, cancel := contextWithTimeout(e.Request.Context(), 30*time.Second)
	defer cancel()
	if err := client.cancel(ctx, requestID); err != nil {
		return e.JSON(http.StatusConflict, map[string]string{"message": "Higgsfield has already started rendering, so it can no longer be cancelled."})
	}
	setGenerationStatus(e.App, requestID, "canceled", "")
	releasePostVisual(e.App, post.Id, "")
	return e.JSON(http.StatusOK, map[string]string{"status": "canceled"})
}

// claimPostForVisual atomically marks the post as generating; it fails if it already is.
func claimPostForVisual(app core.App, postID string) bool {
	result, err := app.DB().NewQuery(
		`UPDATE social_posts SET visual_status = 'generating', visual_error = '' WHERE id = {:id} AND COALESCE(visual_status, '') != 'generating'`,
	).Bind(dbx.Params{"id": postID}).Execute()
	if err != nil {
		return false
	}
	rows, err := result.RowsAffected()
	return err == nil && rows == 1
}

// releasePostVisual ends a generation without a new output: with a message it records a failure,
// otherwise it returns the post to its previous state.
func releasePostVisual(app core.App, postID, message string) {
	post, err := app.FindRecordById("social_posts", postID)
	if err != nil {
		return
	}
	switch {
	case message != "":
		post.Set("visual_status", "failed")
	case post.GetString("visual") != "" || post.GetString("video") != "":
		post.Set("visual_status", "ready")
	default:
		post.Set("visual_status", "")
	}
	post.Set("visual_error", message)
	if err := app.Save(post); err != nil {
		app.Logger().Error("Could not update the post visual state", "post", postID, "error", err)
	}
}

func setGenerationStatus(app core.App, requestID, status, message string) {
	generation, err := app.FindFirstRecordByFilter("visual_generations", "request_id = {:id}", dbx.Params{"id": requestID})
	if err != nil {
		return
	}
	generation.Set("status", status)
	generation.Set("error", message)
	_ = app.Save(generation)
}

func contextWithTimeout(parent context.Context, timeout time.Duration) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(parent), timeout)
}

type uploadedReferences struct {
	images []string
	videos []string
	start  string
}

// gatherReferences uploads what this generation may use, within the generator's limits: the post's
// own reference images and videos first, then the current visual if asked, then the brand library.
func gatherReferences(ctx context.Context, app core.App, client *higgsfieldClient, post *core.Record, generator visualGenerator, options visualOptions) (uploadedReferences, error) {
	var refs uploadedReferences
	fsys, err := app.NewFilesystem()
	if err != nil {
		return refs, err
	}
	defer fsys.Close()
	upload := func(record *core.Record, name string) (string, error) {
		reader, err := fsys.GetReader(record.BaseFilesPath() + "/" + name)
		if err != nil {
			return "", err
		}
		defer reader.Close()
		data, err := io.ReadAll(io.LimitReader(reader, 101<<20))
		if err != nil {
			return "", err
		}
		return client.uploadReference(ctx, data, mediaContentType(name))
	}
	maxImages := generator.MaxImages
	if generator.StartImage {
		maxImages = 1 // image-to-video takes one start frame
	}

	if options.UseCurrentVisual && post.GetString("visual") != "" && maxImages > 0 {
		url, err := upload(post, post.GetString("visual"))
		if err != nil {
			return refs, err
		}
		refs.images = append(refs.images, url)
	}
	for _, name := range post.GetStringSlice("references") {
		isVideo := mediaContentType(name) == "video/mp4"
		if (isVideo && len(refs.videos) >= generator.MaxVideos) || (!isVideo && len(refs.images) >= maxImages) {
			continue
		}
		url, err := upload(post, name)
		if err != nil {
			return refs, err
		}
		if isVideo {
			refs.videos = append(refs.videos, url)
		} else {
			refs.images = append(refs.images, url)
		}
	}
	if options.UseBrandReferences && len(refs.images) < maxImages && !generator.StartImage {
		assets, err := app.FindRecordsByFilter("brand_assets", "is_active = true", "sort_order,created", min(maxBrandReferences, maxImages-len(refs.images)), 0)
		if err != nil {
			return refs, err
		}
		for _, asset := range assets {
			url, err := upload(asset, asset.GetString("image"))
			if err != nil {
				return refs, err
			}
			refs.images = append(refs.images, url)
		}
	}
	if generator.StartImage && len(refs.images) > 0 {
		refs.start, refs.images = refs.images[0], nil
	}
	return refs, nil
}

func mediaContentType(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	case ".mp4":
		return "video/mp4"
	default:
		return "image/jpeg"
	}
}

// channelAudience is the audience the campaign planned for this post's platform.
func channelAudience(app core.App, post *core.Record) string {
	campaign, err := app.FindRecordById("marketing_campaigns", post.GetString("campaign"))
	if err != nil {
		return ""
	}
	var workflow campaignWorkflowState
	if campaign.UnmarshalJSONField("workflow", &workflow) != nil {
		return ""
	}
	for _, channel := range workflow.Channels {
		if channel.Platform == post.GetString("platform") {
			return channel.Audience
		}
	}
	return ""
}

// visualAspectRatio picks the frame each platform shows best, within the ratios Higgsfield accepts.
func visualAspectRatio(platform, format string) string {
	switch {
	case format == "story" || format == "reel":
		return "9:16"
	case platform == "instagram":
		return "3:4"
	case platform == "linkedin" && format == "carousel":
		return "1:1"
	default:
		return "16:9"
	}
}

// visualContext is what the art director needs to know about the post.
func visualContext(app core.App, post *core.Record) map[string]any {
	context := map[string]any{
		"post": map[string]string{
			"platform": platformLabels[post.GetString("platform")], "format": post.GetString("format"),
			"copy": post.GetString("copy"), "visual_brief": post.GetString("visual_brief"),
		},
	}
	if entry, err := app.FindRecordById("calendar_entries", post.GetString("entry")); err == nil {
		context["calendar_entry"] = map[string]string{"title": entry.GetString("title"), "description": entry.GetString("description")}
	}
	if campaign, err := app.FindRecordById("marketing_campaigns", post.GetString("campaign")); err == nil {
		context["campaign"] = map[string]string{"name": campaign.GetString("name"), "objective": campaign.GetString("objective"), "purpose": campaign.GetString("purpose")}
	}
	return context
}

// loadDesignSystem returns the admin-maintained DESIGN.md, or "" when none is set.
func loadDesignSystem(app core.App) string {
	record, err := app.FindFirstRecordByFilter("design_settings", "name = 'default'")
	if err != nil {
		return ""
	}
	return record.GetString("design_md")
}

type visualBrief struct {
	Prompt  string `json:"prompt"`
	Summary string `json:"summary"`
}

func visualPromptMessages(context map[string]any, design, instruction, aspect string, generator visualGenerator, knowledge string, useSkill bool) []aiTemplateMessage {
	task := `Write one prompt for an image model that renders the visual for a social media post.
- Photographic or photoreal 3D render style; describe subject, composition, camera, lighting, materials, background and colour precisely.
- Frame for a ` + aspect + ` image and leave clean negative space where a headline could sit.`
	if generator.Kind == "video" {
		task = `Write one prompt for a video model that renders a short ` + aspect + ` clip for a social media reel or story.
- Describe the motion second by second: camera move, what moves in the scene, pacing, lighting changes. Keep it to one continuous shot.
- Photoreal, premium, calm motion; no fast cuts.`
		if generator.StartImage {
			task += "\n- The clip starts from a provided start frame: describe how that frame comes alive; do not describe a different scene."
		}
	}
	system := `You are THOB's art director. ` + task + `

The result must belong to THOB's brand as defined in the DESIGN SYSTEM: its mood, light, palette (one Ember accent on near-black or paper neutrals, no second accent hue), surfaces and restraint. It must support the post and THOB's business from the BUSINESS KNOWLEDGE: THOB makes photoreal 3D, configurators, kiosks and renders for premium brands, so favour premium product-first scenes, studio lighting and real-looking 3D renders over generic stock imagery.
Rules:
- Do not ask for any text, words, logos, client logos, UI text or watermarks.
- Do not show real people's faces unless the post needs a person; never imitate a real brand's products or packaging.
- If reference media are attached, they are THOB's or the user's references: match their look, product and style.
- Under 3000 characters; precise, not wordy.

Output ONLY a valid JSON object, without markdown or code fences:
{"prompt": "the prompt", "summary": "one sentence describing the planned visual"}`
	if design != "" {
		system += "\n\n=== DESIGN SYSTEM (THOB) ===\n" + design + "\n=== END DESIGN SYSTEM ==="
	}
	if knowledge != "" {
		system += "\n\n=== BUSINESS KNOWLEDGE (THOB) ===\n" + knowledge + "\n=== END BUSINESS KNOWLEDGE ==="
	}
	if useSkill {
		system += "\n\nUse the thob-campaign-manager skill for the business knowledge. Return only the JSON object described above."
	}
	data, _ := json.MarshalIndent(context, "", "  ")
	user := "Post that needs a visual:\n" + string(data)
	if strings.TrimSpace(instruction) != "" {
		user += "\n\nDirection from the user: " + strings.TrimSpace(instruction)
	}
	return []aiTemplateMessage{{Role: "system", Content: system}, {Role: "user", Content: user}}
}

func parseVisualBrief(content string) (visualBrief, error) {
	var brief visualBrief
	text := strings.TrimSpace(content)
	if start, end := strings.Index(text, "{"), strings.LastIndex(text, "}"); start >= 0 && end > start {
		text = text[start : end+1]
	}
	if err := json.Unmarshal([]byte(text), &brief); err != nil {
		return brief, errors.New("AI returned an empty or invalid visual brief")
	}
	brief.Prompt = truncate(strings.TrimSpace(brief.Prompt), 5_000)
	if brief.Prompt == "" {
		return brief, errors.New("AI returned no prompt")
	}
	return brief, nil
}

func outputExtension(contentType string) string {
	switch {
	case contentType == "image/jpeg":
		return ".jpg"
	case contentType == "image/webp":
		return ".webp"
	case strings.HasPrefix(contentType, "video/"):
		return ".mp4"
	default:
		return ".png"
	}
}

// finishVisualGeneration waits for Higgsfield, stores the output on the post, then deletes it from
// Higgsfield. A new visual changes what was approved, so an approved post goes back for approval.
func finishVisualGeneration(app core.App, client *higgsfieldClient, postID, requestID string) {
	ctx, cancel := context.WithTimeout(context.Background(), visualWaitLimit)
	defer cancel()
	current := func() *core.Record {
		post, err := app.FindRecordById("social_posts", postID)
		if err != nil || post.GetString("visual_request_id") != requestID {
			return nil // deleted, or replaced by a newer generation
		}
		return post
	}
	fail := func(status, message string) {
		setGenerationStatus(app, requestID, status, message)
		if current() != nil {
			releasePostVisual(app, postID, message)
		}
	}

	result, err := client.waitForResult(ctx, requestID)
	if err != nil {
		fail("failed", err.Error())
		return
	}
	switch result.Status {
	case "nsfw":
		fail("nsfw", "Higgsfield's content moderation rejected this. Try different direction (not charged).")
		return
	case "canceled":
		setGenerationStatus(app, requestID, "canceled", "")
		if current() != nil {
			releasePostVisual(app, postID, "")
		}
		return
	case "failed":
		fail("failed", "Higgsfield could not generate this (not charged).")
		return
	}

	post := current()
	if post == nil {
		setGenerationStatus(app, requestID, "completed", "")
		return
	}
	isVideo := false
	if generator, ok := findGenerator(post.GetString("visual_generator")); ok {
		isVideo = generator.Kind == "video"
	}
	outputURL, limit, field := "", int64(imageOutputLimit), "visual"
	if isVideo {
		outputURL, limit, field = result.Video.URL, videoOutputLimit, "video"
	} else if len(result.Images) > 0 {
		outputURL = result.Images[0].URL
	}
	if outputURL == "" {
		fail("completed", "Higgsfield finished without returning a file.")
		return
	}
	data, err := downloadMedia(ctx, outputURL, limit)
	if err != nil {
		fail("completed", err.Error())
		return
	}
	file, err := filesystem.NewFileFromBytes(data, field+outputExtension(http.DetectContentType(data)))
	if err != nil {
		fail("completed", "The generated file could not be stored.")
		return
	}
	if post = current(); post == nil {
		setGenerationStatus(app, requestID, "completed", "")
		return
	}
	post.Set(field, file)
	post.Set("visual_status", "ready")
	post.Set("visual_error", "")
	if post.GetString("status") == "approved" {
		post.Set("status", "in_review")
		post.Set("approved_by", "")
		post.Set("approved_at", "")
	}
	if err := app.Save(post); err != nil {
		app.Logger().Error("Could not store the generated visual", "post", postID, "error", err)
		fail("completed", "The generated file could not be stored.")
		return
	}
	setGenerationStatus(app, requestID, "completed", "")
	// Scoutr keeps its own copy; remove Higgsfield's so it is not left on their storage.
	if err := client.deleteRequest(ctx, requestID); err != nil {
		app.Logger().Warn("Could not delete Higgsfield request data", "request", requestID, "error", err)
	}
}

func resumeVisualGenerations(app core.App) {
	posts, err := app.FindRecordsByFilter("social_posts", "visual_status = 'generating'", "", 0, 0)
	if err != nil || len(posts) == 0 {
		return
	}
	client, clientErr := newHiggsfieldClient()
	for _, post := range posts {
		requestID := post.GetString("visual_request_id")
		switch {
		case clientErr != nil:
			releasePostVisual(app, post.Id, clientErr.Error())
		case requestID == "" || !requestPending(app, requestID):
			// Claimed but never submitted (the server stopped mid-request), or already settled.
			releasePostVisual(app, post.Id, "")
		default:
			startVisualWorker(app, client, post.Id, requestID)
		}
	}
}

func requestPending(app core.App, requestID string) bool {
	generation, err := app.FindFirstRecordByFilter("visual_generations", "request_id = {:id}", dbx.Params{"id": requestID})
	return err == nil && generation.GetString("status") == "queued"
}
