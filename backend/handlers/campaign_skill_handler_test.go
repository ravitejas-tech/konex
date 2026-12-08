package handlers

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func jsonResponse(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{}}
}

func TestUploadSkillSendsEveryFileWithItsPath(t *testing.T) {
	client := &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("x-api-key") != "k" || r.Header.Get("anthropic-version") == "" {
			t.Errorf("missing auth headers")
		}
		// Go's own multipart parser strips directories from filenames, so check the raw body.
		raw, _ := io.ReadAll(r.Body)
		for _, want := range []string{`name="files[]"; filename="s/SKILL.md"`, `name="files[]"; filename="s/references/a.md"`} {
			if !strings.Contains(string(raw), want) {
				t.Errorf("body is missing %s", want)
			}
		}
		return jsonResponse(200, `{"id":"skill_1","latest_version_id":"skver_1"}`), nil
	})}
	result, err := uploadSkill(context.Background(), client, "https://example.test/v1/skills", "k",
		[]skillFile{{"s/SKILL.md", []byte("a")}, {"s/references/a.md", []byte("b")}})
	if err != nil || result.ID != "skill_1" || result.LatestVersionID != "skver_1" {
		t.Fatalf("got %+v, %v", result, err)
	}
}

func TestUploadSkillReportsAPIError(t *testing.T) {
	client := &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
		return jsonResponse(400, `{"error":{"message":"name must match"}}`), nil
	})}
	_, err := uploadSkill(context.Background(), client, "https://example.test", "k", []skillFile{{"s/SKILL.md", nil}})
	if err == nil || !strings.Contains(err.Error(), "name must match") || strings.Contains(err.Error(), "k\"") {
		t.Fatalf("want API message in error, got %v", err)
	}
}

func TestCallClaudeWithSkillResumesPausedTurns(t *testing.T) {
	calls := 0
	client := &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		calls++
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		container := body["container"].(map[string]any)
		skill := container["skills"].([]any)[0].(map[string]any)
		if skill["type"] != "custom" || skill["skill_id"] != "skill_1" {
			t.Errorf("skill not attached: %v", skill)
		}
		if calls == 1 {
			return jsonResponse(200, `{"content":[{"type":"text","text":"working"}],"stop_reason":"pause_turn","container":{"id":"c1"}}`), nil
		}
		if container["id"] != "c1" || len(body["messages"].([]any)) != 2 {
			t.Errorf("second call must reuse the container and carry the paused turn: %v", body)
		}
		return jsonResponse(200, `{"content":[{"type":"text","text":"{\"ok\":true}"}],"stop_reason":"end_turn"}`), nil
	})}
	text, err := callClaudeWithSkill(context.Background(), client, aiTemplateConfig{"anthropic", "m", "k"}, "skill_1",
		[]aiTemplateMessage{{Role: "system", Content: "s"}, {Role: "user", Content: "u"}})
	if err != nil || text != `{"ok":true}` || calls != 2 {
		t.Fatalf("got %q, %v after %d calls", text, err, calls)
	}
}

func TestCallClaudeWithSkillRejectsUnexpectedStop(t *testing.T) {
	client := &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
		return jsonResponse(200, `{"content":[],"stop_reason":"max_tokens"}`), nil
	})}
	_, err := callClaudeWithSkill(context.Background(), client, aiTemplateConfig{"anthropic", "m", "k"}, "skill_1",
		[]aiTemplateMessage{{Role: "system"}, {Role: "user"}})
	if err == nil {
		t.Fatal("max_tokens must not be treated as a finished reply")
	}
}

func TestCallClaudeWithSkillCarriesTheConversation(t *testing.T) {
	client := &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		messages := body["messages"].([]any)
		if len(messages) != 3 || messages[1].(map[string]any)["role"] != "assistant" || messages[2].(map[string]any)["content"] != "shorter" {
			t.Errorf("history not carried to the skill call: %v", messages)
		}
		return jsonResponse(200, `{"content":[{"type":"text","text":"ok"}],"stop_reason":"end_turn"}`), nil
	})}
	_, err := callClaudeWithSkill(context.Background(), client, aiTemplateConfig{"anthropic", "m", "k"}, "skill_1",
		[]aiTemplateMessage{{Role: "system", Content: "s"}, {Role: "user", Content: "write"}, {Role: "assistant", Content: "draft"}, {Role: "user", Content: "shorter"}})
	if err != nil {
		t.Fatal(err)
	}
}

func TestEachBucketHasItsOwnSkill(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()

	names := map[string]bool{}
	for _, skill := range knowledgeSkills {
		if names[skill.name] {
			t.Fatalf("skill name %q is used twice", skill.name)
		}
		names[skill.name] = true
		files, hash, err := buildSkillFiles(app, skill)
		if err != nil || hash == "" {
			t.Fatalf("%s: %v", skill.name, err)
		}
		var hasSkillMD, knowledge bool
		for _, file := range files {
			if !strings.HasPrefix(file.path, skill.name+"/") {
				t.Errorf("%s: file %q is outside the skill folder", skill.name, file.path)
			}
			hasSkillMD = hasSkillMD || file.path == skill.name+"/SKILL.md"
			if file.path == skill.name+"/"+knowledgeSkillFile {
				knowledge = true
				doc := string(file.data)
				primary := strings.Index(doc, "(primary)")
				background := strings.Index(doc, "(background)")
				if primary < 0 || background < 0 || primary > background {
					t.Errorf("%s: primary bucket must come first, with the other as background:\n%s", skill.name, doc)
				}
				if !strings.Contains(doc[primary-40:primary], map[string]string{"campaigns": "Campaign", "email_templates": "Email template"}[skill.bucket]) {
					t.Errorf("%s: wrong bucket is primary", skill.name)
				}
			}
		}
		if !hasSkillMD || !knowledge {
			t.Errorf("%s: missing SKILL.md or the generated knowledge file", skill.name)
		}
	}
	campaign, _ := buildSkillFilesHash(app, "campaigns")
	email, _ := buildSkillFilesHash(app, "email_templates")
	if campaign == email {
		t.Error("each skill's content hash should depend on its own folder")
	}
}

func buildSkillFilesHash(app core.App, bucket string) (string, error) {
	skill, _ := skillForBucket(bucket)
	_, hash, err := buildSkillFiles(app, skill)
	return hash, err
}

func TestPublishedSkillIDIsPerBucket(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	collection, _ := app.FindCollectionByNameOrId("ai_skills")
	record := core.NewRecord(collection)
	record.Set("name", "thob-email-writer")
	record.Set("skill_id", "skill_email")
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
	anthropic := aiTemplateConfig{Provider: "anthropic"}
	if got := publishedSkillID(app, anthropic, "email_templates"); got != "skill_email" {
		t.Errorf("email skill id = %q", got)
	}
	if got := publishedSkillID(app, anthropic, "campaigns"); got != "" {
		t.Errorf("unpublished campaign skill should be empty, got %q", got)
	}
	if got := publishedSkillID(app, aiTemplateConfig{Provider: "google"}, "email_templates"); got != "" {
		t.Errorf("skills need the anthropic provider, got %q", got)
	}
	t.Setenv("EMAIL_SKILL", "off")
	if got := publishedSkillID(app, anthropic, "email_templates"); got != "" {
		t.Errorf("EMAIL_SKILL=off should disable it, got %q", got)
	}
}
