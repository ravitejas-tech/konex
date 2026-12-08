package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(addKnowledgeBuckets, nil)
}

// Every AI flow reads all buckets; the bucket only says which flow an entry was written for.
var knowledgeBuckets = []string{"campaigns", "email_templates"}

// Restates rules already in the campaign bucket in email terms, so nothing here is new fact.
var emailKnowledgeSeeds = []brandKnowledgeSeed{
	{"Email goal and call to action", "channels", `Every email supports thob's own lead generation. Use one call to action per email; prefer "book a consultation". Never sell a client's products and never state prices.`},
	{"Email voice and structure", "voice", `Write like a person, not a newsletter: a short, specific subject line, a first line about the recipient's business rather than about thob, two or three short paragraphs, then the call to action. Confident and concise, no hype, buzzwords or exclamation marks.`},
	{"Sender and signature", "rules", `Emails are signed by the logged-in user who writes them, followed by "thob 3D studios". Never invent a sender name, title or phone number.`},
}

// addKnowledgeBuckets splits brand_knowledge into a campaign bucket and an email template
// bucket, and links learned email entries back to the template they came from.
func addKnowledgeBuckets(app core.App) error {
	knowledge, err := app.FindCollectionByNameOrId("brand_knowledge")
	if err != nil {
		return err
	}
	if knowledge.Fields.GetByName("bucket") != nil {
		return nil
	}
	templates, err := app.FindCollectionByNameOrId("email_templates")
	if err != nil {
		return err
	}
	knowledge.Fields.Add(
		&core.SelectField{Name: "bucket", Values: knowledgeBuckets, MaxSelect: 1},
		// Deleting the template keeps the lesson, so the link is not cascading.
		&core.RelationField{Name: "email_template", CollectionId: templates.Id, MaxSelect: 1},
	)
	if err := app.Save(knowledge); err != nil {
		return fmt.Errorf("add knowledge buckets: %w", err)
	}
	if _, err := app.DB().NewQuery("UPDATE brand_knowledge SET bucket = 'campaigns' WHERE bucket = '' OR bucket IS NULL").Execute(); err != nil {
		return fmt.Errorf("assign existing knowledge to the campaign bucket: %w", err)
	}
	for i, seed := range emailKnowledgeSeeds {
		record := core.NewRecord(knowledge)
		record.Set("title", seed.title)
		record.Set("category", seed.category)
		record.Set("content", seed.content)
		record.Set("source", "manual")
		record.Set("bucket", "email_templates")
		record.Set("is_active", true)
		record.Set("sort_order", i*10)
		if err := app.Save(record); err != nil {
			return fmt.Errorf("seed email knowledge %q: %w", seed.title, err)
		}
	}
	return nil
}
