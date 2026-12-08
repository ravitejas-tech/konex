package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

// A 1x1 PNG.
var tinyPNG = []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02\xfe\xa7\x35\x81\x84\x00\x00\x00\x00IEND\xaeB`\x82")

// Enough of an MP4 header for content sniffing to call it video.
var tinyMP4 = append([]byte("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"), make([]byte, 64)...)

type fakeHF struct {
	server   *httptest.Server
	polls    atomic.Int32
	submits  atomic.Int32
	deletes  atomic.Int32
	final    string
	price    string
	lastBody map[string]any
}

// newFakeHiggsfield serves the Higgsfield endpoints Scoutr uses, ending each request with f.final.
func newFakeHiggsfield(t *testing.T, final string) *fakeHF {
	t.Helper()
	f := &fakeHF{final: final, price: "0.05"}
	f.server = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/upload" && !strings.HasPrefix(r.URL.Path, "/out") && r.Header.Get("Authorization") != "Key id:secret" {
			w.WriteHeader(http.StatusUnauthorized)
			w.Write([]byte(`{"detail":"Invalid credentials"}`))
			return
		}
		switch {
		case r.URL.Path == "/files/generate-upload-url":
			json.NewEncoder(w).Encode(map[string]any{
				"upload_url": f.server.URL + "/upload", "public_url": f.server.URL + "/public/ref.png",
				"upload_headers": map[string]string{"Content-Type": "image/png", "x-amz-tagging": "t=1"},
			})
		case r.URL.Path == "/upload":
			if r.Header.Get("Authorization") != "" || r.Header.Get("x-amz-tagging") != "t=1" {
				t.Errorf("upload must carry the presigned headers and never our credentials")
			}
		case strings.HasPrefix(r.URL.Path, "/estimate/"):
			w.Write([]byte(`{"usd":"` + f.price + `"}`))
		case r.Method == http.MethodPost && (r.URL.Path == "/marketing-studio/image/flare" || r.URL.Path == "/bytedance/seedance-2.0/image-to-video"):
			json.NewDecoder(r.Body).Decode(&f.lastBody)
			if r.Header.Get("Idempotency-Key") == "" {
				t.Errorf("submits need an idempotency key")
			}
			f.submits.Add(1)
			json.NewEncoder(w).Encode(map[string]string{"status": "queued", "request_id": "req-1"})
		case r.URL.Path == "/requests/req-1/status":
			if f.polls.Add(1) < 2 {
				json.NewEncoder(w).Encode(map[string]string{"status": "in_progress"})
				return
			}
			json.NewEncoder(w).Encode(map[string]any{
				"status": f.final, "images": []map[string]string{{"url": f.server.URL + "/out.png"}},
				"video": map[string]string{"url": f.server.URL + "/out.mp4"},
			})
		case r.URL.Path == "/requests/req-1/cancel":
			w.WriteHeader(http.StatusAccepted)
			w.Write([]byte(`{}`))
		case r.Method == http.MethodDelete && r.URL.Path == "/requests/req-1":
			f.deletes.Add(1)
			w.Write([]byte(`{}`))
		case r.URL.Path == "/out.png":
			w.Write(tinyPNG)
		case r.URL.Path == "/out.mp4":
			w.Write(tinyMP4)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(f.server.Close)
	originalBase, originalTransport := higgsfieldBaseURL, higgsfieldTransport
	higgsfieldBaseURL, higgsfieldTransport = f.server.URL, f.server.Client().Transport
	t.Cleanup(func() { higgsfieldBaseURL, higgsfieldTransport = originalBase, originalTransport })
	t.Setenv("HIGGSFIELD_API_KEY", "id:secret")
	return f
}

func TestHiggsfieldCredentials(t *testing.T) {
	for _, key := range []string{"HIGGSFIELD_API_KEY", "HIGGSFIELD_API_KEY_ID", "HIGGSFIELD_API_KEY_SECRET"} {
		t.Setenv(key, "")
	}
	if _, err := newHiggsfieldClient(); err == nil {
		t.Fatal("missing credentials must be an error")
	}
	t.Setenv("HIGGSFIELD_API_KEY", " id:secret ")
	if client, _ := newHiggsfieldClient(); client.auth != "Key id:secret" {
		t.Fatalf("combined key: got %q", client.auth)
	}
	t.Setenv("HIGGSFIELD_API_KEY", "")
	t.Setenv("HIGGSFIELD_API_KEY_ID", "id")
	t.Setenv("HIGGSFIELD_API_KEY_SECRET", "secret")
	if client, _ := newHiggsfieldClient(); client.auth != "Key id:secret" {
		t.Fatalf("split key: got %q", client.auth)
	}
}

func TestHiggsfieldClientRoundTrip(t *testing.T) {
	newFakeHiggsfield(t, "completed")
	client, _ := newHiggsfieldClient()
	ctx := context.Background()

	ref, err := client.uploadReference(ctx, tinyPNG, "image/png")
	if err != nil || !strings.HasSuffix(ref, "/public/ref.png") {
		t.Fatalf("upload: %q %v", ref, err)
	}
	usd, err := client.estimate(ctx, "/marketing-studio/image/flare", map[string]any{"prompt": "a kiosk"})
	if err != nil || usd != 0.05 {
		t.Fatalf("estimate: %v %v", usd, err)
	}
	id, err := client.submit(ctx, "/marketing-studio/image/flare", map[string]any{"prompt": "a kiosk"}, "key")
	if err != nil || id != "req-1" {
		t.Fatalf("submit: %q %v", id, err)
	}
	result, err := client.waitForResult(ctx, id)
	if err != nil || result.Status != "completed" || len(result.Images) != 1 {
		t.Fatalf("wait: %+v %v", result, err)
	}
	if data, err := downloadMedia(ctx, result.Images[0].URL, imageOutputLimit); err != nil || len(data) != len(tinyPNG) {
		t.Fatalf("download: %d bytes, %v", len(data), err)
	}
	if _, err := downloadMedia(ctx, "http://insecure.example/x.png", imageOutputLimit); err == nil {
		t.Fatal("non-https output URLs must be refused")
	}
	if _, err := downloadMedia(ctx, result.Images[0].URL, 10); err == nil {
		t.Fatal("outputs over the size limit must be refused")
	}
	if err := client.cancel(ctx, id); err != nil {
		t.Fatalf("cancel: %v", err)
	}

	t.Setenv("HIGGSFIELD_API_KEY", "wrong:key")
	bad, _ := newHiggsfieldClient()
	if _, err := bad.estimate(ctx, "/marketing-studio/image/flare", map[string]any{}); err == nil || !strings.Contains(err.Error(), "Invalid credentials") {
		t.Fatalf("auth errors should surface Higgsfield's detail, got %v", err)
	}
}

type visualTestApp struct {
	*tests.TestApp
	token string
	mux   http.Handler
}

func newVisualTestApp(t *testing.T) *visualTestApp {
	t.Helper()
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(app.Cleanup)
	// Workers would outlive the test app; the tests call finishVisualGeneration directly instead.
	original := startVisualWorker
	startVisualWorker = func(core.App, *higgsfieldClient, string, string) {}
	t.Cleanup(func() { startVisualWorker = original })
	RegisterPostVisualRoutes(app)
	users, _ := app.FindCollectionByNameOrId("users")
	user := core.NewRecord(users)
	user.SetEmail("visual@example.test")
	user.SetPassword("test-password-12345")
	user.Set("username", "visual")
	user.Set("is_active", true)
	role, _ := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	user.Set("role", role.Id)
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	token, _ := user.NewAuthToken()
	router, _ := apis.NewRouter(app)
	if err := app.OnServe().Trigger(&core.ServeEvent{App: app, Router: router}); err != nil {
		t.Fatal(err)
	}
	mux, _ := router.BuildMux()
	return &visualTestApp{TestApp: app, token: token, mux: mux}
}

func (a *visualTestApp) post(t *testing.T, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	data, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(data))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", a.token)
	rec := httptest.NewRecorder()
	a.mux.ServeHTTP(rec, req)
	return rec
}

func newVisualTestPost(t *testing.T, app core.App, status, generator string) *core.Record {
	t.Helper()
	entries, _ := app.FindCollectionByNameOrId("calendar_entries")
	entry := core.NewRecord(entries)
	entry.Set("title", "Kiosk")
	entry.Set("content_format", "post")
	entry.Set("status", "in_progress")
	if err := app.Save(entry); err != nil {
		t.Fatal(err)
	}
	posts, _ := app.FindCollectionByNameOrId("social_posts")
	post := core.NewRecord(posts)
	post.Set("entry", entry.Id)
	post.Set("platform", "instagram")
	post.Set("format", "post")
	post.Set("copy", "copy")
	post.Set("status", status)
	post.Set("approved_by", "someone")
	post.Set("visual_generator", generator)
	if err := app.Save(post); err != nil {
		t.Fatal(err)
	}
	return post
}

func newPreparedGeneration(t *testing.T, app core.App, post *core.Record, usd float64) *core.Record {
	t.Helper()
	collection, _ := app.FindCollectionByNameOrId("visual_generations")
	generation := core.NewRecord(collection)
	generation.Set("post", post.Id)
	generation.Set("generator", "ms-flare")
	generation.Set("params", map[string]any{"body": map[string]any{"prompt": "a kiosk", "aspect_ratio": "3:4", "quality": "medium", "resolution": "1k"}})
	generation.Set("estimate_usd", usd)
	generation.Set("status", "prepared")
	if err := app.Save(generation); err != nil {
		t.Fatal(err)
	}
	return generation
}

func TestConfirmVisualEnforcesCapsAndChargesOnce(t *testing.T) {
	fake := newFakeHiggsfield(t, "completed")
	t.Setenv("HIGGSFIELD_MONTHLY_BUDGET_USD", "0.10")
	t.Setenv("HIGGSFIELD_MAX_REQUEST_USD", "0.08")
	app := newVisualTestApp(t)
	post := newVisualTestPost(t, app, "in_review", "")
	path := "/api/calendar/posts/" + post.Id + "/visual/confirm"

	// Over the per-request cap: refused, nothing submitted.
	pricey := newPreparedGeneration(t, app, post, 0.09)
	if rec := app.post(t, path, map[string]string{"generation_id": pricey.Id}); rec.Code != http.StatusPaymentRequired {
		t.Fatalf("per-request cap: %d %s", rec.Code, rec.Body)
	}
	// An earlier queued request leaves $0.04 of the month; a $0.05 request no longer fits.
	spent := newPreparedGeneration(t, app, post, 0.06)
	spent.Set("status", "queued")
	app.Save(spent)
	over := newPreparedGeneration(t, app, post, 0.05)
	if rec := app.post(t, path, map[string]string{"generation_id": over.Id}); rec.Code != http.StatusPaymentRequired {
		t.Fatalf("monthly cap: %d %s", rec.Code, rec.Body)
	}
	if fake.submits.Load() != 0 {
		t.Fatal("refused requests must never reach Higgsfield")
	}
	spent.Set("status", "failed") // failed requests are free and stop counting
	app.Save(spent)

	ok := newPreparedGeneration(t, app, post, 0.05)
	rec := app.post(t, path, map[string]string{"generation_id": ok.Id})
	if rec.Code != http.StatusAccepted {
		t.Fatalf("confirm: %d %s", rec.Code, rec.Body)
	}
	if again := app.post(t, path, map[string]string{"generation_id": ok.Id}); again.Code != http.StatusConflict {
		t.Fatalf("confirming twice must not submit twice, got %d", again.Code)
	}
	if fake.submits.Load() != 1 {
		t.Fatalf("expected exactly one submit, got %d", fake.submits.Load())
	}
	logged, _ := app.FindRecordById("visual_generations", ok.Id)
	if logged.GetString("status") != "queued" || logged.GetString("request_id") != "req-1" {
		t.Fatalf("generation log: %v", logged.PublicExport())
	}
	if got, _ := monthlySpend(app); got != 0.05 {
		t.Fatalf("monthly spend should count only the queued request, got %v", got)
	}
}

func TestClaimPostForVisualIsExclusive(t *testing.T) {
	app := newVisualTestApp(t)
	post := newVisualTestPost(t, app, "in_review", "")
	if !claimPostForVisual(app, post.Id) {
		t.Fatal("first claim should succeed")
	}
	if claimPostForVisual(app, post.Id) {
		t.Fatal("second claim must fail while the first is generating")
	}
	releasePostVisual(app, post.Id, "")
	if !claimPostForVisual(app, post.Id) {
		t.Fatal("a released post can be claimed again")
	}
}

func TestFinishVisualGenerationStoresImageAndCleansUp(t *testing.T) {
	fake := newFakeHiggsfield(t, "completed")
	app := newVisualTestApp(t)
	post := newVisualTestPost(t, app, "approved", "ms-flare")
	post.Set("visual_status", "generating")
	post.Set("visual_request_id", "req-1")
	app.Save(post)
	generation := newPreparedGeneration(t, app, post, 0.05)
	generation.Set("status", "queued")
	generation.Set("request_id", "req-1")
	app.Save(generation)
	client, _ := newHiggsfieldClient()

	finishVisualGeneration(app, client, post.Id, "req-1")

	saved, _ := app.FindRecordById("social_posts", post.Id)
	if saved.GetString("visual_status") != "ready" || !strings.HasSuffix(saved.GetString("visual"), ".png") {
		t.Fatalf("visual not stored: %q %q %q", saved.GetString("visual_status"), saved.GetString("visual"), saved.GetString("visual_error"))
	}
	if saved.GetString("status") != "in_review" || saved.GetString("approved_by") != "" {
		t.Fatal("a new visual must send an approved post back for approval")
	}
	if logged, _ := app.FindRecordById("visual_generations", generation.Id); logged.GetString("status") != "completed" {
		t.Fatalf("log status %q", logged.GetString("status"))
	}
	if fake.deletes.Load() != 1 {
		t.Fatal("Higgsfield's copy should be deleted once Scoutr stored the file")
	}
	fsys, _ := app.NewFilesystem()
	defer fsys.Close()
	reader, err := fsys.GetReader(saved.BaseFilesPath() + "/" + saved.GetString("visual"))
	if err != nil {
		t.Fatalf("stored file missing: %v", err)
	}
	stored, _ := io.ReadAll(reader)
	reader.Close()
	if len(stored) != len(tinyPNG) {
		t.Fatal("stored file differs from the generated image")
	}
}

func TestFinishVisualGenerationStoresVideo(t *testing.T) {
	newFakeHiggsfield(t, "completed")
	app := newVisualTestApp(t)
	post := newVisualTestPost(t, app, "in_review", "seedance-i2v")
	post.Set("visual_status", "generating")
	post.Set("visual_request_id", "req-1")
	app.Save(post)
	client, _ := newHiggsfieldClient()

	finishVisualGeneration(app, client, post.Id, "req-1")

	saved, _ := app.FindRecordById("social_posts", post.Id)
	if saved.GetString("visual_status") != "ready" || !strings.HasSuffix(saved.GetString("video"), ".mp4") || saved.GetString("visual") != "" {
		t.Fatalf("video not stored: %q video=%q visual=%q err=%q", saved.GetString("visual_status"), saved.GetString("video"), saved.GetString("visual"), saved.GetString("visual_error"))
	}
}

func TestFinishVisualGenerationRecordsModeration(t *testing.T) {
	newFakeHiggsfield(t, "nsfw")
	app := newVisualTestApp(t)
	post := newVisualTestPost(t, app, "in_review", "ms-flare")
	post.Set("visual_status", "generating")
	post.Set("visual_request_id", "req-1")
	app.Save(post)
	client, _ := newHiggsfieldClient()

	finishVisualGeneration(app, client, post.Id, "req-1")

	saved, _ := app.FindRecordById("social_posts", post.Id)
	if saved.GetString("visual_status") != "failed" || !strings.Contains(saved.GetString("visual_error"), "not charged") {
		t.Fatalf("moderation not recorded: %q %q", saved.GetString("visual_status"), saved.GetString("visual_error"))
	}
}

func TestCancelVisualReleasesThePost(t *testing.T) {
	newFakeHiggsfield(t, "completed")
	app := newVisualTestApp(t)
	post := newVisualTestPost(t, app, "in_review", "ms-flare")
	post.Set("visual_status", "generating")
	post.Set("visual_request_id", "req-1")
	app.Save(post)
	generation := newPreparedGeneration(t, app, post, 0.05)
	generation.Set("status", "queued")
	generation.Set("request_id", "req-1")
	app.Save(generation)

	if rec := app.post(t, "/api/calendar/posts/"+post.Id+"/visual/cancel", nil); rec.Code != http.StatusOK {
		t.Fatalf("cancel: %d %s", rec.Code, rec.Body)
	}
	saved, _ := app.FindRecordById("social_posts", post.Id)
	logged, _ := app.FindRecordById("visual_generations", generation.Id)
	if saved.GetString("visual_status") != "" || logged.GetString("status") != "canceled" {
		t.Fatalf("cancel not recorded: post %q, log %q", saved.GetString("visual_status"), logged.GetString("status"))
	}
	if got, _ := monthlySpend(app); got != 0 {
		t.Fatalf("a canceled request must not count against the budget, got %v", got)
	}
}

func TestGeneratorCatalog(t *testing.T) {
	flare, _ := findGenerator("ms-flare")
	if got := flare.normalize(visualOptions{Tier: "ultra", Duration: 99, Audio: true}); got.Tier != "draft" || got.Duration != 0 || got.Audio {
		t.Fatalf("image options not clamped: %+v", got)
	}
	kling, _ := findGenerator("kling-turbo-i2v")
	if got := kling.normalize(visualOptions{Duration: 7, Audio: true}); got.Duration != 5 || got.Audio {
		t.Fatalf("kling options not clamped: %+v", got)
	}
	seedance, _ := findGenerator("seedance-ref")
	if got := seedance.normalize(visualOptions{Resolution: "4k"}); got.Resolution != "720p" {
		t.Fatalf("seedance resolution not clamped to an allowed value: %+v", got)
	}
	if seedance.offeredFor("post") || !seedance.offeredFor("reel") || !flare.offeredFor("story") {
		t.Fatal("video generators are for reels and stories only")
	}
	if defaultGenerator("reel") != "seedance-i2v" || defaultGenerator("carousel") != "ms-flare" {
		t.Fatal("unexpected defaults")
	}
	body := flare.build(generatorInput{Prompt: "p", Aspect: "3:4", Options: flare.normalize(visualOptions{})})
	if body["quality"] != "medium" || body["resolution"] != "1k" {
		t.Fatalf("draft should be the cheap tier by default: %v", body)
	}
}

func TestVisualAspectRatioAndBrief(t *testing.T) {
	cases := map[[2]string]string{{"instagram", "reel"}: "9:16", {"instagram", "post"}: "3:4", {"linkedin", "carousel"}: "1:1", {"x", "post"}: "16:9"}
	for in, want := range cases {
		if got := visualAspectRatio(in[0], in[1]); got != want {
			t.Errorf("%v: got %s want %s", in, got, want)
		}
	}
	if brief, err := parseVisualBrief("```json\n{\"prompt\":\" a lit kiosk \",\"summary\":\"s\"}\n```"); err != nil || brief.Prompt != "a lit kiosk" {
		t.Fatalf("got %+v %v", brief, err)
	}
	if _, err := parseVisualBrief(`{"prompt":""}`); err == nil {
		t.Fatal("empty prompt must be rejected")
	}
	if got := higgsfieldErrorDetail([]byte(`{"detail":[{"msg":"a"},{"msg":"b"}]}`)); got != "a; b" {
		t.Fatalf("list detail: %q", got)
	}
}

func TestDesignSystemIsSeeded(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	design := loadDesignSystem(app)
	if !strings.Contains(design, "The Lit Workshop") || !strings.Contains(design, "#ee6d11") {
		t.Fatalf("DESIGN.md not seeded, got %d characters", len(design))
	}
}
