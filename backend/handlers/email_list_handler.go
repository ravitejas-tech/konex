package handlers

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

const (
	maxListNameLength   = 120
	maxListDescription  = 500
	maxLeadsPerAddition = 5000
	listMemberPageSize  = 20
)

type emailListOutput struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	CreatedBy   string `json:"created_by"`
	Created     string `json:"created"`
	MemberCount int    `json:"member_count"`
}

type emailListMemberOutput struct {
	LeadID  string `json:"lead_id"`
	Name    string `json:"name"`
	Email   string `json:"email"`
	Company string `json:"company"`
}

type emailListInput struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

// RegisterEmailListRoutes serves lists of leads that an email blast can be sent to. Anyone who
// can run email blasts can manage lists, so the routes check that module rather than "leads".
func RegisterEmailListRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		group := e.Router.Group("/api")
		auth := apis.RequireAuth("users")
		group.GET("/email-lists", listEmailLists).Bind(auth)
		group.POST("/email-lists", createEmailList).Bind(auth, apis.BodyLimit(1<<16))
		group.GET("/email-lists/leads", browseListLeads).Bind(auth)
		group.GET("/email-lists/lead-filters", listLeadFilterOptions).Bind(auth)
		group.PATCH("/email-lists/{id}", updateEmailList).Bind(auth, apis.BodyLimit(1<<16))
		group.DELETE("/email-lists/{id}", deleteEmailList).Bind(auth)
		group.GET("/email-lists/{id}/members", listEmailListMembers).Bind(auth)
		group.POST("/email-lists/{id}/members", addEmailListMembers).Bind(auth, apis.BodyLimit(1<<20))
		group.POST("/email-lists/{id}/members/by-filter", addEmailListMembersByFilter).Bind(auth, apis.BodyLimit(1<<16))
		group.POST("/email-lists/{id}/members/paste", pasteEmailListMembers).Bind(auth, apis.BodyLimit(2<<20))
		group.POST("/email-lists/{id}/members/from-list", copyEmailListMembers).Bind(auth, apis.BodyLimit(1<<12))
		group.POST("/email-lists/{id}/members/remove", removeEmailListMembers).Bind(auth, apis.BodyLimit(1<<20))
		group.DELETE("/email-lists/{id}/members/{lead_id}", removeEmailListMember).Bind(auth)
		group.POST("/email-lists/{id}/import-csv", importEmailListCSV).Bind(auth)
		group.POST("/email/campaigns/{campaign_id}/attach-list", attachEmailBlastList).Bind(auth, apis.BodyLimit(1<<12))
		return e.Next()
	})
}

func findEmailList(e *core.RequestEvent) (*core.Record, error) {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return nil, err
	}
	list, err := e.App.FindRecordById("lead_lists", e.Request.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, e.NotFoundError("List not found.", nil)
	}
	if err != nil {
		return nil, e.InternalServerError("Could not load the list.", err)
	}
	return list, nil
}

func listMemberCount(app core.App, listID string) int {
	var row struct {
		Count int `db:"count"`
	}
	if err := app.DB().NewQuery("SELECT COUNT(*) AS count FROM lead_list_members WHERE list = {:list}").
		Bind(dbx.Params{"list": listID}).One(&row); err != nil {
		app.Logger().Warn("Could not count list members", "list", listID, "error", err)
	}
	return row.Count
}

func emailListOutputOf(app core.App, record *core.Record) emailListOutput {
	return emailListOutput{
		ID: record.Id, Name: record.GetString("name"), Description: record.GetString("description"),
		CreatedBy: record.GetString("created_by"), Created: record.GetString("created"),
		MemberCount: listMemberCount(app, record.Id),
	}
}

func listEmailLists(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	records, err := e.App.FindRecordsByFilter("lead_lists", "id != ''", "-created", 0, 0)
	if err != nil {
		return e.InternalServerError("Could not load lists.", err)
	}
	out := make([]emailListOutput, 0, len(records))
	for _, record := range records {
		out = append(out, emailListOutputOf(e.App, record))
	}
	return e.JSON(http.StatusOK, out)
}

// cleanEmailListInput trims and validates a list's name and description.
func cleanEmailListInput(input emailListInput) (emailListInput, string) {
	input.Name = strings.TrimSpace(input.Name)
	input.Description = strings.TrimSpace(input.Description)
	switch {
	case input.Name == "":
		return input, "List name is required."
	case len(input.Name) > maxListNameLength:
		return input, "List name is too long."
	case len(input.Description) > maxListDescription:
		return input, "List description is too long."
	}
	return input, ""
}

func emailListNameTaken(app core.App, name, exceptID string) (bool, error) {
	_, err := app.FindFirstRecordByFilter("lead_lists", "name = {:name} && id != {:id}", dbx.Params{"name": name, "id": exceptID})
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

func createEmailList(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	var input emailListInput
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid list.", err)
	}
	input, problem := cleanEmailListInput(input)
	if problem != "" {
		return e.BadRequestError(problem, nil)
	}
	if taken, err := emailListNameTaken(e.App, input.Name, ""); err != nil {
		return e.InternalServerError("Could not check list names.", err)
	} else if taken {
		return e.BadRequestError("A list with this name already exists.", nil)
	}
	collection, err := e.App.FindCollectionByNameOrId("lead_lists")
	if err != nil {
		return e.InternalServerError("Lists are unavailable.", err)
	}
	record := core.NewRecord(collection)
	record.Set("name", input.Name)
	record.Set("description", input.Description)
	record.Set("created_by", e.Auth.GetString("username"))
	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Could not create the list.", err)
	}
	return e.JSON(http.StatusOK, emailListOutputOf(e.App, record))
}

func updateEmailList(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	var input emailListInput
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid list.", err)
	}
	input, problem := cleanEmailListInput(input)
	if problem != "" {
		return e.BadRequestError(problem, nil)
	}
	if taken, err := emailListNameTaken(e.App, input.Name, list.Id); err != nil {
		return e.InternalServerError("Could not check list names.", err)
	} else if taken {
		return e.BadRequestError("A list with this name already exists.", nil)
	}
	list.Set("name", input.Name)
	list.Set("description", input.Description)
	if err := e.App.Save(list); err != nil {
		return e.InternalServerError("Could not update the list.", err)
	}
	return e.JSON(http.StatusOK, emailListOutputOf(e.App, list))
}

// deleteEmailList removes the list and its memberships. The leads themselves and blasts already
// sent to the list are untouched: a blast keeps its own copy of its recipients.
func deleteEmailList(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	err = e.App.RunInTransaction(func(tx core.App) error {
		members, err := tx.FindRecordsByFilter("lead_list_members", "list = {:list}", "", 0, 0, dbx.Params{"list": list.Id})
		if err != nil {
			return err
		}
		for _, member := range members {
			if err := tx.Delete(member); err != nil {
				return err
			}
		}
		return tx.Delete(list)
	})
	if err != nil {
		return e.InternalServerError("Could not delete the list.", err)
	}
	return e.NoContent(http.StatusNoContent)
}

func listEmailListMembers(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	search := "%" + strings.ToLower(strings.TrimSpace(e.Request.URL.Query().Get("q"))) + "%"
	page := 1
	if p := e.Request.URL.Query().Get("page"); p != "" {
		if n, convErr := parsePositiveInt(p); convErr == nil {
			page = n
		}
	}
	params := dbx.Params{"list": list.Id, "q": search, "limit": listMemberPageSize, "offset": (page - 1) * listMemberPageSize}
	const from = ` FROM lead_list_members m JOIN leads l ON l.id = m.lead
		WHERE m.list = {:list} AND (LOWER(l.name) LIKE {:q} OR LOWER(l.email) LIKE {:q} OR LOWER(l.company) LIKE {:q})`
	var total struct {
		Count int `db:"count"`
	}
	if err := e.App.DB().NewQuery("SELECT COUNT(*) AS count" + from).Bind(params).One(&total); err != nil {
		return e.InternalServerError("Could not load list members.", err)
	}
	var rows []emailListMemberOutput
	query := e.App.DB().NewQuery("SELECT l.id AS lead_id, l.name AS name, l.email AS email, l.company AS company" +
		from + " ORDER BY l.name COLLATE NOCASE LIMIT {:limit} OFFSET {:offset}").Bind(params)
	if err := query.All(&rows); err != nil {
		return e.InternalServerError("Could not load list members.", err)
	}
	if rows == nil {
		rows = []emailListMemberOutput{}
	}
	return e.JSON(http.StatusOK, map[string]any{
		"items": rows, "page": page, "per_page": listMemberPageSize, "total": total.Count,
	})
}

func parsePositiveInt(value string) (int, error) {
	n := 0
	for _, r := range value {
		if r < '0' || r > '9' || n > 1_000_000 {
			return 0, errors.New("not a number")
		}
		n = n*10 + int(r-'0')
	}
	if n < 1 {
		return 0, errors.New("not positive")
	}
	return n, nil
}

func addEmailListMembers(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	var input struct {
		LeadIDs []string `json:"lead_ids"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid request.", err)
	}
	if len(input.LeadIDs) == 0 || len(input.LeadIDs) > maxLeadsPerAddition {
		return e.BadRequestError(fmt.Sprintf("Choose between 1 and %d leads.", maxLeadsPerAddition), nil)
	}
	var result listAddResult
	err = e.App.RunInTransaction(func(tx core.App) error {
		var addErr error
		result, addErr = addLeadIDsToList(tx, list.Id, input.LeadIDs)
		return addErr
	})
	if err != nil {
		return e.InternalServerError("Could not add leads to the list.", err)
	}
	return e.JSON(http.StatusOK, result)
}

func removeEmailListMember(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	member, err := e.App.FindFirstRecordByFilter("lead_list_members", "list = {:list} && lead = {:lead}",
		dbx.Params{"list": list.Id, "lead": e.Request.PathValue("lead_id")})
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("That lead is not in the list.", nil)
	}
	if err != nil {
		return e.InternalServerError("Could not load the list member.", err)
	}
	if err := e.App.Delete(member); err != nil {
		return e.InternalServerError("Could not remove the lead.", err)
	}
	return e.NoContent(http.StatusNoContent)
}

// importEmailListCSV adds a CSV's valid rows to the list, creating a lead for any address that is
// not a lead yet, so one upload both grows the lead base and fills the list.
func importEmailListCSV(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	content, filename, err := readEmailCSVUpload(e)
	if err != nil {
		return e.BadRequestError(err.Error(), nil)
	}
	if !strings.EqualFold(fileExtension(filename), ".csv") {
		return e.BadRequestError("Only CSV files are accepted.", nil)
	}
	preview := validateEmailCSV(content, nil)
	leads, err := e.App.FindCollectionByNameOrId("leads")
	if err != nil {
		return e.InternalServerError("Leads are unavailable.", err)
	}
	var result listAddResult
	var created int
	err = e.App.RunInTransaction(func(tx core.App) error {
		leadIDs := make([]string, 0, len(preview.Rows))
		for _, row := range preview.Rows {
			if !row.Valid {
				continue
			}
			lead, findErr := tx.FindFirstRecordByFilter("leads", "email = {:email}", dbx.Params{"email": row.Email})
			if errors.Is(findErr, sql.ErrNoRows) {
				lead = core.NewRecord(leads)
				lead.Set("name", row.Name)
				lead.Set("email", row.Email)
				lead.Set("company", stringOrEmpty(row.Company))
				lead.Set("source", "list_import")
				lead.Set("status", "new")
				if err := tx.Save(lead); err != nil {
					return err
				}
				created++
			} else if findErr != nil {
				return findErr
			}
			leadIDs = append(leadIDs, lead.Id)
		}
		var addErr error
		result, addErr = addLeadIDsToList(tx, list.Id, leadIDs)
		return addErr
	})
	if err != nil {
		return e.InternalServerError("Could not import the CSV into the list.", err)
	}
	return e.JSON(http.StatusOK, map[string]int{
		"added": result.Added, "new_leads": created, "already_in_list": result.AlreadyInList,
		"excluded": result.Excluded, "skipped": preview.InvalidCount + preview.DuplicateCount,
	})
}

// attachEmailBlastList copies a list's members into a blast as its recipients. The blast keeps
// its own copy, so later changes to the list do not alter a blast that was already set up.
func attachEmailBlastList(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	blast, err := e.App.FindRecordById("email_blasts", e.Request.PathValue("campaign_id"))
	if err != nil {
		return e.NotFoundError("Email blast not found.", err)
	}
	var input struct {
		ListID string `json:"list_id"`
	}
	if err := e.BindBody(&input); err != nil || input.ListID == "" {
		return e.BadRequestError("Choose a list.", nil)
	}
	if _, err := e.App.FindRecordById("lead_lists", input.ListID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return e.NotFoundError("List not found.", nil)
		}
		return e.InternalServerError("Could not load the list.", err)
	}
	var people []struct {
		LeadID string `db:"lead_id"`
		Name   string `db:"name"`
		Email  string `db:"email"`
	}
	err = e.App.DB().NewQuery(`SELECT l.id AS lead_id, l.name AS name, l.email AS email
		FROM lead_list_members m JOIN leads l ON l.id = m.lead
		WHERE m.list = {:list} AND ` + listableLeadSQL + ` ORDER BY l.name COLLATE NOCASE`).
		Bind(dbx.Params{"list": input.ListID}).All(&people)
	if err != nil {
		return e.InternalServerError("Could not load the list members.", err)
	}
	if len(people) == 0 {
		return e.BadRequestError("This list has no leads that can be emailed (they need an address and must not be unsubscribed).", nil)
	}
	recipients, err := e.App.FindCollectionByNameOrId("email_blast_leads")
	if err != nil {
		return e.InternalServerError("Email blast recipients are unavailable.", err)
	}
	added := 0
	err = e.App.RunInTransaction(func(tx core.App) error {
		txBlast, err := tx.FindRecordById("email_blasts", blast.Id)
		if err != nil {
			return err
		}
		seen := map[string]struct{}{}
		for _, person := range people {
			address := strings.ToLower(strings.TrimSpace(person.Email))
			if _, dup := seen[address]; dup {
				continue
			}
			seen[address] = struct{}{}
			recipient := core.NewRecord(recipients)
			recipient.Set("campaign", txBlast.Id)
			recipient.Set("lead", person.LeadID)
			recipient.Set("name", person.Name)
			recipient.Set("email", strings.TrimSpace(person.Email))
			recipient.Set("sent", false)
			recipient.Set("failed", false)
			if err := tx.Save(recipient); err != nil {
				return err
			}
			added++
		}
		txBlast.Set("total_recipients", added)
		return tx.Save(txBlast)
	})
	if err != nil {
		return e.InternalServerError("Could not attach the list recipients.", err)
	}
	return e.JSON(http.StatusOK, map[string]int{"added": added, "skipped": len(people) - added, "excluded": listMemberCount(e.App, input.ListID) - len(people)})
}
