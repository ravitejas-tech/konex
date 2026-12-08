package handlers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

type emailListHarness struct {
	app     core.App
	role    *core.Record
	token   string
	call    func(method, path, contentType string, body []byte, auth string, status int) map[string]any
	json    func(method, path, body string, status int) map[string]any
	leads   *core.Collection
	cleanup func()
}

func newEmailListHarness(t *testing.T) *emailListHarness {
	t.Helper()
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	RegisterEmailListRoutes(app)
	users, _ := app.FindCollectionByNameOrId("users")
	user := core.NewRecord(users)
	user.SetEmail("lists-test@example.test")
	user.SetPassword("test-password-12345")
	user.Set("username", "lists-test")
	user.Set("is_active", true)
	role, err := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	if err != nil {
		t.Fatal(err)
	}
	user.Set("role", role.Id)
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	token, _ := user.NewAuthToken()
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
	h := &emailListHarness{app: app, role: role, token: token, cleanup: app.Cleanup}
	h.leads, _ = app.FindCollectionByNameOrId("leads")
	h.call = func(method, path, contentType string, body []byte, auth string, status int) map[string]any {
		t.Helper()
		request := httptest.NewRequest(method, path, bytes.NewReader(body))
		if contentType != "" {
			request.Header.Set("Content-Type", contentType)
		}
		if auth != "" {
			request.Header.Set("Authorization", auth)
		}
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if response.Code != status {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, response.Code, status, response.Body.String())
		}
		var out map[string]any
		_ = json.Unmarshal(response.Body.Bytes(), &out)
		return out
	}
	h.json = func(method, path, body string, status int) map[string]any {
		t.Helper()
		return h.call(method, path, "application/json", []byte(body), token, status)
	}
	return h
}

func (h *emailListHarness) lead(t *testing.T, name, email, industry, status string) string {
	t.Helper()
	lead := core.NewRecord(h.leads)
	lead.Set("name", name)
	lead.Set("email", email)
	lead.Set("industry", industry)
	lead.Set("status", status)
	if err := h.app.Save(lead); err != nil {
		t.Fatal(err)
	}
	return lead.Id
}

func TestEmailListLifecycleAndBlastAttach(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterEmailListRoutes(app)

	users, _ := app.FindCollectionByNameOrId("users")
	user := core.NewRecord(users)
	user.SetEmail("lists-test@example.test")
	user.SetPassword("test-password-12345")
	user.Set("username", "lists-test")
	user.Set("is_active", true)
	role, err := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	if err != nil {
		t.Fatal(err)
	}
	user.Set("role", role.Id)
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	token, _ := user.NewAuthToken()

	leadsCollection, _ := app.FindCollectionByNameOrId("leads")
	newLead := func(name, email string) string {
		t.Helper()
		lead := core.NewRecord(leadsCollection)
		lead.Set("name", name)
		lead.Set("email", email)
		if err := app.Save(lead); err != nil {
			t.Fatal(err)
		}
		return lead.Id
	}
	ada, grace := newLead("Ada", "ada@example.test"), newLead("Grace", "grace@example.test")
	newLead("No Address", "")

	blasts, _ := app.FindCollectionByNameOrId("email_blasts")
	blast := core.NewRecord(blasts)
	blast.Set("name", "Blast")
	blast.Set("subject", "Hi")
	if err := app.Save(blast); err != nil {
		t.Fatal(err)
	}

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
	call := func(method, path, contentType string, body []byte, auth string, status int) map[string]any {
		t.Helper()
		request := httptest.NewRequest(method, path, bytes.NewReader(body))
		if contentType != "" {
			request.Header.Set("Content-Type", contentType)
		}
		if auth != "" {
			request.Header.Set("Authorization", auth)
		}
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if response.Code != status {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, response.Code, status, response.Body.String())
		}
		var out map[string]any
		_ = json.Unmarshal(response.Body.Bytes(), &out)
		return out
	}
	jsonCall := func(method, path, body string, status int) map[string]any {
		return call(method, path, "application/json", []byte(body), token, status)
	}

	call(http.MethodGet, "/api/email-lists", "", nil, "", 401)
	role.Set("modules", []string{"leads"})
	if err := app.Save(role); err != nil {
		t.Fatal(err)
	}
	call(http.MethodGet, "/api/email-lists", "", nil, token, 403)
	role.Set("modules", []string{"email_blasts"})
	if err := app.Save(role); err != nil {
		t.Fatal(err)
	}

	jsonCall(http.MethodPost, "/api/email-lists", `{"name":"  "}`, 400)
	list := jsonCall(http.MethodPost, "/api/email-lists", `{"name":"Furniture","description":"Warm leads"}`, 200)
	listID := list["id"].(string)
	if list["created_by"] != "lists-test" || list["member_count"].(float64) != 0 {
		t.Errorf("unexpected list: %v", list)
	}
	jsonCall(http.MethodPost, "/api/email-lists", `{"name":"Furniture"}`, 400)
	jsonCall(http.MethodPost, "/api/email-lists", `{"name":"Other"}`, 200)
	jsonCall(http.MethodPatch, "/api/email-lists/"+listID, `{"name":"Other"}`, 400)
	jsonCall(http.MethodPatch, "/api/email-lists/"+listID, `{"name":"Furniture brands"}`, 200)
	jsonCall(http.MethodPatch, "/api/email-lists/nope", `{"name":"x"}`, 404)

	// Adding leads: unknown ids are rejected, repeats are not added twice.
	jsonCall(http.MethodPost, "/api/email-lists/"+listID+"/members", `{"lead_ids":[]}`, 400)
	// A lead id that no longer exists is reported as excluded, not added.
	if missing := jsonCall(http.MethodPost, "/api/email-lists/"+listID+"/members", `{"lead_ids":["missingleadid1"]}`, 200); missing["added"].(float64) != 0 || missing["excluded"].(float64) != 1 {
		t.Errorf("missing lead should be excluded: %v", missing)
	}
	added := jsonCall(http.MethodPost, "/api/email-lists/"+listID+"/members", fmt.Sprintf(`{"lead_ids":[%q,%q,%q]}`, ada, grace, ada), 200)
	if added["added"].(float64) != 2 {
		t.Errorf("duplicate lead in one request must be added once: %v", added)
	}
	again := jsonCall(http.MethodPost, "/api/email-lists/"+listID+"/members", fmt.Sprintf(`{"lead_ids":[%q]}`, ada), 200)
	if again["added"].(float64) != 0 || again["already_in_list"].(float64) != 1 {
		t.Errorf("existing member must not be added again: %v", again)
	}

	// CSV import creates unknown leads, reuses known ones and skips bad rows.
	var csvBody bytes.Buffer
	writer := multipart.NewWriter(&csvBody)
	part, _ := writer.CreateFormFile("file", "people.csv")
	_, _ = part.Write([]byte("name,email,company\nAda,ada@example.test,Acme\nLinus,linus@example.test,Kernel\nBroken,not-an-email,X\n"))
	_ = writer.Close()
	imported := call(http.MethodPost, "/api/email-lists/"+listID+"/import-csv", writer.FormDataContentType(), csvBody.Bytes(), token, 200)
	if imported["added"].(float64) != 1 || imported["new_leads"].(float64) != 1 || imported["already_in_list"].(float64) != 1 || imported["skipped"].(float64) != 1 {
		t.Errorf("unexpected import result: %v", imported)
	}

	call(http.MethodGet, "/api/email-lists", "", nil, token, 200)
	members := jsonCall(http.MethodGet, "/api/email-lists/"+listID+"/members", "", 200)
	if members["total"].(float64) != 3 {
		t.Fatalf("list should have 3 members: %v", members)
	}
	found := jsonCall(http.MethodGet, "/api/email-lists/"+listID+"/members?q=linus", "", 200)
	if found["total"].(float64) != 1 {
		t.Errorf("member search failed: %v", found)
	}
	call(http.MethodGet, "/api/email-lists/leads?q=grace", "", nil, token, 200)

	// Attaching copies the members with an address into the blast.
	attached := jsonCall(http.MethodPost, "/api/email/campaigns/"+blast.Id+"/attach-list", fmt.Sprintf(`{"list_id":%q}`, listID), 200)
	if attached["added"].(float64) != 3 {
		t.Fatalf("attach result: %v", attached)
	}
	recipients, _ := app.FindRecordsByFilter("email_blast_leads", "campaign = {:b}", "", 0, 0, map[string]any{"b": blast.Id})
	refreshed, _ := app.FindRecordById("email_blasts", blast.Id)
	if len(recipients) != 3 || refreshed.GetInt("total_recipients") != 3 {
		t.Errorf("blast recipients = %d, total = %d", len(recipients), refreshed.GetInt("total_recipients"))
	}
	jsonCall(http.MethodPost, "/api/email/campaigns/"+blast.Id+"/attach-list", `{"list_id":"missinglistid1"}`, 404)
	jsonCall(http.MethodPost, "/api/email/campaigns/"+blast.Id+"/attach-list", `{}`, 400)
	emptyList := jsonCall(http.MethodPost, "/api/email-lists", `{"name":"Empty"}`, 200)
	jsonCall(http.MethodPost, "/api/email/campaigns/"+blast.Id+"/attach-list", fmt.Sprintf(`{"list_id":%q}`, emptyList["id"]), 400)

	// Removing a member and deleting the list leave leads and the blast's recipients alone.
	call(http.MethodDelete, "/api/email-lists/"+listID+"/members/"+grace, "", nil, token, 204)
	call(http.MethodDelete, "/api/email-lists/"+listID+"/members/"+grace, "", nil, token, 404)
	call(http.MethodDelete, "/api/email-lists/"+listID, "", nil, token, 204)
	if _, err := app.FindRecordById("leads", grace); err != nil {
		t.Errorf("deleting a list must not delete its leads: %v", err)
	}
	left, _ := app.FindRecordsByFilter("lead_list_members", "id != ''", "", 0, 0)
	if len(left) != 0 {
		t.Errorf("deleting a list left %d memberships", len(left))
	}
	recipients, _ = app.FindRecordsByFilter("email_blast_leads", "campaign = {:b}", "", 0, 0, map[string]any{"b": blast.Id})
	if len(recipients) != 3 {
		t.Errorf("deleting a list changed the blast's recipients: %d", len(recipients))
	}
	if strings.TrimSpace(fmt.Sprint(list["name"])) != "Furniture" {
		t.Errorf("unexpected create output: %v", list)
	}
}

func TestEmailListBulkAdding(t *testing.T) {
	h := newEmailListHarness(t)
	defer h.cleanup()

	// 1,200 furniture leads and 30 lighting leads, plus ones that must never be emailed.
	for i := 0; i < 1200; i++ {
		h.lead(t, fmt.Sprintf("Furn %04d", i), fmt.Sprintf("furn%04d@example.test", i), "Furniture", "new")
	}
	for i := 0; i < 30; i++ {
		h.lead(t, fmt.Sprintf("Light %02d", i), fmt.Sprintf("light%02d@example.test", i), "Lighting", "contacted")
	}
	h.lead(t, "Unsubscribed", "gone@example.test", "Furniture", "unsubscribed")
	h.lead(t, "No address", "", "Furniture", "new")

	list := h.json(http.MethodPost, "/api/email-lists", `{"name":"Big"}`, 200)
	listID := list["id"].(string)
	other := h.json(http.MethodPost, "/api/email-lists", `{"name":"Other"}`, 200)["id"].(string)

	// Browsing shows totals, how many a bulk add would add, and pages in fixed-size steps.
	page := h.json(http.MethodGet, "/api/email-lists/leads?industry=Furniture&list_id="+listID, "", 200)
	if page["total"].(float64) != 1202 || page["addable"].(float64) != 1200 || len(page["items"].([]any)) != leadPageSize {
		t.Errorf("unexpected browse result: total=%v addable=%v items=%d", page["total"], page["addable"], len(page["items"].([]any)))
	}
	options := h.json(http.MethodGet, "/api/email-lists/lead-filters", "", 200)
	if len(options["industries"].([]any)) != 2 || len(options["statuses"].([]any)) != 3 {
		t.Errorf("unexpected filter options: %v", options)
	}

	// One call adds everything matching the filter, minus leads that cannot be emailed.
	byFilter := h.json(http.MethodPost, "/api/email-lists/"+listID+"/members/by-filter", `{"industry":"Furniture"}`, 200)
	if byFilter["added"].(float64) != 1200 || byFilter["excluded"].(float64) != 2 || byFilter["already_in_list"].(float64) != 0 {
		t.Errorf("by-filter result: %v", byFilter)
	}
	repeat := h.json(http.MethodPost, "/api/email-lists/"+listID+"/members/by-filter", `{"industry":"Furniture"}`, 200)
	if repeat["added"].(float64) != 0 || repeat["already_in_list"].(float64) != 1200 {
		t.Errorf("repeating a bulk add must not duplicate members: %v", repeat)
	}
	if got := listMemberCount(h.app, listID); got != 1200 {
		t.Fatalf("list has %d members, want 1200", got)
	}
	page = h.json(http.MethodGet, "/api/email-lists/leads?industry=Furniture&list_id="+listID, "", 200)
	if page["addable"].(float64) != 0 {
		t.Errorf("nothing should be addable after adding all: %v", page["addable"])
	}

	// Pasting: known addresses are added, unknown ones only created on request, junk is ignored.
	paste := h.json(http.MethodPost, "/api/email-lists/"+listID+"/members/paste",
		`{"text":"light00@example.test, Light One <LIGHT01@example.test>\nnew.person@example.test; furn0001@example.test gone@example.test"}`, 200)
	if paste["added"].(float64) != 2 || paste["already_in_list"].(float64) != 1 || paste["excluded"].(float64) != 1 ||
		paste["not_found"].(float64) != 1 || paste["new_leads"].(float64) != 0 {
		t.Errorf("paste result: %v", paste)
	}
	created := h.json(http.MethodPost, "/api/email-lists/"+listID+"/members/paste", `{"text":"new.person@example.test","create_missing":true}`, 200)
	if created["new_leads"].(float64) != 1 || created["added"].(float64) != 1 {
		t.Errorf("create_missing result: %v", created)
	}
	h.json(http.MethodPost, "/api/email-lists/"+listID+"/members/paste", `{"text":"no addresses here"}`, 400)

	// Copying from another list.
	h.json(http.MethodPost, "/api/email-lists/"+other+"/members/from-list", fmt.Sprintf(`{"source_list_id":%q}`, other), 400)
	h.json(http.MethodPost, "/api/email-lists/"+other+"/members/from-list", `{"source_list_id":"missinglistid1"}`, 404)
	copied := h.json(http.MethodPost, "/api/email-lists/"+other+"/members/from-list", fmt.Sprintf(`{"source_list_id":%q}`, listID), 200)
	if copied["added"].(float64) != 1203 {
		t.Errorf("copy result: %v", copied)
	}

	// Explicit selections skip leads that cannot be emailed instead of adding them.
	gone, _ := h.app.FindFirstRecordByFilter("leads", "email = 'gone@example.test'")
	selected := h.json(http.MethodPost, "/api/email-lists/"+listID+"/members", fmt.Sprintf(`{"lead_ids":[%q,"missingleadid1"]}`, gone.Id), 200)
	if selected["added"].(float64) != 0 || selected["excluded"].(float64) != 2 {
		t.Errorf("selected result: %v", selected)
	}

	// Bulk removal by selection, then clearing the whole list.
	members := h.json(http.MethodGet, "/api/email-lists/"+listID+"/members", "", 200)
	first := members["items"].([]any)[0].(map[string]any)["lead_id"].(string)
	removed := h.json(http.MethodPost, "/api/email-lists/"+listID+"/members/remove", fmt.Sprintf(`{"lead_ids":[%q]}`, first), 200)
	if removed["removed"].(float64) != 1 {
		t.Errorf("remove result: %v", removed)
	}
	h.json(http.MethodPost, "/api/email-lists/"+listID+"/members/remove", `{}`, 400)
	cleared := h.json(http.MethodPost, "/api/email-lists/"+listID+"/members/remove", `{"all":true}`, 200)
	if cleared["removed"].(float64) != 1202 || listMemberCount(h.app, listID) != 0 {
		t.Errorf("clear result: %v", cleared)
	}
	if got := listMemberCount(h.app, other); got != 1203 {
		t.Errorf("clearing one list changed another: %d", got)
	}

	// Unsubscribed leads are never attached to a blast, even if they were added to a list earlier.
	if _, err := h.app.DB().NewQuery("INSERT INTO lead_list_members (id, list, lead) VALUES ('rmanualmember01', {:list}, {:lead})").
		Bind(map[string]any{"list": listID, "lead": gone.Id}).Execute(); err != nil {
		t.Fatal(err)
	}
	blasts, _ := h.app.FindCollectionByNameOrId("email_blasts")
	blast := core.NewRecord(blasts)
	blast.Set("name", "B")
	blast.Set("subject", "S")
	if err := h.app.Save(blast); err != nil {
		t.Fatal(err)
	}
	h.json(http.MethodPost, "/api/email/campaigns/"+blast.Id+"/attach-list", fmt.Sprintf(`{"list_id":%q}`, listID), 400)
}
