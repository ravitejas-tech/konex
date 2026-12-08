package migrations

import (
	"database/sql"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

const ImportMappingsCollection = "migration_mappings"

func FindImportedRecord(app core.App, collection, sourceID string) (*core.Record, error) {
	mapping, err := app.FindFirstRecordByFilter(ImportMappingsCollection,
		"collection_name = {:collection} && source_id = {:source}",
		dbx.Params{"collection": collection, "source": sourceID})
	if err != nil {
		return nil, err
	}
	return app.FindRecordById(collection, mapping.GetString("record_id"))
}

func SaveImportMapping(app core.App, collection, sourceID, recordID string) error {
	mapping, err := app.FindFirstRecordByFilter(ImportMappingsCollection,
		"collection_name = {:collection} && source_id = {:source}",
		dbx.Params{"collection": collection, "source": sourceID})
	if errors.Is(err, sql.ErrNoRows) {
		c, err := app.FindCollectionByNameOrId(ImportMappingsCollection)
		if err != nil {
			return err
		}
		mapping = core.NewRecord(c)
	} else if err != nil {
		return err
	} else if mapping.GetString("record_id") != recordID {
		return fmt.Errorf("import mapping conflict for %s/%s", collection, sourceID)
	}
	mapping.Set("collection_name", collection)
	mapping.Set("source_id", sourceID)
	mapping.Set("record_id", recordID)
	return app.Save(mapping)
}

func ImportedProposalStoragePath(sourceID, slug string) string {
	if slug != "" {
		sourceID += "-" + slug
	}
	return "scoutr/proposals/" + sourceID
}

func init() {
	m.Register(migrateNativeRecordIDs, nil)
}

func migrateNativeRecordIDs(app core.App) error {
	return app.RunInTransaction(func(tx core.App) error {
		mappings := core.NewBaseCollection(ImportMappingsCollection)
		mappings.Fields.Add(
			&core.TextField{Name: "collection_name", Required: true},
			&core.TextField{Name: "source_id", Required: true},
			&core.TextField{Name: "record_id", Required: true},
		)
		mappings.AddIndex("idx_migration_source", true, "collection_name,source_id", "")
		if err := tx.Save(mappings); err != nil {
			return fmt.Errorf("create private import mappings: %w", err)
		}
		// Preserve all mappings before resolving foreign keys in any collection.
		for _, definition := range nativeCollections {
			records, err := tx.FindAllRecords(definition.name)
			if err != nil {
				return err
			}
			for _, record := range records {
				if sourceID := record.GetString("legacy_id"); sourceID != "" {
					if err := SaveImportMapping(tx, definition.name, sourceID, record.Id); err != nil {
						return err
					}
				}
			}
		}
		proposals, err := tx.FindCollectionByNameOrId("proposals")
		if err != nil {
			return err
		}
		proposals.Fields.Add(&core.TextField{Name: "storage_path", Max: 1024})
		if err := tx.Save(proposals); err != nil {
			return err
		}
		for _, definition := range nativeCollections {
			collection, err := tx.FindCollectionByNameOrId(definition.name)
			if err != nil {
				return err
			}
			relations := RelationsForCollection(definition.name)
			records, err := tx.FindAllRecords(collection)
			if err != nil {
				return err
			}
			for _, record := range records {
				for _, relation := range relations {
					if id := record.GetString(relation.Field); id != "" {
						if _, err := tx.FindRecordById(relation.TargetCollection, id); err != nil {
							return fmt.Errorf("verify %s/%s.%s: %w", definition.name, record.Id, relation.Field, err)
						}
						continue
					}
					if sourceID := record.GetInt(relation.SourceField); sourceID != 0 {
						target, err := FindImportedRecord(tx, relation.TargetCollection, fmt.Sprint(sourceID))
						if err != nil {
							return fmt.Errorf("resolve %s/%s.%s before removing numeric fields: %w", definition.name, record.Id, relation.Field, err)
						}
						record.Set(relation.Field, target.Id)
					}
				}
				if definition.name == "proposals" {
					sourceID := record.GetString("legacy_id")
					if sourceID == "" {
						sourceID = record.Id
					}
					record.Set("storage_path", ImportedProposalStoragePath(sourceID, record.GetString("folder_slug")))
				}
				if err := tx.Save(record); err != nil {
					return err
				}
			}
			removed := []string{"legacy_id"}
			for _, relation := range relations {
				removed = append(removed, relation.SourceField)
			}
			for _, field := range removed {
				collection.Fields.RemoveByName(field)
				pattern := regexp.MustCompile(`\b` + regexp.QuoteMeta(field) + `\b`)
				indexes := collection.Indexes[:0]
				for _, index := range collection.Indexes {
					if !pattern.MatchString(index) {
						indexes = append(indexes, index)
					}
				}
				collection.Indexes = indexes
			}
			if definition.name == "proposal_versions" {
				collection.AddIndex("idx_proposal_version", true, "proposal,version_number", "proposal != ''")
			}
			if err := tx.Save(collection); err != nil {
				return fmt.Errorf("remove compatibility fields from %s: %w", definition.name, err)
			}
		}
		if err := RewriteImportedNotificationLinks(tx); err != nil {
			return err
		}
		staging, err := tx.FindCollectionByNameOrId("legacy_records")
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		count, err := tx.CountRecords(staging)
		if err != nil {
			return err
		}
		if count != 0 {
			return fmt.Errorf("legacy_records contains %d staging rows; finish importing these before removing the staging collection", count)
		}
		return tx.Delete(staging)
	})
}

func RewriteImportedNotificationLinks(app core.App) error {
	records, err := app.FindAllRecords("notifications")
	if err != nil {
		return err
	}
	for _, record := range records {
		link := record.GetString("link")
		if !strings.HasPrefix(link, "/proposals/") {
			continue
		}
		sourceID := strings.TrimPrefix(link, "/proposals/")
		if !regexp.MustCompile(`^[0-9]+$`).MatchString(sourceID) {
			continue
		}
		target, err := FindImportedRecord(app, "proposals", sourceID)
		if errors.Is(err, sql.ErrNoRows) {
			// Deleted proposals have no replacement destination.
			app.Logger().Warn("Clearing notification link to deleted proposal", "notification", record.Id, "source_id", sourceID)
			record.Set("link", "")
		} else if err != nil {
			return err
		} else {
			record.Set("link", "/proposals/"+target.Id)
		}
		if err := app.Save(record); err != nil {
			return err
		}
	}
	return nil
}
