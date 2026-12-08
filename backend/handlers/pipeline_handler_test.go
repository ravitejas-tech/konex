package handlers

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	_ "github.com/thob/scoutr/backend/migrations"
)

func TestPipelineNativeIDWorkflows(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterPipelineRoutes(app)
	h := &proposalTestHarness{app: app}
	adminRole, err := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	if err != nil {
		t.Fatal(err)
	}
	user := h.save(t, "users", map[string]any{
		"email": "native-pipeline@example.test", "username": "pipeline", "password": "test-password-12345",
		"is_active": true, "role": adminRole.Id,
	})
	token, err := user.NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	lead := h.save(t, "leads", map[string]any{"name": "Client", "email": "pipeline-client@example.test"})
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
	mappingRequest := httptest.NewRequest("GET", "/api/collections/migration_mappings/records", nil)
	mappingRequest.Header.Set("Authorization", token)
	mappingResponse := httptest.NewRecorder()
	mux.ServeHTTP(mappingResponse, mappingRequest)
	if mappingResponse.Code != http.StatusForbidden {
		t.Fatalf("regular admin could read private import mappings: HTTP %d", mappingResponse.Code)
	}
	send := func(method, path, body string, status int) map[string]any {
		t.Helper()
		request := httptest.NewRequest(method, "/api/pipeline"+path, strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", token)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if response.Code != status {
			t.Fatalf("%s %s: status %d, want %d: %s", method, path, response.Code, status, response.Body.String())
		}
		result := map[string]any{}
		if strings.HasPrefix(response.Body.String(), "{") {
			if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
		}
		return result
	}
	deal := send("POST", "", fmt.Sprintf(`{"title":"Native Deal","lead_id":%q}`, lead.Id), 200)
	id, ok := deal["id"].(string)
	if !ok || len(id) != 15 || deal["lead_id"] != lead.Id {
		t.Fatalf("deal did not return native IDs: %#v", deal)
	}
	send("PATCH", "/"+id+"/stage", `{"stage":"qualified"}`, 200)
	task := send("POST", "/"+id+"/tasks", `{"title":"Call client"}`, 200)
	taskID, ok := task["id"].(string)
	if !ok || len(taskID) != 15 || task["deal_id"] != id {
		t.Fatalf("task did not return native IDs: %#v", task)
	}
	send("PATCH", "/"+id+"/tasks/"+taskID, `{"is_done":true}`, 200)
	note := send("POST", "/"+id+"/notes", `{"note":"Native note"}`, 200)
	if _, ok := note["id"].(string); !ok || note["deal_id"] != id {
		t.Fatalf("activity did not return native IDs: %#v", note)
	}
	send("GET", "/"+id, "", 200)
	send("GET", "", "", 200)
	send("DELETE", "/"+id+"/tasks/"+taskID, "", 204)
	send("DELETE", "/"+id, "", 204)
}

func TestPipelineRouteStartup(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterPipelineRoutes(app)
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
	server := httptest.NewServer(mux)
	defer server.Close()
	client := server.Client()
	client.Timeout = 5 * time.Second
	for _, route := range []struct {
		method, path string
		status       int
	}{
		{http.MethodGet, "/api/health", http.StatusOK},
		{http.MethodGet, "/api/pipeline/stages", http.StatusUnauthorized},
		{http.MethodPatch, "/api/pipeline-stages/example", http.StatusUnauthorized},
		{http.MethodPatch, "/api/pipeline/example/stage", http.StatusUnauthorized},
		{http.MethodPatch, "/api/pipeline/example/close", http.StatusUnauthorized},
		{http.MethodPatch, "/api/pipeline/example/tasks/task", http.StatusUnauthorized},
	} {
		t.Run(route.method+" "+route.path, func(t *testing.T) {
			request, err := http.NewRequest(route.method, server.URL+route.path, nil)
			if err != nil {
				t.Fatal(err)
			}
			response, err := client.Do(request)
			if err != nil {
				t.Fatal(err)
			}
			defer response.Body.Close()
			body, err := io.ReadAll(response.Body)
			if err != nil {
				t.Fatal(err)
			}
			if response.StatusCode != route.status {
				t.Fatalf("status = %d, want %d: %s", response.StatusCode, route.status, body)
			}
		})
	}
}

func TestPipelineClosedStageClassification(t *testing.T) {
	for _, stage := range []string{"lost", "closed_lost"} {
		if !isLostPipelineStage(stage) {
			t.Errorf("isLostPipelineStage(%q) = false", stage)
		}
	}
	for _, stage := range []string{"won", "closed_won"} {
		if !isWonPipelineStage(stage) {
			t.Errorf("isWonPipelineStage(%q) = false", stage)
		}
	}
	for _, stage := range []string{"lead", "proposal_sent"} {
		if isLostPipelineStage(stage) || isWonPipelineStage(stage) {
			t.Errorf("open stage %q classified as closed", stage)
		}
	}
}

func TestPipelineOptionalValueAndDefaults(t *testing.T) {
	if got := defaultPipelineString(" ", "INR"); got != "INR" {
		t.Fatalf("defaultPipelineString(blank) = %q, want INR", got)
	}
	if got := defaultPipelineString("USD", "INR"); got != "USD" {
		t.Fatalf("defaultPipelineString(USD) = %q, want USD", got)
	}
	if got := optionalPipelineValue(nil, 10); got != 10 {
		t.Fatalf("optionalPipelineValue(nil) = %v, want fallback 10", got)
	}
	if got := optionalPipelineValue(0, 10); got != 0 {
		t.Fatalf("optionalPipelineValue(0) = %v, want explicit 0", got)
	}
}

func TestPipelineDateClearsEmptyAndPreservesISOValues(t *testing.T) {
	if got := pipelineDate(""); got != nil {
		t.Fatalf("pipelineDate(empty) = %v, want nil", got)
	}
	want := "2026-10-21T12:00:00Z"
	if got := pipelineDate(want); got != want {
		t.Fatalf("pipelineDate(ISO) = %v, want %s", got, want)
	}
}

func TestPipelineStatusLabel(t *testing.T) {
	if got := pipelineStatusLabel("pending_approval"); got != "Pending Approval" {
		t.Fatalf("pipelineStatusLabel() = %q, want Pending Approval", got)
	}
}
