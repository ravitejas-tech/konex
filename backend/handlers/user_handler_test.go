package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/tests"
	_ "github.com/thob/scoutr/backend/migrations"
)

func TestUserRoleRelationAPI(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterUserHooks(app)
	h := &proposalTestHarness{app: app}
	adminRole, err := app.FindFirstRecordByFilter("roles", `name = "admin"`)
	if err != nil {
		t.Fatal(err)
	}
	accountsRole, err := app.FindFirstRecordByFilter("roles", `name = "accounts"`)
	if err != nil {
		t.Fatal(err)
	}
	admin := h.save(t, "users", map[string]any{
		"email": "role-admin@example.test", "username": "role-admin", "password": "test-password-12345",
		"is_active": true, "role": adminRole.Id,
	})
	token, err := admin.NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	send := func(method, path, body, auth string, status int) map[string]any {
		t.Helper()
		r := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		if auth != "" {
			r.Header.Set("Authorization", auth)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: HTTP %d, expected %d: %s", method, path, w.Code, status, w.Body.String())
		}
		var result map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	payload := func(role string) string {
		return fmt.Sprintf(`{"email":"role-member@example.test","username":"role-member","password":"test-password-12345","passwordConfirm":"test-password-12345","role":%q,"modules":["users"]}`, role)
	}
	send("POST", "collections/users/records", payload("accounts"), token, 400)
	send("POST", "collections/users/records", payload(""), token, 400)
	member := send("POST", "collections/users/records", payload(accountsRole.Id), token, 200)
	id := member["id"].(string)
	user, err := app.FindRecordById("users", id)
	if err != nil {
		t.Fatal(err)
	}
	if !user.GetBool("is_active") || user.GetString("role") != accountsRole.Id || user.Collection().Fields.GetByName("modules") != nil {
		t.Fatal("user creation did not use the selected role or trusted client module assignments")
	}
	login := send("POST", "collections/users/auth-with-password?expand=role",
		`{"identity":"role-member","password":"test-password-12345"}`, "", http.StatusOK)
	memberToken := login["token"].(string)
	record := login["record"].(map[string]any)
	role := record["expand"].(map[string]any)["role"].(map[string]any)
	if role["id"] != accountsRole.Id || role["name"] != "accounts" {
		t.Fatal("authentication did not expand the user's selected role")
	}
	send("POST", "collections/users/auth-refresh?expand=role", `{}`, memberToken, http.StatusOK)
	send("GET", "collections/roles/records/"+adminRole.Id, "", memberToken, http.StatusNotFound)
	deniedUsers := send("GET", "collections/users/records", "", memberToken, http.StatusOK)
	if len(deniedUsers["items"].([]any)) != 0 {
		t.Fatal("user without the users module could list other users")
	}
	lead := h.save(t, "leads", map[string]any{"name": "Permission test", "email": "role-lead@example.test"})
	send("GET", "collections/leads/records/"+lead.Id, "", memberToken, http.StatusNotFound)
	send("POST", "collections/leads/records", `{"name":"Denied","email":"denied@example.test"}`, memberToken, http.StatusBadRequest)
	send("PATCH", "collections/roles/records/"+accountsRole.Id, `{"modules":["dashboard","leads"]}`, token, http.StatusOK)
	// Keep the existing token: access must come from the role, not a user mirror.
	send("GET", "collections/leads/records/"+lead.Id, "", memberToken, http.StatusOK)
	created := send("POST", "collections/leads/records", `{"name":"Allowed","email":"allowed@example.test"}`, memberToken, http.StatusOK)
	send("PATCH", "collections/leads/records/"+created["id"].(string), `{"name":"Updated"}`, memberToken, http.StatusOK)
	send("PATCH", "collections/roles/records/"+accountsRole.Id, `{"name":"finance","modules":["dashboard"]}`, token, http.StatusOK)
	send("GET", "collections/leads/records/"+lead.Id, "", memberToken, http.StatusNotFound)
	send("PATCH", "collections/leads/records/"+created["id"].(string), `{"name":"Denied update"}`, memberToken, http.StatusNotFound)
	send("POST", "collections/users/auth-refresh?expand=role", `{}`, memberToken, http.StatusOK)
	user, err = app.FindRecordById("users", id)
	if err != nil || user.GetString("role") != accountsRole.Id {
		t.Fatal("role rename broke the user relation")
	}
	allowed, err := UserHasModule(app, user, "proposals")
	if err != nil || allowed {
		t.Fatal("authorization retained a removed role module")
	}
	send("PATCH", "collections/users/records/"+id, fmt.Sprintf(`{"role":%q}`, adminRole.Id), token, 200)
	user, err = app.FindRecordById("users", id)
	if err != nil {
		t.Fatal(err)
	}
	allowed, err = UserHasModule(app, user, "users")
	if err != nil || !allowed {
		t.Fatal("changing the selected role did not update access")
	}
	send("GET", "collections/users/records", "", memberToken, http.StatusOK)
}
