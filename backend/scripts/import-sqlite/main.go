package main

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
	"github.com/thob/scoutr/backend/migrations"
	_ "modernc.org/sqlite"
)

const defaultSource = "../.docs/backups/scoutr-2026-09-11-074057.db"

func main() {
	source := flag.String("source", defaultSource, "read-only SQLite backup path")
	dryRun := flag.Bool("dry-run", false, "validate and report source tables without writing")
	flag.Parse()

	if err := run(*source, *dryRun); err != nil {
		fmt.Fprintln(os.Stderr, "SQLite import failed:", err)
		os.Exit(1)
	}
}

func run(source string, dryRun bool) error {
	absoluteSource, err := filepath.Abs(source)
	if err != nil {
		return fmt.Errorf("resolve source path: %w", err)
	}

	checksum, err := fileSHA256(absoluteSource)
	if err != nil {
		return fmt.Errorf("read source backup: %w", err)
	}

	db, err := openReadOnlySQLite(absoluteSource)
	if err != nil {
		return err
	}
	defer db.Close()

	if err := checkIntegrity(db); err != nil {
		return err
	}

	tables, err := applicationTables(db)
	if err != nil {
		return err
	}

	fmt.Printf("Source: %s\nSHA-256: %s\n", absoluteSource, checksum)
	fmt.Printf("Mode: %s\n", map[bool]string{true: "dry-run", false: "import"}[dryRun])
	var total int64
	for _, table := range tables {
		count, err := countRows(db, table)
		if err != nil {
			return err
		}
		total += count
		fmt.Printf("%-28s %d\n", table, count)
	}
	fmt.Printf("Tables: %d; rows: %d\n", len(tables), total)
	if dryRun {
		return nil
	}

	dataDir := os.Getenv("PB_DATA_DIR")
	if dataDir == "" {
		dataDir = "./pb_data"
	}
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: dataDir})
	if err := app.Bootstrap(); err != nil {
		return fmt.Errorf("bootstrap PocketBase (start it once first to apply Go migrations): %w", err)
	}
	defer app.ResetBootstrapState()
	if err := app.RunAppMigrations(); err != nil {
		return fmt.Errorf("apply PocketBase Go migrations: %w", err)
	}

	imported := int64(0)
	for _, table := range tables {
		collectionName, ok := nativeCollectionName(table)
		if !ok {
			return fmt.Errorf("no native PocketBase collection mapping for source table %q", table)
		}
		collection, err := app.FindCollectionByNameOrId(collectionName)
		if err != nil {
			return fmt.Errorf("find native collection %q for source table %q: %w", collectionName, table, err)
		}

		count, err := importTable(app, collection, db, table)
		if err != nil {
			return err
		}

		actual, err := app.CountRecords(migrations.ImportMappingsCollection,
			dbx.NewExp("collection_name = {:collection}", dbx.Params{"collection": collectionName}))
		if err != nil {
			return fmt.Errorf("verify imported row count for %q: %w", table, err)
		}
		sourceCount, err := countRows(db, table)
		if err != nil {
			return err
		}
		if actual != sourceCount {
			return fmt.Errorf("row-count mismatch for %q: source=%d imported=%d", table, sourceCount, actual)
		}

		imported += count
		fmt.Printf("Imported %-21s %d rows\n", table, count)
	}
	if err := linkNativeRelations(app, db, tables); err != nil {
		return err
	}
	if err := migrations.RewriteImportedNotificationLinks(app); err != nil {
		return fmt.Errorf("rewrite imported notification links: %w", err)
	}

	fmt.Printf("Verified %d rows across %d tables. Source backup was opened read-only.\n", imported, len(tables))
	return nil
}

func openReadOnlySQLite(path string) (*sql.DB, error) {
	uri := (&url.URL{Scheme: "file", Path: filepath.ToSlash(path)}).String() + "?mode=ro"
	db, err := sql.Open("sqlite", uri)
	if err != nil {
		return nil, fmt.Errorf("open SQLite source: %w", err)
	}
	if err := db.Ping(); err != nil {
		db.Close()
		return nil, fmt.Errorf("connect to SQLite source: %w", err)
	}
	return db, nil
}

func checkIntegrity(db *sql.DB) error {
	var result string
	if err := db.QueryRow("PRAGMA integrity_check").Scan(&result); err != nil {
		return fmt.Errorf("check SQLite integrity: %w", err)
	}
	if result != "ok" {
		return fmt.Errorf("SQLite integrity check failed: %s", result)
	}
	return nil
}

func applicationTables(db *sql.DB) ([]string, error) {
	rows, err := db.Query(`SELECT name FROM sqlite_master
		WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
	if err != nil {
		return nil, fmt.Errorf("list SQLite tables: %w", err)
	}
	defer rows.Close()

	var tables []string
	for rows.Next() {
		var table string
		if err := rows.Scan(&table); err != nil {
			return nil, fmt.Errorf("read SQLite table name: %w", err)
		}
		tables = append(tables, table)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate SQLite table names: %w", err)
	}
	return tables, nil
}

func countRows(db *sql.DB, table string) (int64, error) {
	query := "SELECT COUNT(*) FROM " + quoteIdentifier(table)
	var count int64
	if err := db.QueryRow(query).Scan(&count); err != nil {
		return 0, fmt.Errorf("count source table %q: %w", table, err)
	}
	return count, nil
}

func nativeCollectionName(table string) (string, bool) {
	switch table {
	case "campaigns":
		return "email_blasts", true
	case "campaign_leads":
		return "email_blast_leads", true
	default:
		return table, true
	}
}

var seededNaturalKeys = map[string]string{
	"roles":       "name",
	"deal_stages": "slug",
}

func importTable(app core.App, collection *core.Collection, db *sql.DB, table string) (int64, error) {
	rows, err := db.Query("SELECT * FROM " + quoteIdentifier(table))
	if err != nil {
		return 0, fmt.Errorf("read source table %q: %w", table, err)
	}
	defer rows.Close()

	columns, err := rows.Columns()
	if err != nil {
		return 0, fmt.Errorf("read columns for %q: %w", table, err)
	}
	// Rows that migrations seed (roles, deal stages) are matched by their unique natural key
	// so the import updates them instead of colliding with the seeded copies.
	naturalKey := seededNaturalKeys[table]
	idColumn := -1
	naturalKeyColumn := -1
	for i, column := range columns {
		if column == "id" {
			idColumn = i
		}
		if naturalKey != "" && column == naturalKey {
			naturalKeyColumn = i
		}
	}
	if idColumn < 0 {
		return 0, fmt.Errorf("source table %q has no id column; refusing to import without a stable idempotency key", table)
	}

	var imported int64
	for rows.Next() {
		values := make([]any, len(columns))
		scanTargets := make([]any, len(columns))
		for i := range values {
			scanTargets[i] = &values[i]
		}
		if err := rows.Scan(scanTargets...); err != nil {
			return imported, fmt.Errorf("read row from %q: %w", table, err)
		}

		legacyID := fmt.Sprint(normalizeSQLiteValue(values[idColumn]))
		if legacyID == "" || legacyID == "<nil>" {
			return imported, fmt.Errorf("source table %q contains a row with an empty id", table)
		}

		record, err := migrations.FindImportedRecord(app, collection.Name, legacyID)
		if errors.Is(err, sql.ErrNoRows) && naturalKeyColumn >= 0 {
			record, err = app.FindFirstRecordByFilter(
				collection.Id,
				naturalKey+" = {:key}",
				dbx.Params{"key": normalizeSQLiteValue(values[naturalKeyColumn])},
			)
		}
		if err != nil {
			if !errors.Is(err, sql.ErrNoRows) {
				return imported, fmt.Errorf("find existing native row %s/%s: %w", table, legacyID, err)
			}
			record = core.NewRecord(collection)
		}
		expectedPasswordHash := ""
		sourceRole := ""
		for i, column := range columns {
			if column == "id" {
				continue
			}
			isRelation := false
			for _, relation := range migrations.RelationsForCollection(collection.Name) {
				if relation.SourceField == column {
					isRelation = true
					break
				}
			}
			if isRelation {
				continue
			}
			if table == "users" && column == "role" {
				sourceRole = fmt.Sprint(normalizeSQLiteValue(values[i]))
				continue
			}
			if table == "users" && column == "hashed_password" {
				expectedPasswordHash = fmt.Sprint(normalizeSQLiteValue(values[i]))
				record.SetRaw("password", &core.PasswordFieldValue{Hash: expectedPasswordHash})
				continue
			}
			field := nativeFieldName(table, column)
			value := normalizeSQLiteValue(values[i])
			if field == "created" || field == "updated" {
				if err := setTimestamp(record, field, value); err != nil {
					return imported, fmt.Errorf("import %s.%s for %s/%s: %w", table, column, table, legacyID, err)
				}
				continue
			}
			record.Set(field, value)
		}
		if table == "proposals" {
			record.Set("storage_path", migrations.ImportedProposalStoragePath(legacyID, record.GetString("folder_slug")))
		}
		if table == "roles" {
			modules := record.GetStringSlice("modules")
			if hasString(modules, "deals") && !hasString(modules, "pipeline") {
				record.Set("modules", append(modules, "pipeline"))
			}
		}
		if table == "users" {
			roleRecord, err := app.FindFirstRecordByFilter(
				"roles",
				"name = {:name}",
				dbx.Params{"name": sourceRole},
			)
			if err != nil {
				return imported, fmt.Errorf(
					"resolve role %q for user legacy id %s: %w",
					sourceRole,
					legacyID,
					err,
				)
			}
			record.Set("role", roleRecord.Id)
		}
		if err := app.RunInTransaction(func(tx core.App) error {
			if err := tx.Save(record); err != nil {
				return err
			}
			return migrations.SaveImportMapping(tx, collection.Name, legacyID, record.Id)
		}); err != nil {
			return imported, fmt.Errorf("save native row %s/%s: %w", table, legacyID, err)
		}
		if expectedPasswordHash != "" && record.GetString("password:hash") != expectedPasswordHash {
			return imported, fmt.Errorf("password hash verification failed for imported user legacy id %s", legacyID)
		}
		imported++
	}
	if err := rows.Err(); err != nil {
		return imported, fmt.Errorf("iterate source table %q: %w", table, err)
	}
	return imported, nil
}

func hasString(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

func linkNativeRelations(app core.App, db *sql.DB, tables []string) error {
	for _, table := range tables {
		collectionName, ok := nativeCollectionName(table)
		if !ok {
			return fmt.Errorf("no native PocketBase collection mapping for source table %q", table)
		}
		relations := migrations.RelationsForCollection(collectionName)
		if len(relations) == 0 {
			continue
		}

		rows, err := db.Query("SELECT * FROM " + quoteIdentifier(table))
		if err != nil {
			return fmt.Errorf("read source table %q for relation mapping: %w", table, err)
		}
		columns, err := rows.Columns()
		if err != nil {
			rows.Close()
			return fmt.Errorf("read source columns for relation mapping in %q: %w", table, err)
		}
		columnIndexes := make(map[string]int, len(columns))
		for index, column := range columns {
			columnIndexes[column] = index
		}
		idIndex, hasID := columnIndexes["id"]
		if !hasID {
			rows.Close()
			return fmt.Errorf("source table %q has no id column for relation mapping", table)
		}

		for rows.Next() {
			values := make([]any, len(columns))
			targets := make([]any, len(columns))
			for index := range values {
				targets[index] = &values[index]
			}
			if err := rows.Scan(targets...); err != nil {
				rows.Close()
				return fmt.Errorf("read source row in %q for relation mapping: %w", table, err)
			}

			legacyID := fmt.Sprint(normalizeSQLiteValue(values[idIndex]))
			record, err := migrations.FindImportedRecord(app, collectionName, legacyID)
			if err != nil {
				rows.Close()
				return fmt.Errorf("find native row %s/%s for relation mapping: %w", collectionName, legacyID, err)
			}

			for _, relation := range relations {
				index, hasColumn := columnIndexes[relation.SourceField]
				if !hasColumn {
					continue
				}
				legacyForeignID := normalizeSQLiteValue(values[index])
				if legacyForeignID == nil || fmt.Sprint(legacyForeignID) == "" || fmt.Sprint(legacyForeignID) == "0" {
					record.Set(relation.Field, "")
					continue
				}

				target, err := migrations.FindImportedRecord(app, relation.TargetCollection, fmt.Sprint(legacyForeignID))
				if err != nil {
					rows.Close()
					return fmt.Errorf(
						"resolve relation %s.%s -> %s legacy id %s: %w",
						collectionName,
						relation.Field,
						relation.TargetCollection,
						fmt.Sprint(legacyForeignID),
						err,
					)
				}
				record.Set(relation.Field, target.Id)
				if record.GetString(relation.Field) != target.Id {
					rows.Close()
					return fmt.Errorf("relation verification failed for %s/%s field %s", collectionName, legacyID, relation.Field)
				}
			}

			if err := app.Save(record); err != nil {
				rows.Close()
				return fmt.Errorf("save relation mappings for %s/%s: %w", collectionName, legacyID, err)
			}
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return fmt.Errorf("iterate source table %q for relation mapping: %w", table, err)
		}
		if err := rows.Close(); err != nil {
			return fmt.Errorf("close source rows for %q relation mapping: %w", table, err)
		}
	}
	return nil
}

func normalizeSQLiteValue(value any) any {
	switch typed := value.(type) {
	case []byte:
		return string(typed)
	default:
		return typed
	}
}

func quoteIdentifier(identifier string) string {
	return `"` + strings.ReplaceAll(identifier, `"`, `""`) + `"`
}

func fileSHA256(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()

	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

// nativeFieldName maps legacy column names to their native PocketBase fields.
func nativeFieldName(table, column string) string {
	switch {
	case column == "created_at":
		return "created"
	case column == "updated_at":
		return "updated"
	case table == "users" && column == "full_name":
		return "name"
	}
	return column
}

// setTimestamp stores a legacy timestamp in an autodate field, which ignores plain Set.
func setTimestamp(record *core.Record, field string, value any) error {
	text := strings.TrimSpace(fmt.Sprint(value))
	if value == nil || text == "" || text == "<nil>" {
		return nil
	}
	parsed, err := types.ParseDateTime(text)
	if err != nil {
		return fmt.Errorf("parse timestamp %q: %w", text, err)
	}
	record.SetRaw(field, parsed)
	return nil
}
