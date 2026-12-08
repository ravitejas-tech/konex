package handlers

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"sort"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

var domainBlacklistZones = []string{
	"zen.spamhaus.org",
	"bl.spamcop.net",
	"dnsbl.sorbs.net",
	"b.barracudacentral.org",
	"dnsbl-1.uceprotect.net",
}

type domainCheckResult struct {
	SPFStatus       string `json:"spf_status"`
	SPFRecord       string `json:"spf_record"`
	DKIMStatus      string `json:"dkim_status"`
	DMARCStatus     string `json:"dmarc_status"`
	DMARCRecord     string `json:"dmarc_record"`
	IsBlacklisted   bool   `json:"is_blacklisted"`
	BlacklistsFound string `json:"blacklists_found"`
	HealthScore     int    `json:"health_score"`
}

func RegisterDomainRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.POST("/api/domains/{id}/check", checkDomainReputation).
			Bind(apis.RequireAuth("users"))
		return e.Next()
	})
}

func checkDomainReputation(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "domains"); err != nil {
		return err
	}
	record, err := e.App.FindRecordById("domains", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("Domain not found.", err)
	}

	domain := normalizeDomain(record.GetString("domain"))
	if domain == "" {
		return e.BadRequestError("Domain record has no valid domain name.", nil)
	}
	selector := strings.TrimSpace(record.GetString("dkim_selector"))
	if selector == "" {
		selector = "google"
	}
	if strings.ContainsAny(selector, ". /\\") {
		return e.BadRequestError("DKIM selector must be a single DNS label.", nil)
	}

	ctx, cancel := context.WithTimeout(e.Request.Context(), 12*time.Second)
	defer cancel()
	result, err := runDomainChecks(ctx, domain, selector)
	if err != nil {
		return e.InternalServerError("Domain DNS checks could not be completed.", err)
	}

	record.Set("domain", domain)
	record.Set("spf_status", result.SPFStatus)
	record.Set("spf_record", result.SPFRecord)
	record.Set("dkim_status", result.DKIMStatus)
	record.Set("dmarc_status", result.DMARCStatus)
	record.Set("dmarc_record", result.DMARCRecord)
	record.Set("is_blacklisted", result.IsBlacklisted)
	record.Set("blacklists_found", result.BlacklistsFound)
	record.Set("health_score", result.HealthScore)
	record.Set("last_checked_at", time.Now().UTC().Format(time.RFC3339Nano))
	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Could not save domain DNS check results.", err)
	}

	return e.JSON(http.StatusOK, record)
}

func normalizeDomain(value string) string {
	value = strings.TrimSpace(strings.ToLower(value))
	value = strings.TrimPrefix(value, "https://")
	value = strings.TrimPrefix(value, "http://")
	if host, _, ok := strings.Cut(value, "/"); ok {
		value = host
	}
	return strings.TrimSuffix(value, ".")
}

func runDomainChecks(ctx context.Context, domain, selector string) (domainCheckResult, error) {
	var result domainCheckResult
	var errs []error
	resolver := net.DefaultResolver

	txtRecords, err := lookupTXTOrMissing(ctx, resolver, domain)
	if err != nil {
		errs = append(errs, fmt.Errorf("lookup SPF records: %w", err))
	}
	for _, record := range txtRecords {
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(record)), "v=spf1") {
			result.SPFStatus = "pass"
			result.SPFRecord = strings.TrimSpace(record)
			break
		}
	}
	if result.SPFStatus == "" {
		result.SPFStatus = "missing"
	}

	dkimRecords, err := lookupTXTOrMissing(ctx, resolver, selector+"._domainkey."+domain)
	if err != nil {
		errs = append(errs, fmt.Errorf("lookup DKIM records: %w", err))
	}
	result.DKIMStatus = "missing"
	for _, record := range dkimRecords {
		if strings.Contains(strings.ToLower(record), "p=") || strings.Contains(strings.ToLower(record), "v=dkim1") {
			result.DKIMStatus = "pass"
			break
		}
	}
	if result.DKIMStatus == "missing" && len(dkimRecords) > 0 {
		result.DKIMStatus = "pass"
	}

	dmarcRecords, err := lookupTXTOrMissing(ctx, resolver, "_dmarc."+domain)
	if err != nil {
		errs = append(errs, fmt.Errorf("lookup DMARC records: %w", err))
	}
	result.DMARCStatus = "missing"
	for _, record := range dmarcRecords {
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(record)), "v=dmarc1") {
			result.DMARCStatus = "pass"
			result.DMARCRecord = strings.TrimSpace(record)
			break
		}
	}

	hosts, err := resolver.LookupHost(ctx, domain)
	if err != nil {
		var dnsErr *net.DNSError
		if !errors.As(err, &dnsErr) || !dnsErr.IsNotFound {
			errs = append(errs, fmt.Errorf("lookup domain addresses: %w", err))
		}
	}
	found := make(map[string]struct{})
	for _, host := range hosts {
		address, err := netip.ParseAddr(host)
		if err != nil || !address.Is4() {
			continue
		}
		octets := address.As4()
		reversed := fmt.Sprintf("%d.%d.%d.%d", octets[3], octets[2], octets[1], octets[0])
		for _, zone := range domainBlacklistZones {
			_, err := resolver.LookupHost(ctx, reversed+"."+zone)
			if err == nil {
				found[zone] = struct{}{}
				continue
			}
			var dnsErr *net.DNSError
			if !errors.As(err, &dnsErr) || !dnsErr.IsNotFound {
				errs = append(errs, fmt.Errorf("check blacklist %s: %w", zone, err))
			}
		}
	}
	if len(errs) > 0 {
		return result, errors.Join(errs...)
	}

	blacklists := make([]string, 0, len(found))
	for zone := range found {
		blacklists = append(blacklists, zone)
	}
	sort.Strings(blacklists)
	result.IsBlacklisted = len(blacklists) > 0
	result.BlacklistsFound = strings.Join(blacklists, ", ")
	if result.SPFStatus == "pass" {
		result.HealthScore += 25
	}
	if result.DKIMStatus == "pass" {
		result.HealthScore += 25
	}
	if result.DMARCStatus == "pass" {
		result.HealthScore += 25
	}
	if !result.IsBlacklisted {
		result.HealthScore += 25
	}
	return result, nil
}

func lookupTXTOrMissing(ctx context.Context, resolver *net.Resolver, host string) ([]string, error) {
	records, err := resolver.LookupTXT(ctx, host)
	if err == nil {
		return records, nil
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) && dnsErr.IsNotFound {
		return nil, nil
	}
	return nil, err
}
