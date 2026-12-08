package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	defaultInstagramGraphBase = "https://graph.instagram.com"
	defaultInstagramLoginBase = "https://api.instagram.com"
	instagramGraphVersion     = "v26.0"
	instagramMediaFields      = "id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count"
	instagramInsightMetrics   = "reach,saved,shares,views"
	instagramTimeLayout       = "2006-01-02T15:04:05-0700"
)

// ErrRateLimited marks a platform answer that asks the caller to stop and retry later.
var ErrRateLimited = errors.New("platform rate limit reached")

// InstagramClient calls the Instagram API with Instagram Login.
// GraphBase and LoginBase are hosts only. The client adds the version path for Graph calls.
type InstagramClient struct {
	GraphBase string
	LoginBase string
	HTTP      *http.Client
}

type InstagramAccount struct{ UserID, Username string }

// InstagramMedia counts are pointers because Meta omits a count it hides.
type InstagramMedia struct {
	ID, Caption, MediaType, MediaProductType, Permalink, ThumbnailURL, MediaURL string
	Timestamp                                                                   time.Time
	LikeCount                                                                   *int
	CommentsCount                                                               *int
}

func NewInstagramClient() *InstagramClient {
	return &InstagramClient{
		GraphBase: defaultInstagramGraphBase,
		LoginBase: defaultInstagramLoginBase,
		HTTP:      &http.Client{Timeout: 15 * time.Second},
	}
}

// ExchangeCode trades the OAuth code for a short-lived token.
func (c *InstagramClient) ExchangeCode(ctx context.Context, code, appID, appSecret, redirectURI string) (string, error) {
	form := url.Values{
		"client_id":     {appID},
		"client_secret": {appSecret},
		"grant_type":    {"authorization_code"},
		"redirect_uri":  {redirectURI},
		"code":          {code},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(c.LoginBase, "/")+"/oauth/access_token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var out struct {
		AccessToken string `json:"access_token"`
		Data        []struct {
			AccessToken string `json:"access_token"`
		} `json:"data"`
	}
	if err := c.do(req, &out); err != nil {
		return "", err
	}
	if out.AccessToken == "" && len(out.Data) > 0 {
		out.AccessToken = out.Data[0].AccessToken
	}
	if out.AccessToken == "" {
		return "", errors.New("instagram returned no access token.")
	}
	return out.AccessToken, nil
}

// LongLivedToken trades a short-lived token for a 60-day token.
func (c *InstagramClient) LongLivedToken(ctx context.Context, shortToken, appSecret string) (string, time.Duration, error) {
	return c.tokenGrant(ctx, "/access_token", url.Values{
		"grant_type":    {"ig_exchange_token"},
		"client_secret": {appSecret},
		"access_token":  {shortToken},
	})
}

// RefreshToken extends a long-lived token.
func (c *InstagramClient) RefreshToken(ctx context.Context, token string) (string, time.Duration, error) {
	return c.tokenGrant(ctx, "/refresh_access_token", url.Values{
		"grant_type":   {"ig_refresh_token"},
		"access_token": {token},
	})
}

func (c *InstagramClient) tokenGrant(ctx context.Context, path string, q url.Values) (string, time.Duration, error) {
	var out struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int64  `json:"expires_in"`
	}
	if err := c.get(ctx, strings.TrimRight(c.GraphBase, "/")+path+"?"+q.Encode(), &out); err != nil {
		return "", 0, err
	}
	if out.AccessToken == "" {
		return "", 0, errors.New("instagram returned no access token.")
	}
	return out.AccessToken, time.Duration(out.ExpiresIn) * time.Second, nil
}

func (c *InstagramClient) Account(ctx context.Context, token string) (InstagramAccount, error) {
	type account struct {
		UserID   string `json:"user_id"`
		Username string `json:"username"`
	}
	var out struct {
		account
		Data []account `json:"data"`
	}
	q := url.Values{"fields": {"user_id,username"}, "access_token": {token}}
	if err := c.get(ctx, c.graphURL("/me", q), &out); err != nil {
		return InstagramAccount{}, err
	}
	acc := out.account
	if acc.UserID == "" && len(out.Data) > 0 {
		acc = out.Data[0]
	}
	if acc.UserID == "" {
		return InstagramAccount{}, errors.New("instagram returned no account.")
	}
	return InstagramAccount{UserID: acc.UserID, Username: acc.Username}, nil
}

// AllMedia returns every media item of the account, following paging.next.
// A failure on any page returns an error and no items.
func (c *InstagramClient) AllMedia(ctx context.Context, userID, token string) ([]InstagramMedia, error) {
	next := c.graphURL("/"+url.PathEscape(userID)+"/media", url.Values{
		"fields":       {instagramMediaFields},
		"limit":        {"50"},
		"access_token": {token},
	})
	var all []InstagramMedia
	for next != "" {
		var page struct {
			Data []struct {
				ID               string `json:"id"`
				Caption          string `json:"caption"`
				MediaType        string `json:"media_type"`
				MediaProductType string `json:"media_product_type"`
				Permalink        string `json:"permalink"`
				ThumbnailURL     string `json:"thumbnail_url"`
				MediaURL         string `json:"media_url"`
				Timestamp        string `json:"timestamp"`
				LikeCount        *int   `json:"like_count"`
				CommentsCount    *int   `json:"comments_count"`
			} `json:"data"`
			Paging struct {
				Next string `json:"next"`
			} `json:"paging"`
		}
		if err := c.get(ctx, next, &page); err != nil {
			return nil, err
		}
		for _, m := range page.Data {
			ts, err := time.Parse(instagramTimeLayout, m.Timestamp)
			if err != nil && m.Timestamp != "" {
				return nil, fmt.Errorf("parse instagram timestamp %q: %w", m.Timestamp, err)
			}
			all = append(all, InstagramMedia{
				ID: m.ID, Caption: m.Caption, MediaType: m.MediaType, MediaProductType: m.MediaProductType,
				Permalink: m.Permalink, ThumbnailURL: m.ThumbnailURL, MediaURL: m.MediaURL,
				Timestamp: ts, LikeCount: m.LikeCount, CommentsCount: m.CommentsCount,
			})
		}
		next = page.Paging.Next
	}
	return all, nil
}

// Insights returns the metrics Instagram reports for one media item.
// It renames "saved" to "saves" and leaves out a metric with no value.
func (c *InstagramClient) Insights(ctx context.Context, mediaID, token string) (map[string]int, error) {
	var out struct {
		Data []struct {
			Name   string `json:"name"`
			Values []struct {
				Value int `json:"value"`
			} `json:"values"`
		} `json:"data"`
	}
	q := url.Values{"metric": {instagramInsightMetrics}, "access_token": {token}}
	if err := c.get(ctx, c.graphURL("/"+url.PathEscape(mediaID)+"/insights", q), &out); err != nil {
		return nil, err
	}
	metrics := map[string]int{}
	for _, m := range out.Data {
		if len(m.Values) == 0 {
			continue
		}
		name := m.Name
		if name == "saved" {
			name = "saves"
		}
		metrics[name] = m.Values[0].Value
	}
	return metrics, nil
}

func (c *InstagramClient) graphURL(path string, q url.Values) string {
	return strings.TrimRight(c.GraphBase, "/") + "/" + instagramGraphVersion + path + "?" + q.Encode()
}

func (c *InstagramClient) get(ctx context.Context, rawURL string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		// The URL carries the access token, so the parse error is not wrapped.
		return errors.New("build instagram request: invalid URL")
	}
	return c.do(req, out)
}

func (c *InstagramClient) do(req *http.Request, out any) error {
	resp, err := c.HTTP.Do(req)
	if err != nil {
		// url.Error repeats the request URL, which carries the token and app secret.
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return fmt.Errorf("call instagram: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("read instagram response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return instagramError(resp.StatusCode, body)
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("decode instagram response: %w", err)
	}
	return nil
}

// instagramError maps Meta's rate-limit signals to ErrRateLimited and an invalid token (code 190) to ErrReconnectRequired.
func instagramError(status int, body []byte) error {
	var meta struct {
		Error struct {
			Message string `json:"message"`
			Code    int    `json:"code"`
		} `json:"error"`
	}
	_ = json.Unmarshal(body, &meta)
	switch meta.Error.Code {
	case 4, 17, 32, 613:
		return fmt.Errorf("instagram returned HTTP %d: %s: %w", status, meta.Error.Message, ErrRateLimited)
	case 190:
		return fmt.Errorf("instagram returned HTTP %d: %s: %w", status, meta.Error.Message, ErrReconnectRequired)
	}
	if status == http.StatusTooManyRequests {
		return fmt.Errorf("instagram returned HTTP %d: %w", status, ErrRateLimited)
	}
	return fmt.Errorf("instagram returned HTTP %d: %s", status, meta.Error.Message)
}
