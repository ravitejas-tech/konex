package handlers

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	_ "github.com/thob/scoutr/backend/migrations"
)

type proposalTestHarness struct {
	app    *tests.TestApp
	mux    http.Handler
	tokens map[string]string
}

func proposalTestApp(t *testing.T) *proposalTestHarness {
	t.Helper()
	t.Setenv("S3_BUCKET", "")
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(app.Cleanup)
	RegisterProposalRoutes(app)
	h := &proposalTestHarness{app: app, tokens: map[string]string{}}
	for username, role := range map[string]string{"sales": "sales_executive", "approver": "accounts", "pm": "project_manager", "admin": "admin", "outsider": "no-proposals"} {
		roleRecord, err := app.FindFirstRecordByFilter("roles", "name = {:name}", dbx.Params{"name": role})
		if role == "no-proposals" {
			roleRecord = h.save(t, "roles", map[string]any{"name": role, "modules": []string{}})
		} else if err != nil {
			t.Fatal(err)
		}
		u := h.save(t, "users", map[string]any{"email": username + "@example.test", "username": username, "password": "test-password-12345", "is_active": true, "role": roleRecord.Id})
		token, err := u.NewAuthToken()
		if err != nil {
			t.Fatal(err)
		}
		h.tokens[username] = token
	}
	for i, slug := range []string{"draft", "pending_approval", "approved", "sent", "signed", "rejected", "expired"} {
		h.save(t, "proposal_statuses", map[string]any{"name": slug, "slug": slug, "is_system": true, "sort_order": i})
	}
	r, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	if err := app.OnServe().Trigger(&core.ServeEvent{App: app, Router: r}); err != nil {
		t.Fatal(err)
	}
	mux, err := r.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	h.mux = mux
	return h
}

func (h *proposalTestHarness) save(t *testing.T, collection string, fields map[string]any) *core.Record {
	t.Helper()
	r, err := proposalNew(h.app, collection)
	if err != nil {
		t.Fatal(err)
	}
	for key, value := range fields {
		r.Set(key, value)
	}
	if err := h.app.Save(r); err != nil {
		t.Fatal(err)
	}
	return r
}

func (h *proposalTestHarness) request(t *testing.T, actor, method, path, body string, status int) map[string]any {
	t.Helper()
	req := httptest.NewRequest(method, "/api/proposal-lifecycle"+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if actor != "" {
		req.Header.Set("Authorization", h.tokens[actor])
	}
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, req)
	if w.Code != status {
		t.Fatalf("%s %s: status %d, want %d: %s", method, path, w.Code, status, w.Body.String())
	}
	result := map[string]any{}
	if strings.HasPrefix(strings.TrimSpace(w.Body.String()), "{") {
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
	}
	return result
}

func (h *proposalTestHarness) array(t *testing.T, path string) []map[string]any {
	t.Helper()
	req := httptest.NewRequest("GET", "/api/proposal-lifecycle"+path, nil)
	req.Header.Set("Authorization", h.tokens["sales"])
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatalf("GET %s: %d: %s", path, w.Code, w.Body.String())
	}
	var result []map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result == nil {
		t.Fatalf("GET %s returned null rather than an array", path)
	}
	return result
}

func (h *proposalTestHarness) proposal(t *testing.T, status string) *core.Record {
	return h.save(t, "proposals", map[string]any{
		"id": "proposal0000042", "storage_path": "scoutr/proposals/42-client",
		"lead_name": "Client", "lead_email": "client@example.test", "subject": "Proposal",
		"body_html": "<p>Hi</p>", "status": status, "proposal_type": "system_created", "current_version": 1,
		"proposal_number": "THB/042", "created_by": "sales", "invoice_status": "pending", "project_status": "none",
		"pdf_data_json": `{"proposal_number":"THB/042","proposal_for":"Client","scope_of_work":{}}`,
	})
}

func TestProposalNumbersAndChanges(t *testing.T) {
	for raw, want := range map[string]int{"THB/023": 23, " thb L / 9 ": 9, "THBL023": 23, "23": 23, "THB/0": 0, "oops": 0, "1000000": 0} {
		if got := proposalParseNumber(raw); got != want {
			t.Errorf("parse(%q)=%d, want %d", raw, got, want)
		}
	}
	old, _ := proposalJSON(`{"proposal_number":"THB/001","commercial_and_timeline":{"one_time_pricing":{"total_payable":1000,"items":[{"item":"Design","total":1000}]},"project_duration":"1 month"},"scope_of_work":{"primary_deliverables":[{"category":"Design"}]}}`)
	current, _ := proposalJSON(`{"proposal_number":"THB/001","commercial_and_timeline":{"currency_symbol":"$","one_time_pricing":{"total_payable":2000,"items":[{"item":"Design","total":2000},{"item":"Dev","total":0}]},"project_duration":"2 months"},"scope_of_work":{"primary_deliverables":[{"category":"Development"}]}}`)
	want := []string{"One-time total: $ 1,000 → $ 2,000", "Added one-time item: Dev ($ 0)", "Design: $ 1,000 → $ 2,000", "Project duration: 1 month → 2 months", "Added deliverable: Development", "Removed deliverable: Design"}
	if got := proposalChanges(old, current); !reflect.DeepEqual(got, want) {
		t.Fatalf("changes = %#v", got)
	}
	for _, raw := range []string{"[]", "null", "broken"} {
		if _, err := proposalCleanPDF(raw, "THB/001"); err == nil {
			t.Errorf("accepted %q", raw)
		}
	}
	clean, err := proposalCleanPDF(`{"version_label":"old","proposal_number":"THB/999"}`, "THB/001")
	if err != nil || strings.Contains(clean, "version_label") || !strings.Contains(clean, "THB/001") {
		t.Fatalf("clean = %s, %v", clean, err)
	}
	if err := proposalSchedule("2027-01-01T00:00:00Z", "2027-01-02T00:00:00Z"); err == nil {
		t.Fatal("accepted reminder after deadline")
	}
}

func TestProposalCreateReadListAndAudit(t *testing.T) {
	h := proposalTestApp(t)
	lead := h.save(t, "leads", map[string]any{"name": "Native Lead", "email": "lead@example.test", "company": "Acme"})
	sender := h.save(t, "sender_accounts", map[string]any{"name": "Sender", "email": "sender@example.test"})
	template := h.save(t, "email_templates", map[string]any{"name": "Test", "subject": "Hi {company}", "body_html": "<p>{name}, {sender_name}</p>"})
	body := fmt.Sprintf(`{"lead_id":%q,"sender_account_id":%q,"template_id":%q,"pdf_data_json":"{\"proposal_for\":\"Acme\"}","created_by":"forged","sent_at":"2026-01-01","status":"sent","approver_username":"forged","current_version":99}`, lead.Id, sender.Id, template.Id)
	h.request(t, "", "POST", "/", body, 401)
	h.request(t, "outsider", "POST", "/", body, 403)
	out := h.request(t, "sales", "POST", "/", body, 201)
	if out["created_by"] != "sales" || out["status"] != "pending_approval" || out["sent_at"] != nil || out["approver_username"] != nil || out["current_version"] != float64(1) || out["subject"] != "Hi Acme" {
		t.Fatalf("client overrode server fields or template failed: %#v", out)
	}
	p, err := proposalFind(h.app, "proposals", fmt.Sprint(out["id"]))
	if err != nil {
		t.Fatal(err)
	}
	if p.GetString("lead") != lead.Id || p.GetString("sender_account") != sender.Id || p.GetString("template") != template.Id {
		t.Fatal("native relations not set")
	}
	if out["id"] != p.Id || out["lead_id"] != lead.Id || out["sender_account_id"] != sender.Id ||
		p.GetString("storage_path") != "scoutr/proposals/"+p.Id+"-acme" {
		t.Fatal("new proposal IDs or frozen native storage path are incorrect")
	}
	h.request(t, "sales", "GET", "/"+p.Id, "", 200)
	list := h.request(t, "sales", "GET", "/?search=Native&lead_id="+lead.Id+"&page=1&limit=1&open_only=true", "", 200)
	if list["total"] != float64(1) || len(list["items"].([]any)) != 1 {
		t.Fatalf("list = %#v", list)
	}
	empty := h.request(t, "sales", "GET", "/?page=999&limit=1", "", 200)
	if len(empty["items"].([]any)) != 0 || empty["pages"] != float64(1) {
		t.Fatalf("pagination = %#v", empty)
	}
	h.request(t, "sales", "GET", "/?limit=501", "", 400)
	h.request(t, "sales", "PATCH", "/"+p.Id+"/status", `{"status":"approved"}`, 400)
	h.request(t, "sales", "POST", "/"+p.Id+"/approve", `{"auto_send":false}`, 403)
	h.request(t, "approver", "POST", "/"+p.Id+"/approve", `{"auto_send":true}`, 503)
	p, _ = h.app.FindRecordById("proposals", p.Id)
	if p.GetString("status") != "pending_approval" {
		t.Fatal("failed send persisted approval")
	}
	h.request(t, "approver", "POST", "/"+p.Id+"/approve", `{"auto_send":false,"approver_username":"forged"}`, 200)
	h.request(t, "sales", "POST", "/"+p.Id+"/dispatch", "", 503)
	p, _ = h.app.FindRecordById("proposals", p.Id)
	if p.GetString("status") != "approved" || p.GetString("sent_at") != "" || p.GetString("approver_username") != "approver" {
		t.Fatal("dispatch fabricated delivery or approval actor")
	}
	if n, err := h.app.CountRecords("proposal_versions"); err != nil || n != 0 {
		t.Fatalf("dispatch invented versions: %d, %v", n, err)
	}
	// Direct native record APIs cannot bypass audit ownership.
	for _, method := range []string{"POST", "PATCH", "DELETE"} {
		url := "/api/collections/proposals/records"
		if method != "POST" {
			url += "/" + p.Id
		}
		req := httptest.NewRequest(method, url, strings.NewReader(`{"created_by":"forged","status":"sent"}`))
		req.Header.Set("Authorization", h.tokens["sales"])
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, req)
		if w.Code < 400 || w.Code >= 500 {
			t.Fatalf("direct %s status = %d: %s", method, w.Code, w.Body.String())
		}
	}
}

func TestProposalRevisionSubmitCancelAndImmutableVersions(t *testing.T) {
	h := proposalTestApp(t)
	p := h.proposal(t, "sent")
	p.Set("sent_at", "2026-01-01T00:00:00Z")
	p.Set("approved_at", "2025-12-31T00:00:00Z")
	p.Set("approver_username", "approver")
	if err := h.app.Save(p); err != nil {
		t.Fatal(err)
	}
	v := h.save(t, "proposal_versions", map[string]any{"proposal": p.Id, "version_number": 1, "subject": "Original", "body_html": "<p>Original</p>", "pdf_data_json": p.GetString("pdf_data_json"), "sent_at": p.GetString("sent_at"), "approver_username": "approver", "approved_at": p.GetString("approved_at"), "attachment_names": `["original.pdf"]`})
	h.request(t, "sales", "PATCH", "/proposal0000042/pdf-data", `{"pdf_data_json":"{}"}`, 409)
	h.request(t, "sales", "POST", "/proposal0000042/revise", "", 200)
	h.request(t, "sales", "POST", "/proposal0000042/revise", "", 400)
	h.request(t, "sales", "PATCH", "/proposal0000042/pdf-data", `{"pdf_data_json":"{\"proposal_for\":\"Changed\",\"proposal_number\":\"THB/999\",\"version_label\":\"stale\"}"}`, 200)
	versions := h.array(t, "/proposal0000042/versions")
	if len(versions) != 2 || versions[0]["version_number"] != float64(2) || versions[0]["sent_at"] != nil || !reflect.DeepEqual(versions[0]["changes"], []any{"Scope wording or terms updated"}) || !reflect.DeepEqual(versions[1]["attachment_names"], []any{"original.pdf"}) || versions[1]["approver_name"] != "approver" {
		t.Fatalf("version output = %#v", versions)
	}
	h.request(t, "sales", "PATCH", "/proposal0000042/status", `{"status":"expired"}`, 400)
	deadline := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	body := fmt.Sprintf(`{"change_note":"Changed scope","body_html":"<p>Revision</p>","deadline":%q}`, deadline)
	h.request(t, "approver", "POST", "/proposal0000042/submit-revision", body, 503)
	current, _ := h.app.FindRecordById("proposals", p.Id)
	if current.GetString("status") != "draft" {
		t.Fatal("failed authority send changed revision")
	}
	h.request(t, "sales", "POST", "/proposal0000042/submit-revision", body, 200)
	h.request(t, "sales", "POST", "/proposal0000042/submit-revision", body, 400)
	h.request(t, "approver", "POST", "/proposal0000042/reject", `{"reason":"Update scope"}`, 200)
	h.request(t, "sales", "POST", "/proposal0000042/resubmit", "", 200)
	h.request(t, "sales", "POST", "/proposal0000042/revise/cancel", "", 200)
	current, _ = h.app.FindRecordById("proposals", p.Id)
	if current.GetInt("current_version") != 1 || current.GetString("status") != "sent" || strings.Contains(current.GetString("pdf_data_json"), "Changed") || current.GetString("proposal_number") != "THB/042" {
		t.Fatal("cancel did not restore snapshot and number")
	}
	snapshot, _ := h.app.FindRecordById("proposal_versions", v.Id)
	if snapshot.GetString("subject") != "Original" || snapshot.GetString("pdf_data_json") != v.GetString("pdf_data_json") {
		t.Fatal("sent snapshot was changed")
	}
	h.request(t, "sales", "POST", "/proposal0000042/revise/cancel", "", 400)
	h.request(t, "approver", "POST", "/proposal0000042/reject", `{"reason":"No"}`, 400)
	if versions := h.array(t, "/proposal0000042/versions"); len(versions) != 1 {
		t.Fatalf("discard left a version: %#v", versions)
	}
	activities := h.array(t, "/proposal0000042/activities")
	if len(activities) < 4 {
		t.Fatalf("missing revision history: %#v", activities)
	}
}

type proposalTestTransport func(*http.Request) (*http.Response, error)

func (f proposalTestTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestProposalGmailThreadAndReplySync(t *testing.T) {
	h := proposalTestApp(t)
	p := h.proposal(t, "sent")
	sender := h.save(t, "sender_accounts", map[string]any{"email": "sender@example.test", "name": "Sender", "gmail_client_id": "id", "gmail_client_secret": "secret", "gmail_refresh_token": "refresh"})
	p.Set("sender_account", sender.Id)
	p.Set("sender_email", "sender@example.test")
	p.Set("gmail_thread_id", "proposal-thread")
	if err := h.app.Save(p); err != nil {
		t.Fatal(err)
	}
	oldClient := proposalHTTPClient
	t.Cleanup(func() { proposalHTTPClient = oldClient })
	threadCalls, attachmentCalls := 0, 0
	proposalHTTPClient = &http.Client{Transport: proposalTestTransport(func(r *http.Request) (*http.Response, error) {
		var body any
		switch r.URL.Host + r.URL.Path {
		case "oauth2.googleapis.com/token":
			form, err := io.ReadAll(r.Body)
			if err != nil || !strings.Contains(string(form), "refresh_token=refresh") {
				t.Fatal("refresh token not forwarded")
			}
			body = map[string]string{"access_token": "access"}
		case "gmail.googleapis.com/gmail/v1/users/me/threads/proposal-thread":
			threadCalls++
			if r.Header.Get("Authorization") != "Bearer access" || r.URL.Query().Get("format") != "full" {
				t.Fatal("missing Gmail authentication or full format")
			}
			body = map[string]any{"messages": []any{
				map[string]any{"id": "outbound", "payload": map[string]any{"mimeType": "text/plain", "headers": []any{map[string]string{"name": "From", "value": "Sender <sender@example.test>"}}, "body": map[string]string{"data": base64.RawURLEncoding.EncodeToString([]byte("Sent"))}}},
				map[string]any{"id": "inbound", "payload": map[string]any{"mimeType": "multipart/mixed", "headers": []any{map[string]string{"name": "From", "value": "Client <client@example.test>"}, map[string]string{"name": "Date", "value": "Wed, 21 Oct 2026 10:00:00 +0000"}}, "parts": []any{
					map[string]any{"mimeType": "text/plain", "body": map[string]string{"data": base64.RawURLEncoding.EncodeToString([]byte("Please update scope"))}},
					map[string]any{"mimeType": "application/pdf", "filename": "reply.pdf", "body": map[string]any{"attachmentId": "att", "size": 4}},
				}}},
			}}
		case "gmail.googleapis.com/gmail/v1/users/me/messages/inbound/attachments/att":
			attachmentCalls++
			body = map[string]string{"data": base64.RawURLEncoding.EncodeToString([]byte("%PDF"))}
		default:
			t.Fatalf("unexpected Gmail URL: %s", r.URL)
		}
		content, _ := json.Marshal(body)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(content)), Header: http.Header{}}, nil
	})}
	h.request(t, "sales", "GET", "/proposal0000042/thread", "", 200)
	h.request(t, "sales", "GET", "/proposal0000042/activities", "", 200)
	h.request(t, "sales", "GET", "/proposal0000042/activities", "", 200)
	rows, err := proposalChildren(h.app, "proposal_activities", p, "")
	if err != nil || len(rows) != 1 || rows[0].GetString("new_value") != "inbound" || rows[0].GetDateTime("created").Time().Format(time.RFC3339) != "2026-10-21T10:00:00Z" {
		t.Fatalf("reply sync = %#v, %v", rows, err)
	}
	h.request(t, "sales", "GET", "/proposal0000042/thread/foreign/attachments/att", "", 404)
	h.request(t, "sales", "GET", "/proposal0000042/thread/inbound/attachments/att", "", 200)
	if threadCalls != 5 || attachmentCalls != 1 {
		t.Fatalf("thread calls %d, attachment calls %d", threadCalls, attachmentCalls)
	}
	proposalHTTPClient = &http.Client{Transport: proposalTestTransport(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 403, Body: io.NopCloser(strings.NewReader(`{"error":"denied"}`)), Header: http.Header{}}, nil
	})}
	h.request(t, "sales", "GET", "/proposal0000042/thread", "", 502)
}

func TestProposalS3AttachmentsAndFrozenPDF(t *testing.T) {
	h := proposalTestApp(t)
	p := h.proposal(t, "sent")
	p.Set("folder_slug", "client")
	if err := h.app.Save(p); err != nil {
		t.Fatal(err)
	}
	objects := map[string][]byte{"/bucket/scoutr/proposals/42-client/attachments/old.pdf": []byte("%PDF-old")}
	var mu sync.Mutex
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if !strings.Contains(r.Header.Get("Authorization"), "AWS4-HMAC-SHA256") {
			t.Error("S3 request was not signed")
		}
		key := r.URL.Path
		switch r.Method {
		case http.MethodGet:
			if r.URL.Query().Get("list-type") == "2" {
				w.Header().Set("Content-Type", "application/xml")
				_, _ = io.WriteString(w, `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>bucket</Name><IsTruncated>false</IsTruncated>`)
				for path, content := range objects {
					if strings.HasPrefix(strings.TrimPrefix(path, "/bucket/"), r.URL.Query().Get("prefix")) {
						_, _ = fmt.Fprintf(w, "<Contents><Key>%s</Key><Size>%d</Size><LastModified>2026-10-21T10:00:00.000Z</LastModified><ETag>test</ETag></Contents>", strings.TrimPrefix(path, "/bucket/"), len(content))
					}
				}
				_, _ = io.WriteString(w, "</ListBucketResult>")
				return
			}
			if data, ok := objects[key]; ok {
				w.Header().Set("Content-Type", "application/pdf")
				_, _ = w.Write(data)
				return
			}
			w.WriteHeader(404)
		case http.MethodHead:
			if data, ok := objects[key]; ok {
				w.Header().Set("Content-Length", fmt.Sprint(len(data)))
				w.Header().Set("Content-Type", "application/pdf")
				w.Header().Set("Last-Modified", "Wed, 21 Oct 2026 10:00:00 GMT")
				return
			}
			w.WriteHeader(404)
		case http.MethodPut:
			data, err := io.ReadAll(r.Body)
			if err != nil {
				t.Error(err)
				w.WriteHeader(500)
				return
			}
			objects[key] = data
		case http.MethodDelete:
			delete(objects, key)
			w.WriteHeader(204)
		default:
			t.Errorf("unexpected S3 method %s", r.Method)
			w.WriteHeader(500)
		}
	}))
	t.Cleanup(server.Close)
	t.Setenv("S3_BUCKET", "bucket")
	t.Setenv("S3_REGION", "us-east-1")
	t.Setenv("S3_ENDPOINT_URL", server.URL)
	t.Setenv("S3_ACCESS_KEY_ID", "test")
	t.Setenv("S3_SECRET_ACCESS_KEY", "test")
	t.Setenv("S3_FORCE_PATH_STYLE", "true")
	out := h.request(t, "sales", "GET", "/proposal0000042", "", 200)
	if out["attachments_available"] != true || !reflect.DeepEqual(out["saved_attachments"], []any{"old.pdf"}) {
		t.Fatalf("attachments = %#v", out)
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	file, err := form.CreateFormFile("files", "new.pdf")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = file.Write([]byte("%PDF-new"))
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/proposal-lifecycle/proposal0000042/attachments", &body)
	req.Header.Set("Content-Type", form.FormDataContentType())
	req.Header.Set("Authorization", h.tokens["sales"])
	response := httptest.NewRecorder()
	h.mux.ServeHTTP(response, req)
	if response.Code != 200 {
		t.Fatalf("upload = %d: %s", response.Code, response.Body.String())
	}
	h.request(t, "sales", "GET", "/proposal0000042/saved-attachments/new.pdf", "", 200)
	h.request(t, "sales", "GET", "/proposal0000042/saved-attachments/old.pdf", "", 404)
	h.save(t, "proposal_versions", map[string]any{"proposal": p.Id, "version_number": 1, "sent_at": proposalNow(), "pdf_filename": "frozen.pdf"})
	mu.Lock()
	objects["/bucket/scoutr/proposals/42-client/versions/v1/frozen.pdf"] = []byte("%PDF-frozen")
	mu.Unlock()
	h.request(t, "sales", "GET", "/proposal0000042/versions/1/pdf", "", 200)
	mu.Lock()
	delete(objects, "/bucket/scoutr/proposals/42-client/versions/v1/frozen.pdf")
	mu.Unlock()
	h.request(t, "sales", "GET", "/proposal0000042/versions/1/pdf", "", 503)
	h.request(t, "sales", "DELETE", "/proposal0000042/attachments/new.pdf", "", 200)
	for _, name := range []string{"../x", "a/b", `a\b`, ".", "", "a\nb"} {
		if proposalSafeFilename(name) {
			t.Errorf("unsafe filename accepted: %q", name)
		}
	}
	if proposalFolder(p) != "scoutr/proposals/42-client" {
		t.Fatal("S3 prefix changed")
	}
	store, err := proposalOpenStorage(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if names, err := proposalAttachmentNames(store, p); err != nil || len(names) != 0 {
		t.Fatalf("deleted attachments = %v, %v", names, err)
	}
}
func TestProposalStatusInvoiceScheduleAndAssignments(t *testing.T) {
	h := proposalTestApp(t)
	p := h.proposal(t, "expired")
	p.Set("deadline", "2020-01-01T00:00:00Z")
	p.Set("reminder_sent", true)
	if err := h.app.Save(p); err != nil {
		t.Fatal(err)
	}
	h.request(t, "sales", "PATCH", "/proposal0000042/schedule", `{"deadline":"2030-01-01T00:00:00Z","reminder_date":"2031-01-01T00:00:00Z"}`, 400)
	h.request(t, "sales", "PATCH", "/proposal0000042/schedule", `{"deadline":"2030-01-01T00:00:00Z","reminder_date":"2029-12-01T00:00:00Z"}`, 200)
	h.request(t, "sales", "PATCH", "/proposal0000042/schedule", `{"deadline":"2030-01-01T00:00:00Z"}`, 400)
	h.request(t, "sales", "PATCH", "/proposal0000042/schedule", `{"deadline":""}`, 400)
	current, _ := h.app.FindRecordById("proposals", p.Id)
	if current.GetString("status") != "sent" || current.GetBool("reminder_sent") {
		t.Fatal("deadline did not reopen and rearm reminder")
	}
	h.request(t, "sales", "PATCH", "/proposal0000042/status", `{"status":"signed"}`, 400)
	h.request(t, "sales", "PATCH", "/proposal0000042/status", `{"status":"signed","assigned_accounts_user":"outsider"}`, 400)
	h.request(t, "sales", "PATCH", "/proposal0000042/status", `{"status":"signed","assigned_accounts_user":"approver"}`, 200)
	h.request(t, "sales", "PATCH", "/proposal0000042/invoice", `{"invoice_status":"generated"}`, 403)
	h.request(t, "approver", "PATCH", "/proposal0000042/invoice", `{"invoice_status":"completed"}`, 400)
	h.request(t, "approver", "PATCH", "/proposal0000042/invoice", `{"invoice_status":"generated"}`, 200)
	h.request(t, "approver", "PATCH", "/proposal0000042/invoice", `{"invoice_status":"pending"}`, 400)
	h.request(t, "approver", "PATCH", "/proposal0000042/project", `{"project_manager":"pm"}`, 400)
	h.request(t, "sales", "PATCH", "/proposal0000042/handover", `{"assignee":"pm"}`, 200)
	h.request(t, "approver", "PATCH", "/proposal0000042/invoice", `{"invoice_status":"sent"}`, 403)
	h.request(t, "pm", "PATCH", "/proposal0000042/invoice", `{"invoice_status":"sent"}`, 200)
	h.request(t, "admin", "PATCH", "/proposal0000042/invoice", `{"invoice_status":"completed"}`, 200)
	h.request(t, "admin", "PATCH", "/proposal0000042/invoice", `{"invoice_status":"sent"}`, 400)
	h.request(t, "sales", "PATCH", "/proposal0000042/project", `{"project_manager":"pm"}`, 200)
	status := h.request(t, "sales", "POST", "/statuses", `{"name":"Negotiating","is_system":true}`, 201)
	if status["is_system"] != false {
		t.Fatal("client forged system status")
	}
	h.request(t, "sales", "PATCH", "/proposal0000042/status", `{"status":"negotiating"}`, 200)
	h.request(t, "sales", "DELETE", "/statuses/"+fmt.Sprint(status["id"]), "", 400)
	systemStatus, err := h.app.FindFirstRecordByFilter("proposal_statuses", "slug = \"draft\"")
	if err != nil {
		t.Fatal(err)
	}
	h.request(t, "sales", "DELETE", "/statuses/"+systemStatus.Id, "", 400)
	custom := h.request(t, "sales", "POST", "/statuses", `{"name":"On Hold"}`, 201)
	if custom["slug"] != "on_hold" {
		t.Fatalf("legacy slug shape changed: %#v", custom)
	}
	h.request(t, "sales", "DELETE", "/statuses/"+fmt.Sprint(custom["id"]), "", 204)
}
