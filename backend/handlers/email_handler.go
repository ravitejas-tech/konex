package handlers

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"mime/multipart"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thob/scoutr/backend/services"
)

const (
	emailBlastBatchDefault = 100
	emailBlastDelayDefault = 20
	emailCSVMaxSize        = 10 << 20
)

var (
	emailPattern       = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
	emailTemplateToken = regexp.MustCompile(`\{\s*([a-zA-Z0-9_]+)\s*\}`)
	emailSendLocks     sync.Map
)

type emailBlastCSVRow struct {
	Name      string  `json:"name"`
	Email     string  `json:"email"`
	Company   *string `json:"company,omitempty"`
	Phone     *string `json:"phone,omitempty"`
	Title     *string `json:"title,omitempty"`
	Industry  *string `json:"industry,omitempty"`
	City      *string `json:"city,omitempty"`
	State     *string `json:"state,omitempty"`
	Country   *string `json:"country,omitempty"`
	LinkedIn  *string `json:"linkedin_url,omitempty"`
	Website   *string `json:"website,omitempty"`
	Source    *string `json:"source,omitempty"`
	Category  *string `json:"category,omitempty"`
	RowNumber int     `json:"row_number"`
	Valid     bool    `json:"valid"`
	Error     *string `json:"error,omitempty"`
}

type emailBlastCSVPreview struct {
	Rows           []emailBlastCSVRow `json:"rows"`
	ValidCount     int                `json:"valid_count"`
	InvalidCount   int                `json:"invalid_count"`
	DuplicateCount int                `json:"duplicate_count"`
}

type emailBlastOutput struct {
	ID                  string  `json:"id"`
	Name                string  `json:"name"`
	Subject             string  `json:"subject"`
	BodyHTML            string  `json:"body_html"`
	BodyText            string  `json:"body_text"`
	SenderName          string  `json:"sender_name"`
	SenderEmail         string  `json:"sender_email"`
	SenderAccountID     string  `json:"sender_account_id,omitempty"`
	BatchSize           int     `json:"batch_size"`
	DelayBetweenBatches int     `json:"delay_between_batches"`
	Status              string  `json:"status"`
	TotalRecipients     int     `json:"total_recipients"`
	TotalSent           int     `json:"total_sent"`
	TotalFailed         int     `json:"total_failed"`
	CreatedBy           string  `json:"created_by,omitempty"`
	CreatedAt           string  `json:"created"`
	SentAt              *string `json:"sent_at,omitempty"`
}

type emailBlastLeadOutput struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	Email        string  `json:"email"`
	Sent         bool    `json:"sent"`
	Failed       bool    `json:"failed"`
	ErrorMessage *string `json:"error_message,omitempty"`
	SentAt       *string `json:"sent_at,omitempty"`
}

func RegisterEmailRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		group := e.Router.Group("/api")
		group.GET("/email-blasts", listEmailBlasts).Bind(apis.RequireAuth("users"))
		group.GET("/email-blasts/", listEmailBlasts).Bind(apis.RequireAuth("users"))
		group.POST("/email-blasts", createEmailBlast).Bind(apis.RequireAuth("users"))
		group.POST("/email-blasts/", createEmailBlast).Bind(apis.RequireAuth("users"))
		group.GET("/email-blasts/{id}", getEmailBlast).Bind(apis.RequireAuth("users"))
		group.GET("/email-blasts/{id}/leads", listEmailBlastLeads).Bind(apis.RequireAuth("users"))
		group.PATCH("/email-blasts/{id}/status", overrideEmailBlastStatus).Bind(apis.RequireAuth("users"))
		group.DELETE("/email-blasts/{id}", deleteEmailBlast).Bind(apis.RequireAuth("users"))
		group.POST("/email/validate-csv", validateEmailBlastCSV).Bind(apis.RequireAuth("users"))
		group.POST("/email/import-csv", importEmailBlastCSV).Bind(apis.RequireAuth("users"))
		group.POST("/email/campaigns/{campaign_id}/attach-csv", attachEmailBlastCSV).Bind(apis.RequireAuth("users"))
		group.POST("/email/send", sendEmailBlast).Bind(apis.RequireAuth("users"))
		return e.Next()
	})
}

func listEmailBlasts(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	records, err := e.App.FindRecordsByFilter("email_blasts", "", "-created", 0, 0)
	if err != nil {
		return e.InternalServerError("Failed to load email blasts.", err)
	}
	result := make([]emailBlastOutput, 0, len(records))
	for _, record := range records {
		result = append(result, emailBlastRecordOutput(record))
	}
	return e.JSON(http.StatusOK, result)
}

func getEmailBlast(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	record, err := e.App.FindRecordById("email_blasts", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("Email blast not found.", err)
	}
	return e.JSON(http.StatusOK, emailBlastRecordOutput(record))
}

func listEmailBlastLeads(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	if _, err := e.App.FindRecordById("email_blasts", e.Request.PathValue("id")); err != nil {
		return e.NotFoundError("Email blast not found.", err)
	}
	records, err := e.App.FindRecordsByFilter(
		"email_blast_leads",
		"campaign = {:campaign}",
		"created",
		0,
		0,
		dbx.Params{"campaign": e.Request.PathValue("id")},
	)
	if err != nil {
		return e.InternalServerError("Failed to load email blast recipients.", err)
	}
	result := make([]emailBlastLeadOutput, 0, len(records))
	for _, record := range records {
		result = append(result, emailBlastLeadRecordOutput(record))
	}
	return e.JSON(http.StatusOK, result)
}

func createEmailBlast(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	var body struct {
		Name                string `json:"name"`
		Subject             string `json:"subject"`
		BodyHTML            string `json:"body_html"`
		BodyText            string `json:"body_text"`
		SenderAccountID     string `json:"sender_account_id"`
		BatchSize           *int   `json:"batch_size"`
		DelayBetweenBatches *int   `json:"delay_between_batches"`
	}
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("Invalid email blast.", err)
	}
	body.Name = strings.TrimSpace(body.Name)
	body.Subject = strings.TrimSpace(body.Subject)
	body.SenderAccountID = strings.TrimSpace(body.SenderAccountID)
	if body.Name == "" || body.Subject == "" || body.BodyHTML == "" || body.SenderAccountID == "" {
		return e.BadRequestError("Name, subject, body, and sender account are required.", nil)
	}
	sender, err := e.App.FindRecordById("sender_accounts", body.SenderAccountID)
	if err != nil {
		return e.NotFoundError("Sender account not found.", err)
	}
	batchSize := emailBlastBatchDefault
	if body.BatchSize != nil {
		if *body.BatchSize < 1 || *body.BatchSize > 1000 {
			return e.BadRequestError("Batch size must be between 1 and 1000.", nil)
		}
		batchSize = *body.BatchSize
	}
	delay := emailBlastDelayDefault
	if body.DelayBetweenBatches != nil {
		if *body.DelayBetweenBatches < 0 || *body.DelayBetweenBatches > 86400 {
			return e.BadRequestError("Batch delay must be between 0 and 86400 seconds.", nil)
		}
		delay = *body.DelayBetweenBatches
	}
	collection, err := e.App.FindCollectionByNameOrId("email_blasts")
	if err != nil {
		return e.InternalServerError("Email blasts are unavailable.", err)
	}
	record := core.NewRecord(collection)
	record.Set("name", body.Name)
	record.Set("subject", body.Subject)
	record.Set("body_html", body.BodyHTML)
	record.Set("body_text", body.BodyText)
	record.Set("sender_name", sender.GetString("name"))
	record.Set("sender_email", sender.GetString("email"))
	record.Set("sender_account", sender.Id)
	record.Set("batch_size", batchSize)
	record.Set("delay_between_batches", delay)
	record.Set("status", "draft")
	record.Set("total_recipients", 0)
	record.Set("total_sent", 0)
	record.Set("total_failed", 0)
	record.Set("created_by", e.Auth.GetString("username"))
	if err := e.App.Save(record); err != nil {
		return e.BadRequestError("Could not create email blast.", err)
	}
	return e.JSON(http.StatusCreated, emailBlastRecordOutput(record))
}

func overrideEmailBlastStatus(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	record, err := e.App.FindRecordById("email_blasts", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("Email blast not found.", err)
	}
	var body struct {
		Status string `json:"status"`
	}
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("Invalid status update.", err)
	}
	switch body.Status {
	case "draft", "sending", "completed", "failed":
	default:
		return e.BadRequestError("Status must be draft, sending, completed, or failed.", nil)
	}
	record.Set("status", body.Status)
	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Could not update email blast status.", err)
	}
	return e.JSON(http.StatusOK, emailBlastRecordOutput(record))
}

func deleteEmailBlast(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	blast, err := e.App.FindRecordById("email_blasts", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("Email blast not found.", err)
	}
	if blast.GetString("status") == "sending" {
		return e.BadRequestError("Cannot delete a blast that is currently sending.", nil)
	}
	leads, err := e.App.FindRecordsByFilter(
		"email_blast_leads",
		"campaign = {:campaign}",
		"",
		0,
		0,
		dbx.Params{"campaign": blast.Id},
	)
	if err != nil {
		return e.InternalServerError("Could not load email blast recipients.", err)
	}
	for _, recipient := range leads {
		if err := e.App.Delete(recipient); err != nil {
			return e.InternalServerError("Could not remove email blast recipients.", err)
		}
	}
	if err := e.App.Delete(blast); err != nil {
		return e.InternalServerError("Could not delete email blast.", err)
	}
	return e.NoContent(http.StatusNoContent)
}

func validateEmailBlastCSV(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	content, filename, err := readEmailCSVUpload(e)
	if err != nil {
		return e.BadRequestError(err.Error(), nil)
	}
	if !strings.EqualFold(fileExtension(filename), ".csv") {
		return e.BadRequestError("Only CSV files are accepted.", nil)
	}
	existing, err := emailLeadAddressSet(e.App)
	if err != nil {
		return e.InternalServerError("Could not check existing leads.", err)
	}
	return e.JSON(http.StatusOK, validateEmailCSV(content, existing))
}

func importEmailBlastCSV(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	content, _, err := readEmailCSVUpload(e)
	if err != nil {
		return e.BadRequestError(err.Error(), nil)
	}
	existing, err := emailLeadAddressSet(e.App)
	if err != nil {
		return e.InternalServerError("Could not check existing leads.", err)
	}
	preview := validateEmailCSV(content, existing)
	source := strings.TrimSpace(e.Request.URL.Query().Get("source"))
	if source == "" {
		source = "csv_import"
	}
	collection, err := e.App.FindCollectionByNameOrId("leads")
	if err != nil {
		return e.InternalServerError("Leads are unavailable.", err)
	}
	imported := 0
	err = e.App.RunInTransaction(func(txApp core.App) error {
		for _, row := range preview.Rows {
			if !row.Valid {
				continue
			}
			lead := core.NewRecord(collection)
			lead.Set("name", row.Name)
			lead.Set("email", row.Email)
			lead.Set("company", stringOrEmpty(row.Company))
			lead.Set("source", source)
			lead.Set("status", "new")
			if err := txApp.Save(lead); err != nil {
				return err
			}
			imported++
		}
		return nil
	})
	if err != nil {
		return e.InternalServerError("Could not import CSV leads.", err)
	}
	return e.JSON(http.StatusOK, map[string]int{
		"imported": imported,
		"skipped":  preview.InvalidCount + preview.DuplicateCount,
	})
}

func attachEmailBlastCSV(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	blast, err := e.App.FindRecordById("email_blasts", e.Request.PathValue("campaign_id"))
	if err != nil {
		return e.NotFoundError("Email blast not found.", err)
	}
	content, _, err := readEmailCSVUpload(e)
	if err != nil {
		return e.BadRequestError(err.Error(), nil)
	}
	preview := validateEmailCSV(content, nil)
	recipientCollection, err := e.App.FindCollectionByNameOrId("email_blast_leads")
	if err != nil {
		return e.InternalServerError("Email blast recipients are unavailable.", err)
	}
	added := 0
	err = e.App.RunInTransaction(func(txApp core.App) error {
		txBlast, err := txApp.FindRecordById("email_blasts", blast.Id)
		if err != nil {
			return err
		}
		for _, row := range preview.Rows {
			if !row.Valid {
				continue
			}
			var linkedLeadID string
			matched, findErr := txApp.FindFirstRecordByFilter(
				"leads",
				"email = {:email}",
				dbx.Params{"email": row.Email},
			)
			if findErr == nil {
				linkedLeadID = matched.Id
			} else if !errors.Is(findErr, sql.ErrNoRows) {
				// FindFirstRecordByFilter returns sql.ErrNoRows for a missing address.
				// An absent matching lead is expected; other lookup failures are not.
				return fmt.Errorf("find lead for %q: %w", row.Email, findErr)
			}
			recipient := core.NewRecord(recipientCollection)
			recipient.Set("campaign", txBlast.Id)
			if linkedLeadID != "" {
				recipient.Set("lead", linkedLeadID)
			}
			recipient.Set("name", row.Name)
			recipient.Set("email", row.Email)
			recipient.Set("sent", false)
			recipient.Set("failed", false)
			if err := txApp.Save(recipient); err != nil {
				return err
			}
			added++
		}
		txBlast.Set("total_recipients", added)
		return txApp.Save(txBlast)
	})
	if err != nil {
		return e.InternalServerError("Could not attach CSV recipients.", err)
	}
	return e.JSON(http.StatusOK, map[string]int{
		"added":   added,
		"skipped": preview.InvalidCount,
	})
}

func sendEmailBlast(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	var body struct {
		CampaignID string `json:"campaign_id"`
		DryRun     bool   `json:"dry_run"`
		Rerun      bool   `json:"rerun"`
	}
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("Invalid send request.", err)
	}
	body.CampaignID = strings.TrimSpace(body.CampaignID)
	blast, err := e.App.FindRecordById("email_blasts", body.CampaignID)
	if err != nil {
		return e.NotFoundError("Email blast not found.", err)
	}
	lockValue, _ := emailSendLocks.LoadOrStore(blast.Id, &sync.Mutex{})
	lock := lockValue.(*sync.Mutex)
	lock.Lock()
	defer lock.Unlock()
	blast, err = e.App.FindRecordById("email_blasts", blast.Id)
	if err != nil {
		return e.NotFoundError("Email blast not found.", err)
	}
	recipients, err := emailBlastRecipients(e.App, blast.Id)
	if err != nil {
		return e.InternalServerError("Could not load email blast recipients.", err)
	}
	if validationError := emailBlastSendValidation(blast.GetString("status"), body.DryRun, body.Rerun, len(recipients)); validationError != "" {
		return e.BadRequestError(validationError, nil)
	}
	if body.Rerun && !body.DryRun {
		for _, recipient := range recipients {
			recipient.Set("sent", false)
			recipient.Set("failed", false)
			recipient.Set("error_message", "")
			recipient.Set("sent_at", "")
			if err := e.App.Save(recipient); err != nil {
				return e.InternalServerError("Could not reset email blast recipients.", err)
			}
		}
		blast.Set("total_sent", 0)
		blast.Set("total_failed", 0)
		blast.Set("sent_at", "")
	}
	if body.DryRun {
		blast.Set("status", "draft")
	} else {
		blast.Set("status", "sending")
	}
	if err := e.App.Save(blast); err != nil {
		return e.InternalServerError("Could not start email blast.", err)
	}
	go runEmailBlast(e.App, blast.Id, body.DryRun)
	return e.JSON(http.StatusOK, map[string]any{
		"message":          "Email blast started",
		"dry_run":          body.DryRun,
		"total_recipients": len(recipients),
	})
}

func emailBlastSendValidation(status string, dryRun, rerun bool, recipientCount int) string {
	if status == "sending" {
		return "Email blast is already sending."
	}
	if status == "completed" && !dryRun && !rerun {
		return "Email blast already completed. Rerun it to send to everyone again, or create a new blast."
	}
	if recipientCount == 0 {
		return "No recipients attached to this email blast."
	}
	return ""
}

func runEmailBlast(app core.App, campaignID string, dryRun bool) {
	blast, err := app.FindRecordById("email_blasts", campaignID)
	if err != nil {
		log.Printf("email blast %s not found: %v", campaignID, err)
		return
	}
	recipients, err := emailBlastRecipients(app, campaignID)
	if err != nil || len(recipients) == 0 {
		log.Printf("email blast %s has no readable recipients: %v", campaignID, err)
		return
	}
	if dryRun {
		log.Printf("[DRY RUN] Email blast %s: would send to %d recipients", campaignID, len(recipients))
		for _, recipient := range recipients {
			log.Printf("[DRY RUN] -> %s <%s>", recipient.GetString("name"), recipient.GetString("email"))
		}
		blast.Set("status", "draft")
		if err := app.Save(blast); err != nil {
			log.Printf("could not restore email blast %s after dry run: %v", campaignID, err)
		}
		return
	}
	if err := sendEmailBlastRecipients(app, blast, recipients); err != nil {
		log.Printf("email blast %s failed: %v", campaignID, err)
		if current, findErr := app.FindRecordById("email_blasts", campaignID); findErr == nil {
			current.Set("status", "failed")
			current.Set("error_message", err.Error())
			_ = app.Save(current)
		}
	}
}

func sendEmailBlastRecipients(app core.App, blast *core.Record, recipients []*core.Record) error {
	senderID := blast.GetString("sender_account")
	if senderID == "" {
		return errors.New("email blast has no sender account")
	}
	sender, err := app.FindRecordById("sender_accounts", senderID)
	if err != nil {
		return fmt.Errorf("sender account not found")
	}
	clientID := strings.TrimSpace(os.Getenv("GMAIL_CLIENT_ID"))
	clientSecret := strings.TrimSpace(os.Getenv("GMAIL_CLIENT_SECRET"))
	if clientID == "" {
		clientID = sender.GetString("gmail_client_id")
	}
	if clientSecret == "" {
		clientSecret = sender.GetString("gmail_client_secret")
	}
	refreshToken := sender.GetString("gmail_refresh_token")
	if clientID == "" || clientSecret == "" || refreshToken == "" {
		return errors.New("Gmail OAuth credentials are not configured for this sender")
	}
	ctx := context.Background()
	accessToken, err := services.RefreshGmailAccessToken(ctx, clientID, clientSecret, refreshToken)
	if err != nil {
		return fmt.Errorf("could not refresh Gmail access token: %w", err)
	}
	batchSize := blast.GetInt("batch_size")
	if batchSize <= 0 {
		batchSize = emailBlastBatchDefault
	}
	delay := blast.GetInt("delay_between_batches")
	successCount, failedCount := 0, 0
	for start := 0; start < len(recipients); start += batchSize {
		end := start + batchSize
		if end > len(recipients) {
			end = len(recipients)
		}
		for _, recipient := range recipients[start:end] {
			if recipient.GetBool("sent") {
				continue
			}
			vars := emailRecipientVariables(app, recipient)
			raw, err := services.BuildEmailBlastMessage(
				vars,
				blast.GetString("subject"),
				blast.GetString("body_html"),
				blast.GetString("body_text"),
				blast.GetString("sender_name"),
				blast.GetString("sender_email"),
			)
			if err == nil {
				err = services.SendGmailMessage(ctx, accessToken, raw)
			}
			if err != nil {
				recipient.Set("sent", false)
				recipient.Set("failed", true)
				recipient.Set("error_message", err.Error())
				failedCount++
			} else {
				recipient.Set("sent", true)
				recipient.Set("failed", false)
				recipient.Set("error_message", "")
				recipient.Set("sent_at", time.Now().UTC().Format(time.RFC3339Nano))
				successCount++
			}
			if err := app.Save(recipient); err != nil {
				return fmt.Errorf("could not save recipient result: %w", err)
			}
			if err == nil {
				if lead := emailLinkedLead(app, recipient); lead != nil && lead.GetString("status") == "new" {
					lead.Set("status", "contacted")
					_ = app.Save(lead)
				}
			}
			time.Sleep(300 * time.Millisecond)
		}
		blast.Set("total_sent", successCount)
		blast.Set("total_failed", failedCount)
		if err := app.Save(blast); err != nil {
			return fmt.Errorf("could not save email blast progress: %w", err)
		}
		if end < len(recipients) && delay > 0 {
			time.Sleep(time.Duration(delay) * time.Second)
		}
	}
	blast.Set("status", "completed")
	blast.Set("sent_at", time.Now().UTC().Format(time.RFC3339Nano))
	blast.Set("error_message", "")
	if err := app.Save(blast); err != nil {
		return fmt.Errorf("could not mark email blast completed: %w", err)
	}
	return nil
}

func emailRecipientVariables(app core.App, recipient *core.Record) map[string]string {
	variables := map[string]string{
		"name": recipient.GetString("name"), "email": recipient.GetString("email"),
		"company": "", "phone": "", "title": "", "industry": "", "city": "",
		"state": "", "country": "", "linkedin_url": "", "website": "", "category": "",
	}
	lead := emailLinkedLead(app, recipient)
	if lead == nil {
		return variables
	}
	for key := range variables {
		if key != "name" && key != "email" {
			if value := lead.GetString(key); value != "" {
				variables[key] = value
			}
		}
	}
	if variables["name"] == "" {
		variables["name"] = lead.GetString("name")
	}
	if variables["email"] == "" {
		variables["email"] = lead.GetString("email")
	}
	return variables
}

func emailLinkedLead(app core.App, recipient *core.Record) *core.Record {
	if leadID := recipient.GetString("lead"); leadID != "" {
		lead, err := app.FindRecordById("leads", leadID)
		if err == nil {
			return lead
		}
	}
	lead, err := app.FindFirstRecordByFilter(
		"leads",
		"email = {:email}",
		dbx.Params{"email": recipient.GetString("email")},
	)
	if err != nil {
		return nil
	}
	return lead
}

func emailBlastRecipients(app core.App, campaignID string) ([]*core.Record, error) {
	return app.FindRecordsByFilter(
		"email_blast_leads",
		"campaign = {:campaign}",
		"created",
		0,
		0,
		dbx.Params{"campaign": campaignID},
	)
}

func emailBlastRecordOutput(record *core.Record) emailBlastOutput {
	result := emailBlastOutput{
		ID:                  record.Id,
		Name:                record.GetString("name"),
		Subject:             record.GetString("subject"),
		BodyHTML:            record.GetString("body_html"),
		BodyText:            record.GetString("body_text"),
		SenderName:          record.GetString("sender_name"),
		SenderEmail:         record.GetString("sender_email"),
		SenderAccountID:     record.GetString("sender_account"),
		BatchSize:           record.GetInt("batch_size"),
		DelayBetweenBatches: record.GetInt("delay_between_batches"),
		Status:              record.GetString("status"),
		TotalRecipients:     record.GetInt("total_recipients"),
		TotalSent:           record.GetInt("total_sent"),
		TotalFailed:         record.GetInt("total_failed"),
		CreatedBy:           record.GetString("created_by"),
		CreatedAt:           record.GetString("created"),
	}
	if sentAt := record.GetString("sent_at"); sentAt != "" {
		result.SentAt = &sentAt
	}
	if result.BatchSize == 0 {
		result.BatchSize = emailBlastBatchDefault
	}
	if result.DelayBetweenBatches == 0 {
		// A zero value is a supported setting; only old records with no value
		// should inherit the Python default.
		if record.Get("delay_between_batches") == nil {
			result.DelayBetweenBatches = emailBlastDelayDefault
		}
	}
	return result
}

func emailBlastLeadRecordOutput(record *core.Record) emailBlastLeadOutput {
	result := emailBlastLeadOutput{
		ID: record.Id, Name: record.GetString("name"), Email: record.GetString("email"),
		Sent: record.GetBool("sent"), Failed: record.GetBool("failed"),
	}
	if value := record.GetString("error_message"); value != "" {
		result.ErrorMessage = &value
	}
	if value := record.GetString("sent_at"); value != "" {
		result.SentAt = &value
	}
	return result
}

func validateEmailCSV(content []byte, existingEmails map[string]struct{}) emailBlastCSVPreview {
	preview := emailBlastCSVPreview{Rows: []emailBlastCSVRow{}}
	content = bytes.TrimPrefix(content, []byte{0xef, 0xbb, 0xbf})
	reader := csv.NewReader(bytes.NewReader(content))
	reader.FieldsPerRecord = -1
	header, err := reader.Read()
	if err != nil {
		if errors.Is(err, io.EOF) {
			return preview
		}
		return invalidEmailCSVHeader(&preview)
	}
	headers := make(map[string]int, len(header))
	for index, value := range header {
		headers[strings.ToLower(strings.TrimSpace(value))] = index
	}
	nameCol, hasName := headers["name"]
	firstNameCol, hasFirstName := headers["first name"]
	if !hasFirstName {
		firstNameCol, hasFirstName = headers["firstname"]
	}
	lastNameCol, hasLastName := headers["last name"]
	if !hasLastName {
		lastNameCol, hasLastName = headers["lastname"]
	}
	emailCol, hasEmail := headers["email"]
	if (!hasName && !hasFirstName) || !hasEmail {
		return invalidEmailCSVHeader(&preview)
	}
	seen := make(map[string]struct{})
	lineNumber := 2
	for {
		values, readErr := reader.Read()
		if errors.Is(readErr, io.EOF) {
			break
		}
		if readErr != nil {
			lineNumber++
			preview.InvalidCount++
			message := "Malformed CSV row"
			preview.Rows = append(preview.Rows, emailBlastCSVRow{RowNumber: lineNumber - 1, Valid: false, Error: &message})
			continue
		}
		row := emailBlastCSVRow{RowNumber: lineNumber}
		lineNumber++
		if hasName {
			row.Name = csvValue(values, nameCol)
		} else {
			row.Name = strings.TrimSpace(csvValue(values, firstNameCol) + " " + valueOrEmpty(csvOptionalValue(values, lastNameCol, hasLastName)))
		}
		row.Email = strings.ToLower(strings.TrimSpace(csvValue(values, emailCol)))
		row.Company = csvColumn(values, headers, "company", "company name", "company_name")
		row.Phone = csvColumn(values, headers, "phone", "mobile phone", "work direct phone", "mobile", "corporate phone", "phone number")
		row.Title = csvColumn(values, headers, "title", "job title", "designation")
		row.Industry = csvColumn(values, headers, "industry")
		row.City = csvColumn(values, headers, "city")
		row.State = csvColumn(values, headers, "state")
		row.Country = csvColumn(values, headers, "country")
		row.LinkedIn = csvColumn(values, headers, "person linkedin url", "linkedin url", "linkedin_url", "linkedin")
		row.Website = csvColumn(values, headers, "website", "domain")
		row.Source = csvColumn(values, headers, "source", "lists")
		row.Category = csvColumn(values, headers, "category")
		row.Valid = true
		var rowError string
		switch {
		case row.Name == "":
			rowError, row.Valid = "Missing name", false
		case row.Email == "":
			rowError, row.Valid = "Missing email", false
		case !emailPattern.MatchString(row.Email):
			rowError, row.Valid = "Invalid email format", false
		case hasEmailAddress(seen, row.Email):
			rowError, row.Valid = "Duplicate in file", false
			preview.DuplicateCount++
		case hasEmailAddress(existingEmails, row.Email):
			rowError, row.Valid = "Already in database", false
			preview.DuplicateCount++
		}
		if row.Valid {
			seen[row.Email] = struct{}{}
			preview.ValidCount++
		} else {
			row.Error = &rowError
			if rowError != "Duplicate in file" && rowError != "Already in database" {
				preview.InvalidCount++
			}
		}
		preview.Rows = append(preview.Rows, row)
	}
	return preview
}

func invalidEmailCSVHeader(preview *emailBlastCSVPreview) emailBlastCSVPreview {
	message := "CSV must have a name column (or 'first name') and an 'email' column"
	preview.Rows = append(preview.Rows, emailBlastCSVRow{
		Name: "", Email: "", RowNumber: 1, Valid: false, Error: &message,
	})
	preview.InvalidCount = 1
	return *preview
}

func csvColumn(row []string, headers map[string]int, names ...string) *string {
	for _, name := range names {
		if index, ok := headers[name]; ok {
			if value := cleanCSVValue(csvValue(row, index)); value != "" {
				return &value
			}
		}
	}
	return nil
}

func csvOptionalValue(row []string, index int, present bool) *string {
	if !present {
		return nil
	}
	value := csvValue(row, index)
	return &value
}

func csvValue(row []string, index int) string {
	if index < 0 || index >= len(row) {
		return ""
	}
	return strings.TrimSpace(row[index])
}

func cleanCSVValue(value string) string {
	value = strings.TrimSpace(value)
	return strings.TrimPrefix(value, "'")
}

func valueOrEmpty(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func stringOrEmpty(value *string) string {
	return valueOrEmpty(value)
}

func hasEmailAddress(addresses map[string]struct{}, email string) bool {
	_, ok := addresses[strings.ToLower(email)]
	return ok
}

func emailLeadAddressSet(app core.App) (map[string]struct{}, error) {
	records, err := app.FindAllRecords("leads")
	if err != nil {
		return nil, err
	}
	result := make(map[string]struct{}, len(records))
	for _, record := range records {
		if email := strings.ToLower(strings.TrimSpace(record.GetString("email"))); email != "" {
			result[email] = struct{}{}
		}
	}
	return result, nil
}

func readEmailCSVUpload(e *core.RequestEvent) ([]byte, string, error) {
	mediaType, params, err := mime.ParseMediaType(e.Request.Header.Get("Content-Type"))
	if err != nil || mediaType != "multipart/form-data" || params["boundary"] == "" {
		return nil, "", errors.New("CSV file upload is required")
	}
	if e.Request.ContentLength > emailCSVMaxSize {
		return nil, "", fmt.Errorf("CSV upload exceeds the %d MB size limit", emailCSVMaxSize>>20)
	}
	reader := multipart.NewReader(io.LimitReader(e.Request.Body, emailCSVMaxSize+1), params["boundary"])
	for {
		part, partErr := reader.NextPart()
		if errors.Is(partErr, io.EOF) {
			break
		}
		if partErr != nil {
			return nil, "", errors.New("could not read CSV upload")
		}
		if part.FormName() != "file" {
			_ = part.Close()
			continue
		}
		content, readErr := io.ReadAll(io.LimitReader(part, emailCSVMaxSize+1))
		_ = part.Close()
		if readErr != nil {
			return nil, "", errors.New("could not read CSV upload")
		}
		if len(content) > emailCSVMaxSize {
			return nil, "", fmt.Errorf("CSV upload exceeds the %d MB size limit", emailCSVMaxSize>>20)
		}
		if len(content) == 0 {
			return nil, part.FileName(), errors.New("CSV file is empty")
		}
		return content, part.FileName(), nil
	}
	return nil, "", errors.New("CSV file upload is required")
}

func fileExtension(filename string) string {
	index := strings.LastIndex(filename, ".")
	if index < 0 {
		return ""
	}
	return filename[index:]
}
