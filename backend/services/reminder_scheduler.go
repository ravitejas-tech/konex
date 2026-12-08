package services

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"html"
	"log"
	"os"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

const reminderCheckInterval = 5 * time.Minute

func RegisterReminderScheduler(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		go runReminderScheduler(e.App)
		return e.Next()
	})
}

func runReminderScheduler(app core.App) {
	ticker := time.NewTicker(reminderCheckInterval)
	defer ticker.Stop()
	runReminderCycle(app)
	for range ticker.C {
		runReminderCycle(app)
	}
}

func runReminderCycle(app core.App) {
	if err := processProposalReminders(app, time.Now().UTC()); err != nil {
		log.Printf("proposal reminder scan failed: %v", err)
	}
	if err := expireOverdueProposals(app, time.Now().UTC()); err != nil {
		log.Printf("proposal expiry scan failed: %v", err)
	}
}

func processProposalReminders(app core.App, now time.Time) error {
	proposals, err := app.FindRecordsByFilter("proposals", "", "", 0, 0)
	if err != nil {
		return fmt.Errorf("list proposals for reminders: %w", err)
	}
	for _, proposal := range proposals {
		if proposal.GetBool("reminder_sent") || isClosedProposalStatus(proposal.GetString("status")) {
			continue
		}
		reminderDateRaw := proposal.GetString("reminder_date")
		reminderDate, err := parseLegacyDateTime(reminderDateRaw)
		if err != nil {
			return fmt.Errorf("parse reminder date for proposal %q: %w", proposal.Id, err)
		}
		if reminderDate.IsZero() || reminderDate.After(now) {
			continue
		}
		username := strings.TrimSpace(proposal.GetString("assigned_accounts_user"))
		if username == "" {
			username = strings.TrimSpace(proposal.GetString("created_by"))
		}
		if username == "" {
			return fmt.Errorf("proposal %q is due for a reminder but has no assigned or creator user", proposal.Id)
		}

		leadName := strings.TrimSpace(proposal.GetString("lead_name"))
		if leadName == "" {
			leadName = "the client"
		}
		deadline := "the deadline"
		if parsedDeadline, err := parseLegacyDateTime(proposal.GetString("deadline")); err != nil {
			return fmt.Errorf("parse deadline for proposal %q: %w", proposal.Id, err)
		} else if !parsedDeadline.IsZero() {
			deadline = parsedDeadline.Format("Jan 2, 2006")
		}
		message := fmt.Sprintf("Time to follow up on the proposal for %s — response expected before %s.", leadName, deadline)

		var shouldSendEmail bool
		err = app.RunInTransaction(func(txApp core.App) error {
			current, err := txApp.FindRecordById("proposals", proposal.Id)
			if err != nil {
				return fmt.Errorf("reload due proposal %q: %w", proposal.Id, err)
			}
			currentReminder, err := parseLegacyDateTime(current.GetString("reminder_date"))
			if err != nil {
				return fmt.Errorf("recheck reminder date for proposal %q: %w", current.Id, err)
			}
			if current.GetBool("reminder_sent") ||
				isClosedProposalStatus(current.GetString("status")) ||
				currentReminder.IsZero() ||
				currentReminder.After(now) {
				return nil
			}

			notifications, err := txApp.FindRecordsByFilter(
				"notifications",
				"user = {:user} && link = {:link} && title = {:title}",
				"",
				1,
				0,
				dbx.Params{
					"user":  username,
					"link":  "/proposals/" + current.Id,
					"title": "Follow-up reminder",
				},
			)
			if err != nil {
				return fmt.Errorf("check existing reminder notification for proposal %q: %w", current.Id, err)
			}
			if len(notifications) == 0 {
				collection, err := txApp.FindCollectionByNameOrId("notifications")
				if err != nil {
					return fmt.Errorf("find notifications collection: %w", err)
				}
				notification := core.NewRecord(collection)
				notification.Set("user", username)
				notification.Set("title", "Follow-up reminder")
				notification.Set("message", message)
				notification.Set("link", "/proposals/"+current.Id)
				notification.Set("is_read", false)
				if err := txApp.Save(notification); err != nil {
					return fmt.Errorf("save reminder notification for proposal %q: %w", current.Id, err)
				}
				shouldSendEmail = true
			}

			current.Set("reminder_sent", true)
			if err := txApp.Save(current); err != nil {
				return fmt.Errorf("mark proposal reminder as sent for %q: %w", current.Id, err)
			}
			activityCollection, err := txApp.FindCollectionByNameOrId("proposal_activities")
			if err != nil {
				return fmt.Errorf("find proposal activity collection: %w", err)
			}
			activity := core.NewRecord(activityCollection)
			activity.Set("proposal", current.Id)
			activity.Set("type", "reminder_fired")
			activity.Set("actor", "system")
			activity.Set("description", "Follow-up reminder sent (in-app notification)")
			if err := txApp.Save(activity); err != nil {
				return fmt.Errorf("save reminder activity for proposal %q: %w", current.Id, err)
			}
			return nil
		})
		if err != nil {
			return err
		}
		if shouldSendEmail {
			if err := sendReminderEmail(app, username, message); err != nil {
				log.Printf("best-effort reminder email failed for proposal %q: %v", proposal.Id, err)
			}
		}
	}
	return nil
}

func expireOverdueProposals(app core.App, now time.Time) error {
	proposals, err := app.FindRecordsByFilter("proposals", "", "", 0, 0)
	if err != nil {
		return fmt.Errorf("list proposals for expiry: %w", err)
	}
	for _, proposal := range proposals {
		if isClosedProposalStatus(proposal.GetString("status")) {
			continue
		}
		deadlineRaw := proposal.GetString("deadline")
		deadline, err := parseLegacyDateTime(deadlineRaw)
		if err != nil {
			return fmt.Errorf("parse deadline for proposal %q: %w", proposal.Id, err)
		}
		if deadline.IsZero() || !deadline.Before(now) {
			continue
		}
		if err := app.RunInTransaction(func(txApp core.App) error {
			current, err := txApp.FindRecordById("proposals", proposal.Id)
			if err != nil {
				return fmt.Errorf("reload overdue proposal %q: %w", proposal.Id, err)
			}
			currentDeadline, err := parseLegacyDateTime(current.GetString("deadline"))
			if err != nil {
				return fmt.Errorf("recheck deadline for proposal %q: %w", current.Id, err)
			}
			if isClosedProposalStatus(current.GetString("status")) ||
				currentDeadline.IsZero() ||
				!currentDeadline.Before(now) {
				return nil
			}
			oldStatus := current.GetString("status")
			current.Set("status", "expired")
			if err := txApp.Save(current); err != nil {
				return fmt.Errorf("expire proposal %q: %w", current.Id, err)
			}
			collection, err := txApp.FindCollectionByNameOrId("proposal_activities")
			if err != nil {
				return fmt.Errorf("find proposal activity collection: %w", err)
			}
			activity := core.NewRecord(collection)
			activity.Set("proposal", current.Id)
			activity.Set("type", "status_change")
			activity.Set("actor", "system")
			activity.Set("old_value", oldStatus)
			activity.Set("new_value", "expired")
			activity.Set("description", "Response deadline passed — extend the deadline to re-open")
			if err := txApp.Save(activity); err != nil {
				return fmt.Errorf("save expiry activity for proposal %q: %w", current.Id, err)
			}
			return nil
		}); err != nil {
			return err
		}
	}
	return nil
}

func isClosedProposalStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "draft", "signed", "rejected", "expired":
		return true
	default:
		return false
	}
}

func parseLegacyDateTime(value string) (time.Time, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return time.Time{}, nil
	}
	for _, layout := range []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02 15:04:05 -0700 MST",
		"2006-01-02 15:04:05.999999 -0700 MST",
		"2006-01-02 15:04:05",
		"2006-01-02",
	} {
		if parsed, err := time.Parse(layout, value); err == nil {
			return parsed.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("unsupported date/time format %q", value)
}

func sendReminderEmail(app core.App, username, message string) error {
	user, err := app.FindFirstRecordByFilter("users", "username = {:username}", dbx.Params{"username": username})
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("find reminder recipient %q: %w", username, err)
	}
	recipientEmail := strings.TrimSpace(user.GetString("email"))
	if recipientEmail == "" {
		return nil
	}
	senders, err := app.FindRecordsByFilter("sender_accounts", "is_default = true", "", 1, 0)
	if err != nil {
		return fmt.Errorf("find default email sender: %w", err)
	}
	if len(senders) == 0 {
		senders, err = app.FindRecordsByFilter("sender_accounts", "", "created", 1, 0)
		if err != nil {
			return fmt.Errorf("find email sender: %w", err)
		}
	}
	if len(senders) == 0 {
		return nil
	}
	sender := senders[0]
	clientID := strings.TrimSpace(sender.GetString("gmail_client_id"))
	clientSecret := strings.TrimSpace(sender.GetString("gmail_client_secret"))
	if value := strings.TrimSpace(os.Getenv("GMAIL_CLIENT_ID")); value != "" {
		clientID = value
	}
	if value := strings.TrimSpace(os.Getenv("GMAIL_CLIENT_SECRET")); value != "" {
		clientSecret = value
	}
	refreshToken := strings.TrimSpace(sender.GetString("gmail_refresh_token"))
	if clientID == "" || clientSecret == "" || refreshToken == "" {
		return nil
	}
	ctx := context.Background()
	accessToken, err := RefreshGmailAccessToken(ctx, clientID, clientSecret, refreshToken)
	if err != nil {
		return err
	}
	raw, err := BuildEmailBlastMessage(
		map[string]string{
			"email": recipientEmail,
			"name":  user.GetString("name"),
		},
		"Follow-up reminder",
		"<p>"+html.EscapeString(message)+"</p>",
		message,
		sender.GetString("name"),
		sender.GetString("email"),
	)
	if err != nil {
		return fmt.Errorf("build follow-up reminder email: %w", err)
	}
	if err := SendGmailMessage(ctx, accessToken, raw); err != nil {
		return fmt.Errorf("send follow-up reminder email: %w", err)
	}
	return nil
}
