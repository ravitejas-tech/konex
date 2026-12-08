package migrations

import (
	"database/sql"
	"fmt"
	"strings"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

type fieldDefinition struct {
	name string
	kind string
}

type collectionDefinition struct {
	name    string
	fields  string
	unique  string
	isUsers bool
}

var roleModules = []string{
	"dashboard",
	"contact_requests",
	"leads",
	"campaigns",
	"email_blasts",
	"email_templates",
	"proposals",
	"proposal_approval",
	"pipeline",
	"senders",
	"domains",
	"calendar",
	"users",
	"deals",
}

var collectionModules = map[string]string{
	"leads":               "leads",
	"email_blasts":        "email_blasts",
	"email_blast_leads":   "email_blasts",
	"users":               "users",
	"roles":               "users",
	"sender_accounts":     "senders",
	"domains":             "domains",
	"calendar_entries":    "calendar",
	"calendar_formats":    "calendar",
	"calendar_pillars":    "calendar",
	"calendar_platforms":  "calendar",
	"calendar_tags":       "calendar",
	"email_templates":     "email_templates",
	"proposals":           "proposals",
	"proposal_activities": "proposals",
	"proposal_versions":   "proposals",
	"proposal_statuses":   "proposals",
	"deals":               "pipeline",
	"deal_stages":         "pipeline",
	"deal_tasks":          "pipeline",
	"deal_activities":     "pipeline",
	"contact_requests":    "contact_requests",
	"marketing_campaigns": "campaigns",
	"lead_lists":          "leads",
	"lead_list_members":   "leads",
	"lead_vpi_answers":    "users",
	"lead_vpi_scores":     "users",
	"vpi_categories":      "users",
	"vpi_questions":       "users",
	"vpi_options":         "users",
	"user_signatures":     "proposals",
	"company_stamps":      "proposals",
}

var nativeCollections = []collectionDefinition{
	{name: "leads", fields: "name:text email:text company:text phone:text title:text industry:text city:text state:text country:text linkedin_url:text website:text source:text category:text tag:text status:text notes:text created_at:text updated_at:text", unique: "email"},
	{name: "email_blasts", fields: "name:text subject:text body_html:text body_text:text sender_name:text sender_email:text status:text total_recipients:number total_sent:number total_failed:number sender_account_id:number batch_size:number delay_between_batches:number created_by:text created_at:text sent_at:text error_message:text"},
	{name: "email_blast_leads", fields: "campaign_id:number lead_id:number name:text email:text sent:bool failed:bool error_message:text sent_at:text"},
	{name: "users", fields: "username:text full_name:text role:text is_active:bool created_at:text updated_at:text", unique: "username", isUsers: true},
	{name: "roles", fields: "name:text label:text modules:json is_system:bool", unique: "name"},
	{name: "sender_accounts", fields: "name:text email:text gmail_client_id:text gmail_client_secret:text gmail_refresh_token:text is_default:bool created_at:text", unique: "email"},
	{name: "domains", fields: "domain:text spf_status:text spf_record:text dkim_status:text dkim_selector:text dmarc_status:text dmarc_record:text is_blacklisted:bool blacklists_found:text health_score:number last_checked_at:text created_at:text", unique: "domain"},
	{name: "calendar_entries", fields: "title:text caption:text description:text publish_date:text content_format:text status:text content_pillar:text platforms:text execution_notes:text reference_link:text assigned_to:text progress:number campaign_id:number tags:text created_by:text created_at:text updated_at:text"},
	{name: "calendar_formats", fields: "name:text slug:text is_active:bool sort_order:number", unique: "slug"},
	{name: "calendar_pillars", fields: "name:text slug:text is_active:bool sort_order:number", unique: "slug"},
	{name: "calendar_platforms", fields: "name:text slug:text is_active:bool sort_order:number", unique: "slug"},
	{name: "calendar_tags", fields: "name:text slug:text is_active:bool sort_order:number", unique: "slug"},
	{name: "email_templates", fields: "name:text subject:text body_html:text body_text:text category:text is_system:bool created_by:text created_at:text updated_at:text"},
	{name: "notifications", fields: "user:text title:text message:text link:text is_read:bool created_at:text"},
	{name: "proposals", fields: "lead_id:number lead_name:text lead_email:text deal_id:number sender_account_id:number sender_name:text sender_email:text cc_emails:text bcc_emails:text template_id:number subject:text body_html:text body_text:text pdf_data_json:text signature_url:text stamp_url:text approver_username:text approved_at:text rejection_reason:text gmail_thread_id:text gmail_message_id_header:text deadline:text reminder_date:text reminder_sent:bool status:text assigned_accounts_user:text invoice_status:text project_manager:text project_status:text proposal_type:text current_version:number proposal_number:text folder_slug:text created_by:text created_at:text updated_at:text sent_at:text", unique: "proposal_number"},
	{name: "proposal_activities", fields: "proposal_id:number type:text actor:text description:text email_html:text old_value:text new_value:text created_at:text"},
	{name: "proposal_versions", fields: "proposal_id:number version_number:number subject:text body_html:text change_note:text change_summary_json:text pdf_data_json:text pdf_filename:text attachment_names:text gmail_message_id:text previous_status:text approver_username:text approved_at:text created_by:text sent_by:text sent_at:text created_at:text", unique: "proposal_id,version_number"},
	{name: "proposal_statuses", fields: "name:text slug:text is_system:bool sort_order:number", unique: "slug"},
	{name: "deals", fields: "title:text company:text lead_id:number contact_name:text contact_email:text contact_phone:text stage:text amount:number currency:text mrr:number win_probability:number source:text health:text priority:text tags:text expected_close_date:text closed_at:text industry:text client_type:text competitors:text deployment_target:text project_start_date:text subscription_start_date:text subscription_end_date:text address:text address2:text city:text state:text postal_code:text country:text loss_reason:text loss_notes:text owner:text created_by:text created_at:text updated_at:text"},
	{name: "deal_stages", fields: "name:text slug:text sort_order:number is_system:bool win_probability:number color:text", unique: "slug"},
	{name: "deal_tasks", fields: "deal_id:number title:text due_date:text is_done:bool assigned_to:text created_by:text created_at:text"},
	{name: "deal_activities", fields: "deal_id:number type:text actor:text description:text old_value:text new_value:text created_at:text"},
	{name: "contact_requests", fields: "store_brand_name:text full_name:text work_email:text message:text status:text created_at:text updated_at:text"},
	{name: "marketing_campaigns", fields: "name:text description:text start_date:text end_date:text objective:text purpose:text expected_outputs:text status:text created_by:text created_at:text updated_at:text"},
	{name: "lead_lists", fields: "name:text description:text created_by:text created_at:text"},
	{name: "lead_list_members", fields: "list_id:number lead_id:number"},
	{name: "lead_vpi_answers", fields: "lead_id:number question_id:number option_id:number created_at:text updated_at:text", unique: "lead_id,question_id"},
	{name: "lead_vpi_scores", fields: "lead_id:number total_score:number category_scores:text evaluated_at:text", unique: "lead_id"},
	{name: "vpi_categories", fields: "name:text description:text max_score:number sort_order:number is_active:bool created_at:text updated_at:text"},
	{name: "vpi_questions", fields: "category_id:number text:text sort_order:number is_active:bool created_at:text updated_at:text"},
	{name: "vpi_options", fields: "question_id:number label:text score_value:number sort_order:number created_at:text"},
	{name: "user_signatures", fields: "username:text title:text image_data:text is_default:bool created_at:text"},
	{name: "company_stamps", fields: "title:text image_data:text is_active:bool created_by:text created_at:text"},
}

func init() {
	m.Register(func(app core.App) error {
		for _, definition := range nativeCollections {
			if err := ensureNativeCollection(app, definition); err != nil {
				return err
			}
		}
		return nil
	}, nil)
}

func ensureNativeCollection(app core.App, definition collectionDefinition) error {
	collection, err := app.FindCollectionByNameOrId(definition.name)
	if err != nil {
		if err != sql.ErrNoRows {
			return fmt.Errorf("find PocketBase collection %q: %w", definition.name, err)
		}
		if definition.isUsers {
			collection = core.NewAuthCollection(definition.name)
			collection.PasswordAuth.IdentityFields = []string{"email", "username"}
		} else {
			collection = core.NewBaseCollection(definition.name)
		}
	}

	if !definition.isUsers && collection.Fields.GetByName("legacy_id") == nil {
		collection.Fields.Add(&core.TextField{Name: "legacy_id", Max: 100})
	}

	if definition.isUsers {
		if collection.Fields.GetByName("legacy_id") == nil {
			collection.Fields.Add(&core.TextField{Name: "legacy_id", Max: 100, Hidden: true})
		}
	}
	for _, field := range parseFieldDefinitions(definition.fields) {
		if collection.Fields.GetByName(field.name) != nil {
			continue
		}
		if definition.isUsers && collection.Fields.GetByName("modules") == nil {
			collection.Fields.Add(&core.SelectField{
				Name:      "modules",
				MaxSelect: len(roleModules),
				Values:    roleModules,
			})
		}
		switch field.kind {
		case "number":
			collection.Fields.Add(&core.NumberField{Name: field.name})
		case "bool":
			collection.Fields.Add(&core.BoolField{Name: field.name})
		case "json":
			collection.Fields.Add(&core.JSONField{Name: field.name})
		default:
			collection.Fields.Add(&core.TextField{Name: field.name, Max: 10_000_000})
		}
	}
	if definition.isUsers {
		collection.AddIndex("idx_users_legacy_id", true, "legacy_id", "legacy_id != ''")
		collection.AddIndex("idx_users_username", true, "username", "")
	} else {
		collection.AddIndex(
			"idx_"+definition.name+"_legacy_id",
			true,
			"legacy_id",
			"legacy_id != ''",
		)
	}

	if definition.unique != "" && !definition.isUsers {
		indexFields := strings.ReplaceAll(definition.unique, ",", "_")
		where := ""
		if definition.name == "proposals" {
			where = "proposal_number != ''"
		}
		collection.AddIndex(
			"idx_"+definition.name+"_unique_"+indexFields,
			true,
			definition.unique,
			where,
		)
	}

	if definition.name == "sender_accounts" {
		for _, field := range []string{"gmail_client_id", "gmail_client_secret", "gmail_refresh_token"} {
			if secretField, ok := collection.Fields.GetByName(field).(*core.TextField); ok {
				secretField.Hidden = true
			}
		}
	}
	applyNativeCollectionRules(definition.name, collection)

	if err := app.Save(collection); err != nil {
		return fmt.Errorf("save PocketBase collection %q: %w", definition.name, err)
	}
	return nil
}

func applyNativeCollectionRules(name string, collection *core.Collection) {
	if name == "users" {
		collection.AuthRule = types.Pointer("is_active = true")
		collection.ListRule = types.Pointer("@request.auth.modules:each ?= \"users\"")
		collection.ViewRule = types.Pointer("id = @request.auth.id || @request.auth.modules:each ?= \"users\"")
		collection.CreateRule = types.Pointer("@request.auth.modules:each ?= \"users\"")
		collection.UpdateRule = types.Pointer("@request.auth.modules:each ?= \"users\"")
		collection.DeleteRule = types.Pointer("@request.auth.modules:each ?= \"users\"")
		collection.ManageRule = types.Pointer("@request.auth.modules:each ?= \"users\"")
		return
	}
	if name == "contact_requests" {
		collection.ListRule = types.Pointer("@request.auth.modules:each ?= \"contact_requests\"")
		collection.ViewRule = types.Pointer("@request.auth.modules:each ?= \"contact_requests\"")
		collection.CreateRule = types.Pointer("")
		collection.UpdateRule = types.Pointer("@request.auth.modules:each ?= \"contact_requests\"")
		collection.DeleteRule = types.Pointer("@request.auth.modules:each ?= \"contact_requests\"")
		return
	}
	if name == "notifications" {
		rule := types.Pointer("@request.auth.id != \"\" && user = @request.auth.username")
		collection.ListRule = rule
		collection.ViewRule = rule
		collection.CreateRule = types.Pointer("@request.auth.id != \"\"")
		collection.UpdateRule = rule
		collection.DeleteRule = rule
		return
	}
	if name == "user_signatures" {
		collection.ListRule = types.Pointer("@request.auth.modules:each ?= \"proposals\" && username = @request.auth.username")
		collection.ViewRule = types.Pointer("@request.auth.modules:each ?= \"proposals\" && username = @request.auth.username")
		collection.CreateRule = nil
		collection.UpdateRule = nil
		collection.DeleteRule = nil
		return
	}
	if name == "company_stamps" {
		collection.ListRule = types.Pointer("@request.auth.modules:each ?= \"proposals\"")
		collection.ViewRule = types.Pointer("@request.auth.modules:each ?= \"proposals\"")
		collection.CreateRule = nil
		collection.UpdateRule = nil
		collection.DeleteRule = nil
		return
	}
	module := collectionModules[name]
	if module == "" {
		return
	}
	rule := types.Pointer("@request.auth.modules:each ?= \"" + module + "\"")
	collection.ListRule = rule
	collection.ViewRule = rule
	collection.CreateRule = rule
	collection.UpdateRule = rule
	collection.DeleteRule = rule
}

func parseFieldDefinitions(fields string) []fieldDefinition {
	var result []fieldDefinition
	for _, raw := range strings.Fields(fields) {
		parts := strings.SplitN(raw, ":", 2)
		kind := "text"
		if len(parts) == 2 {
			kind = parts[1]
		}
		result = append(result, fieldDefinition{name: parts[0], kind: kind})
	}
	return result
}
