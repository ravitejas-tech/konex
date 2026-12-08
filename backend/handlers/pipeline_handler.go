package handlers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// RegisterPipelineRoutes exposes the legacy pipeline API shape over PocketBase
// deals, deal_stages, deal_tasks, and deal_activities records.
func RegisterPipelineRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		group := e.Router.Group("/api/pipeline")
		group.Bind(apis.RequireAuth("users")).BindFunc(requirePipelineModule)
		group.GET("/", listPipelineDeals)
		group.GET("", listPipelineDeals)
		group.POST("/", createPipelineDeal)
		group.POST("", createPipelineDeal)
		group.GET("/stages", listPipelineStages)
		group.POST("/stages", createPipelineStage)
		// A separate prefix avoids ServeMux ambiguity with /{id}/stage and /{id}/close.
		stageGroup := e.Router.Group("/api/pipeline-stages")
		stageGroup.Bind(apis.RequireAuth("users")).BindFunc(requirePipelineModule)
		stageGroup.PATCH("/{id}", updatePipelineStage)
		group.DELETE("/stages/{id}", deletePipelineStage)
		group.GET("/lead-matches", findPipelineLeadMatches)
		group.GET("/{id}", getPipelineDeal)
		group.PATCH("/{id}", updatePipelineDeal)
		group.DELETE("/{id}", deletePipelineDeal)
		group.PATCH("/{id}/stage", movePipelineDeal)
		group.PATCH("/{id}/close", closePipelineDeal)
		group.GET("/{id}/activities", listPipelineActivities)
		group.POST("/{id}/notes", addPipelineNote)
		group.GET("/{id}/tasks", listPipelineTasks)
		group.POST("/{id}/tasks", createPipelineTask)
		group.PATCH("/{id}/tasks/{taskId}", updatePipelineTask)
		group.DELETE("/{id}/tasks/{taskId}", deletePipelineTask)
		return e.Next()
	})
}

func requirePipelineModule(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "pipeline"); err != nil {
		return err
	}
	return e.Next()
}

type pipelineDealInput map[string]any

type pipelineStageInput struct {
	Name           string `json:"name"`
	Slug           string `json:"slug"`
	WinProbability *int   `json:"win_probability"`
	Color          string `json:"color"`
}

type pipelineStageUpdate struct {
	Name           *string `json:"name"`
	WinProbability *int    `json:"win_probability"`
	Color          *string `json:"color"`
}

type pipelineStageMoveInput struct {
	Stage string `json:"stage"`
}

type pipelineCloseInput struct {
	Status     string `json:"status"`
	LossReason string `json:"loss_reason"`
	LossNotes  string `json:"loss_notes"`
}

type pipelineTaskInput struct {
	Title      string  `json:"title"`
	DueDate    *string `json:"due_date"`
	IsDone     *bool   `json:"is_done"`
	AssignedTo *string `json:"assigned_to"`
}

func pipelineNotFound(e *core.RequestEvent, what string, err error) error {
	if err == nil || errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError(what+" not found.", err)
	}
	return e.InternalServerError("Failed to find "+strings.ToLower(what)+".", err)
}

func findPipelineRecord(app core.App, collection, id string) (*core.Record, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, sql.ErrNoRows
	}
	return app.FindRecordById(collection, id)
}

func pipelineRecordID(record *core.Record) string {
	if record == nil {
		return ""
	}
	return record.Id
}

func newPipelineRecord(app core.App, collection string) (*core.Record, error) {
	collectionRecord, err := app.FindCollectionByNameOrId(collection)
	if err != nil {
		return nil, fmt.Errorf("find %s collection: %w", collection, err)
	}
	return core.NewRecord(collectionRecord), nil
}

func pipelineUsername(e *core.RequestEvent) string {
	if e.Auth == nil {
		return ""
	}
	if username := e.Auth.GetString("username"); username != "" {
		return username
	}
	return e.Auth.Id
}

func pipelineString(value any) string {
	if value == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprint(value))
}

func pipelineDate(value any) any {
	if value == nil {
		return nil
	}
	text := pipelineString(value)
	if text == "" {
		return nil
	}
	return text
}

func pipelineOutputFields(record *core.Record, fields ...string) map[string]any {
	result := make(map[string]any, len(fields)+2)
	result["id"] = pipelineRecordID(record)
	result["record_id"] = record.Id
	for _, field := range fields {
		value := record.Get(field)
		if value == nil {
			result[field] = nil
			continue
		}
		if text, ok := value.(string); ok && text == "" {
			result[field] = nil
			continue
		}
		result[field] = value
	}
	return result
}

var pipelineDealFields = []string{
	"title", "company", "contact_name", "contact_email", "contact_phone", "stage", "amount", "currency",
	"mrr", "win_probability", "source", "health", "priority", "tags", "expected_close_date", "closed_at",
	"loss_reason", "loss_notes", "owner", "created_by", "created", "updated", "industry", "client_type",
	"competitors", "deployment_target", "project_start_date", "subscription_start_date", "subscription_end_date",
	"address", "address2", "city", "state", "postal_code", "country",
}

func pipelineDealOutput(app core.App, record *core.Record, includeProposal bool) map[string]any {
	result := pipelineOutputFields(record, pipelineDealFields...)
	result["currency"] = record.GetString("currency")
	if result["currency"] == "" || result["currency"] == nil {
		result["currency"] = "INR"
	}
	result["owner"] = record.GetString("owner")
	result["created_by"] = record.GetString("created_by")

	if leadID := record.GetString("lead"); leadID != "" {
		result["lead_id"] = leadID
	} else {
		result["lead_id"] = nil
	}

	nextTask, err := nextPipelineTask(app, record.Id)
	if err == nil && nextTask != nil {
		result["next_task_title"] = nextTask.GetString("title")
		result["next_task_due"] = nextTask.Get("due_date")
	} else {
		result["next_task_title"] = nil
		result["next_task_due"] = nil
	}
	if includeProposal {
		result["proposal"] = pipelineProposalSummary(app, record)
	}
	return result
}

func pipelineActivityOutput(record *core.Record) map[string]any {
	result := pipelineOutputFields(record, "type", "actor", "description", "old_value", "new_value", "created")
	result["deal_id"] = record.GetString("deal")
	return result
}

func pipelineTaskOutput(app core.App, record *core.Record) map[string]any {
	result := pipelineOutputFields(record, "title", "due_date", "is_done", "assigned_to", "created_by", "created")
	dealID := record.GetString("deal")
	if deal, err := app.FindRecordById("deals", dealID); err == nil {
		result["deal_id"] = pipelineRecordID(deal)
	} else {
		result["deal_id"] = nil
	}
	return result
}

func pipelineStageOutput(record *core.Record) map[string]any {
	return pipelineOutputFields(record, "name", "slug", "sort_order", "is_system", "win_probability", "color")
}

func pipelineLogActivity(app core.App, deal *core.Record, activityType, actor, description, oldValue, newValue string) error {
	activity, err := newPipelineRecord(app, "deal_activities")
	if err != nil {
		return err
	}
	activity.Set("deal", deal.Id)
	activity.Set("type", activityType)
	activity.Set("actor", actor)
	activity.Set("description", description)
	activity.Set("old_value", oldValue)
	activity.Set("new_value", newValue)
	return app.Save(activity)
}

func pipelineFindTasks(app core.App, dealID string) ([]*core.Record, error) {
	records, err := app.FindRecordsByFilter("deal_tasks", "deal = {:deal}", "due_date", 0, 0, dbx.Params{"deal": dealID})
	if err != nil {
		return nil, err
	}
	sort.SliceStable(records, func(i, j int) bool {
		a, b := records[i].GetString("due_date"), records[j].GetString("due_date")
		if a == "" {
			return false
		}
		if b == "" {
			return true
		}
		return a < b
	})
	return records, nil
}

func nextPipelineTask(app core.App, dealID string) (*core.Record, error) {
	tasks, err := pipelineFindTasks(app, dealID)
	if err != nil {
		return nil, err
	}
	for _, task := range tasks {
		if !task.GetBool("is_done") && task.GetString("due_date") != "" {
			return task, nil
		}
	}
	for _, task := range tasks {
		if task.GetString("due_date") != "" {
			return task, nil
		}
	}
	return nil, nil
}

func pipelineProposalSummary(app core.App, deal *core.Record) any {
	params := dbx.Params{"deal": deal.Id}
	proposals, err := app.FindRecordsByFilter(
		"proposals",
		"deal = {:deal}",
		"-sent_at,-updated,-created",
		1,
		0,
		params,
	)
	if err != nil || len(proposals) == 0 {
		return nil
	}
	proposal := proposals[0]
	versionCount, _ := app.CountRecords("proposal_versions", dbx.NewExp("proposal = {:proposal}", dbx.Params{"proposal": proposal.Id}))
	savedAttachments := []string{}
	if raw := proposal.GetString("saved_attachments"); raw != "" {
		if err := json.Unmarshal([]byte(raw), &savedAttachments); err != nil {
			for _, item := range strings.Split(raw, ",") {
				if item = strings.TrimSpace(item); item != "" {
					savedAttachments = append(savedAttachments, item)
				}
			}
		}
	}
	if len(savedAttachments) == 0 {
		versions, _ := app.FindRecordsByFilter(
			"proposal_versions", "proposal = {:proposal}", "-version_number", 1, 0,
			dbx.Params{"proposal": proposal.Id},
		)
		if len(versions) > 0 {
			_ = json.Unmarshal([]byte(versions[0].GetString("attachment_names")), &savedAttachments)
		}
	}
	summary := map[string]any{
		"id": pipelineRecordID(proposal), "proposal_number": proposal.GetString("proposal_number"),
		"proposal_type": proposal.GetString("proposal_type"), "status": proposal.GetString("status"),
		"sent_at": proposal.Get("sent_at"), "version_count": versionCount,
		"current_version": proposal.Get("current_version"), "status_label": pipelineStatusLabel(proposal.GetString("status")),
		"saved_attachments": savedAttachments,
	}
	if data := proposal.GetString("pdf_data_json"); data != "" {
		var document map[string]any
		if json.Unmarshal([]byte(data), &document) == nil {
			if commercial, ok := document["commercial_and_timeline"].(map[string]any); ok {
				if oneTime, ok := commercial["one_time_pricing"].(map[string]any); ok {
					summary["one_time_total"] = oneTime["total_payable"]
				}
				if subscription, ok := commercial["monthly_pricing"].(map[string]any); ok {
					summary["subscription_total"] = subscription["total_payable"]
				}
			}
		}
	}
	return summary
}

func pipelineStatusLabel(status string) string {
	words := strings.Fields(strings.ReplaceAll(status, "_", " "))
	for i, word := range words {
		if len(word) > 0 {
			words[i] = strings.ToUpper(word[:1]) + word[1:]
		}
	}
	return strings.Join(words, " ")
}

func listPipelineStages(e *core.RequestEvent) error {
	records, err := e.App.FindRecordsByFilter("deal_stages", "", "sort_order,name", 0, 0)
	if err != nil {
		return e.InternalServerError("Failed to load deal stages.", err)
	}
	result := make([]map[string]any, 0, len(records))
	for _, record := range records {
		result = append(result, pipelineStageOutput(record))
	}
	return e.JSON(http.StatusOK, result)
}

func createPipelineStage(e *core.RequestEvent) error {
	if err := RequireAdminRole(e); err != nil {
		return err
	}
	var input pipelineStageInput
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid deal stage.", err)
	}
	if strings.TrimSpace(input.Name) == "" {
		return e.BadRequestError("Stage name is required.", nil)
	}
	if input.Slug == "" {
		input.Slug = strings.ReplaceAll(strings.ToLower(strings.TrimSpace(input.Name)), " ", "_")
	}
	if _, err := e.App.FindFirstRecordByFilter("deal_stages", "slug = {:slug}", dbx.Params{"slug": input.Slug}); err == nil {
		return e.BadRequestError("Stage slug already exists.", nil)
	} else if !errors.Is(err, sql.ErrNoRows) {
		return e.InternalServerError("Could not validate deal stage slug.", err)
	}
	stage, err := newPipelineRecord(e.App, "deal_stages")
	if err != nil {
		return e.InternalServerError("Could not create deal stage.", err)
	}
	stages, err := e.App.FindRecordsByFilter("deal_stages", "", "sort_order", 0, 0)
	if err != nil {
		return e.InternalServerError("Could not create deal stage.", err)
	}
	stage.Set("name", strings.TrimSpace(input.Name))
	stage.Set("slug", input.Slug)
	stage.Set("sort_order", len(stages))
	stage.Set("is_system", false)
	if input.WinProbability != nil {
		stage.Set("win_probability", *input.WinProbability)
	} else {
		stage.Set("win_probability", 10)
	}
	stage.Set("color", input.Color)
	if err := e.App.Save(stage); err != nil {
		return e.InternalServerError("Could not create deal stage.", err)
	}
	return e.JSON(http.StatusOK, pipelineStageOutput(stage))
}

func updatePipelineStage(e *core.RequestEvent) error {
	if err := RequireAdminRole(e); err != nil {
		return err
	}
	stage, err := findPipelineRecord(e.App, "deal_stages", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Stage", err)
	}
	var input pipelineStageUpdate
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid deal stage.", err)
	}
	if input.Name != nil {
		stage.Set("name", strings.TrimSpace(*input.Name))
	}
	if input.WinProbability != nil {
		stage.Set("win_probability", *input.WinProbability)
	}
	if input.Color != nil {
		stage.Set("color", *input.Color)
	}
	if err := e.App.Save(stage); err != nil {
		return e.InternalServerError("Could not update deal stage.", err)
	}
	return e.JSON(http.StatusOK, pipelineStageOutput(stage))
}

func deletePipelineStage(e *core.RequestEvent) error {
	if err := RequireAdminRole(e); err != nil {
		return err
	}
	stage, err := findPipelineRecord(e.App, "deal_stages", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Stage", err)
	}
	if stage.GetBool("is_system") {
		return e.BadRequestError("Cannot delete system stage.", nil)
	}
	fallback, err := e.App.FindFirstRecordByFilter("deal_stages", "slug = 'lead'")
	if err != nil {
		return e.BadRequestError("Fallback 'lead' stage does not exist. Cannot delete stage.", err)
	}
	deals, err := e.App.FindRecordsByFilter("deals", "stage = {:stage}", "", 0, 0, dbx.Params{"stage": stage.GetString("slug")})
	if err != nil {
		return e.InternalServerError("Could not move deals to fallback stage.", err)
	}
	for _, deal := range deals {
		deal.Set("stage", fallback.GetString("slug"))
		if err := e.App.Save(deal); err != nil {
			return e.InternalServerError("Could not move deals to fallback stage.", err)
		}
	}
	if err := e.App.Delete(stage); err != nil {
		return e.InternalServerError("Could not delete deal stage.", err)
	}
	return e.NoContent(http.StatusNoContent)
}

func listPipelineDeals(e *core.RequestEvent) error {
	page, limit := 1, 50
	if raw := e.Request.URL.Query().Get("page"); raw != "" {
		page, _ = strconv.Atoi(raw)
	}
	if raw := e.Request.URL.Query().Get("limit"); raw != "" {
		limit, _ = strconv.Atoi(raw)
	}
	if raw := e.Request.URL.Query().Get("per_page"); raw != "" {
		limit, _ = strconv.Atoi(raw)
	}
	if page < 1 {
		page = 1
	}
	if limit < 1 {
		limit = 50
	}
	if limit > 500 {
		limit = 500
	}

	clauses := []string{}
	params := dbx.Params{}
	if search := strings.TrimSpace(e.Request.URL.Query().Get("search")); search != "" {
		clauses = append(clauses, "(lower(title) LIKE {:search} OR lower(company) LIKE {:search} OR lower(contact_name) LIKE {:search})")
		params["search"] = "%" + strings.ToLower(search) + "%"
	}
	if owner := strings.TrimSpace(e.Request.URL.Query().Get("owner")); owner != "" {
		clauses = append(clauses, "owner = {:owner}")
		params["owner"] = owner
	}
	if stage := strings.TrimSpace(e.Request.URL.Query().Get("stage")); stage != "" {
		clauses = append(clauses, "stage = {:stage}")
		params["stage"] = stage
	}
	filter := strings.Join(clauses, " && ")
	var count int64
	var err error
	if filter == "" {
		count, err = e.App.CountRecords("deals")
	} else {
		count, err = e.App.CountRecords("deals", dbx.NewExp(filter, params))
	}
	if err != nil {
		return e.InternalServerError("Failed to count pipeline deals.", err)
	}
	records, err := e.App.FindRecordsByFilter("deals", filter, "-updated,-created", limit, (page-1)*limit, params)
	if err != nil {
		return e.InternalServerError("Failed to load pipeline deals.", err)
	}

	items := make([]map[string]any, 0, len(records))
	for _, record := range records {
		items = append(items, pipelineDealOutput(e.App, record, true))
	}
	all, err := e.App.FindRecordsByFilter("deals", filter, "", 0, 0, params)
	if err != nil {
		return e.InternalServerError("Failed to calculate pipeline totals.", err)
	}
	byStage := map[string]map[string]any{}
	for _, record := range all {
		stage := record.GetString("stage")
		bucket := byStage[stage]
		if bucket == nil {
			bucket = map[string]any{"count": 0, "total_value": 0.0}
			byStage[stage] = bucket
		}
		bucket["count"] = bucket["count"].(int) + 1
		bucket["total_value"] = bucket["total_value"].(float64) + record.GetFloat("amount")
	}
	return e.JSON(http.StatusOK, map[string]any{"items": items, "total": count, "by_stage": byStage})
}

func getPipelineDeal(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	return e.JSON(http.StatusOK, pipelineDealOutput(e.App, deal, true))
}

func createPipelineDeal(e *core.RequestEvent) error {
	var input pipelineDealInput
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid deal.", err)
	}
	title := pipelineString(input["title"])
	if title == "" {
		return e.BadRequestError("Deal title is required.", nil)
	}
	stageSlug := pipelineString(input["stage"])
	if stageSlug == "" {
		stageSlug = "lead"
	}
	stage, err := e.App.FindFirstRecordByFilter("deal_stages", "slug = {:slug}", dbx.Params{"slug": stageSlug})
	if err != nil {
		return e.BadRequestError("Invalid stage.", err)
	}
	deal, err := newPipelineRecord(e.App, "deals")
	if err != nil {
		return e.InternalServerError("Could not create deal.", err)
	}
	deal.Set("title", title)
	deal.Set("stage", stageSlug)
	deal.Set("currency", defaultPipelineString(input["currency"], "INR"))
	deal.Set("health", defaultPipelineString(input["health"], "green"))
	deal.Set("priority", defaultPipelineString(input["priority"], "medium"))
	deal.Set("owner", defaultPipelineString(input["owner"], pipelineUsername(e)))
	deal.Set("created_by", pipelineUsername(e))
	deal.Set("win_probability", optionalPipelineValue(input["win_probability"], stage.GetFloat("win_probability")))

	for _, field := range pipelineDealFields {
		if field == "created_by" || field == "created" || field == "updated" || field == "stage" || field == "owner" || field == "currency" || field == "health" || field == "priority" || field == "win_probability" {
			continue
		}
		if value, exists := input[field]; exists {
			deal.Set(field, pipelineDate(value))
		}
	}
	if leadValue := pipelineString(input["lead_id"]); leadValue != "" {
		lead, err := findPipelineRecord(e.App, "leads", leadValue)
		if err != nil {
			return e.BadRequestError("Lead not found.", err)
		}
		deal.Set("lead", lead.Id)
	}

	if err := e.App.RunInTransaction(func(tx core.App) error {
		if err := tx.Save(deal); err != nil {
			return err
		}
		if err := pipelineLogActivity(tx, deal, "created", pipelineUsername(e), fmt.Sprintf("Created deal '%s'", title), "", ""); err != nil {
			return err
		}
		if note := pipelineString(input["notes"]); note != "" {
			if err := pipelineLogActivity(tx, deal, "note_added", pipelineUsername(e), note, "", ""); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return e.InternalServerError("Could not create deal.", err)
	}
	return e.JSON(http.StatusOK, pipelineDealOutput(e.App, deal, true))
}

func defaultPipelineString(value any, fallback string) string {
	if result := pipelineString(value); result != "" {
		return result
	}
	return fallback
}

func optionalPipelineValue(value any, fallback any) any {
	if value == nil || pipelineString(value) == "" {
		return fallback
	}
	return value
}

func updatePipelineDeal(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	var input pipelineDealInput
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid deal update.", err)
	}
	allowed := map[string]bool{}
	for _, field := range pipelineDealFields {
		if field != "created_by" && field != "created" && field != "updated" && field != "closed_at" && field != "loss_reason" && field != "loss_notes" {
			allowed[field] = true
		}
	}
	for key, value := range input {
		if key == "lead_id" {
			if value == nil || pipelineString(value) == "" {
				deal.Set("lead", "")
				continue
			}
			lead, err := findPipelineRecord(e.App, "leads", pipelineString(value))
			if err != nil {
				return e.BadRequestError("Lead not found.", err)
			}
			deal.Set("lead", lead.Id)
			if err := linkPipelineProposalsToLead(e.App, deal, lead); err != nil {
				return e.InternalServerError("Could not update linked proposals.", err)
			}
			continue
		}
		if !allowed[key] || key == "stage" {
			continue
		}
		if strings.HasSuffix(key, "_date") || key == "expected_close_date" || key == "deployment_target" {
			deal.Set(key, pipelineDate(value))
		} else {
			deal.Set(key, value)
		}
	}
	if err := e.App.Save(deal); err != nil {
		return e.BadRequestError("Could not update deal.", err)
	}
	return e.JSON(http.StatusOK, pipelineDealOutput(e.App, deal, true))
}

func linkPipelineProposalsToLead(app core.App, deal, lead *core.Record) error {
	proposals, err := app.FindRecordsByFilter(
		"proposals",
		"deal = {:deal} && lead = ''",
		"",
		0,
		0,
		dbx.Params{"deal": deal.Id},
	)
	if err != nil {
		return err
	}
	for _, proposal := range proposals {
		proposal.Set("lead", lead.Id)
		if err := app.Save(proposal); err != nil {
			return err
		}
	}
	return nil
}

func deletePipelineDeal(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	tasks, err := e.App.FindRecordsByFilter("deal_tasks", "deal = {:deal}", "", 0, 0, dbx.Params{"deal": deal.Id})
	if err != nil {
		return e.InternalServerError("Could not delete deal tasks.", err)
	}
	for _, task := range tasks {
		if err := e.App.Delete(task); err != nil {
			return e.InternalServerError("Could not delete deal tasks.", err)
		}
	}
	activities, err := e.App.FindRecordsByFilter("deal_activities", "deal = {:deal}", "", 0, 0, dbx.Params{"deal": deal.Id})
	if err != nil {
		return e.InternalServerError("Could not delete deal activities.", err)
	}
	for _, activity := range activities {
		if err := e.App.Delete(activity); err != nil {
			return e.InternalServerError("Could not delete deal activities.", err)
		}
	}
	if err := e.App.Delete(deal); err != nil {
		return e.InternalServerError("Could not delete deal.", err)
	}
	return e.NoContent(http.StatusNoContent)
}

func movePipelineDeal(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	var input pipelineStageMoveInput
	if err := e.BindBody(&input); err != nil || input.Stage == "" {
		return e.BadRequestError("A destination stage is required.", err)
	}
	stage, err := e.App.FindFirstRecordByFilter("deal_stages", "slug = {:slug}", dbx.Params{"slug": input.Stage})
	if err != nil {
		return e.BadRequestError("Invalid stage.", err)
	}
	oldStage := deal.GetString("stage")
	deal.Set("stage", input.Stage)
	deal.Set("win_probability", stage.GetFloat("win_probability"))
	if isLostPipelineStage(input.Stage) {
		deal.Set("health", "red")
		deal.Set("closed_at", time.Now().UTC().Format(time.RFC3339Nano))
	} else if isWonPipelineStage(input.Stage) {
		deal.Set("health", "green")
		deal.Set("closed_at", time.Now().UTC().Format(time.RFC3339Nano))
		deal.Set("loss_reason", nil)
		deal.Set("loss_notes", nil)
	} else {
		deal.Set("closed_at", nil)
		deal.Set("loss_reason", nil)
		deal.Set("loss_notes", nil)
	}
	if err := e.App.RunInTransaction(func(tx core.App) error {
		if err := tx.Save(deal); err != nil {
			return err
		}
		return pipelineLogActivity(tx, deal, "stage_moved", pipelineUsername(e), "Moved to "+stage.GetString("name"), oldStage, input.Stage)
	}); err != nil {
		return e.InternalServerError("Could not move deal.", err)
	}
	return e.JSON(http.StatusOK, pipelineDealOutput(e.App, deal, true))
}

func isLostPipelineStage(stage string) bool {
	return stage == "lost" || stage == "closed_lost"
}

func isWonPipelineStage(stage string) bool {
	return stage == "won" || stage == "closed_won"
}

func closePipelineDeal(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	var input pipelineCloseInput
	if err := e.BindBody(&input); err != nil || (input.Status != "won" && input.Status != "lost") {
		return e.BadRequestError("Status must be won or lost.", err)
	}
	oldStage := deal.GetString("stage")
	now := time.Now().UTC().Format(time.RFC3339Nano)
	deal.Set("stage", input.Status)
	deal.Set("closed_at", now)
	if input.Status == "lost" {
		deal.Set("loss_reason", input.LossReason)
		deal.Set("loss_notes", input.LossNotes)
		deal.Set("win_probability", 0)
		deal.Set("health", "red")
	} else {
		deal.Set("win_probability", 100)
		deal.Set("health", "green")
		deal.Set("loss_reason", nil)
		deal.Set("loss_notes", nil)
	}
	activityType := "closed_won"
	if input.Status == "lost" {
		activityType = "closed_lost"
	}
	if err := e.App.RunInTransaction(func(tx core.App) error {
		if err := tx.Save(deal); err != nil {
			return err
		}
		return pipelineLogActivity(tx, deal, activityType, pipelineUsername(e), "Marked as "+strings.ToUpper(input.Status), oldStage, input.Status)
	}); err != nil {
		return e.InternalServerError("Could not close deal.", err)
	}
	return e.JSON(http.StatusOK, pipelineDealOutput(e.App, deal, true))
}

func listPipelineActivities(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	records, err := e.App.FindRecordsByFilter("deal_activities", "deal = {:deal}", "-created", 0, 0, dbx.Params{"deal": deal.Id})
	if err != nil {
		return e.InternalServerError("Failed to load deal activities.", err)
	}
	result := make([]map[string]any, 0, len(records))
	for _, record := range records {
		output := pipelineActivityOutput(record)
		output["deal_id"] = pipelineRecordID(deal)
		result = append(result, output)
	}
	return e.JSON(http.StatusOK, result)
}

func addPipelineNote(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	note := strings.TrimSpace(e.Request.FormValue("note"))
	if note == "" {
		var body struct {
			Note string `json:"note"`
		}
		if err := e.BindBody(&body); err == nil {
			note = strings.TrimSpace(body.Note)
		}
	}
	if note == "" {
		return e.BadRequestError("Note cannot be empty.", nil)
	}
	activity, err := newPipelineRecord(e.App, "deal_activities")
	if err != nil {
		return e.InternalServerError("Could not add note.", err)
	}
	activity.Set("deal", deal.Id)
	activity.Set("type", "note_added")
	activity.Set("actor", pipelineUsername(e))
	activity.Set("description", note)
	if err := e.App.Save(activity); err != nil {
		return e.InternalServerError("Could not add note.", err)
	}
	output := pipelineActivityOutput(activity)
	output["deal_id"] = pipelineRecordID(deal)
	return e.JSON(http.StatusOK, output)
}

func listPipelineTasks(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	tasks, err := pipelineFindTasks(e.App, deal.Id)
	if err != nil {
		return e.InternalServerError("Failed to load deal tasks.", err)
	}
	result := make([]map[string]any, 0, len(tasks))
	for _, task := range tasks {
		output := pipelineTaskOutput(e.App, task)
		output["deal_id"] = pipelineRecordID(deal)
		result = append(result, output)
	}
	return e.JSON(http.StatusOK, result)
}

func createPipelineTask(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	var input pipelineTaskInput
	if err := e.BindBody(&input); err != nil || strings.TrimSpace(input.Title) == "" {
		return e.BadRequestError("Task title is required.", err)
	}
	task, err := newPipelineRecord(e.App, "deal_tasks")
	if err != nil {
		return e.InternalServerError("Could not create deal task.", err)
	}
	task.Set("deal", deal.Id)
	task.Set("title", strings.TrimSpace(input.Title))
	task.Set("due_date", pipelineDate(input.DueDate))
	task.Set("is_done", false)
	if input.AssignedTo != nil {
		task.Set("assigned_to", *input.AssignedTo)
	}
	task.Set("created_by", pipelineUsername(e))
	if err := e.App.RunInTransaction(func(tx core.App) error {
		if err := tx.Save(task); err != nil {
			return err
		}
		return pipelineLogActivity(tx, deal, "task_added", pipelineUsername(e), "Added task: "+strings.TrimSpace(input.Title), "", "")
	}); err != nil {
		return e.InternalServerError("Could not create deal task.", err)
	}
	output := pipelineTaskOutput(e.App, task)
	output["deal_id"] = pipelineRecordID(deal)
	return e.JSON(http.StatusOK, output)
}

func updatePipelineTask(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	task, err := findPipelineRecord(e.App, "deal_tasks", e.Request.PathValue("taskId"))
	if err != nil || task.GetString("deal") != deal.Id {
		return pipelineNotFound(e, "Task", err)
	}
	var input pipelineTaskInput
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid task update.", err)
	}
	wasDone := task.GetBool("is_done")
	if input.Title != "" {
		task.Set("title", strings.TrimSpace(input.Title))
	}
	if input.DueDate != nil {
		task.Set("due_date", pipelineDate(*input.DueDate))
	}
	if input.IsDone != nil {
		task.Set("is_done", *input.IsDone)
	}
	if input.AssignedTo != nil {
		task.Set("assigned_to", *input.AssignedTo)
	}
	if err := e.App.RunInTransaction(func(tx core.App) error {
		if err := tx.Save(task); err != nil {
			return err
		}
		if !wasDone && task.GetBool("is_done") {
			return pipelineLogActivity(tx, deal, "task_done", pipelineUsername(e), "Completed task: "+task.GetString("title"), "", "")
		}
		return nil
	}); err != nil {
		return e.InternalServerError("Could not update deal task.", err)
	}
	output := pipelineTaskOutput(e.App, task)
	output["deal_id"] = pipelineRecordID(deal)
	return e.JSON(http.StatusOK, output)
}

func deletePipelineTask(e *core.RequestEvent) error {
	deal, err := findPipelineRecord(e.App, "deals", e.Request.PathValue("id"))
	if err != nil {
		return pipelineNotFound(e, "Deal", err)
	}
	task, err := findPipelineRecord(e.App, "deal_tasks", e.Request.PathValue("taskId"))
	if err != nil || task.GetString("deal") != deal.Id {
		return pipelineNotFound(e, "Task", err)
	}
	if err := e.App.Delete(task); err != nil {
		return e.InternalServerError("Could not delete deal task.", err)
	}
	return e.NoContent(http.StatusNoContent)
}

type pipelineLeadMatch struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Email   string `json:"email"`
	Company string `json:"company"`
	Match   string `json:"match"`
}

func findPipelineLeadMatches(e *core.RequestEvent) error {
	type matchNeedle struct {
		kind, field, value string
	}
	needles := []matchNeedle{
		{"email", "email", strings.ToLower(strings.TrimSpace(e.Request.URL.Query().Get("email")))},
		{"name", "name", strings.ToLower(strings.Join(strings.Fields(e.Request.URL.Query().Get("name")), " "))},
		{"company", "company", strings.ToLower(strings.Join(strings.Fields(e.Request.URL.Query().Get("company")), " "))},
	}
	placeholderNames := map[string]bool{"company name": true, "mr. contact person": true, "contact person": true, "client name": true}
	leads, err := e.App.FindAllRecords("leads")
	if err != nil {
		return e.InternalServerError("Could not find matching leads.", err)
	}
	found := map[string]pipelineLeadMatch{}
	for _, needle := range needles {
		if len(needle.value) < 3 || placeholderNames[needle.value] {
			continue
		}
		count := 0
		for _, lead := range leads {
			if strings.ToLower(strings.TrimSpace(lead.GetString(needle.field))) != needle.value {
				continue
			}
			found[lead.Id] = pipelineLeadMatch{
				ID: pipelineRecordID(lead), Name: lead.GetString("name"), Email: lead.GetString("email"),
				Company: lead.GetString("company"), Match: needle.kind,
			}
			count++
			if count == 5 {
				break
			}
		}
	}
	result := make([]pipelineLeadMatch, 0, len(found))
	for _, match := range found {
		result = append(result, match)
	}
	sort.Slice(result, func(i, j int) bool {
		return fmt.Sprint(result[i].ID) < fmt.Sprint(result[j].ID)
	})
	if len(result) > 5 {
		result = result[:5]
	}
	return e.JSON(http.StatusOK, result)
}
