package services

import (
	"testing"
	"time"
)

func TestParseLegacyDateTime(t *testing.T) {
	for _, raw := range []string{
		"2026-10-21T17:00:00Z",
		"2026-10-21 17:00:00 +0000 UTC",
		"2026-10-21 17:00:00",
		"2026-10-21",
	} {
		if _, err := parseLegacyDateTime(raw); err != nil {
			t.Errorf("parseLegacyDateTime(%q): %v", raw, err)
		}
	}
	if parsed, err := parseLegacyDateTime(""); err != nil || !parsed.IsZero() {
		t.Errorf("empty date = (%v, %v), want zero time and no error", parsed, err)
	}
	if _, err := parseLegacyDateTime("not a date"); err == nil {
		t.Error("invalid date should return an error")
	}
}

func TestProposalStatusAndSchedulerDateComparison(t *testing.T) {
	for status, want := range map[string]bool{
		"draft": true, "signed": true, "rejected": true, "expired": true,
		"sent": false, "custom": false,
	} {
		if got := isClosedProposalStatus(status); got != want {
			t.Errorf("isClosedProposalStatus(%q) = %v, want %v", status, got, want)
		}
	}
	deadline, err := parseLegacyDateTime("2026-10-21 17:00:00 +0000 UTC")
	if err != nil {
		t.Fatal(err)
	}
	if !deadline.Before(time.Date(2026, 10, 22, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("parsed deadline %v should be before test time", deadline)
	}
}
