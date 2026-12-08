package services

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const defaultExpleeBaseURL = "https://api.explee.com"

// ExpleeClient reads hot leads and their conversations from the Explee public API.
// See https://api.explee.com/public/api/llms.txt for the endpoints it uses.
type ExpleeClient struct {
	BaseURL string
	APIKey  string
	HTTP    *http.Client
}

type ExpleeHotLead struct {
	Erased        bool       `json:"erased"`
	PersonID      string     `json:"person_id"`
	CampaignID    int64      `json:"campaign_id"`
	Name          string     `json:"name"`
	Email         string     `json:"email"`
	JobTitle      string     `json:"job_title"`
	CompanyName   string     `json:"company_name"`
	CompanyDomain string     `json:"company_domain"`
	LinkedInURL   string     `json:"linkedin_url"`
	Country       string     `json:"country"`
	Phone         string     `json:"phone"`
	WhyHot        string     `json:"why_hot"`
	BecameHotAt   *time.Time `json:"became_hot_at"`
}

type ExpleeThread struct {
	Erased       bool                  `json:"erased"`
	LatestIntent string                `json:"latest_intent"`
	Messages     []ExpleeThreadMessage `json:"messages"`
}

type ExpleeThreadMessage struct {
	ID        string     `json:"id"`
	Type      string     `json:"type"` // "sent" (ours) or "reply" (theirs)
	FromEmail string     `json:"from_email"`
	ToEmail   string     `json:"to_email"`
	Subject   string     `json:"subject"`
	BodyText  string     `json:"body_text"`
	Intent    string     `json:"intent"`
	Timestamp *time.Time `json:"ts"`
}

// ExpleeStatusError is a non-2xx answer from Explee.
type ExpleeStatusError struct {
	Status int
	Body   string
}

func (e *ExpleeStatusError) Error() string {
	return fmt.Sprintf("explee returned HTTP %d: %s", e.Status, e.Body)
}

func NewExpleeClient(baseURL, apiKey string) *ExpleeClient {
	if strings.TrimSpace(baseURL) == "" {
		baseURL = defaultExpleeBaseURL
	}
	return &ExpleeClient{
		BaseURL: strings.TrimRight(baseURL, "/"),
		APIKey:  apiKey,
		HTTP:    &http.Client{Timeout: 30 * time.Second},
	}
}

// HotLeads returns every hot lead in the organization, following pagination.
func (c *ExpleeClient) HotLeads(ctx context.Context) ([]ExpleeHotLead, error) {
	var leads []ExpleeHotLead
	offset := 0
	for {
		var page struct {
			Leads      []ExpleeHotLead `json:"leads"`
			HasMore    bool            `json:"has_more"`
			NextOffset *int            `json:"next_offset"`
		}
		query := url.Values{"limit": {"200"}, "offset": {strconv.Itoa(offset)}}
		if err := c.get(ctx, "/public/api/v1/autogtm/hot-leads?"+query.Encode(), &page); err != nil {
			return nil, fmt.Errorf("list hot leads: %w", err)
		}
		leads = append(leads, page.Leads...)
		if !page.HasMore || page.NextOffset == nil || *page.NextOffset <= offset {
			return leads, nil
		}
		offset = *page.NextOffset
	}
}

// Thread returns the full conversation with one contacted person, oldest message first.
func (c *ExpleeClient) Thread(ctx context.Context, campaignID, personID string) (*ExpleeThread, error) {
	var thread ExpleeThread
	path := fmt.Sprintf("/public/api/v1/autogtm/campaigns/%s/inbox/%s", url.PathEscape(campaignID), url.PathEscape(personID))
	if err := c.get(ctx, path, &thread); err != nil {
		return nil, fmt.Errorf("read thread %s/%s: %w", campaignID, personID, err)
	}
	return &thread, nil
}

func (c *ExpleeClient) get(ctx context.Context, path string, out any) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+path, nil)
	if err != nil {
		return err
	}
	request.Header.Set("X-API-Key", c.APIKey)
	request.Header.Set("Accept", "application/json")
	response, err := c.HTTP.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(response.Body, 2048))
		return &ExpleeStatusError{Status: response.StatusCode, Body: strings.TrimSpace(string(body))}
	}
	return json.NewDecoder(response.Body).Decode(out)
}
