package migrations

import (
	"fmt"
	"strings"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// timestampSQL converts the legacy text timestamps to PocketBase's datetime format.
const timestampSQL = "strftime('%Y-%m-%d %H:%M:%fZ', ?)"

func init() {
	m.Register(useNativeTimestampsAndUserName, nil)
}

// useNativeTimestampsAndUserName replaces the hand-rolled text created_at/updated_at
// columns with native autodate created/updated fields (keeping their values) and
// folds users.full_name into the built-in users.name field.
func useNativeTimestampsAndUserName(app core.App) error {
	return app.RunInTransaction(func(tx core.App) error {
		collections, err := tx.FindAllCollections(core.CollectionTypeBase, core.CollectionTypeAuth)
		if err != nil {
			return err
		}
		for _, collection := range collections {
			if collection.System {
				continue
			}
			if err := migrateTimestamps(tx, collection); err != nil {
				return fmt.Errorf("migrate timestamps of %q: %w", collection.Name, err)
			}
		}
		return mergeUserName(tx)
	})
}

func migrateTimestamps(app core.App, collection *core.Collection) error {
	type pair struct {
		legacy, native string
		onUpdate       bool
	}
	var pending []pair
	for _, p := range []pair{{"created_at", "created", false}, {"updated_at", "updated", true}} {
		if collection.Fields.GetByName(p.legacy) == nil {
			continue
		}
		pending = append(pending, p)
		if collection.Fields.GetByName(p.native) == nil {
			collection.Fields.Add(&core.AutodateField{Name: p.native, OnCreate: true, OnUpdate: p.onUpdate})
		}
	}
	if len(pending) == 0 {
		return nil
	}
	if err := app.Save(collection); err != nil {
		return err
	}
	for _, p := range pending {
		legacy := strings.Replace(timestampSQL, "?", "`"+p.legacy+"`", 1)
		_, err := app.DB().NewQuery(fmt.Sprintf(
			"UPDATE {{%s}} SET `%s` = %s WHERE `%s` != '' AND %s IS NOT NULL",
			collection.Name, p.native, legacy, p.legacy, legacy,
		)).Execute()
		if err != nil {
			return fmt.Errorf("copy %s into %s: %w", p.legacy, p.native, err)
		}
		collection.Fields.RemoveByName(p.legacy)
	}
	return app.Save(collection)
}

func mergeUserName(app core.App) error {
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		return err
	}
	if users.Fields.GetByName("full_name") != nil {
		_, err := app.DB().NewQuery(
			"UPDATE {{users}} SET name = substr(full_name, 1, 255) WHERE full_name != ''",
		).Execute()
		if err != nil {
			return fmt.Errorf("copy users.full_name into users.name: %w", err)
		}
		users.Fields.RemoveByName("full_name")
	}
	users.Fields.RemoveByName("avatar")
	return app.Save(users)
}
