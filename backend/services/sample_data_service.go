package services

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/osutils"
)

const sampleDataMarker = ".sample_data_seeded"

const sampleSource = "Scoutr Sample Data"

type sampleLead struct {
	name, email, company, title, tag, status, scenario string
	tasks                                              []string
}

var sampleLeads = []sampleLead{
	{"[Sample] Avery Morgan", "scoutr-sample-avery@example.test", "[Sample] Loom & Thread", "Founder", "", "new",
		"Start here: set the tag to Warm or Hot, then check that a linked deal appears in the Outreach Pipeline.", nil},
	{"[Sample] Jordan Lee", "scoutr-sample-jordan@example.test", "[Sample] Northstar Apparel", "Marketing Manager", "Cold", "contacted",
		"Cold control: no pipeline deal should exist. Change the tag to Warm to test qualification.", nil},
	{"[Sample] Taylor Reed", "scoutr-sample-taylor@example.test", "[Sample] Atelier Cedar", "Ecommerce Manager", "Warm", "replied",
		"A medium-priority Outreach deal is ready. Move it through your pipeline stages.",
		[]string{"Send intro deck", "Schedule discovery call"}},
	{"[Sample] Casey Quinn", "scoutr-sample-casey@example.test", "[Sample] Meridian Tailoring", "Director", "Hot", "interested",
		"A high-priority Outreach deal is ready. Link a proposal, edit scope and pricing, then submit for approval.",
		[]string{"Draft proposal"}},
	{"[Sample] Riley Parker", "scoutr-sample-riley@example.test", "[Sample] Summit Workwear", "Operations Lead", "High Priority", "interested",
		"A high-priority Outreach deal is ready. Test task assignment, notes and stage changes.", nil},
	{"[Sample] Morgan Ellis", "scoutr-sample-morgan@example.test", "[Sample] Studio Willow", "Founder", "Hot", "interested",
		"Proposal flow: draft a proposal from the deal, render its PDF, test approval or rejection.", nil},
}

type sampleInquiry struct {
	brand, name, email, message, status string
	daysAgo                             int
}

var sampleInquiries = []sampleInquiry{
	{"[Sample] Loom & Thread", "Avery Morgan", "scoutr-sample-inquiry-avery@example.test",
		"We run a small made-to-measure label and want help with email campaigns ahead of our festive launch.", "NEW", 0},
	{"[Sample] Northstar Apparel", "Jordan Lee", "scoutr-sample-inquiry-jordan@example.test",
		"Can you share pricing for a quarterly outreach package? We have around 20k subscribers.", "NEW", 1},
	{"[Sample] Atelier Cedar", "Taylor Reed", "scoutr-sample-inquiry-taylor@example.test",
		"Following up on our call: please send a proposal covering lead generation and a monthly newsletter.", "IN_PROGRESS", 3},
	{"[Sample] Meridian Tailoring", "Casey Quinn", "scoutr-sample-inquiry-casey@example.test",
		"Interested in a sender-domain audit before we start any bulk emailing.", "IN_PROGRESS", 5},
	{"[Sample] Summit Workwear", "Riley Parker", "scoutr-sample-inquiry-riley@example.test",
		"We signed with another agency, thanks for the quick reply.", "CLOSED", 12},
}

// seedSampleInquiries adds fictional contact requests, skipping any already present.
func seedSampleInquiries(app core.App) error {
	collection, err := app.FindCollectionByNameOrId("contact_requests")
	if err != nil {
		return err
	}
	return app.RunInTransaction(func(tx core.App) error {
		for _, s := range sampleInquiries {
			if _, err := tx.FindFirstRecordByFilter("contact_requests", "work_email = {:email}", dbx.Params{"email": s.email}); err == nil {
				continue
			} else if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			r := core.NewRecord(collection)
			r.Set("store_brand_name", s.brand)
			r.Set("full_name", s.name)
			r.Set("work_email", s.email)
			r.Set("message", s.message)
			r.Set("status", s.status)
			if err := tx.Save(r); err != nil {
				return fmt.Errorf("create inquiry from %s: %w", s.name, err)
			}
			// Autodate fields ignore values set on create, so backdate afterwards.
			created := time.Now().AddDate(0, 0, -s.daysAgo).UTC().Format("2006-01-02 15:04:05.000Z")
			if _, err := tx.DB().NewQuery("UPDATE contact_requests SET created = {:created} WHERE id = {:id}").
				Bind(dbx.Params{"created": created, "id": r.Id}).Execute(); err != nil {
				return fmt.Errorf("backdate inquiry from %s: %w", s.name, err)
			}
		}
		return nil
	})
}

// seedSampleSender adds a fictional sender with no Gmail credentials, so blasts can be
// drafted locally; sending from it fails with "credentials are not configured".
func seedSampleSender(app core.App) error {
	const email = "scoutr-sample-sender@example.test"
	if _, err := app.FindFirstRecordByFilter("sender_accounts", "email = {:email}", dbx.Params{"email": email}); err == nil {
		return nil
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	collection, err := app.FindCollectionByNameOrId("sender_accounts")
	if err != nil {
		return err
	}
	r := core.NewRecord(collection)
	r.Set("name", "[Sample] Scoutr Outreach")
	r.Set("email", email)
	r.Set("is_default", true)
	return app.Save(r)
}

// RegisterSampleData seeds fictional leads, deals and tasks once on a fresh local
// database (only under `go run`). A marker file in the data dir prevents re-seeding.
func RegisterSampleData(app core.App) {
	if !osutils.IsProbablyGoRun() {
		return
	}
	// Likewise for the sender, only when none exists yet.
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		marker := filepath.Join(e.App.DataDir(), ".sample_sender_seeded")
		if _, err := os.Stat(marker); err == nil {
			return e.Next()
		}
		if n, _ := e.App.CountRecords("sender_accounts"); n > 0 {
			return e.Next()
		}
		if err := seedSampleSender(e.App); err != nil {
			e.App.Logger().Error("sample sender seeding failed", "error", err)
			return e.Next()
		}
		if err := os.WriteFile(marker, []byte("sample sender seeded\n"), 0o644); err != nil {
			e.App.Logger().Error("could not write sample sender marker", "error", err)
		}
		return e.Next()
	})
	// Inquiries are seeded independently so databases that already have sample leads get them too.
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		marker := filepath.Join(e.App.DataDir(), ".sample_inquiries_seeded")
		if _, err := os.Stat(marker); err == nil {
			return e.Next()
		}
		if n, _ := e.App.CountRecords("contact_requests"); n > 0 {
			return e.Next()
		}
		if err := seedSampleInquiries(e.App); err != nil {
			e.App.Logger().Error("sample inquiry seeding failed", "error", err)
			return e.Next()
		}
		if err := os.WriteFile(marker, []byte("sample inquiries seeded\n"), 0o644); err != nil {
			e.App.Logger().Error("could not write sample inquiries marker", "error", err)
		}
		return e.Next()
	})
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		marker := filepath.Join(e.App.DataDir(), sampleDataMarker)
		if _, err := os.Stat(marker); err == nil {
			return e.Next()
		}
		if n, _ := e.App.CountRecords("leads"); n > 0 {
			return e.Next()
		}
		// Needs an active user to own the deals; retried on the next start until one exists.
		if n, _ := e.App.CountRecords("users", dbx.HashExp{"is_active": true}); n == 0 {
			return e.Next()
		}
		if err := seedSampleData(e.App, ""); err != nil {
			e.App.Logger().Error("sample data seeding failed", "error", err)
			return e.Next()
		}
		if err := os.WriteFile(marker, []byte("sample data seeded\n"), 0o644); err != nil {
			e.App.Logger().Error("could not write sample data marker", "error", err)
		}
		return e.Next()
	})
}

func seedSampleData(app core.App, owner string) error {
	return app.RunInTransaction(func(tx core.App) error {
		filter, params := "is_active = true", dbx.Params{}
		if owner != "" {
			filter += " && username = {:owner}"
			params["owner"] = owner
		}
		users, err := tx.FindRecordsByFilter("users", filter, "username", 1, 0, params)
		if err != nil || len(users) == 0 {
			return fmt.Errorf("no active user found to own sample deals (create one first): %v", err)
		}
		owner = users[0].GetString("username")

		leads, err := tx.FindCollectionByNameOrId("leads")
		if err != nil {
			return err
		}
		tasks, err := tx.FindCollectionByNameOrId("deal_tasks")
		if err != nil {
			return err
		}
		for i, s := range sampleLeads {
			existing, err := tx.FindFirstRecordByFilter("leads", "email = {:email}", dbx.Params{"email": s.email})
			if err == nil {
				if existing.GetString("source") != sampleSource {
					return fmt.Errorf("%s already belongs to a non-sample lead; refusing to modify it", s.email)
				}
				continue
			}
			if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			lead := core.NewRecord(leads)
			lead.Set("name", s.name)
			lead.Set("email", s.email)
			lead.Set("company", s.company)
			lead.Set("title", s.title)
			lead.Set("industry", "Apparel & Fashion")
			lead.Set("country", "India")
			lead.Set("source", sampleSource)
			lead.Set("tag", s.tag)
			lead.Set("status", s.status)
			lead.Set("notes", "FICTIONAL TEST RECORD (reserved example.test address; do not email). "+s.scenario)
			if err := tx.Save(lead); err != nil {
				return fmt.Errorf("create %s: %w", s.name, err)
			}
			if err := AutoCreateLeadOutreachDeal(tx, lead, owner); err != nil {
				return fmt.Errorf("qualify %s: %w", s.name, err)
			}
			if len(s.tasks) > 0 {
				deal, err := tx.FindFirstRecordByFilter("deals", "lead = {:lead}", dbx.Params{"lead": lead.Id})
				if err != nil {
					return fmt.Errorf("find deal for %s: %w", s.name, err)
				}
				for j, title := range s.tasks {
					task := core.NewRecord(tasks)
					task.Set("deal", deal.Id)
					task.Set("title", title)
					task.Set("due_date", time.Now().AddDate(0, 0, i+j+1).UTC().Format("2006-01-02"))
					task.Set("assigned_to", owner)
					task.Set("created_by", owner)
					if err := tx.Save(task); err != nil {
						return fmt.Errorf("create task %q: %w", title, err)
					}
				}
			}
		}
		return nil
	})
}
