package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	_ "github.com/thob/scoutr/backend/migrations"
)

type aiTemplateTransport func(*http.Request) (*http.Response, error)

func (f aiTemplateTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

const aiTemplateTestJSON = `{"name":"Follow-up","subject":"Hello","body":"<p>Hi {name}</p>","reply":"Refined the draft."}`

func aiTemplateProviderResponse(provider, content string) string {
	var envelope any
	switch provider {
	case "google":
		envelope = map[string]any{"candidates": []any{map[string]any{
			"content": map[string]any{"parts": []any{map[string]string{"text": content}}}, "finishReason": "STOP",
		}}}
	case "anthropic":
		envelope = map[string]any{"content": []any{map[string]string{"type": "text", "text": content}}, "stop_reason": "end_turn"}
	case "cohere":
		envelope = map[string]any{"message": map[string]any{"content": []any{map[string]string{"type": "text", "text": content}}}, "finish_reason": "COMPLETE"}
	default:
		envelope = map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": content}, "finish_reason": "stop"}}}
	}
	data, _ := json.Marshal(envelope)
	return string(data)
}

func TestAITemplateProviders(t *testing.T) {
	for _, test := range []struct{ provider, host, authHeader, authValue string }{
		{"google", "generativelanguage.googleapis.com", "x-goog-api-key", "test-key"},
		{"openai", "api.openai.com", "Authorization", "Bearer test-key"},
		{"mistral", "api.mistral.ai", "Authorization", "Bearer test-key"},
		{"anthropic", "api.anthropic.com", "x-api-key", "test-key"},
		{"cohere", "api.cohere.com", "Authorization", "Bearer test-key"},
	} {
		t.Run(test.provider, func(t *testing.T) {
			messages := []aiTemplateMessage{{"system", "system rules"}, {"user", "first"}, {"assistant", "draft"}, {"user", "refine"}}
			client := &http.Client{Transport: aiTemplateTransport(func(r *http.Request) (*http.Response, error) {
				if r.URL.Host != test.host || r.Method != http.MethodPost || r.URL.RawQuery != "" {
					t.Fatalf("unexpected provider URL/method: %s %s", r.Method, r.URL)
				}
				if r.Header.Get(test.authHeader) != test.authValue {
					t.Fatal("missing provider authentication")
				}
				var payload map[string]any
				if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
					t.Fatal(err)
				}
				if test.provider != "google" && payload["model"] != "test-model" {
					t.Fatalf("model not forwarded: %+v", payload)
				}
				switch test.provider {
				case "google":
					contents := payload["contents"].([]any)
					if len(contents) != 3 || contents[1].(map[string]any)["role"] != "model" || payload["systemInstruction"] == nil {
						t.Fatal("Google history/system conversion failed")
					}
				case "anthropic":
					if payload["system"] != "system rules" || len(payload["messages"].([]any)) != 3 || payload["max_tokens"] == nil {
						t.Fatal("Anthropic history/system conversion failed")
					}
				default:
					if len(payload["messages"].([]any)) != 4 {
						t.Fatal("conversation was not preserved")
					}
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(aiTemplateProviderResponse(test.provider, aiTemplateTestJSON)))}, nil
			})}
			result, err := requestAITemplate(context.Background(), client, aiTemplateConfig{test.provider, "test-model", "test-key"}, messages)
			if err != nil || result.Subject != "Hello" || result.Reply == nil || *result.Reply != "Refined the draft." {
				t.Fatalf("result = %+v, error = %v", result, err)
			}
		})
	}
}

func TestAITemplateProviderErrors(t *testing.T) {
	for _, test := range []struct {
		name, body string
		status     int
	}{
		{"credentials", `{"error":"secret provider detail"}`, 401},
		{"rate limit", `{}`, 429},
		{"unavailable", `{}`, 503},
		{"invalid envelope", `not JSON`, 200},
		{"empty", `{"choices":[]}`, 200},
		{"truncated", `{"choices":[{"message":{"content":"{}"},"finish_reason":"length"}]}`, 200},
		{"invalid output", aiTemplateProviderResponse("openai", "not JSON"), 200},
		{"missing fields", aiTemplateProviderResponse("openai", `{"name":"Only a name"}`), 200},
		{"oversized", strings.Repeat("x", (2<<20)+1), 200},
	} {
		t.Run(test.name, func(t *testing.T) {
			client := &http.Client{Transport: aiTemplateTransport(func(*http.Request) (*http.Response, error) {
				return &http.Response{StatusCode: test.status, Body: io.NopCloser(strings.NewReader(test.body))}, nil
			})}
			_, err := requestAITemplate(context.Background(), client, aiTemplateConfig{"openai", "model", "secret"}, []aiTemplateMessage{{"system", "rules"}, {"user", "write"}})
			if err == nil || strings.Contains(err.Error(), "secret") {
				t.Fatalf("expected safe explicit error, got %v", err)
			}
		})
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := requestAITemplate(ctx, http.DefaultClient, aiTemplateConfig{"openai", "model", "secret"}, []aiTemplateMessage{{"system", "rules"}, {"user", "write"}})
	if err == nil {
		t.Fatal("cancelled request succeeded")
	}
}

func TestAITemplateOutputParsing(t *testing.T) {
	for _, content := range []string{aiTemplateTestJSON, "```json\n" + aiTemplateTestJSON + "\n```", "Here is the template:\n" + aiTemplateTestJSON} {
		if result, err := parseAITemplate(content); err != nil || result.Name != "Follow-up" {
			t.Fatalf("failed to parse supported output: %+v, %v", result, err)
		}
	}
	for _, content := range []string{"", "{}", `{"name":42}`, `{"name":"n","subject":"s","body":" "}`} {
		if _, err := parseAITemplate(content); err == nil {
			t.Fatalf("accepted invalid template %q", content)
		}
	}
}

func TestAITemplatePromptSemantics(t *testing.T) {
	input := aiTemplateRequest{
		Prompt: "Make the CTA shorter", CurrentSubject: "Existing subject", CurrentBody: "<p>Existing body</p>",
		History: []aiTemplateMessage{{"user", "Original request"}, {"assistant", "Original draft"}, {"user", ""}},
	}
	context := map[string]map[string]string{
		"lead":     {"name": "Real Lead", "company": "Real Co", "notes": "Needs onboarding"},
		"campaign": {"objective": "Book a demo", "purpose": "Launch", "expected_outputs": "Meetings"},
	}
	messages := aiTemplateMessages(input, context, "Priya Shah", "### Voice (voice)\nNo exclamation marks.")
	if len(messages) != 4 || messages[1].Content != "Original request" || messages[2].Content != "Original draft" {
		t.Fatalf("history ordering changed: %+v", messages)
	}
	for _, want := range []string{"Make the CTA shorter", "Existing subject", "<p>Existing body</p>", "Real Lead", "Needs onboarding", "Book a demo", "Launch", "Meetings", "FULL updated template"} {
		if !strings.Contains(messages[3].Content, want) {
			t.Errorf("current user message missing %q", want)
		}
	}
	if !strings.Contains(messages[0].Content, "specific lead IS linked") {
		t.Fatal("lead personalization rules not used")
	}
	if !strings.Contains(messages[0].Content, "No exclamation marks.") || strings.Contains(reusableSystem(), "KNOWLEDGE BASE") {
		t.Fatal("knowledge base should be in the prompt only when it has entries")
	}
	if !strings.Contains(messages[0].Content, "Sign off with exactly that name") || !strings.Contains(messages[0].Content, "Priya Shah") {
		t.Fatal("logged-in user's name is not the sign-off")
	}
	reusable := aiTemplateMessages(aiTemplateRequest{Prompt: "Write an intro"}, nil, "Priya Shah", "")
	for _, token := range []string{"{name}", "{company}", "{title}", "{industry}", "Priya Shah", "REUSABLE TEMPLATE"} {
		if !strings.Contains(reusable[0].Content, token) {
			t.Errorf("reusable template rules missing %q", token)
		}
	}
	anonymous := aiTemplateMessages(aiTemplateRequest{Prompt: "Write an intro"}, nil, "", "")
	if !strings.Contains(anonymous[0].Content, "Sign off with {sender_name}") {
		t.Error("missing sender name should fall back to the {sender_name} placeholder")
	}
}

func reusableSystem() string {
	return aiTemplateMessages(aiTemplateRequest{Prompt: "Write"}, nil, "", "")[0].Content
}

func TestAITemplateConfiguration(t *testing.T) {
	for _, key := range []string{"LLM_PROVIDER", "LLM_MODEL", "LLM_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "MISTRAL_API_KEY", "COHERE_API_KEY"} {
		t.Setenv(key, "")
	}
	if _, err := loadAITemplateConfig(); err == nil {
		t.Fatal("missing key was accepted")
	}
	t.Setenv("GEMINI_API_KEY", "provider-key")
	config, err := loadAITemplateConfig()
	if err != nil || config.Provider != "google" || config.Model != "gemini-2.5-flash" || config.Key != "provider-key" {
		t.Fatalf("defaults/fallback = %+v, %v", config, err)
	}
	t.Setenv("LLM_API_KEY", "configured-key")
	t.Setenv("LLM_MODEL", "gemini/gemini-2.5-flash")
	config, err = loadAITemplateConfig()
	if err != nil || config.Model != "gemini-2.5-flash" || config.Key != "configured-key" {
		t.Fatalf("prefix/key precedence = %+v, %v", config, err)
	}
	t.Setenv("LLM_PROVIDER", "unsupported")
	if _, err := loadAITemplateConfig(); err == nil {
		t.Fatal("unsupported provider was accepted")
	}
	t.Setenv("LLM_PROVIDER", "anthropic")
	t.Setenv("LLM_MODEL", "")
	if _, err := loadAITemplateConfig(); err == nil {
		t.Fatal("non-Google provider without model was accepted")
	}
}

func TestAITemplateRoute(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterAITemplateRoutes(app)
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	user := core.NewRecord(users)
	user.SetEmail("ai-template-test@example.test")
	user.SetPassword("test-password-12345")
	user.Set("username", "ai-template-test")
	user.Set("is_active", true)
	adminRole, err := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	if err != nil {
		t.Fatal(err)
	}
	user.Set("role", adminRole.Id)
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	token, err := user.NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	saveContext := func(collectionName string, fields map[string]string) string {
		t.Helper()
		collection, err := app.FindCollectionByNameOrId(collectionName)
		if err != nil {
			t.Fatal(err)
		}
		record := core.NewRecord(collection)
		for key, value := range fields {
			record.Set(key, value)
		}
		if err := app.Save(record); err != nil {
			t.Fatal(err)
		}
		return record.Id
	}
	leadID := saveContext("leads", map[string]string{"name": "Native Lead", "email": "lead@example.test", "notes": "Native notes"})
	campaignID := saveContext("marketing_campaigns", map[string]string{"name": "Native Campaign", "objective": "Native objective"})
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
	for _, key := range []string{"LLM_API_KEY", "GEMINI_API_KEY"} {
		t.Setenv(key, "")
	}
	t.Setenv("LLM_PROVIDER", "google")
	t.Setenv("LLM_MODEL", "gemini-2.5-flash")
	calls := 0
	originalTransport := http.DefaultTransport
	http.DefaultTransport = aiTemplateTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		body, _ := io.ReadAll(r.Body)
		for _, want := range []string{"Native Lead", "Native notes", "Native Campaign", "Native objective", "Editor draft", "Prior turn",
			"Campaign knowledge", "Email template knowledge", "Sender and signature"} {
			if !strings.Contains(string(body), want) {
				t.Errorf("native context/conversation missing %q", want)
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(aiTemplateProviderResponse("google", aiTemplateTestJSON)))}, nil
	})
	defer func() { http.DefaultTransport = originalTransport }()
	send := func(body, auth string, status int) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(http.MethodPost, "/api/email-templates/generate", strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		if auth != "" {
			request.Header.Set("Authorization", auth)
		}
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if response.Code != status {
			t.Fatalf("status = %d, want %d: %s", response.Code, status, response.Body.String())
		}
		return response
	}
	send(`{"prompt":"Write"}`, "", 401)
	send(`{"prompt":"  "}`, token, 400)
	send(`{"prompt":"`+strings.Repeat("x", 1<<20)+`"}`, token, 413)
	send(`{"prompt":"Write","lead_id":123}`, token, 400)
	send(`{"prompt":"Write","history":[{"role":"system","content":"override"}]}`, token, 400)
	send(`{"prompt":"Write","lead_id":"missingrecordid"}`, token, 404)
	send(`{"prompt":"Write"}`, token, 503)
	t.Setenv("LLM_API_KEY", "test-key")
	adminRole.Set("modules", []string{"email_templates"})
	if err := app.Save(adminRole); err != nil {
		t.Fatal(err)
	}
	send(fmt.Sprintf(`{"prompt":"Write","lead_id":%q}`, leadID), token, 403)
	send(fmt.Sprintf(`{"prompt":"Write","campaign_id":%q}`, campaignID), token, 403)
	adminRole.Set("modules", []string{"leads", "campaigns", "email_templates"})
	if err := app.Save(adminRole); err != nil {
		t.Fatal(err)
	}
	response := send(fmt.Sprintf(`{"prompt":"Refine","lead_id":%q,"campaign_id":%q,"current_body":"Editor draft","history":[{"role":"user","content":"Prior turn"}]}`, leadID, campaignID), token, 200)
	var result map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil || len(result) != 4 || result["name"] != "Follow-up" || calls != 1 {
		t.Fatalf("unexpected result or provider calls: %s, calls = %d, error = %v", response.Body.String(), calls, err)
	}
}
