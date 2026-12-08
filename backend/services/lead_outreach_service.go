package services

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

func AutoCreateLeadOutreachDeal(app core.App, lead *core.Record, username string) error {
	tag := strings.TrimSpace(lead.GetString("tag"))
	priority, qualifies := leadOutreachPriority(tag)
	if !qualifies {
		return nil
	}

	tags := make([]string, 0, 2)
	if tag != "" {
		tags = append(tags, tag)
	}
	if category := strings.TrimSpace(lead.GetString("category")); category != "" {
		tags = append(tags, category)
	}
	joinedTags := strings.Join(tags, ", ")

	deal, err := app.FindFirstRecordByFilter("deals", "lead = {:lead}", dbx.Params{"lead": lead.Id})
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("find outreach deal linked to lead %q: %w", lead.Id, err)
	}
	if deal == nil && strings.TrimSpace(lead.GetString("email")) != "" {
		leadEmail := strings.ToLower(strings.TrimSpace(lead.GetString("email")))
		unlinkedDeals, err := app.FindRecordsByFilter("deals", "stage = 'lead' && lead = ''", "", 0, 0)
		if err != nil {
			return fmt.Errorf("find unlinked outreach deals: %w", err)
		}
		for _, candidate := range unlinkedDeals {
			if strings.ToLower(strings.TrimSpace(candidate.GetString("contact_email"))) == leadEmail {
				deal = candidate
				break
			}
		}
	}

	if deal != nil {
		deal.Set("tags", joinedTags)
		deal.Set("priority", priority)
		deal.Set("lead", lead.Id)
		deal.Set("contact_name", lead.GetString("name"))
		deal.Set("contact_email", lead.GetString("email"))
		deal.Set("contact_phone", lead.GetString("phone"))
		deal.Set("company", lead.GetString("company"))
		if err := app.Save(deal); err != nil {
			return fmt.Errorf("update outreach deal %q: %w", deal.Id, err)
		}
		return nil
	}

	dealsCollection, err := app.FindCollectionByNameOrId("deals")
	if err != nil {
		return fmt.Errorf("find deals collection: %w", err)
	}
	deal = core.NewRecord(dealsCollection)
	deal.Set("title", lead.GetString("name")+" - "+leadFallbackText(lead.GetString("company"), "Outreach"))
	deal.Set("lead", lead.Id)
	deal.Set("contact_name", lead.GetString("name"))
	deal.Set("contact_email", lead.GetString("email"))
	deal.Set("contact_phone", lead.GetString("phone"))
	deal.Set("company", lead.GetString("company"))
	deal.Set("stage", "lead")
	deal.Set("priority", priority)
	deal.Set("tags", joinedTags)
	deal.Set("industry", lead.GetString("industry"))
	deal.Set("client_type", lead.GetString("category"))
	deal.Set("city", lead.GetString("city"))
	deal.Set("state", lead.GetString("state"))
	deal.Set("country", lead.GetString("country"))
	address := make([]string, 0, 3)
	for _, part := range []string{lead.GetString("city"), lead.GetString("state"), lead.GetString("country")} {
		if part = strings.TrimSpace(part); part != "" {
			address = append(address, part)
		}
	}
	deal.Set("address", strings.Join(address, ", "))
	deal.Set("owner", leadFallbackText(username, "admin"))
	deal.Set("created_by", leadFallbackText(username, "admin"))
	deal.Set("source", leadFallbackText(lead.GetString("source"), "Lead Qualification Tag"))
	if err := app.Save(deal); err != nil {
		return fmt.Errorf("create outreach deal for lead %q: %w", lead.Id, err)
	}

	activitiesCollection, err := app.FindCollectionByNameOrId("deal_activities")
	if err != nil {
		return fmt.Errorf("find deal activities collection: %w", err)
	}
	activity := core.NewRecord(activitiesCollection)
	activity.Set("deal", deal.Id)
	activity.Set("type", "created")
	activity.Set("actor", leadFallbackText(username, "admin"))
	activity.Set("description", fmt.Sprintf("Auto-qualified into Outreach Pipeline from Lead Tag '%s'", tag))
	if err := app.Save(activity); err != nil {
		return fmt.Errorf("record creation activity for outreach deal %q: %w", deal.Id, err)
	}
	return nil
}

func leadOutreachPriority(tag string) (string, bool) {
	tag = strings.ToLower(strings.TrimSpace(tag))
	if tag == "" || strings.Contains(tag, "cold") {
		return "", false
	}
	if strings.Contains(tag, "hot") ||
		strings.Contains(tag, "high") ||
		strings.Contains(tag, "priority") {
		return "high", true
	}
	if strings.Contains(tag, "warm") {
		return "medium", true
	}
	return "", false
}

func leadFallbackText(value, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
}
