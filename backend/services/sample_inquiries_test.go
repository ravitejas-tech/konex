package services

import (
	"testing"

	"github.com/pocketbase/pocketbase/tests"
	_ "github.com/thob/scoutr/backend/migrations"
)

func TestSeedSampleInquiries(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	for i := 0; i < 2; i++ { // second run must not duplicate
		if err := seedSampleInquiries(app); err != nil {
			t.Fatal(err)
		}
	}
	if n, _ := app.CountRecords("contact_requests"); int(n) != len(sampleInquiries) {
		t.Fatalf("got %d inquiries, want %d", n, len(sampleInquiries))
	}
	old, err := app.FindFirstRecordByFilter("contact_requests", "status = 'CLOSED'")
	if err != nil {
		t.Fatal(err)
	}
	if old.GetDateTime("created").Time().After(old.GetDateTime("updated").Time().AddDate(0, 0, -10)) {
		t.Fatalf("created was not backdated: %v vs %v", old.GetDateTime("created"), old.GetDateTime("updated"))
	}
}

func TestSeedSampleSender(t *testing.T) {
	app, err := tests.NewTestApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Cleanup()
	for i := 0; i < 2; i++ {
		if err := seedSampleSender(app); err != nil {
			t.Fatal(err)
		}
	}
	if n, _ := app.CountRecords("sender_accounts"); n != 1 {
		t.Fatalf("got %d senders, want 1", n)
	}
}
