package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

type RelationDefinition struct {
	SourceField      string
	Field            string
	TargetCollection string
}

type collectionRelations struct {
	collection string
	relations  []RelationDefinition
}

var nativeRelations = []collectionRelations{
	{collection: "calendar_entries", relations: []RelationDefinition{{SourceField: "campaign_id", Field: "campaign", TargetCollection: "marketing_campaigns"}}},
	{collection: "email_blasts", relations: []RelationDefinition{{SourceField: "sender_account_id", Field: "sender_account", TargetCollection: "sender_accounts"}}},
	{collection: "email_blast_leads", relations: []RelationDefinition{
		{SourceField: "campaign_id", Field: "campaign", TargetCollection: "email_blasts"},
		{SourceField: "lead_id", Field: "lead", TargetCollection: "leads"},
	}},
	{collection: "proposals", relations: []RelationDefinition{
		{SourceField: "lead_id", Field: "lead", TargetCollection: "leads"},
		{SourceField: "deal_id", Field: "deal", TargetCollection: "deals"},
		{SourceField: "sender_account_id", Field: "sender_account", TargetCollection: "sender_accounts"},
		{SourceField: "template_id", Field: "template", TargetCollection: "email_templates"},
	}},
	{collection: "proposal_activities", relations: []RelationDefinition{{SourceField: "proposal_id", Field: "proposal", TargetCollection: "proposals"}}},
	{collection: "proposal_versions", relations: []RelationDefinition{{SourceField: "proposal_id", Field: "proposal", TargetCollection: "proposals"}}},
	{collection: "deals", relations: []RelationDefinition{{SourceField: "lead_id", Field: "lead", TargetCollection: "leads"}}},
	{collection: "deal_tasks", relations: []RelationDefinition{{SourceField: "deal_id", Field: "deal", TargetCollection: "deals"}}},
	{collection: "deal_activities", relations: []RelationDefinition{{SourceField: "deal_id", Field: "deal", TargetCollection: "deals"}}},
	{collection: "lead_list_members", relations: []RelationDefinition{
		{SourceField: "list_id", Field: "list", TargetCollection: "lead_lists"},
		{SourceField: "lead_id", Field: "lead", TargetCollection: "leads"},
	}},
	{collection: "lead_vpi_answers", relations: []RelationDefinition{
		{SourceField: "lead_id", Field: "lead", TargetCollection: "leads"},
		{SourceField: "question_id", Field: "question", TargetCollection: "vpi_questions"},
		{SourceField: "option_id", Field: "option", TargetCollection: "vpi_options"},
	}},
	{collection: "lead_vpi_scores", relations: []RelationDefinition{{SourceField: "lead_id", Field: "lead", TargetCollection: "leads"}}},
	{collection: "vpi_questions", relations: []RelationDefinition{{SourceField: "category_id", Field: "category", TargetCollection: "vpi_categories"}}},
	{collection: "vpi_options", relations: []RelationDefinition{{SourceField: "question_id", Field: "question", TargetCollection: "vpi_questions"}}},
}

func RelationsForCollection(name string) []RelationDefinition {
	for _, group := range nativeRelations {
		if group.collection == name {
			return group.relations
		}
	}
	return nil
}

func init() {
	m.Register(func(app core.App) error {
		for _, group := range nativeRelations {
			collection, err := app.FindCollectionByNameOrId(group.collection)
			if err != nil {
				return fmt.Errorf("find collection %q for relations: %w", group.collection, err)
			}
			for _, relation := range group.relations {
				if collection.Fields.GetByName(relation.Field) != nil {
					continue
				}
				target, err := app.FindCollectionByNameOrId(relation.TargetCollection)
				if err != nil {
					return fmt.Errorf("find relation target collection %q: %w", relation.TargetCollection, err)
				}
				collection.Fields.Add(&core.RelationField{
					Name:         relation.Field,
					CollectionId: target.Id,
					MaxSelect:    1,
				})
			}
			if err := app.Save(collection); err != nil {
				return fmt.Errorf("save relations for collection %q: %w", group.collection, err)
			}
		}
		return nil
	}, nil)
}
