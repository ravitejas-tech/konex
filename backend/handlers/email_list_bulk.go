package handlers

import (
	"database/sql"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

const (
	// listableLeadSQL is what makes a lead eligible for a list and its blasts: it needs an address
	// and must not have unsubscribed. Aliased as l.
	listableLeadSQL = "TRIM(l.email) != '' AND l.status != 'unsubscribed'"
	// newMemberIDSQL generates a record id the way PocketBase does, for rows inserted in bulk.
	newMemberIDSQL = "'r' || lower(hex(randomblob(7)))"
	sqlChunkSize   = 400
	maxPastedLines = 20000
	leadPageSize   = 20
)

// listAddResult reports a bulk addition: leads newly in the list, leads that already were, and
// leads that cannot be emailed (no address, unsubscribed, or no longer exist).
type listAddResult struct {
	Added         int `json:"added"`
	AlreadyInList int `json:"already_in_list"`
	Excluded      int `json:"excluded"`
}

// leadFilter narrows the lead base. Every field is optional and they combine with AND.
type leadFilter struct {
	Q        string `json:"q"`
	Status   string `json:"status"`
	Tag      string `json:"tag"`
	Industry string `json:"industry"`
	Country  string `json:"country"`
	Category string `json:"category"`
	Source   string `json:"source"`
}

func leadFilterFromQuery(e *core.RequestEvent) leadFilter {
	q := e.Request.URL.Query()
	return leadFilter{
		Q: q.Get("q"), Status: q.Get("status"), Tag: q.Get("tag"), Industry: q.Get("industry"),
		Country: q.Get("country"), Category: q.Get("category"), Source: q.Get("source"),
	}
}

// where renders the filter as a SQL condition on leads aliased as l.
func (f leadFilter) where() (string, dbx.Params) {
	conditions := []string{"1 = 1"}
	params := dbx.Params{}
	for column, value := range map[string]string{
		"status": f.Status, "tag": f.Tag, "industry": f.Industry, "country": f.Country, "category": f.Category, "source": f.Source,
	} {
		if value = strings.TrimSpace(value); value != "" {
			conditions = append(conditions, "l."+column+" = {:f_"+column+"}")
			params["f_"+column] = value
		}
	}
	if q := strings.ToLower(strings.TrimSpace(f.Q)); q != "" {
		conditions = append(conditions, "(LOWER(l.name) LIKE {:f_q} OR LOWER(l.email) LIKE {:f_q} OR LOWER(l.company) LIKE {:f_q})")
		params["f_q"] = "%" + q + "%"
	}
	return strings.Join(conditions, " AND "), params
}

type leadBrowseRow struct {
	LeadID   string `db:"lead_id" json:"lead_id"`
	Name     string `db:"name" json:"name"`
	Email    string `db:"email" json:"email"`
	Company  string `db:"company" json:"company"`
	Industry string `db:"industry" json:"industry"`
	Country  string `db:"country" json:"country"`
	Status   string `db:"status" json:"status"`
	InList   bool   `db:"in_list" json:"in_list"`
	Listable bool   `db:"listable" json:"listable"`
}

// browseListLeads pages through the lead base with filters, flagging which leads are already in the
// list, and counts how many matches a bulk "add all" would add.
func browseListLeads(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	listID := e.Request.URL.Query().Get("list_id")
	page := 1
	if n, err := parsePositiveInt(e.Request.URL.Query().Get("page")); err == nil {
		page = n
	}
	where, params := leadFilterFromQuery(e).where()
	params["list"] = listID
	params["limit"] = leadPageSize
	params["offset"] = (page - 1) * leadPageSize
	inList := "EXISTS (SELECT 1 FROM lead_list_members m WHERE m.list = {:list} AND m.lead = l.id)"

	var counts struct {
		Total   int `db:"total"`
		Addable int `db:"addable"`
	}
	err := e.App.DB().NewQuery("SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN " + listableLeadSQL + " AND NOT " + inList +
		" THEN 1 ELSE 0 END), 0) AS addable FROM leads l WHERE " + where).Bind(params).One(&counts)
	if err != nil {
		return e.InternalServerError("Could not load leads.", err)
	}
	var rows []leadBrowseRow
	err = e.App.DB().NewQuery("SELECT l.id AS lead_id, l.name, l.email, l.company, l.industry, l.country, l.status, " +
		inList + " AS in_list, (" + listableLeadSQL + ") AS listable FROM leads l WHERE " + where +
		" ORDER BY l.name COLLATE NOCASE, l.id LIMIT {:limit} OFFSET {:offset}").Bind(params).All(&rows)
	if err != nil {
		return e.InternalServerError("Could not load leads.", err)
	}
	if rows == nil {
		rows = []leadBrowseRow{}
	}
	return e.JSON(http.StatusOK, map[string]any{
		"items": rows, "page": page, "per_page": leadPageSize, "total": counts.Total, "addable": counts.Addable,
	})
}

// listLeadFilterOptions returns the distinct values to offer in the lead filters.
func listLeadFilterOptions(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "email_blasts"); err != nil {
		return err
	}
	out := map[string][]string{}
	for key, column := range map[string]string{
		"statuses": "status", "industries": "industry", "countries": "country",
		"categories": "category", "sources": "source", "tags": "tag",
	} {
		var values []string
		err := e.App.DB().NewQuery("SELECT DISTINCT TRIM(" + column + ") AS v FROM leads WHERE TRIM(" + column +
			") != '' ORDER BY v COLLATE NOCASE LIMIT 500").Column(&values)
		if err != nil {
			return e.InternalServerError("Could not load lead filters.", err)
		}
		if values == nil {
			values = []string{}
		}
		out[key] = values
	}
	return e.JSON(http.StatusOK, out)
}

// addLeadIDsToList adds the given leads that are eligible and not already members, in bulk.
func addLeadIDsToList(tx core.App, listID string, leadIDs []string) (listAddResult, error) {
	var result listAddResult
	unique := make([]string, 0, len(leadIDs))
	seen := make(map[string]struct{}, len(leadIDs))
	for _, id := range leadIDs {
		if _, dup := seen[id]; !dup && id != "" {
			seen[id] = struct{}{}
			unique = append(unique, id)
		}
	}
	eligible := 0
	for start := 0; start < len(unique); start += sqlChunkSize {
		chunk := unique[start:min(start+sqlChunkSize, len(unique))]
		placeholders, params := inClause("id", chunk)
		params["list"] = listID
		var count struct {
			N int `db:"n"`
		}
		if err := tx.DB().NewQuery("SELECT COUNT(*) AS n FROM leads l WHERE l.id IN (" + placeholders + ") AND " + listableLeadSQL).
			Bind(params).One(&count); err != nil {
			return result, err
		}
		eligible += count.N
		res, err := tx.DB().NewQuery("INSERT OR IGNORE INTO lead_list_members (id, list, lead) SELECT " + newMemberIDSQL +
			", {:list}, l.id FROM leads l WHERE l.id IN (" + placeholders + ") AND " + listableLeadSQL).Bind(params).Execute()
		if err != nil {
			return result, err
		}
		n, _ := res.RowsAffected()
		result.Added += int(n)
	}
	result.AlreadyInList = eligible - result.Added
	result.Excluded = len(unique) - eligible
	return result, nil
}

func inClause(prefix string, values []string) (string, dbx.Params) {
	params := dbx.Params{}
	names := make([]string, len(values))
	for i, value := range values {
		key := prefix + string(rune('a'+i/26/26%26)) + string(rune('a'+i/26%26)) + string(rune('a'+i%26))
		names[i] = "{:" + key + "}"
		params[key] = value
	}
	return strings.Join(names, ","), params
}

// addEmailListMembersByFilter adds every lead matching the filters, so a list of thousands does not
// need thousands of clicks.
func addEmailListMembersByFilter(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	var filter leadFilter
	if err := e.BindBody(&filter); err != nil {
		return e.BadRequestError("Invalid request.", err)
	}
	where, params := filter.where()
	params["list"] = list.Id
	var matched struct {
		N int `db:"n"`
	}
	if err := e.App.DB().NewQuery("SELECT COUNT(*) AS n FROM leads l WHERE " + where).Bind(params).One(&matched); err != nil {
		return e.InternalServerError("Could not count matching leads.", err)
	}
	var added int64
	err = e.App.RunInTransaction(func(tx core.App) error {
		res, err := tx.DB().NewQuery("INSERT OR IGNORE INTO lead_list_members (id, list, lead) SELECT " + newMemberIDSQL +
			", {:list}, l.id FROM leads l WHERE " + where + " AND " + listableLeadSQL).Bind(params).Execute()
		if err != nil {
			return err
		}
		added, _ = res.RowsAffected()
		return nil
	})
	if err != nil {
		return e.InternalServerError("Could not add the matching leads.", err)
	}
	var eligible struct {
		N int `db:"n"`
	}
	if err := e.App.DB().NewQuery("SELECT COUNT(*) AS n FROM leads l WHERE " + where + " AND " + listableLeadSQL).Bind(params).One(&eligible); err != nil {
		return e.InternalServerError("Could not count matching leads.", err)
	}
	return e.JSON(http.StatusOK, listAddResult{
		Added: int(added), AlreadyInList: eligible.N - int(added), Excluded: matched.N - eligible.N,
	})
}

var pastedEmail = regexp.MustCompile(`[A-Za-z0-9._%+'\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}`)

// pasteEmailListMembers adds leads by pasted email addresses (one per line, or separated by commas,
// spaces or semicolons). Addresses that are not leads yet are only created when asked to.
func pasteEmailListMembers(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	var input struct {
		Text          string `json:"text"`
		CreateMissing bool   `json:"create_missing"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid request.", err)
	}
	found := pastedEmail.FindAllString(input.Text, maxPastedLines+1)
	if len(found) == 0 {
		return e.BadRequestError("No email addresses found in the pasted text.", nil)
	}
	if len(found) > maxPastedLines {
		return e.BadRequestError("Paste at most 20,000 addresses at a time.", nil)
	}
	addresses := make([]string, 0, len(found))
	seen := make(map[string]struct{}, len(found))
	for _, address := range found {
		lower := strings.ToLower(address)
		if _, dup := seen[lower]; !dup {
			seen[lower] = struct{}{}
			addresses = append(addresses, lower)
		}
	}

	var result listAddResult
	var created int
	var notFound []string
	err = e.App.RunInTransaction(func(tx core.App) error {
		leadIDs := make([]string, 0, len(addresses))
		known := make(map[string]struct{}, len(addresses))
		for start := 0; start < len(addresses); start += sqlChunkSize {
			chunk := addresses[start:min(start+sqlChunkSize, len(addresses))]
			placeholders, params := inClause("em", chunk)
			var rows []struct {
				ID    string `db:"id"`
				Email string `db:"email"`
			}
			if err := tx.DB().NewQuery("SELECT id, LOWER(TRIM(email)) AS email FROM leads WHERE LOWER(TRIM(email)) IN (" + placeholders + ")").
				Bind(params).All(&rows); err != nil {
				return err
			}
			for _, row := range rows {
				leadIDs = append(leadIDs, row.ID)
				known[row.Email] = struct{}{}
			}
		}
		leads, err := tx.FindCollectionByNameOrId("leads")
		if err != nil {
			return err
		}
		for _, address := range addresses {
			if _, ok := known[address]; ok {
				continue
			}
			if !input.CreateMissing {
				notFound = append(notFound, address)
				continue
			}
			lead := core.NewRecord(leads)
			lead.Set("name", strings.SplitN(address, "@", 2)[0])
			lead.Set("email", address)
			lead.Set("source", "list_import")
			lead.Set("status", "new")
			if err := tx.Save(lead); err != nil {
				return err
			}
			created++
			leadIDs = append(leadIDs, lead.Id)
		}
		var addErr error
		result, addErr = addLeadIDsToList(tx, list.Id, leadIDs)
		return addErr
	})
	if err != nil {
		return e.InternalServerError("Could not add the pasted addresses.", err)
	}
	sample := notFound[:min(len(notFound), 20)]
	return e.JSON(http.StatusOK, map[string]any{
		"added": result.Added, "already_in_list": result.AlreadyInList, "excluded": result.Excluded,
		"new_leads": created, "not_found": len(notFound), "not_found_sample": sample,
	})
}

// copyEmailListMembers adds every eligible member of another list.
func copyEmailListMembers(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	var input struct {
		SourceListID string `json:"source_list_id"`
	}
	if err := e.BindBody(&input); err != nil || input.SourceListID == "" {
		return e.BadRequestError("Choose a list to copy from.", nil)
	}
	if input.SourceListID == list.Id {
		return e.BadRequestError("Choose a different list to copy from.", nil)
	}
	if _, err := e.App.FindRecordById("lead_lists", input.SourceListID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return e.NotFoundError("The list to copy from was not found.", nil)
		}
		return e.InternalServerError("Could not load the list.", err)
	}
	params := dbx.Params{"list": list.Id, "src": input.SourceListID}
	var result listAddResult
	err = e.App.RunInTransaction(func(tx core.App) error {
		res, err := tx.DB().NewQuery("INSERT OR IGNORE INTO lead_list_members (id, list, lead) SELECT " + newMemberIDSQL +
			", {:list}, l.id FROM lead_list_members m JOIN leads l ON l.id = m.lead WHERE m.list = {:src} AND " + listableLeadSQL).
			Bind(params).Execute()
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		result.Added = int(n)
		var eligible struct {
			N int `db:"n"`
		}
		if err := tx.DB().NewQuery("SELECT COUNT(*) AS n FROM lead_list_members m JOIN leads l ON l.id = m.lead WHERE m.list = {:src} AND " + listableLeadSQL).
			Bind(params).One(&eligible); err != nil {
			return err
		}
		var total struct {
			N int `db:"n"`
		}
		if err := tx.DB().NewQuery("SELECT COUNT(*) AS n FROM lead_list_members WHERE list = {:src}").Bind(params).One(&total); err != nil {
			return err
		}
		result.AlreadyInList = eligible.N - result.Added
		result.Excluded = total.N - eligible.N
		return nil
	})
	if err != nil {
		return e.InternalServerError("Could not copy the list.", err)
	}
	return e.JSON(http.StatusOK, result)
}

// removeEmailListMembers removes the given leads from the list, or every member with all=true.
func removeEmailListMembers(e *core.RequestEvent) error {
	list, err := findEmailList(e)
	if list == nil {
		return err
	}
	var input struct {
		LeadIDs []string `json:"lead_ids"`
		All     bool     `json:"all"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid request.", err)
	}
	if !input.All && (len(input.LeadIDs) == 0 || len(input.LeadIDs) > maxLeadsPerAddition) {
		return e.BadRequestError("Choose the leads to remove.", nil)
	}
	removed := int64(0)
	err = e.App.RunInTransaction(func(tx core.App) error {
		if input.All {
			res, err := tx.DB().NewQuery("DELETE FROM lead_list_members WHERE list = {:list}").Bind(dbx.Params{"list": list.Id}).Execute()
			if err != nil {
				return err
			}
			removed, _ = res.RowsAffected()
			return nil
		}
		for start := 0; start < len(input.LeadIDs); start += sqlChunkSize {
			chunk := input.LeadIDs[start:min(start+sqlChunkSize, len(input.LeadIDs))]
			placeholders, params := inClause("id", chunk)
			params["list"] = list.Id
			res, err := tx.DB().NewQuery("DELETE FROM lead_list_members WHERE list = {:list} AND lead IN (" + placeholders + ")").Bind(params).Execute()
			if err != nil {
				return err
			}
			n, _ := res.RowsAffected()
			removed += n
		}
		return nil
	})
	if err != nil {
		return e.InternalServerError("Could not remove the leads.", err)
	}
	return e.JSON(http.StatusOK, map[string]int{"removed": int(removed)})
}
