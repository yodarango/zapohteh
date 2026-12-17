// import-sqlite copies a standalone SQLite backup into an empty, migrated MySQL
// database. The application and all other writers must remain stopped throughout.
package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	_ "github.com/mattn/go-sqlite3"
	"zapohteh/internal/db"
)

// Parent-first ordering keeps foreign-key checks enabled throughout the import.
var tables = []string{"users", "subjects", "courses", "course_subjects", "chat_messages", "highlights", "course_highlights", "reading_progress", "notes", "course_collaborators", "course_jobs", "course_job_notifications", "notifications", "virtual_checkpoints", "virtual_cleanups", "virtual_narrations", "audio_bookmarks", "audio_progress", "lesson_completions"}

type column struct{ name, source, kind string }
type digest struct {
	count int64
	sum   [32]byte
}

func main() {
	source := flag.String("source", "", "absolute path to a standalone SQLite .backup file")
	target := flag.String("confirm-target", "", "must exactly match DB_NAME")
	offline := flag.Bool("confirm-offline", false, "confirm application, workers, and all other writers are stopped")
	flag.Parse()
	if err := run(*source, *target, *offline); err != nil {
		log.Fatal(err)
	}
}

func run(path, target string, offline bool) error {
	if !offline || !filepath.IsAbs(path) || target == "" {
		return fmt.Errorf("require --source /absolute/backup.sqlite --confirm-target DATABASE --confirm-offline")
	}
	info, err := os.Stat(path)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("source must be a regular SQLite backup file")
	}
	for _, suffix := range []string{"-wal", "-journal"} {
		if info, err := os.Stat(path + suffix); err == nil && info.Size() > 0 {
			return fmt.Errorf("source has a %s sidecar; use SQLite .backup to create a standalone backup", suffix)
		}
	}
	uri := (&url.URL{Scheme: "file", Path: path, RawQuery: "mode=ro&_fk=true"}).String()
	source, err := sql.Open("sqlite3", uri)
	if err != nil {
		return err
	}
	defer source.Close()
	source.SetMaxOpenConns(1)
	snapshot, err := source.BeginTx(context.Background(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return err
	}
	defer snapshot.Rollback()
	var integrity string
	if err := snapshot.QueryRow("PRAGMA integrity_check").Scan(&integrity); err != nil {
		return err
	}
	if integrity != "ok" {
		return fmt.Errorf("SQLite integrity check failed")
	}
	rows, err := snapshot.Query("PRAGMA foreign_key_check")
	if err != nil {
		return err
	}
	bad := rows.Next()
	rowErr := rows.Err()
	rows.Close()
	if rowErr != nil {
		return rowErr
	}
	if bad {
		return fmt.Errorf("SQLite has foreign-key violations; resolve them before importing")
	}
	var applied int
	if err := snapshot.QueryRow("SELECT COUNT(*) FROM schema_migrations WHERE name = '0030_lesson_completions.sql'").Scan(&applied); err != nil {
		return err
	}
	if applied != 1 {
		return fmt.Errorf("source must be migrated through 0030_lesson_completions.sql using the previous SQLite application")
	}
	known := map[string]bool{"schema_migrations": true, "sqlite_sequence": true}
	for _, table := range tables {
		known[table] = true
	}
	rows, err = snapshot.Query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
	if err != nil {
		return err
	}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			return err
		}
		if !known[name] {
			rows.Close()
			return fmt.Errorf("unexpected source table %s; refusing to omit it", name)
		}
	}
	rowErr = rows.Err()
	rows.Close()
	if rowErr != nil {
		return rowErr
	}
	for _, query := range []string{
		"SELECT COUNT(*) FROM course_jobs WHERE status IN ('queued','running')",
		"SELECT COUNT(*) FROM course_job_notifications WHERE status IN ('pending','sending')",
		"SELECT COUNT(*) FROM virtual_cleanups WHERE status='running'",
		"SELECT COUNT(*) FROM virtual_narrations WHERE status='running'",
	} {
		var n int
		if err := snapshot.QueryRow(query).Scan(&n); err != nil {
			return err
		}
		if n != 0 {
			return fmt.Errorf("source has unfinished jobs or delivery tasks; settle them before taking the final backup")
		}
	}
	destination, err := db.DBConnection()
	if err != nil {
		return err
	}
	defer destination.Close()
	if os.Getenv("DB_NAME") != target {
		return fmt.Errorf("--confirm-target must match DB_NAME")
	}
	if err := db.CheckSchema(destination); err != nil {
		return err
	}
	ctx := context.Background()
	conn, err := destination.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	// SQLite AUTOINCREMENT remembers deleted IDs, not just MAX(id). Preserve its
	// high-water marks so historical notification links can never identify new rows.
	// ALTER TABLE implicitly commits, so do this on empty targets before the data tx.
	for _, table := range tables {
		var count int64
		if err := conn.QueryRowContext(ctx, "SELECT COUNT(*) FROM `"+table+"`").Scan(&count); err != nil {
			return err
		}
		if count != 0 {
			return fmt.Errorf("target table %s is not empty; nothing imported", table)
		}
	}
	for _, table := range tables {
		var sequence int64
		err := snapshot.QueryRow("SELECT seq FROM sqlite_sequence WHERE name=?", table).Scan(&sequence)
		if err == sql.ErrNoRows {
			continue
		}
		if err != nil {
			return err
		}
		if sequence < 0 || sequence == 1<<63-1 {
			return fmt.Errorf("invalid or exhausted sequence for %s", table)
		}
		if _, err := conn.ExecContext(ctx, fmt.Sprintf("ALTER TABLE `%s` AUTO_INCREMENT = %d", table, sequence+1)); err != nil {
			return err
		}
	}
	if _, err := conn.ExecContext(ctx, "SET @zapohteh_import = 1"); err != nil {
		return err
	}
	defer conn.ExecContext(ctx, "SET @zapohteh_import = NULL")
	tx, err := conn.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Lock empty table ranges before copying any rows. Never overwrite a used target.
	for _, table := range tables {
		rows, err := tx.Query("SELECT * FROM `" + table + "` FOR UPDATE")
		if err != nil {
			return err
		}
		used := rows.Next()
		rowErr := rows.Err()
		rows.Close()
		if rowErr != nil {
			return rowErr
		}
		if used {
			return fmt.Errorf("target table %s is not empty; nothing imported", table)
		}
	}
	for _, table := range tables {
		if err := copyTable(snapshot, tx, table); err != nil {
			return fmt.Errorf("%s (entire import will roll back): %w", table, err)
		}
	}
	// SQLite predates the MySQL cleanup flag; preserve completed cleanup history.
	if _, err := tx.Exec(`UPDATE courses c SET c.text_cleaned=TRUE WHERE EXISTS (SELECT 1 FROM virtual_cleanups v WHERE v.course_id=c.id AND v.status='completed')`); err != nil {
		return fmt.Errorf("restore cleanup history: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	log.Print("Import committed: every table count and normalized content fingerprint matched. Keep the app stopped until filesystem and smoke checks are complete.")
	return nil
}

func copyTable(source, target *sql.Tx, table string) error {
	rows, err := target.Query(`SELECT COLUMN_NAME, DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND EXTRA NOT LIKE '%VIRTUAL GENERATED%' AND EXTRA NOT LIKE '%STORED GENERATED%' ORDER BY ORDINAL_POSITION`, table)
	if err != nil {
		return err
	}
	var columns []column
	for rows.Next() {
		var c column
		if err := rows.Scan(&c.name, &c.kind); err != nil {
			rows.Close()
			return err
		}
		c.source = c.name
		if table == "reading_progress" && c.name == "is_read" {
			c.source = "read"
		}
		// The last SQLite schema predates this nullable MySQL-only field.
		if table == "courses" && (c.name == "material_type" || c.name == "text_cleaned") {
			continue
		}
		// SQLite chat messages belong to the legacy conversation and have no usage data.
		if table == "chat_messages" && (c.name == "conversation_id" || c.name == "total_tokens") {
			continue
		}
		columns = append(columns, c)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	if len(columns) == 0 {
		return fmt.Errorf("no target columns")
	}
	var sourceNames, targetNames, placeholders []string
	for _, c := range columns {
		sourceNames = append(sourceNames, "`"+c.source+"`")
		targetNames = append(targetNames, "`"+c.name+"`")
		placeholders = append(placeholders, "?")
	}
	rows, err = source.Query("SELECT * FROM `" + table + "` LIMIT 0")
	if err != nil {
		return err
	}
	sourceColumns, err := rows.Columns()
	rows.Close()
	if err != nil {
		return err
	}
	expected := make(map[string]bool)
	for _, c := range columns {
		expected[c.source] = true
	}
	if len(sourceColumns) != len(columns) {
		return fmt.Errorf("source/target column count differs")
	}
	for _, name := range sourceColumns {
		if !expected[name] {
			return fmt.Errorf("unexpected source column %s", name)
		}
	}
	rows, err = source.Query("SELECT " + strings.Join(sourceNames, ",") + " FROM `" + table + "`")
	if err != nil {
		return err
	}
	defer rows.Close()
	statement, err := target.Prepare("INSERT INTO `" + table + "` (" + strings.Join(targetNames, ",") + ") VALUES (" + strings.Join(placeholders, ",") + ")")
	if err != nil {
		return err
	}
	defer statement.Close()
	var expectedDigest digest
	for rows.Next() {
		values, err := scanValues(rows, columns)
		if err != nil {
			return err
		}
		if _, err := statement.Exec(values...); err != nil {
			return fmt.Errorf("row %d: %w", expectedDigest.count+1, err)
		}
		expectedDigest.add(values)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	check, err := target.Query("SELECT " + strings.Join(targetNames, ",") + " FROM `" + table + "`")
	if err != nil {
		return err
	}
	defer check.Close()
	var actual digest
	for check.Next() {
		values, err := scanValues(check, columns)
		if err != nil {
			return err
		}
		actual.add(values)
	}
	if err := check.Err(); err != nil {
		return err
	}
	if expectedDigest != actual {
		return fmt.Errorf("count or normalized content fingerprint differs")
	}
	log.Printf("Validated %s: %d rows (pending commit)", table, actual.count)
	return nil
}

func scanValues(rows *sql.Rows, columns []column) ([]any, error) {
	values, pointers := make([]any, len(columns)), make([]any, len(columns))
	for i := range values {
		pointers[i] = &values[i]
	}
	if err := rows.Scan(pointers...); err != nil {
		return nil, err
	}
	for i, c := range columns {
		if values[i] == nil {
			continue
		}
		if b, ok := values[i].([]byte); ok {
			values[i] = string(b)
		}
		text := fmt.Sprint(values[i])
		switch c.kind {
		case "datetime", "timestamp":
			var parsed time.Time
			if t, ok := values[i].(time.Time); ok {
				parsed = t
			} else {
				for _, layout := range []string{time.RFC3339Nano, "2006-01-02 15:04:05.999999999-07:00", "2006-01-02 15:04:05.999999999", "2006-01-02"} {
					t, err := time.Parse(layout, text)
					if err == nil {
						parsed = t
						break
					}
				}
			}
			if parsed.IsZero() {
				return nil, fmt.Errorf("invalid timestamp in %s", c.name)
			}
			if parsed.Nanosecond()%1000 != 0 {
				return nil, fmt.Errorf("%s has sub-microsecond precision; resolve before importing", c.name)
			}
			values[i] = parsed.UTC().Format("2006-01-02 15:04:05.000000")
		case "bigint", "int", "tinyint":
			if b, ok := values[i].(bool); ok {
				if b {
					text = "1"
				} else {
					text = "0"
				}
			}
			n, err := strconv.ParseInt(text, 10, 64)
			if err != nil {
				return nil, fmt.Errorf("invalid integer in %s", c.name)
			}
			values[i] = n
		case "double", "float":
			n, err := strconv.ParseFloat(text, 64)
			if err != nil {
				return nil, fmt.Errorf("invalid number in %s", c.name)
			}
			values[i] = n
		default:
			values[i] = text
		}
	}
	return values, nil
}

func (d *digest) add(values []any) {
	body, _ := json.Marshal(values)
	hash := sha256.Sum256(body)
	// Order-independent 256-bit sum, plus count; avoids loading entire tables in RAM.
	carry := 0
	for i := len(hash) - 1; i >= 0; i-- {
		n := int(d.sum[i]) + int(hash[i]) + carry
		d.sum[i] = byte(n)
		carry = n >> 8
	}
	d.count++
}
