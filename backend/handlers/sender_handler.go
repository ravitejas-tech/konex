package handlers

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

const gmailTokenEndpoint = "https://oauth2.googleapis.com/token"

type gmailTokenResponse struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int    `json:"expires_in"`
}

type gmailProfileResponse struct {
	EmailAddress string `json:"emailAddress"`
}

func RegisterSenderRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		group := e.Router.Group("/api")
		group.GET("/senders", listSenders).Bind(apis.RequireAuth("users"))
		group.PATCH("/senders/{id}", updateSender).Bind(apis.RequireAuth("users"))
		group.DELETE("/senders/{id}", deleteSender).Bind(apis.RequireAuth("users"))
		group.GET("/senders/gmail/connect", startSenderOAuth).Bind(apis.RequireAuth("users"))
		group.GET("/senders/gmail/callback", finishSenderOAuth)
		group.POST("/senders/{id}/test", testSenderOAuth).Bind(apis.RequireAuth("users"))
		return e.Next()
	})
}

func listSenders(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "senders"); err != nil {
		return err
	}
	records, err := e.App.FindRecordsByFilter("sender_accounts", "", "created", 0, 0)
	if err != nil {
		return e.InternalServerError("Failed to load sender accounts.", err)
	}
	result := make([]map[string]any, 0, len(records))
	for _, record := range records {
		result = append(result, senderPublicOutput(record))
	}
	return e.JSON(http.StatusOK, result)
}

func updateSender(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "senders"); err != nil {
		return err
	}
	record, err := e.App.FindRecordById("sender_accounts", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("Sender account not found.", err)
	}
	var body struct {
		Name      *string `json:"name"`
		IsDefault *bool   `json:"is_default"`
	}
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("Invalid sender update.", err)
	}
	if body.Name != nil {
		name := strings.TrimSpace(*body.Name)
		if name == "" {
			return e.BadRequestError("Sender display name is required.", nil)
		}
		record.Set("name", name)
	}
	if body.IsDefault != nil {
		record.Set("is_default", *body.IsDefault)
	}
	if err := e.App.RunInTransaction(func(txApp core.App) error {
		if body.IsDefault != nil && *body.IsDefault {
			if err := clearOtherDefaultSenders(txApp, record.Id); err != nil {
				return err
			}
		}
		if err := txApp.Save(record); err != nil {
			return fmt.Errorf("save sender account: %w", err)
		}
		if body.Name != nil {
			return propagateSenderName(txApp, record.Id, record.GetString("name"))
		}
		return nil
	}); err != nil {
		return e.InternalServerError("Could not update sender account.", err)
	}
	return e.JSON(http.StatusOK, senderPublicOutput(record))
}

func senderPublicOutput(record *core.Record) map[string]any {
	return map[string]any{
		"id":         record.Id,
		"name":       record.GetString("name"),
		"email":      record.GetString("email"),
		"is_default": record.GetBool("is_default"),
		"created":    record.GetString("created"),
	}
}

func deleteSender(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "senders"); err != nil {
		return err
	}
	record, err := e.App.FindRecordById("sender_accounts", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("Sender account not found.", err)
	}
	if err := e.App.Delete(record); err != nil {
		return e.InternalServerError("Could not delete sender account.", err)
	}
	return e.NoContent(http.StatusNoContent)
}

func startSenderOAuth(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "senders"); err != nil {
		return err
	}
	clientID := os.Getenv("GMAIL_CLIENT_ID")
	if clientID == "" || os.Getenv("GMAIL_CLIENT_SECRET") == "" {
		return e.BadRequestError("Gmail OAuth is not configured. Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.", nil)
	}
	query := e.Request.URL.Query()
	name := strings.TrimSpace(query.Get("name"))
	if name == "" {
		return e.BadRequestError("Sender display name is required.", nil)
	}

	stateID, err := randomOAuthStateID()
	if err != nil {
		return e.InternalServerError("Could not start Gmail OAuth.", err)
	}
	stateCollection, err := e.App.FindCollectionByNameOrId("gmail_oauth_states")
	if err != nil {
		return e.InternalServerError("Gmail OAuth state storage is unavailable; restart PocketBase to apply migrations.", err)
	}
	state := core.NewRecord(stateCollection)
	state.Set("state_key", stateID)
	state.Set("username", e.Auth.GetString("username"))
	state.Set("name", name)
	state.Set("is_default", query.Get("is_default") == "true")
	state.Set("sender_id", query.Get("sender_id"))
	state.Set("expires_at", time.Now().UTC().Add(10*time.Minute).Format(time.RFC3339Nano))
	if err := e.App.Save(state); err != nil {
		return e.InternalServerError("Could not persist Gmail OAuth state.", err)
	}

	redirectURI := os.Getenv("GMAIL_REDIRECT_URI")
	if redirectURI == "" {
		redirectURI = "http://localhost:8090/api/senders/gmail/callback"
	}
	params := url.Values{
		"client_id":     {clientID},
		"redirect_uri":  {redirectURI},
		"response_type": {"code"},
		"scope":         {"https://mail.google.com/"},
		"access_type":   {"offline"},
		"prompt":        {"consent"},
		"state":         {stateID},
	}
	return e.JSON(http.StatusOK, map[string]string{
		"url": "https://accounts.google.com/o/oauth2/v2/auth?" + params.Encode(),
	})
}

func finishSenderOAuth(e *core.RequestEvent) error {
	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:5180"
	}
	redirect := func(result string) error {
		return e.Redirect(http.StatusFound, frontendURL+"/senders?"+result)
	}
	query := e.Request.URL.Query()
	if query.Get("error") != "" {
		return redirect("error=oauth_denied")
	}
	code, stateID := query.Get("code"), query.Get("state")
	if code == "" || stateID == "" {
		return redirect("error=missing_params")
	}
	state, err := e.App.FindFirstRecordByFilter(
		"gmail_oauth_states",
		"state_key = {:state}",
		dbx.Params{"state": stateID},
	)
	if err != nil {
		return redirect("error=invalid_state")
	}
	expiresAt, err := time.Parse(time.RFC3339Nano, state.GetString("expires_at"))
	if err != nil || time.Now().UTC().After(expiresAt) {
		_ = e.App.Delete(state)
		return redirect("error=invalid_state")
	}
	if err := e.App.Delete(state); err != nil {
		return e.InternalServerError("Could not consume Gmail OAuth state.", err)
	}

	token, err := exchangeGmailCode(e.Request.Context(), code)
	if err != nil {
		return redirect("error=token_exchange_failed")
	}
	profile, err := getGmailProfile(e.Request.Context(), token.AccessToken)
	if err != nil || profile.EmailAddress == "" {
		return redirect("error=profile_failed")
	}

	var sender *core.Record
	senderID := state.GetString("sender_id")
	if senderID != "" {
		sender, err = e.App.FindRecordById("sender_accounts", senderID)
		if err != nil {
			return redirect("error=sender_not_found")
		}
	} else {
		sender, err = e.App.FindFirstRecordByFilter(
			"sender_accounts",
			"email = {:email}",
			dbx.Params{"email": profile.EmailAddress},
		)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return e.InternalServerError("Could not check for an existing sender account.", err)
		}
		if errors.Is(err, sql.ErrNoRows) {
			collection, collectionErr := e.App.FindCollectionByNameOrId("sender_accounts")
			if collectionErr != nil {
				return e.InternalServerError("Sender collection is unavailable.", collectionErr)
			}
			sender = core.NewRecord(collection)
		}
	}
	refreshToken := token.RefreshToken
	if refreshToken == "" {
		refreshToken = sender.GetString("gmail_refresh_token")
	}
	if refreshToken == "" {
		return redirect("error=no_refresh_token")
	}
	sender.Set("name", state.GetString("name"))
	sender.Set("email", profile.EmailAddress)
	sender.Set("gmail_client_id", os.Getenv("GMAIL_CLIENT_ID"))
	sender.Set("gmail_client_secret", os.Getenv("GMAIL_CLIENT_SECRET"))
	sender.Set("gmail_refresh_token", refreshToken)
	sender.Set("is_default", state.GetBool("is_default"))
	if err := e.App.RunInTransaction(func(txApp core.App) error {
		if sender.GetBool("is_default") {
			if err := clearOtherDefaultSenders(txApp, sender.Id); err != nil {
				return err
			}
		}
		return txApp.Save(sender)
	}); err != nil {
		return e.InternalServerError("Could not save connected Gmail account.", err)
	}
	return redirect("connected=true")
}

func testSenderOAuth(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "senders"); err != nil {
		return err
	}
	sender, err := e.App.FindRecordById("sender_accounts", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("Sender account not found.", err)
	}
	clientID := os.Getenv("GMAIL_CLIENT_ID")
	if clientID == "" {
		clientID = sender.GetString("gmail_client_id")
	}
	clientSecret := os.Getenv("GMAIL_CLIENT_SECRET")
	if clientSecret == "" {
		clientSecret = sender.GetString("gmail_client_secret")
	}
	if clientID == "" || clientSecret == "" || sender.GetString("gmail_refresh_token") == "" {
		return e.BadRequestError("Sender account is missing Gmail OAuth credentials.", nil)
	}
	form := url.Values{
		"client_id":     {clientID},
		"client_secret": {clientSecret},
		"refresh_token": {sender.GetString("gmail_refresh_token")},
		"grant_type":    {"refresh_token"},
	}
	request, err := http.NewRequestWithContext(e.Request.Context(), http.MethodPost, gmailTokenEndpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return e.InternalServerError("Could not test Gmail credentials.", err)
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	client := &http.Client{Timeout: 10 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		return e.InternalServerError("Gmail token exchange request failed.", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return e.BadRequestError("Gmail token exchange failed; reconnect this account or check the OAuth configuration.", nil)
	}
	return e.JSON(http.StatusOK, map[string]any{"ok": true, "message": "Credentials are valid — token exchange succeeded"})
}

func exchangeGmailCode(ctx context.Context, code string) (gmailTokenResponse, error) {
	redirectURI := os.Getenv("GMAIL_REDIRECT_URI")
	if redirectURI == "" {
		redirectURI = "http://localhost:8090/api/senders/gmail/callback"
	}
	form := url.Values{
		"code":          {code},
		"client_id":     {os.Getenv("GMAIL_CLIENT_ID")},
		"client_secret": {os.Getenv("GMAIL_CLIENT_SECRET")},
		"redirect_uri":  {redirectURI},
		"grant_type":    {"authorization_code"},
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, gmailTokenEndpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return gmailTokenResponse{}, fmt.Errorf("create Google token exchange request: %w", err)
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	client := &http.Client{Timeout: 15 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		return gmailTokenResponse{}, fmt.Errorf("exchange Gmail OAuth code: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return gmailTokenResponse{}, fmt.Errorf("Google token exchange returned HTTP %d", response.StatusCode)
	}
	var token gmailTokenResponse
	if err := json.NewDecoder(response.Body).Decode(&token); err != nil {
		return gmailTokenResponse{}, fmt.Errorf("decode Google token response: %w", err)
	}
	if token.AccessToken == "" {
		return gmailTokenResponse{}, errors.New("Google token response did not include an access token")
	}
	return token, nil
}

func getGmailProfile(ctx context.Context, accessToken string) (gmailProfileResponse, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://gmail.googleapis.com/gmail/v1/users/me/profile", nil)
	if err != nil {
		return gmailProfileResponse{}, fmt.Errorf("create Gmail profile request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+accessToken)
	client := &http.Client{Timeout: 10 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		return gmailProfileResponse{}, fmt.Errorf("request Gmail profile: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return gmailProfileResponse{}, fmt.Errorf("Gmail profile request returned HTTP %d", response.StatusCode)
	}
	var profile gmailProfileResponse
	if err := json.NewDecoder(response.Body).Decode(&profile); err != nil {
		return gmailProfileResponse{}, fmt.Errorf("decode Gmail profile: %w", err)
	}
	return profile, nil
}

func randomOAuthStateID() (string, error) {
	var bytes [32]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return "", fmt.Errorf("generate OAuth state: %w", err)
	}
	return hex.EncodeToString(bytes[:]), nil
}

func clearOtherDefaultSenders(app core.App, exceptID string) error {
	records, err := app.FindAllRecords("sender_accounts")
	if err != nil {
		return fmt.Errorf("load sender accounts: %w", err)
	}
	for _, record := range records {
		if record.Id == exceptID || !record.GetBool("is_default") {
			continue
		}
		record.Set("is_default", false)
		if err := app.Save(record); err != nil {
			return fmt.Errorf("clear existing default sender: %w", err)
		}
	}
	return nil
}

func propagateSenderName(app core.App, senderID, name string) error {
	blasts, err := app.FindRecordsByFilter("email_blasts", "sender_account = {:sender}", "", 0, 0, dbx.Params{"sender": senderID})
	if err != nil {
		return fmt.Errorf("find email blasts for sender: %w", err)
	}
	for _, blast := range blasts {
		status := blast.GetString("status")
		if status == "completed" || status == "failed" {
			continue
		}
		blast.Set("sender_name", name)
		if err := app.Save(blast); err != nil {
			return fmt.Errorf("update sender name on email blast %s: %w", blast.Id, err)
		}
	}
	return nil
}
