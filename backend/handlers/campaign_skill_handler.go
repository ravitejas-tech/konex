package handlers

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime/multipart"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"

	"github.com/thob/scoutr/backend/skills"
)

const (
	skillsAPIBase       = "https://api.anthropic.com/v1/skills"
	knowledgeSkillFile  = "references/thob-knowledge.md"
	maxSkillTurns       = 5
	skillResponseLimit  = 8 << 20
	codeExecutionTool   = "code_execution_20250825"
	skillRequestTimeout = 180 * time.Second
)

// knowledgeSkill is a Claude skill published from one knowledge base bucket. Its playbooks are
// embedded under its name; its knowledge file is generated from the bucket and carries the other
// buckets as background, so every skill learns from the whole knowledge base.
type knowledgeSkill struct {
	bucket string
	name   string
	// disableEnv switches the skill off at runtime when set to "off", falling back to inline prompts.
	disableEnv string
}

var knowledgeSkills = []knowledgeSkill{
	{bucket: "campaigns", name: "thob-campaign-manager", disableEnv: "CAMPAIGN_SKILL"},
	{bucket: "email_templates", name: "thob-email-writer", disableEnv: "EMAIL_SKILL"},
}

func skillForBucket(bucket string) (knowledgeSkill, bool) {
	for _, skill := range knowledgeSkills {
		if skill.bucket == bucket {
			return skill, true
		}
	}
	return knowledgeSkill{}, false
}

// requestedSkill resolves the ?bucket= query parameter, defaulting to the campaign bucket.
func requestedSkill(e *core.RequestEvent) (knowledgeSkill, error) {
	bucket := firstNonEmpty(e.Request.URL.Query().Get("bucket"), "campaigns")
	skill, ok := skillForBucket(bucket)
	if !ok {
		return skill, e.BadRequestError("Unknown knowledge bucket.", nil)
	}
	return skill, nil
}

func RegisterCampaignSkillRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.GET("/api/knowledge/skill", campaignSkillStatus).Bind(apis.RequireAuth("users"))
		e.Router.POST("/api/knowledge/skill/publish", publishCampaignSkill).Bind(apis.RequireAuth("users"))
		return e.Next()
	})
}

type skillFile struct {
	path string
	data []byte
}

// buildSkillFiles returns the embedded skill files plus a knowledge file generated from the
// active knowledge base entries, each under the skill's folder name.
func buildSkillFiles(app core.App, skill knowledgeSkill) ([]skillFile, string, error) {
	var files []skillFile
	err := fs.WalkDir(skills.FS, skill.name, func(name string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		data, err := skills.FS.ReadFile(name)
		if err != nil {
			return err
		}
		files = append(files, skillFile{path: name, data: data})
		return nil
	})
	if err != nil {
		return nil, "", fmt.Errorf("read embedded skill: %w", err)
	}
	knowledge := loadBrandKnowledgeFor(app, skill.bucket)
	if knowledge == "" {
		return nil, "", errors.New("the knowledge base has no active entries to publish")
	}
	doc := "# THOB knowledge\n\nGenerated from the Scoutr knowledge base. Edit it there, not here.\n\n" + knowledge + "\n"
	files = append(files, skillFile{path: path.Join(skill.name, knowledgeSkillFile), data: []byte(doc)})
	sum := sha256.Sum256([]byte(knowledge))
	return files, hex.EncodeToString(sum[:]), nil
}

func skillsAPIKey() (string, error) {
	config, err := loadAITemplateConfig()
	if err != nil {
		return "", err
	}
	if config.Provider != "anthropic" {
		return "", errors.New("Claude skills need LLM_PROVIDER=anthropic.")
	}
	return config.Key, nil
}

func skillsHTTPClient() *http.Client {
	return &http.Client{
		Timeout:       skillRequestTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

func campaignSkillStatus(e *core.RequestEvent) error {
	if err := RequireAdminRole(e); err != nil {
		return err
	}
	skill, err := requestedSkill(e)
	if err != nil {
		return err
	}
	_, hash, hashErr := buildSkillFiles(e.App, skill)
	_, keyErr := skillsAPIKey()
	status := map[string]any{"name": skill.name, "bucket": skill.bucket, "configured": keyErr == nil, "published": false, "up_to_date": false}
	if keyErr != nil {
		status["message"] = keyErr.Error()
	}
	record, err := e.App.FindFirstRecordByFilter("ai_skills", "name = {:name}", map[string]any{"name": skill.name})
	if err == nil {
		status["published"] = true
		status["published_at"] = record.GetString("published_at")
		status["up_to_date"] = hashErr == nil && record.GetString("content_hash") == hash
	} else if !errors.Is(err, sql.ErrNoRows) {
		return e.InternalServerError("Could not read skill status.", err)
	}
	return e.JSON(http.StatusOK, status)
}

// publishCampaignSkill uploads the bucket's skill to the Claude Skills API: a new skill the first
// time, a new version of the same skill afterwards, so the knowledge base re-syncs into it.
func publishCampaignSkill(e *core.RequestEvent) error {
	if err := RequireAdminRole(e); err != nil {
		return err
	}
	skill, err := requestedSkill(e)
	if err != nil {
		return err
	}
	key, err := skillsAPIKey()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}
	files, hash, err := buildSkillFiles(e.App, skill)
	if err != nil {
		return e.BadRequestError(err.Error(), nil)
	}

	existing, findErr := e.App.FindFirstRecordByFilter("ai_skills", "name = {:name}", map[string]any{"name": skill.name})
	if findErr != nil && !errors.Is(findErr, sql.ErrNoRows) {
		return e.InternalServerError("Could not read skill status.", findErr)
	}
	endpoint := skillsAPIBase
	if existing != nil {
		endpoint += "/" + existing.GetString("skill_id") + "/versions"
	}
	ctx, cancel := context.WithTimeout(e.Request.Context(), skillRequestTimeout)
	defer cancel()
	result, err := uploadSkill(ctx, skillsHTTPClient(), endpoint, key, files)
	if err != nil {
		e.App.Logger().Error("Skill publish failed", "error", err)
		return e.JSON(http.StatusBadGateway, map[string]string{"message": "Publishing the skill failed: " + err.Error()})
	}

	record := existing
	if record == nil {
		collection, err := e.App.FindCollectionByNameOrId("ai_skills")
		if err != nil {
			return e.InternalServerError("Skill registry is not set up.", err)
		}
		record = core.NewRecord(collection)
		record.Set("name", skill.name)
		record.Set("skill_id", result.ID)
	}
	record.Set("version_id", firstNonEmpty(result.LatestVersionID, result.ID))
	record.Set("content_hash", hash)
	record.Set("published_at", types.NowDateTime())
	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Skill was published but could not be recorded.", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"published": true, "up_to_date": true})
}

type skillUploadResult struct {
	ID              string `json:"id"`
	LatestVersionID string `json:"latest_version_id"`
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}

func uploadSkill(ctx context.Context, client *http.Client, endpoint, key string, files []skillFile) (skillUploadResult, error) {
	var result skillUploadResult
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	for _, file := range files {
		part, err := writer.CreateFormFile("files[]", file.path)
		if err != nil {
			return result, err
		}
		if _, err := part.Write(file.data); err != nil {
			return result, err
		}
	}
	if err := writer.Close(); err != nil {
		return result, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, &body)
	if err != nil {
		return result, errors.New("could not create skills request")
	}
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("x-api-key", key)
	req.Header.Set("anthropic-version", "2023-06-01")
	response, err := client.Do(req)
	if err != nil {
		return result, errors.New("skills request failed or timed out")
	}
	defer response.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(response.Body, skillResponseLimit))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return result, fmt.Errorf("Claude API returned HTTP %d: %s", response.StatusCode, apiErrorMessage(data))
	}
	if err := json.Unmarshal(data, &result); err != nil || result.ID == "" {
		return result, errors.New("Claude API returned an unexpected skills response")
	}
	return result, nil
}

// apiErrorMessage pulls the human message out of an Anthropic error body, without echoing request data.
func apiErrorMessage(data []byte) string {
	var parsed struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal(data, &parsed) == nil && parsed.Error.Message != "" {
		return parsed.Error.Message
	}
	return "no details"
}

// publishedSkillID returns the bucket skill's published id, or "" when skill use is unavailable
// (not published, switched off by its env var, or a provider other than Anthropic).
func publishedSkillID(app core.App, config aiTemplateConfig, bucket string) string {
	skill, ok := skillForBucket(bucket)
	if !ok || config.Provider != "anthropic" || strings.EqualFold(os.Getenv(skill.disableEnv), "off") {
		return ""
	}
	record, err := app.FindFirstRecordByFilter("ai_skills", "name = {:name}", map[string]any{"name": skill.name})
	if err != nil {
		return ""
	}
	return record.GetString("skill_id")
}

// callClaudeWithSkill runs one request with a custom skill and the code execution tool it needs,
// resuming paused turns in the same container until the model finishes. messages[0] is the system
// prompt; the rest is the conversation, oldest first, ending with the user's turn.
func callClaudeWithSkill(ctx context.Context, client *http.Client, config aiTemplateConfig, skillID string, messages []aiTemplateMessage) (string, error) {
	if len(messages) < 2 {
		return "", errors.New("skill request needs a system and a user message")
	}
	conversation := make([]any, 0, len(messages)-1)
	for _, message := range messages[1:] {
		conversation = append(conversation, map[string]any{"role": message.Role, "content": message.Content})
	}
	container := map[string]any{"skills": []any{map[string]any{"type": "custom", "skill_id": skillID, "version": "latest"}}}

	for turn := 0; turn < maxSkillTurns; turn++ {
		payload, err := json.Marshal(map[string]any{
			"model": config.Model, "max_tokens": 16000, "system": messages[0].Content,
			"messages": conversation, "container": container,
			"tools": []any{map[string]any{"type": codeExecutionTool, "name": "code_execution"}},
		})
		if err != nil {
			return "", err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.anthropic.com/v1/messages", bytes.NewReader(payload))
		if err != nil {
			return "", errors.New("could not create provider request")
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("x-api-key", config.Key)
		req.Header.Set("anthropic-version", "2023-06-01")
		response, err := client.Do(req)
		if err != nil {
			return "", errors.New("AI provider request failed or timed out")
		}
		data, _ := io.ReadAll(io.LimitReader(response.Body, skillResponseLimit))
		response.Body.Close()
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			return "", fmt.Errorf("AI provider returned HTTP %d: %s", response.StatusCode, apiErrorMessage(data))
		}
		var reply struct {
			Content    []json.RawMessage `json:"content"`
			StopReason string            `json:"stop_reason"`
			Container  struct {
				ID string `json:"id"`
			} `json:"container"`
		}
		if json.Unmarshal(data, &reply) != nil {
			return "", errors.New("AI provider returned invalid JSON")
		}
		if reply.StopReason == "pause_turn" {
			conversation = append(conversation, map[string]any{"role": "assistant", "content": reply.Content})
			container["id"] = reply.Container.ID
			continue
		}
		if reply.StopReason != "end_turn" {
			return "", fmt.Errorf("AI provider stopped with %q", reply.StopReason)
		}
		var text strings.Builder
		for _, raw := range reply.Content {
			var block struct{ Type, Text string }
			if json.Unmarshal(raw, &block) == nil && block.Type == "text" {
				text.WriteString(block.Text)
			}
		}
		return text.String(), nil
	}
	return "", errors.New("skill run did not finish")
}
