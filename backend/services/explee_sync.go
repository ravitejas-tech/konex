package services

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

const (
	expleeSource              = "explee"
	expleeLeadSource          = "Explee"
	defaultExpleeSyncInterval = 15 * time.Minute
)

// ErrExpleeNotConfigured is returned when EXPLEE_API_KEY is not set.
var ErrExpleeNotConfigured = errors.New("Explee is not configured: set EXPLEE_API_KEY")

// ErrExpleeSyncRunning is returned when a sync is asked for while another one runs.
var ErrExpleeSyncRunning = errors.New("an Explee sync is already running")

// ExpleeSyncResult counts what one sync changed in Scoutr.
type ExpleeSyncResult struct {
	HotLeads        int      `json:"hot_leads"`
	LeadsCreated    int      `json:"leads_created"`
	LeadsUpdated    int      `json:"leads_updated"`
	DealsCreated    int      `json:"deals_created"`
	MessagesAdded   int      `json:"messages_added"`
	TimelineEntries int      `json:"timeline_entries"`
	Errors          []string `json:"errors"`
}

// ExpleeSyncStatus is the outcome of the most recent sync, for the UI.
type ExpleeSyncStatus struct {
	Configured  bool              `json:"configured"`
	Running     bool              `json:"running"`
	LastRunAt   *time.Time        `json:"last_run_at"`
	LastResult  *ExpleeSyncResult `json:"last_result"`
	LastError   string            `json:"last_error"`
	IntervalMin int               `json:"interval_minutes"`
}

var expleeState struct {
	mu      sync.Mutex
	running bool
	status  ExpleeSyncStatus
}

func expleeClientFromEnv() *ExpleeClient {
	key := strings.TrimSpace(os.Getenv("EXPLEE_API_KEY"))
	if key == "" {
		return nil
	}
	return NewExpleeClient(os.Getenv("EXPLEE_BASE_URL"), key)
}

// expleeSyncInterval reads EXPLEE_SYNC_INTERVAL (a Go duration, "0" turns the schedule off).
func expleeSyncInterval() time.Duration {
	raw := strings.TrimSpace(os.Getenv("EXPLEE_SYNC_INTERVAL"))
	if raw == "" {
		return defaultExpleeSyncInterval
	}
	interval, err := time.ParseDuration(raw)
	if err != nil {
		log.Printf("invalid EXPLEE_SYNC_INTERVAL %q, using %s", raw, defaultExpleeSyncInterval)
		return defaultExpleeSyncInterval
	}
	return interval
}

// RegisterExpleeSync schedules the Explee sync and mirrors a lead's Explee thread into
// the timeline of any deal created for that lead.
func RegisterExpleeSync(app core.App) {
	app.OnRecordAfterCreateSuccess("deals").BindFunc(func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		if _, err := MirrorLeadMessagesToDeal(e.App, e.Record); err != nil {
			log.Printf("mirror Explee thread into deal %q: %v", e.Record.Id, err)
		}
		return nil
	})
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		interval := expleeSyncInterval()
		if expleeClientFromEnv() != nil && interval > 0 {
			go runExpleeScheduler(e.App, interval)
		}
		return e.Next()
	})
}

func runExpleeScheduler(app core.App, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		if _, err := RunExpleeSync(context.Background(), app); err != nil && !errors.Is(err, ErrExpleeSyncRunning) {
			log.Printf("Explee sync failed: %v", err)
		}
		<-ticker.C
	}
}

// CurrentExpleeSyncStatus reports the last sync and whether one is running now.
func CurrentExpleeSyncStatus() ExpleeSyncStatus {
	expleeState.mu.Lock()
	defer expleeState.mu.Unlock()
	status := expleeState.status
	status.Configured = expleeClientFromEnv() != nil
	status.Running = expleeState.running
	status.IntervalMin = int(expleeSyncInterval() / time.Minute)
	return status
}

// RunExpleeSync runs one sync with the client configured from the environment.
func RunExpleeSync(ctx context.Context, app core.App) (*ExpleeSyncResult, error) {
	client := expleeClientFromEnv()
	if client == nil {
		return nil, ErrExpleeNotConfigured
	}
	expleeState.mu.Lock()
	if expleeState.running {
		expleeState.mu.Unlock()
		return nil, ErrExpleeSyncRunning
	}
	expleeState.running = true
	expleeState.mu.Unlock()

	result, err := SyncExplee(ctx, app, client)

	now := time.Now().UTC()
	expleeState.mu.Lock()
	expleeState.running = false
	expleeState.status.LastRunAt = &now
	expleeState.status.LastResult = result
	expleeState.status.LastError = ""
	if err != nil {
		expleeState.status.LastError = err.Error()
	}
	expleeState.mu.Unlock()
	return result, err
}

// SyncExplee pulls every Explee hot lead into Scoutr's leads (tagged Hot, which puts them
// in the Outreach Pipeline), stores each of their Explee threads as lead_messages, and
// mirrors those messages into the timeline of the lead's deal. It is safe to run repeatedly:
// leads match on their Explee person id or email, messages on their Explee message id.
func SyncExplee(ctx context.Context, app core.App, client *ExpleeClient) (*ExpleeSyncResult, error) {
	result := &ExpleeSyncResult{Errors: []string{}}
	hotLeads, err := client.HotLeads(ctx)
	if err != nil {
		return result, err
	}
	for _, hot := range hotLeads {
		if hot.Erased || strings.TrimSpace(hot.PersonID) == "" || strings.TrimSpace(hot.Email) == "" {
			continue
		}
		result.HotLeads++
		if err := upsertExpleeLead(app, hot, result); err != nil {
			result.Errors = append(result.Errors, fmt.Sprintf("%s: %v", hot.Email, err))
		}
	}

	// Keep every lead that ever came from Explee in sync, even once it leaves the hot feed.
	leads, err := app.FindRecordsByFilter("leads", "explee_person_id != '' && explee_campaign_id != ''", "", 0, 0)
	if err != nil {
		return result, fmt.Errorf("list Explee leads: %w", err)
	}
	for _, lead := range leads {
		if err := ctx.Err(); err != nil {
			return result, err
		}
		if err := syncExpleeThread(ctx, app, client, lead, result); err != nil {
			result.Errors = append(result.Errors, fmt.Sprintf("%s: %v", lead.GetString("email"), err))
		}
	}
	return result, nil
}

func upsertExpleeLead(app core.App, hot ExpleeHotLead, result *ExpleeSyncResult) error {
	email := strings.ToLower(strings.TrimSpace(hot.Email))
	lead, err := app.FindFirstRecordByFilter("leads", "explee_person_id = {:person}", dbx.Params{"person": hot.PersonID})
	if errors.Is(err, sql.ErrNoRows) {
		lead, err = app.FindFirstRecordByFilter("leads", "email:lower = {:email}", dbx.Params{"email": email})
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("find lead: %w", err)
	}

	created := lead == nil
	if created {
		leads, err := app.FindCollectionByNameOrId("leads")
		if err != nil {
			return err
		}
		lead = core.NewRecord(leads)
		lead.Set("email", email)
		lead.Set("source", expleeLeadSource)
		lead.Set("status", "replied")
		lead.Set("notes", expleeLeadNote(hot))
	}
	// Fill only what Scoutr does not know yet, so edits made in Scoutr win.
	fill := func(field, value string) {
		if value = strings.TrimSpace(value); value != "" && strings.TrimSpace(lead.GetString(field)) == "" {
			lead.Set(field, value)
		}
	}
	fill("name", hot.Name)
	fill("name", email)
	fill("company", hot.CompanyName)
	fill("title", hot.JobTitle)
	fill("phone", hot.Phone)
	fill("country", hot.Country)
	fill("linkedin_url", hot.LinkedInURL)
	if domain := strings.TrimSpace(hot.CompanyDomain); domain != "" {
		fill("website", "https://"+domain)
	}
	lead.Set("explee_person_id", hot.PersonID)
	lead.Set("explee_campaign_id", strconv.FormatInt(hot.CampaignID, 10))
	_, alreadyQualified := leadOutreachPriority(lead.GetString("tag"))
	if !alreadyQualified {
		lead.Set("tag", "Hot")
	}
	if !created && !recordChanged(lead) {
		return nil
	}
	if err := app.Save(lead); err != nil {
		return fmt.Errorf("save lead: %w", err)
	}
	if created {
		result.LeadsCreated++
	} else {
		result.LeadsUpdated++
	}
	if alreadyQualified {
		return nil
	}

	// Newly Hot: put the lead in the Outreach Pipeline, as tagging it in Scoutr would.
	// The deal is owned by the default admin, like any deal created without a user.
	hadDeal, err := leadHasDeal(app, lead.Id)
	if err != nil {
		return err
	}
	if err := AutoCreateLeadOutreachDeal(app, lead, ""); err != nil {
		return err
	}
	if !hadDeal {
		if hasDeal, err := leadHasDeal(app, lead.Id); err != nil {
			return err
		} else if hasDeal {
			result.DealsCreated++
		}
	}
	return nil
}

// recordChanged reports whether any field differs from what is stored.
func recordChanged(lead *core.Record) bool {
	original := lead.Original()
	for _, field := range lead.Collection().Fields {
		if fmt.Sprint(original.Get(field.GetName())) != fmt.Sprint(lead.Get(field.GetName())) {
			return true
		}
	}
	return false
}

func leadHasDeal(app core.App, leadID string) (bool, error) {
	_, err := app.FindFirstRecordByFilter("deals", "lead = {:lead}", dbx.Params{"lead": leadID})
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("find deal of lead %q: %w", leadID, err)
	}
	return true, nil
}

func syncExpleeThread(ctx context.Context, app core.App, client *ExpleeClient, lead *core.Record, result *ExpleeSyncResult) error {
	thread, err := client.Thread(ctx, lead.GetString("explee_campaign_id"), lead.GetString("explee_person_id"))
	var statusErr *ExpleeStatusError
	if errors.As(err, &statusErr) && statusErr.Status == 404 {
		return nil // the conversation is gone from Explee; keep what was synced
	}
	if err != nil {
		return err
	}
	if thread.Erased {
		return nil
	}
	collection, err := app.FindCollectionByNameOrId("lead_messages")
	if err != nil {
		return err
	}
	for _, message := range thread.Messages {
		if message.ID == "" || (message.Type != "sent" && message.Type != "reply") {
			continue
		}
		record, err := app.FindFirstRecordByFilter("lead_messages", "source = {:source} && external_id = {:id}",
			dbx.Params{"source": expleeSource, "id": message.ID})
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return fmt.Errorf("find message %s: %w", message.ID, err)
		}
		isNew := record == nil
		if isNew {
			record = core.NewRecord(collection)
			record.Set("source", expleeSource)
			record.Set("external_id", message.ID)
		}
		record.Set("lead", lead.Id)
		record.Set("direction", message.Type)
		record.Set("from_email", message.FromEmail)
		record.Set("to_email", message.ToEmail)
		record.Set("subject", message.Subject)
		body := message.BodyText
		if message.Type == "reply" {
			// Explee keeps the quoted thread under a reply; those emails are synced on their own.
			body = stripQuotedReply(body)
		}
		record.Set("body_text", body)
		record.Set("intent", message.Intent)
		if message.Timestamp != nil {
			sentAt, err := types.ParseDateTime(*message.Timestamp)
			if err != nil {
				return err
			}
			record.Set("sent_at", sentAt)
		}
		if !isNew && !recordChanged(record) {
			continue
		}
		if err := app.Save(record); err != nil {
			return fmt.Errorf("save message %s: %w", message.ID, err)
		}
		if isNew {
			result.MessagesAdded++
		}
	}

	deal, err := app.FindFirstRecordByFilter("deals", "lead = {:lead}", dbx.Params{"lead": lead.Id})
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("find deal: %w", err)
	}
	added, err := MirrorLeadMessagesToDeal(app, deal)
	result.TimelineEntries += added
	return err
}

// MirrorLeadMessagesToDeal adds each of the deal's lead's synced emails to the deal
// timeline (once), dated when the email was sent or received. It returns how many it added.
func MirrorLeadMessagesToDeal(app core.App, deal *core.Record) (int, error) {
	leadID := deal.GetString("lead")
	if leadID == "" {
		return 0, nil
	}
	messages, err := app.FindRecordsByFilter("lead_messages", "lead = {:lead}", "sent_at", 0, 0, dbx.Params{"lead": leadID})
	if err != nil {
		return 0, fmt.Errorf("list messages of lead %q: %w", leadID, err)
	}
	if len(messages) == 0 {
		return 0, nil
	}
	activities, err := app.FindCollectionByNameOrId("deal_activities")
	if err != nil {
		return 0, err
	}
	lead, err := app.FindRecordById("leads", leadID)
	if err != nil {
		return 0, fmt.Errorf("find lead %q: %w", leadID, err)
	}
	added := 0
	for _, message := range messages {
		externalID := message.GetString("source") + ":" + message.GetString("external_id")
		_, err := app.FindFirstRecordByFilter("deal_activities", "deal = {:deal} && external_id = {:id}",
			dbx.Params{"deal": deal.Id, "id": externalID})
		if err == nil {
			continue
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return added, fmt.Errorf("find timeline entry %s: %w", externalID, err)
		}
		activity := core.NewRecord(activities)
		activity.Set("deal", deal.Id)
		activity.Set("external_id", externalID)
		if message.GetString("direction") == "reply" {
			activity.Set("type", "email_received")
			activity.Set("actor", leadFallbackText(lead.GetString("name"), message.GetString("from_email")))
		} else {
			activity.Set("type", "email_sent")
			activity.Set("actor", leadFallbackText(message.GetString("from_email"), "Explee"))
		}
		activity.Set("new_value", message.GetString("intent"))
		activity.Set("description", expleeTimelineText(message))
		if sentAt := message.GetDateTime("sent_at"); !sentAt.IsZero() {
			activity.SetRaw("created", sentAt)
		}
		if err := app.Save(activity); err != nil {
			return added, fmt.Errorf("save timeline entry %s: %w", externalID, err)
		}
		added++
	}
	return added, nil
}

func expleeTimelineText(message *core.Record) string {
	body := strings.TrimSpace(message.GetString("body_text"))
	if subject := strings.TrimSpace(message.GetString("subject")); subject != "" {
		return "Subject: " + subject + "\n\n" + body
	}
	return body
}

func expleeLeadNote(hot ExpleeHotLead) string {
	note := fmt.Sprintf("Hot lead from Explee (campaign %d).", hot.CampaignID)
	if reply := stripQuotedReply(hot.WhyHot); reply != "" {
		note += "\n\nTheir reply:\n" + reply
	}
	return note
}

var quotedReplyStart = regexp.MustCompile(`(?m)^(On [^\n]+(\n[^\n]+)?wrote:|From: .+|-{2,} ?Original Message ?-{2,}|>.*)\s*$`)

// stripQuotedReply drops the quoted thread an email client appends below a reply.
func stripQuotedReply(text string) string {
	if loc := quotedReplyStart.FindStringIndex(text); loc != nil {
		text = text[:loc[0]]
	}
	return strings.TrimSpace(text)
}
