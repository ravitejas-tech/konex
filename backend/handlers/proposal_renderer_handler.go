package handlers

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

const (
	proposalHTMLMaxSize = 10 << 20
	proposalPDFMaxSize  = 50 << 20
)

var (
	proposalActiveElementPattern = regexp.MustCompile(`(?i)<\s*(script|iframe|object|embed|link)\b`)
	proposalImageSourcePattern   = regexp.MustCompile(`(?i)\b(?:src|poster)\s*=\s*["']([^"']*)["']`)
	proposalCSSURLPattern        = regexp.MustCompile(`(?i)url\s*\(\s*["']?([^)"']+)`)
)

func renderProposalPDF(ctx context.Context, htmlContent string) ([]byte, error) {
	if err := validateProposalHTML(htmlContent); err != nil {
		return nil, err
	}
	baseURL, err := proposalRendererURL()
	if err != nil {
		return nil, err
	}

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	file, err := writer.CreateFormFile("files", "index.html")
	if err != nil {
		return nil, fmt.Errorf("create Gotenberg upload part: %w", err)
	}
	if _, err := io.WriteString(file, htmlContent); err != nil {
		return nil, fmt.Errorf("write Gotenberg HTML upload: %w", err)
	}
	if err := writer.WriteField("printBackground", "true"); err != nil {
		return nil, fmt.Errorf("set Gotenberg print background: %w", err)
	}
	if err := writer.WriteField("preferCssPageSize", "true"); err != nil {
		return nil, fmt.Errorf("set Gotenberg CSS page size: %w", err)
	}
	if err := writer.Close(); err != nil {
		return nil, fmt.Errorf("finish Gotenberg upload: %w", err)
	}

	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/forms/chromium/convert/html", &body)
	if err != nil {
		return nil, fmt.Errorf("create Gotenberg request: %w", err)
	}
	request.Header.Set("Content-Type", writer.FormDataContentType())
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, fmt.Errorf("request Gotenberg PDF conversion: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		message, readErr := io.ReadAll(io.LimitReader(response.Body, 4096))
		if readErr != nil {
			return nil, fmt.Errorf("Gotenberg returned HTTP %d and its error body could not be read: %w", response.StatusCode, readErr)
		}
		return nil, fmt.Errorf("Gotenberg returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(message)))
	}
	if contentType, _, _ := mime.ParseMediaType(response.Header.Get("Content-Type")); contentType != "application/pdf" {
		return nil, fmt.Errorf("Gotenberg returned unexpected content type %q", contentType)
	}
	pdf, err := io.ReadAll(io.LimitReader(response.Body, proposalPDFMaxSize+1))
	if err != nil {
		return nil, fmt.Errorf("read Gotenberg PDF response: %w", err)
	}
	if len(pdf) > proposalPDFMaxSize {
		return nil, fmt.Errorf("Gotenberg PDF response exceeds %d bytes", proposalPDFMaxSize)
	}
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		return nil, fmt.Errorf("Gotenberg response does not contain a valid PDF header")
	}
	return pdf, nil
}

func proposalRenderPDF(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	e.Request.Body = http.MaxBytesReader(e.Response, e.Request.Body, proposalHTMLMaxSize+(1<<20))
	var input struct {
		HTMLContent string `json:"html_content"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid proposal PDF request.", err)
	}
	if err := validateProposalHTML(input.HTMLContent); err != nil {
		return e.BadRequestError("Invalid rendered proposal HTML.", err)
	}
	if strings.TrimSpace(os.Getenv("GOTENBERG_URL")) == "" {
		return apis.NewApiError(http.StatusServiceUnavailable, "Proposal PDF rendering requires GOTENBERG_URL to point to a Gotenberg/Chromium service.", nil)
	}
	pdf, err := renderProposalPDF(e.Request.Context(), input.HTMLContent)
	if err != nil {
		return apis.NewApiError(http.StatusBadGateway, "The configured PDF renderer could not produce a proposal PDF.", err)
	}
	e.Response.Header().Set("Content-Disposition", `attachment; filename="proposal.pdf"`)
	return e.Blob(http.StatusOK, "application/pdf", pdf)
}

func validateProposalHTML(value string) error {
	if strings.TrimSpace(value) == "" {
		return fmt.Errorf("rendered proposal HTML is required")
	}
	if len(value) > proposalHTMLMaxSize {
		return fmt.Errorf("rendered proposal HTML exceeds %d bytes", proposalHTMLMaxSize)
	}
	lower := strings.ToLower(value)
	if proposalActiveElementPattern.MatchString(value) {
		return fmt.Errorf("rendered proposal HTML contains unsupported active content")
	}
	for _, source := range proposalImageSourcePattern.FindAllStringSubmatch(value, -1) {
		if !strings.HasPrefix(strings.TrimSpace(strings.ToLower(source[1])), "data:image/") {
			return fmt.Errorf("rendered proposal HTML cannot load external resources")
		}
	}
	for _, source := range proposalCSSURLPattern.FindAllStringSubmatch(value, -1) {
		if !strings.HasPrefix(strings.TrimSpace(strings.ToLower(source[1])), "data:image/") {
			return fmt.Errorf("rendered proposal HTML cannot load external resources")
		}
	}
	if strings.Contains(lower, "@import") {
		return fmt.Errorf("rendered proposal HTML cannot load external resources")
	}
	if !strings.Contains(lower, "<html") || !strings.Contains(lower, "</html>") {
		return fmt.Errorf("rendered proposal HTML must be a complete HTML document")
	}
	return nil
}

func proposalRendererURL() (string, error) {
	raw := strings.TrimRight(strings.TrimSpace(os.Getenv("GOTENBERG_URL")), "/")
	if raw == "" {
		return "", fmt.Errorf("GOTENBERG_URL is not configured")
	}
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") ||
		parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" || parsed.Path != "" {
		return "", fmt.Errorf("GOTENBERG_URL must be an http(s) origin without a path")
	}
	return raw, nil
}
