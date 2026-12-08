package services

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	_ "github.com/thob/scoutr/backend/migrations"
)

const expleeTestThread = `{"erased":false,"can_reply":true,"latest_intent":"hot_lead","messages":[
 {"id":"m1","type":"sent","from_email":"v@agency.test","to_email":"jane@acme.test","subject":"Modular collections","body_text":"Hi Jane","ts":"2026-10-18T02:47:41Z"},
 {"id":"m2","type":"reply","from_email":"jane@acme.test","to_email":"v@agency.test","subject":"RE: Modular collections","body_text":"Yes, let's talk\n\nFrom: Vera <v@agency.test>\nHi Jane","intent":"hot_lead","ts":"2026-10-20T12:02:41Z"}
]}`

func TestSyncExpleeCreatesHotLeadDealAndTimeline(t *testing.T) {
	thread := expleeTestThread
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-API-Key") != "test-key" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/public/api/v1/autogtm/hot-leads":
			w.Write([]byte(`{"leads":[
			 {"person_id":"p1","campaign_id":42,"name":"Jane Doe","email":"Jane@Acme.test","job_title":"CTO","company_name":"Acme","company_domain":"acme.test","why_hot":"Yes, let's talk\n\nOn 18 Oct 2026, Vera wrote:\n> Hi Jane"},
			 {"person_id":"p2","campaign_id":42,"erased":true}
			],"total":2,"has_more":false,"next_offset":null}`))
		case "/public/api/v1/autogtm/campaigns/42/inbox/p1":
			w.Write([]byte(thread))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()

	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterExpleeSync(app)
	client := NewExpleeClient(server.URL, "test-key")

	result, err := SyncExplee(context.Background(), app, client)
	if err != nil {
		t.Fatal(err)
	}
	if result.HotLeads != 1 || result.LeadsCreated != 1 || result.DealsCreated != 1 || result.MessagesAdded != 2 || len(result.Errors) != 0 {
		t.Fatalf("unexpected first sync result: %+v", result)
	}

	lead, err := app.FindFirstRecordByFilter("leads", "email = 'jane@acme.test'")
	if err != nil {
		t.Fatal(err)
	}
	if lead.GetString("tag") != "Hot" || lead.GetString("source") != "Explee" || lead.GetString("website") != "https://acme.test" {
		t.Fatalf("lead not mapped: tag=%q source=%q website=%q", lead.GetString("tag"), lead.GetString("source"), lead.GetString("website"))
	}
	if want := "Hot lead from Explee (campaign 42).\n\nTheir reply:\nYes, let's talk"; lead.GetString("notes") != want {
		t.Fatalf("notes = %q, want %q", lead.GetString("notes"), want)
	}
	deal, err := app.FindFirstRecordByFilter("deals", "lead = {:lead}", dbx.Params{"lead": lead.Id})
	if err != nil {
		t.Fatal(err)
	}
	emails := expleeTimeline(t, app, deal)
	if len(emails) != 2 || emails[0].GetString("type") != "email_sent" || emails[1].GetString("type") != "email_received" {
		t.Fatalf("timeline not mirrored in order: %d entries", len(emails))
	}
	if !strings.HasSuffix(emails[1].GetString("description"), "\n\nYes, let's talk") {
		t.Fatalf("reply keeps its quoted thread: %q", emails[1].GetString("description"))
	}
	if got := emails[1].GetDateTime("created").String(); got != "2026-10-20 12:02:41.000Z" {
		t.Fatalf("reply dated %s, want when it was received", got)
	}

	// A new message in Explee arrives; nothing else is duplicated.
	thread = expleeTestThread[:len(expleeTestThread)-2] +
		`,{"id":"m3","type":"sent","from_email":"v@agency.test","subject":"RE: Modular collections","body_text":"Here is my calendar","ts":"2026-10-21T09:00:00Z"}]}`
	result, err = SyncExplee(context.Background(), app, client)
	if err != nil {
		t.Fatal(err)
	}
	if result.LeadsCreated != 0 || result.LeadsUpdated != 0 || result.DealsCreated != 0 || result.MessagesAdded != 1 || result.TimelineEntries != 1 {
		t.Fatalf("unexpected second sync result: %+v", result)
	}
	if n := len(expleeTimeline(t, app, deal)); n != 3 {
		t.Fatalf("timeline has %d emails after second sync, want 3", n)
	}
}

func TestMirrorLeadMessagesOnDealCreate(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	RegisterExpleeSync(app)

	save := func(collection string, fields map[string]any) *core.Record {
		c, err := app.FindCollectionByNameOrId(collection)
		if err != nil {
			t.Fatal(err)
		}
		record := core.NewRecord(c)
		record.Load(fields)
		if err := app.Save(record); err != nil {
			t.Fatal(err)
		}
		return record
	}
	lead := save("leads", map[string]any{"name": "Jane", "email": "jane@acme.test"})
	save("lead_messages", map[string]any{"lead": lead.Id, "source": "explee", "external_id": "m1", "direction": "reply", "body_text": "Interested", "sent_at": "2026-10-20 12:00:00.000Z"})
	deal := save("deals", map[string]any{"title": "Jane - Acme", "stage": "lead", "lead": lead.Id})

	if n := len(expleeTimeline(t, app, deal)); n != 1 {
		t.Fatalf("new deal timeline has %d emails, want 1", n)
	}
}

func TestStripQuotedReply(t *testing.T) {
	for in, want := range map[string]string{
		"Sure, Tuesday works\n\nOn Mon, 20 Oct 2026, Vera <v@x.test> wrote:\n> hi":     "Sure, Tuesday works",
		"Please elaborate?\n\nFrom: Vera Klein <v@x.test>\nSent: Sunday":               "Please elaborate?",
		"Thanks\n\nOn Mon, 20 Oct 2026 at 12:41, Vera Klein <\nv@x.test> wrote:\n\nHi": "Thanks",
		"Just the reply": "Just the reply",
	} {
		if got := stripQuotedReply(in); got != want {
			t.Errorf("stripQuotedReply(%q) = %q, want %q", in, got, want)
		}
	}
}

func expleeTimeline(t *testing.T, app core.App, deal *core.Record) []*core.Record {
	t.Helper()
	records, err := app.FindRecordsByFilter("deal_activities", "deal = {:deal} && external_id != ''", "created", 0, 0, dbx.Params{"deal": deal.Id})
	if err != nil {
		t.Fatal(err)
	}
	return records
}
