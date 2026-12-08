package handlers

import (
	"encoding/base64"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"

	"github.com/thob/scoutr/backend/services"
)

func TestValidateEmailCSVTracksInvalidAndDuplicateRows(t *testing.T) {
	content := []byte("\ufeffName,Email,Company\n" +
		"Alex Doe,ALEX@example.com,Acme\n" +
		"Alex Duplicate,alex@example.com,Other\n" +
		"Existing,known@example.com,Known Co\n" +
		",missing-name@example.com,\n" +
		"Invalid,not-an-email,\n")
	preview := validateEmailCSV(content, map[string]struct{}{
		"known@example.com": {},
	})

	if preview.ValidCount != 1 {
		t.Fatalf("valid count = %d, want 1", preview.ValidCount)
	}
	if preview.InvalidCount != 2 {
		t.Fatalf("invalid count = %d, want 2", preview.InvalidCount)
	}
	if preview.DuplicateCount != 2 {
		t.Fatalf("duplicate count = %d, want 2", preview.DuplicateCount)
	}
	if len(preview.Rows) != 5 {
		t.Fatalf("row count = %d, want 5", len(preview.Rows))
	}
	if preview.Rows[0].Email != "alex@example.com" || !preview.Rows[0].Valid {
		t.Fatalf("first row was not normalized and accepted: %+v", preview.Rows[0])
	}
	if preview.Rows[1].Error == nil || *preview.Rows[1].Error != "Duplicate in file" {
		t.Fatalf("second row duplicate error = %v, want Duplicate in file", preview.Rows[1].Error)
	}
	if preview.Rows[2].Error == nil || *preview.Rows[2].Error != "Already in database" {
		t.Fatalf("third row duplicate error = %v, want Already in database", preview.Rows[2].Error)
	}
}

func TestValidateEmailCSVAliasesAndExcelPhonePrefix(t *testing.T) {
	preview := validateEmailCSV(
		[]byte("First Name,Last Name,Email,Mobile Phone,Person LinkedIn URL\n"+
			"Jamie,Smith,jamie@example.com,'+1 555 0100,https://example.com/profile\n"),
		nil,
	)
	if preview.ValidCount != 1 || len(preview.Rows) != 1 {
		t.Fatalf("unexpected preview result: %+v", preview)
	}
	row := preview.Rows[0]
	if row.Name != "Jamie Smith" {
		t.Errorf("name = %q, want Jamie Smith", row.Name)
	}
	if row.Phone == nil || *row.Phone != "+1 555 0100" {
		t.Errorf("phone = %v, want Excel prefix removed", row.Phone)
	}
	if row.LinkedIn == nil || *row.LinkedIn != "https://example.com/profile" {
		t.Errorf("LinkedIn = %v, want supplied profile URL", row.LinkedIn)
	}
}

func TestValidateEmailCSVReportsMissingRequiredHeaders(t *testing.T) {
	preview := validateEmailCSV([]byte("Company,Email\nAcme,alex@example.com\n"), nil)
	if preview.ValidCount != 0 || preview.InvalidCount != 1 || len(preview.Rows) != 1 {
		t.Fatalf("unexpected missing-header preview: %+v", preview)
	}
	if preview.Rows[0].Error == nil || !strings.Contains(*preview.Rows[0].Error, "name column") {
		t.Fatalf("header error = %v, want a missing-name message", preview.Rows[0].Error)
	}
}

func TestEmailSafeFormatIsCaseInsensitiveAndLeavesUnknownTokens(t *testing.T) {
	got := services.EmailSafeFormat("Hello { NAME }, {company} {unknown}", map[string]string{
		"name": "Ada", "Company": "Acme",
	})
	if got != "Hello Ada, Acme {unknown}" {
		t.Fatalf("services.EmailSafeFormat() = %q", got)
	}
}

func TestEmailBlastSendValidationPreservesWorkflowRules(t *testing.T) {
	tests := []struct {
		name           string
		status         string
		dryRun         bool
		rerun          bool
		recipientCount int
		wantError      string
	}{
		{name: "draft send", status: "draft", recipientCount: 1},
		{name: "dry run of completed campaign", status: "completed", dryRun: true, recipientCount: 1},
		{name: "explicit rerun", status: "completed", rerun: true, recipientCount: 1},
		{name: "already sending", status: "sending", recipientCount: 1, wantError: "Email blast is already sending."},
		{name: "completed requires rerun", status: "completed", recipientCount: 1, wantError: "Email blast already completed. Rerun it to send to everyone again, or create a new blast."},
		{name: "empty recipient list", status: "draft", wantError: "No recipients attached to this email blast."},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := emailBlastSendValidation(test.status, test.dryRun, test.rerun, test.recipientCount); got != test.wantError {
				t.Fatalf("emailBlastSendValidation() = %q, want %q", got, test.wantError)
			}
		})
	}
}

func TestSenderPublicOutputNeverContainsOAuthCredentials(t *testing.T) {
	record := core.NewRecord(core.NewBaseCollection("sender_accounts"))
	record.Set("name", "Scoutr")
	record.Set("email", "team@example.com")
	record.Set("gmail_client_id", "client-id")
	record.Set("gmail_client_secret", "client-secret")
	record.Set("gmail_refresh_token", "refresh-token")
	output := senderPublicOutput(record)
	for _, key := range []string{"gmail_client_id", "gmail_client_secret", "gmail_refresh_token"} {
		if _, exists := output[key]; exists {
			t.Errorf("sender response includes secret field %q", key)
		}
	}
}

func TestBuildEmailBlastMessageIncludesFormattedMultipartContent(t *testing.T) {
	raw, err := services.BuildEmailBlastMessage(
		map[string]string{"name": "Ada", "email": "ada@example.com", "company": "Acme"},
		"Hello {name}",
		"<p>{company}</p>",
		"Plain {company}",
		"Scoutr",
		"team@example.com",
	)
	if err != nil {
		t.Fatal(err)
	}
	message, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		t.Fatal(err)
	}
	decoded := string(message)
	for _, expected := range []string{
		"To: Ada <ada@example.com>",
		"From: Scoutr <team@example.com>",
		"multipart/alternative",
		"Content-Type: text/plain; charset=UTF-8",
		"Content-Type: text/html; charset=UTF-8",
	} {
		if !strings.Contains(decoded, expected) {
			t.Errorf("message missing %q:\n%s", expected, decoded)
		}
	}
}
