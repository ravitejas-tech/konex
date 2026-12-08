package handlers

import (
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

type postReviewRequest struct {
	EntryID      string   `json:"entry_id"`
	PostIDs      []string `json:"post_ids"`
	Action       string   `json:"action"`
	Note         string   `json:"note"`
	ScheduledAt  string   `json:"scheduled_at"`
	PublishedURL string   `json:"published_url"`
}

// postTransitions is the post lifecycle: for each action, the statuses a post may move from.
// Content (draft, rejected) -> Approval (in_review) -> Publish (approved, scheduled) -> published.
var postTransitions = map[string][]string{
	"submit":     {"draft", "rejected"},
	"approve":    {"draft", "in_review", "rejected"},
	"reject":     {"in_review", "approved"},
	"reopen":     {"approved", "rejected"},
	"schedule":   {"approved", "scheduled"},
	"unschedule": {"scheduled"},
	"publish":    {"approved", "scheduled"},
}

var actionVerbs = map[string]string{
	"submit": "submitted for approval", "approve": "approved", "reject": "sent back", "reopen": "reopened",
	"schedule": "scheduled", "unschedule": "unscheduled", "publish": "marked as published",
}

func RegisterCalendarApproval(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.POST("/api/calendar/posts/review", reviewCalendarPosts).Bind(apis.RequireAuth("users"), apis.BodyLimit(1<<16))
		return e.Next()
	})

	// An approval is of the exact text that was reviewed: editing an approved post sends it back to review.
	app.OnRecordUpdate("social_posts").BindFunc(func(e *core.RecordEvent) error {
		original := e.Record.Original()
		if original != nil && e.Record.GetString("status") == "approved" && original.GetString("status") == "approved" {
			for _, field := range []string{"copy", "visual_brief", "hashtags", "format"} {
				if e.Record.GetString(field) != original.GetString(field) {
					e.Record.Set("status", "in_review")
					e.Record.Set("approved_by", "")
					e.Record.Set("approved_at", "")
					break
				}
			}
		}
		return e.Next()
	})

	// AI-written entries cannot be scheduled or published until every one of their posts has a human approval.
	app.OnRecordUpdate("calendar_entries").BindFunc(func(e *core.RecordEvent) error {
		status := e.Record.GetString("status")
		if !e.Record.GetBool("ai_generated") || (status != "scheduled" && status != "published") {
			return e.Next()
		}
		posts, err := e.App.FindRecordsByFilter("social_posts", "entry = {:entry}", "", 0, 0, map[string]any{"entry": e.Record.Id})
		if err != nil {
			return err
		}
		for _, post := range posts {
			if !slices.Contains([]string{"approved", "scheduled", "published"}, post.GetString("status")) {
				return apis.NewBadRequestError("An AI-written entry needs a human to approve every post before it can be scheduled or published.", nil)
			}
		}
		return e.Next()
	})
}

// reviewCalendarPosts is the only way to move a post between stages, so every approval,
// schedule and publication carries the name of the human who made it.
func reviewCalendarPosts(e *core.RequestEvent) error {
	var input postReviewRequest
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid review request.", err)
	}
	if err := RequireUserModule(e, "calendar"); err != nil {
		return err
	}
	allowedFrom, known := postTransitions[input.Action]
	if !known {
		return e.BadRequestError("Unknown action.", nil)
	}
	note := strings.TrimSpace(input.Note)
	if input.Action == "reject" && note == "" {
		return e.BadRequestError("Say what needs to change.", nil)
	}
	var scheduledAt types.DateTime
	if input.Action == "schedule" {
		parsed, err := types.ParseDateTime(input.ScheduledAt)
		if err != nil || parsed.IsZero() {
			return e.BadRequestError("Pick a date and time to schedule the post.", nil)
		}
		scheduledAt = parsed
	}
	publishedURL := strings.TrimSpace(input.PublishedURL)
	if publishedURL != "" {
		parsed, err := url.ParseRequestURI(publishedURL)
		if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.Host == "" {
			return e.BadRequestError("The live post link must be a full http(s) URL.", nil)
		}
	}

	var posts []*core.Record
	var err error
	switch {
	case input.EntryID != "":
		posts, err = e.App.FindRecordsByFilter("social_posts", "entry = {:entry}", "", 0, 0, map[string]any{"entry": input.EntryID})
	case len(input.PostIDs) > 0 && len(input.PostIDs) <= 50:
		posts, err = e.App.FindRecordsByIds("social_posts", input.PostIDs)
	default:
		return e.BadRequestError("Send an entry_id or up to 50 post_ids.", nil)
	}
	if err != nil {
		return e.InternalServerError("Could not load the posts.", err)
	}
	if len(posts) == 0 {
		return e.NotFoundError("No posts found.", nil)
	}

	changed := 0
	entries := map[string]bool{}
	username := e.Auth.GetString("username")
	err = e.App.RunInTransaction(func(tx core.App) error {
		for _, post := range posts {
			if !slices.Contains(allowedFrom, post.GetString("status")) {
				continue
			}
			if (input.Action == "approve" || input.Action == "submit") && strings.TrimSpace(post.GetString("copy")) == "" {
				continue
			}
			applyPostAction(post, input.Action, username, note, scheduledAt, publishedURL)
			if err := tx.Save(post); err != nil {
				return err
			}
			entries[post.GetString("entry")] = true
			changed++
		}
		for entryID := range entries {
			if err := syncEntryStatus(tx, entryID); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return e.InternalServerError("Could not save the review.", err)
	}
	if changed == 0 {
		message := fmt.Sprintf("Nothing was %s.", actionVerbs[input.Action])
		if len(posts) == 1 {
			message = fmt.Sprintf("A post that is %s cannot be %s.", strings.ReplaceAll(posts[0].GetString("status"), "_", " "), actionVerbs[input.Action])
		}
		return e.JSON(http.StatusConflict, map[string]string{"message": message})
	}
	return e.JSON(http.StatusOK, map[string]int{"updated": changed})
}

func applyPostAction(post *core.Record, action, username, note string, scheduledAt types.DateTime, publishedURL string) {
	clearApproval := func() {
		post.Set("approved_by", "")
		post.Set("approved_at", "")
	}
	switch action {
	case "submit", "reopen":
		post.Set("status", "in_review")
		clearApproval()
	case "approve":
		post.Set("status", "approved")
		post.Set("approved_by", username)
		post.Set("approved_at", types.NowDateTime())
		post.Set("review_note", "")
	case "reject":
		post.Set("status", "rejected")
		post.Set("review_note", note)
		post.Set("scheduled_at", "")
		clearApproval()
	case "schedule":
		post.Set("status", "scheduled")
		post.Set("scheduled_at", scheduledAt)
	case "unschedule":
		post.Set("status", "approved")
		post.Set("scheduled_at", "")
	case "publish":
		post.Set("status", "published")
		post.Set("published_at", types.NowDateTime())
		post.Set("published_by", username)
		post.Set("published_url", publishedURL)
	}
}

// syncEntryStatus keeps a calendar entry's status in step with its posts: published once every
// post is live, scheduled once every post is scheduled or live, and back in progress otherwise.
func syncEntryStatus(tx core.App, entryID string) error {
	entry, err := tx.FindRecordById("calendar_entries", entryID)
	if err != nil {
		return nil // the entry was deleted; nothing to keep in step
	}
	posts, err := tx.FindRecordsByFilter("social_posts", "entry = {:entry}", "", 0, 0, map[string]any{"entry": entryID})
	if err != nil || len(posts) == 0 {
		return err
	}
	allPublished, allScheduled := true, true
	for _, post := range posts {
		status := post.GetString("status")
		allPublished = allPublished && status == "published"
		allScheduled = allScheduled && (status == "scheduled" || status == "published")
	}
	next := entry.GetString("status")
	switch {
	case allPublished:
		next = "published"
	case allScheduled:
		next = "scheduled"
	case next == "scheduled" || next == "published":
		next = "in_progress"
	}
	if next == entry.GetString("status") {
		return nil
	}
	entry.Set("status", next)
	return tx.Save(entry)
}
