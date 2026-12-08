package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// higgsfieldBaseURL is a variable so tests can point the client at a fake server.
var higgsfieldBaseURL = "https://api.higgsfield.ai"

// higgsfieldTransport carries every Higgsfield-related request; tests replace it.
var higgsfieldTransport http.RoundTripper = http.DefaultTransport

type higgsfieldClient struct {
	auth string
	http *http.Client
}

// newHiggsfieldClient reads credentials from HIGGSFIELD_API_KEY (the value the console shows,
// "id:secret" or a single key) or from HIGGSFIELD_API_KEY_ID plus HIGGSFIELD_API_KEY_SECRET.
func newHiggsfieldClient() (*higgsfieldClient, error) {
	credential := strings.TrimSpace(os.Getenv("HIGGSFIELD_API_KEY"))
	if credential == "" {
		id, secret := strings.TrimSpace(os.Getenv("HIGGSFIELD_API_KEY_ID")), strings.TrimSpace(os.Getenv("HIGGSFIELD_API_KEY_SECRET"))
		if id != "" && secret != "" {
			credential = id + ":" + secret
		}
	}
	if credential == "" {
		return nil, errors.New("Visual generation is not configured: set HIGGSFIELD_API_KEY on the server.")
	}
	return &higgsfieldClient{
		auth: "Key " + credential,
		http: &http.Client{
			Transport: higgsfieldTransport,
			Timeout:   60 * time.Second,
			// Never forward credentials to a redirect target.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}, nil
}

// do sends an authenticated JSON request to the Higgsfield API and decodes the JSON reply.
func (c *higgsfieldClient) do(ctx context.Context, method, path string, body any, headers map[string]string, out any) error {
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, higgsfieldBaseURL+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", c.auth)
	req.Header.Set("Content-Type", "application/json")
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	response, err := c.http.Do(req)
	if err != nil {
		return errors.New("Higgsfield request failed or timed out")
	}
	defer response.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("Higgsfield returned HTTP %d: %s", response.StatusCode, higgsfieldErrorDetail(data))
	}
	if out != nil && json.Unmarshal(data, out) != nil {
		return errors.New("Higgsfield returned an unexpected response")
	}
	return nil
}

// higgsfieldErrorDetail reads the FastAPI "detail" field, which is a string or a list of errors.
func higgsfieldErrorDetail(data []byte) string {
	var parsed struct {
		Detail json.RawMessage `json:"detail"`
	}
	if json.Unmarshal(data, &parsed) != nil || len(parsed.Detail) == 0 {
		return "no details"
	}
	var message string
	if json.Unmarshal(parsed.Detail, &message) == nil {
		return message
	}
	var list []struct {
		Msg string `json:"msg"`
	}
	if json.Unmarshal(parsed.Detail, &list) == nil && len(list) > 0 {
		parts := make([]string, 0, len(list))
		for _, item := range list {
			parts = append(parts, item.Msg)
		}
		return strings.Join(parts, "; ")
	}
	return "no details"
}

// uploadReference puts an image into Higgsfield storage and returns the public URL models read it from.
func (c *higgsfieldClient) uploadReference(ctx context.Context, data []byte, contentType string) (string, error) {
	var upload struct {
		UploadURL     string            `json:"upload_url"`
		PublicURL     string            `json:"public_url"`
		UploadHeaders map[string]string `json:"upload_headers"`
	}
	if err := c.do(ctx, http.MethodPost, "/files/generate-upload-url", map[string]string{"content_type": contentType}, nil, &upload); err != nil {
		return "", err
	}
	if !isHTTPSURL(upload.UploadURL) || !isHTTPSURL(upload.PublicURL) {
		return "", errors.New("Higgsfield returned an invalid upload URL")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, upload.UploadURL, bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	// The presigned URL carries its own authorisation; our credentials must not go to storage.
	for key, value := range upload.UploadHeaders {
		req.Header.Set(key, value)
	}
	if req.Header.Get("Content-Type") == "" {
		req.Header.Set("Content-Type", contentType)
	}
	response, err := (&http.Client{Transport: higgsfieldTransport, Timeout: 60 * time.Second}).Do(req)
	if err != nil {
		return "", errors.New("uploading a reference image failed or timed out")
	}
	response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return "", fmt.Errorf("uploading a reference image returned HTTP %d", response.StatusCode)
	}
	return upload.PublicURL, nil
}

// submit queues a generation on a model endpoint and returns its request id. The idempotency key
// makes a retried submission of the same generation one charge, not two.
func (c *higgsfieldClient) submit(ctx context.Context, endpoint string, body map[string]any, idempotencyKey string) (string, error) {
	var queued struct {
		RequestID string `json:"request_id"`
	}
	if err := c.do(ctx, http.MethodPost, endpoint, body, map[string]string{"Idempotency-Key": idempotencyKey}, &queued); err != nil {
		return "", err
	}
	if queued.RequestID == "" || strings.ContainsAny(queued.RequestID, "/?#") {
		return "", errors.New("Higgsfield did not return a request id")
	}
	return queued.RequestID, nil
}

// estimate asks Higgsfield what this exact request would cost this account, in USD. Nothing is charged.
func (c *higgsfieldClient) estimate(ctx context.Context, endpoint string, body map[string]any) (float64, error) {
	var raw json.RawMessage
	if err := c.do(ctx, http.MethodPost, "/estimate"+endpoint, body, nil, &raw); err != nil {
		return 0, err
	}
	if usd, ok := findHiggsfieldPrice(raw, 0); ok {
		return usd, nil
	}
	var described struct {
		Type string `json:"type"`
	}
	if json.Unmarshal(raw, &described) == nil && described.Type == "description" {
		// Token-priced models have no fixed price: the final cost follows actual usage. Budget caps
		// need a number, so use a deliberately high per-request ceiling.
		return higgsfieldTokenPricedCeiling(), nil
	}
	snippet := string(raw)
	if len(snippet) > 300 {
		snippet = snippet[:300]
	}
	return 0, fmt.Errorf("Higgsfield returned no price for this request (response: %s)", snippet)
}

// higgsfieldTokenPricedCeiling is what a token-priced request is assumed to cost, in USD. A high-quality
// image with references costs roughly $0.10-0.25, so the default sits above that. Override it with
// HIGGSFIELD_TOKEN_PRICED_ESTIMATE_USD.
func higgsfieldTokenPricedCeiling() float64 {
	if value, err := strconv.ParseFloat(strings.TrimSpace(os.Getenv("HIGGSFIELD_TOKEN_PRICED_ESTIMATE_USD")), 64); err == nil && value > 0 {
		return value
	}
	return 0.35
}

// findHiggsfieldPrice looks for a USD amount in an estimate reply, tolerating a few field names and
// one level of nesting, since the reply shape differs between models. Credits are not dollars, so
// they are never read as a price.
func findHiggsfieldPrice(raw json.RawMessage, depth int) (float64, bool) {
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil {
		return 0, false
	}
	for _, key := range []string{"usd", "price_usd", "cost_usd", "estimated_usd", "price", "cost", "total"} {
		value, ok := fields[key]
		if !ok {
			continue
		}
		var number json.Number
		if json.Unmarshal(value, &number) == nil {
			if usd, err := number.Float64(); err == nil && usd >= 0 {
				return usd, true
			}
		}
		var text string
		if json.Unmarshal(value, &text) == nil {
			if usd, err := strconv.ParseFloat(strings.TrimPrefix(strings.TrimSpace(text), "$"), 64); err == nil && usd >= 0 {
				return usd, true
			}
		}
	}
	if depth < 2 {
		for _, value := range fields {
			if usd, ok := findHiggsfieldPrice(value, depth+1); ok {
				return usd, true
			}
		}
	}
	return 0, false
}

// cancel stops a request that has not started processing; Higgsfield refunds it.
func (c *higgsfieldClient) cancel(ctx context.Context, requestID string) error {
	return c.do(ctx, http.MethodPost, "/requests/"+url.PathEscape(requestID)+"/cancel", nil, nil, nil)
}

// deleteRequest removes a finished request's files from Higgsfield once Scoutr holds its own copy.
func (c *higgsfieldClient) deleteRequest(ctx context.Context, requestID string) error {
	return c.do(ctx, http.MethodDelete, "/requests/"+url.PathEscape(requestID), nil, nil, nil)
}

type higgsfieldResult struct {
	Status string `json:"status"`
	Images []struct {
		URL string `json:"url"`
	} `json:"images"`
	Video struct {
		URL string `json:"url"`
	} `json:"video"`
	Error json.RawMessage `json:"error"`
}

func (r higgsfieldResult) terminal() bool {
	switch r.Status {
	case "completed", "failed", "nsfw", "canceled":
		return true
	}
	return false
}

// waitForResult polls a request with the backoff Higgsfield recommends: 2s growing to 10s, with jitter.
func (c *higgsfieldClient) waitForResult(ctx context.Context, requestID string) (higgsfieldResult, error) {
	delay := 2 * time.Second
	for {
		var result higgsfieldResult
		err := c.do(ctx, http.MethodGet, "/requests/"+url.PathEscape(requestID)+"/status", nil, nil, &result)
		if err == nil && result.terminal() {
			return result, nil
		}
		if err != nil && (strings.Contains(err.Error(), "HTTP 401") || strings.Contains(err.Error(), "HTTP 404")) {
			return result, err
		}
		select {
		case <-ctx.Done():
			return result, errors.New("timed out waiting for Higgsfield")
		case <-time.After(delay + time.Duration(rand.IntN(500))*time.Millisecond):
		}
		delay = min(time.Duration(float64(delay)*1.5), 10*time.Second)
	}
}

// downloadMedia fetches a finished image or video. Output URLs are public, so no credentials are sent.
func downloadMedia(ctx context.Context, rawURL string, limit int64) ([]byte, error) {
	if !isHTTPSURL(rawURL) {
		return nil, errors.New("Higgsfield returned an invalid output URL")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	response, err := (&http.Client{Transport: higgsfieldTransport, Timeout: 5 * time.Minute}).Do(req)
	if err != nil {
		return nil, errors.New("downloading the generated file failed")
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("downloading the generated file returned HTTP %d", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, errors.New("the generated file could not be read or is too large")
	}
	return data, nil
}

func isHTTPSURL(raw string) bool {
	parsed, err := url.Parse(raw)
	return err == nil && parsed.Scheme == "https" && parsed.Host != ""
}
