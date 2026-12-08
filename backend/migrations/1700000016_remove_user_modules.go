package migrations

import (
	"fmt"
	"strings"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(removeUserModules, nil)
}

func removeUserModules(app core.App) error {
	return app.RunInTransaction(func(tx core.App) error {
		roles, err := tx.FindCollectionByNameOrId("roles")
		if err != nil {
			return err
		}
		records, err := tx.FindAllRecords(roles)
		if err != nil {
			return err
		}
		values := append([]string{}, roleModules...)
		assignments := map[string][]string{}
		for _, role := range records {
			modules := role.GetStringSlice("modules")
			assignments[role.Id] = modules
			for _, module := range modules {
				if !moduleContains(values, module) {
					values = append(values, module)
				}
			}
		}
		// A native multi-select supports exact :each membership in relation rules.
		roles.Fields.RemoveByName("modules")
		roles.Fields.Add(&core.SelectField{Name: "modules", Values: values, MaxSelect: len(values)})
		if err := tx.Save(roles); err != nil {
			return fmt.Errorf("convert role modules to a native multi-select: %w", err)
		}
		for id, modules := range assignments {
			role, err := tx.FindRecordById(roles.Id, id)
			if err != nil {
				return err
			}
			role.Set("modules", modules)
			if err := tx.Save(role); err != nil {
				return fmt.Errorf("preserve modules for role %q: %w", role.GetString("name"), err)
			}
		}
		collections, err := tx.FindAllCollections()
		if err != nil {
			return err
		}
		for _, collection := range collections {
			changed := false
			for _, rule := range []**string{
				&collection.ListRule, &collection.ViewRule, &collection.CreateRule,
				&collection.UpdateRule, &collection.DeleteRule, &collection.AuthRule,
				&collection.ManageRule,
			} {
				if *rule != nil && strings.Contains(**rule, "@request.auth.modules") {
					value := strings.ReplaceAll(**rule, "@request.auth.modules", "@request.auth.role.modules")
					*rule = &value
					changed = true
				}
			}
			if changed {
				if err := tx.Save(collection); err != nil {
					return fmt.Errorf("switch %s permissions to role relation: %w", collection.Name, err)
				}
			}
		}
		users, err := tx.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		users.Fields.RemoveByName("modules")
		if err := tx.Save(users); err != nil {
			return fmt.Errorf("remove redundant users.modules field: %w", err)
		}
		return nil
	})
}
