package handlers

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

type aiTemplateMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type aiTemplateRequest struct {
	Prompt         string              `json:"prompt"`
	LeadID         string              `json:"lead_id"`
	CampaignID     string              `json:"campaign_id"`
	History        []aiTemplateMessage `json:"history"`
	CurrentSubject string              `json:"current_subject"`
	CurrentBody    string              `json:"current_body"`
}

type aiTemplateResponse struct {
	Name    string  `json:"name"`
	Subject string  `json:"subject"`
	Body    string  `json:"body"`
	Reply   *string `json:"reply"`
}

type aiTemplateConfig struct {
	Provider string
	Model    string
	Key      string
}

func RegisterAITemplateRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.POST("/api/email-templates/generate", generateAITemplate).
			Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<20))
		return e.Next()
	})
}

func generateAITemplate(e *core.RequestEvent) error {
	var input aiTemplateRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid template generation request.", err)
	}
	if strings.TrimSpace(input.Prompt) == "" {
		return e.BadRequestError("Prompt cannot be empty.", nil)
	}
	for _, turn := range input.History {
		if turn.Role != "user" && turn.Role != "assistant" {
			return e.BadRequestError("History roles must be user or assistant.", nil)
		}
	}

	personalization := map[string]map[string]string{}
	for _, source := range []struct {
		key, collection, module, id string
		fields                      []string
	}{
		{"lead", "leads", "leads", input.LeadID, []string{"name", "company", "industry", "title", "status", "notes"}},
		{"campaign", "marketing_campaigns", "campaigns", input.CampaignID, []string{"name", "status", "description", "objective", "purpose", "expected_outputs"}},
	} {
		if source.id == "" {
			continue
		}
		allowed, err := UserHasModule(e.App, e.Auth, source.module)
		if err != nil {
			return e.InternalServerError("Could not resolve module access from role permissions.", err)
		}
		if !allowed {
			return e.ForbiddenError("You cannot access the selected "+source.key+".", nil)
		}
		record, err := e.App.FindRecordById(source.collection, source.id)
		if errors.Is(err, sql.ErrNoRows) {
			return e.NotFoundError("Selected "+source.key+" not found.", nil)
		}
		if err != nil {
			return e.InternalServerError("Could not load "+source.key+" context.", err)
		}
		fields := map[string]string{}
		for _, field := range source.fields {
			fields[field] = record.GetString(field)
		}
		personalization[source.key] = fields
	}

	config, err := loadAITemplateConfig()
	if err != nil {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"message": err.Error()})
	}
	sender := aiTemplateSenderName(e.Auth)
	result, err := runEmailModel(e, config, input, personalization, sender)
	if err != nil {
		e.App.Logger().Error("AI template generation failed", "provider", config.Provider, "error", err)
		return e.JSON(http.StatusBadGateway, map[string]string{
			"message": "AI template generation failed. Check the server provider configuration or try again later.",
		})
	}
	return e.JSON(http.StatusOK, result)
}

// emailSkillTimeout allows a skill run, which can take several code-execution turns.
const emailSkillTimeout = 150 * time.Second

// runEmailModel drafts the template. With the published email skill the knowledge travels in the
// skill; if that fails, or no skill exists, it falls back to the inline prompt with the knowledge
// base inlined, so drafting keeps working either way.
func runEmailModel(e *core.RequestEvent, config aiTemplateConfig, input aiTemplateRequest, personalization map[string]map[string]string, sender string) (aiTemplateResponse, error) {
	newClient := func(timeout time.Duration) *http.Client {
		return &http.Client{
			Timeout: timeout,
			// Never forward provider credentials to a redirect target.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		}
	}
	if skillID := publishedSkillID(e.App, config, "email_templates"); skillID != "" {
		ctx, cancel := context.WithTimeout(e.Request.Context(), emailSkillTimeout)
		defer cancel()
		messages := aiTemplateMessages(input, personalization, sender, "")
		messages[0].Content += "\n\nUse your THOB email writer skill: read its knowledge file before writing."
		content, err := callClaudeWithSkill(ctx, newClient(emailSkillTimeout), config, skillID, messages)
		if err == nil {
			var result aiTemplateResponse
			if result, err = parseAITemplate(content); err == nil {
				return result, nil
			}
		}
		e.App.Logger().Warn("Email skill drafting failed; using the inline prompt", "error", err)
	}
	ctx, cancel := context.WithTimeout(e.Request.Context(), 60*time.Second)
	defer cancel()
	return requestAITemplate(ctx, newClient(60*time.Second), config, aiTemplateMessages(input, personalization, sender, loadBrandKnowledgeFor(e.App, "email_templates")))
}

func loadAITemplateConfig() (aiTemplateConfig, error) {
	config := aiTemplateConfig{
		Provider: strings.ToLower(strings.TrimSpace(os.Getenv("LLM_PROVIDER"))),
		Model:    strings.TrimSpace(os.Getenv("LLM_MODEL")),
		Key:      strings.TrimSpace(os.Getenv("LLM_API_KEY")),
	}
	if config.Provider == "" {
		config.Provider = "google"
	}
	keyVars := map[string]string{
		"google": "GEMINI_API_KEY", "openai": "OPENAI_API_KEY", "anthropic": "ANTHROPIC_API_KEY",
		"mistral": "MISTRAL_API_KEY", "cohere": "COHERE_API_KEY",
	}
	keyVar, supported := keyVars[config.Provider]
	if !supported {
		return config, errors.New("Unsupported LLM_PROVIDER. Use google, openai, anthropic, mistral, or cohere.")
	}
	if config.Model == "" {
		if config.Provider != "google" {
			return config, errors.New("LLM_MODEL must be set for the configured provider.")
		}
		config.Model = "gemini-2.5-flash"
	}
	prefix := config.Provider + "/"
	if config.Provider == "google" {
		prefix = "gemini/"
	}
	config.Model = strings.TrimPrefix(config.Model, prefix)
	if config.Model == "" {
		return config, errors.New("LLM_MODEL cannot be empty.")
	}
	if config.Key == "" {
		config.Key = strings.TrimSpace(os.Getenv(keyVar))
	}
	if config.Key == "" {
		return config, fmt.Errorf("AI generation is not configured: set LLM_API_KEY or %s on the server.", keyVar)
	}
	return config, nil
}

// aiTemplateSenderName is the logged-in user's display name, falling back to their username.
func aiTemplateSenderName(auth *core.Record) string {
	if auth == nil {
		return ""
	}
	if name := strings.TrimSpace(auth.GetString("name")); name != "" {
		return name
	}
	return strings.TrimSpace(auth.GetString("username"))
}

// aiTemplateMessages builds the email prompt. knowledge is the knowledge base from every bucket;
// it is empty when the store has no active entries.
func aiTemplateMessages(input aiTemplateRequest, personalization map[string]map[string]string, senderName, knowledge string) []aiTemplateMessage {
	signOff := "- Sign off with {sender_name}; never invent a sender name."
	if senderName != "" {
		signOff = "- The email is written by the logged-in user, " + senderName + ". Sign off with exactly that name, " +
			"never {sender_name}, another placeholder, or an invented name."
	}
	placeholderRules := `PERSONALIZATION - NO specific lead is linked (THIS IS A REUSABLE TEMPLATE):
- Address the recipient with {name}, never an invented name or "there".
- Use {company}, {title}, and {industry} for recipient details; never invent concrete values.
- All four exact recipient tokens must appear literally in the body, curly braces included.
- A template with zero placeholders is WRONG; it cannot be reused.
` + signOff
	if _, hasLead := personalization["lead"]; hasLead {
		placeholderRules = `PERSONALIZATION - a specific lead IS linked:
- Use the lead's REAL name, company, title, and industry directly in the copy.
- Do NOT use {name}, {company}, {title}, or {industry} placeholders.
` + signOff
	}
	system := `You are Scoutr's Expert AI Email Copywriter for a premium B2B marketing automation platform.
Write high-converting, professional, deeply personalized sales/marketing emails.

CRITICAL - Context Usage Rules:
- If lead context is provided, use their name, company, title, industry, and notes naturally.
- If campaign context is provided, align the angle, tone, subject, and call-to-action with its objective and purpose.
- Combine both contexts when provided. Without context, use only the user's prompt.

CONVERSATION - when asked to adjust, refine, or rewrite, edit your most recent draft.
Keep what works and change only what was requested; do not start over.

` + placeholderRules + `

Output ONLY a valid JSON object, without markdown or code fences:
{
  "name": "A short descriptive template name reflecting any lead/campaign context",
  "subject": "The email subject line, personalized when context is available",
  "body": "The full HTML email body using <p>, <strong>, <br>, <a> tags",
  "reply": "A friendly first-person chat message (1-2 sentences) describing exactly what you wrote or changed this turn. Do not include the email body here."
}`
	if knowledge != "" {
		system += `

BUSINESS KNOWLEDGE - the truth about the sender's company (THOB, thob.studio):
- Use only the services, claims, audiences, proof and tone it states. Never invent prices, statistics, clients or features, and never offer anything listed as coming soon or planned as available.
- Follow the email template knowledge for structure, voice, calls to action and signature. The campaign knowledge is background on the business.
- Lessons learned there come from real results; prefer them over generic best practice.

=== KNOWLEDGE BASE ===
` + knowledge + `
=== END KNOWLEDGE BASE ===`
	}
	parts := []string{"User Prompt: " + input.Prompt}
	if strings.TrimSpace(input.CurrentSubject) != "" || strings.TrimSpace(input.CurrentBody) != "" {
		parts = append(parts, "=== CURRENT TEMPLATE OPEN IN THE EDITOR (edit THIS) ===\n"+
			"Subject: "+input.CurrentSubject+"\nBody (HTML):\n"+input.CurrentBody+
			"\n=======================================================\n"+
			"The user's request refers to the template above. Modify it as asked and return the FULL updated template; keep everything not explicitly asked to change.")
	}
	if len(personalization) > 0 {
		// This map contains strings only and is always JSON serializable.
		data, _ := json.MarshalIndent(personalization, "", "  ")
		parts = append(parts, "=== CONTEXT TO USE FOR PERSONALIZATION ===\n"+string(data)+
			"\n==========================================\nIMPORTANT: Use every provided field to personalize the email. Do not ignore any details.")
	}
	messages := []aiTemplateMessage{{Role: "system", Content: system}}
	for _, turn := range input.History {
		if (turn.Role == "user" || turn.Role == "assistant") && turn.Content != "" {
			messages = append(messages, turn)
		}
	}
	return append(messages, aiTemplateMessage{Role: "user", Content: strings.Join(parts, "\n\n")})
}

func requestAITemplate(ctx context.Context, client *http.Client, config aiTemplateConfig, messages []aiTemplateMessage) (aiTemplateResponse, error) {
	content, err := callLLM(ctx, client, config, messages)
	if err != nil {
		return aiTemplateResponse{}, err
	}
	return parseAITemplate(content)
}

// callLLM sends messages (first one is the system prompt) to the configured provider and returns the raw text reply.
func callLLM(ctx context.Context, client *http.Client, config aiTemplateConfig, messages []aiTemplateMessage) (string, error) {
	var result string
	endpoint := ""
	payload := map[string]any{"model": config.Model, "messages": messages}
	switch config.Provider {
	case "google":
		endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" + url.PathEscape(config.Model) + ":generateContent"
		contents := make([]map[string]any, 0, len(messages)-1)
		for _, message := range messages[1:] {
			role := message.Role
			if role == "assistant" {
				role = "model"
			}
			contents = append(contents, map[string]any{"role": role, "parts": []map[string]string{{"text": message.Content}}})
		}
		payload = map[string]any{
			"systemInstruction": map[string]any{"parts": []map[string]string{{"text": messages[0].Content}}},
			"contents":          contents, "generationConfig": map[string]string{"responseMimeType": "application/json"},
		}
	case "openai":
		endpoint = "https://api.openai.com/v1/chat/completions"
	case "mistral":
		endpoint = "https://api.mistral.ai/v1/chat/completions"
	case "anthropic":
		endpoint = "https://api.anthropic.com/v1/messages"
		payload["system"] = messages[0].Content
		payload["messages"] = messages[1:]
		payload["max_tokens"] = 16000
	case "cohere":
		endpoint = "https://api.cohere.com/v2/chat"
	default:
		return result, errors.New("unsupported AI provider")
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return result, fmt.Errorf("encode provider request: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(data))
	if err != nil {
		return result, errors.New("could not create provider request")
	}
	req.Header.Set("Content-Type", "application/json")
	switch config.Provider {
	case "google":
		req.Header.Set("x-goog-api-key", config.Key)
	case "anthropic":
		req.Header.Set("x-api-key", config.Key)
		req.Header.Set("anthropic-version", "2023-06-01")
	default:
		req.Header.Set("Authorization", "Bearer "+config.Key)
	}
	response, err := client.Do(req)
	if err != nil {
		// Do not log transport errors: they can contain credential-bearing headers or URLs.
		return result, errors.New("AI provider request failed or timed out")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return result, fmt.Errorf("AI provider returned HTTP %d", response.StatusCode)
	}
	data, err = io.ReadAll(io.LimitReader(response.Body, (2<<20)+1))
	if err != nil || len(data) > 2<<20 {
		return result, errors.New("could not read AI provider response or response exceeded 2 MiB")
	}
	var envelope struct {
		Choices []struct {
			Message      struct{ Content string }
			FinishReason string `json:"finish_reason"`
		}
		Candidates []struct {
			Content      struct{ Parts []struct{ Text string } }
			FinishReason string `json:"finishReason"`
		}
		Content      []struct{ Type, Text string }
		Message      struct{ Content []struct{ Type, Text string } }
		StopReason   string `json:"stop_reason"`
		FinishReason string `json:"finish_reason"`
	}
	if json.Unmarshal(data, &envelope) != nil {
		return result, errors.New("AI provider returned invalid JSON")
	}
	var content strings.Builder
	switch config.Provider {
	case "google":
		if len(envelope.Candidates) > 0 && envelope.Candidates[0].FinishReason == "STOP" {
			for _, part := range envelope.Candidates[0].Content.Parts {
				content.WriteString(part.Text)
			}
		}
	case "anthropic":
		if envelope.StopReason == "end_turn" {
			for _, part := range envelope.Content {
				if part.Type == "text" {
					content.WriteString(part.Text)
				}
			}
		}
	case "cohere":
		if envelope.FinishReason == "COMPLETE" {
			for _, part := range envelope.Message.Content {
				if part.Type == "text" {
					content.WriteString(part.Text)
				}
			}
		}
	default:
		if len(envelope.Choices) > 0 && envelope.Choices[0].FinishReason == "stop" {
			content.WriteString(envelope.Choices[0].Message.Content)
		}
	}
	return content.String(), nil
}

func parseAITemplate(content string) (aiTemplateResponse, error) {
	var result aiTemplateResponse
	text := strings.TrimSpace(content)
	if strings.HasPrefix(text, "```") {
		text = strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(strings.TrimPrefix(text, "```json"), "```"), "```"))
	}
	if !strings.HasPrefix(text, "{") {
		start, end := strings.Index(text, "{"), strings.LastIndex(text, "}")
		if start >= 0 && end > start {
			text = text[start : end+1]
		}
	}
	if err := json.Unmarshal([]byte(text), &result); err != nil {
		return result, errors.New("AI returned an empty, blocked, truncated, or invalid template response")
	}
	if strings.TrimSpace(result.Name) == "" || strings.TrimSpace(result.Subject) == "" || strings.TrimSpace(result.Body) == "" {
		return result, errors.New("AI response is missing a template name, subject, or body")
	}
	return result, nil
}
