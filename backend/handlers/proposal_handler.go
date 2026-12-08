package handlers

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"mime"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/filesystem/blob"
	"github.com/pocketbase/pocketbase/tools/search"
	"github.com/pocketbase/pocketbase/tools/types"
)

// RegisterProposalRoutes deliberately requires explicit entry-point wiring.
func RegisterProposalRoutes(app core.App) {
	// Record APIs must not bypass lifecycle validation or forge audit history.
	for _, collection := range []string{"proposals", "proposal_versions", "proposal_activities", "proposal_statuses"} {
		deny := func(e *core.RecordRequestEvent) error {
			return e.ForbiddenError("Use the proposal lifecycle routes to change proposal records.", nil)
		}
		app.OnRecordCreateRequest(collection).BindFunc(deny)
		app.OnRecordUpdateRequest(collection).BindFunc(deny)
		app.OnRecordDeleteRequest(collection).BindFunc(deny)
	}
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		g := e.Router.Group("/api/proposal-lifecycle")
		g.Bind(apis.RequireAuth("users"))
		g.GET("", proposalList)
		g.GET("/", proposalList)
		g.POST("", proposalCreate)
		g.POST("/", proposalCreate)
		g.GET("/statuses", proposalStatuses)
		g.POST("/statuses", proposalCreateStatus)
		g.DELETE("/statuses/{id}", proposalDeleteStatus)
		g.GET("/assignees", proposalAssignees)
		g.GET("/next-number", proposalNumberCheck)
		g.GET("/number-check", proposalNumberCheck)
		g.GET("/sow-templates", proposalExternalUnavailable)
		g.GET("/{id}", proposalRead)
		g.GET("/{id}/activities", proposalActivities)
		g.GET("/{id}/versions", proposalVersions)
		for _, action := range []string{"approve", "dispatch", "send", "reject", "revise", "revise/cancel", "submit-revision", "resubmit", "responses"} {
			g.POST("/{id}/"+action, proposalMutation)
		}
		for _, action := range []string{"status", "schedule", "invoice", "handover", "project", "pdf-data"} {
			g.PATCH("/{id}/"+action, proposalMutation)
		}
		g.POST("/{id}/attachments", proposalAttachments)
		g.DELETE("/{id}/attachments/{filename}", proposalAttachments)
		g.GET("/{id}/saved-attachments/{filename}", proposalAttachments)
		g.GET("/{id}/thread", proposalThread)
		g.GET("/{id}/thread/{message}/attachments/{attachment}", proposalThread)
		g.GET("/{id}/versions/{number}/pdf", proposalStoredVersionPDF)
		// Extraction, manual add/edit, and PDF-backed delivery remain unavailable.
		g.POST("/render-pdf", proposalRenderPDF)
		g.POST("/extract-pdf", proposalExternalUnavailable)
		g.POST("/add", proposalExternalUnavailable)
		g.PATCH("/{id}/manual", proposalExternalUnavailable)
		g.GET("/{id}/download-pdf", proposalDownloadPDF)
		g.GET("/{id}/preview-html", proposalExternalUnavailable)
		g.POST("/{id}/follow-up", proposalExternalUnavailable)
		return e.Next()
	})
}

type proposalInput struct {
	Uploads              []proposalUpload `json:"-"`
	LeadID               any              `json:"lead_id"`
	DealID               any              `json:"deal_id"`
	SenderID             any              `json:"sender_account_id"`
	TemplateID           any              `json:"template_id"`
	SOWTemplateID        string           `json:"sow_template_id"`
	Subject              string           `json:"subject"`
	BodyHTML             string           `json:"body_html"`
	BodyText             string           `json:"body_text"`
	PDFData              *string          `json:"pdf_data_json"`
	Signature            *string          `json:"signature_url"`
	Stamp                *string          `json:"stamp_url"`
	HTMLContent          string           `json:"html_content"`
	CC                   []string         `json:"cc_emails"`
	BCC                  []string         `json:"bcc_emails"`
	Deadline             *string          `json:"deadline"`
	Reminder             *string          `json:"reminder_date"`
	SeparateReason       string           `json:"separate_reason"`
	Number               string           `json:"proposal_number"`
	Comment              string           `json:"comment"`
	AutoSend             *bool            `json:"auto_send"`
	Reason               string           `json:"reason"`
	ChangeNote           string           `json:"change_note"`
	Status               string           `json:"status"`
	Assignee             string           `json:"assignee"`
	AssignedAccountsUser string           `json:"assigned_accounts_user"`
	Invoice              string           `json:"invoice_status"`
	ProjectManager       string           `json:"project_manager"`
	Description          string           `json:"description"`
}

const proposalIntegrationError = "PDF-backed proposal dispatch is not ported. No email was sent. See backend/PROPOSALS.md."

func proposalAccess(e *core.RequestEvent) error {
	if e.Auth == nil || !e.Auth.GetBool("is_active") {
		return e.UnauthorizedError("An active user is required.", nil)
	}
	ok, err := proposalHasModule(e.App, e.Auth, "proposals")
	if err != nil {
		return e.InternalServerError("Could not resolve proposal permissions.", err)
	}
	if !ok {
		return e.ForbiddenError("Proposal module access is required.", nil)
	}
	return nil
}

func proposalHasModule(app core.App, user *core.Record, module string) (bool, error) {
	return UserHasModule(app, user, module)
}

func proposalActor(e *core.RequestEvent) string { return e.Auth.GetString("username") }
func proposalNow() string                       { return time.Now().UTC().Format(time.RFC3339Nano) }

func proposalFind(app core.App, collection, id string) (*core.Record, error) {
	return app.FindRecordById(collection, id)
}

func proposalID(r *core.Record) string {
	return r.Id
}

func proposalIDText(id any) string {
	if id == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprint(id))
}

func proposalNew(app core.App, collection string) (*core.Record, error) {
	c, err := app.FindCollectionByNameOrId(collection)
	if err != nil {
		return nil, err
	}
	r := core.NewRecord(c)
	return r, nil
}

func proposalLookupError(e *core.RequestEvent, err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("Proposal or related record not found.", err)
	}
	return e.InternalServerError("Could not load proposal data.", err)
}

func proposalBind(e *core.RequestEvent, body *proposalInput) error {
	if strings.HasPrefix(e.Request.Header.Get("Content-Type"), "multipart/form-data") {
		e.Request.Body = http.MaxBytesReader(e.Response, e.Request.Body, 16*1024*1024)
		if err := e.Request.ParseMultipartForm(1024 * 1024); err != nil {
			return e.BadRequestError("Invalid proposal multipart payload.", err)
		}
		defer e.Request.MultipartForm.RemoveAll()
		total := int64(0)
		for field, files := range e.Request.MultipartForm.File {
			if field != "files" {
				return e.BadRequestError("Unexpected proposal file field.", nil)
			}
			for _, file := range files {
				if !proposalSafeFilename(file.Filename) {
					return e.BadRequestError("Invalid attachment filename.", nil)
				}
				f, err := file.Open()
				if err != nil {
					return e.BadRequestError("Could not read attachment.", err)
				}
				content, readErr := io.ReadAll(io.LimitReader(f, 15*1024*1024+1))
				closeErr := f.Close()
				if readErr != nil {
					return e.BadRequestError("Could not read attachment.", readErr)
				}
				if closeErr != nil {
					return e.BadRequestError("Could not close attachment.", closeErr)
				}
				total += int64(len(content))
				if total > 15*1024*1024 {
					return e.BadRequestError("Attachments exceed the 15 MB total limit.", nil)
				}
				body.Uploads = append(body.Uploads, proposalUpload{file.Filename, content, file.Header.Get("Content-Type")})
			}
		}
		payload := e.Request.FormValue("payload")
		if payload == "" {
			payload = "{}"
		}
		if err := json.Unmarshal([]byte(payload), body); err != nil {
			return e.BadRequestError("payload must be valid JSON.", err)
		}
		return nil
	}
	if e.Request.ContentLength == 0 {
		return nil
	}
	if err := e.BindBody(body); err != nil {
		return e.BadRequestError("Invalid proposal payload.", err)
	}
	return nil
}

func proposalFields(r *core.Record, fields string) map[string]any {
	out := map[string]any{"id": proposalID(r), "record_id": r.Id}
	for _, field := range strings.Fields(fields) {
		v := r.Get(field)
		if v == "" {
			v = nil
		}
		out[field] = v
	}
	return out
}

func proposalChildren(app core.App, collection string, p *core.Record, sort string) ([]*core.Record, error) {
	return app.FindRecordsByFilter(collection, "proposal = {:id}",
		sort, 0, 0, dbx.Params{"id": p.Id})
}

func proposalVersion(app core.App, p *core.Record, number int) (*core.Record, error) {
	return app.FindFirstRecordByFilter("proposal_versions",
		"proposal = {:id} && version_number = {:number}",
		dbx.Params{"id": p.Id, "number": number})
}

func proposalSent(app core.App, p *core.Record) (bool, error) {
	if p.GetString("proposal_type") == "manually_added" {
		return p.GetString("sent_at") != "", nil
	}
	v, err := proposalVersion(app, p, p.GetInt("current_version"))
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil && v.GetString("sent_at") != "", err
}

func proposalName(app core.App, username string) (string, error) {
	if username == "" {
		return "", nil
	}
	u, err := app.FindFirstRecordByFilter("users", "username = {:u}", dbx.Params{"u": username})
	if errors.Is(err, sql.ErrNoRows) {
		return username, nil
	}
	if err != nil {
		return "", err
	}
	if name := u.GetString("name"); name != "" {
		return name, nil
	}
	return username, nil
}

func proposalOutput(app core.App, p *core.Record) (map[string]any, error) {
	out := proposalFields(p, "lead_name lead_email sender_name sender_email cc_emails bcc_emails subject body_html body_text pdf_data_json signature_url stamp_url approver_username approved_at rejection_reason deadline reminder_date reminder_sent status assigned_accounts_user invoice_status project_manager project_status created_by created updated sent_at gmail_thread_id proposal_type proposal_number current_version")
	for relation, collection := range map[string]string{"lead": "leads", "deal": "deals", "sender_account": "sender_accounts", "template": "email_templates"} {
		out[relation+"_id"] = nil
		if id := p.GetString(relation); id != "" {
			r, err := app.FindRecordById(collection, id)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return nil, err
			}
			if err == nil {
				out[relation+"_id"] = proposalID(r)
			}
		}
	}
	for field, nameField := range map[string]string{"created_by": "created_by_name", "approver_username": "approver_name", "assigned_accounts_user": "assigned_accounts_user_name", "project_manager": "project_manager_name"} {
		name, err := proposalName(app, p.GetString(field))
		if err != nil {
			return nil, err
		}
		out[nameField] = name
	}
	status, err := app.FindFirstRecordByFilter("proposal_statuses", "slug = {:s}", dbx.Params{"s": p.GetString("status")})
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	out["status_label"] = strings.ReplaceAll(p.GetString("status"), "_", " ")
	if status != nil {
		out["status_label"] = status.GetString("name")
	}
	versions, err := proposalChildren(app, "proposal_versions", p, "-version_number")
	if err != nil {
		return nil, err
	}
	count, sent := 0, false
	out["revision_note"], out["revision_changes"] = nil, []string{}
	for _, v := range versions {
		if v.GetString("sent_at") != "" {
			count++
			if v.GetInt("version_number") == p.GetInt("current_version") {
				sent = true
			}
		}
		if v.GetInt("version_number") == p.GetInt("current_version") {
			changes, err := proposalVersionChanges(app, p, v)
			if err != nil {
				return nil, err
			}
			out["revision_note"], out["revision_changes"] = v.Get("change_note"), changes
		}
	}
	if p.GetString("proposal_type") == "manually_added" {
		sent = p.GetString("sent_at") != ""
	}
	out["version_count"], out["current_version_sent"] = count, sent
	// Unknown is not the same as no attachments. The UI displays this limitation.
	out["saved_attachments"] = nil
	out["attachments_available"], out["thread_sync_available"] = false, true
	if os.Getenv("S3_BUCKET") != "" {
		store, err := proposalOpenStorage(context.Background())
		if err != nil {
			return nil, err
		}
		defer store.Close()
		names, err := proposalAttachmentNames(store, p)
		if err != nil {
			return nil, err
		}
		out["saved_attachments"], out["attachments_available"] = names, true
	}
	return out, nil
}

func proposalRespond(e *core.RequestEvent, p *core.Record, status int) error {
	out, err := proposalOutput(e.App, p)
	if err != nil {
		return e.InternalServerError("Could not serialize proposal.", err)
	}
	return e.JSON(status, out)
}

func proposalRead(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	p, err := proposalFind(e.App, "proposals", e.Request.PathValue("id"))
	if err != nil {
		return proposalLookupError(e, err)
	}
	return proposalRespond(e, p, http.StatusOK)
}

func proposalList(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	q := e.Request.URL.Query()
	page, limit := 1, 50
	for key, target := range map[string]*int{"page": &page, "limit": &limit} {
		if q.Has(key) {
			n, err := strconv.Atoi(q.Get(key))
			if err != nil || n < 1 || (key == "limit" && n > 500) {
				return e.BadRequestError("Invalid proposal pagination.", err)
			}
			*target = n
		}
	}
	filters, params := []string{}, dbx.Params{}
	for _, field := range []string{"status", "proposal_type"} {
		if q.Get(field) != "" {
			filters = append(filters, field+" = {:"+field+"}")
			params[field] = q.Get(field)
		}
	}
	if q.Get("assigned_to_me") == "true" {
		filters = append(filters, "assigned_accounts_user = {:actor}")
		params["actor"] = proposalActor(e)
	}
	if q.Get("open_only") == "true" {
		filters = append(filters, "status != 'signed' && proposal_type = 'system_created'")
	}
	if q.Get("lead_id") != "" {
		lead, err := proposalFind(e.App, "leads", q.Get("lead_id"))
		if err != nil {
			return proposalLookupError(e, err)
		}
		filters = append(filters, "lead = {:lead}")
		params["lead"] = lead.Id
	}
	if search := q.Get("search"); search != "" {
		filters = append(filters, "(lead_name ~ {:search} || lead_email ~ {:search} || subject ~ {:search})")
		params["search"] = search
	}
	filter := strings.Join(filters, " && ")
	collection, err := e.App.FindCollectionByNameOrId("proposals")
	if err != nil {
		return e.InternalServerError("Could not list proposals.", err)
	}
	query := e.App.RecordQuery(collection).Select("count(*)")
	if filter != "" {
		resolver := core.NewRecordFieldResolver(e.App, collection, nil, true)
		expr, err := search.FilterData(filter).BuildExpr(resolver, params)
		if err != nil {
			return e.InternalServerError("Could not build proposal filter.", err)
		}
		query.AndWhere(expr)
		if err := resolver.UpdateQuery(query); err != nil {
			return e.InternalServerError("Could not count proposals.", err)
		}
	}
	var total int
	if err := query.Row(&total); err != nil {
		return e.InternalServerError("Could not count proposals.", err)
	}
	// Clamp out-of-range pages before calculating an offset to avoid overflow.
	start := total
	if page <= max(1, (total+limit-1)/limit) {
		start = (page - 1) * limit
	}
	rows, err := e.App.FindRecordsByFilter("proposals", filter, "-created,-id", limit, start, params)
	if err != nil {
		return e.InternalServerError("Could not list proposals.", err)
	}
	items := make([]map[string]any, 0, len(rows))
	for _, p := range rows {
		out, err := proposalOutput(e.App, p)
		if err != nil {
			return e.InternalServerError("Could not serialize proposal list.", err)
		}
		items = append(items, out)
	}
	return e.JSON(http.StatusOK, map[string]any{"items": items, "total": total, "page": page, "pages": max(1, (total+limit-1)/limit)})
}

func proposalStatuses(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	rows, err := e.App.FindRecordsByFilter("proposal_statuses", "", "sort_order,name", 0, 0)
	if err != nil {
		return e.InternalServerError("Could not list statuses.", err)
	}
	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		out = append(out, proposalFields(r, "name slug is_system sort_order"))
	}
	return e.JSON(http.StatusOK, out)
}

var proposalSlugRE = regexp.MustCompile(`[^a-z0-9]+`)
var proposalNumberRE = regexp.MustCompile(`(?i)^\s*(?:THB\s*L?\s*/?\s*)?(\d{1,6})\s*$`)
var proposalVariableRE = regexp.MustCompile(`\{\s*([a-zA-Z0-9_]+)\s*\}`)

func proposalParseNumber(raw string) int {
	match := proposalNumberRE.FindStringSubmatch(raw)
	if len(match) != 2 {
		return 0
	}
	n, _ := strconv.Atoi(match[1])
	return n
}

func proposalClaimNumber(app core.App, raw, exclude string) (string, error) {
	rows, err := app.FindAllRecords("proposals")
	if err != nil {
		return "", err
	}
	n, highest := proposalParseNumber(raw), 0
	if strings.TrimSpace(raw) != "" && n == 0 {
		return "", apis.NewBadRequestError("Proposal number must look like THB/023.", nil)
	}
	for _, r := range rows {
		existing := proposalParseNumber(r.GetString("proposal_number"))
		highest = max(highest, existing)
		if n > 0 && existing == n && r.Id != exclude {
			return "", apis.NewApiError(http.StatusConflict, "Proposal number is already in use.", nil)
		}
	}
	if n == 0 {
		n = highest + 1
	}
	return fmt.Sprintf("THB/%03d", n), nil
}

func proposalNumberCheck(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	q := e.Request.URL.Query()
	next, err := proposalClaimNumber(e.App, "", "")
	if err != nil {
		return e.InternalServerError("Could not allocate proposal number.", err)
	}
	if !strings.HasSuffix(e.Request.URL.Path, "/number-check") {
		return e.JSON(http.StatusOK, map[string]any{"proposal_number": next})
	}
	n := proposalParseNumber(q.Get("number"))
	if n == 0 {
		return e.JSON(http.StatusOK, map[string]any{"valid": false, "available": false})
	}
	number := fmt.Sprintf("THB/%03d", n)
	rows, err := e.App.FindAllRecords("proposals")
	if err != nil {
		return e.InternalServerError("Could not check proposal number.", err)
	}
	for _, r := range rows {
		if proposalParseNumber(r.GetString("proposal_number")) != n || q.Get("exclude_id") == r.Id {
			continue
		}
		holder := map[string]any{"id": proposalID(r), "company": r.GetString("lead_name"), "lead_name": r.GetString("lead_name"), "deal_id": nil, "deal_title": nil}
		if data, err := proposalJSON(r.GetString("pdf_data_json")); err == nil && data["proposal_for"] != nil {
			holder["company"] = data["proposal_for"]
		}
		if r.GetString("deal") != "" {
			deal, err := e.App.FindRecordById("deals", r.GetString("deal"))
			if err != nil {
				return proposalLookupError(e, err)
			}
			holder["deal_id"], holder["deal_title"] = proposalID(deal), deal.GetString("title")
		}
		return e.JSON(http.StatusOK, map[string]any{"valid": true, "available": false, "proposal_number": number, "next_number": next, "holder": holder})
	}
	return e.JSON(http.StatusOK, map[string]any{"valid": true, "available": true, "proposal_number": number})
}

func proposalCreateStatus(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	var body struct {
		Name string `json:"name"`
	}
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("Invalid status.", err)
	}
	name := strings.TrimSpace(body.Name)
	slug := strings.Trim(proposalSlugRE.ReplaceAllString(strings.ToLower(name), "_"), "_")
	if name == "" || len([]rune(name)) > 40 || slug == "" {
		return e.BadRequestError("A status needs a name of 1-40 characters containing letters or numbers.", nil)
	}
	var r *core.Record
	err := e.App.RunInTransaction(func(tx core.App) error {
		rows, err := tx.FindAllRecords("proposal_statuses")
		if err != nil {
			return err
		}
		order := 0
		for _, row := range rows {
			if row.GetString("slug") == slug {
				return e.BadRequestError("This status already exists.", nil)
			}
			order = max(order, row.GetInt("sort_order"))
		}
		r, err = proposalNew(tx, "proposal_statuses")
		if err != nil {
			return err
		}
		r.Set("name", name)
		r.Set("slug", slug)
		r.Set("is_system", false)
		r.Set("sort_order", order+1)
		return tx.Save(r)
	})
	if err != nil {
		return err
	}
	return e.JSON(http.StatusCreated, proposalFields(r, "name slug is_system sort_order"))
}

func proposalDeleteStatus(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	err := e.App.RunInTransaction(func(tx core.App) error {
		r, err := proposalFind(tx, "proposal_statuses", e.Request.PathValue("id"))
		if err != nil {
			return proposalLookupError(e, err)
		}
		if r.GetBool("is_system") {
			return e.BadRequestError("System statuses cannot be deleted.", nil)
		}
		inUse, err := tx.CountRecords("proposals", dbx.HashExp{"status": r.GetString("slug")})
		if err != nil {
			return err
		}
		if inUse > 0 {
			return e.BadRequestError("Proposals still use this status.", nil)
		}
		return tx.Delete(r)
	})
	if err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

func proposalAssignees(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	rows, err := e.App.FindRecordsByFilter("users", "is_active = true", "name", 0, 0)
	if err != nil {
		return e.InternalServerError("Could not load assignees.", err)
	}
	out := []map[string]any{}
	for _, user := range rows {
		if name := e.Request.URL.Query().Get("role"); name != "" {
			role, err := UserRole(e.App, user)
			if err != nil {
				return e.InternalServerError("Could not resolve assignee role.", err)
			}
			if name != role.GetString("name") {
				continue
			}
		}
		allowed, err := proposalHasModule(e.App, user, "proposals")
		if err != nil {
			return e.InternalServerError("Could not resolve assignee access.", err)
		}
		if allowed {
			out = append(out, proposalFields(user, "username name email"))
		}
	}
	return e.JSON(http.StatusOK, out)
}

func proposalResolveAssignee(app core.App, username string) error {
	u, err := app.FindFirstRecordByFilter("users", "username = {:u} && is_active = true", dbx.Params{"u": username})
	if errors.Is(err, sql.ErrNoRows) {
		return apis.NewBadRequestError("Selected team member is inactive or does not exist.", nil)
	}
	if err != nil {
		return err
	}
	ok, err := proposalHasModule(app, u, "proposals")
	if err != nil {
		return err
	}
	if !ok {
		return apis.NewBadRequestError("Selected team member does not have proposal access.", nil)
	}
	return nil
}

func proposalLog(app core.App, p *core.Record, actor, kind, description, old, value string) error {
	r, err := proposalNew(app, "proposal_activities")
	if err != nil {
		return err
	}
	r.Set("proposal", p.Id)
	r.Set("actor", actor)
	r.Set("type", kind)
	r.Set("description", description)
	r.Set("old_value", old)
	r.Set("new_value", value)
	return app.Save(r)
}

func proposalNotify(app core.App, p *core.Record, username, title, message string) error {
	r, err := proposalNew(app, "notifications")
	if err != nil {
		return err
	}
	r.Set("user", username)
	r.Set("title", title)
	r.Set("message", message)
	r.Set("link", fmt.Sprintf("/proposals/%v", proposalID(p)))
	return app.Save(r)
}

func proposalNotifyApprovers(app core.App, p *core.Record) error {
	users, err := app.FindRecordsByFilter("users", "is_active = true", "", 0, 0)
	if err != nil {
		return err
	}
	for _, u := range users {
		ok, err := proposalHasModule(app, u, "proposal_approval")
		if err != nil {
			return err
		}
		if ok {
			if err := proposalNotify(app, p, u.GetString("username"), "Proposal Pending Approval", "Proposal for "+p.GetString("lead_name")+" requires authority signoff."); err != nil {
				return err
			}
		}
	}
	return nil
}

func proposalJSON(raw string) (map[string]any, error) {
	var data map[string]any
	if err := json.Unmarshal([]byte(raw), &data); err != nil {
		return nil, err
	}
	if data == nil {
		return nil, errors.New("PDF data must be a JSON object")
	}
	return data, nil
}

func proposalCleanPDF(raw, number string) (string, error) {
	data, err := proposalJSON(raw)
	if err != nil {
		return "", apis.NewBadRequestError("pdf_data_json must be a JSON object.", err)
	}
	delete(data, "version_label")
	data["proposal_number"] = number
	bytes, err := json.Marshal(data)
	return string(bytes), err
}

func proposalSchedule(deadline, reminder string) error {
	var end time.Time
	if deadline != "" {
		t, err := proposalParseDate(deadline)
		if err != nil {
			return apis.NewBadRequestError("Invalid deadline.", err)
		}
		end = t
	}
	if reminder != "" {
		t, err := proposalParseDate(reminder)
		if err != nil {
			return apis.NewBadRequestError("Invalid reminder date.", err)
		}
		if !end.IsZero() && t.After(end) {
			return apis.NewBadRequestError("Reminder date must be on or before the proposal deadline.", nil)
		}
	}
	return nil
}

func proposalParseDate(raw string) (time.Time, error) {
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05.999999999", "2006-01-02 15:04:05.999999999", "2006-01-02"} {
		if t, err := time.Parse(layout, raw); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("invalid date %q", raw)
}

func proposalValue(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func proposalCreate(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	var body proposalInput
	if err := proposalBind(e, &body); err != nil {
		return err
	}
	if len(body.Uploads) > 0 {
		store, err := proposalOpenStorage(e.Request.Context())
		if err != nil {
			return err
		}
		if err := store.Close(); err != nil {
			return e.InternalServerError("Could not close proposal storage.", err)
		}
	}
	if err := proposalSchedule(proposalValue(body.Deadline), proposalValue(body.Reminder)); err != nil {
		return err
	}
	for _, address := range append(append([]string{}, body.CC...), body.BCC...) {
		parsed, err := mail.ParseAddress(address)
		if err != nil || parsed.Address != address {
			return e.BadRequestError("CC/BCC must contain valid email addresses.", err)
		}
	}
	authority, err := proposalHasModule(e.App, e.Auth, "proposal_approval")
	if err != nil {
		return e.InternalServerError("Could not resolve approval permission.", err)
	}
	var p *core.Record
	err = e.App.RunInTransaction(func(tx core.App) error {
		lead, err := proposalFind(tx, "leads", proposalIDText(body.LeadID))
		if err != nil {
			return proposalLookupError(e, err)
		}
		if lead.GetString("email") == "" {
			return e.BadRequestError("Selected lead has no email address.", nil)
		}
		sender, err := proposalFind(tx, "sender_accounts", proposalIDText(body.SenderID))
		if err != nil {
			return proposalLookupError(e, err)
		}
		subject, email, text := body.Subject, body.BodyHTML, body.BodyText
		var template *core.Record
		if proposalIDText(body.TemplateID) != "" {
			template, err = proposalFind(tx, "email_templates", proposalIDText(body.TemplateID))
			if err != nil {
				return proposalLookupError(e, err)
			}
			subject, email, text = template.GetString("subject"), template.GetString("body_html"), template.GetString("body_text")
		}
		if strings.TrimSpace(subject) == "" || strings.TrimSpace(email) == "" {
			return e.BadRequestError("Provide a template or a subject and email body.", nil)
		}
		if body.PDFData == nil || strings.TrimSpace(*body.PDFData) == "" {
			return e.BadRequestError("Provide pdf_data_json from the proposal editor; server SOW defaults have not been ported.", nil)
		}
		number, err := proposalClaimNumber(tx, body.Number, "")
		if err != nil {
			return err
		}
		pdf, err := proposalCleanPDF(*body.PDFData, number)
		if err != nil {
			return err
		}
		p, err = proposalNew(tx, "proposals")
		if err != nil {
			return err
		}
		for field, r := range map[string]*core.Record{"lead": lead, "sender_account": sender, "template": template} {
			if r != nil {
				p.Set(field, r.Id)
			}
		}
		if proposalIDText(body.DealID) != "" {
			deal, err := proposalFind(tx, "deals", proposalIDText(body.DealID))
			if err != nil {
				return proposalLookupError(e, err)
			}
			p.Set("deal", deal.Id)
		}
		variables := map[string]string{"sender_name": sender.GetString("name"), "sender_email": sender.GetString("email")}
		for _, key := range strings.Fields("name email company phone title industry city state country linkedin_url website category") {
			variables[key] = lead.GetString(key)
		}
		format := func(raw string) string {
			return proposalVariableRE.ReplaceAllStringFunc(raw, func(token string) string {
				if v, ok := variables[strings.ToLower(strings.TrimSpace(token[1:len(token)-1]))]; ok {
					return v
				}
				return token
			})
		}
		for field, value := range map[string]any{
			"lead_name": lead.GetString("name"), "lead_email": lead.GetString("email"),
			"sender_name": sender.GetString("name"), "sender_email": sender.GetString("email"),
			"subject": format(subject), "body_html": format(email), "body_text": format(text),
			"cc_emails": strings.Join(body.CC, ","), "bcc_emails": strings.Join(body.BCC, ","),
			"pdf_data_json": pdf, "signature_url": proposalValue(body.Signature), "stamp_url": proposalValue(body.Stamp),
			"deadline": proposalValue(body.Deadline), "reminder_date": proposalValue(body.Reminder),
			"status": "pending_approval", "proposal_type": "system_created", "current_version": 1,
			"invoice_status": "pending", "project_status": "none", "proposal_number": number,
			"created_by": proposalActor(e),
		} {
			p.Set(field, value)
		}
		data, err := proposalJSON(pdf)
		if err != nil {
			return err
		}
		company, _ := data["proposal_for"].(string)
		if company == "" {
			company = lead.GetString("name")
		}
		slug := strings.Trim(proposalSlugRE.ReplaceAllString(strings.ToLower(company), "-"), "-")
		if slug == "" {
			slug = "client"
		}
		p.Set("folder_slug", strings.Trim(slug[:min(len(slug), 60)], "-"))
		if authority {
			p.Set("status", "approved")
			p.Set("approver_username", proposalActor(e))
			p.Set("approved_at", proposalNow())
		}
		if err := tx.Save(p); err != nil {
			return err
		}
		p.Set("storage_path", proposalFolder(p))
		if err := tx.Save(p); err != nil {
			return err
		}
		note := "Proposal created for " + lead.GetString("name")
		if strings.TrimSpace(body.SeparateReason) != "" {
			note += " — separate from existing open proposal(s): " + strings.TrimSpace(body.SeparateReason)
		}
		if err := proposalLog(tx, p, proposalActor(e), "created", note, "", ""); err != nil {
			return err
		}
		if authority {
			return proposalLog(tx, p, proposalActor(e), "approved", "Authority creation approved; PDF-backed dispatch remains unavailable.", "", "")
		}
		if err := proposalLog(tx, p, proposalActor(e), "approval_requested", "Submitted for authority approval", "", ""); err != nil {
			return err
		}
		return proposalNotifyApprovers(tx, p)
	})
	if err != nil {
		return err
	}
	if len(body.Uploads) > 0 {
		if err := proposalSaveUploads(e, p, body.Uploads); err != nil {
			e.Response.Header().Set("X-Proposal-Id", fmt.Sprint(proposalID(p)))
			return err
		}
	}
	if authority {
		// Match the legacy failed-auto-send contract: persist an approved draft
		// and expose its identity so the UI can open it, without claiming a send.
		e.Response.Header().Set("X-Proposal-Id", fmt.Sprint(proposalID(p)))
		return apis.NewApiError(http.StatusServiceUnavailable, proposalIntegrationError, nil)
	}
	return proposalRespond(e, p, http.StatusCreated)
}

func proposalActivities(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	p, err := proposalFind(e.App, "proposals", e.Request.PathValue("id"))
	if err != nil {
		return proposalLookupError(e, err)
	}
	if err := proposalSyncReplies(e, p); err != nil {
		return err
	}
	rows, err := proposalChildren(e.App, "proposal_activities", p, "-created,-id")
	if err != nil {
		return e.InternalServerError("Could not load proposal activities.", err)
	}
	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		item := proposalFields(r, "type actor description email_html old_value new_value created")
		name, err := proposalName(e.App, r.GetString("actor"))
		if err != nil {
			return e.InternalServerError("Could not resolve activity actor.", err)
		}
		item["actor_name"] = name
		out = append(out, item)
	}
	return e.JSON(http.StatusOK, out)
}

func proposalVersions(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	p, err := proposalFind(e.App, "proposals", e.Request.PathValue("id"))
	if err != nil {
		return proposalLookupError(e, err)
	}
	rows, err := proposalChildren(e.App, "proposal_versions", p, "-version_number")
	if err != nil {
		return e.InternalServerError("Could not load proposal versions.", err)
	}
	out := make([]map[string]any, 0, len(rows))
	for _, v := range rows {
		item := proposalFields(v, "version_number subject body_html change_note pdf_filename approver_username approved_at sent_by sent_at created")
		for field, target := range map[string]string{"sent_by": "sent_by_name", "approver_username": "approver_name"} {
			name, err := proposalName(e.App, v.GetString(field))
			if err != nil {
				return e.InternalServerError("Could not resolve version actor.", err)
			}
			item[target] = name
		}
		names := []string{}
		if raw := v.GetString("attachment_names"); raw != "" {
			if err := json.Unmarshal([]byte(raw), &names); err != nil {
				return e.InternalServerError("Invalid stored version attachment names.", err)
			}
		}
		item["attachment_names"] = names
		changes, err := proposalVersionChanges(e.App, p, v)
		if err != nil {
			return e.InternalServerError("Could not compute version changes.", err)
		}
		item["changes"] = changes
		out = append(out, item)
	}
	return e.JSON(http.StatusOK, out)
}

func proposalExternalUnavailable(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	if id := e.Request.PathValue("id"); id != "" {
		if _, err := proposalFind(e.App, "proposals", id); err != nil {
			return proposalLookupError(e, err)
		}
	}
	message := "This proposal workflow is not ported yet. See backend/PROPOSALS.md."
	switch {
	case strings.HasSuffix(e.Request.URL.Path, "/extract-pdf"):
		message = "Proposal PDF extraction is not ported yet. See backend/PROPOSALS.md."
	case strings.HasSuffix(e.Request.URL.Path, "/preview-html"):
		message = "Server-side proposal HTML preview is not ported; use the browser preview."
	case strings.HasSuffix(e.Request.URL.Path, "/follow-up"):
		message = "Proposal follow-up email delivery is not ported. No email was sent."
	case strings.HasSuffix(e.Request.URL.Path, "/sow-templates"):
		message = "SOW templates are provided by the frontend; this legacy server route is unavailable."
	case strings.HasSuffix(e.Request.URL.Path, "/manual") || strings.HasSuffix(e.Request.URL.Path, "/add"):
		message = "Manual proposal add/edit is not ported yet. See backend/PROPOSALS.md."
	}
	return apis.NewApiError(http.StatusServiceUnavailable, message, nil)
}

func proposalMutation(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	var body proposalInput
	if err := proposalBind(e, &body); err != nil {
		return err
	}
	path := strings.SplitN(e.Request.URL.Path, "/"+e.Request.PathValue("id")+"/", 2)
	if len(path) != 2 {
		return e.BadRequestError("Invalid proposal action.", nil)
	}
	action := path[1]
	if len(body.Uploads) > 0 && action != "resubmit" {
		return e.BadRequestError("Use the attachment upload route for proposal files.", nil)
	}
	var p *core.Record
	err := e.App.RunInTransaction(func(tx core.App) error {
		var err error
		p, err = proposalFind(tx, "proposals", e.Request.PathValue("id"))
		if err != nil {
			return proposalLookupError(e, err)
		}
		authority, err := proposalHasModule(tx, e.Auth, "proposal_approval")
		if err != nil {
			return err
		}
		if (action == "approve" || action == "reject") && !authority {
			return e.ForbiddenError("Only Proposal Approval authority can review proposals.", nil)
		}
		sent, err := proposalSent(tx, p)
		if err != nil {
			return err
		}
		revising := p.GetInt("current_version") > 1 && !sent
		log := func(kind, description, old, value string) error {
			return proposalLog(tx, p, proposalActor(e), kind, description, old, value)
		}
		switch action {
		case "dispatch", "send":
			if p.GetString("status") != "approved" || sent {
				return e.BadRequestError("Only an approved, unsent version can be dispatched.", nil)
			}
			return apis.NewApiError(http.StatusServiceUnavailable, proposalIntegrationError, nil)
		case "approve":
			if sent || p.GetString("status") == "signed" {
				return e.BadRequestError("A sent or signed version cannot be re-approved.", nil)
			}
			if body.AutoSend == nil || *body.AutoSend {
				return apis.NewApiError(http.StatusServiceUnavailable, proposalIntegrationError, nil)
			}
			if err := proposalApplyPDF(tx, p, body); err != nil {
				return err
			}
			p.Set("status", "approved")
			p.Set("approver_username", proposalActor(e))
			p.Set("approved_at", proposalNow())
			p.Set("rejection_reason", "")
			if err := log("approved", "Approved by authority: "+body.Comment, "", ""); err != nil {
				return err
			}
			if err := proposalNotify(tx, p, p.GetString("created_by"), "Proposal Approved by Authority", "Ready for client dispatch."); err != nil {
				return err
			}
		case "reject":
			if sent || p.GetString("status") == "signed" {
				return e.BadRequestError("A sent or signed version cannot be rejected internally.", nil)
			}
			if strings.TrimSpace(body.Reason) == "" {
				return e.BadRequestError("A rejection reason is required.", nil)
			}
			p.Set("status", "rejected")
			p.Set("rejection_reason", strings.TrimSpace(body.Reason))
			if err := log("approval_rejected", "Rejected by authority: "+body.Reason, "", ""); err != nil {
				return err
			}
			if err := proposalNotify(tx, p, p.GetString("created_by"), "Proposal Revisions Requested", body.Reason); err != nil {
				return err
			}
		case "revise":
			if p.GetString("proposal_type") != "system_created" || p.GetString("status") == "signed" || !sent {
				return e.BadRequestError("Only a sent, unsigned system proposal can be revised.", nil)
			}
			first, err := proposalVersion(tx, p, 1)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			subject := p.GetString("subject")
			if first != nil {
				subject = first.GetString("subject")
			}
			subject = regexp.MustCompile(`(?i)^(\s*re:\s*)+`).ReplaceAllString(subject, "")
			number := p.GetInt("current_version") + 1
			v, err := proposalNew(tx, "proposal_versions")
			if err != nil {
				return err
			}
			v.Set("proposal", p.Id)
			v.Set("version_number", number)
			v.Set("subject", "Re: "+subject)
			names := strings.Fields(p.GetString("lead_name"))
			name := "there"
			if len(names) > 0 {
				name = names[0]
			}
			v.Set("body_html", fmt.Sprintf("<p>Hi %s,</p><p>Following our discussion, please find attached the revised proposal (version %d).</p><p>Happy to walk you through the changes. Let us know if you have any questions.</p><p>Regards,<br/>%s</p>", html.EscapeString(name), number, html.EscapeString(p.GetString("sender_name"))))
			v.Set("previous_status", p.GetString("status"))
			v.Set("created_by", proposalActor(e))
			if err := tx.Save(v); err != nil {
				return err
			}
			if err := log("revision_started", fmt.Sprintf("Revision v%d started — PDF unlocked for edits", number), p.GetString("status"), strconv.Itoa(number)); err != nil {
				return err
			}
			p.Set("current_version", number)
			p.Set("status", "draft")
			p.Set("approver_username", "")
			p.Set("approved_at", "")
			p.Set("rejection_reason", "")
		case "revise/cancel":
			if !revising {
				return e.BadRequestError("No revision in progress.", nil)
			}
			v, err := proposalVersion(tx, p, p.GetInt("current_version"))
			if err != nil {
				return proposalLookupError(e, err)
			}
			previous, err := proposalVersion(tx, p, p.GetInt("current_version")-1)
			if err != nil {
				return proposalLookupError(e, err)
			}
			if previous.GetString("sent_at") == "" {
				return e.BadRequestError("Previous version was not sent.", nil)
			}
			pdf, err := proposalCleanPDF(previous.GetString("pdf_data_json"), p.GetString("proposal_number"))
			if err != nil {
				return err
			}
			p.Set("pdf_data_json", pdf)
			data, err := proposalJSON(pdf)
			if err != nil {
				return err
			}
			// Restore the exact snapshot, including cleared signature/stamp values.
			p.Set("signature_url", data["signature_url"])
			p.Set("stamp_url", data["stamp_url"])
			status := v.GetString("previous_status")
			if status == "" {
				status = "sent"
			}
			p.Set("status", status)
			p.Set("approver_username", previous.GetString("approver_username"))
			p.Set("approved_at", previous.GetString("approved_at"))
			p.Set("rejection_reason", "")
			p.Set("current_version", p.GetInt("current_version")-1)
			if err := tx.Delete(v); err != nil {
				return err
			}
			if err := log("revision_discarded", "Revision discarded — restored last sent snapshot", "", strconv.Itoa(v.GetInt("version_number"))); err != nil {
				return err
			}
		case "submit-revision":
			if !revising || p.GetString("status") != "draft" {
				return e.BadRequestError("No drafted revision to submit.", nil)
			}
			if strings.TrimSpace(body.ChangeNote) == "" || strings.TrimSpace(body.BodyHTML) == "" || body.Deadline == nil {
				return e.BadRequestError("A change note, message, and future deadline are required.", nil)
			}
			deadline, err := proposalParseDate(*body.Deadline)
			if err != nil || !deadline.After(time.Now()) {
				return e.BadRequestError("The response deadline must be in the future.", err)
			}
			if err := proposalSchedule(*body.Deadline, proposalValue(body.Reminder)); err != nil {
				return err
			}
			if authority {
				return apis.NewApiError(http.StatusServiceUnavailable, proposalIntegrationError, nil)
			}
			v, err := proposalVersion(tx, p, p.GetInt("current_version"))
			if err != nil {
				return proposalLookupError(e, err)
			}
			v.Set("change_note", strings.TrimSpace(body.ChangeNote))
			v.Set("body_html", body.BodyHTML)
			if err := tx.Save(v); err != nil {
				return err
			}
			p.Set("deadline", *body.Deadline)
			p.Set("reminder_date", proposalValue(body.Reminder))
			p.Set("reminder_sent", false)
			p.Set("status", "pending_approval")
			if err := log("approval_requested", "Revision submitted for authority approval: "+body.ChangeNote, "", strconv.Itoa(p.GetInt("current_version"))); err != nil {
				return err
			}
			if err := proposalNotifyApprovers(tx, p); err != nil {
				return err
			}
		case "resubmit":
			if p.GetString("status") != "rejected" || sent {
				return e.BadRequestError("Only rejected, unsent proposals can be resubmitted.", nil)
			}
			if len(body.Uploads) > 0 {
				if err := proposalSaveUploads(e, p, body.Uploads); err != nil {
					return err
				}
			}
			p.Set("status", "pending_approval")
			p.Set("rejection_reason", "")
			p.Set("approver_username", "")
			p.Set("approved_at", "")
			if err := log("approval_requested", "Resubmitted for authority approval after revisions", "", ""); err != nil {
				return err
			}
			if err := proposalNotifyApprovers(tx, p); err != nil {
				return err
			}
		case "pdf-data":
			if sent || (p.GetString("proposal_type") == "manually_added" && p.GetString("sent_at") != "") {
				return apis.NewApiError(http.StatusConflict, "This version is already sent. Start a revision to edit it.", nil)
			}
			if err := proposalApplyPDF(tx, p, body); err != nil {
				return err
			}
		case "status", "responses":
			if action == "responses" {
				if strings.TrimSpace(body.Description) == "" {
					return e.BadRequestError("A client response is required.", nil)
				}
				if err := log("client_response", body.Description, "", ""); err != nil {
					return err
				}
				if body.Status == "" {
					break
				}
				if body.Status == "signed" {
					return e.BadRequestError("Use the status control to assign invoicing when marking Signed.", nil)
				}
			}
			old := p.GetString("status")
			if body.Status != old && revising {
				return e.BadRequestError("Send or discard the current revision before changing status.", nil)
			}
			if _, err := tx.FindFirstRecordByFilter("proposal_statuses", "slug = {:s}", dbx.Params{"s": body.Status}); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					return e.BadRequestError("Unknown proposal status.", nil)
				}
				return err
			}
			// Workflow and send audit cannot be bypassed via the generic status control.
			if body.Status != old && slices.Contains([]string{"approved", "pending_approval", "draft", "rejected", "sent"}, body.Status) {
				return e.BadRequestError("Use approval, rejection, revision, resubmission, or dispatch for workflow statuses.", nil)
			}
			kind, oldValue, newValue := "status_change", old, body.Status
			if body.Status == "signed" {
				assignee := strings.TrimSpace(body.AssignedAccountsUser)
				if assignee == "" {
					assignee = p.GetString("assigned_accounts_user")
				}
				if err := proposalResolveAssignee(tx, assignee); err != nil {
					return err
				}
				if old == body.Status && assignee == p.GetString("assigned_accounts_user") {
					return e.BadRequestError("No proposal changes.", nil)
				}
				if old == body.Status {
					kind, oldValue, newValue = "handover", p.GetString("assigned_accounts_user"), assignee
				}
				p.Set("assigned_accounts_user", assignee)
				if err := proposalNotify(tx, p, assignee, "Proposal Assigned for Invoicing", "You are handling invoicing for "+p.GetString("lead_name")); err != nil {
					return err
				}
			} else if old == body.Status {
				return e.BadRequestError("Proposal is already in that status.", nil)
			}
			p.Set("status", body.Status)
			if err := log(kind, "", oldValue, newValue); err != nil {
				return err
			}
		case "schedule":
			if (body.Deadline != nil && *body.Deadline == "") || (body.Reminder != nil && *body.Reminder == "") {
				return e.BadRequestError("Schedule dates must be valid timestamps.", nil)
			}
			end, reminder := p.GetString("deadline"), p.GetString("reminder_date")
			endChanged, reminderChanged := false, false
			equalDate := func(a, b string) bool {
				if a == b {
					return true
				}
				x, e1 := proposalParseDate(a)
				y, e2 := proposalParseDate(b)
				return e1 == nil && e2 == nil && x.Equal(y)
			}
			if body.Deadline != nil {
				endChanged = !equalDate(end, *body.Deadline)
				end = *body.Deadline
			}
			if body.Reminder != nil {
				reminderChanged = !equalDate(reminder, *body.Reminder)
				reminder = *body.Reminder
			}
			if !endChanged && !reminderChanged {
				return e.BadRequestError("No schedule changes detected.", nil)
			}
			if err := proposalSchedule(end, reminder); err != nil {
				return err
			}
			p.Set("deadline", end)
			p.Set("reminder_date", reminder)
			if reminderChanged {
				p.Set("reminder_sent", false)
			}
			if endChanged && p.GetString("status") == "expired" {
				t, err := proposalParseDate(end)
				if err != nil {
					return err
				}
				if t.After(time.Now()) {
					if revising {
						return e.BadRequestError("Discard or send the revision before reopening.", nil)
					}
					p.Set("status", "sent")
					if err := log("status_change", "Deadline extended — proposal re-opened", "expired", "sent"); err != nil {
						return err
					}
				}
			}
			if err := log("schedule_updated", fmt.Sprintf("Deadline: %s; reminder: %s", end, reminder), "", ""); err != nil {
				return err
			}
		case "handover":
			assignee := strings.TrimSpace(body.Assignee)
			if err := proposalResolveAssignee(tx, assignee); err != nil {
				return err
			}
			old := p.GetString("assigned_accounts_user")
			if old == "" {
				old = p.GetString("created_by")
			}
			if old == assignee {
				return e.BadRequestError("Proposal is already handled by this team member.", nil)
			}
			p.Set("assigned_accounts_user", assignee)
			if err := log("handover", "Proposal handed over", old, assignee); err != nil {
				return err
			}
			if err := proposalNotify(tx, p, assignee, "Proposal Handed Over to You", "You are now handling "+p.GetString("lead_name")); err != nil {
				return err
			}
		case "invoice":
			if proposalActor(e) != p.GetString("assigned_accounts_user") {
				if err := RequireAdminRole(e); err != nil {
					return err
				}
			}
			if p.GetString("status") != "signed" {
				return e.BadRequestError("Invoice can only be managed for a signed proposal.", nil)
			}
			order := []string{"pending", "generated", "sent", "completed"}
			old := p.GetString("invoice_status")
			if slices.Index(order, old) < 0 || slices.Index(order, body.Invoice) != slices.Index(order, old)+1 {
				return e.BadRequestError("Invoice must advance exactly one step: pending, generated, sent, completed.", nil)
			}
			p.Set("invoice_status", body.Invoice)
			if err := log("invoice_update", "", old, body.Invoice); err != nil {
				return err
			}
		case "project":
			if p.GetString("invoice_status") != "completed" {
				return e.BadRequestError("A project manager can only be assigned after the invoice is completed.", nil)
			}
			if err := proposalResolveAssignee(tx, body.ProjectManager); err != nil {
				return err
			}
			p.Set("project_manager", body.ProjectManager)
			p.Set("project_status", "kickoff")
			if err := log("project_assigned", "Project kickoff assigned to "+body.ProjectManager, "", body.ProjectManager); err != nil {
				return err
			}
			if err := proposalNotify(tx, p, body.ProjectManager, "Project Kickoff Assigned", "Project for "+p.GetString("lead_name")+" was assigned to you."); err != nil {
				return err
			}
		default:
			return e.BadRequestError("Unknown proposal action.", nil)
		}
		return tx.Save(p)
	})
	if err != nil {
		return err
	}
	return proposalRespond(e, p, http.StatusOK)
}

func proposalApplyPDF(app core.App, p *core.Record, body proposalInput) error {
	if body.PDFData != nil {
		data, err := proposalJSON(*body.PDFData)
		if err != nil {
			return apis.NewBadRequestError("pdf_data_json must be a JSON object.", err)
		}
		if p.GetString("sent_at") == "" {
			if typed, ok := data["proposal_number"].(string); ok && strings.TrimSpace(typed) != "" {
				number, err := proposalClaimNumber(app, typed, p.Id)
				if err != nil {
					return err
				}
				p.Set("proposal_number", number)
			}
		}
		clean, err := proposalCleanPDF(*body.PDFData, p.GetString("proposal_number"))
		if err != nil {
			return err
		}
		p.Set("pdf_data_json", clean)
	}
	if body.Signature != nil {
		p.Set("signature_url", *body.Signature)
	}
	if body.Stamp != nil {
		p.Set("stamp_url", *body.Stamp)
	}
	return nil
}

func proposalVersionChanges(app core.App, p, v *core.Record) ([]string, error) {
	changes := []string{}
	if raw := v.GetString("change_summary_json"); raw != "" {
		if err := json.Unmarshal([]byte(raw), &changes); err != nil {
			return nil, err
		}
		return changes, nil
	}
	if v.GetInt("version_number") < 2 || v.GetString("sent_at") != "" {
		return changes, nil
	}
	prev, err := proposalVersion(app, p, v.GetInt("version_number")-1)
	if errors.Is(err, sql.ErrNoRows) {
		return changes, nil
	}
	if err != nil {
		return nil, err
	}
	if prev.GetString("pdf_data_json") == "" {
		return changes, nil
	}
	old, err := proposalJSON(prev.GetString("pdf_data_json"))
	if err != nil {
		return nil, err
	}
	current, err := proposalJSON(p.GetString("pdf_data_json"))
	if err != nil {
		return nil, err
	}
	return proposalChanges(old, current), nil
}

func proposalChanges(old, current map[string]any) []string {
	object := func(v any) map[string]any {
		m, _ := v.(map[string]any)
		if m == nil {
			return map[string]any{}
		}
		return m
	}
	ctOld, ctNew := object(old["commercial_and_timeline"]), object(current["commercial_and_timeline"])
	symbol, _ := ctNew["currency_symbol"].(string)
	if symbol == "" {
		symbol = "₹"
	}
	money := func(v any) string {
		n, err := strconv.ParseFloat(fmt.Sprint(v), 64)
		if err != nil {
			return "—"
		}
		s := fmt.Sprintf("%.0f", n)
		for i := len(s) - 3; i > 0 && s[i-1] != '-'; i -= 3 {
			s = s[:i] + "," + s[i:]
		}
		return symbol + " " + s
	}
	number := func(v any) any {
		n, err := strconv.ParseFloat(fmt.Sprint(v), 64)
		if err != nil {
			return nil
		}
		return n
	}
	changes := []string{}
	for _, section := range []struct{ key, label string }{{"one_time_pricing", "One-time"}, {"monthly_pricing", "Monthly"}} {
		a, b := object(ctOld[section.key]), object(ctNew[section.key])
		if !reflect.DeepEqual(number(a["total_payable"]), number(b["total_payable"])) {
			changes = append(changes, section.label+" total: "+money(a["total_payable"])+" → "+money(b["total_payable"]))
		}
		lines := func(v any) map[string]any {
			result := map[string]any{}
			rows, _ := v.([]any)
			for _, row := range rows {
				if m, ok := row.(map[string]any); ok {
					name, _ := m["item"].(string)
					result[strings.TrimSpace(name)] = m["total"]
				}
			}
			return result
		}
		la, lb := lines(a["items"]), lines(b["items"])
		keys := func(m map[string]any) []string {
			k := []string{}
			for s := range m {
				k = append(k, s)
			}
			slices.Sort(k)
			return k
		}
		for _, name := range keys(lb) {
			if _, ok := la[name]; !ok {
				changes = append(changes, "Added "+strings.ToLower(section.label)+" item: "+name+" ("+money(lb[name])+")")
			}
		}
		for _, name := range keys(la) {
			if _, ok := lb[name]; !ok {
				changes = append(changes, "Removed "+strings.ToLower(section.label)+" item: "+name)
			}
		}
		for _, name := range keys(la) {
			if value, ok := lb[name]; ok && !reflect.DeepEqual(number(la[name]), number(value)) {
				changes = append(changes, name+": "+money(la[name])+" → "+money(value))
			}
		}
	}
	duration := func(v any) string {
		s, _ := v.(string)
		if s == "" {
			return "—"
		}
		return s
	}
	if duration(ctOld["project_duration"]) != duration(ctNew["project_duration"]) {
		changes = append(changes, "Project duration: "+duration(ctOld["project_duration"])+" → "+duration(ctNew["project_duration"]))
	}
	categories := func(m map[string]any) []string {
		items, _ := object(m["scope_of_work"])["primary_deliverables"].([]any)
		result := []string{}
		for _, item := range items {
			if row, ok := item.(map[string]any); ok {
				name, _ := row["category"].(string)
				result = append(result, strings.TrimSpace(name))
			}
		}
		slices.Sort(result)
		return slices.Compact(result)
	}
	a, b := categories(old), categories(current)
	for _, name := range b {
		if !slices.Contains(a, name) {
			changes = append(changes, "Added deliverable: "+name)
		}
	}
	for _, name := range a {
		if !slices.Contains(b, name) {
			changes = append(changes, "Removed deliverable: "+name)
		}
	}
	if len(changes) == 0 {
		strip := func(m map[string]any) map[string]any {
			result := map[string]any{}
			for key, value := range m {
				if !slices.Contains([]string{"version_label", "signature_url", "signatureUrl", "stamp_url", "stampUrl", "pdfFileUrl", "proposal_number"}, key) {
					result[key] = value
				}
			}
			return result
		}
		if !reflect.DeepEqual(strip(old), strip(current)) {
			changes = append(changes, "Scope wording or terms updated")
		}
	}
	return changes
}

type proposalUpload struct {
	Name        string
	Content     []byte
	ContentType string
}

func proposalOpenStorage(ctx context.Context) (*filesystem.System, error) {
	if os.Getenv("S3_BUCKET") == "" {
		return nil, apis.NewApiError(http.StatusServiceUnavailable, "Proposal storage requires S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY and optional S3_ENDPOINT_URL/S3_FORCE_PATH_STYLE.", nil)
	}
	forcePath := false
	if raw := os.Getenv("S3_FORCE_PATH_STYLE"); raw != "" {
		value, err := strconv.ParseBool(raw)
		if err != nil {
			return nil, fmt.Errorf("invalid S3_FORCE_PATH_STYLE: %w", err)
		}
		forcePath = value
	}
	store, err := filesystem.NewS3(os.Getenv("S3_BUCKET"), os.Getenv("S3_REGION"), os.Getenv("S3_ENDPOINT_URL"), os.Getenv("S3_ACCESS_KEY_ID"), os.Getenv("S3_SECRET_ACCESS_KEY"), forcePath)
	if err != nil {
		return nil, fmt.Errorf("open proposal S3 storage: %w", err)
	}
	store.SetContext(ctx)
	return store, nil
}

func proposalFolder(p *core.Record) string {
	if path := p.GetString("storage_path"); path != "" {
		return path
	}
	id := p.Id
	if slug := p.GetString("folder_slug"); slug != "" {
		id += "-" + slug
	}
	return "scoutr/proposals/" + id
}

func proposalSafeFilename(name string) bool {
	return name != "" && name != "." && name != ".." && !strings.ContainsAny(name, "/\\\x00\r\n")
}

func proposalAttachmentNames(store *filesystem.System, p *core.Record) ([]string, error) {
	prefix := proposalFolder(p) + "/attachments/"
	objects, err := store.List(prefix)
	if err != nil {
		return nil, fmt.Errorf("list proposal S3 attachments: %w", err)
	}
	names := []string{}
	for _, object := range objects {
		name := strings.TrimPrefix(object.Key, prefix)
		if proposalSafeFilename(name) {
			names = append(names, name)
		}
	}
	slices.Sort(names)
	return names, nil
}

func proposalSaveUploads(e *core.RequestEvent, p *core.Record, uploads []proposalUpload) error {
	store, err := proposalOpenStorage(e.Request.Context())
	if err != nil {
		return err
	}
	defer store.Close()
	// Upload all new objects before removing replaced files, so a failed upload
	// does not first discard every previously saved document.
	for _, file := range uploads {
		writer, err := store.NewWriter(proposalFolder(p)+"/attachments/"+file.Name, &blob.WriterOptions{ContentType: file.ContentType})
		if err != nil {
			return e.InternalServerError("Could not open S3 attachment upload.", err)
		}
		_, writeErr := writer.Write(file.Content)
		closeErr := writer.Close()
		if writeErr != nil {
			return e.InternalServerError("Could not upload S3 attachment.", writeErr)
		}
		if closeErr != nil {
			return e.InternalServerError("Could not finish S3 attachment upload.", closeErr)
		}
	}
	names, err := proposalAttachmentNames(store, p)
	if err != nil {
		return e.InternalServerError("Could not list S3 attachments after upload.", err)
	}
	for _, name := range names {
		if !slices.ContainsFunc(uploads, func(f proposalUpload) bool { return f.Name == name }) {
			if err := store.Delete(proposalFolder(p) + "/attachments/" + name); err != nil {
				return e.InternalServerError("Could not replace old S3 attachment.", err)
			}
		}
	}
	return nil
}

func proposalAttachments(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	p, err := proposalFind(e.App, "proposals", e.Request.PathValue("id"))
	if err != nil {
		return proposalLookupError(e, err)
	}
	name := e.Request.PathValue("filename")
	if e.Request.Method == http.MethodPost {
		var body proposalInput
		if err := proposalBind(e, &body); err != nil {
			return err
		}
		if len(body.Uploads) == 0 {
			return e.BadRequestError("At least one attachment is required.", nil)
		}
		if err := proposalSaveUploads(e, p, body.Uploads); err != nil {
			return err
		}
		if err := proposalLog(e.App, p, proposalActor(e), "created", "Proposal attachments replaced", "", ""); err != nil {
			return e.InternalServerError("Attachment saved but activity could not be recorded.", err)
		}
		return proposalRespond(e, p, http.StatusOK)
	}
	if !proposalSafeFilename(name) {
		return e.BadRequestError("Invalid attachment filename.", nil)
	}
	store, err := proposalOpenStorage(e.Request.Context())
	if err != nil {
		return err
	}
	defer store.Close()
	key := proposalFolder(p) + "/attachments/" + name
	exists, err := store.Exists(key)
	if err != nil {
		return e.InternalServerError("Could not locate S3 attachment.", err)
	}
	if !exists {
		return e.NotFoundError("Attachment not found.", nil)
	}
	if e.Request.Method == http.MethodDelete {
		if err := store.Delete(key); err != nil {
			return e.InternalServerError("Could not delete S3 attachment.", err)
		}
		if err := proposalLog(e.App, p, proposalActor(e), "status_change", "Removed attachment file: "+name, "", ""); err != nil {
			return e.InternalServerError("Attachment deleted but activity could not be recorded.", err)
		}
		return proposalRespond(e, p, http.StatusOK)
	}
	return store.Serve(e.Response, e.Request, key, name)
}

func proposalStoredVersionPDF(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	p, err := proposalFind(e.App, "proposals", e.Request.PathValue("id"))
	if err != nil {
		return proposalLookupError(e, err)
	}
	n, err := strconv.Atoi(e.Request.PathValue("number"))
	if err != nil || n < 1 {
		return e.BadRequestError("Invalid version number.", err)
	}
	v, err := proposalVersion(e.App, p, n)
	if err != nil {
		return proposalLookupError(e, err)
	}
	if v.GetString("sent_at") == "" {
		return e.NotFoundError("This version has not been sent.", nil)
	}
	filename := v.GetString("pdf_filename")
	if filename == "" {
		return apis.NewApiError(http.StatusServiceUnavailable, "This sent version has no stored PDF filename; frozen-version PDF regeneration is not supported.", nil)
	}
	if !proposalSafeFilename(filename) {
		return e.InternalServerError("Invalid stored version PDF filename.", nil)
	}
	store, err := proposalOpenStorage(e.Request.Context())
	if err != nil {
		return err
	}
	defer store.Close()
	key := fmt.Sprintf("%s/versions/v%d/%s", proposalFolder(p), n, filename)
	exists, err := store.Exists(key)
	if err != nil {
		return e.InternalServerError("Could not locate stored version PDF.", err)
	}
	if !exists {
		return apis.NewApiError(http.StatusServiceUnavailable, "This sent PDF is absent from S3; frozen-version PDF regeneration is not supported.", nil)
	}
	return store.Serve(e.Response, e.Request, key, filename)
}

func proposalDownloadPDF(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	p, err := proposalFind(e.App, "proposals", e.Request.PathValue("id"))
	if err != nil {
		return proposalLookupError(e, err)
	}
	version := p.GetInt("current_version")
	if version < 1 {
		return e.NotFoundError("This proposal has no PDF version.", nil)
	}
	e.Request.SetPathValue("number", strconv.Itoa(version))
	return proposalStoredVersionPDF(e)
}

type proposalGmailPart struct {
	MIME     string `json:"mimeType"`
	Filename string `json:"filename"`
	Headers  []struct {
		Name  string `json:"name"`
		Value string `json:"value"`
	} `json:"headers"`
	Body struct {
		AttachmentID string `json:"attachmentId"`
		Size         int    `json:"size"`
		Data         string `json:"data"`
	} `json:"body"`
	Parts []proposalGmailPart `json:"parts"`
}

type proposalGmailMessage struct {
	ID      string            `json:"id"`
	Payload proposalGmailPart `json:"payload"`
}

type proposalThreadAttachment struct {
	Filename string `json:"filename"`
	ID       string `json:"attachment_id"`
	MIME     string `json:"mime_type"`
	Size     int    `json:"size"`
}

type proposalThreadMessage struct {
	ID          string                     `json:"gmail_id"`
	Sender      string                     `json:"sender"`
	To          string                     `json:"to"`
	CC          string                     `json:"cc"`
	Subject     string                     `json:"subject"`
	Date        string                     `json:"date"`
	HTML        string                     `json:"body_html"`
	Text        string                     `json:"body_text"`
	Outbound    bool                       `json:"is_outbound"`
	Attachments []proposalThreadAttachment `json:"attachments"`
}

var proposalHTTPClient = &http.Client{Timeout: 20 * time.Second}

func proposalGmailToken(e *core.RequestEvent, p *core.Record) (string, error) {
	var sender *core.Record
	var err error
	if id := p.GetString("sender_account"); id != "" {
		sender, err = e.App.FindRecordById("sender_accounts", id)
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	if sender == nil {
		sender, err = e.App.FindFirstRecordByFilter("sender_accounts", "is_default = true")
		if err != nil {
			return "", e.BadRequestError("No sender account available to read this thread.", err)
		}
	}
	clientID, secret := os.Getenv("GMAIL_CLIENT_ID"), os.Getenv("GMAIL_CLIENT_SECRET")
	if clientID == "" {
		clientID = sender.GetString("gmail_client_id")
	}
	if secret == "" {
		secret = sender.GetString("gmail_client_secret")
	}
	refresh := sender.GetString("gmail_refresh_token")
	if clientID == "" || secret == "" || refresh == "" {
		return "", apis.NewApiError(http.StatusServiceUnavailable, "Sender Gmail OAuth credentials are missing; reconnect the account with Gmail read access.", nil)
	}
	form := url.Values{"client_id": {clientID}, "client_secret": {secret}, "refresh_token": {refresh}, "grant_type": {"refresh_token"}}
	req, err := http.NewRequestWithContext(e.Request.Context(), http.MethodPost, "https://oauth2.googleapis.com/token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := proposalHTTPClient.Do(req)
	if err != nil {
		return "", e.InternalServerError("Gmail token exchange failed.", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", apis.NewApiError(http.StatusBadGateway, "Gmail token exchange failed; reconnect the sender account.", nil)
	}
	var token struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1024*1024)).Decode(&token); err != nil {
		return "", e.InternalServerError("Invalid Gmail token response.", err)
	}
	if token.AccessToken == "" {
		return "", apis.NewApiError(http.StatusBadGateway, "Gmail returned no access token.", nil)
	}
	return token.AccessToken, nil
}

func proposalGmailGet(ctx context.Context, token, path string, target any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://gmail.googleapis.com/gmail/v1/users/me/"+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := proposalHTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("Gmail request failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return apis.NewApiError(http.StatusBadGateway, fmt.Sprintf("Gmail thread request returned HTTP %d.", resp.StatusCode), nil)
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 40*1024*1024)).Decode(target); err != nil {
		return fmt.Errorf("decode Gmail response: %w", err)
	}
	return nil
}

func proposalParseGmail(raw proposalGmailMessage, senderEmail string) (proposalThreadMessage, error) {
	m := proposalThreadMessage{ID: raw.ID, Attachments: []proposalThreadAttachment{}}
	for _, header := range raw.Payload.Headers {
		switch strings.ToLower(header.Name) {
		case "from":
			m.Sender = header.Value
		case "to":
			m.To = header.Value
		case "cc":
			m.CC = header.Value
		case "subject":
			m.Subject = header.Value
		case "date":
			m.Date = header.Value
		}
	}
	if address, err := mail.ParseAddress(m.Sender); err == nil {
		m.Outbound = strings.EqualFold(address.Address, senderEmail)
	}
	var walk func(proposalGmailPart) error
	walk = func(part proposalGmailPart) error {
		if part.Filename != "" && part.Body.AttachmentID != "" {
			m.Attachments = append(m.Attachments, proposalThreadAttachment{part.Filename, part.Body.AttachmentID, part.MIME, part.Body.Size})
		} else if part.Body.Data != "" && (part.MIME == "text/html" || part.MIME == "text/plain") {
			decoded, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(part.Body.Data, "="))
			if err != nil {
				return fmt.Errorf("decode Gmail message body: %w", err)
			}
			if part.MIME == "text/html" && m.HTML == "" {
				m.HTML = strings.ToValidUTF8(string(decoded), "�")
			}
			if part.MIME == "text/plain" && m.Text == "" {
				m.Text = strings.ToValidUTF8(string(decoded), "�")
			}
		}
		for _, child := range part.Parts {
			if err := walk(child); err != nil {
				return err
			}
		}
		return nil
	}
	return m, walk(raw.Payload)
}

func proposalFetchThread(e *core.RequestEvent, p *core.Record) ([]proposalThreadMessage, string, error) {
	messages := []proposalThreadMessage{}
	if p.GetString("gmail_thread_id") == "" {
		return messages, "", nil
	}
	token, err := proposalGmailToken(e, p)
	if err != nil {
		return nil, "", err
	}
	var thread struct {
		Messages []proposalGmailMessage `json:"messages"`
	}
	if err := proposalGmailGet(e.Request.Context(), token, "threads/"+url.PathEscape(p.GetString("gmail_thread_id"))+"?format=full", &thread); err != nil {
		return nil, "", err
	}
	for _, raw := range thread.Messages {
		m, err := proposalParseGmail(raw, p.GetString("sender_email"))
		if err != nil {
			return nil, "", err
		}
		messages = append(messages, m)
	}
	return messages, token, nil
}

func proposalThread(e *core.RequestEvent) error {
	if err := proposalAccess(e); err != nil {
		return err
	}
	p, err := proposalFind(e.App, "proposals", e.Request.PathValue("id"))
	if err != nil {
		return proposalLookupError(e, err)
	}
	messages, token, err := proposalFetchThread(e, p)
	if err != nil {
		return err
	}
	if e.Request.PathValue("attachment") == "" {
		return e.JSON(http.StatusOK, messages)
	}
	// Verify ownership against this proposal's thread before fetching Gmail data.
	for _, message := range messages {
		if message.ID != e.Request.PathValue("message") {
			continue
		}
		for _, attachment := range message.Attachments {
			if attachment.ID != e.Request.PathValue("attachment") {
				continue
			}
			var body struct {
				Data string `json:"data"`
			}
			path := "messages/" + url.PathEscape(message.ID) + "/attachments/" + url.PathEscape(attachment.ID)
			if err := proposalGmailGet(e.Request.Context(), token, path, &body); err != nil {
				return err
			}
			data, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(body.Data, "="))
			if err != nil {
				return e.InternalServerError("Invalid Gmail attachment encoding.", err)
			}
			e.Response.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": attachment.Filename}))
			return e.Blob(http.StatusOK, attachment.MIME, data)
		}
	}
	return e.NotFoundError("Attachment does not belong to this proposal thread.", nil)
}

func proposalSyncReplies(e *core.RequestEvent, p *core.Record) error {
	if p.GetString("gmail_thread_id") == "" {
		return nil
	}
	messages, _, err := proposalFetchThread(e, p)
	if err != nil {
		return err
	}
	return e.App.RunInTransaction(func(tx core.App) error {
		rows, err := proposalChildren(tx, "proposal_activities", p, "")
		if err != nil {
			return err
		}
		logged := map[string]bool{}
		for _, r := range rows {
			if r.GetString("type") == "client_response" {
				logged[r.GetString("new_value")] = true
			}
		}
		for _, m := range messages {
			if m.Outbound || m.ID == "" || logged[m.ID] {
				continue
			}
			text := m.Text
			if text == "" {
				text = m.HTML
			}
			snippet := []rune(strings.Join(strings.Fields(text), " "))
			if len(snippet) > 200 {
				snippet = append(snippet[:197], '.', '.', '.')
			}
			description := "Reply received from " + m.Sender
			if len(snippet) > 0 {
				description += "\n\nPreview: " + string(snippet)
			}
			r, err := proposalNew(tx, "proposal_activities")
			if err != nil {
				return err
			}
			r.Set("proposal", p.Id)
			r.Set("type", "client_response")
			r.Set("description", description)
			r.Set("new_value", m.ID)
			if m.Date != "" {
				date, err := mail.ParseDate(m.Date)
				if err != nil {
					return fmt.Errorf("invalid Gmail reply date: %w", err)
				}
				created, err := types.ParseDateTime(date.UTC())
				if err != nil {
					return err
				}
				// Autodate fields ignore Set; SetRaw preserves the original reply time.
				r.SetRaw("created", created)
			}
			if err := tx.Save(r); err != nil {
				return err
			}
			logged[m.ID] = true
		}
		return nil
	})
}
